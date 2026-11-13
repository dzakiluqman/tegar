import React, { useState } from 'react';
import { Target, Clock, ShieldCheck, Check, Sparkles, Cpu } from 'lucide-react';

export default function AiInsightsCard({
  timeFilter = 'today',
  isDark = true,
  aggregations = null,
  aiSummary = null,
  isLoading = false,
}) {
  const [acknowledged, setAcknowledged] = useState({});

  const toggleAcknowledge = (id) => {
    setAcknowledged((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const hasLogs = (aggregations && aggregations.totalCount > 0) || (aiSummary?.ml_forecast && aiSummary.ml_forecast.total_records > 0);

  // Generate dynamic, real-data AI insights
  let items = [];

  if (hasLogs) {
    if (aiSummary?.ml_forecast?.insights && aiSummary.ml_forecast.insights.length > 0) {
      items = aiSummary.ml_forecast.insights.map((ins, i) => {
        let IconComp = Target;
        let iconCol = 'text-rose-400';
        if (ins.category === 'Break Reminder') {
          IconComp = Clock;
          iconCol = 'text-amber-400';
        } else if (ins.category === 'Telemetry Summary') {
          IconComp = ShieldCheck;
          iconCol = 'text-emerald-400';
        } else if (ins.category === 'System Ready') {
          IconComp = Sparkles;
          iconCol = 'text-purple-400';
        }

        return {
          id: ins.id || `ml-tip-${i}`,
          category: ins.category,
          badgeClass: ins.badgeClass || 'bg-[#9764E9]/20 text-purple-300 border-[#9764E9]/30',
          icon: IconComp,
          iconColor: iconCol,
          title: ins.title,
          description: ins.description,
          actionLabel: ins.actionLabel || 'Details',
        };
      });
    } else {
      // 1. Posture Coaching Insight based on real Pitch
      const pitchVal = aggregations?.avgPitch || 0.0;
      if (pitchVal > 15) {
        items.push({
          id: 'real-tip-pitch',
          category: 'Posture Coaching',
          badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/30',
          icon: Target,
          iconColor: 'text-rose-400',
          title: 'Elevate Screen Advisory',
          description: `Cervical tilt averaged ${pitchVal}° during this period. Elevate your display monitor by ~3 cm to bring line-of-sight back to neutral.`,
          actionLabel: 'Calibrate',
        });
      } else {
        items.push({
          id: 'real-tip-pitch-good',
          category: 'Posture Coaching',
          badgeClass: 'bg-[#9764E9]/20 text-purple-300 border-[#9764E9]/30',
          icon: Target,
          iconColor: 'text-purple-400',
          title: 'Neutral Spine Alignment',
          description: `Average pitch held steady at ${pitchVal}°, within the ideal 0°–12° neutral ergonomic range. Keep your shoulders relaxed.`,
          actionLabel: 'Noted',
        });
      }

      // 2. Preemptive Micro-Break based on Peak Fatigue Hour
      const peakHour = aggregations?.peakHour || '10.00';
      const bahayaCount = aggregations?.bahayaCount || 0;
      items.push({
        id: 'real-tip-fatigue',
        category: 'Break Reminder',
        badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
        icon: Clock,
        iconColor: 'text-amber-400',
        title: 'Preemptive Micro-Break',
        description: `Telemetry shows slouch events concentrate around ${peakHour} WIB (${bahayaCount} critical alerts). A 3-minute stretch beforehand prevents postural drift.`,
        actionLabel: 'Set Break',
      });

      // 3. Telemetry & Hardware Summary
      items.push({
        id: 'real-tip-compliance',
        category: 'Telemetry Summary',
        badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
        icon: ShieldCheck,
        iconColor: 'text-emerald-400',
        title: 'Optimal Ergonomic Compliance',
        description: `Achieved ${aggregations?.complianceRate || 100}% compliance across ${aggregations?.totalCount || 0} telemetry records. Distance sensor average: ${aggregations?.avgDistance || 50} cm.`,
        actionLabel: 'Details',
      });
    }
  } else {
    // Standby guidance when database is empty (no fake data)
    items.push({
      id: 'setup-tip-1',
      category: 'Hardware Setup',
      badgeClass: 'bg-[#9764E9]/20 text-purple-300 border-[#9764E9]/30',
      icon: Cpu,
      iconColor: 'text-purple-400',
      title: 'Connect IoT Hardware',
      description: 'Plug your ESP8266 or ESP32-S3 via Micro USB. The system will detect your sensors and record real posture telemetry.',
      actionLabel: 'Connect',
    });
    items.push({
      id: 'setup-tip-2',
      category: 'Distance Sensor',
      badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
      icon: Target,
      iconColor: 'text-emerald-400',
      title: 'HC-SR04 Positioning',
      description: 'Mount the ultrasonic sensor flush below your screen. Optimal distance is 45–60 cm from your chest/eyes.',
      actionLabel: 'Guide',
    });
    items.push({
      id: 'setup-tip-3',
      category: 'AI Engine',
      badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
      icon: ShieldCheck,
      iconColor: 'text-amber-400',
      title: 'Zero Simulation Data Active',
      description: 'All mock and simulated streams have been removed. AI insights will generate dynamically once monitoring begins.',
      actionLabel: 'Ready',
    });
  }

  // If Supabase has an existing AI summary recommendation, display it at the top
  if (aiSummary?.recommendation_text) {
    items.unshift({
      id: 'ai-summary-rec',
      category: 'Daily AI Advice',
      badgeClass: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
      icon: Sparkles,
      iconColor: 'text-purple-400',
      title: 'Supabase AI Recommendation',
      description: aiSummary.recommendation_text,
      actionLabel: 'Apply',
    });
  }

  // Strict constraint: Exactly at most 3 items to preserve fixed card height & layout
  const displayItems = items.slice(0, 3);

  return (
    <div
      className={`rounded-3xl p-6 border backdrop-blur-md flex flex-col justify-between h-full transition-all duration-300 ${
        isDark
          ? 'bg-[#13141f]/95 border-[#232438]/90 text-white shadow-xl shadow-black/30'
          : 'bg-white/95 border-slate-200/90 text-slate-800 shadow-xl shadow-slate-200/50'
      }`}
    >
      {/* Header Area */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2.5">
          <Sparkles className="w-4 h-4 text-[#9764E9]" />
          <h2 className="font-semibold text-base sm:text-lg tracking-tight leading-snug">
            AI Actionable Insights
          </h2>
        </div>
      </div>

      {/* List-Structured AI Coach Recommendations (Strictly Max 3 Items) */}
      <div className="flex flex-col gap-3 my-auto">
        {displayItems.map((item) => {
          const isDone = acknowledged[item.id];
          const IconComponent = item.icon;

          return (
            <div
              key={item.id}
              className={`rounded-2xl p-3.5 sm:p-4 border transition-all duration-200 flex items-start gap-3.5 ${
                isDark
                  ? isDone
                    ? 'bg-[#090a10]/40 border-[#1c1d2e]/40 opacity-50'
                    : 'bg-[#090a10]/80 border-[#1c1d2e] hover:border-[#28293F]'
                  : isDone
                  ? 'bg-slate-100/60 border-slate-200 opacity-50'
                  : 'bg-slate-50/80 border-slate-200 shadow-sm hover:border-slate-300'
              }`}
            >
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                  isDark ? 'bg-[#13141f] border border-[#232438]' : 'bg-slate-200/60'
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
                    className={`text-[10px] font-mono px-2.5 py-0.5 rounded-lg border transition-all cursor-pointer flex items-center gap-1 ${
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
    </div>
  );
}
