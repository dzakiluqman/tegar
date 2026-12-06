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
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { fetchTelemetryAggregations, fetchAiAnalyticsSummary } from '../../lib/supabase';
import PeakFatigueCard from './PeakFatigueCard';
import AiInsightsCard from './AiInsightsCard';
import ComplianceRateCard from './ComplianceRateCard';
import PostureDistributionCard from './PostureDistributionCard';

export default function InsightsPage({ onNavigateTab }) {
  const { user, profile, signOut, navigateTo } = useAuth();

  // Dark Mode / Light Mode switcher state synced with localStorage & document class
  const [isDark, setIsDark] = useState(() => {
    const saved = localStorage.getItem('tegar_theme');
    return saved !== 'light';
  });

  const [logoError, setLogoError] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);

  // Global Time Filter State: 'today' | '7d' | '30d'
  const [timeFilter, setTimeFilter] = useState('today');

  // Real Aggregations and AI Summary from Supabase
  const [aggregations, setAggregations] = useState(null);
  const [aiSummary, setAiSummary] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  // Sync theme changes with DOM and localStorage
  const toggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      localStorage.setItem('tegar_theme', next ? 'dark' : 'light');
      if (next) {
        document.documentElement.classList.add('dark');
        document.body.classList.remove('light-theme');
      } else {
        document.documentElement.classList.remove('dark');
        document.body.classList.add('light-theme');
      }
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
  const userEmail = user?.email || '';
  const userInitial = (userName?.[0] || 'U').toUpperCase();

  // Navigation tab items: Overview, Insights, Devices, Preferences
  const navTabs = ['Overview', 'Insights', 'Devices', 'Preferences'];
  const activeTab = 'Insights';

  const handleTabClick = (tab) => {
    if (tab === 'Dashboard' || tab === 'Overview') {
      if (onNavigateTab) onNavigateTab('Dashboard');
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

  // Fetch real telemetry and AI summary from Supabase (Zero Simulation)
  const loadRealAnalytics = async () => {
    if (!user?.id) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const [aggData, sumData] = await Promise.all([
        fetchTelemetryAggregations(user.id, timeFilter),
        fetchAiAnalyticsSummary(user.id),
      ]);
      setAggregations(aggData);
      setAiSummary(sumData);
    } catch (err) {
      console.warn('Error loading real analytics:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadRealAnalytics();
  }, [user?.id, timeFilter]);

  // Theming classes synchronized with dashboard tokens
  const theme = {
    bg: isDark ? 'bg-[#090d16]' : 'bg-[#f4f6fa]',
    text: isDark ? 'text-white' : 'text-slate-900',
    card: isDark
      ? 'bg-[#13141f]/95 border-[#232438]/90 text-white shadow-xl shadow-black/30'
      : 'bg-white/95 border-slate-200/90 text-slate-800 shadow-xl shadow-slate-200/50',
    innerFeed: isDark ? 'bg-[#090a10] border-[#1c1d2e]' : 'bg-[#090a10] border-slate-700',
    sidebar: isDark
      ? 'bg-[#13141f]/95 border-[#232438]/90'
      : 'bg-white/95 border-slate-200/90 shadow-md',
    navInactive: isDark
      ? 'border-[#232438] bg-[#13141f]/80 text-slate-300 hover:text-white hover:bg-slate-800/60'
      : 'border-slate-200 bg-white/90 text-slate-600 hover:text-slate-900 shadow-sm',
    badge: isDark
      ? 'border-slate-800 bg-slate-900/60 text-slate-400'
      : 'border-slate-200 bg-slate-100 text-slate-600',
    muted: isDark ? 'text-slate-400' : 'text-slate-500',
    dropdown: isDark
      ? 'bg-[#161726] border-[#28293F] text-slate-200 shadow-2xl'
      : 'bg-white border-slate-200 text-slate-800 shadow-2xl',
  };

  return (
    <div
      className={`min-h-screen ${theme.bg} ${theme.text} font-['Poppins'] transition-colors duration-300 flex flex-col p-4 sm:p-6 lg:p-8 select-none`}
    >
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
              const isActive = tab === activeTab;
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
            onClick={toggleTheme}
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
              <Moon
                className={`w-3.5 h-3.5 transition-opacity ${
                  isDark ? 'opacity-0' : 'opacity-40 text-slate-600'
                }`}
              />
              <Sun
                className={`w-3.5 h-3.5 transition-opacity ${
                  isDark ? 'opacity-40 text-slate-400' : 'opacity-0'
                }`}
              />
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
        {/* Left Vertical Pill Sidebar */}
        <aside
          className={`hidden lg:flex w-16 rounded-[34px] border ${theme.sidebar} backdrop-blur-md flex-col items-center justify-between py-6 self-stretch min-h-[580px] shrink-0 transition-all`}
        >
          <div className="flex flex-col items-center gap-4">
            <button
              onClick={() => handleTabClick('Dashboard')}
              className="w-11 h-11 rounded-full text-slate-400 hover:text-white hover:bg-slate-800/40 flex items-center justify-center transition-all cursor-pointer"
              title="Dashboard Overview"
            >
              <LayoutGrid className="w-5 h-5" />
            </button>

            <div
              className="w-12 h-12 rounded-full bg-gradient-to-br from-[#28293F] to-[#9764E9] border border-purple-400/30 text-white flex items-center justify-center shadow-lg shadow-[#9764E9]/30 cursor-pointer transition-transform hover:scale-105"
              title="Insights & Analytics"
            >
              <TrendingUp className="w-5 h-5 text-white" />
            </div>

            <button
              onClick={() => handleTabClick('Devices')}
              className="w-11 h-11 rounded-full text-slate-400 hover:text-white hover:bg-slate-800/40 flex items-center justify-center transition-all cursor-pointer"
              title="Devices Management"
            >
              <Network className="w-5 h-5" />
            </button>

            <button
              onClick={() => handleTabClick('Preferences')}
              className="w-11 h-11 rounded-full text-slate-400 hover:text-white hover:bg-slate-800/40 flex items-center justify-center transition-all cursor-pointer"
              title="Preferences"
            >
              <Sliders className="w-5 h-5" />
            </button>
          </div>

          <button
            onClick={signOut}
            title="Sign out of Account"
            className="p-2.5 rounded-full text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </aside>

        {/* Main Insights Content Area */}
        <div className="flex-1 w-full flex flex-col gap-6">
          {/* Page Heading & Time Filter Tabs */}
          <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-1">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Insights
              </h1>
              <p className={`text-xs sm:text-sm ${theme.muted} mt-1`}>
                Analyze your daily ergonomic sitting position.
              </p>
            </div>

            <div className="flex items-center gap-3">
              {/* Refresh Button */}
              <button
                onClick={loadRealAnalytics}
                disabled={isLoading}
                className="p-2 rounded-full border border-slate-800 bg-[#13141f] text-slate-400 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                title="Refresh Analytics from Supabase"
              >
                <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin text-purple-400' : ''}`} />
              </button>

              {/* Time Filter Tabs: [ Today ] [ Last 7 days ] [ 30 days ] */}
              <div className={`flex items-center gap-2 p-1 rounded-full border ${theme.sidebar} backdrop-blur-md self-start sm:self-auto`}>
                {[
                  { id: 'today', label: 'Today' },
                  { id: '7d', label: 'Last 7 days' },
                  { id: '30d', label: '30 days' },
                ].map((tab) => {
                  const isSelected = timeFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setTimeFilter(tab.id)}
                      className={`px-4 sm:px-5 py-1.5 rounded-full text-xs sm:text-sm font-medium transition-all duration-200 cursor-pointer whitespace-nowrap ${
                        isSelected
                          ? 'bg-gradient-to-r from-[#28293F] to-[#9764E9] text-white shadow-md shadow-[#9764E9]/30 border border-purple-400/20'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Bento-Grid 2x2 Analytics Architecture */}
          <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* ROW 1 - TOP LEFT: Peak Fatigue Hours Prediction */}
            <div className="lg:col-span-7 h-full">
              <PeakFatigueCard
                timeFilter={timeFilter}
                isDark={isDark}
                aggregations={aggregations}
                aiSummary={aiSummary}
                isLoading={isLoading}
              />
            </div>

            {/* ROW 1 - TOP RIGHT: AI Actionable Insights */}
            <div className="lg:col-span-5 h-full">
              <AiInsightsCard
                timeFilter={timeFilter}
                isDark={isDark}
                aggregations={aggregations}
                aiSummary={aiSummary}
                isLoading={isLoading}
              />
            </div>

            {/* ROW 2 - BOTTOM LEFT: Compliance Rate */}
            <div className="lg:col-span-6 h-full">
              <ComplianceRateCard
                timeFilter={timeFilter}
                isDark={isDark}
                aggregations={aggregations}
                isLoading={isLoading}
              />
            </div>

            {/* ROW 2 - BOTTOM RIGHT: Posture Distribution */}
            <div className="lg:col-span-6 h-full">
              <PostureDistributionCard
                timeFilter={timeFilter}
                isDark={isDark}
                aggregations={aggregations}
                isLoading={isLoading}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
