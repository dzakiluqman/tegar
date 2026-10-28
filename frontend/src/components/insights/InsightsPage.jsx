import React, { useState, useEffect } from 'react';
import {
  Bell,
  Sun,
  Moon,
  ChevronDown,
  LayoutGrid,
  TrendingUp,
  History,
  LogOut,
  Calendar,
  Download,
  Sparkles,
  ShieldCheck,
  AlertTriangle,
  AlertCircle,
  Clock,
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Activity,
  Zap,
  Target,
  BarChart3,
  Flame,
  Check,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export default function InsightsPage({ onNavigateTab }) {
  const { user, profile, signOut } = useAuth();

  // Dark Mode / Light Mode switcher state synced with localStorage & document class
  const [isDark, setIsDark] = useState(() => {
    const saved = localStorage.getItem('tegar_theme');
    return saved !== 'light';
  });

  const [logoError, setLogoError] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);

  // Filter & Timeline Interaction states
  const [dateRange, setDateRange] = useState('7d'); // 'today' | '7d' | '30d'
  const [distributionView, setDistributionView] = useState('bars'); // 'bars' | 'heatmap'
  const [hoveredHourIndex, setHoveredHourIndex] = useState(6); // 14:00 default
  const [activeRecommendationFilter, setActiveRecommendationFilter] = useState('all');
  const [completedActions, setCompletedActions] = useState({});
  const [isExporting, setIsExporting] = useState(false);
  const [exportSuccess, setExportSuccess] = useState(false);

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
  const userName = profile?.full_name || user?.user_metadata?.full_name || 'Dzakii Luqman Faid';
  const userEmail = user?.email || 'dzakiluqman27@gmail.com';

  // Navigation tab items
  const navTabs = ['Overview', 'Insights', 'History', 'Devices', 'Preferences'];
  const activeTab = 'Insights';

  const handleTabClick = (tab) => {
    if (onNavigateTab) {
      onNavigateTab(tab);
    }
  };

  const handleExportReport = () => {
    setIsExporting(true);
    setTimeout(() => {
      setIsExporting(false);
      setExportSuccess(true);
      setTimeout(() => setExportSuccess(false), 3000);
    }, 1200);
  };

  const toggleActionDone = (id) => {
    setCompletedActions((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  // Theming classes identical to TelemetryDashboard
  const theme = {
    bg: isDark ? 'bg-[#090d16]' : 'bg-[#f4f6fa]',
    text: isDark ? 'text-white' : 'text-slate-900',
    card: isDark
      ? 'bg-[#13141f]/95 border-[#232438]/90 text-white shadow-xl shadow-black/30'
      : 'bg-white/95 border-slate-200/90 text-slate-800 shadow-xl shadow-slate-200/50',
    innerFeed: isDark ? 'bg-[#090a10] border-[#1c1d2e]' : 'bg-slate-50 border-slate-200',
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

  // Timeline data points for Card 1 (Peak Fatigue Hours)
  const timelineHours = [
    { hour: '08:00', risk: 14, pitch: 7.2, distance: 51.4, status: 'AMAN', label: 'Morning Freshness' },
    { hour: '09:00', risk: 18, pitch: 8.5, distance: 50.1, status: 'AMAN', label: 'Focused Work' },
    { hour: '10:00', risk: 26, pitch: 10.1, distance: 48.8, status: 'AMAN', label: 'Mild Fatigue Emergence' },
    { hour: '11:00', risk: 38, pitch: 12.8, distance: 46.5, status: 'WASPADA', label: 'Pre-Lunch Torso Shift' },
    { hour: '12:00', risk: 20, pitch: 8.9, distance: 51.0, status: 'AMAN', label: 'Lunch Break Recovery' },
    { hour: '13:00', risk: 42, pitch: 14.1, distance: 44.7, status: 'WASPADA', label: 'Post-Lunch Lethargy' },
    { hour: '14:00', risk: 89, pitch: 24.8, distance: 35.6, status: 'BAHAYA', label: 'Peak Slouch / Neck Dip', isPeak: true },
    { hour: '15:00', risk: 78, pitch: 21.4, distance: 38.2, status: 'BAHAYA', label: 'Prolonged Lumbar Strain', isPeak: true },
    { hour: '16:00', risk: 52, pitch: 15.6, distance: 43.1, status: 'WASPADA', label: 'Afternoon Slump Taper' },
    { hour: '17:00', risk: 32, pitch: 11.2, distance: 47.9, status: 'AMAN', label: 'Pre-Wrap Stretch' },
    { hour: '18:00', risk: 19, pitch: 8.4, distance: 50.8, status: 'AMAN', label: 'Session Sign-off' },
  ];

  const activePoint = timelineHours[hoveredHourIndex] || timelineHours[6];

  // 7-day posture distribution data for Card 3
  const weeklyDistribution = [
    { day: 'Mon', optimalH: 6.8, slouchH: 1.2, totalH: 8.0, rate: 85.0 },
    { day: 'Tue', optimalH: 7.2, slouchH: 0.9, totalH: 8.1, rate: 88.8 },
    { day: 'Wed', optimalH: 7.5, slouchH: 0.7, totalH: 8.2, rate: 91.5 },
    { day: 'Thu', optimalH: 6.4, slouchH: 1.6, totalH: 8.0, rate: 80.0 },
    { day: 'Fri', optimalH: 7.8, slouchH: 0.6, totalH: 8.4, rate: 92.8 },
    { day: 'Sat', optimalH: 4.8, slouchH: 0.4, totalH: 5.2, rate: 92.3 },
    { day: 'Sun', optimalH: 3.9, slouchH: 0.3, totalH: 4.2, rate: 92.8 },
  ];

  // Heatmap slot matrix (Days x Dayparts)
  const heatmapSlots = [
    { day: 'Mon', morning: 'safe', lunch: 'safe', afternoon: 'danger', late: 'warning' },
    { day: 'Tue', morning: 'safe', lunch: 'safe', afternoon: 'warning', late: 'safe' },
    { day: 'Wed', morning: 'safe', lunch: 'safe', afternoon: 'warning', late: 'safe' },
    { day: 'Thu', morning: 'safe', lunch: 'warning', afternoon: 'danger', late: 'danger' },
    { day: 'Fri', morning: 'safe', lunch: 'safe', afternoon: 'warning', late: 'safe' },
    { day: 'Sat', morning: 'safe', lunch: 'safe', afternoon: 'safe', late: 'safe' },
    { day: 'Sun', morning: 'safe', lunch: 'safe', afternoon: 'safe', late: 'safe' },
  ];

  // Recommendations data for Card 4
  const recommendations = [
    {
      id: 'rec-1',
      category: 'fatigue',
      priority: 'High',
      badgeClass: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
      title: 'Preemptive Posture Reset at 13:55',
      description: 'Your peak cervical pitch deviation (24.8°) repeatedly peaks between 14:00 - 15:30. Setting a 5-minute break at 13:55 will prevent forward head collapse.',
      impact: 'Reduces spinal compressive stress by ~34%',
      actionLabel: 'Set Break Reminder',
      icon: Clock,
    },
    {
      id: 'rec-2',
      category: 'workstation',
      priority: 'Medium',
      badgeClass: 'bg-[#9764E9]/15 text-purple-300 border-[#9764E9]/30',
      title: 'Elevate Primary Display by ~3.5 cm',
      description: 'Ultrasonic HC-SR04 telemetry indicates your viewing distance dropped to 35.6 cm in the afternoon, causing involuntary forward neck projection.',
      impact: 'Aligns horizontal gaze with top 1/3 of monitor',
      actionLabel: 'Ergonomic Calibration Guide',
      icon: Target,
    },
    {
      id: 'rec-3',
      category: 'exercise',
      priority: 'Routine',
      badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
      title: 'Perform Scapular & Thoracic Retraction',
      description: 'Execute 15 reps of bilateral shoulder blade pinches and gentle chin retractions after 60 minutes of uninterrupted keyboard input.',
      impact: 'Stimulates rhomboid muscle tone and stabilizes neck',
      actionLabel: 'Start 60s Guided Exercise',
      icon: Activity,
    },
    {
      id: 'rec-4',
      category: 'achievement',
      priority: 'Milestone',
      badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
      title: '4-Day Optimal Compliance Streak',
      description: 'You maintained pitch angles below 12° for over 85% of your morning working sessions this week. Lumbar stability endurance is improving.',
      impact: 'Top 5% posture discipline among workstation users',
      actionLabel: 'View Detailed Milestone',
      icon: Flame,
    },
  ];

  const filteredRecommendations = recommendations.filter((item) => {
    if (activeRecommendationFilter === 'all') return true;
    return item.category === activeRecommendationFilter;
  });

  return (
    <div
      className={`min-h-screen ${theme.bg} ${theme.text} font-['Poppins'] transition-colors duration-300 flex flex-col p-4 sm:p-6 lg:p-8 select-none`}
    >
      {/* =========================================
          TOP HEADER BAR (Identical to Dashboard)
      ========================================== */}
      <header className="w-full flex flex-col md:flex-row items-center justify-between gap-4 mb-8">
        {/* Left: Brand Logo + Pill Tabs */}
        <div className="flex items-center gap-4 sm:gap-6 flex-wrap w-full md:w-auto">
          {/* TEGAR Logo with Gradient Background */}
          <div className="w-11 h-11 rounded-full overflow-hidden flex items-center justify-center bg-gradient-to-br from-[#28293F] to-[#9764E9] shadow-md shadow-[#9764E9]/20 shrink-0 border border-purple-400/20">
            {!logoError ? (
              <img
                src="/assets/logo tegar background gradient.png"
                alt="TEGAR Logo"
                className="w-full h-full object-cover"
                onError={() => setLogoError(true)}
              />
            ) : (
              <span className="font-bold text-white text-base">T</span>
            )}
          </div>

          {/* Navigation Pill Tabs - Clean Rounded Pills with "Insights" Active */}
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

        {/* Right Action Cluster: Notifications, Theme Switcher, Profile Badge */}
        <div className="flex items-center gap-3 sm:gap-4 ml-auto relative">
          {/* Notification Bell */}
          <div className="relative">
            <button
              onClick={() => {
                setIsNotificationsOpen(!isNotificationsOpen);
                setIsProfileOpen(false);
              }}
              className={`w-10 h-10 rounded-full border flex items-center justify-center transition-all cursor-pointer relative ${theme.navInactive}`}
              title="Notifikasi"
            >
              <Bell className="w-4 h-4" />
              {/* Red unread dot */}
              <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-red-500 ring-2 ring-[#0c0d14]" />
            </button>

            {/* Notifications Dropdown */}
            {isNotificationsOpen && (
              <div
                className={`absolute right-0 mt-2 w-72 rounded-2xl border p-3 z-50 animate-in fade-in slide-in-from-top-2 duration-150 ${theme.dropdown}`}
              >
                <div className="flex items-center justify-between pb-2 border-b border-slate-800/40 mb-2">
                  <span className="text-xs font-semibold">Notifikasi AI & Telemetri</span>
                  <span className="text-[10px] text-purple-400 font-mono">2 Baru</span>
                </div>
                <div className="space-y-2 text-xs">
                  <div className="p-2 rounded-xl bg-[#9764E9]/10 border border-[#9764E9]/30 text-purple-300">
                    <p className="font-medium text-[11px]">Prediksi Jam Kelelahan</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">Puncak risiko slouch terdeteksi jam 14:00 - 15:30</p>
                  </div>
                  <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                    <p className="font-medium text-[11px]">Kepatuhan Postur Optimal</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">Skor minggu ini mencapai 92.4% AMAN</p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Dark Mode / Light Mode Switcher Toggle */}
          <div
            onClick={toggleTheme}
            className={`w-[72px] h-10 rounded-full border flex items-center p-1 cursor-pointer transition-all duration-300 relative select-none ${
              isDark ? 'border-[#232438] bg-[#13141f]' : 'border-slate-200 bg-slate-100 shadow-inner'
            }`}
            title={isDark ? 'Beralih ke Light Mode' : 'Beralih ke Dark Mode'}
          >
            {/* Sliding Pill */}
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

            {/* Inactive Side Icons */}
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

          {/* User Profile Dropdown Pill */}
          <div className="relative">
            <div
              onClick={() => {
                setIsProfileOpen(!isProfileOpen);
                setIsNotificationsOpen(false);
              }}
              className={`rounded-full border flex items-center gap-2.5 py-1.5 pl-1.5 pr-3.5 cursor-pointer transition-all duration-200 ${theme.navInactive}`}
            >
              <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#7c3aed] to-[#9764E9] text-white font-semibold text-xs flex items-center justify-center shadow-sm">
                D
              </div>
              <div className="flex flex-col text-left leading-tight">
                <span className="text-xs font-semibold">{userName}</span>
                <span className={`text-[10px] ${theme.muted} font-normal`}>{userEmail}</span>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 ml-1" />
            </div>

            {/* User Dropdown Menu */}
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

      {/* =========================================
          MAIN LAYOUT: LEFT SIDEBAR + BENTO GRID
      ========================================== */}
      <div className="w-full flex flex-col lg:flex-row gap-6 items-start">
        {/* Left Vertical Pill Sidebar */}
        <aside
          className={`hidden lg:flex w-16 rounded-[34px] border ${theme.sidebar} backdrop-blur-md flex-col items-center justify-between py-6 self-stretch min-h-[720px] shrink-0 transition-all`}
        >
          {/* Top Nav Icons */}
          <div className="flex flex-col items-center gap-4">
            {/* Dashboard / Overview Icon (Inactive) */}
            <button
              onClick={() => handleTabClick('Overview')}
              className="w-11 h-11 rounded-full text-slate-400 hover:text-white hover:bg-slate-800/40 flex items-center justify-center transition-all cursor-pointer"
              title="Overview Dashboard"
            >
              <LayoutGrid className="w-5 h-5" />
            </button>

            {/* Insights Icon: Active Gradient Pill */}
            <div
              className="w-12 h-12 rounded-full bg-gradient-to-br from-[#28293F] to-[#9764E9] border border-purple-400/30 text-white flex items-center justify-center shadow-lg shadow-[#9764E9]/30 cursor-pointer transition-transform hover:scale-105"
              title="Insights & Analytics"
            >
              <TrendingUp className="w-5 h-5 text-white" />
            </div>

            {/* History Icon */}
            <button
              onClick={() => handleTabClick('History')}
              className="w-11 h-11 rounded-full text-slate-400 hover:text-white hover:bg-slate-800/40 flex items-center justify-center transition-all cursor-pointer"
              title="Historical Telemetry"
            >
              <History className="w-5 h-5" />
            </button>
          </div>

          {/* Bottom Logout Icon */}
          <button
            onClick={signOut}
            title="Logout dari Akun"
            className="p-2.5 rounded-full text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </aside>

        {/* Main Insights Content Area */}
        <div className="flex-1 w-full flex flex-col gap-6">
          {/* ====================================================
              PAGE TITLE & SUBTITLE + TOP ACTION / FILTER AREA
          ==================================================== */}
          <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-1">
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Insights</h1>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#9764E9]/15 text-purple-300 border border-[#9764E9]/30">
                  <Sparkles className="w-3 h-3 text-[#9764E9]" />
                  AI Ergonomics Engine
                </span>
              </div>
              <p className={`text-xs sm:text-sm ${theme.muted} mt-1`}>
                Analyze your daily ergonomic sitting position.
              </p>
            </div>

            {/* Top Action / Filter Area (Aligned on Right) */}
            <div className="flex items-center gap-2.5 self-start sm:self-auto flex-wrap">
              {/* Date Range Selector Pill */}
              <div
                className={`flex items-center p-1 rounded-full border ${theme.sidebar} backdrop-blur-md text-xs`}
              >
                {[
                  { key: 'today', label: 'Hari Ini' },
                  { key: '7d', label: '7 Hari Terakhir' },
                  { key: '30d', label: '30 Hari' },
                ].map((range) => (
                  <button
                    key={range.key}
                    onClick={() => setDateRange(range.key)}
                    className={`px-3.5 py-1.5 rounded-full font-medium transition-all duration-200 cursor-pointer whitespace-nowrap ${
                      dateRange === range.key
                        ? 'bg-gradient-to-r from-[#28293F] to-[#9764E9] text-white shadow-sm'
                        : `${theme.muted} hover:text-slate-200`
                    }`}
                  >
                    {range.label}
                  </button>
                ))}
              </div>

              {/* Export Report Action Button */}
              <button
                onClick={handleExportReport}
                disabled={isExporting}
                className="rounded-full px-5 py-2.5 bg-gradient-to-r from-[#28293F] to-[#9764E9] text-white text-xs sm:text-sm font-medium hover:brightness-110 active:scale-95 transition-all duration-200 shadow-lg shadow-[#9764E9]/30 border border-purple-400/25 flex items-center justify-center gap-2 cursor-pointer shrink-0 disabled:opacity-75"
              >
                {exportSuccess ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                    <span>Laporan Siap!</span>
                  </>
                ) : (
                  <>
                    <Download className={`w-4 h-4 ${isExporting ? 'animate-bounce' : ''}`} />
                    <span>{isExporting ? 'Mengekspor...' : 'Export Report'}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* ====================================================
              BENTO-GRID ANALYTICS LAYOUT (4 TAILORED CARDS)
          ==================================================== */}
          <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* ====================================================
                CARD 1: Peak Fatigue Hours Prediction (Full-Width / 12 Cols)
            ==================================================== */}
            <div
              className={`lg:col-span-12 rounded-3xl p-6 sm:p-7 border ${theme.card} backdrop-blur-md flex flex-col justify-between transition-all relative overflow-hidden`}
            >
              {/* Subtle Ambient Radial Highlight */}
              <div className="absolute top-0 right-0 w-96 h-96 bg-[#9764E9]/10 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20" />

              {/* Header row of Card 1 */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800/40 relative z-10">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#28293F] to-[#9764E9] border border-purple-400/30 flex items-center justify-center text-white shadow-md shadow-[#9764E9]/20">
                    <Zap className="w-5 h-5 text-purple-200" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base sm:text-lg font-semibold tracking-tight">
                        Peak Fatigue Hours Prediction
                      </h2>
                      <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-mono border rounded-full px-2.5 py-0.5 bg-rose-500/10 border-rose-500/30 text-rose-300">
                        <Flame className="w-3 h-3 text-rose-400" />
                        AI Biomechanical Model v2.4
                      </span>
                    </div>
                    <p className={`text-xs ${theme.muted} mt-0.5`}>
                      Machine learning forecast of slouch vulnerability and cervical stress distribution.
                    </p>
                  </div>
                </div>

                {/* Peak Hours High-Impact Badge */}
                <div className="flex items-center gap-3">
                  <div className="px-4 py-2 rounded-2xl bg-gradient-to-r from-rose-950/60 via-purple-950/40 to-slate-900/60 border border-rose-500/40 flex items-center gap-3">
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
                    </span>
                    <div className="flex flex-col text-left">
                      <span className="text-[10px] uppercase tracking-wider text-rose-300 font-semibold">
                        Jendela Risiko Kritis
                      </span>
                      <span className="text-sm font-bold text-white font-mono">14:00 – 15:30 WIB</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Interactive Timeline Graph Section */}
              <div className="my-6 relative z-10">
                <div className="flex items-center justify-between mb-3 text-xs">
                  <span className={`${theme.muted} font-medium`}>
                    Indeks Probabilitas Kelelahan & Kemiringan Tulang Belakang (08:00 – 18:00)
                  </span>
                  <div className="flex items-center gap-4 text-[11px]">
                    <span className="inline-flex items-center gap-1.5 text-emerald-400">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> AMAN (&lt;12°)
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-amber-400">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> WASPADA (12° - 20°)
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-rose-400">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" /> BAHAYA (&gt;20°)
                    </span>
                  </div>
                </div>

                {/* Custom Interactive Chrono-Timeline Bars */}
                <div className="grid grid-cols-11 gap-1.5 sm:gap-2.5 items-end h-32 pt-4 pb-2 px-1 rounded-2xl border border-slate-800/30 bg-[#0c0d17]/60">
                  {timelineHours.map((slot, index) => {
                    const isSelected = hoveredHourIndex === index;
                    const isHighRisk = slot.risk >= 70;
                    const isMediumRisk = slot.risk >= 35 && slot.risk < 70;

                    let barColor = 'from-emerald-500/80 to-emerald-400';
                    if (isHighRisk) barColor = 'from-rose-600 to-purple-500 shadow-lg shadow-rose-500/30';
                    else if (isMediumRisk) barColor = 'from-amber-600 to-amber-400';

                    return (
                      <div
                        key={slot.hour}
                        onMouseEnter={() => setHoveredHourIndex(index)}
                        className="group flex flex-col items-center justify-end h-full cursor-pointer relative"
                      >
                        {/* Selected Indicator Ping */}
                        {isSelected && (
                          <div className="absolute -top-3 w-1.5 h-1.5 rounded-full bg-purple-400 animate-ping" />
                        )}

                        {/* Bar Track */}
                        <div className="w-full max-w-[38px] bg-slate-800/30 rounded-xl overflow-hidden flex flex-col justify-end h-24 p-0.5">
                          <div
                            className={`w-full rounded-lg bg-gradient-to-t ${barColor} transition-all duration-300 ${
                              isSelected ? 'brightness-125 scale-105' : 'group-hover:brightness-110'
                            }`}
                            style={{ height: `${Math.max(18, slot.risk)}%` }}
                          />
                        </div>

                        {/* Hour Label */}
                        <span
                          className={`text-[10px] font-mono mt-2 transition-colors ${
                            isSelected ? 'text-purple-300 font-bold' : 'text-slate-500'
                          }`}
                        >
                          {slot.hour}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Active Hour Detailed Inspector Strip */}
              <div
                className={`p-4 rounded-2xl border ${theme.innerFeed} flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative z-10`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`w-8 h-8 rounded-xl flex items-center justify-center font-mono font-bold text-xs ${
                      activePoint.status === 'BAHAYA'
                        ? 'bg-rose-500/20 text-rose-400 border border-rose-500/40'
                        : activePoint.status === 'WASPADA'
                        ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                        : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                    }`}
                  >
                    {activePoint.status === 'BAHAYA' ? '!' : activePoint.status === 'WASPADA' ? '~' : '✓'}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold font-mono text-white">
                        {activePoint.hour} WIB
                      </span>
                      <span className="text-xs text-slate-400">— {activePoint.label}</span>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400 mt-0.5">
                      <span>
                        Sudut Pitch: <strong className="text-purple-300">{activePoint.pitch}°</strong>
                      </span>
                      <span>•</span>
                      <span>
                        Jarak Sensor: <strong className="text-cyan-300">{activePoint.distance} cm</strong>
                      </span>
                      <span>•</span>
                      <span>
                        Indeks Fatigue: <strong className="text-rose-300">{activePoint.risk}%</strong>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-auto">
                  <span className="text-[11px] text-slate-400">Rekomendasi Waktu Intervensi:</span>
                  <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-[#9764E9]/20 text-purple-300 border border-[#9764E9]/40">
                    13:55 WIB (Istirahat 5 Menit)
                  </span>
                </div>
              </div>
            </div>

            {/* ====================================================
                CARD 2: Daily Ergonomic Compliance Rate (Gauge / Score)
            ==================================================== */}
            <div
              className={`lg:col-span-4 rounded-3xl p-6 border ${theme.card} backdrop-blur-md flex flex-col justify-between transition-all`}
            >
              {/* Header */}
              <div className="flex items-center justify-between pb-3 border-b border-slate-800/40">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#28293F] to-[#9764E9] flex items-center justify-center text-white">
                    <ShieldCheck className="w-4 h-4 text-purple-200" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-sm sm:text-base">Compliance Rate</h3>
                    <p className={`text-[11px] ${theme.muted}`}>Tingkat kepatuhan postur harian</p>
                  </div>
                </div>
                <span className="text-[11px] font-mono border rounded-full px-2.5 py-0.5 bg-emerald-500/10 border-emerald-500/30 text-emerald-400 flex items-center gap-1">
                  <ArrowUpRight className="w-3 h-3" />
                  +4.2%
                </span>
              </div>

              {/* Semicircular Radial Gauge */}
              <div className="my-4 flex flex-col items-center justify-center relative">
                <svg viewBox="0 0 200 115" className="w-52 overflow-visible select-none">
                  {/* Outer Background Track */}
                  <path
                    d="M 30 100 A 70 70 0 0 1 170 100"
                    fill="none"
                    stroke={isDark ? '#1e2030' : '#e2e8f0'}
                    strokeWidth="12"
                    strokeLinecap="round"
                  />
                  {/* Optimal Compliance Arc (92.4% of 180 deg = ~166 deg) */}
                  <path
                    d="M 30 100 A 70 70 0 0 1 163 76"
                    fill="none"
                    stroke="url(#complianceGradient)"
                    strokeWidth="12"
                    strokeLinecap="round"
                    className="drop-shadow-[0_0_8px_rgba(151,100,233,0.5)]"
                  />
                  <defs>
                    <linearGradient id="complianceGradient" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor="#10b981" />
                      <stop offset="65%" stopColor="#9764E9" />
                      <stop offset="100%" stopColor="#c084fc" />
                    </linearGradient>
                  </defs>
                </svg>

                {/* Score Number Centered Below Arc */}
                <div className="absolute bottom-2 flex flex-col items-center">
                  <div className="flex items-baseline">
                    <span className="text-4xl font-bold tracking-tight">92.4</span>
                    <span className="text-lg font-light text-purple-400 ml-0.5">%</span>
                  </div>
                  <span className="text-[11px] text-slate-400 font-medium">Optimal Posture</span>
                </div>
              </div>

              {/* Duration Breakdown (AMAN, WASPADA, BAHAYA) */}
              <div className="space-y-2.5 pt-2">
                {/* Visual Multi-Segment Bar */}
                <div className="w-full h-2 rounded-full overflow-hidden flex bg-slate-800/40">
                  <div className="w-[78.5%] bg-emerald-500 h-full" title="AMAN: 78.5%" />
                  <div className="w-[13.9%] bg-amber-500 h-full" title="WASPADA: 13.9%" />
                  <div className="w-[7.6%] bg-rose-500 h-full" title="BAHAYA: 7.6%" />
                </div>

                <div className="grid grid-cols-3 gap-2 text-center pt-1 font-mono">
                  <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                    <span className="block text-[10px] text-emerald-400 font-sans font-medium">AMAN</span>
                    <span className="text-xs font-bold text-white">6h 48m</span>
                    <span className="block text-[9px] text-slate-400">78.5%</span>
                  </div>

                  <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/20">
                    <span className="block text-[10px] text-amber-400 font-sans font-medium">WASPADA</span>
                    <span className="text-xs font-bold text-white">1h 12m</span>
                    <span className="block text-[9px] text-slate-400">13.9%</span>
                  </div>

                  <div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/20">
                    <span className="block text-[10px] text-rose-400 font-sans font-medium">BAHAYA</span>
                    <span className="text-xs font-bold text-white">40m</span>
                    <span className="block text-[9px] text-slate-400">7.6%</span>
                  </div>
                </div>
              </div>
            </div>

            {/* ====================================================
                CARD 3: Posture Distribution Heatmap / Chart (4 Cols)
            ==================================================== */}
            <div
              className={`lg:col-span-4 rounded-3xl p-6 border ${theme.card} backdrop-blur-md flex flex-col justify-between transition-all`}
            >
              {/* Header & Sub-Tab Switcher */}
              <div className="flex items-center justify-between pb-3 border-b border-slate-800/40">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#28293F] to-[#9764E9] flex items-center justify-center text-white">
                    <BarChart3 className="w-4 h-4 text-purple-200" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-sm sm:text-base">Posture Distribution</h3>
                    <p className={`text-[11px] ${theme.muted}`}>Distribusi kebiasaan 7 hari</p>
                  </div>
                </div>

                {/* View Mode Toggle Pill */}
                <div className="flex items-center p-0.5 rounded-xl border border-slate-800/40 bg-slate-900/60 text-[10px]">
                  <button
                    onClick={() => setDistributionView('bars')}
                    className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                      distributionView === 'bars'
                        ? 'bg-gradient-to-r from-[#28293F] to-[#9764E9] text-white font-medium'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Bars
                  </button>
                  <button
                    onClick={() => setDistributionView('heatmap')}
                    className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                      distributionView === 'heatmap'
                        ? 'bg-gradient-to-r from-[#28293F] to-[#9764E9] text-white font-medium'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Heatmap
                  </button>
                </div>
              </div>

              {/* View 1: 7-Day Stacked Bars */}
              {distributionView === 'bars' && (
                <div className="my-3 space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                    <span>Hari</span>
                    <div className="flex items-center gap-3 text-[10px]">
                      <span className="flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-[#9764E9]" /> Tegap (Upright)
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-[#3b82f6]" /> Bungkuk (Slouch)
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {weeklyDistribution.map((item) => (
                      <div key={item.day} className="flex items-center gap-3 text-xs font-mono">
                        <span className="w-7 text-slate-400 text-[11px]">{item.day}</span>
                        {/* Dual Stacked Bar */}
                        <div className="flex-1 h-3 rounded-full bg-slate-800/40 overflow-hidden flex">
                          <div
                            className="bg-gradient-to-r from-[#28293F] to-[#9764E9] h-full"
                            style={{ width: `${(item.optimalH / item.totalH) * 100}%` }}
                            title={`Tegap: ${item.optimalH}h`}
                          />
                          <div
                            className="bg-[#3b82f6] h-full"
                            style={{ width: `${(item.slouchH / item.totalH) * 100}%` }}
                            title={`Membungkuk: ${item.slouchH}h`}
                          />
                        </div>
                        <span className="w-10 text-right text-[11px] font-semibold text-purple-300">
                          {item.rate.toFixed(0)}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* View 2: Weekly Hourly Heatmap Grid */}
              {distributionView === 'heatmap' && (
                <div className="my-3 space-y-2">
                  <div className="grid grid-cols-5 text-center text-[10px] text-slate-400 pb-1 border-b border-slate-800/30">
                    <span className="text-left pl-1">Hari</span>
                    <span>Pagi</span>
                    <span>Siang</span>
                    <span>Sore</span>
                    <span>Malam</span>
                  </div>

                  <div className="space-y-1.5">
                    {heatmapSlots.map((row) => (
                      <div key={row.day} className="grid grid-cols-5 items-center text-center text-xs">
                        <span className="text-left pl-1 font-mono text-[11px] text-slate-400">
                          {row.day}
                        </span>
                        {['morning', 'lunch', 'afternoon', 'late'].map((part) => {
                          const state = row[part];
                          let slotColor = 'bg-emerald-500/25 border-emerald-500/40';
                          if (state === 'warning') slotColor = 'bg-amber-500/30 border-amber-500/50';
                          if (state === 'danger') slotColor = 'bg-rose-500/40 border-rose-500/60 animate-pulse';

                          return (
                            <div key={part} className="p-1 flex justify-center">
                              <div
                                className={`w-6 h-6 rounded-lg border ${slotColor} flex items-center justify-center text-[10px] transition-transform hover:scale-110`}
                              />
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Summary Footer */}
              <div
                className={`p-3 rounded-2xl border ${theme.innerFeed} flex items-center justify-between text-xs`}
              >
                <span className={theme.muted}>Rata-rata Durasi Duduk:</span>
                <span className="font-mono font-bold text-white">7.6 Jam / Hari</span>
              </div>
            </div>

            {/* ====================================================
                CARD 4: AI Personalized Recommendations (4 Cols)
            ==================================================== */}
            <div
              className={`lg:col-span-4 rounded-3xl p-6 border ${theme.card} backdrop-blur-md flex flex-col justify-between transition-all`}
            >
              {/* Header */}
              <div className="flex items-center justify-between pb-3 border-b border-slate-800/40">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#28293F] to-[#9764E9] flex items-center justify-center text-white">
                    <Sparkles className="w-4 h-4 text-purple-200" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-sm sm:text-base">AI Actionable Insights</h3>
                    <p className={`text-[11px] ${theme.muted}`}>Saran personal dari telemetri</p>
                  </div>
                </div>
                <span className="text-[10px] font-mono border rounded-full px-2 py-0.5 bg-[#9764E9]/10 border-[#9764E9]/30 text-purple-300">
                  4 Saran
                </span>
              </div>

              {/* Filter Pills */}
              <div className="flex items-center gap-1.5 my-3 overflow-x-auto pb-1 text-[11px]">
                {[
                  { key: 'all', label: 'Semua' },
                  { key: 'fatigue', label: 'Fatigue' },
                  { key: 'workstation', label: 'Setup Meja' },
                  { key: 'exercise', label: 'Latihan' },
                ].map((cat) => (
                  <button
                    key={cat.key}
                    onClick={() => setActiveRecommendationFilter(cat.key)}
                    className={`px-3 py-1 rounded-full border transition-all cursor-pointer whitespace-nowrap ${
                      activeRecommendationFilter === cat.key
                        ? 'bg-gradient-to-r from-[#28293F] to-[#9764E9] text-white border-purple-400/30'
                        : `${theme.navInactive}`
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              {/* Actionable Suggestions List */}
              <div className="space-y-3 flex-1 overflow-y-auto max-h-[340px] pr-1">
                {filteredRecommendations.map((rec) => {
                  const isDone = completedActions[rec.id];
                  const Icon = rec.icon;

                  return (
                    <div
                      key={rec.id}
                      className={`p-3.5 rounded-2xl border transition-all duration-200 ${
                        isDone
                          ? 'opacity-60 bg-slate-900/40 border-slate-800/40'
                          : `${theme.innerFeed} hover:border-[#9764E9]/50`
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[9px] font-bold px-2 py-0.5 rounded-full border uppercase ${rec.badgeClass}`}
                          >
                            {rec.priority}
                          </span>
                          <h4 className="text-xs font-semibold leading-tight text-white">
                            {rec.title}
                          </h4>
                        </div>
                        <button
                          onClick={() => toggleActionDone(rec.id)}
                          className={`w-6 h-6 rounded-full border flex items-center justify-center transition-all cursor-pointer ${
                            isDone
                              ? 'bg-emerald-500 border-emerald-400 text-white'
                              : 'border-slate-700 hover:border-purple-400 text-slate-400'
                          }`}
                          title={isDone ? 'Tandai belum selesai' : 'Tandai sudah dilakukan'}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <p className={`text-[11px] leading-relaxed ${theme.muted} mb-2.5`}>
                        {rec.description}
                      </p>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-800/40 text-[10px]">
                        <span className="text-purple-300 font-medium">⚡ {rec.impact}</span>
                        <button
                          onClick={() => toggleActionDone(rec.id)}
                          className="text-[11px] font-medium text-slate-300 hover:text-purple-300 flex items-center gap-1 cursor-pointer"
                        >
                          <span>{rec.actionLabel}</span>
                          <ChevronRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Habit Achievement Footer */}
              <div
                className={`mt-3 p-3 rounded-2xl bg-gradient-to-r from-purple-950/30 to-slate-900/60 border border-[#9764E9]/30 flex items-center justify-between text-xs`}
              >
                <div className="flex items-center gap-2">
                  <Flame className="w-4 h-4 text-amber-400" />
                  <span className="text-purple-200 font-medium text-[11px]">Daily Habit Score: 96/100</span>
                </div>
                <span className="text-[10px] font-mono text-emerald-400 font-semibold">+12 Poin Hari Ini</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
