import React from 'react';
import SensorGlyph from './SensorGlyph';

const distributionData = {
  today: {
    axisLabel: 'Hours',
    avgDuration: '7.6 hours / day',
    labelWidthClass: 'w-24 sm:w-28',
    rows: [
      { label: '08.00 - 10.00', upright: 85, slouch: 15 },
      { label: '10.00 - 12.00', upright: 91, slouch: 9 },
      { label: '12.00 - 14.00', upright: 89, slouch: 11 },
      { label: '14.00 - 16.00', upright: 88, slouch: 12 },
      { label: '16.00 - 18.00', upright: 79, slouch: 21 },
      { label: '18.00 - 20.00', upright: 88, slouch: 12 },
      { label: '20.00 - 22.00', upright: 87, slouch: 13 },
    ],
  },
  '7d': {
    axisLabel: 'Days',
    avgDuration: '7.8 hours / day',
    labelWidthClass: 'w-9 sm:w-10', // Compact width to eliminate excessive gap for day abbreviations
    rows: [
      { label: 'Mon', upright: 86, slouch: 14 },
      { label: 'Tue', upright: 89, slouch: 11 },
      { label: 'Wed', upright: 92, slouch: 8 },
      { label: 'Thu', upright: 81, slouch: 19 },
      { label: 'Fri', upright: 93, slouch: 7 },
      { label: 'Sat', upright: 94, slouch: 6 },
      { label: 'Sun', upright: 92, slouch: 8 },
    ],
  },
  '30d': {
    axisLabel: 'Date Range',
    avgDuration: '7.4 hours / day',
    labelWidthClass: 'w-22 sm:w-24',
    rows: [
      { label: 'Oct 01 - 04', upright: 84, slouch: 16 },
      { label: 'Oct 05 - 08', upright: 88, slouch: 12 },
      { label: 'Oct 09 - 12', upright: 90, slouch: 10 },
      { label: 'Oct 13 - 16', upright: 85, slouch: 15 },
      { label: 'Oct 17 - 20', upright: 91, slouch: 9 },
      { label: 'Oct 21 - 24', upright: 89, slouch: 11 },
      { label: 'Oct 25 - 28', upright: 92, slouch: 8 },
    ],
  },
};

export default function PostureDistributionCard({ timeFilter = 'today', isDark = true }) {
  const dataset = distributionData[timeFilter] || distributionData.today;

  return (
    <div
      className={`rounded-3xl p-6 border backdrop-blur-md flex flex-col justify-between h-full transition-all duration-300 ${
        isDark
          ? 'bg-[#13141f]/95 border-[#232438]/90 text-white shadow-xl shadow-black/30'
          : 'bg-white/95 border-slate-200/90 text-slate-800 shadow-xl shadow-slate-200/50'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2.5">
          <SensorGlyph className="w-4 h-4 text-[#9764E9]" />
          <h2 className="font-semibold text-base sm:text-lg tracking-tight leading-snug">
            Posture Distribution
          </h2>
        </div>

        {/* Legend */}
        <div className="flex items-center gap-3.5 text-xs text-slate-400 font-medium">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#9764E9]" />
            <span className="text-slate-300">Upright</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#2563eb]" />
            <span className="text-slate-300">Slouch</span>
          </span>
        </div>
      </div>

      {/* Axis Subtitle */}
      <div className="text-[11px] font-mono text-slate-500 mb-2">
        {dataset.axisLabel}
      </div>

      {/* 7 Progress Bar Rows with Dynamic Compact Label Spacing */}
      <div className="flex flex-col gap-2.5 my-auto">
        {dataset.rows.map((row) => (
          <div key={row.label} className="flex items-center gap-2.5 sm:gap-3 text-xs font-mono">
            {/* Dynamic Label Width to eliminate awkward whitespace on short labels like 'Mon' */}
            <span
              className={`${dataset.labelWidthClass} text-slate-400 text-[11px] sm:text-xs shrink-0 select-none`}
            >
              {row.label}
            </span>

            {/* Comparative Horizontal Progress Bar */}
            <div className={`flex-1 h-2.5 sm:h-3 rounded-full overflow-hidden flex shadow-inner ${isDark ? 'bg-[#090a10] border border-[#1c1d2e]' : 'bg-slate-200'}`}>
              {/* Upright Segment (Purple Gradient) */}
              <div
                className="bg-gradient-to-r from-[#28293F] to-[#9764E9] h-full transition-all duration-500 ease-out"
                style={{ width: `${row.upright}%` }}
                title={`Upright: ${row.upright}%`}
              />
              {/* Slouch Segment (Blue) */}
              <div
                className="bg-[#2563eb] h-full transition-all duration-500 ease-out"
                style={{ width: `${row.slouch}%` }}
                title={`Slouch: ${row.slouch}%`}
              />
            </div>

            {/* Percentage Display */}
            <span className="w-9 sm:w-10 text-right text-[11px] sm:text-xs text-slate-300 font-medium shrink-0">
              {row.upright}%
            </span>
          </div>
        ))}
      </div>

      {/* Footer Strip */}
      <div className={`flex items-center justify-between text-xs sm:text-sm text-slate-400 mt-5 pt-3 border-t ${isDark ? 'border-[#1c1d2e]' : 'border-slate-200'}`}>
        <span>Average Sitting Duration:</span>
        <span className="font-semibold text-slate-200 font-mono">
          {dataset.avgDuration}
        </span>
      </div>
    </div>
  );
}
