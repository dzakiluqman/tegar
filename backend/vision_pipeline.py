"""
TEGAR IoT - Real-Time Vision Pipeline & MediaPipe Pose Estimation
=================================================================
Decoupled Dual-Threaded Vision Engine:
  - Thread 1 (Capture Worker): Low-latency MJPEG ingestion directly from ESP32-S3-CAM.
    Discards stale frames to ensure true 0ms buffer backlog.
  - Thread 2 (Inference Worker): Google MediaPipe Pose Landmarker running on CPU
    with XNNPACK acceleration. Detects 33 3D anatomical landmarks and overlays
    ergonomic skeleton (Brand Purple #9764E9) + Neck & Shoulder Angle HUD.
  - Streaming: Yields smooth 25-30 FPS multipart MJPEG stream for web dashboard.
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
    Decoupled Dual-Threaded Vision Engine for ESP32-S3-CAM and MediaPipe Pose.
    """
    def __init__(self, default_url: str = ""):
        self.stream_url = default_url
        self.is_running = False

        self._capture_thread: Optional[threading.Thread] = None
        self._inference_thread: Optional[threading.Thread] = None
        self._frame_event = threading.Event()

        # Shared frame buffers protected by lock
        self._lock = threading.Lock()
        self.latest_raw_frame: Optional[Any] = None
        self.last_raw_jpeg: Optional[bytes] = None
        self.last_annotated_jpeg: Optional[bytes] = None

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
            with self._lock:
                self.latest_metrics["stream_url"] = new_url

    def start(self):
        """Starts background decoupled capture and inference threads."""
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
        self._capture_thread.start()
        self._inference_thread.start()
        logger.info("🚀 [VISION] Decoupled dual-threaded vision pipeline started.")

    def stop(self):
        """Stops background threads cleanly."""
        self.is_running = False
        self._frame_event.set()
        if self._capture_thread and self._capture_thread.is_alive():
            self._capture_thread.join(timeout=1.0)
        if self._inference_thread and self._inference_thread.is_alive():
            self._inference_thread.join(timeout=1.0)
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
                    raise ValueError("No reachable remote camera URL configured")

                req = urllib.request.Request(
                    active_url,
                    headers={"User-Agent": "TEGAR-Vision/2.2"}
                )
                stream_obj = urllib.request.urlopen(req, timeout=0.8)

                with self._lock:
                    self.latest_metrics["stream_connected"] = True
                logger.info(f"✨ [VISION] Connected to camera stream: {active_url}")

                stream_bytes = b""
                while self.is_running:
                    if self.stream_url != active_url:
                        logger.info(f"🔄 [VISION] URL changed to {self.stream_url}, reconnecting...")
                        break

                    chunk = stream_obj.read(4096)
                    if not chunk:
                        logger.debug("Camera stream ended by host.")
                        break
                    stream_bytes += chunk

                    # If socket accumulated data (e.g. inference delay), keep only latest JPEG
                    a = stream_bytes.rfind(b"\xff\xd8")
                    if a != -1:
                        b = stream_bytes.find(b"\xff\xd9", a)
                        if b != -1 and b > a:
                            jpg = stream_bytes[a:b+2]
                            stream_bytes = stream_bytes[b+2:]

                            # Discard overflow to prevent backlog
                            if len(stream_bytes) > 16384:
                                stream_bytes = b""

                            frame = cv2.imdecode(np.frombuffer(jpg, dtype=np.uint8), cv2.IMREAD_COLOR)
                            if frame is not None:
                                with self._lock:
                                    self.latest_raw_frame = frame
                                    self.last_raw_jpeg = jpg
                                self._frame_event.set()
            except Exception as http_err:
                # HTTP stream unavailable -> Fallback to OpenCV Local UVC / Webcam
                cap = None
                fallback_cap = None
                # Prioritize active cameras with valid lighting (skips pitch-black/covered lenses)
                for cam_idx in (1, 0, 2):
                    try:
                        temp_cap = cv2.VideoCapture(cam_idx, cv2.CAP_DSHOW if os.name == "nt" else cv2.CAP_ANY)
                        if temp_cap.isOpened():
                            ret, test_frame = temp_cap.read()
                            if ret and test_frame is not None:
                                mean_brightness = float(test_frame.mean())
                                if mean_brightness > 5.0:
                                    cap = temp_cap
                                    logger.info(f"✨ [VISION] Active illuminated camera attached on index {cam_idx} (brightness: {mean_brightness:.1f})")
                                    break
                                elif not fallback_cap:
                                    fallback_cap = temp_cap
                                    continue
                            temp_cap.release()
                    except Exception:
                        pass

                if not cap and fallback_cap:
                    cap = fallback_cap
                    logger.info("⚠️ [VISION] Using fallback camera index.")

                if cap and cap.isOpened():
                    with self._lock:
                        self.latest_metrics["stream_connected"] = True
                        self.latest_metrics["stream_url"] = "Local Camera"

                    last_http_probe = time.time()
                    while self.is_running:
                        ret, frame = cap.read()
                        if not ret or frame is None:
                            time.sleep(0.03)
                            continue

                        ret_enc, jpg_buf = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 80])
                        jpg = jpg_buf.tobytes() if ret_enc else None

                        with self._lock:
                            self.latest_raw_frame = frame
                            self.last_raw_jpeg = jpg
                        self._frame_event.set()

                        # Periodically probe if ESP32-CAM HTTP stream has come online
                        now_probe = time.time()
                        if now_probe - last_http_probe >= 6.0:
                            last_http_probe = now_probe
                            if self.stream_url and self.stream_url != "Local Camera" and "192.168.4.1" not in self.stream_url:
                                try:
                                    test_req = urllib.request.Request(self.stream_url, headers={"User-Agent": "TEGAR-Probe/1.0"})
                                    with urllib.request.urlopen(test_req, timeout=0.5) as probe_res:
                                        if probe_res.status == 200:
                                            logger.info(f"🔄 [VISION] ESP32-CAM stream discovered at {self.stream_url}, switching from local cam!")
                                            break
                                except Exception:
                                    pass

                        time.sleep(0.033) # ~30 FPS

                    cap.release()
                else:
                    with self._lock:
                        self.latest_metrics["stream_connected"] = False
                    time.sleep(1.0)
            finally:
                if stream_obj:
                    try:
                        stream_obj.close()
                    except Exception:
                        pass

    # -------------------------------------------------------------------------
    # Worker 2: MediaPipe Pose Inference & Ergonomic Skeleton Drawing
    # -------------------------------------------------------------------------
    def _inference_worker(self):
        """Processes latest raw frame, extracts pose landmarks, and draws skeleton."""
        if not HAS_OPENCV:
            return

        frame_count = 0
        fps_timer = time.time()
        current_fps = 0.0

        # Colors (BGR for OpenCV):
        # Brand Purple (#9764E9) -> B:233, G:100, R:151
        COLOR_BONE = (233, 100, 151)
        COLOR_GREEN = (118, 230, 0)    # AMAN
        COLOR_YELLOW = (0, 190, 255)   # WASPADA
        COLOR_RED = (60, 60, 255)      # BAHAYA
        COLOR_CYAN = (255, 220, 0)     # Cervical angle line

        while self.is_running:
            # Wait for capture worker to signal a new frame
            got_frame = self._frame_event.wait(timeout=0.1)
            self._frame_event.clear()

            with self._lock:
                raw_frame = self.latest_raw_frame

            if raw_frame is None:
                time.sleep(0.01)
                continue

            frame = raw_frame.copy()
            h, w = frame.shape[:2]

            now = time.time()
            frame_count += 1
            if now - fps_timer >= 1.0:
                current_fps = round(frame_count / (now - fps_timer), 1)
                frame_count = 0
                fps_timer = now

            person_found = False
            neck_angle = None
            shoulder_slope = None
            slouch_ratio = None
            is_slouching = False
            slouch_label = "TEGAP"
            vis_status = "AMAN"

            if self.landmarker:
                try:
                    rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                    mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_frame)
                    result = self.landmarker.detect(mp_image)

                    if result and result.pose_landmarks and len(result.pose_landmarks) > 0:
                        person_found = True
                        landmarks = result.pose_landmarks[0]

                        # Key anatomical points for ergonomics
                        nose = landmarks[0]
                        left_ear = landmarks[7]
                        right_ear = landmarks[8]
                        left_shoulder = landmarks[11]
                        right_shoulder = landmarks[12]

                        # Calculate midpoint of ears (head center)
                        head_x = (left_ear.x + right_ear.x) / 2.0
                        head_y = (left_ear.y + right_ear.y) / 2.0

                        # Calculate midpoint of shoulders (upper spine center)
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
                        # Normalized vertical elevation between nose and shoulder midpoint against shoulder span
                        shoulder_span = math.sqrt((right_shoulder.x - left_shoulder.x)**2 + (right_shoulder.y - left_shoulder.y)**2)
                        vert_elevation = mid_sh_y - nose.y
                        slouch_ratio = round(vert_elevation / max(0.05, shoulder_span), 2)

                        # Slouch detection thresholds:
                        # - Upright (Tegap): slouch_ratio >= 0.50, neck_angle <= 18°
                        # - Mild Slouch (Cenderung Bungkuk): slouch_ratio < 0.45 or neck_angle > 18°
                        # - Severe Slouch (Membungkuk): slouch_ratio < 0.38 or neck_angle > 23°
                        if slouch_ratio < 0.38 or neck_angle > 23.0:
                            is_slouching = True
                            slouch_label = "MEMBUNGKUK"
                        elif slouch_ratio < 0.46 or neck_angle > 16.0:
                            is_slouching = False
                            slouch_label = "CENDERUNG BUNGKUK"
                        else:
                            is_slouching = False
                            slouch_label = "TEGAP"

                        # Determine visual validation posture status (Ground Truth Validator)
                        if is_slouching or neck_angle > 25.0 or shoulder_slope > 14.0:
                            vis_status = "BAHAYA"
                        elif slouch_label == "CENDERUNG BUNGKUK" or neck_angle > 12.0 or shoulder_slope > 7.0:
                            vis_status = "WASPADA"
                        else:
                            vis_status = "AMAN"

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
                        head_pt = (int(head_x * w), int(head_y * h))
                        sh_pt = (int(mid_sh_x * w), int(mid_sh_y * h))
                        cv2.line(frame, head_pt, sh_pt, COLOR_CYAN, 2, cv2.LINE_AA)

                        # Draw landmark circles
                        for idx in range(min(25, len(landmarks))):
                            lm = landmarks[idx]
                            pt = (int(lm.x * w), int(lm.y * h))
                            cv2.circle(frame, pt, 4, joint_color, -1, cv2.LINE_AA)
                            cv2.circle(frame, pt, 5, (255, 255, 255), 1, cv2.LINE_AA)
                except Exception as det_err:
                    logger.debug(f"Pose detection note: {det_err}")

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
            annotated_bytes = jpeg_buf.tobytes() if ret_enc else None

            with self._lock:
                self.latest_metrics = {
                    "person_detected": person_found,
                    "neck_angle": neck_angle,
                    "shoulder_slope": shoulder_slope,
                    "slouch_ratio": slouch_ratio,
                    "is_slouching": is_slouching,
                    "slouch_label": slouch_label,
                    "visual_status": vis_status if person_found else "STANDBY",
                    "ai_fps": current_fps,
                    "timestamp": round(now * 1000, 2),
                    "stream_connected": True,
                    "stream_url": self.stream_url
                }
                if annotated_bytes:
                    self.last_annotated_jpeg = annotated_bytes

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
            time.sleep(0.035) # ~28 FPS
