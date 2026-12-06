"""
TEGAR IoT - Real-Time Vision Pipeline & MediaPipe Pose Estimation
=================================================================
Tri-Threaded Decoupled Vision Architecture:
  - Thread 1 (Capture Worker): Zero-lag MJPEG ingestion from ESP32-S3-CAM.
    Flushes buffer to keep latency at 0ms and saves raw JPEG bytes.
  - Thread 2 (Inference Worker): Asynchronous MediaPipe Pose Landmarker running
    at ~7 Hz on CPU with XNNPACK. Updates cached landmarks and ergonomic metrics
    (neck angle, shoulder slope, slouching detection).
  - Thread 3 (Render Worker): High-speed OpenCV compositor running at full 25-30 FPS.
    Blits cached skeleton bones, cervical line, and HUD overlay onto raw frames.
  - Generator: Yields smooth 25-30 FPS MJPEG streams (annotated or pure raw pass-through).
"""

import os
import time
import math
import logging
import threading
import urllib.request
from typing import Dict, Any, Optional, Generator

logger = logging.getLogger("tegar_vision")

# Conditional OpenCV & MediaPipe imports
try:
    import cv2
    import numpy as np
    HAS_OPENCV = True
except ImportError:
    cv2 = None
    np = None
    HAS_OPENCV = False

try:
    import mediapipe as mp
    from mediapipe.tasks import python as mp_python
    from mediapipe.tasks.python import vision as mp_vision
    HAS_MEDIAPIPE = True
except ImportError:
    mp = None
    mp_python = None
    mp_vision = None
    HAS_MEDIAPIPE = False

MODEL_PATH = os.path.join(os.path.dirname(__file__), "pose_landmarker_lite.task")


class VisionPipeline:
    """
    Decoupled Tri-Threaded Vision Engine for ESP32-S3-CAM and MediaPipe Pose.
    """
    def __init__(self, default_url: str = ""):
        self.stream_url = default_url
        self.is_running = False

        self._capture_thread: Optional[threading.Thread] = None
        self._inference_thread: Optional[threading.Thread] = None
        self._render_thread: Optional[threading.Thread] = None
        self._frame_event = threading.Event()

        # Shared frame buffers protected by lock
        self._lock = threading.Lock()
        self.latest_raw_frame: Optional[Any] = None
        self.last_raw_jpeg: Optional[bytes] = None
        self.last_annotated_jpeg: Optional[bytes] = None
        self.cached_landmarks = None
        self._force_reconnect: bool = False
        self._frame_seq: int = 0
        self._active_stream_clients: int = 0

        self.latest_metrics: Dict[str, Any] = {
            "person_detected": False,
            "neck_angle": None,
            "shoulder_slope": None,
            "slouch_ratio": None,
            "is_slouching": False,
            "slouch_label": "TEGAP",
            "visual_status": "STANDBY",
            "ai_fps": 0.0,
            "timestamp": round(time.time() * 1000, 2),
            "stream_connected": False,
            "stream_url": self.stream_url
        }

        # MediaPipe Pose Landmarker
        self.landmarker = None
        if HAS_MEDIAPIPE and os.path.exists(MODEL_PATH):
            try:
                base_options = mp_python.BaseOptions(model_asset_path=MODEL_PATH)
                options = mp_vision.PoseLandmarkerOptions(
                    base_options=base_options,
                    running_mode=mp_vision.RunningMode.IMAGE,
                    min_pose_detection_confidence=0.5,
                    min_pose_presence_confidence=0.5,
                    min_tracking_confidence=0.5,
                    num_poses=1
                )
                self.landmarker = mp_vision.PoseLandmarker.create_from_options(options)
                logger.info("✨ [VISION] MediaPipe PoseLandmarker initialized with XNNPACK CPU acceleration.")
            except Exception as e:
                logger.warning(f"⚠️ [VISION] MediaPipe initialization notice: {e}")

    def update_stream_url(self, new_url: str):
        """Updates target camera stream URL dynamically when ESP32-S3 reports new reachable IP."""
        if not new_url or "192.168.4.1" in new_url:
            return
        if new_url != self.stream_url:
            logger.info(f"🔄 [VISION] Camera stream URL updated: {self.stream_url} -> {new_url}")
            self.stream_url = new_url
            self._force_reconnect = True
            with self._lock:
                self.latest_metrics["stream_url"] = new_url

    def start(self):
        """Starts background decoupled capture, inference, and render threads."""
        if self.is_running:
            return
        self.is_running = True
        self._capture_thread = threading.Thread(
            target=self._capture_worker,
            daemon=True,
            name="tegar_cam_capture"
        )
        self._inference_thread = threading.Thread(
            target=self._inference_worker,
            daemon=True,
            name="tegar_pose_inference"
        )
        self._render_thread = threading.Thread(
            target=self._render_worker,
            daemon=True,
            name="tegar_annotated_render"
        )
        self._capture_thread.start()
        self._inference_thread.start()
        self._render_thread.start()
        logger.info("🚀 [VISION] Tri-threaded decoupled vision pipeline started (25-30 FPS render, ~7 Hz AI).")

    def stop(self):
        """Stops background threads cleanly."""
        self.is_running = False
        self._frame_event.set()
        for t in (self._capture_thread, self._inference_thread, self._render_thread):
            if t and t.is_alive():
                t.join(timeout=1.0)
        logger.info("🛑 [VISION] Vision pipeline stopped.")

    # -------------------------------------------------------------------------
    # Worker 1: High-Speed Ingestion & Zero-Lag Buffer Flush
    # -------------------------------------------------------------------------
    def _capture_worker(self):
        """Continuously pulls MJPEG from ESP32-S3 and maintains ONLY the latest frame."""
        if not HAS_OPENCV:
            logger.warning("⚠️ [VISION] OpenCV not available, capture worker halted.")
            return

        while self.is_running:
            stream_obj = None
            active_url = self.stream_url
            try:
                if not active_url or "192.168.4.1" in active_url:
                    time.sleep(0.5)
                    continue

                req = urllib.request.Request(
                    active_url,
                    headers={"User-Agent": "TEGAR-Vision/2.3"}
                )
                stream_obj = urllib.request.urlopen(req, timeout=8.0)
                try:
                    if hasattr(stream_obj, "fp") and hasattr(stream_obj.fp, "raw") and hasattr(stream_obj.fp.raw, "_sock"):
                        stream_obj.fp.raw._sock.settimeout(8.0)
                except Exception:
                    pass

                with self._lock:
                    self.latest_metrics["stream_connected"] = True
                logger.info(f"✨ [VISION] Connected to camera stream: {active_url}")

                stream_bytes = b""
                while self.is_running:
                    if self.stream_url != active_url or self._force_reconnect:
                        self._force_reconnect = False
                        logger.info(f"🔄 [VISION] Reconnecting stream to {self.stream_url}...")
                        break

                    chunk = stream_obj.fp.read1(4096) if (hasattr(stream_obj, "fp") and hasattr(stream_obj.fp, "read1")) else stream_obj.read(1024)
                    if not chunk:
                        logger.debug("Camera stream ended by host.")
                        break
                    stream_bytes += chunk

                    # Fast JPEG boundary extraction (Discards stale frames to avoid lag backlog)
                    latest_jpg = None
                    while True:
                        a = stream_bytes.find(b"\xff\xd8")
                        if a == -1:
                            stream_bytes = b""
                            break
                        b = stream_bytes.find(b"\xff\xd9", a + 2)
                        if b == -1:
                            # Incomplete frame; keep from 'a' onwards for next chunk
                            stream_bytes = stream_bytes[a:]
                            break
                        latest_jpg = stream_bytes[a:b+2]
                        stream_bytes = stream_bytes[b+2:]

                    if latest_jpg is not None:
                        # Decode only the newest complete frame
                        frame = cv2.imdecode(np.frombuffer(latest_jpg, dtype=np.uint8), cv2.IMREAD_COLOR)
                        if frame is not None:
                            with self._lock:
                                self.latest_raw_frame = frame
                                self.last_raw_jpeg = latest_jpg
                                self._frame_seq += 1
                            self._frame_event.set()

            except Exception as http_err:
                with self._lock:
                    self.latest_metrics["stream_connected"] = False
                logger.warning(f"⚠️ [VISION] HTTP stream glitch: {http_err}. Retrying connection...")
                time.sleep(0.5)
            finally:
                if stream_obj:
                    try:
                        stream_obj.close()
                    except Exception:
                        pass

    # -------------------------------------------------------------------------
    # Worker 2: Asynchronous MediaPipe Pose Inference (~7 Hz on CPU)
    # -------------------------------------------------------------------------
    def _inference_worker(self):
        """Asynchronously extracts pose landmarks at ~7 Hz without blocking video rendering."""
        last_inferred_seq = -1
        while self.is_running:
            time.sleep(0.12) # ~7 Hz inference interval: lightweight on CPU!

            if not self.landmarker or not HAS_OPENCV:
                continue

            with self._lock:
                if self.latest_raw_frame is None or self._frame_seq == last_inferred_seq:
                    frame_to_detect = None
                else:
                    frame_to_detect = self.latest_raw_frame.copy()
                    last_inferred_seq = self._frame_seq

            if frame_to_detect is None:
                continue

            try:
                rgb_frame = cv2.cvtColor(frame_to_detect, cv2.COLOR_BGR2RGB)
                mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_frame)
                result = self.landmarker.detect(mp_image)

                if result and result.pose_landmarks and len(result.pose_landmarks) > 0:
                    landmarks = result.pose_landmarks[0]

                    # Key anatomical points for ergonomics
                    nose = landmarks[0]
                    left_ear = landmarks[7]
                    right_ear = landmarks[8]
                    left_shoulder = landmarks[11]
                    right_shoulder = landmarks[12]

                    # Midpoint of ears (head center)
                    head_x = (left_ear.x + right_ear.x) / 2.0
                    head_y = (left_ear.y + right_ear.y) / 2.0

                    # Midpoint of shoulders (upper spine center)
                    mid_sh_x = (left_shoulder.x + right_shoulder.x) / 2.0
                    mid_sh_y = (left_shoulder.y + right_shoulder.y) / 2.0

                    # 1. Cervical Neck Forward Tilt Angle (degrees from vertical)
                    dx = abs(head_x - mid_sh_x)
                    dy = max(0.001, abs(mid_sh_y - head_y))
                    raw_neck = math.degrees(math.atan2(dx, dy))
                    neck_angle = round(min(50.0, raw_neck), 1)

                    # 2. Shoulder Slope / Lateral Asymmetry
                    sh_dx = max(0.001, abs(right_shoulder.x - left_shoulder.x))
                    sh_dy = abs(right_shoulder.y - left_shoulder.y)
                    raw_sh = math.degrees(math.atan2(sh_dy, sh_dx))
                    shoulder_slope = round(min(30.0, raw_sh), 1)

                    # 3. Slouch & Thoracic Kyphosis Analysis ("Membungkuk")
                    shoulder_span = math.sqrt((right_shoulder.x - left_shoulder.x)**2 + (right_shoulder.y - left_shoulder.y)**2)
                    vert_elevation = mid_sh_y - nose.y
                    slouch_ratio = round(vert_elevation / max(0.05, shoulder_span), 2)

                    if slouch_ratio < 0.38 or neck_angle > 23.0:
                        is_slouching = True
                        slouch_label = "MEMBUNGKUK"
                    elif slouch_ratio < 0.46 or neck_angle > 16.0:
                        is_slouching = False
                        slouch_label = "CENDERUNG BUNGKUK"
                    else:
                        is_slouching = False
                        slouch_label = "TEGAP"

                    if is_slouching or neck_angle > 25.0 or shoulder_slope > 14.0:
                        vis_status = "BAHAYA"
                    elif slouch_label == "CENDERUNG BUNGKUK" or neck_angle > 12.0 or shoulder_slope > 7.0:
                        vis_status = "WASPADA"
                    else:
                        vis_status = "AMAN"

                    with self._lock:
                        self.cached_landmarks = {
                            "landmarks": landmarks,
                            "head_x": head_x,
                            "head_y": head_y,
                            "mid_sh_x": mid_sh_x,
                            "mid_sh_y": mid_sh_y,
                            "neck_angle": neck_angle,
                            "shoulder_slope": shoulder_slope,
                            "slouch_ratio": slouch_ratio,
                            "is_slouching": is_slouching,
                            "slouch_label": slouch_label,
                            "vis_status": vis_status,
                            "person_detected": True
                        }
                        self.latest_metrics.update({
                            "person_detected": True,
                            "neck_angle": neck_angle,
                            "shoulder_slope": shoulder_slope,
                            "slouch_ratio": slouch_ratio,
                            "is_slouching": is_slouching,
                            "slouch_label": slouch_label,
                            "visual_status": vis_status,
                            "timestamp": round(time.time() * 1000, 2)
                        })
                else:
                    with self._lock:
                        self.cached_landmarks = None
                        self.latest_metrics.update({
                            "person_detected": False,
                            "neck_angle": None,
                            "shoulder_slope": None,
                            "slouch_ratio": None,
                            "is_slouching": False,
                            "slouch_label": "TEGAP",
                            "visual_status": "STANDBY",
                            "timestamp": round(time.time() * 1000, 2)
                        })
            except Exception as e:
                logger.debug(f"Pose inference note: {e}")

    # -------------------------------------------------------------------------
    # Worker 3: High-Speed Visual Compositor (25-30 FPS Render Loop)
    # -------------------------------------------------------------------------
    def _render_worker(self):
        """Blits cached landmarks onto raw frames at high framerate (25-30 FPS)."""
        if not HAS_OPENCV:
            return

        # Colors (BGR for OpenCV):
        COLOR_BONE = (233, 100, 151)    # Brand Purple (#9764E9)
        COLOR_GREEN = (118, 230, 0)     # AMAN
        COLOR_YELLOW = (0, 190, 255)    # WASPADA
        COLOR_RED = (60, 60, 255)       # BAHAYA
        COLOR_CYAN = (255, 220, 0)      # Cervical angle line

        frame_count = 0
        fps_timer = time.time()
        measured_fps = 25.0

        while self.is_running:
            start_t = time.time()

            with self._lock:
                has_viewers = self._active_stream_clients > 0
                raw_frame = self.latest_raw_frame if has_viewers else None
                pose_info = dict(self.cached_landmarks) if (has_viewers and self.cached_landmarks) else None

            if not has_viewers:
                time.sleep(0.1)
                continue

            if raw_frame is None:
                self._frame_event.wait(timeout=0.05)
                self._frame_event.clear()
                continue

            frame = raw_frame.copy()
            h, w = frame.shape[:2]

            frame_count += 1
            now = time.time()
            if now - fps_timer >= 1.0:
                measured_fps = round(frame_count / (now - fps_timer), 1)
                frame_count = 0
                fps_timer = now
                with self._lock:
                    self.latest_metrics["ai_fps"] = measured_fps

            if pose_info and pose_info.get("person_detected"):
                landmarks = pose_info["landmarks"]
                vis_status = pose_info.get("vis_status", "AMAN")
                slouch_label = pose_info.get("slouch_label", "TEGAP")
                neck_angle = pose_info.get("neck_angle")
                is_slouching = pose_info.get("is_slouching", False)

                joint_color = COLOR_GREEN if vis_status == "AMAN" else (COLOR_YELLOW if vis_status == "WASPADA" else COLOR_RED)

                # Draw anatomical upper-body bones (#9764E9 Brand Purple)
                for conn in mp_vision.PoseLandmarksConnections.POSE_LANDMARKS:
                    if conn.start <= 24 and conn.end <= 24:
                        p1 = landmarks[conn.start]
                        p2 = landmarks[conn.end]
                        pt1 = (int(p1.x * w), int(p1.y * h))
                        pt2 = (int(p2.x * w), int(p2.y * h))
                        cv2.line(frame, pt1, pt2, COLOR_BONE, 2, cv2.LINE_AA)

                # Draw cervical neck line (Head center to Shoulder midpoint)
                head_pt = (int(pose_info["head_x"] * w), int(pose_info["head_y"] * h))
                sh_pt = (int(pose_info["mid_sh_x"] * w), int(pose_info["mid_sh_y"] * h))
                cv2.line(frame, head_pt, sh_pt, COLOR_CYAN, 2, cv2.LINE_AA)

                # Draw landmark circles
                for idx in range(min(25, len(landmarks))):
                    lm = landmarks[idx]
                    pt = (int(lm.x * w), int(lm.y * h))
                    cv2.circle(frame, pt, 4, joint_color, -1, cv2.LINE_AA)
                    cv2.circle(frame, pt, 5, (255, 255, 255), 1, cv2.LINE_AA)

                # Top HUD Bar Overlay
                overlay = frame.copy()
                cv2.rectangle(overlay, (0, 0), (w, 26), (15, 13, 9), -1)
                cv2.addWeighted(overlay, 0.75, frame, 0.25, 0, frame)

                status_color = COLOR_GREEN if vis_status == "AMAN" else (COLOR_YELLOW if vis_status == "WASPADA" else COLOR_RED)
                hud_text = f"TEGAR AI | NECK: {neck_angle if neck_angle is not None else '--'} DEG | {vis_status} | {slouch_label}"
                cv2.putText(frame, hud_text, (8, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.38, (255, 255, 255), 1, cv2.LINE_AA)
                cv2.circle(frame, (w - 14, 13), 5, status_color, -1, cv2.LINE_AA)

                # Prominent On-Screen Slouch Alert if User is Hunching ("Membungkuk")
                if is_slouching:
                    alert_overlay = frame.copy()
                    cv2.rectangle(alert_overlay, (int(w * 0.15), h - 34), (int(w * 0.85), h - 8), (20, 20, 200), -1)
                    cv2.addWeighted(alert_overlay, 0.85, frame, 0.15, 0, frame)
                    cv2.putText(frame, "PERINGATAN: TUBUH MEMBUNGKUK!", (int(w * 0.18), h - 16),
                                cv2.FONT_HERSHEY_SIMPLEX, 0.44, (255, 255, 255), 1, cv2.LINE_AA)

            ret_enc, jpeg_buf = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 80])
            if ret_enc:
                annotated_bytes = jpeg_buf.tobytes()
                with self._lock:
                    self.last_annotated_jpeg = annotated_bytes

            # Pace render loop to ~28-30 FPS (33ms per frame)
            elapsed = time.time() - start_t
            sleep_time = max(0.005, 0.033 - elapsed)
            time.sleep(sleep_time)

    def get_metrics(self) -> Dict[str, Any]:
        """Returns thread-safe copy of latest vision metrics."""
        with self._lock:
            return dict(self.latest_metrics)

    def _generate_placeholder_jpeg(self, message: str = "Awaiting Camera Stream...") -> bytes:
        """Generates a clean dark-slate placeholder image to prevent browser broken icon."""
        if not HAS_OPENCV:
            return b""
        img = np.full((240, 320, 3), (22, 18, 16), dtype=np.uint8) # Dark slate #101216
        cv2.putText(img, "TEGAR AI VISION", (75, 105), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (233, 100, 151), 1, cv2.LINE_AA)
        cv2.putText(img, message, (65, 140), cv2.FONT_HERSHEY_SIMPLEX, 0.38, (160, 160, 160), 1, cv2.LINE_AA)
        ret, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 75])
        return buf.tobytes() if ret else b""

    def generate_mjpeg_stream(self, mode: str = "annotated") -> Generator[bytes, None, None]:
        """
        Yields multipart MJPEG chunks for browser display.
        mode: 'annotated' (with MediaPipe bones) or 'raw' (pure camera feed).
        """
        placeholder = self._generate_placeholder_jpeg()
        with self._lock:
            self._active_stream_clients += 1
        try:
            while self.is_running:
                with self._lock:
                    if mode == "raw" and self.last_raw_jpeg:
                        frame_bytes = self.last_raw_jpeg
                    else:
                        frame_bytes = self.last_annotated_jpeg

                payload = frame_bytes if frame_bytes else placeholder
                if payload:
                    yield (b"--frame\r\n"
                           b"Content-Type: image/jpeg\r\n\r\n" + payload + b"\r\n")
                time.sleep(0.033) # ~30 FPS delivery
        finally:
            with self._lock:
                self._active_stream_clients = max(0, self._active_stream_clients - 1)
