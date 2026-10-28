import React, { useState, useEffect } from 'react';
import SensorGlyph from './SensorGlyph';

const fatigueTelemetryData = {
  today: [
    { hour: '08.00', height: 18, status: 'safe', statusLabel: 'Safe', distance: 51.2, pitch: 6.8, risk: 14 },
    { hour: '09.00', height: 25, status: 'safe', statusLabel: 'Safe', distance: 50.4, pitch: 7.9, risk: 22 },
    { hour: '10.00', height: 82, status: 'danger', statusLabel: 'Danger', distance: 36.8, pitch: 23.4, risk: 86 },
    { hour: '11.00', height: 55, status: 'warning', statusLabel: 'Warning', distance: 42.1, pitch: 17.2, risk: 58 },
    { hour: '12.00', height: 60, status: 'warning', statusLabel: 'Warning', distance: 41.5, pitch: 18.5, risk: 62 },
    { hour: '13.00', height: 40, status: 'safe', statusLabel: 'Safe', distance: 49.5, pitch: 6.3, risk: 42 },
    { hour: '14.00', height: 34, status: 'safe', statusLabel: 'Safe', distance: 48.9, pitch: 8.1, risk: 36 },
    { hour: '15.00', height: 25, status: 'safe', statusLabel: 'Safe', distance: 50.6, pitch: 7.2, risk: 28 },
    { hour: '16.00', height: 18, status: 'safe', statusLabel: 'Safe', distance: 51.8, pitch: 6.5, risk: 19 },
    { hour: '17.00', height: 22, status: 'safe', statusLabel: 'Safe', distance: 51.0, pitch: 7.0, risk: 24 },
  ],
  '7d': [
    { hour: '08.00', height: 20, status: 'safe', statusLabel: 'Safe', distance: 51.0, pitch: 6.9, risk: 16 },
    { hour: '09.00', height: 28, status: 'safe', statusLabel: 'Safe', distance: 50.1, pitch: 7.8, risk: 24 },
    { hour: '10.00', height: 74, status: 'danger', statusLabel: 'Danger', distance: 38.2, pitch: 21.6, risk: 78 },
    { hour: '11.00', height: 64, status: 'warning', statusLabel: 'Warning', distance: 41.0, pitch: 18.8, risk: 66 },
    { hour: '12.00', height: 48, status: 'warning', statusLabel: 'Warning', distance: 44.5, pitch: 15.1, risk: 50 },
    { hour: '13.00', height: 36, status: 'safe', statusLabel: 'Safe', distance: 49.0, pitch: 7.1, risk: 38 },
    { hour: '14.00', height: 70, status: 'danger', statusLabel: 'Danger', distance: 37.5, pitch: 22.0, risk: 75 },
    { hour: '15.00', height: 52, status: 'warning', statusLabel: 'Warning', distance: 43.2, pitch: 16.5, risk: 55 },
    { hour: '16.00', height: 28, status: 'safe', statusLabel: 'Safe', distance: 50.2, pitch: 7.6, risk: 29 },
    { hour: '17.00', height: 24, status: 'safe', statusLabel: 'Safe', distance: 50.8, pitch: 7.2, risk: 25 },
  ],
  '30d': [
    { hour: '08.00', height: 22, status: 'safe', statusLabel: 'Safe', distance: 50.8, pitch: 7.1, risk: 18 },
    { hour: '09.00', height: 30, status: 'safe', statusLabel: 'Safe', distance: 49.8, pitch: 8.0, risk: 26 },
    { hour: '10.00', height: 79, status: 'danger', statusLabel: 'Danger', distance: 37.2, pitch: 22.8, risk: 81 },
    { hour: '11.00', height: 60, status: 'warning', statusLabel: 'Warning', distance: 41.8, pitch: 17.9, risk: 62 },
    { hour: '12.00', height: 42, status: 'safe', statusLabel: 'Safe', distance: 46.0, pitch: 12.3, risk: 44 },
    { hour: '13.00', height: 38, status: 'safe', statusLabel: 'Safe', distance: 49.2, pitch: 7.0, risk: 39 },
    { hour: '14.00', height: 66, status: 'warning', statusLabel: 'Warning', distance: 39.5, pitch: 19.5, risk: 68 },
    { hour: '15.00', height: 45, status: 'warning', statusLabel: 'Warning', distance: 44.1, pitch: 14.8, risk: 48 },
    { hour: '16.00', height: 24, status: 'safe', statusLabel: 'Safe', distance: 50.9, pitch: 7.1, risk: 25 },
    { hour: '17.00', height: 20, status: 'safe', statusLabel: 'Safe', distance: 51.4, pitch: 6.8, risk: 21 },
  ],
};

export default function PeakFatigueCard({ timeFilter = 'today', isDark = true }) {
  // Default to 13.00 WIB (index 5) matching the reference design
  const [selectedIndex, setSelectedIndex] = useState(5);

  const dataset = fatigueTelemetryData[timeFilter] || fatigueTelemetryData.today;
  const activeSlot = dataset[selectedIndex] || dataset[5];

  // Reset or adjust index when dataset changes if out of bounds
  useEffect(() => {
    if (selectedIndex >= dataset.length) {
      setSelectedIndex(0);
    }
  }, [timeFilter, dataset.length, selectedIndex]);

  return (
    <div
      className={`rounded-3xl p-6 border backdrop-blur-md flex flex-col justify-between h-full transition-all duration-300 ${
        isDark
          ? 'bg-slate-900/60 border-slate-800/80 text-white shadow-xl shadow-black/20'
          : 'bg-white/95 border-slate-200 text-slate-900 shadow-xl shadow-slate-200/50'
      }`}
    >
      {/* Header Area */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5">
            <SensorGlyph className="w-4 h-4 text-[#9764E9]" />
          </div>
          <div>
            <h2 className="font-semibold text-base sm:text-lg tracking-tight leading-snug">
              Peak Fatigue Hours Prediction
            </h2>
            <p className="text-xs text-slate-400 font-normal mt-0.5">
              Machine learning forecasting based on your usage time.
            </p>
          </div>
        </div>

        {/* Status Legend */}
        <div className="flex items-center gap-3.5 text-xs text-slate-400 font-medium self-end sm:self-center shrink-0">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#10b981]" />
            <span className="text-slate-300">Safe</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#f59e0b]" />
            <span className="text-slate-300">Warning</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#ef4444]" />
            <span className="text-slate-300">Danger</span>
          </span>
        </div>
      </div>

      {/* Recessed Visualization Chamber */}
      <div
        className={`rounded-2xl p-4 sm:p-5 border transition-colors ${
          isDark
            ? 'bg-[#070912]/90 border-slate-800/80 shadow-inner'
            : 'bg-slate-50/90 border-slate-200/80'
        }`}
      >
        <div className="flex items-end justify-between gap-1.5 sm:gap-2.5 w-full">
          {dataset.map((slot, index) => {
            const isSelected = selectedIndex === index;

            // Deep vertical gradient styling: darker shade at bottom transitioning to rich status color at top
            let fillGradientClass =
              'bg-gradient-to-t from-[#02241b] via-[#059669] to-[#10b981] shadow-[0_0_12px_rgba(16,185,129,0.3)]';
            if (slot.status === 'warning') {
              fillGradientClass =
                'bg-gradient-to-t from-[#361404] via-[#d97706] to-[#f59e0b] shadow-[0_0_12px_rgba(245,158,11,0.3)]';
            } else if (slot.status === 'danger') {
              fillGradientClass =
                'bg-gradient-to-t from-[#3b070c] via-[#dc2626] to-[#ef4444] shadow-[0_0_16px_rgba(239,68,68,0.4)]';
            }

            return (
              <div
                key={slot.hour}
                onClick={() => setSelectedIndex(index)}
                className="flex-1 flex flex-col items-center cursor-pointer group select-none"
              >
                {/* White Indicator Dot over Active Column */}
                <div className="h-3 flex items-center justify-center mb-1.5">
                  {isSelected ? (
                    <span className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-white shadow-[0_0_8px_#ffffff] transition-transform duration-200" />
                  ) : (
                    <span className="w-1 h-1 rounded-full bg-transparent group-hover:bg-slate-600 transition-colors" />
                  )}
                </div>

                {/* Vertical Bar Meter Track Slot (Fully-filled Presentation with Rounded Capsule Track) */}
                <div
                  className={`w-full max-w-[44px] h-36 sm:h-44 rounded-2xl overflow-hidden flex flex-col justify-end transition-all duration-200 ${
                    isDark
                      ? isSelected
                        ? 'bg-[#181b2e] ring-1 ring-purple-400/40 shadow-md'
                        : 'bg-[#101322] group-hover:bg-[#151829]'
                      : isSelected
                      ? 'bg-slate-200 ring-1 ring-purple-400/50'
                      : 'bg-slate-200/80 group-hover:bg-slate-200'
                  }`}
                >
                  {/* Vertical Progress Bar Fill with Deep Vertical Gradient & Rounded Top */}
                  <div
                    className={`w-full rounded-2xl transition-all duration-500 ease-out ${fillGradientClass} ${
                      isSelected ? 'brightness-110' : 'opacity-95 group-hover:opacity-100'
                    }`}
                    style={{ height: `${Math.max(14, slot.height)}%` }}
                  />
                </div>

                {/* Hour Label */}
                <span
                  className={`mt-2 font-mono text-[11px] sm:text-xs transition-colors duration-150 ${
                    isSelected
                      ? 'text-white font-semibold'
                      : 'text-slate-500 group-hover:text-slate-300'
                  }`}
                >
                  {slot.hour}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Dynamic Telemetry Footer */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mt-4 pt-1 text-xs text-slate-400">
        <div className="font-medium text-slate-200 flex items-center gap-1.5">
          <span className="font-semibold text-white">{activeSlot.hour} WIB</span>
          <span
            className={`font-medium ${
              activeSlot.status === 'danger'
                ? 'text-rose-400'
                : activeSlot.status === 'warning'
                ? 'text-amber-400'
                : 'text-emerald-400'
            }`}
          >
            ({activeSlot.statusLabel})
          </span>
        </div>

        <div className="flex items-center gap-3 sm:gap-4 font-mono text-[11px] sm:text-xs text-slate-400">
          <span>
            Avg Distance: <span className="text-slate-200 font-medium">{activeSlot.distance} cm</span>
          </span>
          <span>
            Avg Pitch: <span className="text-slate-200 font-medium">{activeSlot.pitch}°</span>
          </span>
          <span>
            Fatigue Index: <span className="text-slate-200 font-medium">{activeSlot.risk}%</span>
          </span>
        </div>
      </div>
    </div>
  );
}
