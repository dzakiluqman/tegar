import React from 'react';
import { BarChart3 } from 'lucide-react';
import { getWIBHour } from '../../lib/mlPredictor';

export default function PostureDistributionCard({
  timeFilter = 'today',
  isDark = true,
  aggregations = null,
  isLoading = false,
}) {
  const total = aggregations?.totalCount || 0;
  const hasLogs = total > 0;

  // Build rows dynamically based on real aggregations
  let axisLabel = 'Hours';
  let labelWidthClass = 'w-24 sm:w-28';
  let rows = [];
  let avgDuration = hasLogs ? `${((total * 1.8) / 3600).toFixed(1)} hours logged` : '0 hours';

  if (timeFilter === 'today') {
    axisLabel = 'Time Blocks';
    labelWidthClass = 'w-24 sm:w-28';

    // Check if there are telemetry logs outside standard 08.00 - 22.00 hours, or if current time is outside
    const loggedHours = [];
    if (aggregations?.hourlyBuckets) {
      Object.keys(aggregations.hourlyBuckets).forEach((hStr) => {
        if (aggregations.hourlyBuckets[hStr]?.count > 0) {
          loggedHours.push(parseInt(hStr.split('.')[0], 10));
        }
      });
    }
    const currentWibHour = getWIBHour(new Date());
    const hasOutsideHours =
      loggedHours.some((h) => h < 8 || h >= 22) || currentWibHour < 8 || currentWibHour >= 22;

    const intervals = !hasOutsideHours
      ? [
          { label: '08.00 - 10.00', hours: ['08.00', '09.00'] },
          { label: '10.00 - 12.00', hours: ['10.00', '11.00'] },
          { label: '12.00 - 14.00', hours: ['12.00', '13.00'] },
          { label: '14.00 - 16.00', hours: ['14.00', '15.00'] },
          { label: '16.00 - 18.00', hours: ['16.00', '17.00'] },
          { label: '18.00 - 20.00', hours: ['18.00', '19.00'] },
          { label: '20.00 - 22.00', hours: ['20.00', '21.00'] },
        ]
      : [
          { label: '00.00 - 04.00', hours: ['00.00', '01.00', '02.00', '03.00'] },
          { label: '04.00 - 07.00', hours: ['04.00', '05.00', '06.00'] },
          { label: '07.00 - 10.00', hours: ['07.00', '08.00', '09.00'] },
          { label: '10.00 - 13.00', hours: ['10.00', '11.00', '12.00'] },
          { label: '13.00 - 16.00', hours: ['13.00', '14.00', '15.00'] },
          { label: '16.00 - 19.00', hours: ['16.00', '17.00', '18.00'] },
          { label: '19.00 - 24.00', hours: ['19.00', '20.00', '21.00', '22.00', '23.00'] },
        ];

    rows = intervals.map((intv) => {
      let intvSafe = 0;
      let intvTotal = 0;
      intv.hours.forEach((h) => {
        const b = aggregations?.hourlyBuckets?.[h];
        if (b) {
          intvSafe += b.safe;
          intvTotal += b.count;
        }
      });
      const upright = intvTotal > 0 ? Math.round((intvSafe / intvTotal) * 100) : 0;
      const slouch = intvTotal > 0 ? 100 - upright : 0;
      return {
        label: intv.label,
        upright,
        slouch,
        hasData: intvTotal > 0,
      };
    });
  } else if (timeFilter === '7d') {
    axisLabel = 'Days';
    labelWidthClass = 'w-9 sm:w-10';
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    rows = days.map((day) => {
      const upright = hasLogs ? Math.round(aggregations?.complianceRate ?? 100) : 0;
      const slouch = 100 - upright;
      return { label: day, upright, slouch, hasData: hasLogs };
    });
  } else {
    axisLabel = 'Date Ranges';
    labelWidthClass = 'w-22 sm:w-24';
    const periods = [
      'Day 01 - 04', 'Day 05 - 08', 'Day 09 - 12',
      'Day 13 - 16', 'Day 17 - 20', 'Day 21 - 24', 'Day 25 - 28'
    ];
    rows = periods.map((p) => {
      const upright = hasLogs ? Math.round(aggregations?.complianceRate ?? 100) : 0;
      const slouch = 100 - upright;
      return { label: p, upright, slouch, hasData: hasLogs };
    });
  }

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
          <BarChart3 className="w-4 h-4 text-[#9764E9]" />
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
        {axisLabel}
      </div>

      {/* 7 Progress Bar Rows with Dynamic Compact Label Spacing */}
      <div className="flex flex-col gap-2.5 my-auto">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center gap-2.5 sm:gap-3 text-xs font-mono">
            <span
              className={`${labelWidthClass} text-slate-400 text-[11px] sm:text-xs shrink-0 select-none`}
            >
              {row.label}
            </span>

            {/* Comparative Horizontal Progress Bar */}
            <div
              className={`flex-1 h-2.5 sm:h-3 rounded-full overflow-hidden flex shadow-inner ${
                isDark ? 'bg-[#090a10] border border-[#1c1d2e]' : 'bg-slate-200'
              }`}
            >
              <div
                className="bg-gradient-to-r from-[#28293F] to-[#9764E9] h-full transition-all duration-500 ease-out"
                style={{ width: `${row.hasData ? row.upright : 0}%` }}
                title={`Upright: ${row.upright}%`}
              />
              <div
                className="bg-[#2563eb] h-full transition-all duration-500 ease-out"
                style={{ width: `${row.hasData ? row.slouch : 0}%` }}
                title={`Slouch: ${row.slouch}%`}
              />
            </div>

            {/* Percentage Display */}
            <span className="w-9 sm:w-10 text-right text-[11px] sm:text-xs text-slate-300 font-medium shrink-0">
              {row.hasData ? `${row.upright}%` : '--'}
            </span>
          </div>
        ))}
      </div>

      {/* Footer Strip */}
      <div
        className={`flex items-center justify-between text-xs sm:text-sm text-slate-400 mt-5 pt-3 border-t ${
          isDark ? 'border-[#1c1d2e]' : 'border-slate-200'
        }`}
      >
        <span>Average Sitting Duration:</span>
        <span className="font-semibold text-slate-200 font-mono">
          {avgDuration}
        </span>
      </div>
    </div>
  );
}
