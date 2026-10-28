import React, { useState } from 'react';
import { Target, Clock, ShieldCheck, Check, Sparkles, ArrowRight } from 'lucide-react';
import SensorGlyph from './SensorGlyph';

const insightsByFilter = {
  today: [
    {
      id: 'tip-1',
      category: 'Posture Coaching',
      badgeClass: 'bg-[#9764E9]/20 text-purple-300 border-[#9764E9]/30',
      icon: Target,
      iconColor: 'text-purple-400',
      title: 'Monitor Elevation Advisory',
      description: 'Cervical tilt peaked at 23.4° around 10.00 WIB. Elevate your screen by ~3 cm to maintain horizontal line-of-sight.',
      actionLabel: 'Calibrate',
    },
    {
      id: 'tip-2',
      category: 'Break Reminder',
      badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
      icon: Clock,
      iconColor: 'text-amber-400',
      title: 'Preemptive Micro-Break',
      description: 'Fatigue surges between 10.00 – 12.00 WIB. A 3-minute scapular retraction at 09.55 reduces spinal compressive stress by ~35%.',
      actionLabel: 'Set Break',
    },
    {
      id: 'tip-3',
      category: 'Telemetry Summary',
      badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
      icon: ShieldCheck,
      iconColor: 'text-emerald-400',
      title: 'Optimal Ergonomic Stride',
      description: 'Maintained 6h 48m (78.5%) of optimal posture today. Distance sensor confirmed stable 49.5 cm eye-to-screen distance.',
      actionLabel: 'Noted',
    },
  ],
  '7d': [
    {
      id: 'tip-4',
      category: 'Pattern Coaching',
      badgeClass: 'bg-[#9764E9]/20 text-purple-300 border-[#9764E9]/30',
      icon: Target,
      iconColor: 'text-purple-400',
      title: 'Mid-Morning Slump Pattern',
      description: 'Telemetry logs show recurring posture slumps around 10.00 on weekdays. Introduce hourly torso resets to break the cycle.',
      actionLabel: 'View Pattern',
    },
    {
      id: 'tip-5',
      category: 'Habit Milestone',
      badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
      icon: ShieldCheck,
      iconColor: 'text-emerald-400',
      title: 'Endurance Score +4.2%',
      description: 'Weekly upright compliance achieved 88.6%. Friday logged the highest sustained posture stability this week.',
      actionLabel: 'Details',
    },
    {
      id: 'tip-6',
      category: 'Ergonomic Tip',
      badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
      icon: Clock,
      iconColor: 'text-amber-400',
      title: 'Lumbar Cushion Calibration',
      description: 'Thursday showed higher torso deviations (19% slouch). Verify chair lumbar support height to maintain natural spine curve.',
      actionLabel: 'Check Chair',
    },
  ],
  '30d': [
    {
      id: 'tip-7',
      category: 'Monthly Growth',
      badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
      icon: ShieldCheck,
      iconColor: 'text-emerald-400',
      title: '30-Day Stability: 90.1%',
      description: 'Overall monthly compliance held steady at 90.1%. Average pitch deviation lowered from 14.2° to 9.5° over the last 4 weeks.',
      actionLabel: 'Summary',
    },
    {
      id: 'tip-8',
      category: 'Posture Coaching',
      badgeClass: 'bg-[#9764E9]/20 text-purple-300 border-[#9764E9]/30',
      icon: Target,
      iconColor: 'text-purple-400',
      title: 'Display Distance Discipline',
      description: 'Ultrasonic sensor average stabilized at 49.8 cm across 22 working days, remaining comfortably within the 45-60 cm safe band.',
      actionLabel: 'Calibrate',
    },
    {
      id: 'tip-9',
      category: 'Exercise Coach',
      badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
      icon: Clock,
      iconColor: 'text-amber-400',
      title: 'Thoracic Extension Routine',
      description: 'Consistent 10-rep daily thoracic extensions have measurably reduced cervical fatigue episodes by 28%.',
      actionLabel: 'Routine',
    },
  ],
};

export default function AiInsightsCard({ timeFilter = 'today', isDark = true }) {
  const [acknowledged, setAcknowledged] = useState({});

  const list = insightsByFilter[timeFilter] || insightsByFilter.today;

  const toggleAcknowledge = (id) => {
    setAcknowledged((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  return (
    <div
      className={`rounded-[28px] p-6 border backdrop-blur-md flex flex-col justify-between h-full transition-all duration-300 ${
        isDark
          ? 'bg-slate-900/60 border-slate-800/80 text-white shadow-xl shadow-black/20'
          : 'bg-white/90 border-slate-200 text-slate-900 shadow-xl shadow-slate-200/50'
      }`}
    >
      {/* Header Area */}
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <SensorGlyph className="w-4 h-4 text-[#9764E9]" />
          <h2 className="font-semibold text-base sm:text-lg tracking-tight leading-snug">
            AI Actionable Insights
          </h2>
        </div>

        <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-mono text-purple-300 bg-[#9764E9]/15 border border-[#9764E9]/30 rounded-full px-2.5 py-0.5">
          <Sparkles className="w-3 h-3 text-[#9764E9]" />
          Active Engine
        </span>
      </div>

      {/* List-Structured AI Coach Recommendations */}
      <div className="flex flex-col gap-3 my-auto">
        {list.map((item) => {
          const isDone = acknowledged[item.id];
          const IconComponent = item.icon;

          return (
            <div
              key={item.id}
              className={`rounded-2xl p-3.5 border transition-all duration-200 flex items-start gap-3 ${
                isDark
                  ? isDone
                    ? 'bg-[#0b0d18]/40 border-slate-800/40 opacity-60'
                    : 'bg-[#0e101f]/80 border-slate-800/70 hover:border-purple-500/30'
                  : isDone
                  ? 'bg-slate-100/60 border-slate-200 opacity-60'
                  : 'bg-white border-slate-200/90 shadow-sm hover:border-purple-400/40'
              }`}
            >
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                  isDark ? 'bg-slate-800/60' : 'bg-slate-100'
                }`}
              >
                <IconComponent className={`w-4 h-4 ${item.iconColor}`} />
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span
                    className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${item.badgeClass}`}
                  >
                    {item.category}
                  </span>

                  <button
                    onClick={() => toggleAcknowledge(item.id)}
                    className={`text-[10px] font-mono px-2 py-0.5 rounded-lg border transition-all cursor-pointer flex items-center gap-1 ${
                      isDone
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                        : isDark
                        ? 'bg-slate-800/60 text-slate-300 border-slate-700/60 hover:text-white hover:bg-slate-700/60'
                        : 'bg-slate-100 text-slate-600 border-slate-300 hover:text-slate-900'
                    }`}
                  >
                    {isDone ? (
                      <>
                        <Check className="w-2.5 h-2.5" />
                        <span>Done</span>
                      </>
                    ) : (
                      <span>{item.actionLabel}</span>
                    )}
                  </button>
                </div>

                <h3 className="text-xs sm:text-sm font-semibold tracking-tight text-white mb-0.5">
                  {item.title}
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-400 leading-relaxed line-clamp-2">
                  {item.description}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Subtle Footer Prompt */}
      <div className="pt-3 mt-1 border-t border-slate-800/40 flex items-center justify-between text-[11px] text-slate-400">
        <span>Continuous biomechanical telemetry processing</span>
        <span className="font-mono text-purple-300 text-[10px]">v2.4 Active</span>
      </div>
    </div>
  );
}
