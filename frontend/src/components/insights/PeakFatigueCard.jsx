import React, { useState, useEffect, useMemo } from 'react';
import { Clock } from 'lucide-react';
import { getWIBHour } from '../../lib/mlPredictor';

const STANDARD_HOURS = [
  '08.00', '09.00', '10.00', '11.00', '12.00',
  '13.00', '14.00', '15.00', '16.00', '17.00'
];

function getDynamicDisplayHours(aggregations, aiSummary) {
  // 1. Gather all hours that have real logs
  const loggedHours = [];
  if (aggregations?.hourlyBuckets) {
    Object.keys(aggregations.hourlyBuckets).forEach((hStr) => {
      if (aggregations.hourlyBuckets[hStr]?.count > 0) {
        loggedHours.push(parseInt(hStr.split('.')[0], 10));
      }
    });
  }
  if (aiSummary?.ml_forecast?.all_hours_dataset) {
    aiSummary.ml_forecast.all_hours_dataset.forEach((item) => {
      if (item.hasData && !item.isPrediction && item.hour) {
        const h = parseInt(item.hour.split('.')[0], 10);
        if (!loggedHours.includes(h)) loggedHours.push(h);
      }
    });
  }

  const currentWibHour = getWIBHour(new Date());

  // If there are no logs at all:
  if (loggedHours.length === 0) {
    // Standard work hours 08:00 - 17:00
    if (currentWibHour >= 8 && currentWibHour <= 17) {
      return STANDARD_HOURS;
    }
    // If evening or night or early morning, center around current time so user sees active hour and upcoming hours
    let startH = Math.max(0, Math.min(14, currentWibHour - 5));
    return Array.from({ length: 10 }, (_, i) => {
      const h = startH + i;
      return `${h < 10 ? '0' : ''}${h}.00`;
    });
  }

  const minLog = Math.min(...loggedHours);
  const maxLog = Math.max(...loggedHours);

  // If all logs are within 08-17 and current hour is within 08-17, keep standard 08.00 - 17.00
  if (minLog >= 8 && maxLog <= 17 && currentWibHour >= 8 && currentWibHour <= 17) {
    return STANDARD_HOURS;
  }

  // Focus window around the active session / latest activity and current hour
  const activeFocus = Math.max(currentWibHour, maxLog);
  let startH = activeFocus - 5;
  if (startH < 0) startH = 0;
  if (startH > 14) startH = 14;

  if (minLog < startH && maxLog - minLog < 10) {
    startH = Math.max(0, minLog);
  }

  return Array.from({ length: 10 }, (_, i) => {
    const h = startH + i;
    return `${h < 10 ? '0' : ''}${h}.00`;
  });
}

export default function PeakFatigueCard({
  timeFilter = 'today',
  isDark = true,
  aggregations = null,
  aiSummary = null,
  isLoading = false,
}) {
  const [selectedIndex, setSelectedIndex] = useState(5);

  const displayHours = useMemo(() => {
    return getDynamicDisplayHours(aggregations, aiSummary);
  }, [aggregations, aiSummary]);

  // Construct dynamic dataset purely from real database aggregations or live ML predictor
  const dataset = displayHours.map((h) => {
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
        isPrediction: false,
      };
    }

    const mlSlot = aiSummary?.ml_forecast?.hourly_map?.[h];
    if (mlSlot && mlSlot.hasData) {
      return mlSlot;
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
      isPrediction: false,
    };
  });

  const fallbackSlot = {
    hour: displayHours[0] || '14.00',
    status: 'standby',
    statusLabel: 'Standby',
    distance: '--',
    pitch: '--',
    risk: 0,
    hasData: false,
    isPrediction: false,
  };
  const activeSlot = dataset[selectedIndex] || dataset[0] || fallbackSlot;

  // Default selection to current hour or peak hour if present in displayHours
  useEffect(() => {
    const curWib = getWIBHour(new Date());
    const curHStr = `${curWib < 10 ? '0' : ''}${curWib}.00`;
    const curIdx = displayHours.indexOf(curHStr);
    if (curIdx !== -1) {
      setSelectedIndex(curIdx);
    } else {
      const peakH = aggregations?.peakHour || aiSummary?.ml_forecast?.peak_hour;
      const peakIdx = displayHours.indexOf(peakH);
      if (peakIdx !== -1) {
        setSelectedIndex(peakIdx);
      } else if (selectedIndex >= dataset.length) {
        setSelectedIndex(0);
      }
    }
  }, [displayHours, aggregations?.peakHour, aiSummary?.ml_forecast?.peak_hour]);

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
            Avg Distance: <span className="text-slate-200 font-medium">{activeSlot?.isPrediction && activeSlot?.distance !== '--' ? `~${activeSlot?.distance}` : activeSlot?.distance ?? '--'} {activeSlot?.distance !== '--' && activeSlot?.distance !== null ? 'cm' : ''}</span>
          </span>
          <span>
            Avg Pitch: <span className="text-slate-200 font-medium">{activeSlot?.isPrediction && activeSlot?.pitch !== '--' ? `~${activeSlot?.pitch}` : activeSlot?.pitch ?? '--'}{activeSlot?.pitch !== '--' && activeSlot?.pitch !== null ? '°' : ''}</span>
          </span>
          <span>
            Fatigue Index: <span className="text-slate-200 font-medium">{activeSlot?.risk ?? 0}%</span>
          </span>
        </div>
      </div>
    </div>
  );
}
