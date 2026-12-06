"""
TEGAR IoT - Dual Microcontroller Data Fusion & Telemetry Synchronization Engine
================================================================================
Architected for Dual Physical MCU Configuration:
  1. ESP-12E (Wearable Back Node):
     - Measures Pitch Angle from MPU-6050 via I2C (SDA=GPIO4/D2, SCL=GPIO5/D1).
  2. ESP32-S3-CAM (Desk Vision & Actuator Gateway):
     - Measures Distance from HC-SR04 (Trig=GPIO41, Echo=GPIO42).
     - Captures Video / Pose from OV2640 / OV3660 (FPC Ribbon).
     - Controls Traffic Light LEDs (Red=GPIO4, Yellow=GPIO5, Green=GPIO6).
     - Controls Active Buzzer (GPIO7).

Features:
  - Zero Simulation: Pure real-time hardware data streams.
  - Asynchronous Dual-Port Serial Ingestion.
  - High-precision timestamp synchronization and sliding tolerance correlation.
  - Automatic board fingerprinting (VID/PID, device descriptions, and payload inspection).
"""

import time
import json
import re
import os
from typing import Dict, Any, Optional, Tuple, List

# =========================================================================
# Hardware Identity & Pinout Specifications
# =========================================================================

ESP12E_SPEC = {
    "name": "NodeMCU ESP-12E (Wearable Back Node)",
    "hardware": "ESP-12E / ESP8266",
    "chip": "ESP8266EX / Tensilica L106 @ 160MHz",
    "role": "Wearable Spine Posture Tracker",
    "subsystems": "MPU-6050 6-Axis IMU",
    "pinout": {
        "mpu_sda": "GPIO 4 (NodeMCU D2)",
        "mpu_scl": "GPIO 5 (NodeMCU D1)",
        "i2c_clock": "400 kHz Fast Mode",
        "i2c_addr": "0x68"
    },
    "baud": 115200,
    "typical_vids": [0x1A86, 0x10C4, 0x0403, 0x067B], # CH340, CP2102, FTDI, PL2303
}

ESP32S3_SPEC = {
    "name": "ESP32-S3-CAM (Desk Vision & Gateway Node)",
    "hardware": "ESP32-S3-CAM",
    "chip": "ESP32-S3 Xtensa Dual-Core 32-bit LX7 @ 240MHz",
    "role": "Desk Distance, Vision & Actuator Gateway",
    "subsystems": "HC-SR04 Sonar, OV2640/3660 Cam, Traffic Light LEDs, Active Buzzer",
    "pinout": {
        "sonar_trig": "GPIO 41",
        "sonar_echo": "GPIO 42",
        "led_red": "GPIO 4 (BAHAYA)",
        "led_yellow": "GPIO 5 (WASPADA)",
        "led_green": "GPIO 6 (AMAN)",
        "buzzer": "GPIO 7 (Active-High/Low Alarm)",
        "camera": "DVP 16-Pin Ribbon (SCCB 0x78)"
    },
    "baud": 115200,
    "typical_vids": [0x303A], # Espressif USB CDC
}

# =========================================================================
# Multi-Node Frame Parser
# =========================================================================

def parse_multi_node_frame(line: str) -> Optional[Dict[str, Any]]:
    """
    Robust multi-node serial telemetry parser.
    Parses both structured JSON and formatted serial text from either
    ESP-12E, ESP32-S3, or legacy single-board streams.
    """
    if not line:
        return None
    line = line.strip()

    # 1. Structured JSON parsing
    if line.startswith("{") and line.endswith("}"):
        try:
            data = json.loads(line)
            dist = None
            pitch = None
            fps = None

            if "distance" in data:
                val = float(data["distance"])
                if 0.0 < val < 450.0:
                    dist = round(val, 1)
                elif val >= 450.0:
                    dist = 999.0
            elif "dist" in data or "jarak" in data:
                raw_val = data.get("dist") if "dist" in data else data.get("jarak")
                val = float(raw_val)
                if 0.0 < val < 450.0:
                    dist = round(val, 1)
                elif val >= 450.0:
                    dist = 999.0

            if "pitch" in data:
                pitch = round(float(data["pitch"]), 1)
            elif "sudut" in data or "angle" in data:
                val = data.get("sudut") if "sudut" in data else data.get("angle")
                pitch = round(float(val), 1)

            if "ai_fps" in data:
                fps = round(float(data["ai_fps"]), 1)
            elif "fps" in data:
                fps = round(float(data["fps"]), 1)

            node_tag = (
                data.get("node") or
                data.get("source") or
                data.get("board") or
                data.get("device")
            )
            if node_tag:
                node_tag = str(node_tag).upper()

            # Infer role if not explicitly tagged
            if not node_tag:
                if "cam_ok" in data or "cam_stream" in data or data.get("role") == "desk_gateway":
                    node_tag = "ESP32S3"
                elif dist is not None and pitch is None:
                    node_tag = "ESP32S3"
                elif pitch is not None and dist is None:
                    node_tag = "ESP12E"
                elif dist is not None and pitch is not None:
                    node_tag = "COMBINED"

            status = data.get("status")
            if status:
                status = str(status).upper()

            cam_ip = data.get("cam_ip")
            cam_stream = data.get("cam_stream")
            wifi = data.get("wifi")

            return {
                "distance": dist,
                "pitch": pitch,
                "ai_fps": fps,
                "node": node_tag,
                "status": status,
                "cam_ip": cam_ip,
                "cam_stream": cam_stream,
                "wifi": wifi,
                "timestamp": round(time.time() * 1000, 2),
                "raw_data": data
            }
        except (json.JSONDecodeError, ValueError, TypeError):
            pass

    # 2. Formatted Serial Text Parsing
    # Example ESP-12E: "[ESP12E] Pitch: 12.4 deg | Status: WASPADA"
    # Example ESP32-S3: "[ESP32S3] Jarak: 48.2 cm | FPS: 30.0 | Status: AMAN"
    # Example Legacy:   "Jarak: 48.2 cm | Pitch: 12.4 deg | Status: WASPADA"
    dist = None
    pitch = None
    fps = None
    node_tag = None

    tag_m = re.search(r"\[([A-Za-z0-9_-]+)\]", line)
    if tag_m:
        raw_tag = tag_m.group(1).upper()
        if "12E" in raw_tag or "BACK" in raw_tag or "MPU" in raw_tag or "8266" in raw_tag:
            node_tag = "ESP12E"
        elif "S3" in raw_tag or "DESK" in raw_tag or "CAM" in raw_tag or "SONAR" in raw_tag:
            node_tag = "ESP32S3"
        else:
            node_tag = raw_tag

    dist_m = re.search(r"(?:jarak|distance|hc-sr04|dist)\s*[:=]\s*([\d\.]+)", line, re.IGNORECASE)
    if dist_m:
        try:
            val = float(dist_m.group(1))
            if 0.0 < val < 450.0:
                dist = round(val, 1)
        except ValueError:
            pass

    pitch_m = re.search(r"(?:pitch|sudut|angle|mpu)\s*[:=]\s*([\d\.-]+)", line, re.IGNORECASE)
    if pitch_m:
        try:
            pitch = round(float(pitch_m.group(1)), 1)
        except ValueError:
            pass

    fps_m = re.search(r"(?:fps|cam)\s*[:=]\s*([\d\.]+)", line, re.IGNORECASE)
    if fps_m:
        try:
            fps = round(float(fps_m.group(1)), 1)
        except ValueError:
            pass

    status_m = re.search(r"Status\s*[:=]\s*([A-Za-z]+)", line, re.IGNORECASE)
    status = status_m.group(1).upper() if status_m else None

    if dist is not None or pitch is not None:
        if not node_tag:
            if dist is not None and pitch is None:
                node_tag = "ESP32S3"
            elif pitch is not None and dist is None:
                node_tag = "ESP12E"
            else:
                node_tag = "COMBINED"

        return {
            "distance": dist,
            "pitch": pitch,
            "ai_fps": fps,
            "node": node_tag,
            "status": status,
            "timestamp": round(time.time() * 1000, 2),
            "raw_text": line
        }

    return None

# =========================================================================
# Ergonomic Classification Standards
# =========================================================================

def compute_ergonomic_status(
    distance: Optional[float],
    pitch: Optional[float],
    neck_angle: Optional[float] = None,
    is_slouching: Optional[bool] = None
) -> str:
    """
    Computes multi-modal ergonomic posture status from:
      - Sonar Distance (cm, HC-SR04 on desk)
      - Spine Pitch (degrees, MPU-6050 on wearable belt)
      - Cervical Neck Angle & Slouching (MediaPipe Pose Ground-Truth Validator)
    
    Standards:
      - BAHAYA: is_slouching True OR Distance < 25 cm OR Pitch > 25.0° OR Neck Angle > 25.0°
      - WASPADA: Distance 25-45 cm OR Pitch 10.1°-25.0° OR Neck Angle 12.1°-25.0°
      - AMAN: Distance > 45 cm AND Pitch <= 10.0° AND (Neck Angle <= 12.0° or None) AND not slouching
      - STANDBY / ERROR: Invalid bounds or missing sensor readings.
    """
    if distance is None and pitch is None and neck_angle is None and is_slouching is None:
        return "STANDBY"

    # Check for BAHAYA triggers across all available modalities
    is_bahaya = False
    if is_slouching:
        is_bahaya = True
    if distance is not None and 0 < distance < 25.0:
        is_bahaya = True
    if pitch is not None and pitch > 25.0:
        is_bahaya = True
    if neck_angle is not None and neck_angle > 25.0:
        is_bahaya = True

    if is_bahaya:
        return "BAHAYA"

    # Check for WASPADA triggers across all available modalities
    is_waspada = False
    if distance is not None and (25.0 <= distance <= 45.0):
        is_waspada = True
    if pitch is not None and (10.0 < pitch <= 25.0):
        is_waspada = True
    if neck_angle is not None and (12.0 < neck_angle <= 25.0):
        is_waspada = True

    if is_waspada:
        return "WASPADA"

    # Check validity for AMAN (standby only if distance is genuinely invalid negative)
    if distance is not None and distance < 0:
        return "STANDBY"

    return "AMAN"

# =========================================================================
# Temporal Debounce & Hysteresis Stabilizer (Anti-Flicker for Sensor Noise)
# =========================================================================

class PostureStatusStabilizer:
    """
    Prevents rapid status flickering (AMAN <-> WASPADA <-> BAHAYA) caused by
    sensor jitter near ergonomic thresholds, using hysteresis deadbands and
    a short temporal confirmation window.
    """
    def __init__(self, confirm_window_sec: float = 0.25):
        self.confirm_window_sec = confirm_window_sec
        self.stable_status: str = "STANDBY"
        self._pending_status: Optional[str] = None
        self._pending_since: float = 0.0

    def update(
        self,
        raw_status: str,
        distance: Optional[float],
        pitch: Optional[float],
        neck_angle: Optional[float] = None,
        is_slouching: bool = False,
        now: Optional[float] = None,
    ) -> str:
        t = now if now is not None else time.time()
        if raw_status == "STANDBY":
            self.stable_status = "STANDBY"
            self._pending_status = None
            return "STANDBY"

        if self.stable_status == "STANDBY":
            self.stable_status = raw_status
            self._pending_status = None
            return raw_status

        # Apply hysteresis deadband when recovering from an alert state
        candidate = raw_status
        if self.stable_status == "BAHAYA" and raw_status != "BAHAYA":
            in_deadband = (
                is_slouching
                or (distance is not None and 0 < distance < 26.5)
                or (pitch is not None and pitch > 24.0)
                or (neck_angle is not None and neck_angle > 24.0)
            )
            if in_deadband:
                candidate = "BAHAYA"
        elif self.stable_status == "WASPADA" and raw_status == "AMAN":
            in_deadband = (
                (distance is not None and 25.0 <= distance <= 46.5)
                or (pitch is not None and 9.0 < pitch <= 25.0)
                or (neck_angle is not None and 11.0 < neck_angle <= 25.0)
            )
            if in_deadband:
                candidate = "WASPADA"

        if candidate == self.stable_status:
            self._pending_status = None
            return self.stable_status

        if self._pending_status != candidate:
            self._pending_status = candidate
            self._pending_since = t
            return self.stable_status

        if (t - self._pending_since) >= self.confirm_window_sec:
            self.stable_status = candidate
            self._pending_status = None
        return self.stable_status

# =========================================================================
# Dual Data Fusion & Time Synchronization Engine
# =========================================================================

class DualDataFusionEngine:
    """
    High-precision sliding-window sensor fusion engine.
    Synchronizes asynchronous incoming frames from ESP-12E and ESP32-S3-CAM.
    Strictly Zero Simulation: Does not manufacture or interpolate simulated data.
    """
    def __init__(self, tolerance_window_sec: float = 5.0):
        self.tolerance_window = tolerance_window_sec
        self.esp12e_data: Optional[Dict[str, Any]] = None
        self.esp12e_rx_time: float = 0.0
        self.esp12e_port: Optional[str] = None

        self.esp32s3_data: Optional[Dict[str, Any]] = None
        self.esp32s3_rx_time: float = 0.0
        self.esp32s3_port: Optional[str] = None

        self.vision_data: Optional[Dict[str, Any]] = None
        self.vision_rx_time: float = 0.0
        self.ingest_seq: int = 0
        self.stabilizer = PostureStatusStabilizer(confirm_window_sec=0.25)

        self.calibration = {
            "baseline_distance": 50.0,
            "distance_offset": 0.0,
            "pitch_offset": 0.0,
            "is_calibrated": False,
            "last_calibrated_at": None
        }

    def set_calibration(self, baseline_distance: float, dist_offset: float, pitch_offset: float):
        self.calibration.update({
            "baseline_distance": baseline_distance,
            "distance_offset": dist_offset,
            "pitch_offset": pitch_offset,
            "is_calibrated": True,
            "last_calibrated_at": time.strftime("%Y-%m-%d %H:%M:%S")
        })

    def apply_calibration(self, raw_distance: Optional[float], raw_pitch: Optional[float]) -> Tuple[Optional[float], Optional[float]]:
        cal_dist = None
        cal_pitch = None
        if raw_distance is not None:
            if raw_distance >= 450.0 or raw_distance == 999.0:
                cal_dist = 999.0
            else:
                cal_dist = max(0.0, round(raw_distance - self.calibration.get("distance_offset", 0.0), 1))
        if raw_pitch is not None:
            # Gonzalez et al. (MDPI Sensors 2022): Biomechanical relative deviation
            # Delta_theta = |theta - theta_baseline|
            pitch_offset = self.calibration.get("pitch_offset", 0.0)
            cal_pitch = round(abs(raw_pitch - pitch_offset), 1)
        return cal_dist, cal_pitch

    def ingest_esp12e(self, payload: Dict[str, Any], port: str):
        """Ingests frame originating from ESP-12E (MPU-6050 Pitch)."""
        self.esp12e_data = payload
        self.esp12e_rx_time = time.time()
        self.esp12e_port = port
        self.ingest_seq += 1

    def ingest_esp32s3(self, payload: Dict[str, Any], port: str):
        """Ingests frame originating from ESP32-S3-CAM (HC-SR04 Sonar & Vision)."""
        self.esp32s3_data = payload
        self.esp32s3_rx_time = time.time()
        self.esp32s3_port = port
        self.ingest_seq += 1

    def ingest_combined(self, payload: Dict[str, Any], port: str):
        """Ingests legacy frame containing both sensors simultaneously."""
        now = time.time()
        if payload.get("pitch") is not None:
            self.esp12e_data = payload
            self.esp12e_rx_time = now
            self.esp12e_port = port
        if payload.get("distance") is not None:
            self.esp32s3_data = payload
            self.esp32s3_rx_time = now
            self.esp32s3_port = port
        self.ingest_seq += 1

    def ingest_vision(self, payload: Dict[str, Any]):
        """Ingests visual posture metrics from MediaPipe Pose pipeline."""
        self.vision_data = payload
        self.vision_rx_time = time.time()
        if payload.get("person_detected"):
            self.ingest_seq += 1

    def get_fused_snapshot(self) -> Dict[str, Any]:
        """
        Calculates and returns the synchronized fused telemetry frame.
        Guarantees strict Zero Simulation: returns None values if hardware is silent.
        """
        now = time.time()
        esp12e_live = (self.esp12e_data is not None) and ((now - self.esp12e_rx_time) <= self.tolerance_window)
        esp32s3_live = (self.esp32s3_data is not None) and ((now - self.esp32s3_rx_time) <= self.tolerance_window)
        vision_live = (self.vision_data is not None) and ((now - self.vision_rx_time) <= 2.5)

        neck_angle = self.vision_data.get("neck_angle") if vision_live else None
        shoulder_slope = self.vision_data.get("shoulder_slope") if vision_live else None
        person_detected = self.vision_data.get("person_detected") if vision_live else False
        vision_fps = self.vision_data.get("ai_fps", 0.0) if vision_live else 0.0
        is_slouching = self.vision_data.get("is_slouching", False) if vision_live else False
        slouch_label = self.vision_data.get("slouch_label", "TEGAP") if vision_live else "TEGAP"
        visual_status = self.vision_data.get("visual_status", "STANDBY") if vision_live else "STANDBY"

        now_ms = round(now * 1000, 2)

        if esp12e_live and esp32s3_live:
            # DUAL HARDWARE FULL SYNC
            raw_dist = self.esp32s3_data.get("distance")
            raw_pitch = self.esp12e_data.get("pitch")
            ai_fps = vision_fps if vision_live and vision_fps > 0 else (self.esp32s3_data.get("ai_fps") or 30.0)

            cal_dist, cal_pitch = self.apply_calibration(raw_dist, raw_pitch)
            raw_status = compute_ergonomic_status(cal_dist, cal_pitch, neck_angle=neck_angle, is_slouching=is_slouching)
            status = self.stabilizer.update(raw_status, cal_dist, cal_pitch, neck_angle=neck_angle, is_slouching=is_slouching, now=now)
            skew_ms = round(abs(self.esp12e_rx_time - self.esp32s3_rx_time) * 1000, 1)

            cam_ip = self.esp32s3_data.get("cam_ip") if self.esp32s3_data else None
            cam_stream = self.esp32s3_data.get("cam_stream") if self.esp32s3_data else None
            wifi = self.esp32s3_data.get("wifi") if self.esp32s3_data else None

            return {
                "type": "telemetry",
                "mode": "HARDWARE",
                "sync_state": "DUAL_SYNCED",
                "status": status,
                "distance": cal_dist,
                "pitch": cal_pitch,
                "raw_distance": raw_dist,
                "raw_pitch": raw_pitch,
                "neck_angle": neck_angle,
                "shoulder_slope": shoulder_slope,
                "person_detected": person_detected,
                "is_slouching": is_slouching,
                "slouch_label": slouch_label,
                "visual_status": visual_status,
                "ai_fps": ai_fps,
                "cam_ip": cam_ip,
                "cam_stream": cam_stream,
                "wifi": wifi,
                "timestamp": now_ms,
                "device": f"Dual-Node (Back: ESP-12E @ {self.esp12e_port} | Desk: ESP32-S3 @ {self.esp32s3_port})",
                "fusion": {
                    "esp12e_connected": True,
                    "esp32s3_connected": True,
                    "esp12e_port": self.esp12e_port,
                    "esp32s3_port": self.esp32s3_port,
                    "sync_skew_ms": skew_ms,
                    "esp12e_age_ms": round((now - self.esp12e_rx_time) * 1000, 1),
                    "esp32s3_age_ms": round((now - self.esp32s3_rx_time) * 1000, 1),
                    "vision_live": vision_live,
                    "neck_angle": neck_angle,
                    "is_slouching": is_slouching
                }
            }

        elif esp12e_live and not esp32s3_live:
            # PARTIAL HARDWARE: ESP-12E Only
            raw_pitch = self.esp12e_data.get("pitch")
            _, cal_pitch = self.apply_calibration(None, raw_pitch)
            raw_status = compute_ergonomic_status(None, cal_pitch, neck_angle=neck_angle, is_slouching=is_slouching)
            status = self.stabilizer.update(raw_status, None, cal_pitch, neck_angle=neck_angle, is_slouching=is_slouching, now=now)

            return {
                "type": "telemetry",
                "mode": "HARDWARE_PARTIAL",
                "sync_state": "ESP12E_ONLY",
                "status": status,
                "distance": None,
                "pitch": cal_pitch,
                "raw_distance": None,
                "raw_pitch": raw_pitch,
                "neck_angle": neck_angle,
                "shoulder_slope": shoulder_slope,
                "person_detected": person_detected,
                "is_slouching": is_slouching,
                "slouch_label": slouch_label,
                "visual_status": visual_status,
                "ai_fps": vision_fps,
                "timestamp": now_ms,
                "device": f"Single-Node (Back: ESP-12E @ {self.esp12e_port} | Desk: Waiting...)",
                "fusion": {
                    "esp12e_connected": True,
                    "esp32s3_connected": False,
                    "esp12e_port": self.esp12e_port,
                    "esp32s3_port": self.esp32s3_port,
                    "sync_skew_ms": 0.0,
                    "esp12e_age_ms": round((now - self.esp12e_rx_time) * 1000, 1),
                    "esp32s3_age_ms": 99999.0,
                }
            }

        elif esp32s3_live and not esp12e_live:
            # PARTIAL HARDWARE: ESP32-S3 Only
            raw_dist = self.esp32s3_data.get("distance")
            ai_fps = vision_fps if vision_live and vision_fps > 0 else (self.esp32s3_data.get("ai_fps") or 30.0)
            cal_dist, _ = self.apply_calibration(raw_dist, None)
            raw_status = compute_ergonomic_status(cal_dist, None, neck_angle=neck_angle, is_slouching=is_slouching)
            status = self.stabilizer.update(raw_status, cal_dist, None, neck_angle=neck_angle, is_slouching=is_slouching, now=now)

            cam_ip = self.esp32s3_data.get("cam_ip") if self.esp32s3_data else None
            cam_stream = self.esp32s3_data.get("cam_stream") if self.esp32s3_data else None
            wifi = self.esp32s3_data.get("wifi") if self.esp32s3_data else None

            return {
                "type": "telemetry",
                "mode": "HARDWARE_PARTIAL",
                "sync_state": "ESP32S3_ONLY",
                "status": status,
                "distance": cal_dist,
                "pitch": None,
                "raw_distance": raw_dist,
                "raw_pitch": None,
                "neck_angle": neck_angle,
                "shoulder_slope": shoulder_slope,
                "person_detected": person_detected,
                "is_slouching": is_slouching,
                "slouch_label": slouch_label,
                "visual_status": visual_status,
                "ai_fps": ai_fps,
                "cam_ip": cam_ip,
                "cam_stream": cam_stream,
                "wifi": wifi,
                "timestamp": now_ms,
                "device": f"Single-Node (Desk: ESP32-S3 @ {self.esp32s3_port} | Back: Waiting...)",
                "fusion": {
                    "esp12e_connected": False,
                    "esp32s3_connected": True,
                    "esp12e_port": self.esp12e_port,
                    "esp32s3_port": self.esp32s3_port,
                    "sync_skew_ms": 0.0,
                    "esp12e_age_ms": 99999.0,
                    "esp32s3_age_ms": round((now - self.esp32s3_rx_time) * 1000, 1),
                }
            }

        else:
            self.stabilizer.update("STANDBY", None, None, now=now)
            # ZERO-SIMULATION STANDBY
            return {
                "type": "telemetry",
                "mode": "STANDBY",
                "sync_state": "STANDBY",
                "status": "STANDBY",
                "distance": None,
                "pitch": None,
                "raw_distance": None,
                "raw_pitch": None,
                "ai_fps": 0.0,
                "timestamp": now_ms,
                "device": "Waiting for Dual Hardware Connection (ESP-12E & ESP32-S3)",
                "fusion": {
                    "esp12e_connected": False,
                    "esp32s3_connected": False,
                    "esp12e_port": self.esp12e_port,
                    "esp32s3_port": self.esp32s3_port,
                    "sync_skew_ms": 0.0,
                    "esp12e_age_ms": 99999.0,
                    "esp32s3_age_ms": 99999.0,
                }
            }

# =========================================================================
# Serial Port Classifier & Fingerprinting
# =========================================================================

def classify_port(port_obj) -> str:
    """
    Classifies a serial port into "ESP32S3", "ESP12E", or "GENERIC".
    Excludes Bluetooth and virtual modem ports.
    """
    desc = (getattr(port_obj, "description", "") or "").upper()
    hwid = (getattr(port_obj, "hwid", "") or "").upper()
    mfr  = (getattr(port_obj, "manufacturer", "") or "").upper()
    vid  = getattr(port_obj, "vid", 0) or 0
    pid  = getattr(port_obj, "pid", 0) or 0

    if not vid and hwid:
        m_vid = re.search(r"VID[_\:]([0-9A-Fa-f]{4})", hwid)
        if m_vid:
            try:
                vid = int(m_vid.group(1), 16)
            except Exception:
                pass

    if not pid and hwid:
        m_pid = re.search(r"PID[_\:]([0-9A-Fa-f]{4})", hwid)
        if m_pid:
            try:
                pid = int(m_pid.group(1), 16)
            except Exception:
                pass

    # 1. ESP32-S3 Native USB CDC / JTAG or WCH CH343 Bridge (Waveshare / Freenove ESP32-S3-CAM)
    if (
        vid == 0x303A or
        (vid == 0x1A86 and pid == 0x55D3) or
        "CH343" in desc or
        "CH343" in hwid or
        "ESP32-S3" in desc or
        "ESP32-S3" in hwid or
        "JTAG" in desc
    ):
        return "ESP32S3"

    # 2. ESP-12E / NodeMCU ESP8266 UART Bridges
    if (
        (vid in [0x1A86, 0x10C4, 0x0403, 0x067B] and pid != 0x55D3) or
        "CH340" in desc or "CH341" in desc or "CP210" in desc or
        "FTDI" in desc or "FT232" in desc or "NODEMCU" in desc or "ESP8266" in desc
    ):
        return "ESP12E"

    # 3. Generic USB UART
    if "USB" in desc or "USB" in hwid:
        return "GENERIC_USB"

    return "UNKNOWN"

