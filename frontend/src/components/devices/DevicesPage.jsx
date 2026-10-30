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

  // Selected device ID for dynamic data binding
  const [selectedDeviceId, setSelectedDeviceId] = useState('esp32-s3');

  // Inline editing state for module names
  const [editingId, setEditingId] = useState(null);
  const [editingName, setEditingName] = useState('');

  // Live telemetry state for hardware modules
  const [liveDistance, setLiveDistance] = useState(49.5);
  const [livePitch, setLivePitch] = useState(6.3);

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

  // Connected IoT hardware modules with telemetry data
  const [devices, setDevices] = useState([
    {
      id: 'esp32-s3',
      name: 'NodeMCU ESP8266 (Main Controller)',
      hardware: 'NodeMCU ESP8266',
      iconType: 'cpu',
      connectionLink: 'USB COM3',
      baudRate: '115200 baud (CDC Serial)',
      lastSync: new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
      status: 'Active',
      specs: {
        core: 'Tensilica L106 32-bit RISC Core @ 80/160MHz',
        firmware: 'PlatformIO Arduino / TEGAR v2.1.0 (PnP Ready)',
        hardwareId: 'USB\\VID_0403&PID_6001 (COM3)',
        protocol: 'USB UART / High-Speed WebSocket Stream',
      },
      telemetry: {
        primaryLabel: 'CPU Frequency',
        primaryVal: 160,
        primaryUnit: 'MHz',
        primaryStatus: 'Optimal Clock',
        secondaries: [
          { label: 'Free Heap', val: '42.8', unit: 'KB' },
          { label: 'Serial Latency', val: '1.1', unit: 'ms' },
          { label: 'Core Voltage', val: '3.30', unit: 'V' },
        ],
        streamHeights: [16, 24, 48, 30, 78, 44, 40, 26, 54, 42, 74, 54, 46],
        serialLogs: [
          { time: '14:20:11.750', tag: 'SYS', msg: 'USB CDC Serial bridge initialized on COM3' },
          { time: '14:20:11.890', tag: 'OK', msg: 'ESP8266 running @ 160MHz without thermal throttling' },
          { time: '14:20:12.140', tag: 'BUS', msg: 'TX/RX packet stream: 16 packets/sec (<5ms latency)' },
          { time: '14:20:12.380', tag: 'PnP', msg: 'Hot-Plug detection listener actively monitoring' },
        ],
      },
    },
    {
      id: 'hc-sr04',
      name: 'HC-SR04 Ultrasonic Sensor',
      hardware: 'HC-SR04',
      iconType: 'ruler',
      connectionLink: 'GPIO Digital Link',
      baudRate: 'Trig: GPIO2 (D4) / Echo: GPIO15 (D8)',
      lastSync: new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
      status: 'Active',
      specs: {
        core: 'Piezoelectric Ultrasonic Transducer Array (40kHz)',
        firmware: 'Interrupt High-Precision Pulse-Width HAL',
        hardwareId: 'GPIO_PIN_2_15 (Dual Pin Trigger/Echo)',
        protocol: 'Time-of-Flight (ToF) Digital Sonic Pulse',
      },
      telemetry: {
        primaryLabel: 'Live Distance',
        primaryVal: 49.5,
        primaryUnit: 'cm',
        primaryStatus: 'Safe Range (Optimal)',
        secondaries: [
          { label: 'Echo Flight', val: '2.91', unit: 'ms' },
          { label: 'Sampling Rate', val: '16', unit: 'Hz' },
          { label: 'Sensor Drift', val: '±0.2', unit: 'cm' },
        ],
        streamHeights: [12, 20, 52, 34, 76, 42, 38, 28, 52, 40, 78, 58, 48],
        serialLogs: [
          { time: '14:20:11.890', tag: 'PULSE', msg: 'TRIG GPIO2: 10µs ultrasonic burst dispatched' },
          { time: '14:20:11.893', tag: 'ECHO', msg: 'ECHO GPIO15: Duration 2.91ms -> 49.5 cm' },
          { time: '14:20:12.190', tag: 'FILTER', msg: 'Jitter filtering converged: variance < 0.05 cm' },
          { time: '14:20:12.440', tag: 'STATUS', msg: 'Optimal head-to-screen distance verified' },
        ],
      },
    },
    {
      id: 'mpu-6040',
      name: 'MPU-6050 6-Axis Gyro & Accel',
      hardware: 'MPU-6050',
      iconType: 'compass',
      connectionLink: 'I2C Bus (Fast Mode)',
      baudRate: 'I2C Fast @ 400kHz (Addr: 0x68)',
      lastSync: new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
      status: 'Active',
      specs: {
        core: 'InvenSense 6-Axis MotionTracking IMU (Gyro + Accel)',
        firmware: 'Embedded Digital Motion Processor (DMP)',
        hardwareId: 'I2C_ADDR_0x68 (SDA: D2, SCL: D1)',
        protocol: 'I2C Fast Mode @ 400 kbps',
      },
      telemetry: {
        primaryLabel: 'Cervical Pitch',
        primaryVal: 6.3,
        primaryUnit: '°',
        primaryStatus: 'Safe Posture Angle',
        secondaries: [
          { label: 'Zero Offset', val: '0.0', unit: '°' },
          { label: 'Gyro Drift', val: '0.01', unit: '°/s' },
          { label: 'Gravity Vector', val: '0.99', unit: 'g' },
        ],
        streamHeights: [15, 26, 46, 30, 82, 46, 42, 24, 56, 44, 72, 52, 44],
        serialLogs: [
          { time: '14:20:11.810', tag: 'I2C', msg: 'Addr 0x68: DMP FIFO packet read (42 bytes ok)' },
          { time: '14:20:11.960', tag: 'PITCH', msg: 'Cervical pitch computed via atan2(x, sqrt(y²+z²))' },
          { time: '14:20:12.160', tag: 'CAL', msg: 'Dynamic ergonomic baseline offset active' },
          { time: '14:20:12.360', tag: 'POSTURE', msg: 'Upright alignment: Pitch 6.3° (Zona AMAN)' },
        ],
      },
    },
    {
      id: 'ov3660',
      name: 'OV3660 / AI Vision Module',
      hardware: 'OV3660 / WebCam',
      iconType: 'video',
      connectionLink: 'MediaPipe Vision Link',
      baudRate: 'DVP Parallel / USB Video 30FPS',
      lastSync: new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
      status: 'Active',
      specs: {
        core: 'OmniVision 3MP CMOS Image Sensor / MediaPipe Pose',
        firmware: 'AI Computer Vision Pipeline v2.0.4',
        hardwareId: 'CAM_DVP_16PIN / USB_VIDEO_STREAM',
        protocol: 'MediaPipe 33-Keypoints Pose Tracking',
      },
      telemetry: {
        primaryLabel: 'Stream Frame Rate',
        primaryVal: 30.2,
        primaryUnit: 'FPS',
        primaryStatus: 'Fluid Video Stream',
        secondaries: [
          { label: 'Resolution', val: '1280x720', unit: 'HD' },
          { label: 'Pose Latency', val: '18', unit: 'ms' },
          { label: 'Keypoints', val: '33 / 33', unit: 'Locked' },
        ],
        streamHeights: [14, 22, 50, 32, 80, 44, 40, 26, 54, 42, 76, 56, 48],
        serialLogs: [
          { time: '14:20:11.842', tag: 'CAM', msg: 'Pose sensor camera initialized successfully' },
          { time: '14:20:12.104', tag: 'DMA', msg: 'Frame buffer synced @ 30.2 FPS (Zero drop)' },
          { time: '14:20:12.280', tag: 'AI', msg: 'MediaPipe pose pipeline: 33 body keypoints tracking' },
          { time: '14:20:12.410', tag: 'LATENCY', msg: 'Inference pipeline latency: 18ms (Real-time OK)' },
        ],
      },
    },
  ]);

  const [telemetryTick, setTelemetryTick] = useState(0);

  // Oscillation & Live WebSocket listener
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
            const isConn = data.status === 'connected';
            setDevices((prev) =>
              prev.map((dev) =>
                dev.id === 'esp32-s3'
                  ? {
                      ...dev,
                      status: isConn ? 'Active' : 'Standby',
                      connectionLink: isConn ? `USB ${data.port || 'COM3'}` : 'Disconnected',
                    }
                  : dev
              )
            );
          }
        } catch {}
      };
    } catch {}

    return () => {
      clearInterval(timer);
      if (ws) ws.close();
    };
  }, []);

  const selectedDevice = devices.find((d) => d.id === selectedDeviceId) || devices[0];

  const showToast = (message, type = 'success') => {
    setFeedbackToast({ message, type });
    setTimeout(() => {
      setFeedbackToast(null);
    }, 3500);
  };

  // Real 1-Click Hardware Scan Action
  const handleScanDevices = async () => {
    if (isScanning) return;
    setIsScanning(true);
    showToast('Memindai seluruh bus serial USB untuk hardware ESP8266...', 'info');

    try {
      const res = await fetch('http://127.0.0.1:8000/api/devices/scan', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        const nowStr = new Date().toLocaleDateString('en-US', {
          month: 'long',
          day: 'numeric',
          year: 'numeric',
        });

        if (data.detected && data.port) {
          setDevices((prev) =>
            prev.map((d) => ({
              ...d,
              status: 'Active',
              connectionLink: d.id === 'esp32-s3' ? `USB ${data.port}` : d.connectionLink,
              lastSync: nowStr,
            }))
          );
          showToast(`Hardware terdeteksi: NodeMCU ESP8266 aktif di ${data.port}!`);
          // Sync device state to Supabase
          if (user?.id) {
            syncDeviceToSupabase(user.id, {
              id: 'esp8266-main',
              name: 'NodeMCU ESP8266 (Main Controller)',
              hardware: 'NodeMCU ESP8266',
              connectionLink: `USB ${data.port}`,
              baudRate: '115200 baud',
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
    showToast('Nama perangkat berhasil diperbarui dan disinkronkan');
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
    muted: isDark ? 'text-slate-400' : 'text-slate-500',
    dropdown: isDark
      ? 'bg-[#161726] border-[#28293F] text-slate-200 shadow-2xl'
      : 'bg-white border-slate-200 text-slate-800 shadow-2xl',
  };

  // Live Metric binding based on selected module
  let primaryDisplayVal = selectedDevice.telemetry.primaryVal;
  if (selectedDevice.id === 'hc-sr04') {
    primaryDisplayVal = liveDistance.toFixed(1);
  } else if (selectedDevice.id === 'mpu-6040') {
    primaryDisplayVal = livePitch.toFixed(1);
  } else if (selectedDevice.id === 'ov3660') {
    primaryDisplayVal = '30.2';
  } else if (selectedDevice.id === 'esp32-s3') {
    primaryDisplayVal = '160';
  }

  const baseStreamHeights = selectedDevice.telemetry.streamHeights || [14, 22, 50, 32, 80, 44, 40, 26, 54, 42, 76, 56, 48];
  const streamPoints = baseStreamHeights.map((val, idx) => {
    const osc = Math.sin(telemetryTick * 1.2 + idx * 0.8) * 1.5;
    return Math.max(8, Math.min(88, val + osc));
  });

  const svgWidth = 440;
  const svgHeight = 90;
  const baselineY = 82;
  const stepX = svgWidth / (streamPoints.length - 1);

  const streamCoords = streamPoints.map((val, idx) => {
    const x = idx * stepX;
    const y = baselineY - (val / 100) * (baselineY - 10);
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
        <aside
          className={`hidden lg:flex w-16 rounded-[34px] border ${theme.sidebar} backdrop-blur-md flex-col items-center justify-between py-6 self-stretch min-h-[580px] shrink-0 transition-all`}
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
          <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-1">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Devices
              </h1>
              <p className={`text-xs sm:text-sm ${theme.muted} mt-1`}>
                Plug-and-play IoT hardware monitoring and bus detection.
              </p>
            </div>

            {/* 1-Click Scan Devices Button */}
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

          {/* Bento-Grid 2-Column: Left List, Right Inspector */}
          <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* LEFT: Device Cards List */}
            <div className="lg:col-span-7 flex flex-col gap-3.5 sm:gap-4 h-full">
              {devices.map((device) => {
                const isSelected = selectedDeviceId === device.id;
                const isEditing = editingId === device.id;

                return (
                  <div
                    key={device.id}
                    onClick={() => setSelectedDeviceId(device.id)}
                    className={`rounded-3xl p-5 sm:p-6 border backdrop-blur-md transition-all duration-200 cursor-pointer relative flex flex-col justify-between flex-1 ${
                      isDark
                        ? isSelected
                          ? 'bg-[#13141f]/95 border-[#9764E9]/80 ring-1 ring-purple-500/20 text-white shadow-xl shadow-purple-950/20'
                          : 'bg-[#13141f]/95 border-[#232438]/90 text-white shadow-xl shadow-black/30 hover:border-[#383a59]'
                        : isSelected
                        ? 'bg-white/95 border-[#9764E9] ring-1 ring-purple-500/20 text-slate-800 shadow-xl'
                        : 'bg-white/95 border-slate-200/90 text-slate-800 shadow-xl shadow-slate-200/50 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 mb-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-purple-950/40 border border-purple-500/30 flex items-center justify-center shrink-0">
                          {renderDeviceIcon(device.iconType)}
                        </div>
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
                          <div className="flex items-center gap-1.5 group/edit">
                            <h3 className="font-semibold text-sm sm:text-base tracking-tight leading-tight">
                              {device.name}
                            </h3>
                            <button
                              onClick={(e) => handleStartEdit(e, device)}
                              className="opacity-0 group-hover/edit:opacity-100 p-1 text-slate-400 hover:text-white transition-opacity"
                              title="Edit Nama"
                            >
                              <Edit2 className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[10px] font-semibold px-2.5 py-0.5 rounded-full border ${
                            device.status === 'Active'
                              ? 'bg-emerald-950/80 text-emerald-400 border-emerald-800/40'
                              : 'bg-amber-950/80 text-amber-400 border-amber-800/40'
                          }`}
                        >
                          {device.status}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-3 pt-3 border-t border-slate-800/30 text-[11px] font-mono text-slate-400">
                      <div>
                        <span className="block text-[10px] text-slate-500">Tautan Port</span>
                        <span className="text-slate-200">{device.connectionLink}</span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-slate-500">Protokol</span>
                        <span className="text-slate-200">{device.baudRate}</span>
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <span className="block text-[10px] text-slate-500">Sinkronisasi</span>
                        <span className="text-purple-300">{device.lastSync}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* RIGHT: Module Telemetry Inspector */}
            <div className="lg:col-span-5 h-full">
              <div
                className={`rounded-3xl p-6 border backdrop-blur-md flex flex-col justify-between h-full ${theme.card}`}
              >
                <div>
                  <div className="flex items-center justify-between pb-4 border-b border-slate-800/40 mb-4">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full bg-purple-950/50 border border-purple-500/30 flex items-center justify-center">
                        {renderDeviceIcon(selectedDevice.iconType)}
                      </div>
                      <div>
                        <h2 className="font-semibold text-sm sm:text-base leading-snug">
                          {selectedDevice.name}
                        </h2>
                        <p className="text-[11px] text-slate-400 font-mono">
                          {selectedDevice.hardware}
                        </p>
                      </div>
                    </div>

                    <span className="text-[11px] font-mono px-2.5 py-1 rounded-full bg-purple-950/30 border border-purple-500/30 text-purple-300">
                      Inspector
                    </span>
                  </div>

                  {/* Primary Metric Hero Card */}
                  <div className="p-4 rounded-2xl bg-[#090a10] border border-[#1c1d2e] mb-4">
                    <span className="text-[11px] text-slate-400 font-mono block mb-1">
                      {selectedDevice.telemetry.primaryLabel}
                    </span>
                    <div className="flex items-baseline gap-2">
                      <span className="text-4xl font-light text-white tracking-tight">
                        {primaryDisplayVal}
                      </span>
                      <span className="text-sm font-mono text-purple-400">
                        {selectedDevice.telemetry.primaryUnit}
                      </span>
                      <span className="ml-auto text-[11px] font-mono px-2 py-0.5 rounded-full bg-emerald-950/60 text-emerald-400 border border-emerald-800/40">
                        {selectedDevice.telemetry.primaryStatus}
                      </span>
                    </div>

                    {/* Secondary Metrics */}
                    <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-slate-800/40 text-center">
                      {selectedDevice.telemetry.secondaries.map((s) => (
                        <div key={s.label}>
                          <span className="text-[10px] text-slate-500 font-mono block">
                            {s.label}
                          </span>
                          <span className="text-xs font-semibold text-slate-200 font-mono">
                            {s.val} {s.unit}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Stream Waveform */}
                  <div className="mb-4">
                    <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono mb-1.5">
                      <span>Stream Waveform</span>
                      <span className="text-emerald-400 flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        Live
                      </span>
                    </div>

                    <div className="w-full rounded-2xl bg-[#090a10] border border-[#1c1d2e] p-2 overflow-hidden">
                      <svg viewBox={`0 0 ${svgWidth} ${svgHeight}`} className="w-full h-20 overflow-visible">
                        <defs>
                          <linearGradient id="streamGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#9764E9" stopOpacity="0.4" />
                            <stop offset="100%" stopColor="#9764E9" stopOpacity="0.0" />
                          </linearGradient>
                        </defs>
                        <path d={streamAreaD} fill="url(#streamGrad)" />
                        <path d={streamPathD} fill="none" stroke="#9764E9" strokeWidth="2" strokeLinecap="round" />
                      </svg>
                    </div>
                  </div>

                  {/* Serial Logs */}
                  <div>
                    <span className="text-[11px] text-slate-400 font-mono block mb-1.5">
                      Bus Event Logs
                    </span>
                    <div className="rounded-2xl bg-[#090a10] border border-[#1c1d2e] p-3 text-[11px] font-mono space-y-1.5 max-h-36 overflow-y-auto">
                      {selectedDevice.telemetry.serialLogs.map((l, idx) => (
                        <div key={idx} className="flex items-start gap-2">
                          <span className="text-slate-500 shrink-0">{l.time}</span>
                          <span className="text-purple-400 font-semibold shrink-0">[{l.tag}]</span>
                          <span className="text-slate-300 leading-tight">{l.msg}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Specs Footer */}
                <div className="mt-4 pt-3 border-t border-slate-800/40 text-[10px] text-slate-400 font-mono space-y-1">
                  <p><span className="text-slate-500">Core:</span> {selectedDevice.specs.core}</p>
                  <p><span className="text-slate-500">Firmware:</span> {selectedDevice.specs.firmware}</p>
                  <p><span className="text-slate-500">Hardware ID:</span> {selectedDevice.specs.hardwareId}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
