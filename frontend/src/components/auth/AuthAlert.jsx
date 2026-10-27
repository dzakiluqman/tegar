import React from 'react';
import { AlertCircle, CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';

export default function AuthAlert({ type = 'error', message, onClose }) {
  if (!message) return null;

  const config = {
    error: {
      bg: 'bg-rose-500/10 border-rose-500/30 text-rose-300',
      icon: <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />,
      accent: 'text-rose-400',
    },
    success: {
      bg: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300',
      icon: <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />,
      accent: 'text-emerald-400',
    },
    warning: {
      bg: 'bg-amber-500/10 border-amber-500/30 text-amber-300',
      icon: <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />,
      accent: 'text-amber-400',
    },
    info: {
      bg: 'bg-indigo-500/10 border-indigo-500/30 text-indigo-300',
      icon: <Info className="w-4 h-4 text-indigo-400 shrink-0" />,
      accent: 'text-indigo-400',
    },
  }[type] || {
    bg: 'bg-zinc-800 border-zinc-700 text-zinc-300',
    icon: <Info className="w-4 h-4 text-zinc-400 shrink-0" />,
    accent: 'text-zinc-400',
  };

  return (
    <div
      role="alert"
      className={`flex items-start gap-3 p-3.5 rounded-xl border text-xs sm:text-sm font-sans transition-all duration-200 animate-auth-fade ${config.bg}`}
    >
      <div className="pt-0.5">{config.icon}</div>
      <div className="flex-1 font-medium leading-relaxed">{message}</div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="text-zinc-400 hover:text-zinc-200 transition-colors p-0.5 rounded-lg hover:bg-white/10"
          aria-label="Close alert"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
