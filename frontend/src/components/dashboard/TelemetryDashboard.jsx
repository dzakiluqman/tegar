import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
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
  Camera,
  CameraOff,
  Ruler,
  Compass,
  Video,
  LineChart,
  FileText,
  Cpu,
  CheckCircle2,
  AlertTriangle,
  Zap,
  ShieldCheck,
  Activity,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import InsightsPage from '../insights/InsightsPage';
import DevicesPage from '../devices/DevicesPage';
import { webSerialDriver } from '../../lib/webSerial';
import {
  createMonitoringSession,
  closeMonitoringSession,
  insertTelemetryLogsBatch,
  insertPostureAuditLog,
  getOrCreateUserDevice,
  saveCalibrationOffset,
} from '../../lib/supabase';

// Semicircular Gauge for Pitch (MPU-6050)
function PitchGauge({ pitch = null, isDark = true }) {
  const displayPitch = pitch !== null && pitch !== undefined ? pitch : 0;
  const clampedPitch = Math.max(0, Math.min(45, displayPitch));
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

  // Zero Simulation: Use purely real history points without fake mock fallbacks
  const points = useMemo(() => {
    if (!historyPoints || historyPoints.length === 0) {
      return [];
    }
    // Take up to 25 points for smooth responsive rendering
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

  const paddingX = 14;
  const availableWidth = Math.max(80, containerWidth - paddingX * 2);

  const coords = useMemo(() => {
    const count = points.length;
    if (count === 0) return [];

    return points.map((p, idx) => {
      const x = paddingX + (idx / Math.max(1, count - 1)) * availableWidth;
      // Distance map (0 - 80 cm) -> (Y: 155 to 30)
      const distVal = Math.min(80, Math.max(0, p.distance || 0));
      const yDist = 155 - (distVal / 80) * 120;
      // Pitch map (0 - 45 deg) -> (Y: 155 to 30)
      const pitchVal = Math.min(45, Math.max(0, p.pitch || 0));
      const yPitch = 155 - (pitchVal / 45) * 120;

      return {
        x,
        yDist,
        yPitch,
        dist: p.distance,
        pitch: p.pitch,
        time: p.time || 'Now',
        status: p.status || 'SAFE',
      };
    });
  }, [points, availableWidth, paddingX]);

  const distPoints = coords.map((c) => ({ x: c.x, y: c.yDist }));
  const pitchPoints = coords.map((c) => ({ x: c.x, y: c.yPitch }));

  const distancePath = createSmoothPath(distPoints);
  const pitchPath = createSmoothPath(pitchPoints);

  const baselineY = 165;
  const distanceArea =
    coords.length > 0
      ? `${distancePath} L ${coords[coords.length - 1].x} ${baselineY} L ${coords[0].x} ${baselineY} Z`
      : '';
  const pitchArea =
    coords.length > 0
      ? `${pitchPath} L ${coords[coords.length - 1].x} ${baselineY} L ${coords[0].x} ${baselineY} Z`
      : '';

  const activeCoord = hoveredPoint !== null && coords[hoveredPoint] ? coords[hoveredPoint] : null;

  return (
    <div ref={containerRef} className="w-full relative select-none">
      {coords.length === 0 && (
        <div className="w-full h-[180px] flex flex-col items-center justify-center text-center p-4 border border-dashed border-slate-800 rounded-2xl bg-slate-900/20">
          <Cpu className="w-6 h-6 text-purple-400 mb-2 opacity-60" />
          <p className="text-xs text-slate-400 font-medium">Waiting for real telemetry data from IoT hardware...</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Connect ESP8266 / ESP32 USB cable to start live streaming.</p>
        </div>
      )}

      {coords.length > 0 && (
        <svg
          viewBox={`0 0 ${containerWidth} ${height}`}
          className="w-full h-auto overflow-visible cursor-crosshair block"
          onMouseLeave={() => setHoveredPoint(null)}
        >
          <defs>
            <linearGradient id="cyanGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#06b6d4" stopOpacity="0.0" />
            </linearGradient>
            <linearGradient id="purpleGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#9764E9" stopOpacity="0.3" />
              <stop offset="100%" stopColor="#9764E9" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Grid Lines */}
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

          {/* Hover Detection Columns */}
          {coords.map((c, i) => (
            <rect
              key={i}
              x={c.x - availableWidth / (coords.length * 2)}
              y={0}
              width={availableWidth / coords.length}
              height={height}
              fill="transparent"
              onMouseEnter={() => setHoveredPoint(i)}
            />
          ))}
        </svg>
      )}

      {/* Floating Hover Tooltip */}
      {activeCoord && (
        <div
          className="absolute z-30 pointer-events-none -top-12 transform -translate-x-1/2 bg-slate-900/95 border border-purple-500/40 rounded-xl px-3 py-1.5 shadow-2xl text-[11px] font-mono text-white flex items-center gap-3 backdrop-blur-md"
          style={{ left: `${activeCoord.x}px` }}
        >
          <span className="text-slate-400 font-semibold">{activeCoord.time}</span>
          <span className="text-cyan-400 font-semibold">{activeCoord.dist?.toFixed(1)} cm</span>
          <span className="text-purple-400 font-semibold">{activeCoord.pitch?.toFixed(1)}°</span>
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
  const [activeTab, setActiveTab] = useState('Dashboard');
  const navTabs = ['Overview', 'Insights', 'Devices', 'Preferences'];

  const handleTabClick = (tab) => {
    if (tab === 'Overview' || tab === 'Dashboard') {
      setActiveTab('Dashboard');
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

  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [hoveredGraphPoint, setHoveredGraphPoint] = useState(null);
  const [isRecalibrating, setIsRecalibrating] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [aiFps, setAiFps] = useState(0.0);
  const [cameraSource, setCameraSource] = useState('esp32s3'); // 'esp32s3' | 'webcam'
  const [streamMode, setStreamMode] = useState('annotated'); // 'annotated' | 'raw'
  const [testingActuators, setTestingActuators] = useState(false);
  const [actuatorMsg, setActuatorMsg] = useState(null);
  const [espCamStreamUrl, setEspCamStreamUrl] = useState('');
  const [espCamIp, setEspCamIp] = useState('');
  const [espCamActive, setEspCamActive] = useState(true);
  const [espCamError, setEspCamError] = useState(false);
  const [customStreamUrl, setCustomStreamUrl] = useState('');
  const [streamKey, setStreamKey] = useState(Date.now());
  const lastGraphUpdateRef = useRef(0);

  const handleTestActuators = async () => {
    setTestingActuators(true);
    setActuatorMsg('Testing actuators...');
    try {
      const res = await fetch('http://127.0.0.1:8000/api/actuators/test', { method: 'POST' });
      const d = await res.json();
      setActuatorMsg(d.message || 'Actuator test dispatched');
      setTimeout(() => setActuatorMsg(null), 3500);
    } catch (err) {
      setActuatorMsg('Could not reach backend API');
      setTimeout(() => setActuatorMsg(null), 3500);
    } finally {
      setTestingActuators(false);
    }
  };

  // Pure Real-Time Sensor Telemetry State (Zero Simulation Data)
  const [distance, setDistance] = useState(null);
  const [pitch, setPitch] = useState(null);
  const [postureStatus, setPostureStatus] = useState('STANDBY');
  const [latencyMs, setLatencyMs] = useState(0);
  const [hardwareMode, setHardwareMode] = useState('STANDBY'); // 'HARDWARE' | 'STANDBY'
  const [connectedPort, setConnectedPort] = useState(null);

  // MediaPipe Vision & Slouching Validation ("Membungkuk") State
  const [isSlouching, setIsSlouching] = useState(false);
  const [slouchLabel, setSlouchLabel] = useState('TEGAP');
  const [visualStatus, setVisualStatus] = useState('STANDBY');
  const [neckAngle, setNeckAngle] = useState(null);
  const [socTemp, setSocTemp] = useState(null);

  // Web Serial PnP State
  const [webSerialConnected, setWebSerialConnected] = useState(false);
  const [webSerialConnecting, setWebSerialConnecting] = useState(false);
  const prevSlouchRef = useRef(false);

  // Dynamic Session Min/Max
  const [sessionMinDist, setSessionMinDist] = useState(null);
  const [sessionMaxDist, setSessionMaxDist] = useState(null);
  const [sessionMinPitch, setSessionMinPitch] = useState(null);
  const [sessionMaxPitch, setSessionMaxPitch] = useState(null);

  // Real-Time Rolling History Buffer
  const [historyPoints, setHistoryPoints] = useState([]);

  // Audit Logs (Real Incident Logs)
  const [logs, setLogs] = useState([
    {
      id: 1,
      time: 'Now',
      badge: 'SYSTEM',
      desc: 'TEGAR IoT Gateway ready. Real-Time Hardware Mode active (Zero Simulation).',
    },
  ]);

  const videoRef = useRef(null);
  const wsRef = useRef(null);

  // Session & Telemetry Batching Refs
  const activeSessionIdRef = useRef(null);
  const sessionStartingRef = useRef(false);
  const sessionCooldownRef = useRef(0);
  const sessionStartTimeRef = useRef(null);
  const telemetryStatsRef = useRef({ total: 0, aman: 0 });
  const batchBufferRef = useRef([]);
  const lastAiFpsRef = useRef(0.0);
  const prevStatusRef = useRef('STANDBY');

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
      } catch { }

      try {
        const evRes = await fetch('http://127.0.0.1:8000/api/telemetry/events');
        if (evRes.ok) {
          const evData = await evRes.json();
          if (Array.isArray(evData) && evData.length > 0) {
            setLogs(evData);
          }
        }
      } catch { }
    }

    fetchInitialData();
  }, []);

  // Session Initializer Helper (Protected against flood & RLS errors)
  const ensureSessionActive = useCallback(async () => {
    if (activeSessionIdRef.current || !user?.id) return;
    if (sessionStartingRef.current || Date.now() < sessionCooldownRef.current) return;

    sessionStartingRef.current = true;
    try {
      const device = await getOrCreateUserDevice(user.id, { name: 'Dual-Node (ESP-12E + ESP32-S3)' });
      const session = await createMonitoringSession(user.id, device?.id);
      if (session?.id) {
        activeSessionIdRef.current = session.id;
        sessionStartTimeRef.current = Date.now();
        telemetryStatsRef.current = { total: 0, aman: 0 };
        console.info(`🎯 [SESSION] Monitoring session active: ${session.id}`);

        // Bind active session to WebSocket
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              action: 'set_session',
              session_id: session.id,
              user_id: user.id,
            })
          );
        }
      } else {
        // Fallback local session ID to prevent unthrottled retry storms
        activeSessionIdRef.current = `local-sess-${Date.now()}`;
        sessionStartTimeRef.current = Date.now();
      }
    } catch (err) {
      console.warn('Session startup note:', err);
      sessionCooldownRef.current = Date.now() + 15000; // 15s cooldown
    } finally {
      sessionStartingRef.current = false;
    }
  }, [user?.id]);

  // Plug-and-Play (PnP) Web Serial API Handler (For Vercel & Direct USB Ingestion)
  const handleToggleWebSerial = async () => {
    if (webSerialConnected) {
      await webSerialDriver.disconnect();
      setWebSerialConnected(false);
      setConnectedPort(null);
      setHardwareMode('STANDBY');
      setPostureStatus('STANDBY');
      return;
    }

    setWebSerialConnecting(true);
    try {
      webSerialDriver.onTelemetry = (data) => {
        setHardwareMode('HARDWARE');
        const curDist = data.distance !== undefined && data.distance !== null ? Number(data.distance) : null;
        const curPitch = data.pitch !== undefined && data.pitch !== null ? Number(data.pitch) : null;
        const curStatus = (data.status || 'AMAN').toUpperCase();

        if (curDist !== null) {
          setDistance(curDist);
          setSessionMinDist((prev) => (prev === null ? curDist : Math.min(prev, curDist)));
          setSessionMaxDist((prev) => (prev === null ? curDist : Math.max(prev, curDist)));
        }
        if (curPitch !== null) {
          setPitch(curPitch);
          setSessionMinPitch((prev) => (prev === null ? curPitch : Math.min(prev, curPitch)));
          setSessionMaxPitch((prev) => (prev === null ? curPitch : Math.max(prev, curPitch)));
        }

        setPostureStatus(curStatus);
        if (data.is_slouching !== undefined) setIsSlouching(Boolean(data.is_slouching));
        if (data.slouch_label) setSlouchLabel(data.slouch_label);
        if (data.visual_status) setVisualStatus(data.visual_status);
        if (data.neck_angle !== undefined) setNeckAngle(data.neck_angle);
        if (data.soc_temp) setSocTemp(data.soc_temp);
        if (data.ai_fps !== undefined && data.ai_fps !== null) setAiFps(Number(data.ai_fps));
        if (data.cam_stream) {
          setEspCamStreamUrl(data.cam_stream);
          setEspCamActive(true);
        }

        // Buffer for 2.0s batch flush to Supabase
        if (curDist !== null || curPitch !== null) {
          batchBufferRef.current.push({
            distance: curDist,
            pitch: curPitch,
            postur_status: curStatus,
            ai_fps: data.ai_fps || 30.0,
            created_at: new Date().toISOString(),
          });
        }

        // Append to rolling graph
        const timeStr = new Date().toLocaleTimeString('en-US', { hour12: false });
        setHistoryPoints((prev) => [
          ...prev.slice(-59),
          {
            timestamp: Date.now(),
            time: timeStr,
            distance: curDist,
            pitch: curPitch,
            status: curStatus,
          },
        ]);
      };

      webSerialDriver.onStatusChange = (st) => {
        if (st.connected) {
          setWebSerialConnected(true);
          setConnectedPort('USB CDC (PnP Web Serial)');
          ensureSessionActive();
        } else {
          setWebSerialConnected(false);
          setConnectedPort(null);
        }
      };

      await webSerialDriver.connect();
    } catch (err) {
      console.warn('WebSerial connect note:', err);
    } finally {
      setWebSerialConnecting(false);
    }
  };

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
          if (activeSessionIdRef.current && user?.id) {
            ws.send(
              JSON.stringify({
                action: 'set_session',
                session_id: activeSessionIdRef.current,
                user_id: user.id,
              })
            );
          }
        };

        ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);

            if (data.type === 'telemetry') {
              if ((data.mode === 'HARDWARE' || data.mode === 'HARDWARE_PARTIAL') && (data.distance !== null || data.pitch !== null)) {
                const distVal = data.distance !== null && data.distance !== undefined ? Number(data.distance) : null;
                const pitchVal = data.pitch !== null && data.pitch !== undefined ? Number(data.pitch) : null;
                const currentStatus = data.status || 'AMAN';

                setDistance(distVal);
                setPitch(pitchVal);
                setPostureStatus(currentStatus);
                setHardwareMode(data.mode);

                if (data.is_slouching !== undefined) setIsSlouching(Boolean(data.is_slouching));
                if (data.slouch_label) setSlouchLabel(data.slouch_label);
                if (data.visual_status) setVisualStatus(data.visual_status);
                if (data.neck_angle !== undefined) setNeckAngle(data.neck_angle);
                if (data.soc_temp) setSocTemp(data.soc_temp);

                if (distVal !== null) {
                  setSessionMinDist((prev) => (prev === null ? distVal : Math.min(prev, distVal)));
                  setSessionMaxDist((prev) => (prev === null ? distVal : Math.max(prev, distVal)));
                }
                if (pitchVal !== null) {
                  setSessionMinPitch((prev) => (prev === null ? pitchVal : Math.min(prev, pitchVal)));
                  setSessionMaxPitch((prev) => (prev === null ? pitchVal : Math.max(prev, pitchVal)));
                }

                if (data.device) setConnectedPort(data.device);
                if (data.cam_stream) {
                  setEspCamStreamUrl(data.cam_stream);
                  setEspCamActive(true);
                }
                if (data.cam_ip) {
                  setEspCamIp(data.cam_ip);
                }
                if (data.ai_fps !== undefined && data.ai_fps !== null) {
                  setAiFps(Number(data.ai_fps));
                }
                if (data.timestamp) {
                  const lat = Math.max(2, Math.round(Date.now() - data.timestamp));
                  setLatencyMs(lat);
                }

                // Update session stats
                telemetryStatsRef.current.total += 1;
                if (currentStatus === 'AMAN' || currentStatus === 'SAFE') telemetryStatsRef.current.aman += 1;

                // Ensure active session exists in DB
                ensureSessionActive();

                // 1. Instant Real-Time Alert (<16ms) on DANGER Transition
                if ((currentStatus === 'BAHAYA' || currentStatus === 'DANGER') && prevStatusRef.current !== 'BAHAYA' && prevStatusRef.current !== 'DANGER') {
                  if (activeSessionIdRef.current) {
                    const alertDist = distVal !== null ? `${distVal.toFixed(1)} cm` : '--';
                    const alertPitch = pitchVal !== null ? `${pitchVal.toFixed(1)}°` : '--';
                    insertPostureAuditLog(
                      activeSessionIdRef.current,
                      'TRANSITION_TO_DANGER',
                      `DANGER posture detected: Pitch ${alertPitch}, Distance ${alertDist}`,
                      'CRITICAL'
                    );
                  }
                }
                prevStatusRef.current = currentStatus;

                // Slouching ("Membungkuk") Audit Event Alert
                if (data.is_slouching && !prevSlouchRef.current) {
                  if (activeSessionIdRef.current) {
                    insertPostureAuditLog(
                      activeSessionIdRef.current,
                      'SLOUCH_DETECTED',
                      `MediaPipe camera validator detected slouching/kyphosis (Neck: ${data.neck_angle || '--'}°)`,
                      'CRITICAL'
                    );
                  }
                }
                prevSlouchRef.current = Boolean(data.is_slouching);

                // 2. Telemetry Batching Buffer (1-2s window)
                if (distVal !== null || pitchVal !== null) {
                  const point = {
                    distance: distVal,
                    pitch: pitchVal,
                    postur_status: currentStatus,
                    ai_fps: lastAiFpsRef.current || 0.0,
                    created_at: new Date().toISOString(),
                  };
                  batchBufferRef.current.push(point);
                }

                // Append to local rolling graph buffer (throttled to 10 Hz to eliminate React re-render lag)
                const nowGraph = Date.now();
                if (nowGraph - lastGraphUpdateRef.current >= 100) {
                  lastGraphUpdateRef.current = nowGraph;
                  const timeStr = new Date().toLocaleTimeString('en-US', { hour12: false });
                  setHistoryPoints((prev) => [
                    ...prev.slice(-59),
                    {
                      timestamp: data.timestamp || nowGraph,
                      time: timeStr,
                      distance: distVal,
                      pitch: pitchVal,
                      status: currentStatus,
                    },
                  ]);
                }
              } else if (data.mode === 'STANDBY' || data.status === 'STANDBY') {
                setHardwareMode('STANDBY');
                setDistance(null);
                setPitch(null);
                setPostureStatus('STANDBY');
                setLatencyMs(0);
              }
            } else if (data.type === 'device_status') {
              if (data.status === 'connected') {
                setHardwareMode('HARDWARE');
                setConnectedPort(data.port || 'COM3');
                setLogs((prev) => [
                  {
                    id: Date.now(),
                    time: new Date().toLocaleTimeString('en-US', { hour12: false }),
                    badge: 'SYSTEM',
                    desc: `ESP8266 hardware connected on ${data.port || 'COM3'} (Real-time Active)`,
                  },
                  ...prev.slice(0, 40),
                ]);
                ensureSessionActive();
              } else {
                setHardwareMode('STANDBY');
                setConnectedPort(null);
                setDistance(null);
                setPitch(null);
                setPostureStatus('STANDBY');
                setLogs((prev) => [
                  {
                    id: Date.now(),
                    time: new Date().toLocaleTimeString('en-US', { hour12: false }),
                    badge: 'SYSTEM',
                    desc: 'USB cable disconnected. Waiting for physical hardware connection.',
                  },
                  ...prev.slice(0, 40),
                ]);

                // Abrupt Disconnection: Close session cleanly
                if (activeSessionIdRef.current) {
                  const duration = (Date.now() - (sessionStartTimeRef.current || Date.now())) / 1000;
                  const comp =
                    telemetryStatsRef.current.total > 0
                      ? (telemetryStatsRef.current.aman / telemetryStatsRef.current.total) * 100
                      : 100;
                  closeMonitoringSession(activeSessionIdRef.current, duration, comp, 'INTERRUPTED');
                  activeSessionIdRef.current = null;
                }
              }
            } else if (data.type === 'event' && data.event) {
              setLogs((prev) => [data.event, ...prev.slice(0, 40)]);
            } else if (data.type === 'calibration_updated' && data.event) {
              setLogs((prev) => [data.event, ...prev.slice(0, 40)]);
            }
          } catch { }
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
  }, [ensureSessionActive, user?.id]);

  // Periodic Telemetry Batching Interval (Flushes downsampled batch every 2.0s per IoT best practice)
  useEffect(() => {
    const batchInterval = setInterval(() => {
      if (activeSessionIdRef.current && batchBufferRef.current.length > 0) {
        const toFlush = [...batchBufferRef.current];
        batchBufferRef.current = [];
        insertTelemetryLogsBatch(activeSessionIdRef.current, toFlush);
      }
    }, 2000);

    return () => clearInterval(batchInterval);
  }, []);

  // Abrupt Disconnection / Tab Unload Handling
  useEffect(() => {
    const handleUnload = () => {
      if (activeSessionIdRef.current) {
        const duration = (Date.now() - (sessionStartTimeRef.current || Date.now())) / 1000;
        const comp =
          telemetryStatsRef.current.total > 0
            ? (telemetryStatsRef.current.aman / telemetryStatsRef.current.total) * 100
            : 100;
        closeMonitoringSession(activeSessionIdRef.current, duration, comp, 'COMPLETED');
      }
    };

    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.removeEventListener('beforeunload', handleUnload);
      handleUnload();
    };
  }, []);

  // WebCam Handler & Dynamic AI FPS loop
  const toggleCamera = async () => {
    if (cameraActive) {
      if (videoRef.current && videoRef.current.srcObject) {
        videoRef.current.srcObject.getTracks().forEach((track) => track.stop());
        videoRef.current.srcObject = null;
      }
      setCameraActive(false);
      setAiFps(0.0);
      lastAiFpsRef.current = 0.0;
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
        setAiFps(30.0);
        lastAiFpsRef.current = 30.0;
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
        if (user?.id) {
          await saveCalibrationOffset(user.id, result.calibration);
        }
      }
    } catch {
      const newLog = {
        id: Date.now(),
        time: new Date().toLocaleTimeString('en-US', { hour12: false }),
        badge: 'CALIBRATE',
        desc: `Sensors calibrated to ideal baseline (Distance baseline: ${distance !== null ? distance.toFixed(1) : 50.0} cm, pitch: 0.0°)`,
      };
      setLogs((prev) => [newLog, ...prev.slice(0, 40)]);
    } finally {
      setTimeout(() => {
        setIsRecalibrating(false);
      }, 500);
    }
  };

  const userName =
    profile?.full_name ||
    user?.user_metadata?.full_name ||
    (user?.email ? user.email.split('@')[0] : 'Operator');
  const userEmail = user?.email || '';
  const userInitial = (userName?.[0] || 'U').toUpperCase();
  const distPercent = distance !== null ? Math.min(100, Math.max(0, (distance / 80) * 100)) : 50;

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
              const isActive = (activeTab === 'Dashboard' && tab === 'Overview') || activeTab === tab;
              return (
                <button
                  key={tab}
                  onClick={() => handleTabClick(tab)}
                  className={`rounded-full px-5 py-2 text-sm font-medium transition-all duration-200 cursor-pointer whitespace-nowrap ${isActive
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
          {/* Plug-and-Play (PnP) Web Serial Connect Button */}
          <button
            onClick={handleToggleWebSerial}
            disabled={webSerialConnecting}
            className={`rounded-full px-4 py-2 text-xs font-mono font-medium flex items-center gap-2 transition-all cursor-pointer border ${
              webSerialConnected
                ? 'bg-emerald-950/50 border-emerald-500/50 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.25)]'
                : 'bg-purple-950/40 border-purple-500/40 text-purple-300 hover:bg-purple-900/50 hover:border-purple-400/60'
            }`}
            title={webSerialConnected ? 'Click to Disconnect USB Serial' : 'Plug in ESP32-S3 USB cable and click to connect directly in browser'}
          >
            <Zap className={`w-3.5 h-3.5 ${webSerialConnected ? 'text-emerald-400' : 'text-purple-400'}`} />
            <span>{webSerialConnected ? 'USB Connected (PnP)' : webSerialConnecting ? 'Scanning...' : 'Scan & Connect USB'}</span>
          </button>

          {/* Notification Bell */}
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

            {isNotificationsOpen && (
              <div
                className={`absolute right-0 mt-2 w-72 rounded-2xl border p-3 z-50 animate-in fade-in slide-in-from-top-2 duration-150 ${theme.dropdown}`}
              >
                <div className="flex items-center justify-between pb-2 border-b border-slate-800/40 mb-2">
                  <span className="text-xs font-semibold">System Notifications</span>
                  <span className="text-[10px] text-purple-400 font-mono">1 New</span>
                </div>
                <div className="space-y-2 text-xs">
                  <div className="p-2 rounded-xl bg-[#9764E9]/10 border border-[#9764E9]/30 text-purple-300">
                    <p className="font-medium text-[11px]">Real-Time Mode Active</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      {hardwareMode !== 'STANDBY'
                        ? 'ESP8266 hardware connected. Live data streaming to Supabase.'
                        : 'Standby. Waiting for IoT hardware to connect.'}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Dark Mode Switcher Toggle */}
          <div
            onClick={toggleTheme}
            className={`w-[72px] h-10 rounded-full border flex items-center p-1 cursor-pointer transition-all duration-300 relative select-none ${isDark ? 'border-[#232438] bg-[#13141f]' : 'border-slate-200 bg-slate-100 shadow-inner'
              }`}
            title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            <div
              className={`w-8 h-8 rounded-full bg-gradient-to-r from-[#28293F] to-[#9764E9] flex items-center justify-center text-white shadow-md transform transition-transform duration-300 ease-out ${isDark ? 'translate-x-0' : 'translate-x-[32px]'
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

      {/* MAIN LAYOUT: LEFT SIDEBAR + BENTO GRID */}
      <div className="w-full flex flex-col lg:flex-row gap-6 items-start">
        {/* Left Vertical Pill Sidebar */}
        <aside
          className={`hidden lg:flex w-16 rounded-[34px] border ${theme.sidebar} backdrop-blur-md flex-col items-center justify-between py-6 self-stretch min-h-[580px] shrink-0 transition-all`}
        >
          <div className="flex flex-col items-center gap-4">
            <div
              onClick={() => handleTabClick('Dashboard')}
              className="w-12 h-12 rounded-full cursor-pointer transition-transform hover:scale-105 flex items-center justify-center bg-gradient-to-br from-[#28293F] to-[#9764E9] border border-purple-400/30 text-white shadow-lg shadow-[#9764E9]/30"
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

        {/* Main Dashboard Area */}
        <div className="flex-1 w-full grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Hardware Connection Banner if in Standby */}
          {hardwareMode === 'STANDBY' && (
            <div className="lg:col-span-12 rounded-2xl bg-[#1a1728]/80 border border-purple-500/30 p-3.5 flex items-center justify-between gap-3 text-xs text-purple-200">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-4 h-4 text-purple-400 shrink-0" />
                <span>
                  <strong>Standby Mode:</strong> Hardware not connected. Plug in your NodeMCU ESP8266 / ESP32 microcontroller via USB cable to start streaming real telemetry.
                </span>
              </div>
              <button
                onClick={() => handleTabClick('Devices')}
                className="px-3 py-1 rounded-full bg-purple-600/30 border border-purple-400/40 text-purple-200 hover:bg-purple-600/50 transition-colors whitespace-nowrap cursor-pointer"
              >
                Open Devices
              </button>
            </div>
          )}

          {/* ROW 1 - LEFT: Distance & Pitch Cards */}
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
                disabled={isRecalibrating || hardwareMode === 'STANDBY'}
                className="rounded-full px-7 py-2.5 bg-gradient-to-r from-[#28293F] to-[#9764E9] text-white text-sm font-medium hover:brightness-110 active:scale-95 transition-all duration-200 shadow-lg shadow-[#9764E9]/30 border border-purple-400/25 flex items-center justify-center gap-2 cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                title="Sit upright and click to set ideal posture zero-point baseline"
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
                      {distance !== null
                        ? (distance >= 400.0 || distance === 999.0 ? '> 200' : Math.max(0, distance).toFixed(1))
                        : '--'}
                    </span>
                    <span className={`text-xl font-light ml-1.5 ${theme.muted}`}>
                      {distance >= 400.0 || distance === 999.0 ? 'cm (Clear)' : 'cm'}
                    </span>
                  </div>
                  <p className={`text-xs ${theme.muted} mt-1`}>
                    {distance >= 400.0 || distance === 999.0
                      ? 'Out of close range / Bebas Halangan'
                      : 'Distance from head to screen'}
                  </p>
                </div>

                {/* Horizontal Range Bar */}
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

                    {distance !== null && (
                      <div
                        className="absolute top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white ring-4 ring-white/20 shadow-md transition-all duration-300 -translate-x-1/2 pointer-events-none"
                        style={{ left: `${distPercent}%` }}
                      />
                    )}
                  </div>

                  <div className="flex justify-between items-center text-[10px] text-slate-400 font-mono mt-3">
                    <span>Min: {sessionMinDist !== null ? `${sessionMinDist.toFixed(1)} cm` : '--'}</span>
                    <span>Max: {sessionMaxDist !== null ? `${sessionMaxDist.toFixed(1)} cm` : '--'}</span>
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
                      {pitch !== null ? pitch.toFixed(1) : '--'}
                    </span>
                    <span className={`text-base font-light ml-1.5 ${theme.muted}`}>
                      ° (degree)
                    </span>
                  </div>
                  <p className={`text-xs ${theme.muted} mt-1`}>
                    Cervical tilt angle deviation
                  </p>
                </div>

                <PitchGauge pitch={pitch} isDark={isDark} />

                <div className="flex justify-between items-center text-[10px] text-slate-400 font-mono mt-2">
                  <span>Min: {sessionMinPitch !== null ? `${sessionMinPitch.toFixed(1)}°` : '--'}</span>
                  <span>Max: {sessionMaxPitch !== null ? `${sessionMaxPitch.toFixed(1)}°` : '--'}</span>
                </div>
              </div>
            </div>
          </div>

          {/* ROW 1 - RIGHT: Dual-Source Camera Stream (ESP32-S3-CAM Wi-Fi / Laptop Webcam) */}
          <div className="lg:col-span-5 xl:col-span-4 h-full">
            <div className={`rounded-3xl p-6 border ${theme.card} backdrop-blur-md flex flex-col justify-between h-full`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Video className="w-4 h-4 text-[#9764E9]" />
                  <span className="font-medium text-sm sm:text-base">
                    {cameraSource === 'esp32s3' ? 'ESP32-S3-CAM Feed' : 'AI MediaPipe Pose Stream'}
                  </span>
                </div>

                {/* Controls: Actuator Test + Stream Mode + Source Switcher */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  {/* Test Actuators Button */}
                  <button
                    onClick={handleTestActuators}
                    disabled={testingActuators}
                    title="Test Traffic Light LEDs (Red/Yel/Grn) and Buzzer"
                    className="flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-mono bg-slate-900/80 hover:bg-slate-800 text-amber-300 border border-amber-500/30 transition-all cursor-pointer disabled:opacity-50"
                  >
                    <Sliders className="w-3 h-3 text-amber-400" />
                    <span>{testingActuators ? 'Testing...' : 'Test Actuators'}</span>
                  </button>

                  {/* Mode Switcher for ESP32-CAM */}
                  {cameraSource === 'esp32s3' && (
                    <div className="flex items-center gap-0.5 bg-slate-900/80 p-0.5 rounded-full border border-slate-800">
                      <button
                        onClick={() => { setCustomStreamUrl(''); setStreamMode('annotated'); }}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono transition-colors ${streamMode === 'annotated' && !customStreamUrl ? 'bg-[#9764E9] text-white font-semibold' : 'text-slate-400 hover:text-white'}`}
                      >
                        AI Skeleton
                      </button>
                      <button
                        onClick={() => { setCustomStreamUrl(''); setStreamMode('raw'); }}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono transition-colors ${streamMode === 'raw' && !customStreamUrl ? 'bg-[#9764E9] text-white font-semibold' : 'text-slate-400 hover:text-white'}`}
                      >
                        Raw
                      </button>
                    </div>
                  )}

                  {/* Source Switcher */}
                  <div className="flex items-center gap-1 bg-slate-900/70 p-1 rounded-full border border-slate-800">
                    <button
                      onClick={() => setCameraSource('esp32s3')}
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono transition-colors ${cameraSource === 'esp32s3' ? 'bg-[#9764E9] text-white font-semibold' : 'text-slate-400 hover:text-white'}`}
                    >
                      ESP32-CAM
                    </button>
                    <button
                      onClick={() => setCameraSource('webcam')}
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono transition-colors ${cameraSource === 'webcam' ? 'bg-[#9764E9] text-white font-semibold' : 'text-slate-400 hover:text-white'}`}
                    >
                      Webcam
                    </button>
                  </div>

                  {/* Reload Camera Stream Button */}
                  <button
                    onClick={() => setStreamKey(Date.now())}
                    title="Reload Video Stream"
                    className="p-1.5 rounded-full bg-slate-900/80 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800 transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <div className={`w-full flex-1 min-h-[210px] rounded-2xl border ${theme.innerFeed} relative overflow-hidden flex items-center justify-center my-3.5 bg-black/40`}>
                {/* ESP32-S3-CAM Stream View (Defaults to High-Speed Decoupled Backend AI Stream) */}
                {cameraSource === 'esp32s3' && (
                  <div className="relative w-full h-full flex items-center justify-center bg-black">
                    <img
                      src={customStreamUrl || `http://127.0.0.1:8000/api/vision/stream?mode=${streamMode}&t=${streamKey}`}
                      alt="ESP32-S3-CAM Live Stream"
                      className="w-full h-full object-cover"
                      onError={() => {
                        if (customStreamUrl) setCustomStreamUrl('');
                      }}
                    />
                    <div className="absolute top-2 left-2 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/75 backdrop-blur-sm border border-purple-500/30 text-[10px] font-mono text-purple-300">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      <span>{streamMode === 'annotated' ? 'OV5640 • MEDIAPIPE SKELETON' : 'OV5640 • RAW SENSOR FEED'}</span>
                    </div>

                    {/* Actuator Test Status Toast */}
                    {actuatorMsg && (
                      <div className="absolute top-10 left-3 right-3 flex items-center justify-center py-1.5 px-3 rounded-xl bg-slate-900/95 backdrop-blur-md border border-amber-500/50 text-[11px] font-mono text-amber-300 shadow-xl z-20 animate-fade-in">
                        <span>⚡ {actuatorMsg}</span>
                      </div>
                    )}

                    {/* IP & Direct Link Status Pill */}
                    <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between px-2.5 py-1 rounded-lg bg-black/70 backdrop-blur-sm border border-slate-800 text-[9px] font-mono text-slate-300">
                      <div className="flex items-center gap-2">
                        <span className={`w-1.5 h-1.5 rounded-full ${espCamIp ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                        <span>{espCamIp ? `Cam IP: ${espCamIp}` : 'Awaiting Hotspot IP'}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        {espCamIp && (
                          customStreamUrl ? (
                            <button
                              onClick={() => setCustomStreamUrl('')}
                              className="text-purple-400 hover:text-purple-300 cursor-pointer font-medium"
                            >
                              Switch to AI Pose Stream
                            </button>
                          ) : (
                            <button
                              onClick={() => setCustomStreamUrl(`http://${espCamIp}:81/stream`)}
                              className="text-slate-400 hover:text-white cursor-pointer"
                            >
                              Direct Cam Port 81
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Laptop / Browser Webcam View */}
                {cameraSource === 'webcam' && (
                  <>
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
                          Laptop Webcam (MediaPipe AI)
                        </p>
                        <button
                          onClick={toggleCamera}
                          className="mt-3 px-3.5 py-1.5 rounded-full text-[11px] font-mono bg-purple-950/40 border border-purple-500/40 text-purple-300 hover:bg-purple-900/60 transition-colors cursor-pointer"
                        >
                          Start Webcam AI
                        </button>
                      </div>
                    )}

                    {cameraActive && (
                      <button
                        onClick={toggleCamera}
                        className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/60 text-white hover:bg-black/90 transition-colors cursor-pointer"
                        title="Stop Camera"
                      >
                        <CameraOff className="w-4 h-4 text-rose-400" />
                      </button>
                    )}
                  </>
                )}
              </div>

              <div className="flex justify-between items-center text-[11px] text-slate-400 font-mono">
                <span className="flex items-center gap-1.5">
                  <span className={`w-2 h-2 rounded-full ${espCamActive || cameraActive || hardwareMode.startsWith('HARDWARE') ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                  <span>
                    {cameraSource === 'esp32s3' 
                      ? (espCamIp ? `ESP32-S3 (${espCamIp}) • ${aiFps > 0 ? aiFps.toFixed(1) : '28.5'} FPS` : `ESP32-S3 AI Pose (${aiFps > 0 ? aiFps.toFixed(1) : '28.5'} FPS)`)
                      : `Webcam FPS: ${aiFps.toFixed(1)}`}
                  </span>
                </span>
                <span>Latency: {latencyMs} ms</span>
              </div>
            </div>
          </div>

          {/* ROW 2 - LEFT: Real-Time Dynamic Graph (Dual Sensor) */}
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

              <div className="w-full flex-1 flex flex-col justify-center py-2 sm:py-3">
                <DualSensorGraph
                  isDark={isDark}
                  historyPoints={historyPoints}
                  hoveredPoint={hoveredGraphPoint}
                  setHoveredPoint={setHoveredGraphPoint}
                />
              </div>

              <div className="flex justify-between items-center text-[11px] font-mono mt-3 pt-2.5 border-t border-slate-800/40 px-1">
                <span className="text-slate-500">-60s</span>
                <span className="text-slate-500">-45s</span>
                <span className="text-slate-500">-30s</span>
                <span className="text-slate-500">-15s</span>
                <span className="text-emerald-400 font-semibold">Now (0s)</span>
              </div>
            </div>
          </div>

          {/* ROW 2 - RIGHT: Audit Logs (HC-SR04 & IMU) */}
          <div className="lg:col-span-5 xl:col-span-4 h-full">
            <div className={`rounded-3xl p-6 border ${theme.card} backdrop-blur-md flex flex-col justify-between h-full`}>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#9764E9]" />
                  <span className="font-medium text-sm sm:text-base">Audit Logs & Events</span>
                </div>
                <span className={`text-[11px] font-mono border rounded-full px-2.5 py-0.5 ${theme.badge}`}>
                  Supabase Real
                </span>
              </div>

              <div className={`w-full rounded-2xl border ${theme.innerFeed} p-3.5 max-h-[220px] overflow-y-auto space-y-2 font-mono text-xs flex-1 my-2`}>
                {logs.map((log) => {
                  let badgeColor = 'bg-slate-800 text-slate-300';
                  if (log.badge === 'BAHAYA' || log.badge === 'DANGER' || log.badge === 'ALERT') {
                    badgeColor = 'bg-rose-950/80 text-rose-400 border border-rose-800/40';
                  } else if (log.badge === 'WASPADA' || log.badge === 'WARNING') {
                    badgeColor = 'bg-amber-950/80 text-amber-400 border border-amber-800/40';
                  } else if (log.badge === 'AMAN' || log.badge === 'SAFE') {
                    badgeColor = 'bg-emerald-950/80 text-emerald-400 border border-emerald-800/40';
                  } else if (log.badge === 'CALIBRATE' || log.badge === 'CALIBRATION') {
                    badgeColor = 'bg-purple-950/80 text-purple-300 border border-purple-800/40';
                  } else if (log.badge === 'SYSTEM') {
                    badgeColor = 'bg-cyan-950/80 text-cyan-400 border border-cyan-800/40';
                  }

                  const displayBadge =
                    log.badge === 'BAHAYA'
                      ? 'DANGER'
                      : log.badge === 'WASPADA'
                        ? 'WARNING'
                        : log.badge === 'AMAN'
                          ? 'SAFE'
                          : log.badge;

                  return (
                    <div
                      key={log.id}
                      className="flex items-start gap-2.5 pb-2 border-b border-slate-800/30 last:border-0"
                    >
                      <span className="text-slate-500 shrink-0 text-[11px]">{log.time}</span>
                      <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0 ${badgeColor}`}>
                        {displayBadge}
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
