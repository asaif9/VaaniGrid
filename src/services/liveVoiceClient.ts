import type { NoiseLevel } from '../domain/voiceOpsEngine';
import type { SupportedLanguage } from '../domain/types';

export interface LiveVoiceCallbacks {
  onStatusChange: (status: 'idle' | 'connecting' | 'listening' | 'speaking' | 'error') => void;
  onInputTranscript: (text: string) => void;
  onOutputTranscript: (text: string) => void;
  onAudioLevel: (bars: number[], noiseLevel: NoiseLevel) => void;
  onFirstAudioLatency: (latencyMs: number) => void;
  onInterrupted: () => void;
  onError: (message: string) => void;
}

function floatTo16BitPcmBase64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function decodePcm16Base64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const samples = new Float32Array(bytes.byteLength / 2);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = view.getInt16(i * 2, true) / 32768;
  }
  return samples;
}

export class GeminiLiveVoiceClient {
  private ws: WebSocket | null = null;
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private silentGain: GainNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private nextStartTime = 0;
  private activeSources: Set<AudioBufferSourceNode> = new Set();
  private callbacks: LiveVoiceCallbacks;
  private muted = false;
  private hasErrored = false;
  private intentionalDisconnect = false;
  private lastAudioLevelEmitMs = 0;

  constructor(callbacks: LiveVoiceCallbacks) {
    this.callbacks = callbacks;
  }

  async connect(params: {
    facilityId: string;
    language: SupportedLanguage;
    actorName: string;
    actorRole: string;
    pushToTalk?: boolean;
  }): Promise<void> {
    this.disconnect();
    this.muted = Boolean(params.pushToTalk);
    this.hasErrored = false;
    this.intentionalDisconnect = false;
    this.callbacks.onStatusChange('connecting');

    if (!navigator.mediaDevices?.getUserMedia) {
      this.callbacks.onStatusChange('error');
      this.callbacks.onError(
        'Browser microphone access is unavailable in this environment. Use Type Instead or one-tap voice scenarios.'
      );
      return;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
    } catch {
      this.callbacks.onStatusChange('error');
      this.callbacks.onError(
        'Microphone permission was denied. You can switch to Type Instead or test multilingual scenarios below.'
      );
      return;
    }

    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const query = new URLSearchParams({
      facilityId: params.facilityId,
      language: params.language,
      actorName: params.actorName,
      actorRole: params.actorRole,
    });
    const wsUrl = `${wsProtocol}//${window.location.host}/api/voice/live?${query.toString()}`;

    this.inputCtx = new AudioContext({ sampleRate: 16000 });
    this.outputCtx = new AudioContext({ sampleRate: 24000 });
    if (this.inputCtx.state === 'suspended') {
      await this.inputCtx.resume().catch(() => {});
    }
    if (this.outputCtx.state === 'suspended') {
      await this.outputCtx.resume().catch(() => {});
    }
    this.nextStartTime = 0;

    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      this.startMicCapture();
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as {
          type?: string;
          audio?: string;
          text?: string;
          message?: string;
          firstAudioLatencyMs?: number;
        };

        if (msg.type === 'connected') {
          this.callbacks.onStatusChange('listening');
        } else if (msg.type === 'input_transcript' && msg.text) {
          this.callbacks.onInputTranscript(msg.text);
        } else if (msg.type === 'output_transcript' && msg.text) {
          this.callbacks.onOutputTranscript(msg.text);
        } else if (msg.type === 'audio' && msg.audio) {
          if (typeof msg.firstAudioLatencyMs === 'number') {
            this.callbacks.onFirstAudioLatency(msg.firstAudioLatencyMs);
          }
          this.callbacks.onStatusChange('speaking');
          this.schedulePcmPlayback(msg.audio);
        } else if (msg.type === 'interrupted') {
          this.stopAllPlayback();
          this.callbacks.onInterrupted();
          this.callbacks.onStatusChange('listening');
        } else if (msg.type === 'turn_complete') {
          this.callbacks.onStatusChange('listening');
        } else if (msg.type === 'error') {
          this.hasErrored = true;
          this.callbacks.onStatusChange('error');
          this.callbacks.onError(msg.message ?? 'Gemini 3.8 Live connection failed.');
        }
      } catch {
        // ignore malformed message
      }
    };

    ws.onerror = () => {
      this.hasErrored = true;
      this.callbacks.onStatusChange('error');
      this.callbacks.onError(
        'Unable to connect to the Gemini 3.8 Live voice gateway. Check network or switch to manual entry.'
      );
    };

    ws.onclose = () => {
      this.cleanupAudioOnly();
      if (!this.intentionalDisconnect && !this.hasErrored) {
        this.callbacks.onStatusChange('idle');
      }
    };
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  sendTextPrompt(text: string): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && text.trim()) {
      this.ws.send(JSON.stringify({ text: text.trim() }));
    }
  }

  private startMicCapture(): void {
    if (!this.inputCtx || !this.stream) return;
    const source = this.inputCtx.createMediaStreamSource(this.stream);
    const processor = this.inputCtx.createScriptProcessor(4096, 1, 1);
    const silentGain = this.inputCtx.createGain();
    silentGain.gain.value = 0;

    this.sourceNode = source;
    this.processor = processor;
    this.silentGain = silentGain;

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(this.inputCtx.destination);

    processor.onaudioprocess = (ev) => {
      const channel = ev.inputBuffer.getChannelData(0);

      // Throttle visual waveform & noise-level callbacks (~120ms) to avoid excessive React renders
      const nowMs = performance.now();
      if (nowMs - this.lastAudioLevelEmitMs >= 120) {
        this.lastAudioLevelEmitMs = nowMs;
        let sumSquares = 0;
        for (let i = 0; i < channel.length; i++) {
          sumSquares += channel[i] * channel[i];
        }
        const rms = Math.sqrt(sumSquares / channel.length);
        const noiseLevel: NoiseLevel = rms > 0.14 ? 'HIGH' : rms > 0.045 ? 'MODERATE' : 'LOW';

        const bars: number[] = [];
        const stride = Math.max(1, Math.floor(channel.length / 16));
        for (let b = 0; b < 16; b++) {
          const sample = Math.abs(channel[b * stride] ?? 0);
          bars.push(Math.min(1, Math.max(0.08, sample * 5.2)));
        }
        this.callbacks.onAudioLevel(bars, noiseLevel);
      }

      if (!this.muted && this.ws && this.ws.readyState === WebSocket.OPEN) {
        const base64 = floatTo16BitPcmBase64(channel);
        this.ws.send(JSON.stringify({ audio: base64 }));
      }
    };
  }

  private schedulePcmPlayback(base64Pcm: string): void {
    if (!this.outputCtx) return;
    if (this.outputCtx.state === 'suspended') {
      void this.outputCtx.resume();
    }
    const samples = decodePcm16Base64ToFloat32(base64Pcm);
    const buffer = this.outputCtx.createBuffer(1, samples.length, 24000);
    buffer.copyToChannel(new Float32Array(samples), 0);

    const src = this.outputCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.outputCtx.destination);

    const now = this.outputCtx.currentTime;
    const startAt = Math.max(now, this.nextStartTime);
    src.start(startAt);
    this.nextStartTime = startAt + buffer.duration;

    this.activeSources.add(src);
    src.onended = () => {
      this.activeSources.delete(src);
    };
  }

  private stopAllPlayback(): void {
    this.activeSources.forEach((src) => {
      try {
        src.stop();
      } catch {
        // ignore already stopped
      }
    });
    this.activeSources.clear();
    this.nextStartTime = 0;
  }

  private cleanupAudioOnly(): void {
    this.stopAllPlayback();
    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
    if (this.processor) {
      this.processor.disconnect();
      this.processor = null;
    }
    if (this.silentGain) {
      this.silentGain.disconnect();
      this.silentGain = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.inputCtx) {
      void this.inputCtx.close();
      this.inputCtx = null;
    }
    if (this.outputCtx) {
      void this.outputCtx.close();
      this.outputCtx = null;
    }
  }

  disconnect(): void {
    this.intentionalDisconnect = true;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore close error
      }
      this.ws = null;
    }
    this.cleanupAudioOnly();
    this.callbacks.onStatusChange('idle');
  }
}
