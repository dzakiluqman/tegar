"""
TEGAR IoT - Real-Time Vision Pipeline & MediaPipe Pose Estimation
=================================================================
Connects to the ESP32-S3-CAM HTTP MJPEG stream (port 81 /stream).
Runs Google MediaPipe Pose to extract 33 3D anatomical landmarks.
Computes:
  - Cervical Neck Angle (Ear to Shoulder vector vs vertical)
  - Shoulder Slope Angle (Left vs Right shoulder height differential)
  - Slouching Ratio & Presence Detection
Outputs annotated frames and real-time telemetry metrics.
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
    Background worker that ingests HTTP MJPEG video from ESP32-S3-CAM
    and computes real-time MediaPipe Pose ergonomics metrics.
    """
    def __init__(self, stream_url: str = "http://192.168.137.84:81/stream"):
        self.stream_url = stream_url
        self.is_running = False
        self._thread: Optional[threading.Thread] = None

        self.latest_metrics: Dict[str, Any] = {
            "person_detected": False,
            "neck_angle": None,
            "shoulder_slope": None,
            "slouch_ratio": None,
            "visual_status": "STANDBY",
            "ai_fps": 0.0,
            "timestamp": round(time.time() * 1000, 2),
            "stream_connected": False
        }

        self.last_frame: Optional[bytes] = None
        self.last_annotated_jpeg: Optional[bytes] = None
        self._lock = threading.Lock()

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
                logger.info("✨ [VISION] Google MediaPipe PoseLandmarker initialized successfully.")
            except Exception as e:
                logger.warning(f"⚠️ [VISION] MediaPipe initialization notice: {e}")

    def update_stream_url(self, new_url: str):
        """Updates the target camera stream URL dynamically when ESP32-S3 connects."""
        if new_url and new_url != self.stream_url:
            logger.info(f"🔄 [VISION] Updating camera stream URL: {self.stream_url} -> {new_url}")
            self.stream_url = new_url

    def start(self):
        """Starts background vision capture thread."""
        if self.is_running:
            return
        self.is_running = True
        self._thread = threading.Thread(target=self._worker_loop, daemon=True, name="tegar_vision_worker")
        self._thread.start()
        logger.info("🚀 [VISION] Background MediaPipe vision worker started.")

    def stop(self):
        """Stops background vision capture thread."""
        self.is_running = False
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=1.5)
        logger.info("🛑 [VISION] MediaPipe vision worker stopped.")

    def _worker_loop(self):
        """Core frame grabber and pose calculation loop."""
        if not HAS_OPENCV:
            logger.warning("⚠️ [VISION] OpenCV not installed. Vision pipeline in passive mode.")
            return

        frame_count = 0
        fps_timer = time.time()
        current_fps = 0.0

        while self.is_running:
            stream_obj = None
            try:
                active_url = self.stream_url
                req = urllib.request.Request(active_url, headers={"User-Agent": "TegarVision/1.0"})
                stream_obj = urllib.request.urlopen(req, timeout=3.5)
                
                with self._lock:
                    self.latest_metrics["stream_connected"] = True
                logger.info(f"✨ [VISION] Connected to camera stream: {active_url}")

                stream_bytes = b""

                while self.is_running:
                    if self.stream_url != active_url:
                        logger.info(f"🔄 [VISION] Stream URL changed from {active_url} to {self.stream_url}, reconnecting...")
                        break

                    chunk = stream_obj.read(4096)
                    if not chunk:
                        logger.debug("Empty chunk received, stream closed by camera.")
                        break
                    stream_bytes += chunk

                    # Locate complete JPEG frame boundary
                    a = stream_bytes.find(b"\xff\xd8")
                    b = stream_bytes.find(b"\xff\xd9")
                    if a != -1 and b != -1 and b > a:
                        jpg = stream_bytes[a:b+2]
                        stream_bytes = stream_bytes[b+2:]
                        if len(stream_bytes) > 65536:
                            stream_bytes = b""

                        frame = cv2.imdecode(np.frombuffer(jpg, dtype=np.uint8), cv2.IMREAD_COLOR)
                        if frame is None:
                            continue

                        now = time.time()
                        frame_count += 1
                        if now - fps_timer >= 1.0:
                            current_fps = round(frame_count / (now - fps_timer), 1)
                            frame_count = 0
                            fps_timer = now

                        h, w = frame.shape[:2]
                        person_found = False
                        neck_angle = None
                        shoulder_slope = None
                        slouch_ratio = None
                        vis_status = "STANDBY"

                        if self.landmarker:
                            try:
                                rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                                mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_frame)
                                result = self.landmarker.detect(mp_image)

                                if result and result.pose_landmarks and len(result.pose_landmarks) > 0:
                                    person_found = True
                                    landmarks = result.pose_landmarks[0]

                                    nose = landmarks[0]
                                    left_ear = landmarks[7]
                                    right_ear = landmarks[8]
                                    left_shoulder = landmarks[11]
                                    right_shoulder = landmarks[12]

                                    ear_x = (left_ear.x + right_ear.x) / 2.0
                                    ear_y = (left_ear.y + right_ear.y) / 2.0
                                    sh_x = (left_shoulder.x + right_shoulder.x) / 2.0
                                    sh_y = (left_shoulder.y + right_shoulder.y) / 2.0

                                    dx = abs(ear_x - sh_x)
                                    dy = max(0.001, abs(sh_y - ear_y))
                                    raw_neck = math.degrees(math.atan2(dx, dy))
                                    neck_angle = round(min(45.0, raw_neck), 1)

                                    sh_dx = max(0.001, abs(right_shoulder.x - left_shoulder.x))
                                    sh_dy = abs(right_shoulder.y - left_shoulder.y)
                                    raw_sh = math.degrees(math.atan2(sh_dy, sh_dx))
                                    shoulder_slope = round(min(30.0, raw_sh), 1)

                                    slouch_ratio = round(sh_y - nose.y, 3)

                                    if neck_angle > 25.0 or shoulder_slope > 12.0:
                                        vis_status = "BAHAYA"
                                    elif neck_angle > 12.0 or shoulder_slope > 6.0:
                                        vis_status = "WASPADA"
                                    else:
                                        vis_status = "AMAN"

                                    for conn in mp_vision.PoseLandmarksConnections.POSE_LANDMARKS:
                                        p1 = landmarks[conn.start]
                                        p2 = landmarks[conn.end]
                                        if conn.start <= 24 and conn.end <= 24:
                                            pt1 = (int(p1.x * w), int(p1.y * h))
                                            pt2 = (int(p2.x * w), int(p2.y * h))
                                            cv2.line(frame, pt1, pt2, (233, 100, 151), 2)

                                    for idx, lm in enumerate(landmarks):
                                        if idx <= 24:
                                            pt = (int(lm.x * w), int(lm.y * h))
                                            col = (0, 230, 118) if vis_status == "AMAN" else ((0, 190, 255) if vis_status == "WASPADA" else (60, 60, 255))
                                            cv2.circle(frame, pt, 3, col, -1)

                                    cv2.putText(
                                        frame,
                                        f"Neck: {neck_angle} deg | Status: {vis_status}",
                                        (10, 20),
                                        cv2.FONT_HERSHEY_SIMPLEX,
                                        0.45,
                                        (255, 255, 255),
                                        1,
                                        cv2.LINE_AA
                                    )
                            except Exception as det_err:
                                logger.debug(f"Pose detection error: {det_err}")

                        ret_enc, jpeg_buf = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 80])
                        annotated_bytes = jpeg_buf.tobytes() if ret_enc else None

                        with self._lock:
                            self.latest_metrics = {
                                "person_detected": person_found,
                                "neck_angle": neck_angle,
                                "shoulder_slope": shoulder_slope,
                                "slouch_ratio": slouch_ratio,
                                "visual_status": vis_status,
                                "ai_fps": current_fps,
                                "timestamp": round(now * 1000, 2),
                                "stream_connected": True
                            }
                            if annotated_bytes:
                                self.last_annotated_jpeg = annotated_bytes

                        time.sleep(0.015)
            except Exception as e:
                logger.debug(f"Vision worker stream notice: {e}")
                with self._lock:
                    self.latest_metrics["stream_connected"] = False
                time.sleep(1.0)
            finally:
                if stream_obj:
                    try:
                        stream_obj.close()
                    except Exception:
                        pass

    def get_metrics(self) -> Dict[str, Any]:
        """Returns thread-safe copy of latest vision metrics."""
        with self._lock:
            return dict(self.latest_metrics)

    def generate_mjpeg_stream(self) -> Generator[bytes, None, None]:
        """Yields multipart MJPEG chunks with annotated skeleton landmarks for browser display."""
        while self.is_running:
            with self._lock:
                frame_bytes = self.last_annotated_jpeg
            if frame_bytes:
                yield (b"--frame\r\n"
                       b"Content-Type: image/jpeg\r\n\r\n" + frame_bytes + b"\r\n")
            time.sleep(0.04) # ~25 FPS
