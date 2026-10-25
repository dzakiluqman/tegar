'use client';

import { useState, useEffect, useRef } from 'react';

export default function TelemetryDashboard() {
  // 1. State Telemetri IoT via WebSocket
  const [telemetry, setTelemetry] = useState({
    distance: 0,
    pitch: 0,
    status: 'STANDBY',
  });
  const [isConnected, setIsConnected] = useState(false);

  // 2. State MediaPipe AI Kamera
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cvPosture, setCvPosture] = useState({
    status: 'AMAN',
    neckAngle: 0,
  });

  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  // --- A. KONEKSI WEBSOCKET (HARDWARE ESP-12E) ---
  useEffect(() => {
    // Sesuaikan IP sesuai IP laptop/server FastAPI kamu
    const ws = new WebSocket('ws://192.168.0.109:8000/ws/telemetry');

    ws.onopen = () => {
      console.log('Terhubung ke WebSocket Server');
      setIsConnected(true);
    };

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      setTelemetry(data);
    };

    ws.onclose = () => {
      console.log('Koneksi WebSocket terputus');
      setIsConnected(false);
    };

    return () => {
      ws.close();
    };
  }, []);

  // --- B. MEDIAPIPE POSE INTEGRATION (AI KAMERA) ---
  useEffect(() => {
    // Helper memuat script CDN MediaPipe secara dinamis agar aman di SSR Next.js
    const loadScript = (src) => {
      return new Promise((resolve, reject) => {
        if (document.querySelector(`script[src="${src}"]`)) {
          resolve();
          return;
        }
        const script = document.createElement('script');
        script.src = src;
        script.crossOrigin = 'anonymous';
        script.onload = resolve;
        script.onerror = reject;
        document.body.appendChild(script);
      });
    };

    Promise.all([
      loadScript('https://cdn.jsdelivr.net/npm/@mediapipe/camera_utils/camera_utils.js'),
      loadScript('https://cdn.jsdelivr.net/npm/@mediapipe/drawing_utils/drawing_utils.js'),
      loadScript('https://cdn.jsdelivr.net/npm/@mediapipe/pose/pose.js'),
    ])
      .then(() => {
        initMediaPipe();
      })
      .catch((err) => console.error('Gagal memuat MediaPipe SDK:', err));
  }, []);

  const initMediaPipe = () => {
    if (!window.Pose || !window.Camera || !videoRef.current || !canvasRef.current) return;

    const pose = new window.Pose({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}`,
    });

    pose.setOptions({
      modelComplexity: 1,
      smoothLandmarks: true,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });

    pose.onResults(onPoseResults);

    const camera = new window.Camera(videoRef.current, {
      onFrame: async () => {
        if (videoRef.current) {
          await pose.send({ image: videoRef.current });
        }
      },
      width: 640,
      height: 360,
    });

    camera.start()
      .then(() => setIsCameraActive(true))
      .catch((err) => console.error('Gagal membuka webcam:', err));
  };

  const onPoseResults = (results) => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;

    const ctx = canvas.getContext('2d');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 360;

    ctx.save();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(results.image, 0, 0, canvas.width, canvas.height);

    if (results.poseLandmarks) {
      const nose = results.poseLandmarks[0];
      const leftShoulder = results.poseLandmarks[11];
      const rightShoulder = results.poseLandmarks[12];

      if (nose && leftShoulder && rightShoulder) {
        const shoulderMidY = (leftShoulder.y + rightShoulder.y) / 2;
        const distanceY = Math.abs(nose.y - shoulderMidY);
        const angleApprox = Math.round(distanceY * 100);

        // Deteksi sederhana: Jika hidung turun melebihi batas bahu
        const isBowing = nose.y > leftShoulder.y - 0.05;
        const status = isBowing ? 'BAHAYA' : 'AMAN';

        setCvPosture({ status, neckAngle: angleApprox });

        // Gambar skeleton kerangka tubuh di canvas
        if (window.drawConnectors && window.POSE_CONNECTIONS) {
          window.drawConnectors(ctx, results.poseLandmarks, window.POSE_CONNECTIONS, {
            color: isBowing ? '#f43f5e' : '#10b981',
            lineWidth: 3,
          });
        }
        if (window.drawLandmarks) {
          window.drawLandmarks(ctx, results.poseLandmarks, {
            color: '#38bdf8',
            lineWidth: 1,
            radius: 3,
          });
        }
      }
    }

    ctx.restore();
  };

  // --- C. LOGIKA KEPUTUSAN GABUNGAN (HARDWARE + KAMERA AI) ---
  const getCombinedStatus = () => {
    const isIotBahaya = (telemetry.distance > 0 && telemetry.distance < 15) || telemetry.pitch > 25.0;
    const isIotWaspada = (telemetry.distance >= 15 && telemetry.distance <= 45) || (telemetry.pitch > 10.0 && telemetry.pitch <= 25.0);
    const isCvBahaya = cvPosture.status === 'BAHAYA';

    if (isIotBahaya || isCvBahaya) return 'BAHAYA';
    if (isIotWaspada) return 'WASPADA';
    if (telemetry.distance > 45 && telemetry.pitch <= 10.0 && cvPosture.status === 'AMAN') return 'AMAN';
    return telemetry.status || 'STANDBY';
  };

  const combinedStatus = getCombinedStatus();

  const getStatusBadge = (status) => {
    switch (status) {
      case 'BAHAYA':
        return 'bg-rose-600 text-white border-rose-500 animate-pulse';
      case 'WASPADA':
        return 'bg-amber-400 text-slate-950 border-amber-500';
      case 'AMAN':
        return 'bg-emerald-500 text-white border-emerald-400';
      default:
        return 'bg-slate-700 text-slate-300 border-slate-600';
    }
  };

  return (
    <main className="min-h-screen bg-slate-950 text-white p-4 md:p-8 font-sans">
      <div className="max-w-6xl mx-auto space-y-6">

        {/* Header Dashboard */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-6">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-3xl font-extrabold tracking-tight text-cyan-400">
                TEGAR Dashboard
              </h1>
              <span className="bg-cyan-500/10 text-cyan-400 text-xs px-2.5 py-1 rounded-full border border-cyan-500/20 font-mono">
                v2.0 AI + IoT
              </span>
            </div>
            <p className="text-slate-400 text-sm mt-1">
              Teknologi Ergonomi Anti Rungkuk — Multi-Modal Telemetry
            </p>
          </div>

          {/* Badges Status Koneksi */}
          <div className="flex flex-wrap items-center gap-3">
            {/* WebSocket Status */}
            <div className="flex items-center gap-2 bg-slate-900 px-3.5 py-1.5 rounded-full border border-slate-800 text-xs">
              <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-emerald-400 animate-ping' : 'bg-rose-500'}`} />
              <span className={isConnected ? 'text-emerald-400 font-medium' : 'text-rose-400 font-medium'}>
                {isConnected ? 'IoT Server Connected' : 'IoT Disconnected'}
              </span>
            </div>

            {/* Camera Status */}
            <div className="flex items-center gap-2 bg-slate-900 px-3.5 py-1.5 rounded-full border border-slate-800 text-xs">
              <span className={`w-2 h-2 rounded-full ${isCameraActive ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'}`} />
              <span className={isCameraActive ? 'text-emerald-400 font-medium' : 'text-amber-400 font-medium'}>
                {isCameraActive ? 'Camera AI Active' : 'Loading Camera...'}
              </span>
            </div>
          </div>
        </div>

        {/* Status Postur Duduk Gabungan (Hasil Evaluasi AI + Hardware) */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 text-center shadow-2xl backdrop-blur">
          <p className="text-slate-400 text-xs uppercase tracking-widest font-semibold mb-3">
            Status Postur Duduk (Multi-Modal Decision)
          </p>
          <div className={`inline-block text-2xl md:text-4xl font-black px-10 py-3.5 rounded-2xl border shadow-xl ${getStatusBadge(combinedStatus)}`}>
            {combinedStatus}
          </div>
        </div>

        {/* Grid 2 Kolom: AI Camera Feed & Metric Telemetry */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

          {/* Kolom Kiri: AI Pose Camera Feed (7 cols) */}
          <div className="lg:col-span-7 bg-slate-900/80 border border-slate-800 rounded-2xl p-5 shadow-xl flex flex-col justify-between">
            <div className="flex justify-between items-center mb-3">
              <h2 className="text-sm font-bold text-slate-300 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-cyan-400"></span>
                Visual Posture Tracking (MediaPipe AI)
              </h2>
              <span className={`text-xs px-2.5 py-1 rounded font-bold ${cvPosture.status === 'BAHAYA' ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30' : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'}`}>
                AI Status: {cvPosture.status}
              </span>
            </div>

            {/* Video + Canvas Skeleton Overlay */}
            <div className="relative w-full aspect-video bg-slate-950 rounded-xl overflow-hidden border border-slate-800 flex items-center justify-center">
              <video ref={videoRef} className="hidden" autoPlay playsInline muted />
              <canvas ref={canvasRef} className="w-full h-full object-cover transform -scale-x-100" />
            </div>

            <p className="text-xs text-slate-500 mt-3 text-center">
              Kamera mendeteksi posisi leher dan tulang bahu secara real-time.
            </p>
          </div>

          {/* Kolom Kanan: Telemetri Hardware IoT (5 cols) */}
          <div className="lg:col-span-5 space-y-6">

            {/* Kartu Jarak Ultrasonik */}
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl hover:border-slate-700 transition-all">
              <div className="flex justify-between items-center mb-3">
                <span className="text-slate-400 text-sm font-medium">Jarak Kepala ke Meja</span>
                <span className="text-xs bg-cyan-950 text-cyan-400 border border-cyan-800/60 px-2.5 py-1 rounded-md font-mono">
                  HC-SR04
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-5xl font-black text-white tracking-tight">
                  {telemetry.distance}
                </span>
                <span className="text-lg text-slate-400 font-bold">cm</span>
              </div>
              <p className="text-xs text-slate-500 mt-4">
                Batas Aman: &gt; 45 cm | Bahaya: &lt; 15 cm
              </p>
            </div>

            {/* Kartu Sudut Pitch MPU-6050 */}
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl hover:border-slate-700 transition-all">
              <div className="flex justify-between items-center mb-3">
                <span className="text-slate-400 text-sm font-medium">Sudut Kemiringan (Pitch)</span>
                <span className="text-xs bg-purple-950 text-purple-400 border border-purple-800/60 px-2.5 py-1 rounded-md font-mono">
                  MPU-6050
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-5xl font-black text-white tracking-tight">
                  {telemetry.pitch}
                </span>
                <span className="text-lg text-slate-400 font-bold">° (derajat)</span>
              </div>
              <p className="text-xs text-slate-500 mt-4">
                Batas Tegak: &le; 10° | Menunduk Berat: &gt; 25°
              </p>
            </div>

          </div>

        </div>

      </div>
    </main>
  );
}