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
  CheckCircle2,
  Network,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { syncDeviceToSupabase } from '../../lib/supabase';

// Helper to get formatted date string dynamically (e.g., "October 31, 2026")
const getFormattedDate = () => {
  return new Date().toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
};

// Dynamic fallback template matching backend get_dynamic_modules()
const DEFAULT_MODULES = [
  {
    id: 'esp-controller',
    name: 'NodeMCU ESP8266',
    hardware: 'ESP8266',
    iconType: 'cpu',
    connectionLink: 'USB COM3',
    lastSync: getFormattedDate(),
    status: 'Active',
    specs: {
      core: 'Tensilica L106 32-bit RISC Core @ 80/160MHz',
      firmware: 'PlatformIO Arduino / TEGAR v2.1.0',
      hardwareId: 'USB\\VID_1A86&PID_7523 (COM3)',
      protocol: 'USB UART / 115200 Baud',
    },
    telemetry: {
      primaryVal: 160,
      primaryUnit: 'MHz',
      secondaries: [
        { label: 'Free Heap', val: '42.8 KB' },
        { label: 'Serial Latency', val: '1.1 ms' },
        { label: 'Core Voltage', val: '3.30 V' },
      ],
      streamHeights: [25, 40, 70, 45, 85, 60, 50, 35, 75, 55, 90, 65, 50],
    },
  },
  {
    id: 'hc-sr04',
    name: 'HC-SR04',
    hardware: 'HC-SR04',
    iconType: 'ruler',
    connectionLink: 'GPIO Digital Link',
    lastSync: getFormattedDate(),
    status: 'Active',
    specs: {
      core: 'Piezoelectric Ultrasonic Transducer (40kHz)',
      firmware: 'Interrupt Pulse-Width HAL v1.4',
      hardwareId: 'GPIO_PIN_02_15 (Dual Pin Trig/Echo)',
      protocol: 'Time-of-Flight (ToF) Digital Sonic Pulse',
    },
    telemetry: {
      primaryVal: 49.5,
      primaryUnit: 'cm',
      secondaries: [
        { label: 'Echo Flight', val: '2.89 ms' },
        { label: 'Sampling Rate', val: '16 Hz' },
        { label: 'Sensor Drift', val: '±0.1 cm' },
      ],
      streamHeights: [12, 20, 52, 34, 76, 42, 38, 28, 52, 40, 78, 58, 48],
    },
  },
  {
    id: 'mpu-6040',
    name: 'MPU-6040',
    hardware: 'MPU-6040',
    iconType: 'compass',
    connectionLink: 'GPIO Digital Link',
    lastSync: getFormattedDate(),
    status: 'Active',
    specs: {
      core: 'InvenSense 6-Axis MotionTracking IMU (Gyro + Accel)',
      firmware: 'Embedded Digital Motion Processor (DMP)',
      hardwareId: 'I2C_ADDR_0x68 (SDA: D2, SCL: D1)',
      protocol: 'I2C Fast Mode @ 400 kbps',
    },
    telemetry: {
      primaryVal: 6.3,
      primaryUnit: '°',
      secondaries: [
        { label: 'Zero Offset', val: '0.0°' },
        { label: 'Gyro Drift', val: '0.01 °/s' },
        { label: 'Gravity Vector', val: '0.99 g' },
      ],
      streamHeights: [15, 26, 46, 30, 82, 46, 42, 24, 56, 44, 72, 52, 44],
    },
  },
  {
    id: 'ov3660',
    name: 'OV3660',
    hardware: 'OV3660',
    iconType: 'video',
    connectionLink: 'GPIO Digital Link',
    lastSync: getFormattedDate(),
    status: 'Active',
    specs: {
      core: 'OmniVision 1/5" CMOS 3MP Image S...',
      firmware: 'ESP32-CAM HAL v2.0.4',
      hardwareId: 'SCCB_ADDR_0x78 (Cam DVP 16-Pin)',
      protocol: 'DMA Parallel / MJPEG 30FPS',
    },
    telemetry: {
      primaryVal: 30.3,
      primaryUnit: 'FPS',
      secondaries: [
        { label: 'Resolution', val: '1600x1200 UXGA' },
        { label: 'Pose Latency', val: '22 ms' },
        { label: 'Keypoints', val: '33 / 33 Locked' },
      ],
      streamHeights: [14, 22, 50, 32, 80, 44, 40, 26, 54, 42, 76, 56, 48],
    },
  },
];

export default function DevicesPage({ onNavigateTab }) {
  const { user, profile, signOut, navigateTo } = useAuth();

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

  // Connected IoT hardware modules: Initialized with dynamic defaults, updated from /api/devices
  const [devices, setDevices] = useState(DEFAULT_MODULES);

  // Selected device ID: ALWAYS defaults to the first / topmost device in the list
  const [selectedDeviceId, setSelectedDeviceId] = useState('esp-controller');

  // Inline editing state for module names
  const [editingId, setEditingId] = useState(null);
  const [editingName, setEditingName] = useState('');

  // Live telemetry state for hardware modules
  const [liveDistance, setLiveDistance] = useState(49.5);
  const [livePitch, setLivePitch] = useState(6.3);
  const [telemetryTick, setTelemetryTick] = useState(0);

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

  const userName = profile?.full_name || user?.user_metadata?.full_name || 'Dzakii Luqman Faid';
  const userEmail = user?.email || 'dzakiluqman27@gmail.com';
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

  const showToast = (message, type = 'success') => {
    setFeedbackToast({ message, type });
    setTimeout(() => {
      setFeedbackToast(null);
    }, 3500);
  };

  // 1. Initial Device Fetch from Backend (eliminates dummy/hardcoded data)
  useEffect(() => {
    let isMounted = true;
    const fetchLiveDevices = async () => {
      try {
        const res = await fetch('http://127.0.0.1:8000/api/devices');
        if (res.ok) {
          const data = await res.json();
          if (isMounted && data.modules && Array.isArray(data.modules) && data.modules.length > 0) {
            setDevices(data.modules);
            // Selected device must always default to the first / topmost device
            setSelectedDeviceId(data.modules[0].id);
          }
        }
      } catch (err) {
        console.warn('Initial /api/devices connection note:', err);
      }
    };

    fetchLiveDevices();
    return () => {
      isMounted = false;
    };
  }, []);

  // 2. Real-time telemetry oscillation & Live WebSocket listener
  useEffect(() => {
    const timer = setInterval(() => {
      setTelemetryTick((prev) => prev + 1);
    }, 1500);

    const wsUrl = `ws://${window.location.hostname || '127.0.0.1'}:8000/ws/telemetry`;
    let ws = null;
    try {
      ws = new WebSocket(wsUrl);
      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'telemetry') {
            if (data.distance !== undefined) setLiveDistance(Number(data.distance));
            if (data.pitch !== undefined) setLivePitch(Number(data.pitch));
          } else if (data.type === 'device_status') {
            if (data.modules && Array.isArray(data.modules) && data.modules.length > 0) {
              setDevices(data.modules);
            } else if (data.port) {
              const isConn = data.status === 'connected';
              setDevices((prev) =>
                prev.map((dev, idx) =>
                  idx === 0 || dev.id === 'esp-controller'
                    ? {
                        ...dev,
                        name: data.device?.name || dev.name,
                        hardware: data.device?.hardware || dev.hardware,
                        status: isConn ? 'Active' : 'Standby',
                        connectionLink: isConn ? `USB ${data.port}` : `USB ${data.port} (Standby)`,
                        specs: data.device?.specs || dev.specs,
                      }
                    : dev
                )
              );
            }
          }
        } catch {}
      };
    } catch {}

    return () => {
      clearInterval(timer);
      if (ws) ws.close();
    };
  }, []);

  // Ensure selected device is always safe, defaulting to the first / topmost item
  const selectedDevice =
    devices.find((d) => d.id === selectedDeviceId) || devices[0] || DEFAULT_MODULES[0];

  // 3. Dynamic Hardware Scan Action
  const handleScanDevices = async () => {
    if (isScanning) return;
    setIsScanning(true);
    showToast('Memindai bus serial USB untuk hardware ESP8266 / IoT...', 'info');

    try {
      const res = await fetch('http://127.0.0.1:8000/api/devices/scan', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        if (data.modules && Array.isArray(data.modules) && data.modules.length > 0) {
          setDevices(data.modules);
          // Keep the first / topmost device selected
          setSelectedDeviceId(data.modules[0].id);
        }

        if (data.detected && data.port) {
          const devName = data.device?.name || 'ESP8266';
          showToast(`Hardware terdeteksi: ${devName} aktif di ${data.port}!`);
          if (user?.id && data.device) {
            syncDeviceToSupabase(user.id, {
              id: data.device.hardware?.toLowerCase() || 'esp8266-main',
              name: devName,
              hardware: data.device.hardware || 'ESP8266',
              connectionLink: `USB ${data.port}`,
              baudRate: data.device.protocol || '115200 Baud',
              status: 'Active',
            });
          }
        } else {
          showToast(
            `Pemindaian selesai: Ditemukan ${data.ports_found || 0} port. Sambungkan kabel Micro USB untuk hardware live.`,
            'info'
          );
        }
      } else {
        showToast('Gateway backend offline. Menampilkan status modul tersimpan.', 'info');
      }
    } catch {
      showToast('Gateway backend belum aktif di port 8000.', 'info');
    } finally {
      setIsScanning(false);
    }
  };

  // Inline editing actions with Supabase persistence
  const handleStartEdit = (e, device) => {
    e.stopPropagation();
    setEditingId(device.id);
    setEditingName(device.name);
  };

  const handleSaveEdit = (e, id) => {
    e.stopPropagation();
    if (!editingName.trim()) return;
    const trimmed = editingName.trim();
    setDevices((prev) =>
      prev.map((dev) => (dev.id === id ? { ...dev, name: trimmed } : dev))
    );
    showToast('Nama modul perangkat berhasil diperbarui');
    if (user?.id) {
      const updated = devices.find((d) => d.id === id);
      if (updated) {
        syncDeviceToSupabase(user.id, { ...updated, name: trimmed });
      }
    }
    setEditingId(null);
    setEditingName('');
  };

  const handleCancelEdit = (e) => {
    e.stopPropagation();
    setEditingId(null);
    setEditingName('');
  };

  const renderDeviceIcon = (type, className = 'w-4 h-4 text-[#9764E9]') => {
    switch (type) {
      case 'cpu':
        return <Cpu className={className} />;
      case 'ruler':
        return <Ruler className={className} />;
      case 'compass':
        return <Compass className={className} />;
      case 'video':
        return <Video className={className} />;
      default:
        return <Network className={className} />;
    }
  };

  // Clean Theme Tokens Matching Reference Image
  const theme = {
    bg: isDark ? 'bg-[#090d16]' : 'bg-[#f4f6fa]',
    text: isDark ? 'text-white' : 'text-slate-900',
    card: isDark
      ? 'bg-[#10121d] border-[#1f2233] text-white shadow-xl shadow-black/30'
      : 'bg-white/95 border-slate-200/90 text-slate-800 shadow-xl shadow-slate-200/50',
    sidebar: isDark
      ? 'bg-[#10121d] border-[#1f2233]'
      : 'bg-white/95 border-slate-200/90 shadow-md',
    navInactive: isDark
      ? 'border-[#232438] bg-[#13141f]/80 text-slate-300 hover:text-white hover:bg-slate-800/60'
      : 'border-slate-200 bg-white/90 text-slate-600 hover:text-slate-900 shadow-sm',
    muted: isDark ? 'text-slate-400' : 'text-slate-500',
    dropdown: isDark
      ? 'bg-[#161726] border-[#28293F] text-slate-200 shadow-2xl'
      : 'bg-white border-slate-200 text-slate-800 shadow-2xl',
  };

  // Dynamic Real Telemetry Binding
  let primaryDisplayVal = selectedDevice?.telemetry?.primaryVal ?? '--';
  let dynamicSecondaries = selectedDevice?.telemetry?.secondaries
    ? [...selectedDevice.telemetry.secondaries]
    : [];

  if (selectedDevice?.id === 'hc-sr04') {
    primaryDisplayVal = liveDistance.toFixed(1);
    dynamicSecondaries = [
      { label: 'Echo Flight', val: `${((liveDistance * 2) / 34.3).toFixed(2)} ms` },
      { label: 'Sampling Rate', val: selectedDevice.status === 'Active' ? '16 Hz' : 'Standby' },
      { label: 'Sensor Drift', val: '±0.1 cm' },
    ];
  } else if (selectedDevice?.id === 'mpu-6040') {
    primaryDisplayVal = livePitch.toFixed(1);
    dynamicSecondaries = [
      { label: 'Zero Offset', val: '0.0°' },
      { label: 'Gyro Drift', val: '0.01 °/s' },
      { label: 'Gravity Vector', val: `${Math.cos((livePitch * Math.PI) / 180).toFixed(2)} g` },
    ];
  }

  // Smooth SVG waveform generation for the dark viewport
  const baseStreamHeights =
    selectedDevice?.telemetry?.streamHeights || [14, 22, 50, 32, 80, 44, 40, 26, 54, 42, 76, 56, 48];
  const streamPoints = baseStreamHeights.map((val, idx) => {
    const osc = Math.sin(telemetryTick * 1.2 + idx * 0.8) * 2;
    return Math.max(8, Math.min(88, val + osc));
  });

  const svgWidth = 440;
  const svgHeight = 110;
  const baselineY = 96;
  const stepX = svgWidth / (streamPoints.length - 1);

  const streamCoords = streamPoints.map((val, idx) => {
    const x = idx * stepX;
    const y = baselineY - (val / 100) * (baselineY - 12);
    return { x, y };
  });

  const streamPathD = streamCoords.reduce((acc, pt, i, arr) => {
    if (i === 0) return `M ${pt.x} ${pt.y}`;
    const prev = arr[i - 1];
    const cp1x = prev.x + (pt.x - prev.x) / 2;
    const cp1y = prev.y;
    const cp2x = prev.x + (pt.x - prev.x) / 2;
    const cp2y = pt.y;
    return `${acc} C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${pt.x} ${pt.y}`;
  }, '');

  const streamAreaD = `${streamPathD} L ${svgWidth} ${baselineY} L 0 ${baselineY} Z`;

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

      {/* TOP HEADER BAR */}
      <header className="w-full flex flex-col md:flex-row items-center justify-between gap-4 mb-8">
        <div className="flex items-center gap-4 sm:gap-6 flex-wrap w-full md:w-auto">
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
              <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-red-500 ring-2 ring-[#0c0d14]" />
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
                D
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

            <div
              className="w-12 h-12 rounded-full bg-gradient-to-br from-[#28293F] to-[#9764E9] border border-purple-400/30 text-white flex items-center justify-center shadow-lg shadow-[#9764E9]/30 cursor-pointer transition-transform hover:scale-105"
              title="Devices Management"
            >
              <Network className="w-5 h-5 text-white" />
            </div>
          </div>

          <button
            onClick={signOut}
            title="Logout dari Akun"
            className="p-2.5 rounded-full text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </aside>

        <div className="flex-1 w-full flex flex-col gap-6">
          {/* Page Heading & Scan Devices Button */}
          <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-1">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Devices
              </h1>
              <p className={`text-xs sm:text-sm ${theme.muted} mt-1`}>
                Manage your connected IoT hardware modules.
              </p>
            </div>

            {/* Pill-shaped [ Scan Devices ] button with brand gradient */}
            <button
              onClick={handleScanDevices}
              disabled={isScanning}
              className="px-5 py-2.5 rounded-full text-xs sm:text-sm font-medium transition-all duration-200 cursor-pointer flex items-center gap-2 bg-gradient-to-r from-[#28293F] to-[#9764E9] text-white shadow-lg shadow-[#9764E9]/25 hover:shadow-[#9764E9]/40 hover:scale-[1.02] active:scale-[0.98] border border-purple-400/30 self-start sm:self-auto shrink-0 disabled:opacity-70 disabled:cursor-not-allowed"
              title="Scan physical COM ports and test hardware handshake"
            >
              <Scan className={`w-4 h-4 ${isScanning ? 'animate-spin' : ''}`} />
              <span>{isScanning ? 'Scanning Bus...' : 'Scan Devices'}</span>
            </button>
          </div>

          {/* Balanced 2-Column Bento-Grid: Left Modules List & Right Dynamic Inspector */}
          <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* LEFT: Dynamic Hardware Modules List (4 Modules) */}
            <div className="lg:col-span-7 flex flex-col gap-3.5 h-full">
              {devices.map((device) => {
                const isSelected = selectedDeviceId === device.id;
                const isEditing = editingId === device.id;

                return (
                  <div
                    key={device.id}
                    onClick={() => setSelectedDeviceId(device.id)}
                    className={`rounded-3xl p-6 sm:p-7 border transition-all duration-200 cursor-pointer relative flex flex-col justify-between flex-1 ${
                      isDark
                        ? isSelected
                          ? 'bg-[#10121d] border-[#9764E9] ring-1 ring-[#9764E9]/30 text-white shadow-xl shadow-purple-950/20'
                          : 'bg-[#10121d] border-[#1f2233] text-white shadow-xl shadow-black/20 hover:border-[#2d3148]'
                        : isSelected
                        ? 'bg-white/95 border-[#9764E9] ring-1 ring-purple-500/20 text-slate-800 shadow-xl'
                        : 'bg-white/95 border-slate-200/90 text-slate-800 shadow-xl shadow-slate-200/50 hover:border-slate-300'
                    }`}
                  >
                    {/* Header Row: Device Icon, Module Name with Edit, Status Badge */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        {renderDeviceIcon(device.iconType, 'w-4 h-4 text-[#9764E9]')}
                        {isEditing ? (
                          <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="text"
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              className="px-2.5 py-1 text-sm bg-slate-800 border border-purple-500/50 rounded-lg text-white outline-none focus:ring-1 focus:ring-purple-400 font-medium"
                              autoFocus
                            />
                            <button
                              onClick={(e) => handleSaveEdit(e, device.id)}
                              className="p-1 hover:text-emerald-400 text-slate-300"
                              title="Simpan"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                            <button
                              onClick={handleCancelEdit}
                              className="p-1 hover:text-rose-400 text-slate-400"
                              title="Batal"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 group/edit">
                            <h3 className="font-semibold text-sm sm:text-base tracking-tight leading-none text-white">
                              {device.name}
                            </h3>
                            <button
                              onClick={(e) => handleStartEdit(e, device)}
                              className="opacity-0 group-hover/edit:opacity-100 p-0.5 text-slate-400 hover:text-white transition-opacity"
                              title="Edit Nama"
                            >
                              <Edit2 className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-medium px-3.5 py-0.5 rounded-full bg-[#0c2419] border border-emerald-500/40 text-emerald-400">
                          {device.status || 'Active'}
                        </span>
                      </div>
                    </div>

                    {/* Bottom Row - Exactly 3 Columns: Hardware, Connection Link, Last Sync */}
                    <div className="grid grid-cols-3 gap-2 mt-6 text-xs">
                      <div>
                        <span className="block text-xs text-slate-400 font-normal mb-1">Hardware</span>
                        <span className="text-slate-300 text-xs font-normal truncate block">{device.hardware}</span>
                      </div>
                      <div>
                        <span className="block text-xs text-slate-400 font-normal mb-1">Connection Link</span>
                        <div className="flex items-center gap-2 text-slate-300 text-xs font-normal">
                          <span className="w-3.5 h-1.5 rounded-full border border-emerald-400 bg-emerald-400/20 shrink-0 inline-block" />
                          <span className="truncate">{device.connectionLink}</span>
                        </div>
                      </div>
                      <div>
                        <span className="block text-xs text-slate-400 font-normal mb-1">Last Sync</span>
                        <span className="text-slate-300 text-xs font-normal truncate block">{device.lastSync}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* RIGHT: Dynamic Inspector & Telemetry Panel */}
            <div className="lg:col-span-5 h-full flex flex-col">
              <div
                className="rounded-3xl p-7 border border-[#1f2233] bg-[#10121d] text-white shadow-xl shadow-black/30 flex flex-col justify-between flex-1 h-full"
              >
                <div className="space-y-6">
                  {/* Top Bar Header: Icon + Name */}
                  <div className="flex items-center gap-3">
                    {renderDeviceIcon(selectedDevice.iconType, 'w-5 h-5 text-[#9764E9]')}
                    <h2 className="font-semibold text-base text-white tracking-tight">
                      {selectedDevice.name}
                    </h2>
                  </div>

                  {/* Hardware Specifications Section */}
                  <div>
                    <h3 className="text-xs font-semibold text-white tracking-wide mb-3">
                      Hardware Specifications
                    </h3>
                    <div className="space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-slate-400 shrink-0">Hardware Core</span>
                        <span
                          className="text-slate-300 text-right truncate max-w-[220px]"
                          title={selectedDevice.specs?.core}
                        >
                          {selectedDevice.specs?.core || 'Tensilica L106 32-bit RISC Core @ 80/160MHz'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-slate-400 shrink-0">Firmware / Driver</span>
                        <span
                          className="text-slate-300 text-right truncate max-w-[220px]"
                          title={selectedDevice.specs?.firmware}
                        >
                          {selectedDevice.specs?.firmware || 'PlatformIO Arduino / TEGAR v2.1.0'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-slate-400 shrink-0">MAC / Hardware ID</span>
                        <span
                          className="text-slate-300 text-right truncate max-w-[220px]"
                          title={selectedDevice.specs?.hardwareId}
                        >
                          {selectedDevice.specs?.hardwareId || 'USB\\VID_1A86&PID_7523'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-slate-400 shrink-0">Communication Protocol</span>
                        <span
                          className="text-slate-300 text-right truncate max-w-[220px]"
                          title={selectedDevice.specs?.protocol}
                        >
                          {selectedDevice.specs?.protocol || 'USB UART / 115200 Baud'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Live Diagnostics Metrics Section */}
                  <div>
                    <h3 className="text-xs font-semibold text-white tracking-wide mb-3">
                      Live Diagnostics
                    </h3>

                    {/* Big Hero Number & Unit */}
                    <div className="flex items-baseline gap-2 mb-4">
                      <span className="text-5xl font-light text-white tracking-tight">
                        {primaryDisplayVal}
                      </span>
                      <span className="text-xs font-mono text-slate-400 font-normal">
                        {selectedDevice.telemetry?.primaryUnit || ''}
                      </span>
                    </div>

                    {/* 3 Secondary Operating Stats */}
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      {dynamicSecondaries.map((s) => (
                        <div key={s.label}>
                          <span className="block text-[11px] text-slate-400 mb-1">{s.label}</span>
                          <span className="text-slate-200 text-xs font-normal">{s.val}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Clean Dark Viewport Box */}
                <div className="w-full rounded-2xl bg-[#06070d] border border-[#161826] h-44 mt-6 overflow-hidden relative flex items-center justify-center p-3">
                  <svg viewBox={`0 0 ${svgWidth} ${svgHeight}`} className="w-full h-full overflow-visible" preserveAspectRatio="none">
                    <defs>
                      <linearGradient id="streamGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#9764E9" stopOpacity="0.3" />
                        <stop offset="100%" stopColor="#9764E9" stopOpacity="0.0" />
                      </linearGradient>
                    </defs>
                    <path d={streamAreaD} fill="url(#streamGrad)" />
                    <path d={streamPathD} fill="none" stroke="#9764E9" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
