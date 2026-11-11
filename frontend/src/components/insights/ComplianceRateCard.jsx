import React from 'react';
import { ShieldCheck } from 'lucide-react';

// Format seconds into a friendly time string (e.g., '1h 12m' or '45m' or '0m')
const formatDuration = (totalSeconds) => {
  if (!totalSeconds || totalSeconds <= 0) return '0m';
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  return `${Math.max(1, minutes)}m`;
};

export default function ComplianceRateCard({
  timeFilter = 'today',
  isDark = true,
  aggregations = null,
  isLoading = false,
}) {
  const total = aggregations?.totalCount || 0;
  const safeCount = aggregations?.amanCount || 0;
  const warnCount = aggregations?.waspadaCount || 0;
  const dangerCount = aggregations?.bahayaCount || 0;

  // Real calculations
  const rate = total > 0 ? (aggregations?.complianceRate ?? 100.0) : 100.0;
  const safePct = total > 0 ? Number(((safeCount / total) * 100).toFixed(1)) : 100.0;
  const warnPct = total > 0 ? Number(((warnCount / total) * 100).toFixed(1)) : 0.0;
  const dangerPct = total > 0 ? Number(((dangerCount / total) * 100).toFixed(1)) : 0.0;

  // Estimated real duration (5.0 seconds per aggregated telemetry point)
  const safeTime = formatDuration(safeCount * 5.0);
  const warnTime = formatDuration(warnCount * 5.0);
  const dangerTime = formatDuration(dangerCount * 5.0);

  // Arc calculation for radius 68
  const radius = 68;
  const arcLength = Math.PI * radius; // ~213.63
  const strokeOffset = arcLength * (1 - rate / 100);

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
          <ShieldCheck className="w-4 h-4 text-[#9764E9]" />
          <h2 className="font-semibold text-base sm:text-lg tracking-tight leading-snug">
            Compliance Rate
          </h2>
        </div>
        {total > 0 && (
          <span className="text-xs font-mono text-purple-400 bg-purple-500/10 px-2.5 py-0.5 rounded-full border border-purple-500/20">
            {total} samples
          </span>
        )}
      </div>

      {/* Main Grid: Left Semicircular Gauge, Right Status Breakdown */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center my-auto">
        {/* Left Column: Semicircular Gauge (5 cols) */}
        <div className="md:col-span-5 flex flex-col items-center justify-center relative select-none">
          <svg viewBox="0 0 200 115" className="w-48 sm:w-56 overflow-visible">
            <defs>
              <linearGradient id="complianceGaugeGrad" x1="0" y1="1" x2="1" y2="0">
                <stop offset="0%" stopColor="#10b981" />
                <stop offset="60%" stopColor="#9764E9" />
                <stop offset="100%" stopColor="#c084fc" />
              </linearGradient>
              <filter id="gaugeGlow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="4" result="blur" />
                <feComposite in="SourceGraphic" in2="blur" operator="over" />
              </filter>
            </defs>

            {/* Background Track Arc */}
            <path
              d="M 32 95 A 68 68 0 0 1 168 95"
              fill="none"
              stroke={isDark ? '#1c1d2e' : '#e2e8f0'}
              strokeWidth="12"
              strokeLinecap="round"
            />

            {/* Glowing Accent Arc */}
            <path
              d="M 32 95 A 68 68 0 0 1 168 95"
              fill="none"
              stroke="url(#complianceGaugeGrad)"
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={arcLength}
              strokeDashoffset={strokeOffset}
              filter="url(#gaugeGlow)"
              className="transition-all duration-700 ease-out"
            />
          </svg>

          {/* Centered Gauge Percentage & Label */}
          <div className="absolute bottom-2 flex flex-col items-center">
            <div className="flex items-baseline">
              <span className="text-4xl sm:text-5xl font-bold tracking-tight text-white">
                {total > 0 ? rate : '--'}
              </span>
              {total > 0 && (
                <span className="text-xl sm:text-2xl font-light text-purple-400 ml-0.5">%</span>
              )}
            </div>
            <span className="text-xs sm:text-sm text-slate-400 font-medium mt-0.5">
              {total > 0 ? 'Optimal Posture' : 'Standby Mode'}
            </span>
          </div>
        </div>

        {/* Right Column: Stacked Status Cards (7 cols) */}
        <div className="md:col-span-7 flex flex-col gap-2.5 w-full">
          {/* Safe Row */}
          <div
            className={`rounded-2xl px-4 py-3 border flex items-center justify-between transition-colors ${
              isDark
                ? 'bg-[#090a10] border-[#1c1d2e]'
                : 'bg-white border-slate-200 shadow-sm'
            }`}
          >
            <span className="px-3.5 py-1 rounded-full text-xs font-medium bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
              Safe
            </span>
            <span className="text-sm sm:text-base font-semibold text-white font-mono">
              {total > 0 ? safeTime : '--'}
            </span>
            <span className="text-xs sm:text-sm text-slate-400 font-mono">
              {total > 0 ? `${safePct}%` : '--%'}
            </span>
          </div>

          {/* Warning Row */}
          <div
            className={`rounded-2xl px-4 py-3 border flex items-center justify-between transition-colors ${
              isDark
                ? 'bg-[#090a10] border-[#1c1d2e]'
                : 'bg-white border-slate-200 shadow-sm'
            }`}
          >
            <span className="px-3.5 py-1 rounded-full text-xs font-medium bg-amber-500/20 text-amber-400 border border-amber-500/30">
              Warning
            </span>
            <span className="text-sm sm:text-base font-semibold text-white font-mono">
              {total > 0 ? warnTime : '--'}
            </span>
            <span className="text-xs sm:text-sm text-slate-400 font-mono">
              {total > 0 ? `${warnPct}%` : '--%'}
            </span>
          </div>

          {/* Danger Row */}
          <div
            className={`rounded-2xl px-4 py-3 border flex items-center justify-between transition-colors ${
              isDark
                ? 'bg-[#090a10] border-[#1c1d2e]'
                : 'bg-white border-slate-200 shadow-sm'
            }`}
          >
            <span className="px-3.5 py-1 rounded-full text-xs font-medium bg-rose-500/20 text-rose-400 border border-rose-500/30">
              Danger
            </span>
            <span className="text-sm sm:text-base font-semibold text-white font-mono">
              {total > 0 ? dangerTime : '--'}
            </span>
            <span className="text-xs sm:text-sm text-slate-400 font-mono">
              {total > 0 ? `${dangerPct}%` : '--%'}
            </span>
          </div>
        </div>
      </div>

      {/* Multi-Color Segmented Bottom Progress Bar */}
      <div
        className={`w-full h-2.5 sm:h-3 rounded-full overflow-hidden flex mt-5 ${
          isDark ? 'bg-[#090a10] border border-[#1c1d2e]' : 'bg-slate-200'
        }`}
      >
        <div
          className="bg-[#10b981] h-full transition-all duration-500 ease-out"
          style={{ width: `${total > 0 ? safePct : 0}%` }}
          title={`Safe: ${safePct}%`}
        />
        <div
          className="bg-[#f59e0b] h-full transition-all duration-500 ease-out"
          style={{ width: `${total > 0 ? warnPct : 0}%` }}
          title={`Warning: ${warnPct}%`}
        />
        <div
          className="bg-[#ef4444] h-full transition-all duration-500 ease-out"
          style={{ width: `${total > 0 ? dangerPct : 0}%` }}
          title={`Danger: ${dangerPct}%`}
        />
      </div>
    </div>
  );
}
