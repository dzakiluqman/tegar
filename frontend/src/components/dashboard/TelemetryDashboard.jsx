import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import {
  Activity,
  Wifi,
  WifiOff,
  AlertTriangle,
  CheckCircle2,
  AlertOctagon,
  Volume2,
  VolumeX,
  Play,
  Pause,
  Trash2,
  RefreshCw,
  Cpu,
  Layers,
  Clock,
  Compass,
  Maximize2,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  LogOut,
  User,
  ExternalLink,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

const MAX_CHART_POINTS = 35;
const MAX_LOG_ENTRIES = 50;

// Web Audio API synthesized alert sound
const playAlertBeep = (freq = 880, duration = 0.12) => {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  } catch {
    // Audio context may be restricted by browser policy before first interaction
  }
};

export default function TelemetryDashboard() {
  const { user, profile, signOut, navigateTo } = useAuth();
  const [logoError, setLogoError] = useState(false);

  const [telemetry, setTelemetry] = useState({
    distance: 48.0,
    pitch: 5.2,
    status: 'STANDBY',
    timestamp: Date.now(),
  });

  const [isConnected, setIsConnected] = useState(false);
  const [latencyMs, setLatencyMs] = useState(null);
  const [packetCount, setPacketCount] = useState(0);
  const [sampleRateHz, setSampleRateHz] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [wsUrl, setWsUrl] = useState(`ws://${window.location.hostname || 'localhost'}:8000/ws/telemetry`);
  const [selectedFilter, setSelectedFilter] = useState('ALL');

  // Time-series history for chart
  const [history, setHistory] = useState({
    labels: [],
    distance: [],
    pitch: [],
  });

  // Event audit trail log
  const [eventLog, setEventLog] = useState([
    {
      id: 'init-1',
      time: new Date().toLocaleTimeString('id-ID', { hour12: false }),
      status: 'SYSTEM',
      message: 'Dashboard initialized. Connecting to WebSocket telemetry stream...',
    },
  ]);

  // Session Statistics
  const [stats, setStats] = useState({
    minDist: null,
    maxDist: null,
    minPitch: null,
    maxPitch: null,
    amanCount: 0,
    waspadaCount: 0,
    bahayaCount: 0,
    totalFrames: 0,
  });

  const wsRef = useRef(null);
  const reconnectTimeoutRef = useRef(null);
  const packetCountWindowRef = useRef(0);
  const prevStatusRef = useRef('STANDBY');

  // Rate calculation effect (Hz)
  useEffect(() => {
    const timer = setInterval(() => {
      setSampleRateHz(packetCountWindowRef.current);
      packetCountWindowRef.current = 0;
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // WebSocket Connection Lifecycle with graceful retry
  const connectWebSocket = useCallback(() => {
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }

    try {
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setIsConnected(true);
        setEventLog((prev) => [
          {
            id: `conn-${Date.now()}`,
            time: new Date().toLocaleTimeString('id-ID', { hour12: false }),
            status: 'SYSTEM',
            message: `WebSocket connected to ${wsUrl}`,
          },
          ...prev.slice(0, MAX_LOG_ENTRIES - 1),
        ]);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          const now = Date.now();

          // Calculate end-to-end telemetry latency if timestamp present
          if (data.timestamp) {
            const lat = Math.max(0, Math.round(now - data.timestamp));
            setLatencyMs(lat);
          }

          packetCountWindowRef.current += 1;
          setPacketCount((p) => p + 1);

          if (isPaused) return;

          setTelemetry((prev) => {
            const nextData = {
              distance: Number(data.distance ?? prev.distance),
              pitch: Number(data.pitch ?? prev.pitch),
              status: String(data.status ?? prev.status).toUpperCase(),
              timestamp: data.timestamp || now,
            };

            // Trigger acoustic feedback on status transition or critical alert
            if (soundEnabled && nextData.status === 'BAHAYA' && prevStatusRef.current !== 'BAHAYA') {
              playAlertBeep(750, 0.2);
            }

            // Log status transitions
            if (nextData.status !== prevStatusRef.current && nextData.status !== 'STANDBY') {
              setEventLog((logs) => [
                {
                  id: `trans-${Date.now()}-${Math.random()}`,
                  time: new Date().toLocaleTimeString('id-ID', { hour12: false }),
                  status: nextData.status,
                  message: `Status transition: ${prevStatusRef.current} -> ${nextData.status} (Dist: ${nextData.distance}cm, Pitch: ${nextData.pitch}°)`,
                },
                ...logs.slice(0, MAX_LOG_ENTRIES - 1),
              ]);
            }
            prevStatusRef.current = nextData.status;

            return nextData;
          });

          // Update chart time-series buffers
          setHistory((prev) => {
            const timeLabel = new Date().toLocaleTimeString('id-ID', {
              hour12: false,
              minute: '2-digit',
              second: '2-digit',
            });
            const newLabels = [...prev.labels, timeLabel].slice(-MAX_CHART_POINTS);
            const newDist = [...prev.distance, Number(data.distance ?? 0)].slice(-MAX_CHART_POINTS);
            const newPitch = [...prev.pitch, Number(data.pitch ?? 0)].slice(-MAX_CHART_POINTS);
            return {
              labels: newLabels,
              distance: newDist,
              pitch: newPitch,
            };
          });

          // Accumulate Statistics
          setStats((prev) => {
            const d = Number(data.distance);
            const p = Number(data.pitch);
            const st = String(data.status).toUpperCase();
            return {
              minDist: prev.minDist === null ? d : Math.min(prev.minDist, d),
              maxDist: prev.maxDist === null ? d : Math.max(prev.maxDist, d),
              minPitch: prev.minPitch === null ? p : Math.min(prev.minPitch, p),
              maxPitch: prev.maxPitch === null ? p : Math.max(prev.maxPitch, p),
              amanCount: prev.amanCount + (st === 'AMAN' ? 1 : 0),
              waspadaCount: prev.waspadaCount + (st === 'WASPADA' ? 1 : 0),
              bahayaCount: prev.bahayaCount + (st === 'BAHAYA' ? 1 : 0),
              totalFrames: prev.totalFrames + 1,
            };
          });
        } catch (e) {
          console.error('Telemetry JSON parse error', e);
        }
      };

      ws.onerror = () => {
        setIsConnected(false);
      };

      ws.onclose = () => {
        setIsConnected(false);
        setLatencyMs(null);
        reconnectTimeoutRef.current = setTimeout(() => {
          connectWebSocket();
        }, 3000);
      };
    } catch (err) {
      console.warn('WebSocket init exception:', err);
      reconnectTimeoutRef.current = setTimeout(() => {
        connectWebSocket();
      }, 3000);
    }
  }, [wsUrl, isPaused, soundEnabled]);

  useEffect(() => {
    connectWebSocket();
    return () => {
      if (wsRef.current) wsRef.current.close();
      if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
    };
  }, [connectWebSocket]);

  // Derived ergonomic compliance percentage
  const complianceRate = useMemo(() => {
    if (stats.totalFrames === 0) return 100;
    return Math.round((stats.amanCount / stats.totalFrames) * 100);
  }, [stats]);

  // Status-driven theming
  const statusTheme = useMemo(() => {
    switch (telemetry.status) {
      case 'BAHAYA':
        return {
          label: 'BAHAYA (SLOUCH DETECTED)',
          sub: 'Jarak terlalu dekat / Sudut bungkuk ekstrim!',
          bg: 'bg-rose-950/40 border-rose-600/70 text-rose-300',
          badge: 'bg-rose-600 text-white animate-pulse',
          glow: 'shadow-[0_0_40px_rgba(225,29,72,0.35)]',
          dot: 'bg-rose-500',
          icon: AlertOctagon,
        };
      case 'WASPADA':
        return {
          label: 'WASPADA (POSTUR MERAGUKAN)',
          sub: 'Postur mulai condong ke depan, segera perbaiki!',
          bg: 'bg-amber-950/40 border-amber-600/70 text-amber-300',
          badge: 'bg-amber-600 text-white',
          glow: 'shadow-[0_0_35px_rgba(217,119,6,0.25)]',
          dot: 'bg-amber-500',
          icon: AlertTriangle,
        };
      case 'AMAN':
        return {
          label: 'AMAN (POSTUR ERGONOMIS)',
          sub: 'Jarak duduk dan sudut punggung dalam batas optimal.',
          bg: 'bg-emerald-950/40 border-emerald-600/70 text-emerald-300',
          badge: 'bg-emerald-600 text-white',
          glow: 'shadow-[0_0_35px_rgba(5,150,105,0.25)]',
          dot: 'bg-emerald-500',
          icon: CheckCircle2,
        };
      default:
        return {
          label: 'STANDBY / IDLE',
          sub: 'Menunggu aliran frame data sensor dari ESP8266...',
          bg: 'bg-zinc-900/60 border-zinc-700/60 text-zinc-300',
          badge: 'bg-zinc-700 text-zinc-200',
          glow: 'shadow-none',
          dot: 'bg-zinc-500',
          icon: Activity,
        };
    }
  }, [telemetry.status]);

  // Chart configuration
  const chartData = useMemo(() => {
    return {
      labels: history.labels,
      datasets: [
        {
          label: 'Jarak (HC-SR04 cm)',
          data: history.distance,
          borderColor: '#10b981',
          backgroundColor: 'rgba(16, 185, 129, 0.08)',
          fill: true,
          tension: 0.35,
          pointRadius: 0,
          pointHoverRadius: 4,
          borderWidth: 2,
          yAxisID: 'yDistance',
        },
        {
          label: 'Pitch Angle (MPU6050 °)',
          data: history.pitch,
          borderColor: '#f59e0b',
          backgroundColor: 'rgba(245, 158, 11, 0.08)',
          fill: true,
          tension: 0.35,
          pointRadius: 0,
          pointHoverRadius: 4,
          borderWidth: 2,
          yAxisID: 'yPitch',
        },
      ],
    };
  }, [history]);

  const chartOptions = useMemo(() => {
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: {
        mode: 'index',
        intersect: false,
      },
      plugins: {
        legend: {
          position: 'top',
          align: 'end',
          labels: {
            boxWidth: 12,
            boxHeight: 12,
            color: '#a1a1aa',
            font: { family: 'Poppins', size: 12, weight: '500' },
          },
        },
        tooltip: {
          backgroundColor: '#18181b',
          borderColor: '#27272a',
          borderWidth: 1,
          titleFont: { family: 'Poppins', size: 12, weight: '600' },
          bodyFont: { family: 'JetBrains Mono', size: 12 },
          padding: 10,
          displayColors: true,
        },
      },
      scales: {
        x: {
          grid: { color: 'rgba(39, 39, 42, 0.6)' },
          ticks: {
            color: '#71717a',
            font: { family: 'JetBrains Mono', size: 10 },
            maxRotation: 0,
            autoSkip: true,
            maxTicksLimit: 8,
          },
        },
        yDistance: {
          type: 'linear',
          position: 'left',
          min: 0,
          max: 80,
          grid: { color: 'rgba(39, 39, 42, 0.6)' },
          ticks: {
            color: '#10b981',
            font: { family: 'JetBrains Mono', size: 11 },
            callback: (val) => `${val} cm`,
          },
        },
        yPitch: {
          type: 'linear',
          position: 'right',
          min: -10,
          max: 50,
          grid: { drawOnChartArea: false },
          ticks: {
            color: '#f59e0b',
            font: { family: 'JetBrains Mono', size: 11 },
            callback: (val) => `${val}°`,
          },
        },
      },
    };
  }, []);

  const filteredLogs = useMemo(() => {
    if (selectedFilter === 'ALL') return eventLog;
    return eventLog.filter((l) => l.status === selectedFilter);
  }, [eventLog, selectedFilter]);

  const StatusIcon = statusTheme.icon;

  const displayName = profile?.full_name || user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Operator TEGAR';

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col antialiased selection:bg-[#9764E9]/30">
      {/* TOP NAVIGATION / INDUSTRIAL HEADER */}
      <header className="border-b border-zinc-800/80 bg-zinc-900/60 sticky top-0 z-30 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          
          {/* Logo & System Identity */}
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full overflow-hidden flex items-center justify-center bg-gradient-to-br from-[#28293F] to-[#9764E9] shadow-sm">
              {!logoError ? (
                <img
                  src="/assets/logo tegar background gradient.png"
                  alt="TEGAR Logo"
                  onError={() => setLogoError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="font-mono font-bold text-sm text-zinc-100">T</span>
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold tracking-tight text-base text-zinc-100">
                  TEGAR Telemetry
                </span>
                <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 border border-zinc-700">
                  v2.0 Industrial
                </span>
              </div>
              <p className="text-xs text-zinc-500 hidden sm:block">
                Teknologi Ergonomi Anti Rungkuk — Real-Time IoT Stream
              </p>
            </div>
          </div>

          {/* Quick Metrics & Controls */}
          <div className="flex items-center gap-2 sm:gap-3">
            {/* Live Indicator Dot */}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-zinc-900 border border-zinc-800 text-xs">
              <span className="relative flex h-2 w-2">
                {isConnected && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                )}
                <span
                  className={`relative inline-flex rounded-full h-2 w-2 ${
                    isConnected ? 'bg-emerald-500' : 'bg-rose-500'
                  }`}
                />
              </span>
              <span className="font-mono font-medium text-zinc-300">
                {isConnected ? 'LIVE' : 'OFFLINE'}
              </span>
              {isConnected && sampleRateHz > 0 && (
                <span className="text-zinc-500 font-mono text-[11px] border-l border-zinc-800 pl-2">
                  {sampleRateHz} Hz
                </span>
              )}
            </div>

            {/* Latency Pill */}
            {isConnected && latencyMs !== null && (
              <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-zinc-900 border border-zinc-800 text-xs font-mono text-zinc-400">
                <Clock className="w-3.5 h-3.5 text-zinc-500" />
                <span>{latencyMs}ms</span>
              </div>
            )}

            {/* Sound Mute Toggle */}
            <button
              onClick={() => setSoundEnabled(!soundEnabled)}
              title={soundEnabled ? 'Matikan Suara Alarm' : 'Aktifkan Suara Alarm'}
              className={`p-2 rounded-md border text-xs transition-colors ${
                soundEnabled
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-400'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            {/* Pause/Resume Stream */}
            <button
              onClick={() => setIsPaused(!isPaused)}
              title={isPaused ? 'Resume Stream' : 'Pause Stream'}
              className={`p-2 rounded-md border text-xs transition-colors ${
                isPaused
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-400'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
              }`}
            >
              {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
            </button>

            {/* Manual Reconnect */}
            <button
              onClick={() => {
                if (wsRef.current) wsRef.current.close();
                connectWebSocket();
              }}
              title="Paksa Hubungkan Ulang"
              className="p-2 rounded-md bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
            </button>

            {/* User Profile & Sign Out Dropdown/Button */}
            <div className="flex items-center gap-2 pl-2 border-l border-zinc-800">
              <div className="hidden lg:flex flex-col text-right">
                <span className="text-xs font-semibold text-zinc-200 leading-tight">
                  {displayName}
                </span>
                <span className="text-[10px] text-zinc-500 font-mono">
                  {user?.email || 'operator@tegar.iot'}
                </span>
              </div>

              <button
                onClick={signOut}
                title="Keluar dari akun (Sign Out)"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-zinc-900 hover:bg-rose-950/40 border border-zinc-800 hover:border-rose-800/60 text-zinc-300 hover:text-rose-300 text-xs transition-all"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* MAIN TELEMETRY CONTENT */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
        
        {/* HERO STATUS BANNER */}
        <div
          className={`relative overflow-hidden rounded-xl border p-6 transition-all duration-300 ${statusTheme.bg} ${statusTheme.glow}`}
        >
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 relative z-10">
            <div className="flex items-center gap-4">
              <div className="p-3.5 rounded-xl bg-black/40 border border-white/10 backdrop-blur-sm">
                <StatusIcon className="w-8 h-8" />
              </div>
              <div>
                <div className="flex items-center gap-2.5">
                  <span className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold tracking-wide ${statusTheme.badge}`}>
                    {statusTheme.label}
                  </span>
                  <span className="text-xs text-zinc-400 font-mono">
                    Updated {new Date(telemetry.timestamp).toLocaleTimeString('id-ID')}
                  </span>
                </div>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white mt-1">
                  {statusTheme.sub}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-6 self-stretch md:self-auto justify-between md:justify-end border-t md:border-t-0 border-white/10 pt-3 md:pt-0">
              <div className="text-left md:text-right font-mono">
                <div className="text-xs text-zinc-400">Total Packets</div>
                <div className="text-lg font-bold text-zinc-200">{packetCount.toLocaleString()}</div>
              </div>
              <div className="text-right font-mono">
                <div className="text-xs text-zinc-400">Ergonomic Score</div>
                <div className={`text-lg font-bold ${complianceRate > 80 ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {complianceRate}%
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* METRICS KPI GRID */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Jarak Ultrasonik */}
          <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-5 relative overflow-hidden backdrop-blur-sm">
            <div className="flex items-center justify-between text-zinc-400 text-xs font-medium mb-3">
              <span className="flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-emerald-400" />
                Jarak Sensor (HC-SR04)
              </span>
              <span className="font-mono text-[11px] text-zinc-500">Normal: 40-70cm</span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-4xl font-extrabold font-mono text-zinc-100 tracking-tight">
                {telemetry.distance.toFixed(1)}
              </span>
              <span className="text-sm font-semibold text-zinc-400">cm</span>
            </div>
            <div className="mt-3 flex items-center justify-between text-[11px] text-zinc-500 font-mono pt-3 border-t border-zinc-800/80">
              <span>Min: {stats.minDist !== null ? stats.minDist.toFixed(1) : '--'} cm</span>
              <span>Max: {stats.maxDist !== null ? stats.maxDist.toFixed(1) : '--'} cm</span>
            </div>
          </div>

          {/* Card 2: Sudut Kemiringan */}
          <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-5 relative overflow-hidden backdrop-blur-sm">
            <div className="flex items-center justify-between text-zinc-400 text-xs font-medium mb-3">
              <span className="flex items-center gap-1.5">
                <Compass className="w-4 h-4 text-amber-400" />
                Sudut Kemiringan (MPU-6050)
              </span>
              <span className="font-mono text-[11px] text-zinc-500">Normal: 0-15°</span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-4xl font-extrabold font-mono text-zinc-100 tracking-tight">
                {telemetry.pitch.toFixed(1)}
              </span>
              <span className="text-sm font-semibold text-zinc-400">derajat (°)</span>
            </div>
            <div className="mt-3 flex items-center justify-between text-[11px] text-zinc-500 font-mono pt-3 border-t border-zinc-800/80">
              <span>Min: {stats.minPitch !== null ? stats.minPitch.toFixed(1) : '--'}°</span>
              <span>Max: {stats.maxPitch !== null ? stats.maxPitch.toFixed(1) : '--'}°</span>
            </div>
          </div>

          {/* Card 3: Status Ergonomi */}
          <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-5 relative overflow-hidden backdrop-blur-sm">
            <div className="flex items-center justify-between text-zinc-400 text-xs font-medium mb-3">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-cyan-400" />
                Status Postur Tubuh
              </span>
              <span className="font-mono text-[11px] text-zinc-500">Real-time</span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className={`text-2xl font-extrabold tracking-tight ${
                telemetry.status === 'BAHAYA' ? 'text-rose-400' : telemetry.status === 'WASPADA' ? 'text-amber-400' : 'text-emerald-400'
              }`}>
                {telemetry.status}
              </span>
            </div>
            <div className="mt-3 flex items-center justify-between text-[11px] text-zinc-500 font-mono pt-3 border-t border-zinc-800/80">
              <span className="text-emerald-400">A: {stats.amanCount}</span>
              <span className="text-amber-400">W: {stats.waspadaCount}</span>
              <span className="text-rose-400">B: {stats.bahayaCount}</span>
            </div>
          </div>

          {/* Card 4: Koneksi Hardware ESP */}
          <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-5 relative overflow-hidden backdrop-blur-sm">
            <div className="flex items-center justify-between text-zinc-400 text-xs font-medium mb-3">
              <span className="flex items-center gap-1.5">
                <Cpu className="w-4 h-4 text-indigo-400" />
                Kanal Bridge Serial
              </span>
              <span className="font-mono text-[11px] text-zinc-500">COM Serial</span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-lg font-bold font-mono text-zinc-200">
                {isConnected ? 'ESP-12E NodeMCU' : 'Disconnect'}
              </span>
            </div>
            <div className="mt-3 flex items-center justify-between text-[11px] text-zinc-500 font-mono pt-3 border-t border-zinc-800/80">
              <span>Baud: 115200</span>
              <span className={isConnected ? 'text-emerald-400' : 'text-rose-400'}>
                {isConnected ? 'ONLINE' : 'WAITING'}
              </span>
            </div>
          </div>
        </section>

        {/* REALTIME CHART SECTION */}
        <section className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-5 backdrop-blur-sm">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-bold text-zinc-100 flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#9764E9]" />
                Grafik Telemetri Real-Time Jarak & Sudut Kemiringan
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                Visualisasi pergerakan dinamis pengguna terhadap threshold postur ergonomis
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono">
              <span className="flex items-center gap-1.5 text-emerald-400">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/30 border border-emerald-400" />
                Distance (cm)
              </span>
              <span className="flex items-center gap-1.5 text-amber-400 ml-2">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500/30 border border-amber-400" />
                Pitch (°)
              </span>
            </div>
          </div>

          <div className="w-full h-72 sm:h-80">
            <Line data={chartData} options={chartOptions} />
          </div>
        </section>

        {/* EVENT AUDIT TRAIL LOG */}
        <section className="bg-zinc-900/60 border border-zinc-800 rounded-xl overflow-hidden backdrop-blur-sm">
          <div className="p-4 border-b border-zinc-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-zinc-200">
                Catatan Kejadian Telemetri (Event Log)
              </h3>
              <p className="text-xs text-zinc-500">
                Rekaman transisi status ergonomis dan peringatan sensor
              </p>
            </div>
            <div className="flex items-center gap-2">
              {['ALL', 'BAHAYA', 'WASPADA', 'AMAN', 'SYSTEM'].map((filter) => (
                <button
                  key={filter}
                  onClick={() => setSelectedFilter(filter)}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                    selectedFilter === filter
                      ? 'bg-zinc-700 text-white'
                      : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
                  }`}
                >
                  {filter}
                </button>
              ))}
              <button
                onClick={() => setEventLog([])}
                title="Hapus Rekaman Log"
                className="p-1.5 rounded text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800 transition-colors ml-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto font-mono text-xs">
            <table className="w-full text-left">
              <thead className="bg-zinc-900/90 border-b border-zinc-800 text-zinc-400 uppercase text-[10px]">
                <tr>
                  <th className="py-2.5 px-4">Waktu</th>
                  <th className="py-2.5 px-4">Tingkat Status</th>
                  <th className="py-2.5 px-4">Deskripsi Kejadian</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/50">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-6 text-center text-zinc-500 font-sans">
                      Tidak ada rekaman log untuk filter ini.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log) => {
                    let badgeClass = 'bg-zinc-800 text-zinc-300';
                    if (log.status === 'BAHAYA') badgeClass = 'bg-rose-950/80 text-rose-400 border border-rose-800/50';
                    else if (log.status === 'WASPADA') badgeClass = 'bg-amber-950/80 text-amber-400 border border-amber-800/50';
                    else if (log.status === 'AMAN') badgeClass = 'bg-emerald-950/80 text-emerald-400 border border-emerald-800/50';
                    else if (log.status === 'SYSTEM') badgeClass = 'bg-cyan-950/80 text-cyan-400 border border-cyan-800/50';

                    return (
                      <tr key={log.id} className="hover:bg-zinc-900/40 transition-colors">
                        <td className="py-2 px-4 text-zinc-500 whitespace-nowrap">{log.time}</td>
                        <td className="py-2 px-4 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${badgeClass}`}>
                            {log.status}
                          </span>
                        </td>
                        <td className="py-2 px-4 text-zinc-300">{log.message}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {/* INDUSTRIAL FOOTER & SYSTEM DIAGNOSTICS */}
      <footer className="border-t border-zinc-800/80 bg-zinc-900/40 py-4 px-4 sm:px-6 lg:px-8 mt-auto text-xs text-zinc-500">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 font-mono">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-zinc-400" />
              ESP8266 (115200 Baud)
            </span>
            <span>|</span>
            <span>Target: COM3 / COM4</span>
            <span>|</span>
            <span>Broker: FastAPI /ws/telemetry</span>
          </div>
          <div>TEGAR Anti-Rungkuk System &bull; Latency &lt; 50ms Real-Time Stream</div>
        </div>
      </footer>
    </div>
  );
}
