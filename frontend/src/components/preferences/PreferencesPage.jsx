import React, { useState, useEffect } from 'react';
import {
  Bell,
  Sun,
  Moon,
  ChevronDown,
  LayoutGrid,
  TrendingUp,
  Network,
  Sliders,
  LogOut,
  Check,
  CheckCircle2,
  Volume2,
  VolumeX,
  User,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

const DEFAULT_PREFERENCES = {
  // Posture Sensitivity: 'relaxed' | 'balanced' | 'strict'
  sensitivityLevel: 'balanced',
  // Notifications & Sound
  desktopNotifications: false,
  soundAlerts: true,
  // Appearance
  themeMode: 'dark',
};

export default function PreferencesPage({ onNavigateTab }) {
  const { user, profile, signOut, navigateTo } = useAuth();

  const [isDark, setIsDark] = useState(() => {
    const saved = localStorage.getItem('tegar_theme');
    return saved !== 'light';
  });

  const [logoError, setLogoError] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);

  // Toast feedback state
  const [toast, setToast] = useState(null);

  // Preferences State with localStorage persistence
  const [prefs, setPrefs] = useState(() => {
    try {
      const saved = localStorage.getItem('tegar_preferences');
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          ...DEFAULT_PREFERENCES,
          ...parsed,
          sensitivityLevel: parsed.sensitivityLevel || parsed.sensitivityMode || 'balanced',
          soundAlerts:
            parsed.soundAlerts !== undefined
              ? parsed.soundAlerts
              : parsed.buzzerEnabled !== undefined
              ? parsed.buzzerEnabled
              : true,
        };
      }
    } catch {}
    return DEFAULT_PREFERENCES;
  });

  const [isSaving, setIsSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  // Sync theme changes with DOM and localStorage
  const toggleTheme = (targetTheme = null) => {
    setIsDark((prev) => {
      const next = targetTheme !== null ? targetTheme === 'dark' : !prev;
      localStorage.setItem('tegar_theme', next ? 'dark' : 'light');
      if (next) {
        document.documentElement.classList.add('dark');
        document.body.classList.remove('light-theme');
      } else {
        document.documentElement.classList.remove('dark');
        document.body.classList.add('light-theme');
      }
      setPrefs((p) => ({ ...p, themeMode: next ? 'dark' : 'light' }));
      return next;
    });
  };

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
      document.body.classList.remove('light-theme');
    } else {
      document.documentElement.classList.remove('dark');
      document.body.classList.add('light-theme');
    }
  }, [isDark]);

  // Profile data fallback
  const userName =
    profile?.full_name ||
    user?.user_metadata?.full_name ||
    (user?.email ? user.email.split('@')[0] : 'Operator');
  const userEmail = user?.email || profile?.email || 'operator@tegar.io';
  const userInitial = (userName?.[0] || 'U').toUpperCase();

  // Navigation tabs: Overview, Insights, Devices, Preferences
  const navTabs = ['Overview', 'Insights', 'Devices', 'Preferences'];
  const activeTab = 'Preferences';

  const handleTabClick = (tab) => {
    if (tab === 'Overview' || tab === 'Dashboard') {
      if (onNavigateTab) onNavigateTab('Overview');
      if (navigateTo) navigateTo('dashboard');
    } else if (tab === 'Insights') {
      if (onNavigateTab) onNavigateTab('Insights');
      if (navigateTo) navigateTo('insights');
    } else if (tab === 'Devices') {
      if (onNavigateTab) onNavigateTab('Devices');
      if (navigateTo) navigateTo('devices');
    } else if (tab === 'Preferences') {
      if (onNavigateTab) onNavigateTab('Preferences');
      if (navigateTo) navigateTo('preferences');
    } else if (onNavigateTab) {
      onNavigateTab(tab);
    }
  };

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, 3000);
  };

  const handleUpdate = (key, value) => {
    setPrefs((prev) => ({ ...prev, [key]: value }));
    setIsDirty(true);
  };

  // Save Preferences to localStorage
  const handleSave = () => {
    setIsSaving(true);
    try {
      localStorage.setItem('tegar_preferences', JSON.stringify(prefs));
      setIsDirty(false);
      showToast('Preferences updated successfully');
    } catch {
      showToast('Failed to save preferences locally', 'error');
    } finally {
      setTimeout(() => setIsSaving(false), 250);
    }
  };

  // Reset Preferences to Defaults
  const handleReset = () => {
    setPrefs(DEFAULT_PREFERENCES);
    setIsDirty(true);
    showToast('Reset to default values', 'info');
  };

  // Clean Theme Tokens Matching Existing System
  const theme = {
    bg: isDark ? 'bg-[#090d16]' : 'bg-[#f4f6fa]',
    text: isDark ? 'text-white' : 'text-slate-900',
    card: isDark
      ? 'bg-[#10121d] border-[#1f2233] text-white shadow-xl shadow-black/20'
      : 'bg-white/95 border-slate-200/90 text-slate-800 shadow-xl shadow-slate-200/50',
    innerBox: isDark ? 'bg-[#090a10] border-[#1c1d2e]' : 'bg-slate-50 border-slate-200',
    sidebar: isDark ? 'bg-[#10121d] border-[#1f2233]' : 'bg-white/95 border-slate-200/90 shadow-md',
    navInactive: isDark
      ? 'border-[#232438] bg-[#13141f]/80 text-slate-300 hover:text-white hover:bg-slate-800/60'
      : 'border-slate-200 bg-white/90 text-slate-600 hover:text-slate-900 shadow-sm',
    muted: isDark ? 'text-slate-400' : 'text-slate-500',
    dropdown: isDark
      ? 'bg-[#161726] border-[#28293F] text-slate-200 shadow-2xl'
      : 'bg-white border-slate-200 text-slate-800 shadow-2xl',
  };

  return (
    <div
      className={`min-h-screen ${theme.bg} ${theme.text} font-['Poppins'] transition-colors duration-300 flex flex-col p-4 sm:p-6 lg:p-8 select-none relative`}
    >
      {/* Toast Feedback Notification */}
      {toast && (
        <div className="fixed top-5 right-5 z-50 animate-in fade-in slide-in-from-top-3 duration-200 pointer-events-none">
          <div
            className={`flex items-center gap-2.5 px-4 py-2.5 rounded-2xl border text-sm font-medium shadow-2xl backdrop-blur-md ${
              toast.type === 'error'
                ? 'bg-[#2a0e12]/95 border-rose-500/40 text-rose-300'
                : 'bg-[#0d2218]/95 border-emerald-500/40 text-emerald-300'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      {/* TOP HEADER BAR */}
      <header className="w-full flex flex-col md:flex-row items-center justify-between gap-4 mb-8">
        <div className="flex items-center gap-4 sm:gap-6 flex-wrap w-full md:w-auto">
          <div className="w-11 h-11 rounded-full overflow-hidden flex items-center justify-center bg-gradient-to-br from-[#28293F] to-[#9764E9] shadow-md shadow-[#9764E9]/20 shrink-0 border border-purple-400/20">
            {!logoError ? (
              <img
                src="/assets/logo-tegar.webp"
                alt="TEGAR Logo"
                width="44"
                height="44"
                decoding="async"
                className="w-full h-full object-cover"
                onError={() => setLogoError(true)}
              />
            ) : (
              <span className="font-bold text-white text-base">T</span>
            )}
          </div>

          <nav className="flex items-center gap-2.5 p-0.5">
            {navTabs.map((tab) => {
              const isActive = activeTab === tab;
              return (
                <button
                  key={tab}
                  onClick={() => handleTabClick(tab)}
                  className={`rounded-full px-5 py-2 text-sm font-medium transition-all duration-200 cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-gradient-to-r from-[#28293F] to-[#9764E9] text-white border border-purple-400/30 shadow-[0_2px_12px_rgba(151,100,233,0.3)]'
                      : `${theme.navInactive} border`
                  }`}
                >
                  {tab}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-3 sm:gap-4 ml-auto relative">
          <div className="relative">
            <button
              onClick={() => {
                setIsNotificationsOpen(!isNotificationsOpen);
                setIsProfileOpen(false);
              }}
              className={`w-10 h-10 rounded-full border flex items-center justify-center transition-all cursor-pointer relative ${theme.navInactive}`}
              title="Notifications"
            >
              <Bell className="w-4 h-4" />
            </button>
          </div>

          <div
            onClick={() => toggleTheme()}
            className={`w-[72px] h-10 rounded-full border flex items-center p-1 cursor-pointer transition-all duration-300 relative select-none ${
              isDark ? 'border-[#232438] bg-[#13141f]' : 'border-slate-200 bg-slate-100 shadow-inner'
            }`}
            title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            <div
              className={`w-8 h-8 rounded-full bg-gradient-to-r from-[#28293F] to-[#9764E9] flex items-center justify-center text-white shadow-md transform transition-transform duration-300 ease-out ${
                isDark ? 'translate-x-0' : 'translate-x-[32px]'
              }`}
            >
              {isDark ? (
                <Moon className="w-4 h-4 text-purple-200" />
              ) : (
                <Sun className="w-4 h-4 text-amber-300" />
              )}
            </div>
            <div className="absolute inset-0 flex items-center justify-between px-2.5 pointer-events-none">
              <Moon className={`w-3.5 h-3.5 transition-opacity ${isDark ? 'opacity-0' : 'opacity-40 text-slate-600'}`} />
              <Sun className={`w-3.5 h-3.5 transition-opacity ${isDark ? 'opacity-40 text-slate-400' : 'opacity-0'}`} />
            </div>
          </div>

          <div className="relative">
            <div
              onClick={() => {
                setIsProfileOpen(!isProfileOpen);
                setIsNotificationsOpen(false);
              }}
              className={`rounded-full border flex items-center gap-2.5 py-1.5 pl-1.5 pr-3.5 cursor-pointer transition-all duration-200 ${theme.navInactive}`}
            >
              <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#7c3aed] to-[#9764E9] text-white font-semibold text-xs flex items-center justify-center shadow-sm">
                {userInitial}
              </div>
              <div className="flex flex-col text-left leading-tight">
                <span className="text-xs font-semibold">{userName}</span>
                <span className={`text-[10px] ${theme.muted} font-normal`}>{userEmail}</span>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 ml-1" />
            </div>

            {isProfileOpen && (
              <div
                className={`absolute right-0 mt-2 w-56 rounded-2xl border p-2 z-50 animate-in fade-in slide-in-from-top-2 duration-150 ${theme.dropdown}`}
              >
                <div className="px-3 py-2 border-b border-slate-800/40 mb-1">
                  <p className="text-xs font-semibold">{userName}</p>
                  <p className="text-[10px] text-slate-400">{userEmail}</p>
                </div>
                <button
                  onClick={signOut}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs text-rose-400 hover:bg-rose-500/10 rounded-xl transition-colors cursor-pointer text-left"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Logout</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* MAIN CONTENT AREA */}
      <div className="w-full flex flex-col lg:flex-row gap-6 items-start">
        {/* Left Vertical App Navigation Rail */}
        <aside
          className={`hidden lg:flex w-16 rounded-[34px] border ${theme.sidebar} flex-col items-center justify-between py-6 self-stretch min-h-[580px] shrink-0 transition-all`}
        >
          <div className="flex flex-col items-center gap-4">
            <button
              onClick={() => handleTabClick('Overview')}
              className="w-11 h-11 rounded-full text-slate-400 hover:text-white hover:bg-slate-800/40 flex items-center justify-center transition-all cursor-pointer"
              title="Overview Dashboard"
            >
              <LayoutGrid className="w-5 h-5" />
            </button>

            <button
              onClick={() => handleTabClick('Insights')}
              className="w-11 h-11 rounded-full text-slate-400 hover:text-white hover:bg-slate-800/40 flex items-center justify-center transition-all cursor-pointer"
              title="Insights & Analytics"
            >
              <TrendingUp className="w-5 h-5" />
            </button>

            <button
              onClick={() => handleTabClick('Devices')}
              className="w-11 h-11 rounded-full text-slate-400 hover:text-white hover:bg-slate-800/40 flex items-center justify-center transition-all cursor-pointer"
              title="Devices Management"
            >
              <Network className="w-5 h-5" />
            </button>

            {/* Active Preferences Nav Item */}
            <div
              className="w-12 h-12 rounded-full bg-gradient-to-br from-[#28293F] to-[#9764E9] border border-purple-400/30 text-white flex items-center justify-center shadow-lg shadow-[#9764E9]/30 cursor-pointer transition-transform hover:scale-105"
              title="Preferences"
            >
              <Sliders className="w-5 h-5 text-white" />
            </div>
          </div>

          <button
            onClick={signOut}
            title="Sign out of Account"
            className="p-2.5 rounded-full text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </aside>

        {/* Preferences Main Content Area */}
        <div className="flex-1 w-full flex flex-col gap-6">
          {/* Page Heading & Primary Save Button */}
          <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-1">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Preferences
              </h1>
              <p className={`text-xs sm:text-sm ${theme.muted} mt-1`}>
                Manage your system settings, posture thresholds, and notifications.
              </p>
            </div>

            <div className="flex items-center gap-3">
              {isDirty && (
                <button
                  onClick={handleReset}
                  className="px-4 py-2 rounded-full text-xs font-medium text-slate-400 hover:text-white transition-colors cursor-pointer"
                >
                  Reset
                </button>
              )}

              {/* Primary [ Save Changes ] Button */}
              <button
                onClick={handleSave}
                disabled={isSaving}
                className="px-6 py-2.5 rounded-full text-xs sm:text-sm font-medium transition-all duration-200 cursor-pointer flex items-center gap-2 bg-gradient-to-r from-[#28293F] to-[#9764E9] text-white shadow-lg shadow-[#9764E9]/25 hover:shadow-[#9764E9]/40 hover:scale-[1.02] active:scale-[0.98] border border-purple-400/30 shrink-0 disabled:opacity-70 disabled:cursor-not-allowed"
              >
                <Check className="w-4 h-4" />
                <span>{isSaving ? 'Saving...' : 'Save Changes'}</span>
              </button>
            </div>
          </div>

          {/* Balanced 2-Column Clean Bento-Grid */}
          <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* LEFT COLUMN: Account Profile & Appearance Mode (6 cols) */}
            <div className="lg:col-span-6 flex flex-col gap-6">
              {/* 1. Account Profile Card */}
              <div className={`rounded-3xl p-6 sm:p-7 border ${theme.card} flex flex-col justify-between`}>
                <div>
                  <div className="flex items-center gap-2.5 mb-5">
                    <User className="w-4 h-4 text-[#9764E9]" />
                    <h2 className="font-semibold text-base sm:text-lg tracking-tight text-white">
                      Account Profile
                    </h2>
                  </div>

                  {/* Profile Summary Row */}
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-full bg-gradient-to-br from-[#7c3aed] to-[#9764E9] text-white font-semibold text-base flex items-center justify-center shadow-md shrink-0">
                      {userInitial}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-white truncate">
                          {userName}
                        </h3>
                        <span className="text-[11px] font-medium text-purple-300 bg-purple-500/10 px-2.5 py-0.5 rounded-full border border-purple-500/20 shrink-0">
                          Operator
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 font-mono truncate mt-0.5">
                        {userEmail}
                      </p>
                    </div>
                  </div>

                  {/* Clean Metadata Rows */}
                  <div className="mt-6 pt-5 border-t border-[#1f2233] space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-400">Authentication</span>
                      <span className="text-slate-200">Supabase Cloud Auth</span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-400">Account Status</span>
                      <span className="text-emerald-400 font-medium flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                        Verified & Active
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-400">Hardware Gateway</span>
                      <span className="text-slate-200">TEGAR IoT NodeMCU</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. Appearance & Theme Mode Card */}
              <div className={`rounded-3xl p-6 sm:p-7 border ${theme.card} flex flex-col justify-between`}>
                <div>
                  <div className="flex items-center gap-2.5 mb-5">
                    <Sun className="w-4 h-4 text-[#9764E9]" />
                    <h2 className="font-semibold text-base sm:text-lg tracking-tight text-white">
                      Appearance & Theme
                    </h2>
                  </div>

                  {/* Theme Selector Row */}
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-medium text-white">Interface Theme</h3>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Select your preferred workspace lighting mode.
                      </p>
                    </div>

                    <div className="bg-[#090a10] border border-[#1f2233] p-1 rounded-full inline-flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleTheme('dark')}
                        className={`px-3 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer ${
                          isDark
                            ? 'bg-gradient-to-r from-[#28293F] to-[#9764E9] text-white shadow-sm'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <Moon className="w-3.5 h-3.5" />
                        <span>Dark</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleTheme('light')}
                        className={`px-3 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer ${
                          !isDark
                            ? 'bg-gradient-to-r from-[#28293F] to-[#9764E9] text-white shadow-sm'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <Sun className="w-3.5 h-3.5" />
                        <span>Light</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: Posture Sensitivity Level & Notifications & Sound (6 cols) */}
            <div className="lg:col-span-6 flex flex-col gap-6">
              {/* 3. Posture Sensitivity Level */}
              <div className={`rounded-3xl p-6 sm:p-7 border ${theme.card} flex flex-col justify-between`}>
                <div>
                  <div className="flex items-center gap-2.5 mb-4">
                    <SlidersHorizontal className="w-4 h-4 text-[#9764E9]" />
                    <h2 className="font-semibold text-base sm:text-lg tracking-tight text-white">
                      Posture Sensitivity
                    </h2>
                  </div>

                  <p className="text-xs text-slate-400 mb-4">
                    Choose how strictly the AI monitors your ergonomic posture.
                  </p>

                  {/* Sleek Segmented Level Switcher */}
                  <div className="w-full bg-[#090a10] border border-[#1f2233] p-1 rounded-full grid grid-cols-3 gap-1">
                    {['relaxed', 'balanced', 'strict'].map((level) => {
                      const isSelected = prefs.sensitivityLevel === level;
                      return (
                        <button
                          key={level}
                          type="button"
                          onClick={() => handleUpdate('sensitivityLevel', level)}
                          className={`py-2 text-xs font-medium rounded-full capitalize transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-gradient-to-r from-[#28293F] to-[#9764E9] text-white shadow-md'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {level}
                        </button>
                      );
                    })}
                  </div>

                  {/* Clean Sensitivity Details Box */}
                  <div className="mt-4 p-4 rounded-2xl bg-[#090a10] border border-[#1c1d2e] space-y-3">
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {prefs.sensitivityLevel === 'relaxed' &&
                        'Tolerates natural movement and casual shifts. Best for prolonged study or relaxed desk sessions.'}
                      {prefs.sensitivityLevel === 'balanced' &&
                        'Standard ergonomic posture discipline balanced with everyday comfort. Recommended for typical work sessions.'}
                      {prefs.sensitivityLevel === 'strict' &&
                        'High-precision posture enforcement for optimal spinal alignment. Alerts trigger quickly upon slouching.'}
                    </p>

                    <div className="pt-3 border-t border-[#1f2233] space-y-2 text-xs">
                      <div className="flex items-center justify-between text-slate-400">
                        <span>Safe Distance Threshold</span>
                        <span className="text-slate-200 font-mono">
                          {prefs.sensitivityLevel === 'relaxed'
                            ? '> 30 cm'
                            : prefs.sensitivityLevel === 'balanced'
                            ? '> 35 cm'
                            : '> 40 cm'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-400">
                        <span>Neck Tilt Tolerance</span>
                        <span className="text-slate-200 font-mono">
                          {prefs.sensitivityLevel === 'relaxed'
                            ? '±22°'
                            : prefs.sensitivityLevel === 'balanced'
                            ? '±18°'
                            : '±12°'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-400">
                        <span>Alert Trigger Delay</span>
                        <span className="text-slate-200 font-mono">
                          {prefs.sensitivityLevel === 'relaxed'
                            ? '5.0 s'
                            : prefs.sensitivityLevel === 'balanced'
                            ? '3.0 s'
                            : '2.0 s'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 4. Notifications & Sound Alerts Card */}
              <div className={`rounded-3xl p-6 sm:p-7 border ${theme.card} flex flex-col justify-between`}>
                <div>
                  <div className="flex items-center gap-2.5 mb-5">
                    <Bell className="w-4 h-4 text-[#9764E9]" />
                    <h2 className="font-semibold text-base sm:text-lg tracking-tight text-white">
                      Notifications & Alerts
                    </h2>
                  </div>

                  <div className="space-y-4">
                    {/* Setting 1: Desktop Push Notifications */}
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <h3 className="text-sm font-medium text-white">
                          Desktop Push Notifications
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Receive browser push alerts when poor posture persists.
                        </p>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={prefs.desktopNotifications}
                        onClick={() =>
                          handleUpdate('desktopNotifications', !prefs.desktopNotifications)
                        }
                        className={`w-11 h-6 rounded-full transition-colors duration-200 ease-in-out relative cursor-pointer shrink-0 ${
                          prefs.desktopNotifications ? 'bg-[#9764E9]' : 'bg-[#1f2233]'
                        }`}
                      >
                        <span
                          className={`inline-block w-4 h-4 transform rounded-full bg-white shadow-sm transition-transform duration-200 ease-in-out mt-1 ml-1 ${
                            prefs.desktopNotifications ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Setting 2: Audio Feedback & Buzzer */}
                    <div className="pt-4 border-t border-[#1f2233] flex items-center justify-between gap-4">
                      <div>
                        <h3 className="text-sm font-medium text-white">
                          Audio Feedback & Buzzer
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Play chime alerts and trigger physical IoT hardware buzzer.
                        </p>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={prefs.soundAlerts}
                        onClick={() => handleUpdate('soundAlerts', !prefs.soundAlerts)}
                        className={`w-11 h-6 rounded-full transition-colors duration-200 ease-in-out relative cursor-pointer shrink-0 ${
                          prefs.soundAlerts ? 'bg-[#9764E9]' : 'bg-[#1f2233]'
                        }`}
                      >
                        <span
                          className={`inline-block w-4 h-4 transform rounded-full bg-white shadow-sm transition-transform duration-200 ease-in-out mt-1 ml-1 ${
                            prefs.soundAlerts ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
