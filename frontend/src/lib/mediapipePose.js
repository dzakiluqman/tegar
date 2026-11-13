/**
 * ============================================================================
 * TEGAR Client-Side MediaPipe Pose Landmarker & Posture Engine
 * ============================================================================
 * Enables real-time AI skeleton tracking and posture analysis directly inside
 * the user's browser via webcam (PnP Native Mode) without needing a Python
 * backend or an external mobile hotspot.
 * 
 * Biomechanical Model:
 *   - Cervical Forward Tilt Angle: atan2(dx, dy) between head center and mid-shoulder.
 *   - Slouch / Thoracic Kyphosis: Vertical elevation ratio vs shoulder span.
 *   - Zero-Footprint CDN Injection: Dynamically loads MediaPipe Pose wasm/js.
 * ============================================================================
 */

let isScriptLoading = false;
let isScriptLoaded = false;
const loadListeners = [];

/**
 * Dynamically loads MediaPipe Pose scripts from jsDelivr CDN
 */
export function loadMediaPipePoseScripts() {
  if (typeof window === 'undefined') return Promise.reject(new Error('Browser environment required.'));
  if (window.Pose) return Promise.resolve();
  if (isScriptLoaded) return Promise.resolve();

  if (isScriptLoading) {
    return new Promise((resolve, reject) => {
      loadListeners.push({ resolve, reject });
    });
  }

  isScriptLoading = true;

  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/@mediapipe/pose/pose.js';
    script.crossOrigin = 'anonymous';
    script.async = true;

    script.onload = () => {
      isScriptLoading = false;
      isScriptLoaded = true;
      resolve();
      loadListeners.forEach((l) => l.resolve());
      loadListeners.length = 0;
    };

    script.onerror = (err) => {
      isScriptLoading = false;
      reject(err);
      loadListeners.forEach((l) => l.reject(err));
      loadListeners.length = 0;
    };

    document.head.appendChild(script);
  });
}

/**
 * Upper-body anatomical bone connectivity graph (COCO / MediaPipe Pose topology)
 */
export const UPPER_BODY_CONNECTIONS = [
  [11, 12], // Left shoulder to Right shoulder
  [11, 13], // Left shoulder to Left elbow
  [13, 15], // Left elbow to Left wrist
  [12, 14], // Right shoulder to Right elbow
  [14, 16], // Right elbow to Right wrist
  [11, 23], // Left shoulder to Left hip
  [12, 24], // Right shoulder to Right hip
  [23, 24], // Left hip to Right hip
];

export const KEY_LANDMARK_INDICES = [0, 11, 12, 13, 14, 15, 16, 23, 24];

/**
 * Initializes and starts real-time MediaPipe Pose tracking on an HTMLVideoElement
 * rendering onto an HTMLCanvasElement overlay.
 * 
 * @param {HTMLVideoElement} videoElement
 * @param {HTMLCanvasElement} canvasElement
 * @param {Object} callbacks - { onMetrics, onFps, onError }
 * @returns {Function} stopTracking cleanup function
 */
export async function startClientPoseTracking(videoElement, canvasElement, callbacks = {}) {
  const { onMetrics, onFps, onError } = callbacks;

  try {
    await loadMediaPipePoseScripts();

    if (!window.Pose) {
      throw new Error('MediaPipe Pose failed to initialize in window scope.');
    }

    const pose = new window.Pose({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}`,
    });

    pose.setOptions({
      modelComplexity: 0, // Lite model for ultra-low latency & 30+ FPS in browser
      smoothLandmarks: true,
      enableSegmentation: false,
      smoothSegmentation: false,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });

    let isRunning = true;
    let isProcessingFrame = false;
    let animationFrameId = null;

    let frameCounter = 0;
    let lastFpsUpdate = performance.now();

    // On results callback from MediaPipe Pose WASM worker
    pose.onResults((results) => {
      if (!isRunning || !canvasElement || !videoElement) return;

      const width = videoElement.videoWidth || 640;
      const height = videoElement.videoHeight || 480;

      if (canvasElement.width !== width || canvasElement.height !== height) {
        canvasElement.width = width;
        canvasElement.height = height;
      }

      const ctx = canvasElement.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, width, height);

      // Measure client-side inference FPS
      frameCounter++;
      const now = performance.now();
      if (now - lastFpsUpdate >= 1000) {
        const calculatedFps = Math.round((frameCounter * 1000) / (now - lastFpsUpdate));
        if (onFps) onFps(calculatedFps);
        frameCounter = 0;
        lastFpsUpdate = now;
      }

      if (results.poseLandmarks && results.poseLandmarks.length > 24) {
        const lm = results.poseLandmarks;

        const nose = lm[0];
        const leftEar = lm[7];
        const rightEar = lm[8];
        const lSh = lm[11];
        const rSh = lm[12];

        // Head position
        let headX = nose.x;
        let headY = nose.y;
        if (leftEar && rightEar && (leftEar.visibility || 1) > 0.4 && (rightEar.visibility || 1) > 0.4) {
          headX = (leftEar.x + rightEar.x) / 2.0;
          headY = (leftEar.y + rightEar.y) / 2.0;
        }

        const midShX = (lSh.x + rSh.x) / 2.0;
        const midShY = (lSh.y + rSh.y) / 2.0;

        // 1. Cervical Neck Forward Tilt Angle (from vertical)
        const dx = Math.abs(headX - midShX) * width;
        const dy = Math.max(1.0, Math.abs(midShY - headY) * height);
        const rawNeckAngle = Math.atan2(dx, dy) * (180.0 / Math.PI);
        const neckAngle = Math.round(Math.min(50.0, rawNeckAngle) * 10) / 10;

        // 2. Shoulder Span & Slouching Kyphosis Ratio
        const shoulderSpan = Math.hypot((rSh.x - lSh.x) * width, (rSh.y - lSh.y) * height);
        const vertElevation = (midShY - nose.y) * height;
        const slouchRatio = Math.round((vertElevation / Math.max(10, shoulderSpan)) * 100) / 100;

        // Posture status logic (matching TEGAR biomedical standard)
        let isSlouching = false;
        let slouchLabel = 'UPRIGHT';
        let status = 'SAFE';

        if (slouchRatio < 0.38 || neckAngle > 23.0) {
          isSlouching = true;
          slouchLabel = 'SLOUCHING';
          status = 'DANGER';
        } else if (slouchRatio < 0.46 || neckAngle > 16.0) {
          slouchLabel = 'MILD SLOUCH';
          status = 'WARNING';
        } else {
          slouchLabel = 'UPRIGHT';
          status = 'SAFE';
        }

        // Draw Anatomical Bones (#9764E9 Brand Purple)
        ctx.save();
        ctx.strokeStyle = '#9764E9';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.shadowColor = 'rgba(151, 100, 233, 0.7)';
        ctx.shadowBlur = 8;

        for (const [i, j] of UPPER_BODY_CONNECTIONS) {
          const p1 = lm[i];
          const p2 = lm[j];
          if (p1 && p2 && (p1.visibility || 1) > 0.4 && (p2.visibility || 1) > 0.4) {
            ctx.beginPath();
            ctx.moveTo(p1.x * width, p1.y * height);
            ctx.lineTo(p2.x * width, p2.y * height);
            ctx.stroke();
          }
        }
        ctx.restore();

        // Draw Cervical Neck Line (Head Center -> Mid Shoulder) in Cyan
        ctx.save();
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([4, 4]);
        ctx.shadowColor = 'rgba(34, 211, 238, 0.8)';
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.moveTo(headX * width, headY * height);
        ctx.lineTo(midShX * width, midShY * height);
        ctx.stroke();
        ctx.restore();

        // Draw Joint Landmarks
        const statusColor = status === 'SAFE' ? '#10b981' : (status === 'WARNING' ? '#f59e0b' : '#ef4444');
        ctx.save();
        for (const idx of KEY_LANDMARK_INDICES) {
          const pt = lm[idx];
          if (pt && (pt.visibility || 1) > 0.4) {
            ctx.fillStyle = statusColor;
            ctx.shadowColor = statusColor;
            ctx.shadowBlur = 10;
            ctx.beginPath();
            ctx.arc(pt.x * width, pt.y * height, 4.5, 0, 2 * Math.PI);
            ctx.fill();

            // White center inner dot
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(pt.x * width, pt.y * height, 2, 0, 2 * Math.PI);
            ctx.fill();
          }
        }
        ctx.restore();

        // Top Minimalist HUD Banner
        ctx.save();
        ctx.fillStyle = 'rgba(15, 13, 22, 0.8)';
        ctx.strokeStyle = 'rgba(151, 100, 233, 0.3)';
        ctx.lineWidth = 1;
        const bannerW = Math.min(width - 24, 380);
        const bannerH = 28;
        const bannerX = 12;
        const bannerY = 12;

        if (ctx.roundRect) {
          ctx.beginPath();
          ctx.roundRect(bannerX, bannerY, bannerW, bannerH, 8);
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.fillRect(bannerX, bannerY, bannerW, bannerH);
        }

        ctx.font = '600 11px Inter, system-ui, sans-serif';
        ctx.fillStyle = '#f8fafc';
        ctx.textBaseline = 'middle';
        ctx.fillText(`TEGAR AI  |  NECK: ${neckAngle.toFixed(1)}°  |  ${status}  |  ${slouchLabel}`, bannerX + 12, bannerY + bannerH / 2);

        // Status indicator circle on top right of HUD
        ctx.fillStyle = statusColor;
        ctx.shadowColor = statusColor;
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.arc(bannerX + bannerW - 14, bannerY + bannerH / 2, 4, 0, 2 * Math.PI);
        ctx.fill();
        ctx.restore();

        // Warning Alert Banner on Hunching
        if (isSlouching) {
          ctx.save();
          const alertW = Math.min(width - 40, 320);
          const alertH = 32;
          const alertX = (width - alertW) / 2;
          const alertY = height - 42;

          ctx.fillStyle = 'rgba(220, 38, 38, 0.88)';
          ctx.strokeStyle = 'rgba(254, 202, 202, 0.5)';
          ctx.lineWidth = 1.5;
          ctx.shadowColor = 'rgba(239, 68, 68, 0.6)';
          ctx.shadowBlur = 12;

          if (ctx.roundRect) {
            ctx.beginPath();
            ctx.roundRect(alertX, alertY, alertW, alertH, 8);
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.fillRect(alertX, alertY, alertW, alertH);
          }

          ctx.font = 'bold 11px Inter, system-ui, sans-serif';
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('⚠️ WARNING: SLOUCHING DETECTED! SIT UPRIGHT', width / 2, alertY + alertH / 2);
          ctx.restore();
        }

        if (onMetrics) {
          onMetrics({
            personDetected: true,
            neckAngle,
            slouchRatio,
            isSlouching,
            slouchLabel,
            status,
          });
        }
      } else {
        if (onMetrics) {
          onMetrics({
            personDetected: false,
            neckAngle: null,
            slouchRatio: null,
            isSlouching: false,
            slouchLabel: 'NO PERSON',
            status: 'STANDBY',
          });
        }
      }
    });

    // RequestAnimationFrame processing loop
    const processFrame = async () => {
      if (!isRunning) return;

      if (
        videoElement &&
        videoElement.readyState >= 2 && // HAVE_CURRENT_DATA
        !videoElement.paused &&
        !isProcessingFrame
      ) {
        isProcessingFrame = true;
        try {
          await pose.send({ image: videoElement });
        } catch {
          // Frame dropped or busy, continue loop
        } finally {
          isProcessingFrame = false;
        }
      }

      if (isRunning) {
        animationFrameId = requestAnimationFrame(processFrame);
      }
    };

    animationFrameId = requestAnimationFrame(processFrame);

    // Return cleanup callback
    return () => {
      isRunning = false;
      if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
      }
      try {
        pose.close();
      } catch {}
      if (canvasElement) {
        const ctx = canvasElement.getContext('2d');
        if (ctx) ctx.clearRect(0, 0, canvasElement.width, canvasElement.height);
      }
    };
  } catch (err) {
    console.error('startClientPoseTracking error:', err);
    if (onError) onError(err);
    throw err;
  }
}

