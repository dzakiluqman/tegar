import React, { useState, useEffect } from 'react';
import { Clock } from 'lucide-react';

const STANDARD_HOURS = [
  '08.00', '09.00', '10.00', '11.00', '12.00',
  '13.00', '14.00', '15.00', '16.00', '17.00'
];

export default function PeakFatigueCard({
  timeFilter = 'today',
  isDark = true,
  aggregations = null,
  aiSummary = null,
  isLoading = false,
}) {
  const [selectedIndex, setSelectedIndex] = useState(5);

  // Construct dynamic dataset purely from real database aggregations or live ML predictor
  const mlSlots = aiSummary?.ml_forecast?.dataset;
  const dataset = STANDARD_HOURS.map((h, idx) => {
    const bucket = aggregations?.hourlyBuckets?.[h];
    if (bucket && bucket.count > 0) {
      const avgDist =
        bucket.distances.length > 0
          ? Number((bucket.distances.reduce((a, b) => a + b, 0) / bucket.distances.length).toFixed(1))
          : 50.0;
      const avgPitch =
        bucket.pitches.length > 0
          ? Number((bucket.pitches.reduce((a, b) => a + b, 0) / bucket.pitches.length).toFixed(1))
          : 0.0;
      const dangerPct = (bucket.danger / bucket.count) * 100;
      const warnPct = (bucket.warning / bucket.count) * 100;

      let status = 'safe';
      let statusLabel = 'Safe';
      if (bucket.danger > 0) {
        status = 'danger';
        statusLabel = 'Danger';
      } else if (bucket.warning > 0) {
        status = 'warning';
        statusLabel = 'Warning';
      }

      const risk = Math.min(100, Math.round(dangerPct + warnPct * 0.5));
      const height = Math.min(95, Math.max(18, Math.round(dangerPct * 0.8 + (avgPitch / 30) * 35)));

      return {
        hour: h,
        height,
        status,
        statusLabel,
        distance: avgDist,
        pitch: avgPitch,
        risk,
        hasData: true,
      };
    }

    if (mlSlots && mlSlots[idx] && mlSlots[idx].hasData) {
      return mlSlots[idx];
    }

    // Default standby for hours without real logged data
    return {
      hour: h,
      height: 14,
      status: 'standby',
      statusLabel: 'Standby',
      distance: '--',
      pitch: '--',
      risk: 0,
      hasData: false,
    };
  });

  const fallbackSlot = {
    hour: '14.00',
    status: 'standby',
    statusLabel: 'Standby',
    distance: '--',
    pitch: '--',
    risk: 0,
    hasData: false,
  };
  const activeSlot = dataset[selectedIndex] || dataset[0] || fallbackSlot;

  useEffect(() => {
    if (selectedIndex >= dataset.length) {
      setSelectedIndex(0);
    }
  }, [dataset.length, selectedIndex]);

  const totalRecords = aggregations?.totalCount || aiSummary?.ml_forecast?.total_records || 0;
  const hasAnyLogs = totalRecords > 0;

  return (
    <div
      className={`rounded-3xl p-6 border backdrop-blur-md flex flex-col justify-between h-full transition-all duration-300 ${
        isDark
          ? 'bg-[#13141f]/95 border-[#232438]/90 text-white shadow-xl shadow-black/30'
          : 'bg-white/95 border-slate-200/90 text-slate-800 shadow-xl shadow-slate-200/50'
      }`}
    >
      {/* Header Area */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5">
            <Clock className="w-4 h-4 text-[#9764E9]" />
          </div>
          <div>
            <h2 className="font-semibold text-base sm:text-lg tracking-tight leading-snug">
              Peak Fatigue Hours Prediction
            </h2>
            <p className="text-xs text-slate-400 font-normal mt-0.5">
              {hasAnyLogs
                ? `Real Machine Learning analysis based on ${totalRecords} telemetry records.`
                : 'Standby mode: Live IoT hardware telemetry will populate fatigue forecasting.'}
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
        className={`rounded-2xl p-4 sm:p-5 border transition-colors relative ${
          isDark
            ? 'bg-[#090a10] border-[#1c1d2e] shadow-inner'
            : 'bg-slate-50 border-slate-200'
        }`}
      >
        <div className="flex items-end justify-between gap-1.5 sm:gap-2.5 w-full">
          {dataset.map((slot, index) => {
            const isSelected = selectedIndex === index;

            // Deep vertical gradient styling based on real status
            let fillGradientClass =
              'bg-gradient-to-t from-[#02241b] via-[#059669] to-[#10b981] shadow-[0_0_12px_rgba(16,185,129,0.3)]';
            if (slot.status === 'warning') {
              fillGradientClass =
                'bg-gradient-to-t from-[#361404] via-[#d97706] to-[#f59e0b] shadow-[0_0_12px_rgba(245,158,11,0.3)]';
            } else if (slot.status === 'danger') {
              fillGradientClass =
                'bg-gradient-to-t from-[#3b070c] via-[#dc2626] to-[#ef4444] shadow-[0_0_16px_rgba(239,68,68,0.4)]';
            } else if (slot.status === 'standby') {
              fillGradientClass = 'bg-gradient-to-t from-slate-900 to-slate-800 opacity-40';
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

                {/* Vertical Bar Meter Track Slot */}
                <div
                  className={`w-full max-w-[44px] h-36 sm:h-44 rounded-2xl overflow-hidden flex flex-col justify-end transition-all duration-200 ${
                    isDark
                      ? isSelected
                        ? 'bg-[#1c1d2e] ring-1 ring-purple-400/40 shadow-md'
                        : 'bg-[#111220] group-hover:bg-[#161728]'
                      : isSelected
                      ? 'bg-slate-200 ring-1 ring-purple-400/50'
                      : 'bg-slate-200/80 group-hover:bg-slate-200'
                  }`}
                >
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
          <span className="font-semibold text-white">{activeSlot?.hour || '--'} WIB</span>
          <span
            className={`font-medium ${
              activeSlot?.status === 'danger'
                ? 'text-rose-400'
                : activeSlot?.status === 'warning'
                ? 'text-amber-400'
                : activeSlot?.status === 'safe'
                ? 'text-emerald-400'
                : 'text-slate-500'
            }`}
          >
            ({activeSlot?.statusLabel || 'Standby'})
          </span>
        </div>

        <div className="flex items-center gap-3 sm:gap-4 font-mono text-[11px] sm:text-xs text-slate-400">
          <span>
            Avg Distance: <span className="text-slate-200 font-medium">{activeSlot?.distance ?? '--'} {activeSlot?.distance !== '--' && activeSlot?.distance !== null ? 'cm' : ''}</span>
          </span>
          <span>
            Avg Pitch: <span className="text-slate-200 font-medium">{activeSlot?.pitch ?? '--'}{activeSlot?.pitch !== '--' && activeSlot?.pitch !== null ? '°' : ''}</span>
          </span>
          <span>
            Fatigue Index: <span className="text-slate-200 font-medium">{activeSlot?.risk ?? 0}%</span>
          </span>
        </div>
      </div>
    </div>
  );
}
