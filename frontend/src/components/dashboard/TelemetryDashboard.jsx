import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Bell,
  Sun,
  Moon,
  ChevronDown,
  LayoutGrid,
  TrendingUp,
  Network,
  LogOut,
  RefreshCw,
  Camera,
  CameraOff,
  Ruler,
  Compass,
  Video,
  LineChart,
  FileText,
  Cpu,
  CheckCircle2,
  AlertTriangle
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import InsightsPage from '../insights/InsightsPage';
import DevicesPage from '../devices/DevicesPage';
import { saveCalibrationOffset } from '../../lib/supabase';

// Semicircular Gauge for Pitch (MPU-6050)
function PitchGauge({ pitch = 6.3, isDark = true }) {
  const clampedPitch = Math.max(0, Math.min(45, pitch));
  const needleAngle = 180 - (clampedPitch / 45) * 180;
  const needleRad = (needleAngle * Math.PI) / 180;
  const needleLength = 52;
  const needleX = 100 + needleLength * Math.cos(needleRad);
  const needleY = 85 - needleLength * Math.sin(needleRad);

  return (
    <div className="relative w-full flex flex-col items-center justify-center my-1 select-none">
      <svg viewBox="0 0 200 98" className="w-48 sm:w-56 overflow-visible">
        {/* Safe Zone (Green Arc: 0° - 10°) */}
        <path
          d="M 35 85 A 65 65 0 0 1 62.72 31.76"
          fill="none"
          stroke="#10b981"
          strokeWidth="9"
          strokeLinecap="round"
        />
        {/* Warning Zone (Orange Arc: 10° - 22°) */}
        <path
          d="M 62.72 31.76 A 65 65 0 0 1 137.28 31.76"
          fill="none"
          stroke="#f97316"
          strokeWidth="9"
        />
        {/* Danger Zone (Red Arc: 22° - 45°+) */}
        <path
          d="M 137.28 31.76 A 65 65 0 0 1 165 85"
          fill="none"
          stroke="#ef4444"
          strokeWidth="9"
          strokeLinecap="round"
        />

        {/* Needle Line */}
        <line
          x1="100"
          y1="85"
          x2={needleX}
          y2={needleY}
          stroke={isDark ? '#ffffff' : '#1e293b'}
          strokeWidth="2.5"
          strokeLinecap="round"
          className="transition-all duration-300 ease-out"
        />

        {/* Center Pivot Point */}
        <circle
          cx="100"
          cy="85"
          r="4.5"
          fill={isDark ? '#ffffff' : '#1e293b'}
          className="shadow-sm"
        />
        <circle cx="100" cy="85" r="2" fill="#9764E9" />
      </svg>
    </div>
  );
}

// Helper to construct smooth SVG path from coordinate points
function createSmoothPath(points) {
  if (!points || points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

  let path = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const current = points[i];
    const next = points[i + 1];
    const controlX = (current.x + next.x) / 2;
    path += ` C ${controlX} ${current.y}, ${controlX} ${next.y}, ${next.x} ${next.y}`;
  }
  return path;
}

// Real-Time Dynamic Dual Sensor Spline Graph (HC-SR04 & MPU-6050)
function DualSensorGraph({ isDark = true, historyPoints = [], hoveredPoint, setHoveredPoint }) {
  const containerRef = useRef(null);
  const [containerWidth, setContainerWidth] = useState(600);
  const height = 180;

  useEffect(() => {
    if (!containerRef.current) return;

    const updateWidth = () => {
      if (containerRef.current) {
        const w = containerRef.current.clientWidth;
        if (w > 0) setContainerWidth(w);
      }
    };

    updateWidth();

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = entry.contentRect.width;
        if (w > 0) setContainerWidth(w);
      }
    });

    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, []);

  // Use rolling history or fallback sample points
  const points = useMemo(() => {
    if (!historyPoints || historyPoints.length === 0) {
      return [
        { time: '14:20:00', distance: 49.0, pitch: 6.0 },
        { time: '14:20:15', distance: 50.8, pitch: 7.8 },
        { time: '14:20:30', distance: 52.8, pitch: 18.5 },
        { time: '14:20:45', distance: 51.2, pitch: 8.5 },
        { time: '14:21:00', distance: 49.5, pitch: 6.3 },
      ];
    }
    // Take up to 25 evenly spaced points for responsive, silky-smooth rendering
    const stride = Math.max(1, Math.floor(historyPoints.length / 25));
    const sampled = [];
    for (let i = 0; i < historyPoints.length; i += stride) {
      sampled.push(historyPoints[i]);
    }
    if (sampled[sampled.length - 1] !== historyPoints[historyPoints.length - 1]) {
      sampled.push(historyPoints[historyPoints.length - 1]);
    }
    return sampled;
  }, [historyPoints]);

  const paddingX = 14; // Subtle margin so endpoint circles (radius 8px) sit cleanly
  const availableWidth = Math.max(80, containerWidth - paddingX * 2);

  const coords = useMemo(() => {
    const count = points.length;
    return points.map((p, idx) => {
      const x = paddingX + (idx / Math.max(1, count - 1)) * availableWidth;
      // Distance map (0 - 80 cm) -> (Y: 155 to 30)
      const distVal = Math.min(80, Math.max(0, p.distance));
      const yDist = 155 - (distVal / 80) * 120;
      // Pitch map (0 - 45 deg) -> (Y: 155 to 30)
      const pitchVal = Math.min(45, Math.max(0, p.pitch));
      const yPitch = 155 - (pitchVal / 45) * 120;

      return {
        x,
        yDist,
        yPitch,
        dist: p.distance,
        pitch: p.pitch,
        time: p.time || 'Sekarang',
        status: p.status || 'AMAN',
      };
    });
  }, [points, containerWidth, availableWidth]);

  const distPointsList = coords.map((c) => ({ x: c.x, y: c.yDist }));
  const pitchPointsList = coords.map((c) => ({ x: c.x, y: c.yPitch }));

  const distancePath = createSmoothPath(distPointsList);
  const pitchPath = createSmoothPath(pitchPointsList);

  const firstX = coords[0]?.x ?? paddingX;
  const lastX = coords[coords.length - 1]?.x ?? (containerWidth - paddingX);
  const distanceArea = `${distancePath} L ${lastX} ${height} L ${firstX} ${height} Z`;
  const pitchArea = `${pitchPath} L ${lastX} ${height} L ${firstX} ${height} Z`;

  const activeIdx = Math.min(coords.length - 1, Math.max(0, hoveredPoint ?? coords.length - 1));
  const activeCoord = coords[activeIdx] || coords[coords.length - 1];

  return (
    <div ref={containerRef} className="relative w-full h-44 sm:h-52 overflow-hidden select-none">
      <svg
        viewBox={`0 0 ${containerWidth} ${height}`}
        className="w-full h-full overflow-visible"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id="cyanGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.25" />
            <stop offset="100%" stopColor="#06b6d4" stopOpacity="0.0" />
          </linearGradient>

          <linearGradient id="purpleGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#9764E9" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#9764E9" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {/* Grid reference lines extending full width */}
        <line
          x1={0}
          y1="45"
          x2={containerWidth}
          y2="45"
          stroke={isDark ? '#232438' : '#e2e8f0'}
          strokeWidth="1"
          strokeDasharray="4 4"
          opacity="0.45"
        />
        <line
          x1={0}
          y1="95"
          x2={containerWidth}
          y2="95"
          stroke={isDark ? '#232438' : '#e2e8f0'}
          strokeWidth="1"
          strokeDasharray="4 4"
          opacity="0.45"
        />
        <line
          x1={0}
          y1="145"
          x2={containerWidth}
          y2="145"
          stroke={isDark ? '#232438' : '#e2e8f0'}
          strokeWidth="1"
          strokeDasharray="4 4"
          opacity="0.45"
        />

        {/* Area Fills */}
        {distanceArea && <path d={distanceArea} fill="url(#cyanGradient)" />}
        {pitchArea && <path d={pitchArea} fill="url(#purpleGradient)" />}

        {/* Vertical Guide Line at Active Point */}
        {activeCoord && (
          <line
            x1={activeCoord.x}
            y1="15"
            x2={activeCoord.x}
            y2="175"
            stroke="#9764E9"
            strokeWidth="1.5"
            strokeDasharray="3 3"
            opacity="0.8"
          />
        )}

        {/* Spline Lines */}
        {distancePath && (
          <path
            d={distancePath}
            fill="none"
            stroke="#22d3ee"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        )}
        {pitchPath && (
          <path
            d={pitchPath}
            fill="none"
            stroke="#a855f7"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        )}

        {/* Endpoint Nodes (Latest Data) */}
        {coords.length > 0 && (
          <>
            <circle cx={coords[coords.length - 1].x} cy={coords[coords.length - 1].yDist} r="4.5" fill="#22d3ee" />
            <circle cx={coords[coords.length - 1].x} cy={coords[coords.length - 1].yDist} r="8" fill="#22d3ee" fillOpacity="0.25" />

            <circle cx={coords[coords.length - 1].x} cy={coords[coords.length - 1].yPitch} r="4.5" fill="#a855f7" />
            <circle cx={coords[coords.length - 1].x} cy={coords[coords.length - 1].yPitch} r="8" fill="#a855f7" fillOpacity="0.25" />
          </>
        )}

        {/* Hover Highlight Marker */}
        {activeCoord && (
          <>
            <circle
              cx={activeCoord.x}
              cy={activeCoord.yPitch}
              r="5"
              fill="#ffffff"
              stroke="#9764E9"
              strokeWidth="3"
              className="shadow-xl"
            />
            <circle cx={activeCoord.x} cy={activeCoord.yPitch} r="9" fill="#9764E9" fillOpacity="0.3" />
          </>
        )}

        {/* Hover detection zones across 100% available width */}
        {coords.map((pt, idx) => {
          const stepW = availableWidth / Math.max(1, coords.length - 1);
          return (
            <rect
              key={idx}
              x={Math.max(0, pt.x - stepW / 2)}
              y="0"
              width={stepW}
              height={height}
              fill="transparent"
              className="cursor-pointer"
              onMouseEnter={() => setHoveredPoint(idx)}
            />
          );
        })}
      </svg>

      {/* Floating Tooltip */}
      {activeCoord && (
        <div
          className="absolute top-1 pointer-events-none transition-all duration-150 transform -translate-x-1/2 z-10"
          style={{ left: `${Math.max(12, Math.min(88, (activeCoord.x / containerWidth) * 100))}%` }}
        >
          <div
            className={`px-3.5 py-2.5 rounded-xl border border-[#9764E9] shadow-2xl backdrop-blur-md text-xs font-mono whitespace-nowrap ${
              isDark ? 'bg-[#161726]/95 text-slate-200' : 'bg-slate-900/95 text-slate-100'
            }`}
          >
            <div className="text-[11px] text-slate-400 mb-1">Time: {activeCoord.time}</div>
            <div className="flex items-center gap-2">
              <span className="text-slate-300">Jarak:</span>
              <span className="font-semibold text-[#22d3ee]">{Number(activeCoord.dist).toFixed(1)} cm</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-slate-300">Pitch:</span>
              <span className="font-semibold text-[#c084fc]">
                {Number(activeCoord.pitch).toFixed(1)}° {activeCoord.pitch > 15 ? '(Membungkuk)' : '(Normal)'}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function TelemetryDashboard({ onNavigateTab }) {
  const { user, profile, signOut, navigateTo } = useAuth();

  const [isDark, setIsDark] = useState(() => {
    const saved = localStorage.getItem('tegar_theme');
    return saved !== 'light';
  });

  const [logoError, setLogoError] = useState(false);
  const navTabs = ['Overview', 'Insights', 'Devices', 'Preferences'];
  const [activeTab, setActiveTab] = useState('Overview');

  const handleTabClick = (tab) => {
    setActiveTab(tab);
    if (tab === 'Dashboard' || tab === 'Overview') {
      if (onNavigateTab) onNavigateTab('Dashboard');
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

  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [hoveredGraphPoint, setHoveredGraphPoint] = useState(null);
  const [isRecalibrating, setIsRecalibrating] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);

  // Real-Time Sensor Telemetry State
  const [distance, setDistance] = useState(49.5);
  const [pitch, setPitch] = useState(6.3);
  const [latencyMs, setLatencyMs] = useState(16);
  const [hardwareMode, setHardwareMode] = useState('SIMULATOR'); // 'HARDWARE' | 'SIMULATOR'
  const [connectedPort, setConnectedPort] = useState(null);

  // Dynamic Session Min/Max
  const [sessionMinDist, setSessionMinDist] = useState(49.5);
  const [sessionMaxDist, setSessionMaxDist] = useState(50.0);
  const [sessionMinPitch, setSessionMinPitch] = useState(6.0);
  const [sessionMaxPitch, setSessionMaxPitch] = useState(7.0);

  // Real-Time Rolling History Buffer (Last 60 Seconds)
  const [historyPoints, setHistoryPoints] = useState([]);

  // Audit Logs (Loaded from backend / Supabase)
  const [logs, setLogs] = useState([
    {
      id: 1,
      time: new Date().toLocaleTimeString('id-ID', { hour12: false }),
      badge: 'SYSTEM',
      desc: 'TEGAR IoT Gateway siap. Mode Plug-and-Play aktif.',
    },
  ]);

  const videoRef = useRef(null);
  const wsRef = useRef(null);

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

  // Initial fetch: Rolling history and events from backend
  useEffect(() => {
    async function fetchInitialData() {
      try {
        const histRes = await fetch('http://127.0.0.1:8000/api/telemetry/history');
        if (histRes.ok) {
          const histData = await histRes.json();
          if (histData?.points && Array.isArray(histData.points)) {
            setHistoryPoints(histData.points);
          }
        }
      } catch {
        // Backend not yet available
      }

      try {
        const evRes = await fetch('http://127.0.0.1:8000/api/telemetry/events');
        if (evRes.ok) {
          const evData = await evRes.json();
          if (Array.isArray(evData) && evData.length > 0) {
            setLogs(evData);
          }
        }
      } catch {
        // Fallback
      }
    }

    fetchInitialData();
  }, []);

  // Connect to Real-Time WebSocket Telemetry Broker
  useEffect(() => {
    const wsUrl = `ws://${window.location.hostname || '127.0.0.1'}:8000/ws/telemetry`;
    let ws = null;
    let reconnectTimer = null;

    function connectWs() {
      try {
        ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          console.info('⚡ [TEGAR] Live WebSocket connected.');
        };

        ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);

            if (data.type === 'telemetry') {
              if (data.distance !== undefined) {
                const distVal = Number(data.distance);
                setDistance(distVal);
                setSessionMinDist((prev) => Math.min(prev, distVal));
                setSessionMaxDist((prev) => Math.max(prev, distVal));
              }

              if (data.pitch !== undefined) {
                const pitchVal = Number(data.pitch);
                setPitch(pitchVal);
                setSessionMinPitch((prev) => Math.min(prev, pitchVal));
                setSessionMaxPitch((prev) => Math.max(prev, pitchVal));
              }

              if (data.mode) setHardwareMode(data.mode);
              if (data.device && data.mode === 'HARDWARE') {
                setConnectedPort(data.device);
              }

              if (data.timestamp) {
                const lat = Math.max(4, Math.round(Date.now() - data.timestamp));
                setLatencyMs(lat);
              }

              // Append to local rolling buffer
              const timeStr = new Date().toLocaleTimeString('id-ID', { hour12: false });
              setHistoryPoints((prev) => {
                const next = [
                  ...prev,
                  {
                    timestamp: data.timestamp || Date.now(),
                    time: timeStr,
                    distance: Number(data.distance),
                    pitch: Number(data.pitch),
                    status: data.status || 'AMAN',
                  },
                ];
                return next.slice(-60); // Keep last 60 seconds
              });
            } else if (data.type === 'device_status') {
              if (data.status === 'connected') {
                setHardwareMode('HARDWARE');
                setConnectedPort(data.port || 'COM3');
                setLogs((prev) => [
                  {
                    id: Date.now(),
                    time: new Date().toLocaleTimeString('id-ID', { hour12: false }),
                    badge: 'SYSTEM',
                    desc: `Hardware ESP8266 terhubung di ${data.port || 'COM3'} (Plug-and-Play)`,
                  },
                  ...prev.slice(0, 40),
                ]);
              } else {
                setHardwareMode('SIMULATOR');
                setConnectedPort(null);
                setLogs((prev) => [
                  {
                    id: Date.now(),
                    time: new Date().toLocaleTimeString('id-ID', { hour12: false }),
                    badge: 'SYSTEM',
                    desc: 'Kabel USB dicabut. Berpindah ke Standby Simulator.',
                  },
                  ...prev.slice(0, 40),
                ]);
              }
            } else if (data.type === 'event' && data.event) {
              setLogs((prev) => [data.event, ...prev.slice(0, 40)]);
            } else if (data.type === 'calibration_updated') {
              if (data.event) {
                setLogs((prev) => [data.event, ...prev.slice(0, 40)]);
              }
            }
          } catch {
            // ignore non-json
          }
        };

        ws.onclose = () => {
          reconnectTimer = setTimeout(connectWs, 2000);
        };

        ws.onerror = () => {
          ws.close();
        };
      } catch {
        reconnectTimer = setTimeout(connectWs, 3000);
      }
    }

    connectWs();

    return () => {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) wsRef.current.close();
    };
  }, []);

  // WebCam Handler for AI MediaPipe Pose Stream card
  const toggleCamera = async () => {
    if (cameraActive) {
      if (videoRef.current && videoRef.current.srcObject) {
        videoRef.current.srcObject.getTracks().forEach((track) => track.stop());
        videoRef.current.srcObject = null;
      }
      setCameraActive(false);
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 640, height: 480 },
        });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play();
        }
        setCameraActive(true);
      } catch (err) {
        console.warn('Camera permission unavailable:', err);
      }
    }
  };

  // 1-Click Zero-Point Ergonomic Recalibration Action
  const handleRecalibrate = async () => {
    setIsRecalibrating(true);

    try {
      const res = await fetch('http://127.0.0.1:8000/api/telemetry/calibrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: user?.id,
          target_distance: 50.0,
        }),
      });

      if (res.ok) {
        const result = await res.json();
        // Also persist to Supabase client-side for redundancy
        if (user?.id) {
          await saveCalibrationOffset(user.id, result.calibration);
        }
      }
    } catch {
      // Local fallback if offline
      const newLog = {
        id: Date.now(),
        time: new Date().toLocaleTimeString('id-ID', { hour12: false }),
        badge: 'CALIBRATE',
        desc: `Sensor dikalibrasi ke posisi ideal (Offset baseline jarak: ${distance.toFixed(1)} cm, pitch: 0.0°)`,
      };
      setLogs((prev) => [newLog, ...prev.slice(0, 40)]);
    } finally {
      setTimeout(() => {
        setIsRecalibrating(false);
      }, 500);
    }
  };

  const userName = profile?.full_name || user?.user_metadata?.full_name || 'Dzakii Luqman Faid';
  const userEmail = user?.email || 'dzakiluqman27@gmail.com';
  const distPercent = Math.min(100, Math.max(0, (distance / 80) * 100));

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

  if (activeTab === 'Insights') {
    return <InsightsPage onNavigateTab={(tab) => handleTabClick(tab)} />;
  }

  if (activeTab === 'Devices') {
    return <DevicesPage onNavigateTab={(tab) => handleTabClick(tab)} />;
  }

  return (
    <div
      className={`min-h-screen ${theme.bg} ${theme.text} font-['Poppins'] transition-colors duration-300 flex flex-col p-4 sm:p-6 lg:p-8 select-none`}
    >
      {/* =========================================
          TOP HEADER BAR
      ========================================== */}
      <header className="w-full flex flex-col md:flex-row items-center justify-between gap-4 mb-8">
        {/* Left: Brand Logo + Pill Tabs */}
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

        {/* Right Action Cluster: Notifications, Theme Switcher, Profile */}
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
              <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-red-500 ring-2 ring-[#0c0d14]" />
            </button>

            {isNotificationsOpen && (
              <div
                className={`absolute right-0 mt-2 w-80 rounded-2xl border p-3 z-50 animate-in fade-in slide-in-from-top-2 duration-150 ${theme.dropdown}`}
              >
                <div className="flex items-center justify-between pb-2 border-b border-slate-800/40 mb-2">
                  <span className="text-xs font-semibold">Notifikasi & Audit Log</span>
                  <span className="text-[10px] text-purple-400 font-mono">Live Sync</span>
                </div>
                <div className="space-y-2 text-xs max-h-64 overflow-y-auto">
                  {logs.slice(0, 4).map((l, i) => (
                    <div
                      key={l.id || i}
                      className="p-2 rounded-xl bg-[#9764E9]/10 border border-[#9764E9]/30 text-purple-300"
                    >
                      <p className="font-medium text-[11px] flex justify-between">
                        <span>{l.badge}</span>
                        <span className="text-[10px] text-slate-400">{l.time}</span>
                      </p>
                      <p className="text-[10px] text-slate-300 mt-0.5">{l.desc}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Dark / Light Mode Switcher */}
          <div
            onClick={toggleTheme}
            className={`w-[72px] h-10 rounded-full border flex items-center p-1 cursor-pointer transition-all duration-300 relative select-none ${
              isDark ? 'border-[#232438] bg-[#13141f]' : 'border-slate-200 bg-slate-100 shadow-inner'
            }`}
            title={isDark ? 'Beralih ke Light Mode' : 'Beralih ke Dark Mode'}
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
          <div className="flex flex-col items-center gap-4">
            <div
              onClick={() => handleTabClick('Dashboard')}
              className={`w-12 h-12 rounded-full cursor-pointer transition-transform hover:scale-105 flex items-center justify-center ${
                activeTab === 'Dashboard' || activeTab === 'Overview'
                  ? 'bg-gradient-to-br from-[#28293F] to-[#9764E9] border border-purple-400/30 text-white shadow-lg shadow-[#9764E9]/30'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800/40'
              }`}
              title="Dashboard Overview"
            >
              <LayoutGrid className="w-5 h-5 text-white" />
            </div>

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
          </div>

          <button
            onClick={signOut}
            title="Logout dari Akun"
            className="p-2.5 rounded-full text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </aside>

        {/* Main Dashboard Area */}
        <div className="flex-1 w-full grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* ====================================================
              ROW 1 - LEFT: Header + Distance & Pitch Cards
          ==================================================== */}
          <div className="lg:col-span-7 xl:col-span-8 flex flex-col gap-4">
            <div className="w-full flex items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Dashboard</h1>
                <p className={`text-xs sm:text-sm ${theme.muted} mt-0.5`}>
                  Real-time monitoring for your ergonomic devices
                </p>
              </div>

              {/* 1-Click Recalibration Button */}
              <button
                onClick={handleRecalibrate}
                disabled={isRecalibrating}
                className="rounded-full px-7 py-2.5 bg-gradient-to-r from-[#28293F] to-[#9764E9] text-white text-sm font-medium hover:brightness-110 active:scale-95 transition-all duration-200 shadow-lg shadow-[#9764E9]/30 border border-purple-400/25 flex items-center justify-center gap-2 cursor-pointer shrink-0 disabled:opacity-75"
                title="Duduk tegak dan klik untuk menetapkan titik nol postur ideal"
              >
                <RefreshCw className={`w-4 h-4 ${isRecalibrating ? 'animate-spin' : ''}`} />
                <span>{isRecalibrating ? 'Recalibrating...' : 'Recalibration'}</span>
              </button>
            </div>

            {/* Row of 2 Cards: Distance (Col 1) and Pitch (Col 2) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-stretch flex-1">
              {/* CARD 1: Distance (HC-SR04) */}
              <div className={`rounded-3xl p-6 border ${theme.card} backdrop-blur-md flex flex-col justify-between h-full`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Ruler className="w-4 h-4 text-[#9764E9]" />
                    <span className="font-medium text-sm sm:text-base">Distance</span>
                  </div>
                  <span className={`text-[11px] font-mono border rounded-full px-2.5 py-0.5 ${theme.badge}`}>
                    HC-SR04
                  </span>
                </div>

                <div className="my-5">
                  <div className="flex items-baseline">
                    <span className="text-5xl font-light tracking-tight">
                      {distance.toFixed(1)}
                    </span>
                    <span className={`text-xl font-light ml-1.5 ${theme.muted}`}>cm</span>
                  </div>
                  <p className={`text-xs ${theme.muted} mt-1`}>
                    Distance from head to screen
                  </p>
                </div>

                {/* Color-Coded Horizontal Range Bar */}
                <div className="w-full">
                  <div className="relative text-[10px] text-slate-400 font-mono mb-1.5 h-3.5">
                    <span className="absolute left-0">0 cm</span>
                    <span className="absolute left-[31.25%] -translate-x-1/2">25 cm</span>
                    <span className="absolute left-[56.25%] -translate-x-1/2">45 cm</span>
                  </div>

                  <div className="relative w-full h-2.5 rounded-full overflow-visible flex items-center">
                    <div className="w-full h-full rounded-full overflow-hidden flex">
                      <div className="w-[31.25%] bg-[#ef4444] h-full" />
                      <div className="w-[25%] bg-[#f97316] h-full" />
                      <div className="flex-1 bg-[#10b981] h-full" />
                    </div>

                    <div
                      className="absolute top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white ring-4 ring-white/20 shadow-md transition-all duration-300 -translate-x-1/2 pointer-events-none"
                      style={{ left: `${distPercent}%` }}
                    />
                  </div>

                  {/* Dynamic Min / Max from Live Session */}
                  <div className="flex justify-between items-center text-[10px] text-slate-400 font-mono mt-3">
                    <span>Min: {sessionMinDist.toFixed(1)} cm</span>
                    <span>Max: {sessionMaxDist.toFixed(1)} cm</span>
                  </div>
                </div>
              </div>

              {/* CARD 2: Pitch (MPU-6050) */}
              <div className={`rounded-3xl p-6 border ${theme.card} backdrop-blur-md flex flex-col justify-between h-full`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Compass className="w-4 h-4 text-[#9764E9]" />
                    <span className="font-medium text-sm sm:text-base">Pitch</span>
                  </div>
                  <span className={`text-[11px] font-mono border rounded-full px-2.5 py-0.5 ${theme.badge}`}>
                    MPU-6050
                  </span>
                </div>

                <div className="my-3">
                  <div className="flex items-baseline">
                    <span className="text-5xl font-light tracking-tight">
                      {pitch.toFixed(1)}
                    </span>
                    <span className={`text-base font-light ml-1.5 ${theme.muted}`}>
                      ° (degree)
                    </span>
                  </div>
                  <p className={`text-xs ${theme.muted} mt-1`}>
                    Cervical tilt angle deviation
                  </p>
                </div>

                {/* Semicircular Gauge Arc */}
                <PitchGauge pitch={pitch} isDark={isDark} />

                {/* Corrected Unit (Degrees) Min/Max */}
                <div className="flex justify-between items-center text-[10px] text-slate-400 font-mono mt-2">
                  <span>Min: {sessionMinPitch.toFixed(1)}°</span>
                  <span>Max: {sessionMaxPitch.toFixed(1)}°</span>
                </div>
              </div>
            </div>
          </div>

          {/* ====================================================
              ROW 1 - RIGHT: AI MediaPipe Pose Stream (OV3660)
          ==================================================== */}
          <div className="lg:col-span-5 xl:col-span-4 h-full">
            <div className={`rounded-3xl p-6 border ${theme.card} backdrop-blur-md flex flex-col justify-between h-full`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Video className="w-4 h-4 text-[#9764E9]" />
                  <span className="font-medium text-sm sm:text-base">
                    AI MediaPipe Pose Stream
                  </span>
                </div>
                <span className={`text-[11px] font-mono border rounded-full px-2.5 py-0.5 ${theme.badge}`}>
                  OV3660 / Cam
                </span>
              </div>

              <div className={`w-full flex-1 min-h-[200px] rounded-2xl border ${theme.innerFeed} relative overflow-hidden flex items-center justify-center my-3.5`}>
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
                />

                {!cameraActive && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
                    <div className="w-12 h-12 rounded-2xl bg-slate-900/80 border border-slate-800 flex items-center justify-center text-slate-500 mb-2">
                      <Camera className="w-5 h-5 text-purple-400" />
                    </div>
                    <p className="text-xs text-slate-400 font-medium">
                      Live Video Feed (OV3660 Standby)
                    </p>
                    <button
                      onClick={toggleCamera}
                      className="mt-3 px-3.5 py-1.5 rounded-full text-[11px] font-mono bg-purple-950/40 border border-purple-500/40 text-purple-300 hover:bg-purple-900/60 transition-colors cursor-pointer"
                    >
                      Buka Kamera Pose
                    </button>
                  </div>
                )}

                {cameraActive && (
                  <button
                    onClick={toggleCamera}
                    className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/60 text-white hover:bg-black/90 transition-colors cursor-pointer"
                    title="Matikan Kamera"
                  >
                    <CameraOff className="w-4 h-4 text-rose-400" />
                  </button>
                )}
              </div>

              <div className="flex justify-between items-center text-[11px] text-slate-400 font-mono">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  <span>FPS: 30.2</span>
                </span>
                <span>Latency: {latencyMs} ms</span>
              </div>
            </div>
          </div>

          {/* ====================================================
              ROW 2 - LEFT: Real-Time Dynamic Graph (Dual Sensor)
          ==================================================== */}
          <div className="lg:col-span-7 xl:col-span-8 h-full">
            <div className={`rounded-3xl p-6 border ${theme.card} backdrop-blur-md flex flex-col justify-between h-full`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                <div className="flex items-center gap-2">
                  <LineChart className="w-4 h-4 text-[#9764E9]" />
                  <span className="font-medium text-sm sm:text-base">
                    Real-Time Graph (Dual Sensor Live)
                  </span>
                </div>

                <div className="flex items-center gap-3 text-xs font-mono">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#06b6d4]" />
                    <span className={theme.muted}>Distance</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#a855f7]" />
                    <span className={theme.muted}>Pitch</span>
                  </div>
                </div>
              </div>

              {/* Responsive Chart Container with clean breathing room */}
              <div className="w-full flex-1 flex flex-col justify-center py-2 sm:py-3">
                <DualSensorGraph
                  isDark={isDark}
                  historyPoints={historyPoints}
                  hoveredPoint={hoveredGraphPoint}
                  setHoveredPoint={setHoveredGraphPoint}
                />
              </div>

              <div className="flex justify-between items-center text-[11px] font-mono mt-3 pt-2.5 border-t border-slate-800/40 px-1">
                <span className="text-slate-500">-60 detik</span>
                <span className="text-slate-500">-45 detik</span>
                <span className="text-slate-500">-30 detik</span>
                <span className="text-slate-500">-15 detik</span>
                <span className="text-emerald-400 font-semibold">Sekarang (0s)</span>
              </div>
            </div>
          </div>

          {/* ====================================================
              ROW 2 - RIGHT: Audit Logs (HC-SR04 & IMU)
          ==================================================== */}
          <div className="lg:col-span-5 xl:col-span-4 h-full">
            <div className={`rounded-3xl p-6 border ${theme.card} backdrop-blur-md flex flex-col justify-between h-full`}>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#9764E9]" />
                  <span className="font-medium text-sm sm:text-base">Audit Logs & Events</span>
                </div>
                <span className={`text-[11px] font-mono border rounded-full px-2.5 py-0.5 ${theme.badge}`}>
                  Supabase Sync
                </span>
              </div>

              <div className={`w-full rounded-2xl border ${theme.innerFeed} p-3.5 max-h-[220px] overflow-y-auto space-y-2 font-mono text-xs flex-1 my-2`}>
                {logs.map((log) => {
                  let badgeColor = 'bg-slate-800 text-slate-300';
                  if (log.badge === 'BAHAYA') {
                    badgeColor = 'bg-rose-950/80 text-rose-400 border border-rose-800/40';
                  } else if (log.badge === 'WASPADA') {
                    badgeColor = 'bg-amber-950/80 text-amber-400 border border-amber-800/40';
                  } else if (log.badge === 'AMAN') {
                    badgeColor = 'bg-emerald-950/80 text-emerald-400 border border-emerald-800/40';
                  } else if (log.badge === 'CALIBRATE') {
                    badgeColor = 'bg-purple-950/80 text-purple-300 border border-purple-800/40';
                  } else if (log.badge === 'SYSTEM') {
                    badgeColor = 'bg-cyan-950/80 text-cyan-400 border border-cyan-800/40';
                  }

                  return (
                    <div
                      key={log.id}
                      className="flex items-start gap-2.5 pb-2 border-b border-slate-800/30 last:border-0"
                    >
                      <span className="text-slate-500 shrink-0 text-[11px]">{log.time}</span>
                      <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0 ${badgeColor}`}>
                        {log.badge}
                      </span>
                      <span className={`text-[11px] leading-tight ${theme.muted}`}>
                        {log.desc}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
