import React, { useState, useEffect } from 'react';
import {
  Bell,
  Sun,
  Moon,
  ChevronDown,
  LayoutGrid,
  TrendingUp,
  LogOut,
  Scan,
  Edit2,
  Check,
  X,
  Cpu,
  Ruler,
  Compass,
  Video,
  Activity,
  CheckCircle2,
  Network,
  Terminal,
  LineChart,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export default function DevicesPage({ onNavigateTab }) {
  const { user, profile, signOut, navigateTo } = useAuth();

  // Dark Mode / Light Mode state synced with localStorage & document class
  const [isDark, setIsDark] = useState(() => {
    const saved = localStorage.getItem('tegar_theme');
    return saved !== 'light';
  });

  const [logoError, setLogoError] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);

  // Scanning state
  const [isScanning, setIsScanning] = useState(false);
  const [feedbackToast, setFeedbackToast] = useState(null);

  // Selected device ID for dynamic data binding to the right inspector panel
  // Initialized to 'ov3660' to match reference layout
  const [selectedDeviceId, setSelectedDeviceId] = useState('ov3660');

  // Inline editing state for module names
  const [editingId, setEditingId] = useState(null);
  const [editingName, setEditingName] = useState('');

  // Lower Inspector Container View Mode: 'waveform' (diagnostic chart) | 'serial' (raw serial stream)
  const [diagnosticView, setDiagnosticView] = useState('waveform');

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

  // Profile data fallback matching Dashboard
  const userName = profile?.full_name || user?.user_metadata?.full_name || 'Dzakii Luqman Faid';
  const userEmail = user?.email || 'dzakiluqman27@gmail.com';

  // Navigation tab items matching design strictly
  const navTabs = ['Overview', 'Insights', 'Devices', 'Preferences'];
  const activeTab = 'Devices';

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
    } else if (onNavigateTab) {
      onNavigateTab(tab);
    }
  };

  // Connected IoT hardware modules with comprehensive specs & telemetry
  const [devices, setDevices] = useState([
    {
      id: 'esp32-s3',
      name: 'ESP32-S3-WROOM-1',
      hardware: 'ESP32-S3-WROOM-1',
      iconType: 'cpu',
      connectionLink: 'USB COM3',
      baudRate: '115200 baud (CDC Serial)',
      lastSync: 'October 29, 2026',
      status: 'Active',
      specs: {
        core: 'Tensilica Xtensa Dual-Core 32-bit LX7 @ 240MHz',
        firmware: 'ESP-IDF v5.1 / TEGAR v2.0.4',
        hardwareId: '24:DC:C3:9B:4A:12 (COM3 CDC)',
        protocol: 'USB UART / WebSocket Sync',
      },
      telemetry: {
        primaryLabel: 'CPU Frequency',
        primaryVal: 240,
        primaryUnit: 'MHz',
        primaryStatus: 'Optimal Clock',
        secondaries: [
          { label: 'Free Heap', val: '384.2', unit: 'KB' },
          { label: 'Serial Latency', val: '1.2', unit: 'ms' },
          { label: 'Core Voltage', val: '3.31', unit: 'V' },
        ],
        waveform: [22, 24, 21, 26, 23, 25, 24, 22, 25, 24],
        waveformUnit: '% CPU Core Load',
        waveformRange: 'Core 0: 21%  |  Core 1: 27%',
        serialLogs: [
          { time: '14:20:11.750', tag: 'SYS', msg: 'USB CDC Serial bridge initialized on COM3' },
          { time: '14:20:11.890', tag: 'OK', msg: 'Dual-core Xtensa running @ 240MHz without throttling' },
          { time: '14:20:12.140', tag: 'BUS', msg: 'TX/RX packet rate: 50 packets/sec (0 drops)' },
          { time: '14:20:12.380', tag: 'MEM', msg: 'Heap remaining: 384.2 KB (Min: 371.9 KB)' },
        ],
      },
    },
    {
      id: 'hc-sr04',
      name: 'HC-SR04',
      hardware: 'HC-SR04',
      iconType: 'ruler',
      connectionLink: 'GPIO Digital Link',
      baudRate: 'Trig: GPIO18 / Echo: GPIO19',
      lastSync: 'October 29, 2026',
      status: 'Active',
      specs: {
        core: 'Piezoelectric Ultrasonic Transducer Array (40kHz)',
        firmware: 'ESP-IDF Pulse-Width Interrupt HAL',
        hardwareId: 'GPIO_PIN_18_19 (Dual Pin)',
        protocol: 'Time-of-Flight (ToF) Digital Pulse',
      },
      telemetry: {
        primaryLabel: 'Live Distance',
        primaryVal: 49.5,
        primaryUnit: 'cm',
        primaryStatus: 'Safe Range (Optimal)',
        secondaries: [
          { label: 'Echo Flight', val: '2.91', unit: 'ms' },
          { label: 'Sampling Rate', val: '20', unit: 'Hz' },
          { label: 'Sensor Drift', val: '±0.3', unit: 'cm' },
        ],
        waveform: [49.2, 49.5, 49.3, 49.7, 49.4, 49.5, 49.6, 49.4, 49.5, 49.5],
        waveformUnit: 'Echo Distance (cm)',
        waveformRange: 'Target Range: 45.0 – 60.0 cm',
        serialLogs: [
          { time: '14:20:11.890', tag: 'PULSE', msg: 'TRIG GPIO18: 10µs ultrasonic burst dispatched' },
          { time: '14:20:11.893', tag: 'ECHO', msg: 'ECHO GPIO19: Duration 2.91ms -> Calculated: 49.52 cm' },
          { time: '14:20:12.190', tag: 'FILTER', msg: 'Kalman filtering converged: variance < 0.08 cm' },
          { time: '14:20:12.440', tag: 'STATUS', msg: 'Optimal head-to-screen distance maintained' },
        ],
      },
    },
    {
      id: 'mpu-6040',
      name: 'MPU-6040',
      hardware: 'MPU-6040',
      iconType: 'compass',
      connectionLink: 'GPIO Digital Link',
      baudRate: 'I2C Bus @ 400kHz (Addr: 0x68)',
      lastSync: 'October 29, 2026',
      status: 'Active',
      specs: {
        core: 'InvenSense 6-Axis MotionTracking IMU (Gyro + Accel)',
        firmware: 'InvenSense DMP v6.12 Firmware',
        hardwareId: 'I2C_ADDR_0x68 (SDA:21, SCL:22)',
        protocol: 'I2C Fast Mode @ 400 kbps',
      },
      telemetry: {
        primaryLabel: 'Cervical Pitch',
        primaryVal: 6.3,
        primaryUnit: '°',
        primaryStatus: 'Safe Posture Angle',
        secondaries: [
          { label: 'Lateral Roll', val: '+1.2', unit: '°' },
          { label: 'Gyro Drift', val: '0.02', unit: '°/s' },
          { label: 'Gravity Vector', val: '0.98', unit: 'g' },
        ],
        waveform: [6.1, 6.3, 6.2, 6.5, 6.4, 6.2, 6.3, 6.4, 6.2, 6.3],
        waveformUnit: 'Pitch Angle (°)',
        waveformRange: 'Ergonomic Safe Limit: < 15.0°',
        serialLogs: [
          { time: '14:20:11.810', tag: 'I2C', msg: 'Addr 0x68: DMP FIFO packet read (42 bytes ok)' },
          { time: '14:20:11.960', tag: 'DMP', msg: 'Quaternion q=[0.998, 0.055, 0.010, 0.003]' },
          { time: '14:20:12.160', tag: 'CAL', msg: 'Zero-bias dynamic gyro compensation running' },
          { time: '14:20:12.360', tag: 'POSTURE', msg: 'Upright alignment: Pitch 6.3° | Roll +1.2°' },
        ],
      },
    },
    {
      id: 'ov3660',
      name: 'OV3660',
      hardware: 'OV3660',
      iconType: 'video',
      connectionLink: 'GPIO Digital Link',
      baudRate: 'DVP 8-bit Parallel @ 20MHz',
      lastSync: 'October 29, 2026',
      status: 'Active',
      specs: {
        core: 'OmniVision 1/5" CMOS 3MP Image Sensor',
        firmware: 'ESP32-CAM HAL v2.0.4',
        hardwareId: 'SCCB_ADDR_0x78 (Cam DVP 16-Pin)',
        protocol: 'DMA Parallel / MJPEG 30FPS',
      },
      telemetry: {
        primaryLabel: 'Stream Frame Rate',
        primaryVal: 30.3,
        primaryUnit: 'FPS',
        primaryStatus: 'Fluid Video Stream',
        secondaries: [
          { label: 'Resolution', val: '1600x1200', unit: 'UXGA' },
          { label: 'Pose Latency', val: '22', unit: 'ms' },
          { label: 'Keypoints', val: '33 / 33', unit: 'Locked' },
        ],
        waveform: [30.1, 30.4, 30.2, 30.5, 30.3, 30.2, 30.4, 30.3, 30.5, 30.3],
        waveformUnit: 'Frame Rate (FPS)',
        waveformRange: 'DMA Bandwidth: 4.8 MB/s (100% Sync)',
        serialLogs: [
          { time: '14:20:11.842', tag: 'SCCB', msg: 'Sensor 0x78 ACK: OV3660 Silicon ID 0x3660 verified' },
          { time: '14:20:12.104', tag: 'DMA', msg: 'Frame #4820 buffer transferred (1600x1200 @ 30.3 FPS)' },
          { time: '14:20:12.280', tag: 'AI', msg: 'MediaPipe pose pipeline: 33 body keypoints locked' },
          { time: '14:20:12.410', tag: 'LATENCY', msg: 'Inference pipeline latency: 22ms (Real-time OK)' },
        ],
      },
    },
  ]);

  // Subtle real-time telemetry oscillation for realistic live feel
  const [telemetryTick, setTelemetryTick] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setTelemetryTick((prev) => prev + 1);
    }, 1800);
    return () => clearInterval(timer);
  }, []);

  // Currently inspected device
  const selectedDevice =
    devices.find((d) => d.id === selectedDeviceId) || devices[0];

  // Toast feedback helper
  const showToast = (message, type = 'success') => {
    setFeedbackToast({ message, type });
    setTimeout(() => {
      setFeedbackToast(null);
    }, 3200);
  };

  // Quick Action: Scan Devices
  const handleScanDevices = () => {
    if (isScanning) return;
    setIsScanning(true);
    showToast('Memindai bus serial USB & tautan hardware GPIO...', 'info');

    setTimeout(() => {
      setIsScanning(false);
      const nowStr = new Date().toLocaleDateString('en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      });
      setDevices((prev) => prev.map((d) => ({ ...d, lastSync: nowStr })));
      showToast('Pemindaian bus selesai: 4 modul hardware aktif & terverifikasi');
    }, 1200);
  };

  // Inline editing actions
  const handleStartEdit = (e, device) => {
    e.stopPropagation();
    setEditingId(device.id);
    setEditingName(device.name);
  };

  const handleSaveEdit = (e, id) => {
    e.stopPropagation();
    if (!editingName.trim()) return;
    setDevices((prev) =>
      prev.map((dev) =>
        dev.id === id ? { ...dev, name: editingName.trim() } : dev
      )
    );
    showToast('Nama perangkat berhasil diperbarui');
    setEditingId(null);
    setEditingName('');
  };

  const handleCancelEdit = (e) => {
    e.stopPropagation();
    setEditingId(null);
    setEditingName('');
  };

  // Helper to render icon for device cards
  const renderDeviceIcon = (type, className = 'w-4 h-4 text-[#9764E9]') => {
    switch (type) {
      case 'ruler':
        return <Ruler className={className} />;
      case 'compass':
        return <Compass className={className} />;
      case 'video':
        return <Video className={className} />;
      default:
        return <Cpu className={className} />;
    }
  };

  // Theming classes synchronized strictly with Dashboard & Insights
  const theme = {
    bg: isDark ? 'bg-[#090d16]' : 'bg-[#f4f6fa]',
    text: isDark ? 'text-white' : 'text-slate-900',
    card: isDark
      ? 'bg-slate-900/60 border-slate-800/80 text-white shadow-xl shadow-black/30'
      : 'bg-white/95 border-slate-200/90 text-slate-800 shadow-xl shadow-slate-200/50',
    innerFeed: isDark ? 'bg-[#090b12] border-slate-800/80' : 'bg-slate-100/90 border-slate-200',
    sidebar: isDark
      ? 'bg-slate-900/60 border-slate-800/80'
      : 'bg-white/95 border-slate-200/90 shadow-md',
    navInactive: isDark
      ? 'border-[#232438] bg-[#13141f]/80 text-slate-300 hover:text-white hover:bg-slate-800/60'
      : 'border-slate-200 bg-white/90 text-slate-600 hover:text-slate-900 shadow-sm',
    muted: isDark ? 'text-slate-400' : 'text-slate-500',
    dropdown: isDark
      ? 'bg-[#161726] border-[#28293F] text-slate-200 shadow-2xl'
      : 'bg-white border-slate-200 text-slate-800 shadow-2xl',
  };

  // Calculate live oscillation for selected device primary metric
  let primaryDisplayVal = selectedDevice.telemetry.primaryVal;
  if (selectedDevice.id === 'hc-sr04') {
    const osc = (telemetryTick % 4) * 0.1 - 0.2;
    primaryDisplayVal = (49.5 + osc).toFixed(1);
  } else if (selectedDevice.id === 'mpu-6040') {
    const osc = (telemetryTick % 3) * 0.1 - 0.1;
    primaryDisplayVal = (6.3 + osc).toFixed(1);
  } else if (selectedDevice.id === 'ov3660') {
    const osc = (telemetryTick % 2) * 0.2 - 0.1;
    primaryDisplayVal = (30.3 + osc).toFixed(1);
  }

  // Generate dynamic SVG sparkline coordinates for the lower diagnostic container
  const waveformPoints = selectedDevice.telemetry.waveform.map((val, idx) => {
    // apply slight tick variation for subtle life
    const tickShift = idx === selectedDevice.telemetry.waveform.length - 1 ? (telemetryTick % 2) * 0.1 : 0;
    return val + tickShift;
  });

  const minWave = Math.min(...waveformPoints);
  const maxWave = Math.max(...waveformPoints);
  const waveDiff = maxWave - minWave || 1;

  const svgWidth = 420;
  const svgHeight = 70;
  const stepX = svgWidth / (waveformPoints.length - 1);

  const coords = waveformPoints.map((val, idx) => {
    const x = idx * stepX;
    const y = svgHeight - 12 - ((val - minWave) / waveDiff) * (svgHeight - 24);
    return { x, y, val };
  });

  // Construct smooth SVG cubic path
  const pathD = coords.reduce((acc, pt, i, arr) => {
    if (i === 0) return `M ${pt.x} ${pt.y}`;
    const prev = arr[i - 1];
    const cp1x = prev.x + (pt.x - prev.x) / 2;
    const cp1y = prev.y;
    const cp2x = prev.x + (pt.x - prev.x) / 2;
    const cp2y = pt.y;
    return `${acc} C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${pt.x} ${pt.y}`;
  }, '');

  const areaD = `${pathD} L ${coords[coords.length - 1].x} ${svgHeight} L ${coords[0].x} ${svgHeight} Z`;

  return (
    <div
      className={`min-h-screen ${theme.bg} ${theme.text} font-['Poppins'] transition-colors duration-300 flex flex-col p-4 sm:p-6 lg:p-8 select-none relative`}
    >
      {/* Toast Feedback Notification */}
      {feedbackToast && (
        <div className="fixed top-5 right-5 z-50 animate-in fade-in slide-in-from-top-3 duration-200 pointer-events-none">
          <div
            className={`flex items-center gap-2.5 px-4 py-3 rounded-2xl border text-sm font-medium shadow-2xl backdrop-blur-md ${
              feedbackToast.type === 'info'
                ? 'bg-[#1a1b2e]/95 border-purple-500/40 text-purple-200'
                : 'bg-[#0d2218]/95 border-emerald-500/40 text-emerald-300'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{feedbackToast.message}</span>
          </div>
        </div>
      )}

      {/* =========================================
          TOP HEADER BAR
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

          {/* Navigation Pill Tabs: Overview, Insights, Devices, Preferences */}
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

        {/* Right Action Cluster strictly synchronized with Dashboard & Insights */}
        <div className="flex items-center gap-3 sm:gap-4 ml-auto relative">
          {/* Notification Bell with red unread dot */}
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
              <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-red-500 ring-2 ring-[#0c0d14]" />
            </button>

            {/* Notifications Dropdown */}
            {isNotificationsOpen && (
              <div
                className={`absolute right-0 mt-2 w-72 rounded-2xl border p-3 z-50 animate-in fade-in slide-in-from-top-2 duration-150 ${theme.dropdown}`}
              >
                <div className="flex items-center justify-between pb-2 border-b border-slate-800/40 mb-2">
                  <span className="text-xs font-semibold">Notifikasi Sistem</span>
                  <span className="text-[10px] text-slate-400">2 Baru</span>
                </div>
                <div className="space-y-2 text-xs">
                  <div className="p-2 rounded-xl bg-[#9764E9]/10 border border-[#9764E9]/30 text-purple-300">
                    <p className="font-medium text-[11px]">Hardware Linked</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">ESP32-S3 Serial Master Active (COM3)</p>
                  </div>
                  <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                    <p className="font-medium text-[11px]">Sensors Synchronized</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">HC-SR04, MPU-6040 & OV3660 OK</p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Dark Mode / Light Mode Switcher Slider Toggle */}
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

          {/* User Profile Dropdown Pill matching Dashboard & Insights */}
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
          className={`hidden lg:flex w-16 rounded-[34px] border ${theme.sidebar} backdrop-blur-md flex-col items-center justify-between py-6 self-stretch min-h-[580px] shrink-0 transition-all`}
        >
          {/* Top Nav Icons */}
          <div className="flex flex-col items-center gap-4">
            {/* Dashboard / Overview Icon */}
            <button
              onClick={() => handleTabClick('Overview')}
              className="w-11 h-11 rounded-full text-slate-400 hover:text-white hover:bg-slate-800/40 flex items-center justify-center transition-all cursor-pointer"
              title="Overview Dashboard"
            >
              <LayoutGrid className="w-5 h-5" />
            </button>

            {/* Insights Analytics Icon */}
            <button
              onClick={() => handleTabClick('Insights')}
              className="w-11 h-11 rounded-full text-slate-400 hover:text-white hover:bg-slate-800/40 flex items-center justify-center transition-all cursor-pointer"
              title="Insights & Analytics"
            >
              <TrendingUp className="w-5 h-5" />
            </button>

            {/* Devices Icon: Active Gradient Pill matching screenshot */}
            <div
              className="w-12 h-12 rounded-full bg-gradient-to-br from-[#28293F] to-[#9764E9] border border-purple-400/30 text-white flex items-center justify-center shadow-lg shadow-[#9764E9]/30 cursor-pointer transition-transform hover:scale-105"
              title="Devices Management"
            >
              <Network className="w-5 h-5 text-white" />
            </div>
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

        {/* Main Content Area */}
        <div className="flex-1 w-full flex flex-col gap-6">
          {/* Page Header Section */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-1">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Devices
              </h1>
              <p className={`text-xs sm:text-sm ${theme.muted} mt-1`}>
                Manage your connected IoT hardware modules.
              </p>
            </div>

            {/* Action Button: [ Scan Devices ] - Fully rounded pill-shaped on both ends */}
            <button
              onClick={handleScanDevices}
              disabled={isScanning}
              className="px-5 py-2.5 rounded-full text-xs sm:text-sm font-medium transition-all duration-200 cursor-pointer flex items-center gap-2 bg-gradient-to-r from-[#28293F] to-[#9764E9] text-white shadow-lg shadow-[#9764E9]/25 hover:shadow-[#9764E9]/40 hover:scale-[1.02] active:scale-[0.98] border border-purple-400/30 self-start sm:self-auto shrink-0 disabled:opacity-70 disabled:cursor-not-allowed"
            >
              <Scan className={`w-4 h-4 ${isScanning ? 'animate-spin' : ''}`} />
              <span>{isScanning ? 'Scanning Bus...' : 'Scan Devices'}</span>
            </button>
          </div>

          {/* Bento-Grid 2-Column Architecture */}
          <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* ====================================================
                LEFT COLUMN (7 cols): Clean Minimalist Device List
            ==================================================== */}
            <div className="lg:col-span-7 xl:col-span-7 flex flex-col gap-4">
              {devices.map((device) => {
                const isSelected = selectedDeviceId === device.id;
                const isEditing = editingId === device.id;

                return (
                  <div
                    key={device.id}
                    onClick={() => setSelectedDeviceId(device.id)}
                    className={`rounded-3xl p-5 sm:p-6 border backdrop-blur-md transition-all duration-200 cursor-pointer relative ${
                      isSelected
                        ? 'bg-slate-900/80 border-[#9764E9]/70 shadow-lg shadow-purple-950/20 ring-1 ring-purple-500/20'
                        : `${theme.card} hover:border-slate-700/80 hover:bg-slate-900/40`
                    }`}
                  >
                    {/* Header Row: Icon + Module Name + Edit + Clean Minimalist Status Badge */}
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2.5">
                        <div className="flex items-center justify-center shrink-0">
                          {renderDeviceIcon(
                            device.iconType,
                            'w-4 h-4 text-[#9764E9]'
                          )}
                        </div>

                        {isEditing ? (
                          <div
                            className="flex items-center gap-1.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="text"
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              className="text-sm font-semibold rounded-xl bg-slate-900 border border-purple-500/50 px-2.5 py-0.5 text-white focus:outline-none focus:ring-1 focus:ring-purple-400"
                              autoFocus
                            />
                            <button
                              onClick={(e) => handleSaveEdit(e, device.id)}
                              className="p-1 rounded-lg bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30"
                              title="Simpan"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={(e) => handleCancelEdit(e)}
                              className="p-1 rounded-lg bg-slate-800 text-slate-400 hover:bg-slate-700"
                              title="Batal"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm sm:text-base tracking-tight text-white">
                              {device.name}
                            </span>
                            <button
                              onClick={(e) => handleStartEdit(e, device)}
                              className="text-slate-500 hover:text-white transition-colors cursor-pointer p-0.5"
                              title="Edit Module Name"
                            >
                              <Edit2 className="w-3 h-3 text-slate-400" />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Clean Minimalist Status Pill matching device page.png */}
                      <span className="text-xs font-medium text-emerald-400 bg-[#0e271f] border border-emerald-900/60 px-3.5 py-0.5 rounded-full select-none">
                        Active
                      </span>
                    </div>

                    {/* 3-Column Specifications Row */}
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      {/* Col 1: Hardware */}
                      <div>
                        <p className="text-[11px] text-slate-400 font-normal">Hardware</p>
                        <p className="text-xs text-slate-300 font-mono mt-1 truncate">
                          {device.hardware}
                        </p>
                      </div>

                      {/* Col 2: Connection Link */}
                      <div>
                        <p className="text-[11px] text-slate-400 font-normal">Connection Link</p>
                        <div className="flex items-center gap-1.5 text-xs text-slate-300 font-mono mt-1">
                          {/* Mini Green Capsule Link Indicator */}
                          <span className="w-4 h-2 rounded-full border border-emerald-400 flex items-center justify-center shrink-0">
                            <span className="w-1.5 h-0.5 rounded-full bg-emerald-400" />
                          </span>
                          <span className="truncate">{device.connectionLink}</span>
                        </div>
                      </div>

                      {/* Col 3: Last Sync */}
                      <div>
                        <p className="text-[11px] text-slate-400 font-normal">Last Sync</p>
                        <p className="text-xs text-slate-300 font-mono mt-1 truncate">
                          {device.lastSync}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* ====================================================
                RIGHT COLUMN (5 cols): Dynamic Device Inspector Panel
            ==================================================== */}
            <div className="lg:col-span-5 xl:col-span-5 flex flex-col h-full">
              <div
                className={`rounded-3xl p-6 sm:p-7 border ${theme.card} backdrop-blur-md flex flex-col justify-between h-full transition-all duration-300`}
              >
                <div>
                  {/* 1. Header: Clean Icon + Selected Device Name (Matching Reference Design) */}
                  <div className="flex items-center gap-3">
                    <div className="text-[#9764E9] shrink-0">
                      {renderDeviceIcon(selectedDevice.iconType, 'w-5 h-5 text-[#9764E9]')}
                    </div>
                    <h2 className="font-semibold text-base sm:text-lg tracking-tight text-white leading-tight">
                      {selectedDevice.name}
                    </h2>
                  </div>

                  {/* 2. Hardware Specifications Section */}
                  <div className="mt-6">
                    <h3 className="text-sm font-semibold tracking-tight text-white mb-3">
                      Hardware Specifications
                    </h3>

                    <div className="space-y-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400 font-normal">Hardware Core</span>
                        <span className="text-slate-200 text-right font-mono truncate max-w-[230px]">
                          {selectedDevice.specs.core}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400 font-normal">Firmware / Driver</span>
                        <span className="text-slate-200 text-right font-mono">
                          {selectedDevice.specs.firmware}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400 font-normal">MAC / Hardware ID</span>
                        <span className="text-slate-200 text-right font-mono">
                          {selectedDevice.specs.hardwareId}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400 font-normal">Communication Protocol</span>
                        <span className="text-slate-200 text-right font-mono">
                          {selectedDevice.specs.protocol}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 3. Live Diagnostics Section */}
                  <div className="mt-6">
                    <h3 className="text-sm font-semibold tracking-tight text-white mb-2">
                      Live Diagnostics
                    </h3>

                    {/* Primary Large Metric */}
                    <div className="flex items-baseline mb-3">
                      <span className="text-5xl font-light tracking-tight text-white">
                        {primaryDisplayVal}
                      </span>
                      <span className="text-base font-light ml-2 text-slate-400">
                        {selectedDevice.telemetry.primaryUnit}
                      </span>
                    </div>

                    {/* Secondary Metrics Row (3 Columns) */}
                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800/40 text-xs">
                      {selectedDevice.telemetry.secondaries.map((sec, idx) => (
                        <div key={idx}>
                          <p className="text-[11px] text-slate-400 font-normal">{sec.label}</p>
                          <p className="text-xs font-mono text-slate-200 mt-0.5">
                            {sec.val} <span className="text-[10px] text-slate-400 ml-0.5">{sec.unit}</span>
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 4. Structured Lower Diagnostic Container (Solving the Empty Space) */}
                <div className={`mt-6 rounded-2xl border ${theme.innerFeed} p-4 flex flex-col justify-between min-h-[175px]`}>
                  {/* Container Header Bar */}
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-800/40">
                    <div className="flex items-center gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      <span className="text-[11px] font-mono text-slate-300 font-medium">
                        {diagnosticView === 'waveform' ? 'Signal Telemetry Stream' : 'Serial Bus Monitor'}
                      </span>
                    </div>

                    {/* View Switcher: Waveform vs Serial */}
                    <div className="flex items-center gap-1 bg-slate-900/60 p-0.5 rounded-lg border border-slate-800/60">
                      <button
                        onClick={() => setDiagnosticView('waveform')}
                        className={`px-2 py-0.5 rounded text-[10px] font-mono transition-colors flex items-center gap-1 ${
                          diagnosticView === 'waveform'
                            ? 'bg-[#9764E9]/20 text-purple-300 font-medium'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                        title="Tampilkan grafik gelombang telemetry"
                      >
                        <LineChart className="w-3 h-3" />
                        <span>Waveform</span>
                      </button>
                      <button
                        onClick={() => setDiagnosticView('serial')}
                        className={`px-2 py-0.5 rounded text-[10px] font-mono transition-colors flex items-center gap-1 ${
                          diagnosticView === 'serial'
                            ? 'bg-[#9764E9]/20 text-purple-300 font-medium'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                        title="Tampilkan raw serial stream feed"
                      >
                        <Terminal className="w-3 h-3" />
                        <span>Serial Log</span>
                      </button>
                    </div>
                  </div>

                  {/* Body: Diagnostic Waveform or Raw Serial Feed */}
                  {diagnosticView === 'waveform' ? (
                    <div className="flex flex-col justify-between flex-1">
                      {/* Live SVG Signal Waveform */}
                      <div className="relative w-full h-[70px] overflow-hidden">
                        <svg viewBox={`0 0 ${svgWidth} ${svgHeight}`} className="w-full h-full overflow-visible">
                          <defs>
                            <linearGradient id="waveGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#9764E9" stopOpacity="0.35" />
                              <stop offset="100%" stopColor="#9764E9" stopOpacity="0.0" />
                            </linearGradient>
                          </defs>

                          {/* Gradient Area */}
                          <path d={areaD} fill="url(#waveGrad)" />

                          {/* Spline Path */}
                          <path
                            d={pathD}
                            fill="none"
                            stroke="#9764E9"
                            strokeWidth="2"
                            strokeLinecap="round"
                            className="transition-all duration-300 ease-out"
                          />

                          {/* Active Realtime Pulse Dot at latest coordinate */}
                          {coords.length > 0 && (
                            <>
                              <circle
                                cx={coords[coords.length - 1].x}
                                cy={coords[coords.length - 1].y}
                                r="4"
                                fill="#ffffff"
                                stroke="#9764E9"
                                strokeWidth="2"
                              />
                              <circle
                                cx={coords[coords.length - 1].x}
                                cy={coords[coords.length - 1].y}
                                r="7"
                                fill="#9764E9"
                                fillOpacity="0.3"
                                className="animate-ping"
                              />
                            </>
                          )}
                        </svg>
                      </div>

                      {/* Waveform Metric Footer */}
                      <div className="flex items-center justify-between pt-2 border-t border-slate-800/40 text-[10px] font-mono text-slate-400">
                        <span>{selectedDevice.telemetry.waveformRange}</span>
                        <span className="text-emerald-400 flex items-center gap-1">
                          <Activity className="w-3 h-3 text-emerald-400" />
                          50Hz • Real-Time Sync
                        </span>
                      </div>
                    </div>
                  ) : (
                    /* Raw Serial Stream Terminal View */
                    <div className="flex flex-col justify-between flex-1 font-mono text-[11px] space-y-1.5 overflow-hidden">
                      <div className="space-y-1">
                        {selectedDevice.telemetry.serialLogs.map((log, i) => (
                          <div key={i} className="flex items-center gap-2 text-slate-300 truncate">
                            <span className="text-slate-500 text-[10px]">{log.time}</span>
                            <span className="px-1.5 py-0.2 rounded text-[9px] bg-purple-950/50 text-purple-300 border border-purple-800/40">
                              {log.tag}
                            </span>
                            <span className="text-slate-300 truncate">{log.msg}</span>
                          </div>
                        ))}
                      </div>

                      <div className="pt-1.5 border-t border-slate-800/40 flex items-center justify-between text-[10px] text-slate-400">
                        <span>Bus Link: {selectedDevice.baudRate}</span>
                        <span className="text-emerald-400">0 Packet Drops</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
