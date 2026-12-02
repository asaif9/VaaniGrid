import React from 'react';

interface AudioWaveformBarProps {
  bars: number[];
  active: boolean;
}

export const AudioWaveformBar = React.memo(function AudioWaveformBar({
  bars,
  active,
}: AudioWaveformBarProps) {
  return (
    <div
      className="flex h-8 items-end gap-1"
      aria-label={active ? 'Live microphone audio level' : 'Idle audio indicator'}
    >
      {bars.map((val, idx) => (
        <div
          key={idx}
          className={`w-1.5 rounded-full transition-all duration-100 ${
            active ? 'bg-teal-600' : 'bg-slate-200'
          }`}
          style={{
            height: `${Math.max(4, Math.round((active ? val : 0.16) * 28))}px`,
          }}
        />
      ))}
    </div>
  );
});
