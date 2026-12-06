import os
import sys
import time
import json
import re
import math
import uuid
import asyncio
import logging
import socket
from datetime import datetime, timezone, timedelta
from typing import List, Optional, Dict, Any, Tuple
from contextlib import asynccontextmanager

# Official Western Indonesia Time (WIB / UTC+7)
WIB = timezone(timedelta(hours=7))

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.responses import StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from pydantic import BaseModel, Field
from dotenv import load_dotenv

# Serial communication
try:
    import serial
    import serial.tools.list_ports
    HAS_SERIAL = True
except ImportError:
    HAS_SERIAL = False

# Supabase Client
try:
    from supabase import create_client, Client
    HAS_SUPABASE = True
except ImportError:
    HAS_SUPABASE = False

# Import Dual Data Fusion Engine
from dual_fusion import (
    DualDataFusionEngine,
    parse_multi_node_frame,
    compute_ergonomic_status,
    classify_port,
    ESP12E_SPEC,
    ESP32S3_SPEC
)

# Import Vision Pipeline & Machine Learning Predictor
from vision_pipeline import VisionPipeline
from ml_predictor import PosturalFatiguePredictor

# Load environment configuration
load_dotenv()

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("tegar_backend")

SUPABASE_URL = os.getenv("SUPABASE_URL") or os.getenv("VITE_SUPABASE_URL", "")
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY") or os.getenv("VITE_SUPABASE_ANON_KEY", "")

# Initialize Supabase client if configured (singleton connection reuse)
supabase_client: Optional[Client] = None
if HAS_SUPABASE and SUPABASE_URL and SUPABASE_ANON_KEY and not "YOUR_PROJECT" in SUPABASE_URL:
    try:
        supabase_client = create_client(SUPABASE_URL, SUPABASE_ANON_KEY)
        logger.info("⚡ [SUPABASE] Successfully connected to Supabase Cloud.")
    except Exception as e:
        logger.warning(f"⚠️ [SUPABASE] Initialization notice: {e}")

# =========================================================================
# Supabase Telemetry Batching & Caching Helpers
# =========================================================================

class TelemetryBatchBuffer:
    """
    Batches and throttles telemetry writes to Supabase (`telemetry_logs`).
    - Reuses the singleton `supabase_client` connection pool.
    - Deduplicates steady-state readings within a 15s heartbeat window.
    - Flushes immediately on significant posture status transitions or buffer full.
    """
    def __init__(self, flush_interval_sec: float = 5.0, heartbeat_sec: float = 15.0, max_buffer: int = 20):
        self.flush_interval_sec = flush_interval_sec
        self.heartbeat_sec = heartbeat_sec
        self.max_buffer = max_buffer
        self._buffer: List[Dict[str, Any]] = []
        self._last_flush_ts: float = 0.0
        self._last_sent_sample: Optional[Dict[str, Any]] = None
        self._lock = asyncio.Lock()

    def _is_significant_change(self, rec: Dict[str, Any], now: float) -> bool:
        prev = self._last_sent_sample
        if prev is None:
            return True
        if prev.get("session_id") != rec.get("session_id"):
            return True
        if prev.get("postur_status") != rec.get("postur_status"):
            return True
        if (now - self._last_flush_ts) >= self.heartbeat_sec:
            return True
        if abs(float(prev.get("distance", 0.0)) - float(rec.get("distance", 0.0))) >= 1.0:
            return True
        if abs(float(prev.get("pitch", 0.0)) - float(rec.get("pitch", 0.0))) >= 0.8:
            return True
        return False

    async def enqueue_and_maybe_flush(self, record: Dict[str, Any]) -> int:
        """Queues a record and flushes if status changed or window/capacity reached."""
        if not supabase_client:
            return 0
        now = time.time()
        status_changed = (
            self._last_sent_sample is not None
            and self._last_sent_sample.get("postur_status") != record.get("postur_status")
        )
        async with self._lock:
            self._buffer.append(record)
            should_flush = (
                status_changed
                or len(self._buffer) >= self.max_buffer
                or (now - self._last_flush_ts) >= self.flush_interval_sec
            )
            if not should_flush:
                return 0
            return await self._flush_locked(now)

    async def flush(self, force: bool = False) -> int:
        if not supabase_client:
            return 0
        async with self._lock:
            if not self._buffer:
                return 0
            return await self._flush_locked(time.time(), force=force)

    async def _flush_locked(self, now: float, force: bool = False) -> int:
        if not self._buffer:
            return 0
        batch = self._buffer[:]
        self._buffer.clear()

        # Downsample per session_id when multiple points accumulated in the window
        by_session: Dict[str, List[Dict[str, Any]]] = {}
        for r in batch:
            by_session.setdefault(r["session_id"], []).append(r)

        summarized: List[Dict[str, Any]] = []
        for sess_id, items in by_session.items():
            if len(items) == 1:
                candidate = items[0]
            else:
                avg_dist = round(sum(float(x["distance"]) for x in items) / len(items), 1)
                avg_pitch = round(sum(float(x["pitch"]) for x in items) / len(items), 1)
                avg_fps = round(sum(float(x.get("ai_fps", 0.0)) for x in items) / len(items), 1)
                dominant = "AMAN"
                if any(x.get("postur_status") == "BAHAYA" for x in items):
                    dominant = "BAHAYA"
                elif any(x.get("postur_status") == "WASPADA" for x in items):
                    dominant = "WASPADA"
                candidate = {
                    "session_id": sess_id,
                    "distance": avg_dist,
                    "pitch": avg_pitch,
                    "postur_status": dominant,
                    "ai_fps": avg_fps,
                    "created_at": items[-1]["created_at"],
                }

            if force or self._is_significant_change(candidate, now):
                summarized.append(candidate)

        if not summarized:
            return 0

        def _do_insert():
            supabase_client.table("telemetry_logs").insert(summarized).execute()

        try:
            await asyncio.to_thread(_do_insert)
            self._last_flush_ts = now
            self._last_sent_sample = summarized[-1]
            return len(summarized)
        except Exception as err:
            logger.debug(f"Supabase batch flush notice: {err}")
            return 0

telemetry_batcher = TelemetryBatchBuffer(
    flush_interval_sec=float(os.getenv("SUPABASE_BATCH_WINDOW_SEC", "5.0")),
    heartbeat_sec=float(os.getenv("SUPABASE_HEARTBEAT_SEC", "15.0")),
)
_insights_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
INSIGHTS_CACHE_TTL_SEC = float(os.getenv("INSIGHTS_CACHE_TTL_SEC", "30.0"))

# =========================================================================
# Data Models
# =========================================================================

class TelemetryPayload(BaseModel):
    distance: Optional[float] = Field(default=None, description="Distance in cm (ESP32-S3 HC-SR04)")
    pitch: Optional[float] = Field(default=None, description="Pitch angle in degrees (ESP-12E MPU-6050)")
    status: Optional[str] = Field(default=None, description="AMAN | WASPADA | BAHAYA | STANDBY")
    timestamp: Optional[float] = Field(default=None, description="Unix timestamp in ms")
    raw_distance: Optional[float] = None
    raw_pitch: Optional[float] = None
    ai_fps: Optional[float] = 30.0

class CalibrationRequest(BaseModel):
    user_id: Optional[str] = None
    target_distance: Optional[float] = 50.0 # Standard eye-screen baseline distance

class SessionStartRequest(BaseModel):
    user_id: str
    device_name: Optional[str] = "Dual-Node (ESP-12E + ESP32-S3)"
    mac_address: Optional[str] = None

class SessionCloseRequest(BaseModel):
    session_id: str
    total_duration_seconds: Optional[int] = 0
    compliance_rate: Optional[float] = 100.0
    status: Optional[str] = "COMPLETED"

class TelemetryBatchRequest(BaseModel):
    session_id: str
    points: List[Dict[str, Any]]

class PostureAuditRequest(BaseModel):
    session_id: str
    event_type: str # TRANSITION_TO_BAHAYA | BUZZER_TRIGGERED | USER_WARNING
    description: str
    severity: str = "WARNING" # INFO | WARNING | CRITICAL

# =========================================================================
# Ergonomic Classification & Status Computation
# =========================================================================

def compute_status(distance: Optional[float], pitch: Optional[float]) -> str:
    """Computes ergonomic posture status according to TEGAR medical thresholds."""
    return compute_ergonomic_status(distance, pitch)

# =========================================================================
# Connection & Telemetry State Manager
# =========================================================================

class ConnectionManager:
    def __init__(self):
        self.active_connections: List[WebSocket] = []
        self.active_session_id: Optional[str] = None
        self.active_user_id: Optional[str] = None
        
        # Telemetry State (Zero Simulation Data Mode)
        self.latest_telemetry: Dict[str, Any] = {
            "distance": None,
            "pitch": None,
            "raw_distance": None,
            "raw_pitch": None,
            "status": "STANDBY",
            "timestamp": round(time.time() * 1000, 2),
            "mode": "STANDBY",
            "sync_state": "STANDBY",
            "device": "Waiting for Dual Hardware Connection (ESP-12E & ESP32-S3)",
            "ai_fps": 0.0,
            "fusion": {
                "esp12e_connected": False,
                "esp32s3_connected": False,
                "sync_skew_ms": 0.0
            }
        }
        
        # Calibration Offsets (Zero-Point Baseline)
        self.calibration = {
            "baseline_distance": 50.0,
            "distance_offset": 0.0,
            "pitch_offset": 0.0,
            "is_calibrated": False,
            "last_calibrated_at": None
        }

        # Sliding history buffer (Only populated by real fused hardware frames)
        self.history_buffer: List[Dict[str, Any]] = []

        # In-memory recent events/alerts log
        self.recent_events: List[Dict[str, Any]] = [
            {
                "id": 1,
                "time": time.strftime("%H:%M:%S"),
                "badge": "SYSTEM",
                "desc": "TEGAR IoT Dual-Node Gateway ready. Pure Hardware Mode active (Zero Simulation)."
            }
        ]

    async def set_standby_mode(self):
        """Broadcasts standby state when dual hardware is unplugged or waiting."""
        self.latest_telemetry = {
            "distance": None,
            "pitch": None,
            "raw_distance": None,
            "raw_pitch": None,
            "status": "STANDBY",
            "timestamp": round(time.time() * 1000, 2),
            "mode": "STANDBY",
            "sync_state": "STANDBY",
            "device": "Waiting for Dual Hardware Connection (ESP-12E & ESP32-S3)",
            "ai_fps": 0.0,
            "fusion": {
                "esp12e_connected": False,
                "esp32s3_connected": False,
                "sync_skew_ms": 0.0
            }
        }
        await self.broadcast({
            "type": "telemetry",
            **self.latest_telemetry
        })
        await self.broadcast({
            "type": "device_status",
            "status": "disconnected",
            "mode": "STANDBY",
            "modules": get_dynamic_modules()
        })

    async def handle_abrupt_disconnect(self):
        """Safely updates active session to INTERRUPTED if hardware is unplugged unexpectedly."""
        sess_id = self.active_session_id
        self.active_session_id = None
        if sess_id and supabase_client:
            def _mark_interrupted():
                now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                supabase_client.table("sessions").update({
                    "end_time": now_iso,
                    "status": "INTERRUPTED"
                }).eq("id", sess_id).execute()
            try:
                await asyncio.to_thread(_mark_interrupted)
                logger.info(f"⚡ [PnP] Active session {sess_id} marked as INTERRUPTED due to hardware disconnect.")
            except Exception as e:
                logger.debug(f"Abrupt session update notice: {e}")

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.append(websocket)
        logger.info(f"WebSocket client connected. Total clients: {len(self.active_connections)}")
        
        # Send initial snapshot immediately to eliminate blank screen state
        try:
            await websocket.send_json({
                "type": "telemetry",
                **self.latest_telemetry,
                "calibration": self.calibration
            })
        except Exception as e:
            logger.warning(f"Error sending initial state: {e}")

    def disconnect(self, websocket: WebSocket):
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)
            logger.info(f"WebSocket client disconnected. Total clients: {len(self.active_connections)}")

    async def broadcast(self, message: dict, sender: Optional[WebSocket] = None):
        """Broadcast payload to all connected clients."""
        disconnected: List[WebSocket] = []
        for connection in self.active_connections:
            if connection == sender:
                continue
            try:
                await connection.send_json(message)
            except Exception:
                disconnected.append(connection)

        for dead_ws in disconnected:
            self.disconnect(dead_ws)

    async def apply_and_broadcast_fused(self, snapshot: dict):
        """Processes fused hardware snapshot, triggers alerts on BAHAYA, and broadcasts."""
        dist = snapshot.get("distance")
        pitch = snapshot.get("pitch")
        raw_dist = snapshot.get("raw_distance")
        raw_pitch = snapshot.get("raw_pitch")
        status = snapshot.get("status", "STANDBY")
        now_ms = snapshot.get("timestamp", round(time.time() * 1000, 2))
        prev_status = self.latest_telemetry.get("status")

        self.latest_telemetry = {
            "distance": dist,
            "pitch": pitch,
            "raw_distance": raw_dist,
            "raw_pitch": raw_pitch,
            "status": status,
            "timestamp": now_ms,
            "mode": snapshot.get("mode", "HARDWARE"),
            "sync_state": snapshot.get("sync_state", "DUAL_SYNCED"),
            "device": snapshot.get("device", "Dual Hardware Nodes"),
            "ai_fps": snapshot.get("ai_fps", 30.0),
            "cam_ip": snapshot.get("cam_ip"),
            "cam_stream": snapshot.get("cam_stream"),
            "wifi": snapshot.get("wifi"),
            "fusion": snapshot.get("fusion", {})
        }

        # Broadcast real-time telemetry packet
        await self.broadcast({
            "type": "telemetry",
            **self.latest_telemetry
        })

        # Event trigger on status transition to DANGER (with 3s cooldown against sensor jitter)
        now_sec = time.time()
        last_danger_ts = getattr(self, "_last_danger_event_ts", 0.0)
        if (status == "BAHAYA" or status == "DANGER") and prev_status not in ("BAHAYA", "DANGER") and (now_sec - last_danger_ts) >= 3.0:
            self._last_danger_event_ts = now_sec
            dist_str = f"{dist:.1f} cm" if dist is not None else "-- cm"
            pitch_str = f"{pitch:.1f}°" if pitch is not None else "--°"
            event_item = {
                "id": int(now_ms),
                "time": time.strftime("%H:%M:%S"),
                "badge": "DANGER",
                "desc": f"Ergonomic hazard detected! (Pitch: {pitch_str}, Distance: {dist_str})"
            }
            self.recent_events.insert(0, event_item)
            if len(self.recent_events) > 50:
                self.recent_events.pop()
            
            await self.broadcast({
                "type": "event",
                "event": event_item
            })

            if supabase_client:
                def _bg_events_log(desc=event_item["desc"], d=dist, p=pitch, sess_id=self.active_session_id):
                    try:
                        supabase_client.table("telemetry_events").insert({
                            "event_type": "DANGER",
                            "message": desc,
                            "metadata": {"distance": d, "pitch": p}
                        }).execute()
                    except Exception:
                        pass
                    if sess_id:
                        try:
                            supabase_client.table("posture_audit_logs").insert({
                                "session_id": sess_id,
                                "event_type": "DANGER",
                                "severity": "BAHAYA",
                                "description": desc,
                                "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                            }).execute()
                        except Exception:
                            pass
                asyncio.create_task(asyncio.to_thread(_bg_events_log))

        # MediaPipe Pose Ground-Truth Slouch Validation ("Membungkuk", 3s cooldown)
        is_slouching = snapshot.get("is_slouching", False)
        prev_slouch = getattr(self, "_prev_slouching", False)
        last_slouch_ts = getattr(self, "_last_slouch_event_ts", 0.0)
        if is_slouching and not prev_slouch and (now_sec - last_slouch_ts) >= 3.0:
            self._last_slouch_event_ts = now_sec
            slouch_event = {
                "id": int(now_ms),
                "time": time.strftime("%H:%M:%S"),
                "badge": "SLOUCH",
                "desc": f"Postur tubuh membungkuk divalidasi kamera MediaPipe (Neck: {snapshot.get('neck_angle', '--')}°)"
            }
            self.recent_events.insert(0, slouch_event)
            if len(self.recent_events) > 50:
                self.recent_events.pop()

            await self.broadcast({
                "type": "event",
                "event": slouch_event
            })

            if supabase_client and self.active_session_id:
                def _bg_slouch_log(desc=slouch_event["desc"], sess_id=self.active_session_id):
                    try:
                        supabase_client.table("posture_audit_logs").insert({
                            "session_id": sess_id,
                            "event_type": "SLOUCH_DETECTED",
                            "severity": "BAHAYA",
                            "description": desc,
                            "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                        }).execute()
                    except Exception:
                        pass
                asyncio.create_task(asyncio.to_thread(_bg_slouch_log))

        self._prev_slouching = is_slouching

manager = ConnectionManager()

# =========================================================================
# Dual Hardware Manager (ESP-12E + ESP32-S3 Concurrent Architecture)
# =========================================================================

class DualHardwareManager:
    """
    Manages concurrent connections to both physical microcontrollers:
      1. ESP-12E (Wearable Back Posture Node: MPU-6050 Pitch via I2C)
      2. ESP32-S3-CAM (Desk Gateway: HC-SR04 Sonar, Vision, Traffic Light, Buzzer)
    """
    def __init__(self):
        self.esp12e_port: Optional[str] = os.getenv("ESP12E_PORT", None)
        self.esp32s3_port: Optional[str] = os.getenv("ESP32S3_PORT", None)

        self.esp12e_ser: Optional[Any] = None
        self.esp32s3_ser: Optional[Any] = None

        self.esp12e_connected: bool = False
        self.esp32s3_connected: bool = False

        self.fusion = DualDataFusionEngine()
        self.last_status_sent: str = "STANDBY"
        self.lock = asyncio.Lock()
        self._cached_ports: List[Dict[str, Any]] = []
        self._last_port_scan_ts: float = 0.0

        self.esp12e_info: Dict[str, Any] = {
            "name": ESP12E_SPEC["name"],
            "hardware": ESP12E_SPEC["hardware"],
            "role": ESP12E_SPEC["role"],
            "core": ESP12E_SPEC["chip"],
            "firmware": "PlatformIO Arduino / TEGAR Dual-Node v2.2.0",
            "protocol": "USB UART / 115200 Baud",
            "subsystems": "MPU-6050 6-Axis IMU (I2C D2/GPIO4, D1/GPIO5)",
            "cpu_freq": 160,
            "heap": "42.8 KB",
            "bridge": "WCH CH340 / CP2102",
            "status": "Standby"
        }

        self.esp32s3_info: Dict[str, Any] = {
            "name": ESP32S3_SPEC["name"],
            "hardware": ESP32S3_SPEC["hardware"],
            "role": ESP32S3_SPEC["role"],
            "core": ESP32S3_SPEC["chip"],
            "firmware": "ESP-IDF / PlatformIO TEGAR Dual-Node v2.2.0",
            "protocol": "High-Speed CDC Serial / 115200 Baud",
            "subsystems": "HC-SR04 (Trig: 41, Echo: 42), Cam (OV2640/3660), Traffic Light (GPIO 4/5/6), Buzzer (GPIO 7)",
            "cpu_freq": 240,
            "heap": "384 KB",
            "bridge": "Native USB CDC",
            "status": "Standby"
        }

    @property
    def is_connected(self) -> bool:
        return self.esp12e_connected or self.esp32s3_connected

    @property
    def current_port(self) -> str:
        ports = []
        if self.esp12e_connected and self.esp12e_port:
            ports.append(f"Back: {self.esp12e_port}")
        if self.esp32s3_connected and self.esp32s3_port:
            ports.append(f"Desk: {self.esp32s3_port}")
        return " | ".join(ports) if ports else (self.esp32s3_port or self.esp12e_port or "COM3")

    def scan_usb_ports(self, force: bool = False) -> List[Dict[str, Any]]:
        """Scans system COM ports and identifies potential IoT nodes (cached for 2s to avoid blocking under load)."""
        if not HAS_SERIAL:
            return []
        now = time.time()
        if not force and (now - self._last_port_scan_ts) < 2.0:
            return self._cached_ports
        candidates = []
        for p in serial.tools.list_ports.comports():
            desc = (p.description or "").upper()
            hwid = (p.hwid or "").upper()
            if "BLUETOOTH" in desc or "BTH" in hwid or "BTHENUM" in hwid:
                continue
            if "ACPI" in hwid or p.device.upper() == "COM1":
                continue
            cls = classify_port(p)
            candidates.append({
                "port": p.device,
                "description": p.description,
                "hwid": p.hwid,
                "classification": cls,
                "is_esp_candidate": cls in ("ESP12E", "ESP32S3", "GENERIC_USB"),
                "node_role": "Wearable Back (MPU-6050)" if cls == "ESP12E" else ("Desk Gateway (Sonar & Cam)" if cls == "ESP32S3" else "Generic Serial")
            })
        self._cached_ports = candidates
        self._last_port_scan_ts = now
        return candidates

    def auto_assign_ports(self):
        """Discovers and maps system ports to ESP-12E and ESP32-S3 nodes."""
        ports = self.scan_usb_ports()
        avail = [p["port"] for p in ports]

        env_12e = os.getenv("ESP12E_PORT")
        env_s3  = os.getenv("ESP32S3_PORT")

        if env_12e and env_12e in avail:
            self.esp12e_port = env_12e
        if env_s3 and env_s3 in avail:
            self.esp32s3_port = env_s3

        # Match by classification
        for p in ports:
            port_name = p["port"]
            cls = p["classification"]
            if cls == "ESP32S3" and not self.esp32s3_port:
                self.esp32s3_port = port_name
            elif cls == "ESP12E" and not self.esp12e_port:
                self.esp12e_port = port_name

        # Fallback assignment only to genuine candidate ports
        candidates = [p["port"] for p in ports if p.get("is_esp_candidate")]
        remaining = [d for d in candidates if d not in (self.esp12e_port, self.esp32s3_port)]
        if not self.esp32s3_port and remaining:
            self.esp32s3_port = remaining.pop(0)
        if not self.esp12e_port and remaining:
            self.esp12e_port = remaining.pop(0)

        self.fusion.esp12e_port = self.esp12e_port
        self.fusion.esp32s3_port = self.esp32s3_port

    async def connect_port(self, port: str, baud: int = 115200) -> Optional[Any]:
        """Safely opens serial port without freezing the async loop."""
        if not port or not HAS_SERIAL:
            return None
        def _open():
            s = serial.Serial(port, baud, timeout=0.01)
            try:
                s.dtr = False
                s.rts = False
            except Exception:
                pass
            s.reset_input_buffer()
            return s
        try:
            return await asyncio.wait_for(asyncio.to_thread(_open), timeout=1.5)
        except Exception as e:
            logger.debug(f"Serial connect note on {port}: {e}")
            return None

    def write_actuator_feedback(self, status: str):
        """Sends posture status command to ESP32-S3 (Traffic Light) and ESP-12E (Wearable Buzzer)."""
        if self.esp32s3_ser and self.esp32s3_ser.is_open:
            try:
                cmd = f"STATUS:{status}\n"
                self.esp32s3_ser.write(cmd.encode("utf-8"))
            except Exception:
                pass

        # Also broadcast status via UDP to ESP-12E Wearable Node for spine buzzer
        if hasattr(self, "udp_sock") and hasattr(self, "esp12e_addr") and self.esp12e_addr:
            try:
                udp_cmd = f"STATUS:{status}\n".encode("utf-8")
                self.udp_sock.sendto(udp_cmd, self.esp12e_addr)
            except Exception:
                pass

hw_manager = DualHardwareManager()
vision_pipeline = VisionPipeline()
ml_predictor = PosturalFatiguePredictor(supabase_client)

# =========================================================================
# Dynamic Modular Device Topology Generator
# =========================================================================

def get_dynamic_modules() -> List[Dict[str, Any]]:
    """
    Builds the 6-module dynamic topology payload:
      1. ESP32-S3-CAM Desk Gateway (HC-SR04, OV2640/3660, LEDs, Buzzer)
      2. NodeMCU ESP-12E Wearable Back Node (MPU-6050 Pitch)
      3. HC-SR04 Ultrasonic Distance Sensor
      4. MPU-6050 6-Axis Motion Sensor
      5. OV2640 / OV3660 AI Vision Module
      6. Traffic Light & Active Buzzer Actuator Unit
    """
    now_formatted = time.strftime("%B %d, %Y")
    cur_dist = manager.latest_telemetry.get("distance")
    cur_pitch = manager.latest_telemetry.get("pitch")
    cur_status = manager.latest_telemetry.get("status", "STANDBY")

    esp32s3_active = hw_manager.esp32s3_connected
    esp12e_active = hw_manager.esp12e_connected

    esp32s3_link = f"USB {hw_manager.esp32s3_port}" if (esp32s3_active and hw_manager.esp32s3_port) else (f"USB {hw_manager.esp32s3_port or 'COM4'} (Standby)")
    if esp12e_active and hw_manager.esp12e_port and "UDP" in hw_manager.esp12e_port:
        esp12e_link = f"Wi-Fi UDP ({hw_manager.esp12e_port})"
    elif esp12e_active and hw_manager.esp12e_port:
        esp12e_link = f"USB {hw_manager.esp12e_port}"
    else:
        esp12e_link = f"USB {hw_manager.esp12e_port or 'COM3'} (Standby)"

    # 1. Main Controller / Desk Gateway (ESP32-S3-CAM) - id: 'esp-controller' for UI compatibility
    controller_module = {
        "id": "esp-controller",
        "name": "ESP32-S3-CAM (Desk Vision & Actuator)",
        "hardware": "ESP32-S3",
        "iconType": "cpu",
        "connectionLink": esp32s3_link,
        "lastSync": now_formatted,
        "status": "Active" if esp32s3_active else "Standby",
        "specs": {
            "core": "Xtensa® Dual-Core 32-bit LX7 @ 240MHz",
            "firmware": "PlatformIO Arduino / TEGAR Dual v2.2.0",
            "hardwareId": f"CH343/USB ({hw_manager.esp32s3_port or 'COM4'})",
            "protocol": "High-Speed USB CDC / 115200 Baud",
            "subsystems": "HC-SR04, OV5640 Cam, Traffic Light (GPIO 1/2/3), Buzzer (GPIO 47)",
        },
        "telemetry": {
            "primaryVal": 240,
            "primaryUnit": "MHz",
            "secondaries": [
                {"label": "Free Heap", "val": "384 KB"},
                {"label": "Serial Latency", "val": "<1.0 ms" if esp32s3_active else "0.0 ms"},
                {"label": "Role", "val": "Desk Gateway / Vision / Actuators"},
            ],
            "streamHeights": [35, 45, 75, 55, 90, 70, 60, 45, 80, 65, 95, 75, 60],
        }
    }

    # 2. Wearable Back Controller (ESP-12E NodeMCU)
    wearable_module = {
        "id": "esp12e-back",
        "name": "NodeMCU ESP-12E (Wearable Back Node)",
        "hardware": "ESP8266 / ESP-12E",
        "iconType": "cpu",
        "connectionLink": esp12e_link,
        "lastSync": now_formatted,
        "status": "Active" if esp12e_active else "Standby",
        "specs": {
            "core": "Tensilica L106 32-bit RISC Core @ 80/160MHz",
            "firmware": "PlatformIO Arduino / TEGAR Dual v2.2.0",
            "hardwareId": f"USB\\VID_1A86 ({hw_manager.esp12e_port or 'COM3'})",
            "protocol": "USB UART / 115200 Baud (CH340/CP2102)",
            "subsystems": "MPU-6050 6-Axis IMU (I2C SDA: D2/GPIO4, SCL: D1/GPIO5)",
        },
        "telemetry": {
            "primaryVal": 160,
            "primaryUnit": "MHz",
            "secondaries": [
                {"label": "Free Heap", "val": "42.8 KB"},
                {"label": "Serial Latency", "val": "<1.0 ms" if esp12e_active else "0.0 ms"},
                {"label": "Role", "val": "Wearable Spine Posture Node"},
            ],
            "streamHeights": [25, 40, 70, 45, 85, 60, 50, 35, 75, 55, 90, 65, 50],
        }
    }

    # 3. Ultrasonic Distance Sensor (HC-SR04)
    echo_ms = round((cur_dist * 2) / 34.3, 2) if cur_dist is not None else None
    ultrasonic_module = {
        "id": "hc-sr04",
        "name": "HC-SR04 Ultrasonic",
        "hardware": "HC-SR04",
        "iconType": "ruler",
        "connectionLink": "ESP32-S3 GPIO 41 (Trig) / 42 (Echo)",
        "lastSync": now_formatted,
        "status": "Active" if esp32s3_active else "Standby",
        "specs": {
            "core": "Piezoelectric Ultrasonic Transducer (40kHz)",
            "firmware": "Interrupt Pulse-Width HAL v1.4",
            "hardwareId": "GPIO_PIN_41_42 (ESP32-S3-CAM)",
            "protocol": "Time-of-Flight (ToF) Digital Sonic Pulse",
        },
        "telemetry": {
            "primaryVal": (round(cur_dist, 1) if (cur_dist is not None and cur_dist < 400.0) else ("> 200" if cur_dist is not None else None)),
            "primaryUnit": "cm",
            "secondaries": [
                {"label": "Echo Flight", "val": f"{echo_ms} ms" if echo_ms is not None else "--"},
                {"label": "Sampling Rate", "val": "16 Hz" if esp32s3_active else "Standby"},
                {"label": "Attached To", "val": "ESP32-S3 Desk Node"},
            ],
            "streamHeights": [12, 20, 52, 34, 76, 42, 38, 28, 52, 40, 78, 58, 48],
        }
    }

    # 4. Motion Sensor (MPU-6050)
    grav_g = round(math.cos(cur_pitch * math.pi / 180), 2) if cur_pitch is not None else None
    motion_module = {
        "id": "mpu-6040",
        "name": "MPU-6050 Motion Sensor",
        "hardware": "MPU-6050",
        "iconType": "compass",
        "connectionLink": "ESP-12E I2C (SDA: D2/GPIO4, SCL: D1/GPIO5)",
        "lastSync": now_formatted,
        "status": "Active" if (esp12e_active and cur_pitch is not None) else "Standby",
        "specs": {
            "core": "InvenSense 6-Axis MotionTracking IMU (Gyro + Accel)",
            "firmware": "Embedded Digital Motion Processor (DMP)",
            "hardwareId": "I2C_ADDR_0x68 (ESP-12E NodeMCU)",
            "protocol": "I2C Fast Mode @ 400 kbps",
        },
        "telemetry": {
            "primaryVal": round(cur_pitch, 1) if cur_pitch is not None else None,
            "primaryUnit": "°",
            "secondaries": [
                {"label": "Zero Offset", "val": f"{manager.calibration['pitch_offset']}°"},
                {"label": "Attached To", "val": "ESP-12E Wearable Back"},
                {"label": "Gravity Vector", "val": f"{grav_g} g" if grav_g is not None else "--"},
            ],
            "streamHeights": [15, 26, 46, 30, 82, 46, 42, 24, 56, 44, 72, 52, 44],
        }
    }

    # 5. AI Vision Module (OV5640 / OV2640 / MediaPipe)
    is_cam_connected = vision_pipeline.latest_metrics.get("stream_connected", False)
    cam_link = "Local Camera / MediaPipe" if vision_pipeline.latest_metrics.get("stream_url") == "Local Camera" else "ESP32-S3 DVP Ribbon (16-Pin)"
    vision_module = {
        "id": "ov3660",
        "name": "OV5640 / OV2640 Camera",
        "hardware": "OV5640/OV2640",
        "iconType": "video",
        "connectionLink": cam_link,
        "lastSync": now_formatted,
        "status": "Active" if (is_cam_connected or esp32s3_active) else "Standby",
        "specs": {
            "core": "OmniVision 5MP CMOS Image Sensor",
            "firmware": "MediaPipe Pose + ESP32-CAM DVP Driver",
            "hardwareId": "SCCB_ADDR_0x78 (ESP32-S3-CAM)",
            "protocol": "DMA Parallel / MJPEG 30FPS",
        },
        "telemetry": {
            "primaryVal": manager.latest_telemetry.get("ai_fps", 30.0),
            "primaryUnit": "FPS",
            "secondaries": [
                {"label": "Resolution", "val": "QVGA 320x240 @ 20MHz XCLK"},
                {"label": "Host Board", "val": "ESP32-S3-CAM"},
                {"label": "Pose Tracking", "val": "MediaPipe 33 Bones Locked"},
            ],
            "streamHeights": [14, 22, 50, 32, 80, 44, 40, 26, 54, 42, 76, 56, 48],
        }
    }

    # 6. Traffic Light & Buzzer Alert Unit
    actuator_module = {
        "id": "traffic-buzzer",
        "name": "Traffic Light & Buzzer Unit",
        "hardware": "Tri-Color LED + Piezo Buzzer",
        "iconType": "sliders",
        "connectionLink": "ESP32-S3 GPIO 1, 2, 3 (LED) & 47 (Buzzer)",
        "lastSync": now_formatted,
        "status": "Active" if esp32s3_active else "Standby",
        "specs": {
            "core": "Industrial Tri-Color LED + 85dB Piezo Buzzer",
            "firmware": "PWM / GPIO Strobe Driver",
            "hardwareId": "GPIO_PIN_1_2_3_47 (ESP32-S3)",
            "protocol": "Active-High LED / Active-High Buzzer",
        },
        "telemetry": {
            "primaryVal": cur_status,
            "primaryUnit": "STATUS",
            "secondaries": [
                {"label": "Traffic Light", "val": "Red/Yel/Grn (GPIO 1/2/3)"},
                {"label": "Buzzer Alarm", "val": "Active (GPIO 47)"},
                {"label": "Feedback Link", "val": "Live Posture Sync"},
            ],
            "streamHeights": [20, 35, 65, 40, 85, 55, 45, 30, 70, 50, 85, 60, 45],
        }
    }

    return [controller_module, wearable_module, ultrasonic_module, motion_module, vision_module, actuator_module]

# =========================================================================
# Background Tasks (Lifespan Managed)
# =========================================================================

async def pnp_hardware_watcher_loop():
    """
    Continuous Plug-and-Play Dual Hardware Watcher:
    - Simultaneously monitors and auto-connects ESP-12E and ESP32-S3-CAM.
    - Zero-lag non-blocking buffer ingestion.
    - Data fusion & timestamp synchronization.
    - Status feedback command transmission to ESP32-S3 actuators.
    - Strictly Zero Simulation: Stays in STANDBY if hardware is absent.
    """
    logger.info("🚀 [PnP] Plug-and-Play Dual Hardware Watcher active.")
    buf_12e = ""
    buf_s3 = ""
    last_reconnect_check = 0
    last_broadcast_seq = -1
    last_broadcast_time = 0.0

    while True:
        try:
            now = time.time()

            # 1. Periodically check and auto-assign ports
            if now - last_reconnect_check > 2.0:
                last_reconnect_check = now
                hw_manager.auto_assign_ports()

                # Reconnect ESP-12E if unattached
                if hw_manager.esp12e_port and (not hw_manager.esp12e_ser or not hw_manager.esp12e_ser.is_open):
                    ser = await hw_manager.connect_port(hw_manager.esp12e_port)
                    if ser:
                        hw_manager.esp12e_ser = ser
                        hw_manager.esp12e_connected = True
                        logger.info(f"✨ [PnP DETECT] ESP-12E attached on {hw_manager.esp12e_port}")
                        await manager.broadcast({
                            "type": "device_status",
                            "status": "connected",
                            "port": hw_manager.current_port,
                            "modules": get_dynamic_modules()
                        })

                # Reconnect ESP32-S3-CAM if unattached
                if hw_manager.esp32s3_port and (not hw_manager.esp32s3_ser or not hw_manager.esp32s3_ser.is_open):
                    ser = await hw_manager.connect_port(hw_manager.esp32s3_port)
                    if ser:
                        hw_manager.esp32s3_ser = ser
                        hw_manager.esp32s3_connected = True
                        logger.info(f"✨ [PnP DETECT] ESP32-S3-CAM attached on {hw_manager.esp32s3_port}")
                        await manager.broadcast({
                            "type": "device_status",
                            "status": "connected",
                            "port": hw_manager.current_port,
                            "modules": get_dynamic_modules()
                        })

            # 2. Read from ESP-12E (Wearable Back: Pitch)
            if hw_manager.esp12e_ser and hw_manager.esp12e_ser.is_open:
                try:
                    in_w = hw_manager.esp12e_ser.in_waiting
                    if in_w > 0:
                        raw = hw_manager.esp12e_ser.read(in_w).decode("utf-8", errors="ignore")
                        buf_12e += raw
                        if len(buf_12e) > 4096:
                            buf_12e = buf_12e[-512:]
                            hw_manager.esp12e_ser.reset_input_buffer()

                        if "\n" in buf_12e:
                            lines = buf_12e.split("\n")
                            buf_12e = lines[-1]
                            for l in reversed(lines[:-1]):
                                parsed = parse_multi_node_frame(l)
                                if parsed and parsed.get("pitch") is not None:
                                    hw_manager.fusion.ingest_esp12e(parsed, hw_manager.esp12e_port)
                                    # Fallback: If legacy board still has valid distance and ESP32-S3 hasn't sent distance yet
                                    if parsed.get("distance") is not None:
                                        now_t = time.time()
                                        if (hw_manager.fusion.esp32s3_data is None) or (now_t - hw_manager.fusion.esp32s3_rx_time > 2.0):
                                            hw_manager.fusion.ingest_esp32s3({"distance": parsed["distance"], "node": "esp12e_fallback"}, hw_manager.esp12e_port)
                                    break
                except (serial.SerialException, OSError) as e:
                    logger.warning(f"⚠️ [PnP] ESP-12E disconnect: {e}")
                    try:
                        hw_manager.esp12e_ser.close()
                    except Exception:
                        pass
                    hw_manager.esp12e_ser = None
                    hw_manager.esp12e_connected = False

            # 3. Read from ESP32-S3-CAM (Desk Gateway: Distance, Vision, Actuators)
            if hw_manager.esp32s3_ser and hw_manager.esp32s3_ser.is_open:
                try:
                    in_w = hw_manager.esp32s3_ser.in_waiting
                    if in_w > 0:
                        raw = hw_manager.esp32s3_ser.read(in_w).decode("utf-8", errors="ignore")
                        if in_w > 512:
                            # Discard stale buffer to ensure pure 0ms latency
                            hw_manager.esp32s3_ser.reset_input_buffer()
                            buf_s3 = raw[-256:] if len(raw) > 256 else raw
                        else:
                            buf_s3 += raw

                        if len(buf_s3) > 1024:
                            buf_s3 = buf_s3[-256:]

                        if "\n" in buf_s3:
                            lines = buf_s3.split("\n")
                            buf_s3 = lines[-1]
                            for l in reversed(lines[:-1]):
                                l_str = l.strip()
                                if l_str.startswith("[ESP32S3"):
                                    logger.info(f"📟 {l_str}")
                                parsed = parse_multi_node_frame(l)
                                if parsed:
                                    if parsed.get("distance") is not None and parsed.get("pitch") is not None:
                                        hw_manager.fusion.ingest_combined(parsed, hw_manager.esp32s3_port)
                                    elif parsed.get("pitch") is not None and parsed.get("node") == "ESP12E":
                                        hw_manager.fusion.ingest_esp12e(parsed, hw_manager.esp32s3_port)
                                    else:
                                        hw_manager.fusion.ingest_esp32s3(parsed, hw_manager.esp32s3_port)

                                    # Fast-path camera stream URL update (only switch if a valid station IP is reported)
                                    cam_ip = parsed.get("cam_ip")
                                    if cam_ip and cam_ip not in ("", "0.0.0.0", "192.168.4.1"):
                                        vision_pipeline.update_stream_url(f"http://{cam_ip}:81/stream")
                                    break
                except (serial.SerialException, OSError) as e:
                    logger.warning(f"⚠️ [PnP] ESP32-S3 disconnect: {e}")
                    try:
                        hw_manager.esp32s3_ser.close()
                    except Exception:
                        pass
                    hw_manager.esp32s3_ser = None
                    hw_manager.esp32s3_connected = False

            # 4. Ingest MediaPipe Visual Metrics & Check Fused Telemetry
            v_metrics = vision_pipeline.get_metrics()
            if v_metrics:
                hw_manager.fusion.ingest_vision(v_metrics)

            s3_data = hw_manager.fusion.esp32s3_data
            if s3_data:
                cam_ip = s3_data.get("cam_ip")
                if cam_ip and cam_ip not in ("", "0.0.0.0", "192.168.4.1"):
                    vision_pipeline.update_stream_url(f"http://{cam_ip}:81/stream")

            # Live physical heartbeat check (Strict Zero Simulation)
            if hw_manager.fusion.esp12e_rx_time > 0 and (now - hw_manager.fusion.esp12e_rx_time <= 5.0):
                hw_manager.esp12e_connected = True
            else:
                hw_manager.esp12e_connected = False

            if hw_manager.fusion.esp32s3_rx_time > 0 and (now - hw_manager.fusion.esp32s3_rx_time <= 5.0):
                hw_manager.esp32s3_connected = True
            else:
                hw_manager.esp32s3_connected = False

            snapshot = hw_manager.fusion.get_fused_snapshot()
            if snapshot.get("mode") in ("HARDWARE", "HARDWARE_PARTIAL"):
                new_st = snapshot.get("status")
                prev_st = manager.latest_telemetry.get("status")
                seq_changed = hw_manager.fusion.ingest_seq != last_broadcast_seq
                rate_ok = (now - last_broadcast_time) >= 0.05  # Cap steady broadcast at ~20 Hz
                status_changed = bool(new_st and new_st != prev_st)

                if status_changed or (seq_changed and rate_ok):
                    last_broadcast_seq = hw_manager.fusion.ingest_seq
                    last_broadcast_time = now
                    await manager.apply_and_broadcast_fused(snapshot)

                # Hardware Actuator Feedback: Trigger Traffic Light & Buzzer on ESP32-S3
                now_act = time.time()
                if new_st and (new_st != hw_manager.last_status_sent or (now_act - getattr(hw_manager, "_last_act_sync", 0) > 1.5)):
                    hw_manager.last_status_sent = new_st
                    hw_manager._last_act_sync = now_act
                    hw_manager.write_actuator_feedback(new_st)
            else:
                # Strictly Zero Simulation: drop to Standby if no physical data
                if manager.latest_telemetry.get("mode") != "STANDBY":
                    await manager.set_standby_mode()

            await asyncio.sleep(0.02)

        except Exception as loop_err:
            logger.error(f"PnP Dual Loop exception: {loop_err}")
            await asyncio.sleep(1.0)

async def udp_telemetry_listener_loop():
    """
    Listens for incoming Wi-Fi UDP datagram packets on port 8888 from ESP-12E Wearable Node.
    Runs asynchronously on the main loop.
    """
    logger.info("✨ [UDP] Wearable Spine Node UDP listener starting on port 8888...")
    loop = asyncio.get_running_loop()
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        sock.bind(("0.0.0.0", 8888))
        sock.setblocking(False)
        hw_manager.udp_sock = sock
        logger.info("✨ [UDP] Wearable Spine Node UDP listener active on port 8888.")
    except Exception as bind_err:
        logger.warning(f"⚠️ [UDP] Could not bind port 8888: {bind_err}")
        return

    while True:
        try:
            data, addr = await loop.sock_recvfrom(sock, 1024)
            hw_manager.esp12e_addr = addr
            line = data.decode("utf-8", errors="ignore").strip()
            parsed = parse_multi_node_frame(line)
            if parsed and parsed.get("pitch") is not None:
                udp_tag = f"UDP:{addr[0]}"
                hw_manager.fusion.ingest_esp12e(parsed, udp_tag)
                hw_manager.esp12e_connected = True
                hw_manager.esp12e_port = udp_tag
        except asyncio.CancelledError:
            break
        except Exception:
            await asyncio.sleep(0.01)

    sock.close()

async def history_sampler_loop():
    """Appends 1 entry per second to the 60-second sliding history buffer ONLY when real hardware is streaming."""
    while True:
        try:
            now_ms = round(time.time() * 1000)
            cur = manager.latest_telemetry
            # Strictly zero simulation: only log real hardware data
            if cur.get("mode") in ("HARDWARE", "HARDWARE_PARTIAL") and (cur.get("distance") is not None or cur.get("pitch") is not None):
                manager.history_buffer.append({
                    "timestamp": now_ms,
                    "time": time.strftime("%H:%M:%S"),
                    "distance": cur.get("distance"),
                    "pitch": cur.get("pitch"),
                    "status": cur.get("status", "STANDBY")
                })
                if len(manager.history_buffer) > 60:
                    manager.history_buffer.pop(0)
            await asyncio.sleep(1.0)
        except Exception:
            await asyncio.sleep(1.0)

async def supabase_batch_sync_loop():
    """Throttled downsampled sync to Supabase (standalone fallback with change/heartbeat filter)."""
    while True:
        await asyncio.sleep(telemetry_batcher.flush_interval_sec)
        # Flush any buffered HTTP batch ingestion points first
        await telemetry_batcher.flush()
        # If active frontend clients are connected, frontend handles the 5.0s average insert to avoid duplicates!
        if len(manager.active_connections) > 0:
            continue
        if not supabase_client or not manager.active_session_id:
            continue
        try:
            cur = manager.latest_telemetry
            # Strictly zero simulation: only save real hardware frames with valid numeric readings
            dist_val = cur.get("distance")
            pitch_val = cur.get("pitch")
            if (
                cur.get("mode") in ("HARDWARE", "HARDWARE_PARTIAL")
                and dist_val is not None
                and pitch_val is not None
            ):
                await telemetry_batcher.enqueue_and_maybe_flush({
                    "session_id": manager.active_session_id,
                    "distance": round(float(dist_val), 1),
                    "pitch": round(float(pitch_val), 1),
                    "postur_status": cur.get("status", "AMAN"),
                    "ai_fps": round(float(cur.get("ai_fps") or 0.0), 1),
                    "created_at": datetime.now(WIB).isoformat()
                })
        except Exception as db_sync_err:
            logger.debug(f"Supabase batch sync notice: {db_sync_err}")

# =========================================================================
# Lifespan Management
# =========================================================================

@asynccontextmanager
async def lifespan(app: FastAPI):
    watcher_task = asyncio.create_task(pnp_hardware_watcher_loop())
    udp_task = asyncio.create_task(udp_telemetry_listener_loop())
    history_task = asyncio.create_task(history_sampler_loop())
    supabase_task = asyncio.create_task(supabase_batch_sync_loop())
    vision_pipeline.start()
    yield
    watcher_task.cancel()
    udp_task.cancel()
    history_task.cancel()
    supabase_task.cancel()
    await telemetry_batcher.flush(force=True)
    vision_pipeline.stop()
    if hw_manager.esp12e_ser and hw_manager.esp12e_ser.is_open:
        hw_manager.esp12e_ser.close()
    if hw_manager.esp32s3_ser and hw_manager.esp32s3_ser.is_open:
        hw_manager.esp32s3_ser.close()

# =========================================================================
# FastAPI Application & Middlewares
# =========================================================================

app = FastAPI(
    title="TEGAR IoT Dual-Node PnP Gateway",
    description="Dual-Microcontroller Serial Ingestion & Data Fusion Gateway for TEGAR Ergonomics Monitoring",
    version="2.2.0",
    lifespan=lifespan
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(GZipMiddleware, minimum_size=500)

# =========================================================================
# REST Endpoints
# =========================================================================

@app.get("/api/health")
async def health_check():
    return {
        "status": "healthy",
        "active_clients": len(manager.active_connections),
        "hardware_connected": hw_manager.is_connected,
        "esp12e_connected": hw_manager.esp12e_connected,
        "esp32s3_connected": hw_manager.esp32s3_connected,
        "esp12e_port": hw_manager.esp12e_port,
        "esp32s3_port": hw_manager.esp32s3_port,
        "current_port": hw_manager.current_port,
        "mode": manager.latest_telemetry.get("mode"),
        "sync_state": manager.latest_telemetry.get("sync_state"),
        "latest_telemetry": manager.latest_telemetry,
        "server_time_ms": round(time.time() * 1000, 2)
    }

@app.get("/api/telemetry")
async def get_latest_telemetry():
    return manager.latest_telemetry

@app.get("/api/telemetry/history")
async def get_telemetry_history():
    """Returns the last 60 seconds of rolling telemetry for real-time graph rendering."""
    return {
        "points": manager.history_buffer,
        "calibration": manager.calibration
    }

@app.get("/api/telemetry/events")
async def get_recent_events():
    """Returns the in-memory audit log events."""
    return manager.recent_events

@app.get("/api/vision/metrics")
async def get_vision_metrics():
    """Returns the latest MediaPipe pose detection metrics (neck angle, shoulder slope, presence)."""
    return vision_pipeline.get_metrics()

@app.get("/api/vision/stream")
async def get_annotated_vision_stream(mode: Optional[str] = "annotated"):
    """Returns live multipart MJPEG stream with MediaPipe skeleton pose overlay (or raw if mode=raw)."""
    return StreamingResponse(
        vision_pipeline.generate_mjpeg_stream(mode=mode or "annotated"),
        media_type="multipart/x-mixed-replace; boundary=frame",
        headers={
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "Pragma": "no-cache",
            "Expires": "0",
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, OPTIONS",
            "Access-Control-Allow-Headers": "*",
        }
    )

@app.post("/api/actuators/test")
async def test_actuators():
    """Triggers actuator diagnostic routine on ESP32-S3."""
    if hw_manager.esp32s3_ser and hw_manager.esp32s3_ser.is_open:
        try:
            # 1. Send firmware native diagnostic command
            hw_manager.esp32s3_ser.write(b"CMD:TEST_ACTUATORS\n")

            # 2. Also run progressive sequence (compatible with all firmware versions)
            async def _strobe_test():
                for st in ("BAHAYA", "WASPADA", "AMAN"):
                    if hw_manager.esp32s3_ser and hw_manager.esp32s3_ser.is_open:
                        try:
                            hw_manager.esp32s3_ser.write(f"STATUS:{st}\n".encode("utf-8"))
                        except Exception:
                            pass
                    await asyncio.sleep(0.9)
                # Restore previous status
                if hw_manager.esp32s3_ser and hw_manager.esp32s3_ser.is_open and hw_manager.last_status_sent:
                    try:
                        hw_manager.esp32s3_ser.write(f"STATUS:{hw_manager.last_status_sent}\n".encode("utf-8"))
                    except Exception:
                        pass

            asyncio.create_task(_strobe_test())
            return {"status": "ok", "message": "Actuator test sequence dispatched to ESP32-S3 (LEDs & Buzzer)"}
        except Exception as e:
            return {"status": "error", "message": str(e)}
    return {"status": "error", "message": "ESP32-S3 not connected via serial"}

@app.post("/api/actuators/set")
async def set_actuator_status(req: Dict[str, str]):
    """Manually forces STATUS:AMAN, STATUS:WASPADA, or STATUS:BAHAYA to ESP32-S3."""
    st = req.get("status", "STANDBY").upper()
    hw_manager.write_actuator_feedback(st)
    hw_manager.last_status_sent = st
    return {"status": "ok", "applied_status": st}

@app.post("/api/actuators/polarity")
async def set_buzzer_polarity(req: Dict[str, str]):
    """Sets active buzzer polarity to INVERT (Active-Low) or NORMAL (Active-High)."""
    polarity = req.get("polarity", "NORMAL").upper()
    if hw_manager.esp32s3_ser and hw_manager.esp32s3_ser.is_open:
        try:
            cmd = f"CMD:BUZZ_POLARITY={polarity}\n"
            hw_manager.esp32s3_ser.write(cmd.encode("utf-8"))
            return {"status": "ok", "polarity": polarity, "message": f"Buzzer polarity set to {polarity}"}
        except Exception as e:
            return {"status": "error", "message": str(e)}
    return {"status": "error", "message": "ESP32-S3 not connected via serial"}

@app.post("/api/actuators/led-polarity")
async def set_led_polarity(req: Dict[str, str]):
    """Sets Traffic Light LED polarity: NORMAL (Common Cathode / Active-High) or INVERT (Common Anode / Active-Low)."""
    polarity = req.get("polarity", "NORMAL").upper()
    if hw_manager.esp32s3_ser and hw_manager.esp32s3_ser.is_open:
        try:
            cmd = f"CMD:LED_POLARITY={polarity}\n"
            hw_manager.esp32s3_ser.write(cmd.encode("utf-8"))
            return {"status": "ok", "polarity": polarity, "message": f"LED polarity set to {polarity}"}
        except Exception as e:
            return {"status": "error", "message": str(e)}
    return {"status": "error", "message": "ESP32-S3 not connected via serial"}

@app.post("/api/actuators/pin")
async def test_single_pin(req: Dict[str, Any]):
    """Manually drives a specific actuator pin: pin='red'|'yel'|'grn'|'buzzer', state=1|0."""
    pin = req.get("pin", "").lower()
    state = 1 if req.get("state") in (1, "1", True, "on") else 0
    cmd_map = {
        "red": f"CMD:LED_RED={state}\n",
        "yel": f"CMD:LED_YEL={state}\n",
        "grn": f"CMD:LED_GRN={state}\n",
        "buzzer": f"CMD:BUZZER={'ON' if state else 'OFF'}\n",
    }
    cmd = cmd_map.get(pin)
    if not cmd:
        return {"status": "error", "message": f"Unknown pin '{pin}', choose from: red, yel, grn, buzzer"}

    dispatched = []
    # If buzzer, dispatch to ESP-12E Wearable Spine Node via UDP
    if pin == "buzzer":
        if hasattr(hw_manager, "udp_sock") and hasattr(hw_manager, "esp12e_addr") and hw_manager.esp12e_addr:
            try:
                udp_cmd = f"CMD:BUZZ={state}\n".encode("utf-8")
                hw_manager.udp_sock.sendto(udp_cmd, hw_manager.esp12e_addr)
                dispatched.append("ESP-12E (Wearable UDP)")
            except Exception as e:
                logger.warning(f"UDP buzzer dispatch error: {e}")

    # Dispatch to ESP32-S3 via Serial
    if hw_manager.esp32s3_ser and hw_manager.esp32s3_ser.is_open:
        try:
            hw_manager.esp32s3_ser.write(cmd.encode("utf-8"))
            dispatched.append("ESP32-S3 (Desk Node)")
        except Exception as e:
            return {"status": "error", "message": str(e)}

    return {"status": "ok", "pin": pin, "state": state, "targets": dispatched}

@app.post("/api/actuators/strobe")
async def strobe_actuators():
    """Triggers diagnostic strobe sweep across Red, Yellow, Green (ESP32-S3) and Buzzer (ESP-12E)."""
    dispatched = []
    # Trigger buzzer chirp on ESP-12E Wearable Node via UDP
    if hasattr(hw_manager, "udp_sock") and hasattr(hw_manager, "esp12e_addr") and hw_manager.esp12e_addr:
        try:
            hw_manager.udp_sock.sendto(b"CMD:BUZZ=1\n", hw_manager.esp12e_addr)
            loop = asyncio.get_running_loop()
            loop.call_later(0.5, lambda: hw_manager.udp_sock.sendto(b"CMD:BUZZ=0\n", hw_manager.esp12e_addr))
            dispatched.append("ESP-12E (UDP Buzzer Chirp)")
        except Exception:
            pass

    if hw_manager.esp32s3_ser and hw_manager.esp32s3_ser.is_open:
        try:
            hw_manager.esp32s3_ser.write(b"CMD:STROBE\n")
            dispatched.append("ESP32-S3 (Desk Traffic Light)")
            return {"status": "ok", "message": "Strobe test dispatched", "targets": dispatched}
        except Exception as e:
            return {"status": "error", "message": str(e)}

    if dispatched:
        return {"status": "ok", "message": "Strobe test dispatched", "targets": dispatched}
    return {"status": "error", "message": "Hardware not connected"}

@app.post("/api/camera/flip")
async def flip_camera(req: Dict[str, Any]):
    """Adjusts camera vertical flip (vflip: 0 or 1) and horizontal mirror (hmirror: 0 or 1)."""
    vflip = req.get("vflip", 0)
    hmirror = req.get("hmirror", 0)
    if hw_manager.esp32s3_ser and hw_manager.esp32s3_ser.is_open:
        try:
            cmd = f"CMD:VFLIP={vflip}\nCMD:HMIRROR={hmirror}\n"
            hw_manager.esp32s3_ser.write(cmd.encode("utf-8"))
            return {"status": "ok", "vflip": vflip, "hmirror": hmirror}
        except Exception as e:
            return {"status": "error", "message": str(e)}
    return {"status": "error", "message": "ESP32-S3 not connected via serial"}

@app.get("/api/insights/prediction")
async def get_insights_prediction(user_id: Optional[str] = None):
    """
    Returns real Machine Learning forecast for peak fatigue hours (08:00 - 17:00)
    and actionable ergonomic coaching recommendations (cached for INSIGHTS_CACHE_TTL_SEC).
    """
    cache_key = user_id or "_local"
    now = time.time()
    cached = _insights_cache.get(cache_key)
    if cached and (now - cached[0]) < INSIGHTS_CACHE_TTL_SEC:
        return cached[1]

    logs = []
    if supabase_client and user_id:
        def _fetch_logs():
            return (
                supabase_client.table("telemetry_logs")
                .select("distance,pitch,postur_status,ai_fps,created_at")
                .order("created_at", desc=True)
                .limit(500)
                .execute()
            )
        try:
            res = await asyncio.to_thread(_fetch_logs)
            if res.data:
                logs = res.data
        except Exception as e:
            logger.debug(f"Error fetching logs for ML: {e}")

    if not logs:
        now_iso = datetime.now(WIB).isoformat()
        logs = [
            {
                "distance": p.get("distance"),
                "pitch": p.get("pitch"),
                "postur_status": p.get("status", "AMAN"),
                "created_at": now_iso
            }
            for p in manager.history_buffer
            if p.get("distance") is not None or p.get("pitch") is not None
        ]

    forecast = ml_predictor.compute_hourly_fatigue_forecast(logs)
    _insights_cache[cache_key] = (now, forecast)
    if supabase_client and user_id:
        asyncio.create_task(ml_predictor.sync_prediction_to_supabase(user_id, forecast))
    return forecast

@app.post("/api/telemetry/calibrate")
async def calibrate_sensor(req: CalibrationRequest):
    """
    1-Click Recalibration:
    Sets current posture as the ergonomic zero-point baseline.
    Protected against out-of-range sensor timeouts (e.g. 999.0 cm or <= 0).
    """
    raw_dist = manager.latest_telemetry.get("raw_distance")
    raw_pitch = manager.latest_telemetry.get("raw_pitch")

    # Guard: Do not calibrate offset if distance is out of range, clear space, or invalid
    if raw_dist is None or raw_dist >= 200.0 or raw_dist <= 0.0 or raw_dist == 999.0:
        dist_offset = 0.0
    else:
        dist_offset = round(raw_dist - (req.target_distance or 50.0), 1)

    if raw_pitch is None:
        pitch_offset = 0.0
    else:
        pitch_offset = round(raw_pitch, 1)

    manager.calibration.update({
        "baseline_distance": req.target_distance or 50.0,
        "distance_offset": dist_offset,
        "pitch_offset": pitch_offset,
        "is_calibrated": True,
        "last_calibrated_at": time.strftime("%Y-%m-%d %H:%M:%S")
    })

    hw_manager.fusion.set_calibration(
        req.target_distance or 50.0,
        dist_offset,
        pitch_offset
    )

    log_desc = f"Sensors calibrated to ideal upright position: Pitch offset {pitch_offset}°, Distance offset {dist_offset} cm."
    cal_event = {
        "id": int(time.time() * 1000),
        "time": time.strftime("%H:%M:%S"),
        "badge": "CALIBRATE",
        "desc": log_desc
    }
    manager.recent_events.insert(0, cal_event)

    await manager.broadcast({
        "type": "calibration_updated",
        "calibration": manager.calibration,
        "event": cal_event
    })

    if supabase_client and req.user_id:
        def _upsert_calibration():
            supabase_client.table("calibration_settings").upsert({
                "user_id": req.user_id,
                "baseline_distance": req.target_distance or 50.0,
                "distance_offset": dist_offset,
                "pitch_offset": pitch_offset,
                "is_calibrated": True
            }).execute()
        try:
            await asyncio.to_thread(_upsert_calibration)
        except Exception as e:
            logger.debug(f"Supabase calibration save: {e}")

    return {
        "success": True,
        "message": "Calibration successfully applied across dual nodes",
        "calibration": manager.calibration
    }

@app.get("/api/devices")
async def list_devices():
    """Lists system COM ports and identifies connected dual microcontrollers dynamically."""
    ports = await asyncio.to_thread(hw_manager.scan_usb_ports)
    hw_manager.auto_assign_ports()

    return {
        "hardware_connected": hw_manager.is_connected,
        "esp12e_connected": hw_manager.esp12e_connected,
        "esp32s3_connected": hw_manager.esp32s3_connected,
        "esp12e_port": hw_manager.esp12e_port,
        "esp32s3_port": hw_manager.esp32s3_port,
        "active_port": hw_manager.current_port,
        "active_device": hw_manager.esp32s3_info if hw_manager.esp32s3_connected else hw_manager.esp12e_info,
        "modules": get_dynamic_modules(),
        "available_ports": ports
    }

@app.post("/api/devices/scan")
async def scan_devices_endpoint():
    """Triggered by 'Scan Devices' button in web UI. Re-scans all ports and attempts dual handshake."""
    try:
        ports = hw_manager.scan_usb_ports()
        hw_manager.auto_assign_ports()

        # Attempt connection to newly assigned ports
        if hw_manager.esp32s3_port and (not hw_manager.esp32s3_ser or not hw_manager.esp32s3_ser.is_open):
            s = await hw_manager.connect_port(hw_manager.esp32s3_port)
            if s:
                hw_manager.esp32s3_ser = s
                hw_manager.esp32s3_connected = True

        if hw_manager.esp12e_port and (not hw_manager.esp12e_ser or not hw_manager.esp12e_ser.is_open):
            s = await hw_manager.connect_port(hw_manager.esp12e_port)
            if s:
                hw_manager.esp12e_ser = s
                hw_manager.esp12e_connected = True

        # Broadcast update to UI clients
        await manager.broadcast({
            "type": "device_status",
            "status": "connected" if hw_manager.is_connected else "detected",
            "port": hw_manager.current_port,
            "device": hw_manager.esp32s3_info if hw_manager.esp32s3_connected else hw_manager.esp12e_info,
            "modules": get_dynamic_modules()
        })

        return {
            "success": True,
            "detected": hw_manager.is_connected,
            "port": hw_manager.current_port,
            "esp12e_port": hw_manager.esp12e_port,
            "esp32s3_port": hw_manager.esp32s3_port,
            "esp12e_connected": hw_manager.esp12e_connected,
            "esp32s3_connected": hw_manager.esp32s3_connected,
            "device": hw_manager.esp32s3_info,
            "modules": get_dynamic_modules(),
            "ports_found": len(ports)
        }
    except Exception as scan_err:
        logger.error(f"Error in scan_devices_endpoint: {scan_err}")
        return {
            "success": False,
            "error": str(scan_err),
            "modules": get_dynamic_modules(),
            "ports_found": 0
        }

# =========================================================================
# Session Lifecycle & Telemetry Ingestion Endpoints (Supabase 6 Tables)
# =========================================================================

@app.post("/api/sessions/start")
async def start_session_endpoint(req: SessionStartRequest):
    """Starts a monitoring session in public.sessions (non-blocking Supabase I/O)."""
    session_id = str(uuid.uuid4())
    manager.active_session_id = session_id
    manager.active_user_id = req.user_id

    if not supabase_client:
        return {"success": True, "session_id": session_id, "mock": True}

    def _create_session_sync() -> Tuple[str, Optional[str]]:
        nonlocal session_id
        device_id = None
        try:
            dev_res = supabase_client.table("devices").select("id").eq("user_id", req.user_id).limit(1).execute()
            if dev_res.data and len(dev_res.data) > 0:
                device_id = dev_res.data[0]["id"]
            else:
                try:
                    new_dev = supabase_client.table("devices").insert({
                        "user_id": req.user_id,
                        "device_name": req.device_name or "Dual-Node (ESP-12E + ESP32-S3)",
                        "mac_address": req.mac_address or f"DUAL-{uuid.uuid4().hex[:8].upper()}",
                        "is_active": True
                    }).execute()
                    if new_dev.data and len(new_dev.data) > 0:
                        device_id = new_dev.data[0]["id"]
                except Exception as dev_err:
                    logger.debug(f"Device registration handled by frontend: {dev_err}")
        except Exception as dev_lookup_err:
            logger.debug(f"Device query note: {dev_lookup_err}")

        sess_res = supabase_client.table("sessions").insert({
            "id": session_id,
            "user_id": req.user_id,
            "device_id": device_id,
            "status": "ACTIVE"
        }).execute()
        if sess_res.data and len(sess_res.data) > 0:
            session_id = sess_res.data[0]["id"]
        return session_id, device_id

    try:
        session_id, device_id = await asyncio.to_thread(_create_session_sync)
        manager.active_session_id = session_id
        logger.info(f"✨ [SESSION] Started new monitoring session {session_id} for user {req.user_id}")
        return {"success": True, "session_id": session_id, "device_id": device_id}
    except Exception as e:
        logger.error(f"Error starting session in Supabase: {e}")
        return {"success": True, "session_id": session_id, "warning": str(e)}

@app.post("/api/sessions/close")
async def close_session_endpoint(req: SessionCloseRequest):
    """Closes an active session with final duration and compliance rate."""
    if manager.active_session_id == req.session_id:
        manager.active_session_id = None

    await telemetry_batcher.flush(force=True)

    if not supabase_client:
        return {"success": True, "message": "Closed locally"}

    def _close_session_sync():
        now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        supabase_client.table("sessions").update({
            "end_time": now_iso,
            "total_duration_seconds": req.total_duration_seconds or 0,
            "compliance_rate": round(req.compliance_rate or 100.0, 2),
            "status": req.status or "COMPLETED"
        }).eq("id", req.session_id).execute()

    try:
        await asyncio.to_thread(_close_session_sync)
        logger.info(f"🏁 [SESSION] Closed session {req.session_id} (Status: {req.status}, Compliance: {req.compliance_rate}%)")
        return {"success": True, "message": "Session closed successfully"}
    except Exception as e:
        logger.error(f"Error closing session in Supabase: {e}")
        return {"success": False, "error": str(e)}

@app.post("/api/telemetry/log-batch")
async def log_telemetry_batch_endpoint(req: TelemetryBatchRequest):
    """Batch ingestion endpoint with window downsampling and Supabase write throttling."""
    if not req.points:
        return {"success": True, "inserted": 0}

    try:
        now_iso = datetime.now(WIB).isoformat()
        records = [
            {
                "session_id": req.session_id,
                "distance": round(float(p["distance"]), 1),
                "pitch": round(float(p["pitch"]), 1),
                "postur_status": p.get("postur_status", "AMAN"),
                "ai_fps": round(float(p.get("ai_fps", 0.0)), 1),
                "created_at": p.get("created_at") or now_iso
            }
            for p in req.points
            if p.get("distance") is not None and p.get("pitch") is not None
        ]
        if not records:
            return {"success": True, "inserted": 0}

        # Downsample window to 1 summary record when multiple raw samples are submitted
        if len(records) > 1:
            avg_dist = round(sum(r["distance"] for r in records) / len(records), 1)
            avg_pitch = round(sum(r["pitch"] for r in records) / len(records), 1)
            avg_fps = round(sum(r["ai_fps"] for r in records) / len(records), 1)
            dominant_status = "AMAN"
            if any(r["postur_status"] == "BAHAYA" for r in records):
                dominant_status = "BAHAYA"
            elif any(r["postur_status"] == "WASPADA" for r in records):
                dominant_status = "WASPADA"
            summary_record = {
                "session_id": req.session_id,
                "distance": avg_dist,
                "pitch": avg_pitch,
                "postur_status": dominant_status,
                "ai_fps": avg_fps,
                "created_at": records[-1]["created_at"]
            }
        else:
            summary_record = records[0]

        if not supabase_client:
            return {"success": True, "inserted": 0, "buffered": 1}

        asyncio.create_task(telemetry_batcher.enqueue_and_maybe_flush(summary_record))
        return {"success": True, "inserted": 1}
    except Exception as e:
        logger.debug(f"Telemetry batch insert notice: {e}")
        return {"success": False, "error": str(e)}

@app.post("/api/audit/log")
async def log_audit_endpoint(req: PostureAuditRequest):
    """Inserts a posture incident into public.posture_audit_logs asynchronously."""
    if not supabase_client:
        return {"success": True}

    def _insert_audit():
        try:
            supabase_client.table("posture_audit_logs").insert({
                "session_id": req.session_id,
                "event_type": req.event_type,
                "description": req.description,
                "severity": req.severity
            }).execute()
        except Exception:
            pass
    asyncio.create_task(asyncio.to_thread(_insert_audit))
    return {"success": True}

# =========================================================================
# WebSocket Live Telemetry Endpoint
# =========================================================================

@app.websocket("/ws/telemetry")
async def websocket_telemetry_endpoint(websocket: WebSocket):
    await manager.connect(websocket)
    try:
        while True:
            text = await websocket.receive_text()
            if not text:
                continue
            try:
                data = json.loads(text)
                if isinstance(data, dict):
                    action = data.get("action")
                    if action == "set_session":
                        manager.active_session_id = data.get("session_id")
                        manager.active_user_id = data.get("user_id")
                        logger.info(f"🔗 [WS] Bound active session: {manager.active_session_id}")
                    elif data.get("type") == "telemetry" and data.get("mode") in ("HARDWARE", "HARDWARE_PARTIAL"):
                        # Ingest and broadcast external fused packet from bridge.py
                        await manager.apply_and_broadcast_fused(data)
                    else:
                        await manager.broadcast(data, sender=websocket)
            except json.JSONDecodeError:
                pass
    except WebSocketDisconnect:
        manager.disconnect(websocket)
    except Exception:
        manager.disconnect(websocket)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
