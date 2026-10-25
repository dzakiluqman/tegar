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
} from 'lucide-react';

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

// Web Audio API synthesized alert sound (no external assets needed)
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

export default function App() {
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
  const lastPacketTimeRef = useRef(Date.now());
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

          // Update chart history
          const timeLabel = new Date().toLocaleTimeString('id-ID', {
            hour12: false,
            minute: '2-digit',
            second: '2-digit',
          });

          setHistory((prev) => {
            const nextLabels = [...prev.labels, timeLabel].slice(-MAX_CHART_POINTS);
            const nextDist = [...prev.distance, Number(data.distance ?? 0)].slice(-MAX_CHART_POINTS);
            const nextPitch = [...prev.pitch, Number(data.pitch ?? 0)].slice(-MAX_CHART_POINTS);
            return { labels: nextLabels, distance: nextDist, pitch: nextPitch };
          });

          // Update session statistics
          setStats((prev) => {
            const dist = Number(data.distance ?? 0);
            const pitch = Number(data.pitch ?? 0);
            const stat = String(data.status ?? '').toUpperCase();
            return {
              minDist: prev.minDist === null ? dist : Math.min(prev.minDist, dist),
              maxDist: prev.maxDist === null ? dist : Math.max(prev.maxDist, dist),
              minPitch: prev.minPitch === null ? pitch : Math.min(prev.minPitch, pitch),
              maxPitch: prev.maxPitch === null ? pitch : Math.max(prev.maxPitch, pitch),
              amanCount: prev.amanCount + (stat === 'AMAN' ? 1 : 0),
              waspadaCount: prev.waspadaCount + (stat === 'WASPADA' ? 1 : 0),
              bahayaCount: prev.bahayaCount + (stat === 'BAHAYA' ? 1 : 0),
              totalFrames: prev.totalFrames + 1,
            };
          });
        } catch {
          // Ignore invalid JSON frames
        }
      };

      ws.onclose = () => {
        setIsConnected(false);
        setLatencyMs(null);
        wsRef.current = null;
        // Exponential/Fixed retry every 2.0s
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = setTimeout(() => {
          connectWebSocket();
        }, 2000);
      };

      ws.onerror = () => {
        setIsConnected(false);
      };
    } catch {
      setIsConnected(false);
    }
  }, [wsUrl, isPaused, soundEnabled]);

  useEffect(() => {
    connectWebSocket();
    return () => {
      if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [connectWebSocket]);

  // Ergonomic Compliance Score (% frames in AMAN)
  const complianceScore = useMemo(() => {
    if (!stats.totalFrames) return 100;
    return Math.round((stats.amanCount / stats.totalFrames) * 100);
  }, [stats]);

  // Dynamic Status styling configuration
  const statusTheme = useMemo(() => {
    switch (telemetry.status) {
      case 'BAHAYA':
        return {
          bg: 'bg-rose-950/40',
          border: 'border-rose-700/60',
          text: 'text-rose-400',
          subtext: 'text-rose-300/80',
          pill: 'bg-rose-500 text-white',
          dot: 'bg-rose-500 animate-ping',
          title: 'BAHAYA — POSTUR RUNGKUK KRITIS',
          desc: 'Jarak kepala terlalu dekat (< 15 cm) atau sudut kemiringan menunduk ekstrem (> 25°). Tegakkan punggung segera!',
          icon: AlertOctagon,
        };
      case 'WASPADA':
        return {
          bg: 'bg-amber-950/30',
          border: 'border-amber-700/50',
          text: 'text-amber-400',
          subtext: 'text-amber-300/80',
          pill: 'bg-amber-500 text-zinc-950',
          dot: 'bg-amber-400',
          title: 'WASPADA — PERINGATAN ERGONOMI',
          desc: 'Posisi duduk mulai condong ke depan (Jarak 15–45 cm atau Pitch 10–25°). Jaga jarak mata optimal.',
          icon: AlertTriangle,
        };
      case 'AMAN':
        return {
          bg: 'bg-emerald-950/30',
          border: 'border-emerald-700/50',
          text: 'text-emerald-400',
          subtext: 'text-emerald-300/80',
          pill: 'bg-emerald-500 text-zinc-950',
          dot: 'bg-emerald-400',
          title: 'AMAN — POSTUR ERGONOMIS IDEAL',
          desc: 'Jarak kepala > 45 cm dan sudut kemiringan ≤ 10°. Posisi tulang belakang terjaga optimal.',
          icon: CheckCircle2,
        };
      default:
        return {
          bg: 'bg-zinc-900/60',
          border: 'border-zinc-800',
          text: 'text-zinc-300',
          subtext: 'text-zinc-500',
          pill: 'bg-zinc-800 text-zinc-300',
          dot: 'bg-zinc-500',
          title: 'STANDBY — MENUNGGU TELEMETRI',
          desc: 'Menghubungkan ke serial bridge ESP8266 & MPU6050...',
          icon: Activity,
        };
    }
  }, [telemetry.status]);

  // Chart Configuration
  const chartData = useMemo(() => {
    return {
      labels: history.labels,
      datasets: [
        {
          label: 'Jarak (cm)',
          data: history.distance,
          borderColor: '#10b981', // emerald-500
          backgroundColor: 'rgba(16, 185, 129, 0.08)',
          fill: true,
          tension: 0.35,
          pointRadius: 0,
          pointHoverRadius: 4,
          borderWidth: 2,
          yAxisID: 'yDistance',
        },
        {
          label: 'Sudut Pitch (°)',
          data: history.pitch,
          borderColor: '#f59e0b', // amber-500
          backgroundColor: 'rgba(245, 158, 11, 0.05)',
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
            color: '#a1a1aa', // zinc-400
            font: { family: 'Inter', size: 12, weight: '500' },
          },
        },
        tooltip: {
          backgroundColor: '#18181b',
          borderColor: '#27272a',
          borderWidth: 1,
          titleFont: { family: 'Inter', size: 12, weight: '600' },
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
          title: {
            display: false,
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
          title: {
            display: false,
          },
        },
      },
    };
  }, []);

  const filteredLogs = useMemo(() => {
    if (selectedFilter === 'ALL') return eventLog;
    if (selectedFilter === 'ALERTS') return eventLog.filter((l) => l.status === 'BAHAYA' || l.status === 'WASPADA');
    return eventLog.filter((l) => l.status === selectedFilter);
  }, [eventLog, selectedFilter]);

  const StatusIcon = statusTheme.icon;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col antialiased selection:bg-zinc-800">
      {/* TOP NAVIGATION / INDUSTRIAL HEADER */}
      <header className="border-b border-zinc-800/80 bg-zinc-900/60 sticky top-0 z-30 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          {/* Logo & System Identity */}
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-zinc-800 border border-zinc-700/80 flex items-center justify-center font-mono font-bold text-sm text-zinc-100 shadow-sm">
              T
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold tracking-tight text-base text-zinc-100">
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
          <div className="flex items-center gap-2 sm:gap-4">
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
          </div>
        </div>
      </header>

      {/* MAIN DASHBOARD CONTENT */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* HERO STATUS BANNER */}
        <section
          className={`rounded-xl border p-5 sm:p-6 transition-all duration-300 shadow-sm ${statusTheme.bg} ${statusTheme.border}`}
        >
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="p-3 rounded-lg bg-zinc-950/60 border border-zinc-800/80 shrink-0">
                <StatusIcon className={`w-7 h-7 ${statusTheme.text}`} />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-3">
                  <h2 className={`text-lg sm:text-xl font-bold tracking-tight ${statusTheme.text}`}>
                    {statusTheme.title}
                  </h2>
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold tracking-wide ${statusTheme.pill}`}
                  >
                    {telemetry.status}
                  </span>
                </div>
                <p className={`text-sm ${statusTheme.subtext}`}>{statusTheme.desc}</p>
              </div>
            </div>

            {/* Threshold Quick Gauge */}
            <div className="w-full sm:w-auto flex items-center gap-3 bg-zinc-950/60 border border-zinc-800/80 px-4 py-3 rounded-lg shrink-0">
              <div className="text-right">
                <div className="text-xs text-zinc-400 font-medium">Compliance Rate</div>
                <div className="text-lg font-bold font-mono text-zinc-100">{complianceScore}%</div>
              </div>
              <div className="w-12 h-12 rounded-full border-4 border-zinc-800 border-t-emerald-500 border-r-emerald-500 flex items-center justify-center font-mono text-xs font-semibold text-zinc-300">
                {complianceScore >= 80 ? 'A' : complianceScore >= 60 ? 'B' : 'C'}
              </div>
            </div>
          </div>
        </section>

        {/* TELEMETRY KPI METRICS GRID */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* CARD 1: JARAK SENSOR (HC-SR04) */}
          <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-5 space-y-4 hover:border-zinc-700/80 transition-all">
            <div className="flex items-center justify-between text-zinc-400">
              <div className="flex items-center gap-2">
                <Compass className="w-4 h-4 text-emerald-400" />
                <span className="text-xs font-medium uppercase tracking-wider">Jarak Sensor</span>
              </div>
              <span className="text-[11px] font-mono bg-zinc-800/90 px-2 py-0.5 rounded text-zinc-400 border border-zinc-700/60">
                HC-SR04
              </span>
            </div>

            <div>
              <div className="flex items-baseline gap-2">
                <span className="text-5xl font-extrabold font-mono tracking-tight text-zinc-100 tabular-nums">
                  {telemetry.distance.toFixed(1)}
                </span>
                <span className="text-sm font-semibold text-zinc-400">cm</span>
              </div>
              <p className="text-xs text-zinc-500 mt-1">Jarak kepala / badan ke sensor meja</p>
            </div>

            {/* Range Bar Scale */}
            <div className="space-y-1.5 pt-2 border-t border-zinc-800/60">
              <div className="flex justify-between text-[10px] font-mono text-zinc-500">
                <span>0 cm (Bahaya)</span>
                <span>15 cm</span>
                <span>45 cm (Aman)</span>
                <span>80 cm</span>
              </div>
              <div className="h-2 w-full bg-zinc-800 rounded-full overflow-hidden flex">
                <div className="h-full bg-rose-500/80" style={{ width: '18.75%' }} title="Bahaya (<15cm)" />
                <div className="h-full bg-amber-500/80" style={{ width: '37.5%' }} title="Waspada (15-45cm)" />
                <div className="h-full bg-emerald-500/80" style={{ width: '43.75%' }} title="Aman (>45cm)" />
              </div>
              {/* Needle Indicator */}
              <div className="relative w-full h-1.5">
                <div
                  className="absolute -top-1 w-2 h-2 bg-white rounded-full shadow transition-all duration-150 -ml-1 border border-zinc-950"
                  style={{
                    left: `${Math.min(100, Math.max(0, (telemetry.distance / 80) * 100))}%`,
                  }}
                />
              </div>
            </div>

            {/* Stats Footer */}
            <div className="grid grid-cols-2 gap-2 pt-2 text-[11px] font-mono text-zinc-400 border-t border-zinc-800/60">
              <div>
                Min:{' '}
                <span className="text-zinc-200 font-semibold">
                  {stats.minDist !== null ? `${stats.minDist.toFixed(1)} cm` : '--'}
                </span>
              </div>
              <div className="text-right">
                Max:{' '}
                <span className="text-zinc-200 font-semibold">
                  {stats.maxDist !== null ? `${stats.maxDist.toFixed(1)} cm` : '--'}
                </span>
              </div>
            </div>
          </div>

          {/* CARD 2: SUDUT PITCH (MPU-6050) */}
          <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-5 space-y-4 hover:border-zinc-700/80 transition-all">
            <div className="flex items-center justify-between text-zinc-400">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-amber-400" />
                <span className="text-xs font-medium uppercase tracking-wider">Kemiringan (Pitch)</span>
              </div>
              <span className="text-[11px] font-mono bg-zinc-800/90 px-2 py-0.5 rounded text-zinc-400 border border-zinc-700/60">
                MPU-6050
              </span>
            </div>

            <div>
              <div className="flex items-baseline gap-2">
                <span className="text-5xl font-extrabold font-mono tracking-tight text-zinc-100 tabular-nums">
                  {telemetry.pitch.toFixed(1)}
                </span>
                <span className="text-sm font-semibold text-zinc-400">° (derajat)</span>
              </div>
              <p className="text-xs text-zinc-500 mt-1">Sudut tundukan kepala terhadap bidang gravitasi</p>
            </div>

            {/* Pitch Gauge Scale */}
            <div className="space-y-1.5 pt-2 border-t border-zinc-800/60">
              <div className="flex justify-between text-[10px] font-mono text-zinc-500">
                <span>0° (Tegak)</span>
                <span>10°</span>
                <span>25°</span>
                <span>50° (Bungkuk)</span>
              </div>
              <div className="h-2 w-full bg-zinc-800 rounded-full overflow-hidden flex">
                <div className="h-full bg-emerald-500/80" style={{ width: '20%' }} title="Tegak (≤10°)" />
                <div className="h-full bg-amber-500/80" style={{ width: '30%' }} title="Waspada (10-25°)" />
                <div className="h-full bg-rose-500/80" style={{ width: '50%' }} title="Bahaya (>25°)" />
              </div>
              {/* Pitch Indicator */}
              <div className="relative w-full h-1.5">
                <div
                  className="absolute -top-1 w-2 h-2 bg-white rounded-full shadow transition-all duration-150 -ml-1 border border-zinc-950"
                  style={{
                    left: `${Math.min(100, Math.max(0, (telemetry.pitch / 50) * 100))}%`,
                  }}
                />
              </div>
            </div>

            {/* Stats Footer */}
            <div className="grid grid-cols-2 gap-2 pt-2 text-[11px] font-mono text-zinc-400 border-t border-zinc-800/60">
              <div>
                Min:{' '}
                <span className="text-zinc-200 font-semibold">
                  {stats.minPitch !== null ? `${stats.minPitch.toFixed(1)}°` : '--'}
                </span>
              </div>
              <div className="text-right">
                Max:{' '}
                <span className="text-zinc-200 font-semibold">
                  {stats.maxPitch !== null ? `${stats.maxPitch.toFixed(1)}°` : '--'}
                </span>
              </div>
            </div>
          </div>

          {/* CARD 3: POSTURE DISTRIBUTION / HEALTH SUMMARY */}
          <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-5 space-y-4 hover:border-zinc-700/80 transition-all flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between text-zinc-400 mb-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-cyan-400" />
                  <span className="text-xs font-medium uppercase tracking-wider">Distribusi Sesi</span>
                </div>
                <span className="text-[11px] font-mono bg-zinc-800/90 px-2 py-0.5 rounded text-zinc-400 border border-zinc-700/60">
                  {stats.totalFrames} frames
                </span>
              </div>

              <div className="space-y-3 mt-3">
                {/* AMAN */}
                <div>
                  <div className="flex justify-between text-xs font-medium mb-1">
                    <span className="text-emerald-400 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" /> AMAN (Tegak)
                    </span>
                    <span className="font-mono text-zinc-300">
                      {stats.totalFrames
                        ? `${Math.round((stats.amanCount / stats.totalFrames) * 100)}%`
                        : '0%'}
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-zinc-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-300"
                      style={{
                        width: `${stats.totalFrames ? (stats.amanCount / stats.totalFrames) * 100 : 0}%`,
                      }}
                    />
                  </div>
                </div>

                {/* WASPADA */}
                <div>
                  <div className="flex justify-between text-xs font-medium mb-1">
                    <span className="text-amber-400 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" /> WASPADA
                    </span>
                    <span className="font-mono text-zinc-300">
                      {stats.totalFrames
                        ? `${Math.round((stats.waspadaCount / stats.totalFrames) * 100)}%`
                        : '0%'}
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-zinc-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-500 transition-all duration-300"
                      style={{
                        width: `${stats.totalFrames ? (stats.waspadaCount / stats.totalFrames) * 100 : 0}%`,
                      }}
                    />
                  </div>
                </div>

                {/* BAHAYA */}
                <div>
                  <div className="flex justify-between text-xs font-medium mb-1">
                    <span className="text-rose-400 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-rose-500 inline-block" /> BAHAYA (Rungkuk)
                    </span>
                    <span className="font-mono text-zinc-300">
                      {stats.totalFrames
                        ? `${Math.round((stats.bahayaCount / stats.totalFrames) * 100)}%`
                        : '0%'}
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-zinc-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-rose-500 transition-all duration-300"
                      style={{
                        width: `${stats.totalFrames ? (stats.bahayaCount / stats.totalFrames) * 100 : 0}%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-zinc-800/60 flex items-center justify-between text-xs text-zinc-500">
              <span>Total Paket Diterima:</span>
              <span className="font-mono font-medium text-zinc-300">{packetCount.toLocaleString()}</span>
            </div>
          </div>
        </section>

        {/* REAL-TIME TELEMETRY CHART */}
        <section className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold tracking-tight text-zinc-200">
                Grafik Telemetri Real-Time
              </h3>
              <p className="text-xs text-zinc-500">
                Sinkronisasi multi-sensor jarak (cm) dan sudut kemiringan (°) sepanjang waktu
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 text-zinc-400 bg-zinc-900 px-2.5 py-1 rounded border border-zinc-800">
                <span className="w-2 h-2 rounded-full bg-emerald-500" /> Jarak
              </span>
              <span className="inline-flex items-center gap-1.5 text-zinc-400 bg-zinc-900 px-2.5 py-1 rounded border border-zinc-800">
                <span className="w-2 h-2 rounded-full bg-amber-500" /> Pitch
              </span>
              <button
                onClick={() => setHistory({ labels: [], distance: [], pitch: [] })}
                className="px-2.5 py-1 rounded bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 border border-zinc-800 transition-colors"
                title="Bersihkan Grafik"
              >
                Reset
              </button>
            </div>
          </div>

          <div className="h-64 sm:h-72 w-full pt-2">
            {history.labels.length > 0 ? (
              <Line data={chartData} options={chartOptions} />
            ) : (
              <div className="h-full flex items-center justify-center text-zinc-500 text-xs font-mono">
                Menunggu titik telemetri masuk...
              </div>
            )}
          </div>
        </section>

        {/* EVENT AUDIT TRAIL / LOG TABLE */}
        <section className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold tracking-tight text-zinc-200">
                Audit Log & Riwayat Kejadian Postur
              </h3>
              <p className="text-xs text-zinc-500">
                Rekaman transisi status telemetri dan peringatan sistem terkini
              </p>
            </div>

            <div className="flex items-center gap-2">
              {/* Filter Tabs */}
              <div className="flex items-center bg-zinc-950 p-1 rounded-lg border border-zinc-800 text-xs">
                {['ALL', 'ALERTS', 'BAHAYA', 'WASPADA'].map((f) => (
                  <button
                    key={f}
                    onClick={() => setSelectedFilter(f)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all ${
                      selectedFilter === f
                        ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>

              <button
                onClick={() => setEventLog([])}
                className="p-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 border border-zinc-800 transition-colors"
                title="Hapus Riwayat Log"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Log Table Container */}
          <div className="overflow-x-auto rounded-lg border border-zinc-800/80 bg-zinc-950/70">
            <table className="w-full text-left text-xs font-mono">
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
                    <td colSpan={3} className="py-6 text-center text-zinc-500">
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