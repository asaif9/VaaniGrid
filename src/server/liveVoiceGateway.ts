import type { Server as HttpServer } from 'node:http';
import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
import { WebSocketServer, WebSocket } from 'ws';
import { healthOpsStore } from '../domain/healthOpsStore.ts';

function createGeminiLiveClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Please check Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function attachLiveVoiceGateway(server: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    try {
      const { pathname } = new URL(request.url ?? '/', 'http://localhost');
      if (pathname !== '/api/voice/live') {
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } catch {
      // Ignore malformed upgrade URLs that do not belong to LiveVoice
    }
  });

  wss.on('connection', async (clientWs: WebSocket, req) => {
    const reqUrl = new URL(req.url ?? '/api/voice/live', 'http://localhost');
    const facilityId = reqUrl.searchParams.get('facilityId') ?? 'fac-blr-02';
    const language = reqUrl.searchParams.get('language') ?? 'hinglish';
    const actorName = reqUrl.searchParams.get('actorName') ?? 'Clinic Staff';
    const actorRole = reqUrl.searchParams.get('actorRole') ?? 'RECEPTIONIST';

    const profile = healthOpsStore.getClinicProfile(facilityId);

    const safeSend = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let lastUserInputTs = 0;
    let awaitingFirstAudio = false;

    try {
      const ai = createGeminiLiveClient();
      const systemInstruction = `You are VaaniGrid VoiceOps, a real-time multilingual voice assistant for ${profile.clinicName} (${profile.city}).
Staff member: ${actorName} (${actorRole}). Preferred language hint: ${language}.
Supported clinic languages: ${profile.languages.join(', ')}. Working hours: ${profile.workingHoursStart} to ${profile.workingHoursEnd}. Appointment slot duration: ${profile.appointmentDurationMinutes} minutes.

Rules:
1. Reply concisely (1-2 short natural sentences) in the exact language or code-switched mix the staff member uses (Hindi, Hinglish, Kannada, or English).
2. Decompose multi-part requests (patient registration, appointment booking, lab request preparation) without asking staff to repeat details already captured.
3. Ask progressively ONLY for missing critical fields (date of birth, phone, or preferred time slot).
4. Never diagnose, prescribe medication, or approve lab orders. Remind staff that lab orders remain pending clinician approval even if verbally mentioned.
5. You assist conversationally; the structured VaaniGrid workflow engine owns the transaction state.`;

      liveSession = await ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
          systemInstruction,
        },
        callbacks: {
          onopen: () => {
            safeSend({
              type: 'connected',
              model: 'gemini-3.8-live',
              facilityId,
              clinicName: profile.clinicName,
            });
          },
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (!content) return;

            if (content.interrupted) {
              awaitingFirstAudio = false;
              safeSend({ type: 'interrupted' });
            }

            if (content.inputTranscription?.text) {
              safeSend({
                type: 'input_transcript',
                text: content.inputTranscription.text,
              });
            }

            if (content.outputTranscription?.text) {
              safeSend({
                type: 'output_transcript',
                text: content.outputTranscription.text,
              });
            }

            for (const part of content.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                let firstAudioLatencyMs: number | undefined;
                if (awaitingFirstAudio && lastUserInputTs > 0) {
                  firstAudioLatencyMs = Math.max(1, Date.now() - lastUserInputTs);
                  awaitingFirstAudio = false;
                }
                safeSend({
                  type: 'audio',
                  audio: part.inlineData.data,
                  firstAudioLatencyMs,
                });
              }
            }

            if (content.turnComplete) {
              awaitingFirstAudio = false;
              safeSend({ type: 'turn_complete' });
            }
          },
          onerror: (err) => {
            safeSend({
              type: 'error',
              message: err instanceof Error ? err.message : 'Gemini Live stream error.',
            });
          },
          onclose: () => {
            safeSend({ type: 'closed' });
          },
        },
      });
    } catch (err) {
      safeSend({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to open Gemini 3.8 Live session.',
      });
      clientWs.close();
      return;
    }

    clientWs.on('message', (rawData) => {
      if (!liveSession) return;
      try {
        const msg = JSON.parse(rawData.toString()) as {
          type?: string;
          audio?: string;
          text?: string;
        };
        if (msg.audio) {
          lastUserInputTs = Date.now();
          awaitingFirstAudio = true;
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.audio,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } else if (msg.text && msg.text.trim()) {
          lastUserInputTs = Date.now();
          awaitingFirstAudio = true;
          liveSession.sendRealtimeInput({
            text: msg.text.trim(),
          });
        }
      } catch (err) {
        safeSend({
          type: 'error',
          message: err instanceof Error ? err.message : 'Malformed audio stream message.',
        });
      }
    });

    clientWs.on('close', () => {
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore close errors
        }
        liveSession = null;
      }
    });
  });
}
