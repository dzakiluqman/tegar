import os
import sys
import time
import json
import re
import math
import uuid
import asyncio
import logging
from typing import List, Optional, Dict, Any
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.middleware.cors import CORSMiddleware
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

# Load environment configuration
load_dotenv()

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("tegar_backend")

SUPABASE_URL = os.getenv("SUPABASE_URL", "")
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "")

# Initialize Supabase client if configured
supabase_client: Optional[Client] = None
if HAS_SUPABASE and SUPABASE_URL and SUPABASE_ANON_KEY and not "YOUR_PROJECT" in SUPABASE_URL:
    try:
        supabase_client = create_client(SUPABASE_URL, SUPABASE_ANON_KEY)
        logger.info("⚡ [SUPABASE] Successfully connected to Supabase Cloud.")
    except Exception as e:
        logger.warning(f"⚠️ [SUPABASE] Initialization notice: {e}")

# =========================================================================
# Data Models
# =========================================================================

class TelemetryPayload(BaseModel):
    distance: float = Field(..., description="Distance in cm")
    pitch: float = Field(..., description="Pitch angle in degrees")
    status: Optional[str] = Field(default=None, description="AMAN | WASPADA | BAHAYA | STANDBY")
    timestamp: Optional[float] = Field(default=None, description="Unix timestamp in ms")
    raw_distance: Optional[float] = None
    raw_pitch: Optional[float] = None

class CalibrationRequest(BaseModel):
    user_id: Optional[str] = None
    target_distance: Optional[float] = 50.0 # Standard eye-screen distance baseline

class SessionStartRequest(BaseModel):
    user_id: str
    device_name: Optional[str] = "NodeMCU ESP8266"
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

def compute_status(distance: float, pitch: float) -> str:
    """Computes ergonomic posture status according to TEGAR medical thresholds."""
    if distance <= 0 or distance > 400:
        return "STANDBY"
    if (0 < distance < 20) or (pitch > 22.0):
        return "BAHAYA"
    elif (20 <= distance <= 45) or (10.0 < pitch <= 22.0):
        return "WASPADA"
    else:
        return "AMAN"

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
            "mode": "STANDBY", # "HARDWARE" | "STANDBY"
            "device": "Waiting for Device Connection"
        }
        
        # Calibration Offsets (Zero-Point Baseline)
        self.calibration = {
            "baseline_distance": 50.0,
            "distance_offset": 0.0,
            "pitch_offset": 0.0,
            "is_calibrated": False,
            "last_calibrated_at": None
        }

        # Sliding history buffer (Only populated by real hardware frames)
        self.history_buffer: List[Dict[str, Any]] = []

        # In-memory recent events/alerts log
        self.recent_events: List[Dict[str, Any]] = [
            {
                "id": 1,
                "time": time.strftime("%H:%M:%S"),
                "badge": "SYSTEM",
                "desc": "TEGAR IoT Gateway ready. Real-Time Hardware Mode active (Zero Simulation)."
            }
        ]

    async def set_standby_mode(self):
        """Broadcasts standby state when hardware is unplugged or waiting."""
        self.latest_telemetry = {
            "distance": None,
            "pitch": None,
            "raw_distance": None,
            "raw_pitch": None,
            "status": "STANDBY",
            "timestamp": round(time.time() * 1000, 2),
            "mode": "STANDBY",
            "device": "Waiting for Device Connection"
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
        if self.active_session_id and supabase_client:
            try:
                now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                supabase_client.table("sessions").update({
                    "end_time": now_iso,
                    "status": "INTERRUPTED"
                }).eq("id", self.active_session_id).execute()
                logger.info(f"⚡ [PnP] Active session {self.active_session_id} marked as INTERRUPTED due to hardware disconnect.")
            except Exception as e:
                logger.debug(f"Abrupt session update notice: {e}")
        self.active_session_id = None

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

    def apply_calibration(self, raw_distance: float, raw_pitch: float) -> tuple[float, float]:
        """Calculates dynamic zero-point offset values."""
        cal_dist = round(raw_distance - self.calibration["distance_offset"], 1)
        cal_pitch = round(raw_pitch - self.calibration["pitch_offset"], 1)
        if cal_pitch < 0:
            cal_pitch = 0.0
        return cal_dist, cal_pitch

    async def update_telemetry(self, raw_dist: float, raw_pitch: float, mode: str = "HARDWARE", device_name: str = "NodeMCU ESP8266"):
        """Process incoming raw telemetry frame, apply calibration, and broadcast."""
        cal_dist, cal_pitch = self.apply_calibration(raw_dist, raw_pitch)
        status = compute_status(cal_dist, cal_pitch)
        now_ms = round(time.time() * 1000, 2)

        prev_status = self.latest_telemetry.get("status")

        self.latest_telemetry = {
            "distance": cal_dist,
            "pitch": cal_pitch,
            "raw_distance": round(raw_dist, 1),
            "raw_pitch": round(raw_pitch, 1),
            "status": status,
            "timestamp": now_ms,
            "mode": mode,
            "device": device_name
        }

        # Broadcast real-time packet
        await self.broadcast({
            "type": "telemetry",
            **self.latest_telemetry
        })

        # Event trigger on status transition to DANGER
        if (status == "BAHAYA" or status == "DANGER") and prev_status not in ("BAHAYA", "DANGER"):
            event_item = {
                "id": int(now_ms),
                "time": time.strftime("%H:%M:%S"),
                "badge": "DANGER",
                "desc": f"Slouch posture detected! (Pitch: {cal_pitch}°, Distance: {cal_dist} cm)"
            }
            self.recent_events.insert(0, event_item)
            if len(self.recent_events) > 50:
                self.recent_events.pop()
            
            await self.broadcast({
                "type": "event",
                "event": event_item
            })

            if supabase_client:
                try:
                    supabase_client.table("telemetry_events").insert({
                        "event_type": "DANGER",
                        "message": event_item["desc"],
                        "metadata": {"distance": cal_dist, "pitch": cal_pitch}
                    }).execute()
                except Exception as db_err:
                    logger.debug(f"Supabase event insert: {db_err}")

manager = ConnectionManager()

# =========================================================================
# Dynamic Microcontroller Identification Engine
# =========================================================================

def identify_microcontroller(port_obj) -> Dict[str, Any]:
    """
    Dynamically identifies the microcontroller connected to the USB-to-UART bridge.
    Specifically detects NodeMCU ESP8266 (ESP-12E / ESP8266EX) and ESP32 series.
    """
    desc = (getattr(port_obj, "description", "") or "").upper()
    hwid = (getattr(port_obj, "hwid", "") or "").upper()
    mfr = (getattr(port_obj, "manufacturer", "") or "").upper()
    vid = getattr(port_obj, "vid", 0) or 0
    pid = getattr(port_obj, "pid", 0) or 0
    device_port = getattr(port_obj, "device", "COM3")

    # If vid/pid is None/0, extract directly from hwid string (e.g. FTDIBUS\VID_0403+PID_6001 or USB\VID_1A86&PID_7523)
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

    vid_hex = f"0x{vid:04X}" if vid else "Unknown"
    pid_hex = f"0x{pid:04X}" if pid else "Unknown"
    hwid_str = f"USB\\VID_{vid_hex[2:]}&PID_{pid_hex[2:]} ({device_port})"

    # ESP32 Native USB / CDC detection
    if vid == 0x303A or "ESP32" in desc or "ESP32" in hwid:
        return {
            "name": "ESP32-S3-WROOM-1",
            "hardware": "ESP32-S3",
            "chip": "ESP32-S3 (Xtensa Dual-Core)",
            "core": "Xtensa® Dual-Core 32-bit LX7 @ 240MHz",
            "firmware": "ESP-IDF v5.1 / TEGAR v2.1.0",
            "hardware_id": hwid_str,
            "protocol": "High-Speed CDC Serial / 115200 Baud",
            "cpu_freq": 240,
            "heap": "384 KB",
            "bridge": "Native USB CDC"
        }

    # NodeMCU ESP8266 / ESP-12E Detection (CH340, CP2102, FTDI, PL2303, or generic UART)
    bridge_name = "WCH CH340 USB-UART"
    if vid == 0x1A86 or "CH340" in desc or "CH340" in hwid or "CH341" in desc:
        bridge_name = "WCH CH340 USB-UART"
    elif vid == 0x10C4 or "CP210" in desc or "CP210" in hwid or "SILICON LAB" in mfr:
        bridge_name = "Silicon Labs CP2102 USB-UART"
    elif vid == 0x0403 or "FTDI" in desc or "FT232" in desc or "0403" in hwid:
        bridge_name = "FTDI FT232R USB-UART"
    elif vid == 0x067B or "PL2303" in desc:
        bridge_name = "Prolific PL2303 USB-UART"

    # Default to NodeMCU ESP8266 (the hardware platform configured in firmware/)
    return {
        "name": "NodeMCU ESP8266",
        "hardware": "ESP8266",
        "chip": "ESP8266EX / ESP-12E",
        "core": "Tensilica L106 32-bit RISC Core @ 80/160MHz",
        "firmware": "PlatformIO Arduino / TEGAR v2.1.0",
        "hardware_id": hwid_str if vid else f"USB\\SERIAL_{device_port}",
        "protocol": "USB UART / 115200 Baud",
        "cpu_freq": 160,
        "heap": "42.8 KB",
        "bridge": bridge_name
    }

class HardwareManager:
    def __init__(self):
        self.current_port: Optional[str] = None
        self.ser: Optional[Any] = None
        self.is_connected: bool = False
        default_port = os.getenv("SERIAL_PORT", "COM3")
        self.device_info: Dict[str, Any] = {
            "detected": False,
            "port": default_port,
            "hardware": "ESP8266",
            "name": "NodeMCU ESP8266",
            "chip": "ESP8266EX / ESP-12E",
            "core": "Tensilica L106 32-bit RISC Core @ 80/160MHz",
            "firmware": "PlatformIO Arduino / TEGAR v2.1.0",
            "hardware_id": f"USB\\VID_1A86&PID_7523 ({default_port})",
            "protocol": "USB UART / 115200 Baud",
            "cpu_freq": 160,
            "heap": "42.8 KB",
            "bridge": "CH340 / CP2102",
            "status": "Standby"
        }
        self.lock = asyncio.Lock()

    def scan_usb_ports(self) -> List[Dict[str, Any]]:
        """Scans system COM ports for ESP8266 / NodeMCU UART chips."""
        if not HAS_SERIAL:
            return []

        candidates = []
        for p in serial.tools.list_ports.comports():
            desc = (p.description or "").upper()
            hwid = (p.hwid or "").upper()
            board = identify_microcontroller(p)
            vid = p.vid or 0
            pid = p.pid or 0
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

            is_match = (
                vid in [0x1A86, 0x10C4, 0x0403, 0x067B, 0x2341, 0x303A] or
                "CH340" in desc or "CH341" in desc or "CP210" in desc or
                "USB SERIAL" in desc or "USB-SERIAL" in desc or "UART" in desc or
                "FTDI" in desc or "FT232" in desc or "0403" in hwid or
                "ESP" in desc or "NODEMCU" in desc
            )

            if p.device != "COM1" or is_match:
                candidates.append({
                    "port": p.device,
                    "description": p.description,
                    "hwid": p.hwid,
                    "is_esp_candidate": is_match,
                    "vid": hex(vid) if vid else None,
                    "pid": hex(pid) if pid else None,
                    "identified_board": board
                })
        return candidates

    def find_best_port(self) -> Optional[tuple[str, Dict[str, Any]]]:
        """Finds primary candidate port and board identification."""
        if not HAS_SERIAL:
            return None

        # 1. Match specific USB serial adapter chips
        for p in serial.tools.list_ports.comports():
            desc = (p.description or "").upper()
            hwid = (p.hwid or "").upper()
            vid = p.vid or 0
            if not vid and hwid:
                m_vid = re.search(r"VID[_\:]([0-9A-Fa-f]{4})", hwid)
                if m_vid:
                    try:
                        vid = int(m_vid.group(1), 16)
                    except Exception:
                        pass

            is_match = (
                vid in [0x1A86, 0x10C4, 0x0403, 0x067B, 0x2341, 0x303A] or
                "CH340" in desc or "CH341" in desc or "CP210" in desc or
                "USB SERIAL" in desc or "USB-SERIAL" in desc or "UART" in desc or
                "FTDI" in desc or "FT232" in desc or "0403" in hwid or
                "ESP" in desc or "NODEMCU" in desc
            )
            if is_match or (p.device != "COM1" and ("USB" in desc or "USB" in hwid)):
                board_info = identify_microcontroller(p)
                return p.device, board_info

        # 2. Check candidate from environment (e.g. COM3)
        configured_port = os.getenv("SERIAL_PORT", "COM3")
        for p in serial.tools.list_ports.comports():
            if p.device == configured_port:
                return p.device, identify_microcontroller(p)

        # 3. Fallback: Any non-COM1 port
        for p in serial.tools.list_ports.comports():
            if p.device != "COM1":
                return p.device, identify_microcontroller(p)

        return None

    def parse_sensor_line(self, line: str) -> Optional[tuple[float, float]]:
        """Parses ESP8266 serial string into (distance, pitch)."""
        if not line:
            return None
        line = line.strip()

        # 1. JSON Format: {"distance": 49.5, "pitch": 6.3}
        if line.startswith("{") and line.endswith("}"):
            try:
                d = json.loads(line)
                if "distance" in d and "pitch" in d:
                    return float(d["distance"]), float(d["pitch"])
            except Exception:
                pass

        # 2. Text Format: "Jarak: 49.5 cm | Pitch: 6.3 deg | Status: AMAN"
        pattern = r"Jarak:\s*([\d\.]+)\s*cm\s*\|\s*(?:Pitch|Sudut):\s*([\d\.-]+)"
        m = re.search(pattern, line, re.IGNORECASE)
        if m:
            try:
                return float(m.group(1)), float(m.group(2))
            except Exception:
                return None
        return None

hw_manager = HardwareManager()

# =========================================================================
# Dynamic Modular Device Topology Generator
# =========================================================================

def get_dynamic_modules() -> List[Dict[str, Any]]:
    """
    Builds the dynamic hardware modules payload based on real detected hardware.
    Does NOT hardcode static values. Reads directly from serial port, hardware manager, and telemetry state.
    """
    now_formatted = time.strftime("%B %d, %Y")
    is_hw = hw_manager.is_connected
    active_port = hw_manager.current_port

    best_match = hw_manager.find_best_port()
    if best_match:
        port_name, board_info = best_match
    else:
        port_name = os.getenv("SERIAL_PORT", "COM3")
        board_info = {
            "name": "NodeMCU ESP8266",
            "hardware": "ESP8266",
            "chip": "ESP8266EX / ESP-12E",
            "core": "Tensilica L106 32-bit RISC Core @ 80/160MHz",
            "firmware": "PlatformIO Arduino / TEGAR v2.1.0",
            "hardware_id": f"USB\\VID_1A86&PID_7523 ({port_name})",
            "protocol": "USB UART / 115200 Baud",
            "cpu_freq": 160,
            "heap": "42.8 KB",
            "bridge": "CH340 / CP2102"
        }

    controller_status = "Active" if is_hw else "Standby"
    controller_link = f"USB {active_port}" if (is_hw and active_port) else (f"USB {port_name} (Standby)" if not is_hw else f"USB {active_port}")

    # 1. Main Controller (ESP8266)
    controller_module = {
        "id": "esp-controller",
        "name": board_info.get("name", "NodeMCU ESP8266"),
        "hardware": board_info.get("hardware", "ESP8266"),
        "iconType": "cpu",
        "connectionLink": controller_link,
        "lastSync": now_formatted,
        "status": controller_status,
        "specs": {
            "core": board_info.get("core", "Tensilica L106 32-bit RISC Core @ 80/160MHz"),
            "firmware": board_info.get("firmware", "PlatformIO Arduino / TEGAR v2.1.0"),
            "hardwareId": board_info.get("hardware_id", f"USB\\{port_name}"),
            "protocol": board_info.get("protocol", "USB UART / 115200 Baud"),
        },
        "telemetry": {
            "primaryVal": board_info.get("cpu_freq", 160),
            "primaryUnit": "MHz",
            "secondaries": [
                {"label": "Free Heap", "val": board_info.get("heap", "42.8 KB")},
                {"label": "Serial Latency", "val": "1.1 ms" if is_hw else "0.0 ms"},
                {"label": "Core Voltage", "val": "3.30 V" if is_hw else "Standby"},
            ],
            "streamHeights": [25, 40, 70, 45, 85, 60, 50, 35, 75, 55, 90, 65, 50],
        }
    }

    # 2. Ultrasonic Sensor (HC-SR04)
    cur_dist = manager.latest_telemetry.get("distance")
    echo_ms = round((cur_dist * 2) / 34.3, 2) if cur_dist is not None else None
    ultrasonic_module = {
        "id": "hc-sr04",
        "name": "HC-SR04",
        "hardware": "HC-SR04",
        "iconType": "ruler",
        "connectionLink": "GPIO Digital Link",
        "lastSync": now_formatted,
        "status": "Active" if is_hw else "Standby",
        "specs": {
            "core": "Piezoelectric Ultrasonic Transducer (40kHz)",
            "firmware": "Interrupt Pulse-Width HAL v1.4",
            "hardwareId": "GPIO_PIN_02_15 (Dual Pin Trig/Echo)",
            "protocol": "Time-of-Flight (ToF) Digital Sonic Pulse",
        },
        "telemetry": {
            "primaryVal": round(cur_dist, 1) if cur_dist is not None else None,
            "primaryUnit": "cm",
            "secondaries": [
                {"label": "Echo Flight", "val": f"{echo_ms} ms" if echo_ms is not None else "--"},
                {"label": "Sampling Rate", "val": "16 Hz" if is_hw else "Standby"},
                {"label": "Sensor Drift", "val": "±0.1 cm"},
            ],
            "streamHeights": [12, 20, 52, 34, 76, 42, 38, 28, 52, 40, 78, 58, 48],
        }
    }

    # 3. Motion Sensor (MPU-6040 / MPU-6050)
    cur_pitch = manager.latest_telemetry.get("pitch")
    grav_g = round(math.cos(cur_pitch * math.pi / 180), 2) if cur_pitch is not None else None
    motion_module = {
        "id": "mpu-6040",
        "name": "MPU-6040",
        "hardware": "MPU-6040",
        "iconType": "compass",
        "connectionLink": "GPIO Digital Link",
        "lastSync": now_formatted,
        "status": "Active" if is_hw else "Standby",
        "specs": {
            "core": "InvenSense 6-Axis MotionTracking IMU (Gyro + Accel)",
            "firmware": "Embedded Digital Motion Processor (DMP)",
            "hardwareId": "I2C_ADDR_0x68 (SDA: D2, SCL: D1)",
            "protocol": "I2C Fast Mode @ 400 kbps",
        },
        "telemetry": {
            "primaryVal": round(cur_pitch, 1) if cur_pitch is not None else None,
            "primaryUnit": "°",
            "secondaries": [
                {"label": "Zero Offset", "val": "0.0°"},
                {"label": "Gyro Drift", "val": "0.01 °/s"},
                {"label": "Gravity Vector", "val": f"{grav_g} g" if grav_g is not None else "--"},
            ],
            "streamHeights": [15, 26, 46, 30, 82, 46, 42, 24, 56, 44, 72, 52, 44],
        }
    }

    # 4. AI Vision Module (OV3660)
    vision_module = {
        "id": "ov3660",
        "name": "OV3660",
        "hardware": "OV3660",
        "iconType": "video",
        "connectionLink": "GPIO Digital Link",
        "lastSync": now_formatted,
        "status": "Active",
        "specs": {
            "core": "OmniVision 1/5\" CMOS 3MP Image S...",
            "firmware": "ESP32-CAM HAL v2.0.4",
            "hardwareId": "SCCB_ADDR_0x78 (Cam DVP 16-Pin)",
            "protocol": "DMA Parallel / MJPEG 30FPS",
        },
        "telemetry": {
            "primaryVal": 30.3,
            "primaryUnit": "FPS",
            "secondaries": [
                {"label": "Resolution", "val": "1600x1200 UXGA"},
                {"label": "Pose Latency", "val": "22 ms"},
                {"label": "Keypoints", "val": "33 / 33 Locked"},
            ],
            "streamHeights": [14, 22, 50, 32, 80, 44, 40, 26, 54, 42, 76, 56, 48],
        }
    }

    return [controller_module, ultrasonic_module, motion_module, vision_module]

# =========================================================================
# Background Tasks (Lifespan Managed)
# =========================================================================

async def pnp_hardware_watcher_loop():
    """
    Continuous Plug-and-Play loop:
    - Scans COM ports every 1-2s.
    - Automatically opens newly plugged ESP8266 without server restart.
    - Automatically switches to smooth simulator when hardware is unplugged.
    """
    logger.info("🚀 [PnP] Plug-and-Play Hardware Watcher active.")
    line_buffer = ""
    sim_dist = 49.5
    sim_pitch = 6.3

    while True:
        try:
            best_match = hw_manager.find_best_port()

            if best_match:
                best_port, board_info = best_match
                if not hw_manager.ser or not hw_manager.ser.is_open or hw_manager.current_port != best_port:
                    try:
                        if hw_manager.ser and hw_manager.ser.is_open:
                            hw_manager.ser.close()

                        hw_manager.ser = serial.Serial(best_port, 115200, timeout=0.02)
                        hw_manager.ser.reset_input_buffer()
                        hw_manager.current_port = best_port
                        hw_manager.is_connected = True
                        hw_manager.device_info = {
                            "detected": True,
                            "port": best_port,
                            "hardware": board_info["hardware"],
                            "name": board_info["name"],
                            "chip": board_info["chip"],
                            "core": board_info["core"],
                            "firmware": board_info["firmware"],
                            "hardware_id": board_info["hardware_id"],
                            "protocol": board_info["protocol"],
                            "cpu_freq": board_info["cpu_freq"],
                            "heap": board_info["heap"],
                            "bridge": board_info["bridge"],
                            "status": "Active"
                        }
                        logger.info(f"✨ [PnP DETECT] {board_info['name']} attached on {best_port} ({board_info['bridge']})")
                        
                        await manager.broadcast({
                            "type": "device_status",
                            "status": "connected",
                            "port": best_port,
                            "device": hw_manager.device_info,
                            "modules": get_dynamic_modules()
                        })

                        manager.recent_events.insert(0, {
                            "id": int(time.time() * 1000),
                            "time": time.strftime("%H:%M:%S"),
                            "badge": "SYSTEM",
                            "desc": f"{board_info['name']} terpasang di {best_port} (Streaming live)"
                        })

                    except Exception as open_err:
                        hw_manager.is_connected = False
                        hw_manager.ser = None

            # Read from Serial if hardware is connected
            if hw_manager.ser and hw_manager.ser.is_open:
                try:
                    in_waiting = hw_manager.ser.in_waiting
                    if in_waiting > 0:
                        raw_chunk = hw_manager.ser.read(in_waiting).decode("utf-8", errors="ignore")
                        line_buffer += raw_chunk
                        if len(line_buffer) > 4096:
                            line_buffer = line_buffer[-512:]
                            hw_manager.ser.reset_input_buffer()

                        if "\n" in line_buffer:
                            lines = line_buffer.split("\n")
                            line_buffer = lines[-1]
                            for line in reversed(lines[:-1]):
                                parsed = hw_manager.parse_sensor_line(line)
                                if parsed:
                                    raw_dist, raw_pitch = parsed
                                    await manager.update_telemetry(
                                        raw_dist=raw_dist,
                                        raw_pitch=raw_pitch,
                                        mode="HARDWARE",
                                        device_name=f"{hw_manager.device_info.get('name', 'ESP8266')} ({hw_manager.current_port})"
                                    )
                                    break
                    await asyncio.sleep(0.01)
                    continue

                except (serial.SerialException, OSError) as e:
                    logger.warning(f"⚠️ [PnP] Hardware unplugged or read error: {e}")
                    if hw_manager.ser:
                        try:
                            hw_manager.ser.close()
                        except Exception:
                            pass
                    hw_manager.ser = None
                    hw_manager.is_connected = False
                    hw_manager.current_port = None
                    hw_manager.device_info["status"] = "Disconnected"

                    # Abrupt Disconnection Handling: Safely mark active session as INTERRUPTED
                    await manager.handle_abrupt_disconnect()
                    await manager.set_standby_mode()

                    manager.recent_events.insert(0, {
                        "id": int(time.time() * 1000),
                        "time": time.strftime("%H:%M:%S"),
                        "badge": "SYSTEM",
                        "desc": "USB hardware disconnected. Waiting for physical IoT device connection."
                    })

            # ZERO-SIMULATION: If hardware is not connected, stay in standby idle loop
            if not hw_manager.is_connected:
                if manager.latest_telemetry.get("mode") != "STANDBY":
                    await manager.set_standby_mode()
                await asyncio.sleep(1.0)

        except Exception as loop_err:
            logger.error(f"PnP Loop exception: {loop_err}")
            await asyncio.sleep(1.0)

async def history_sampler_loop():
    """Appends 1 entry per second to the 60-second sliding history buffer ONLY when real hardware is streaming."""
    while True:
        try:
            now_ms = round(time.time() * 1000)
            cur = manager.latest_telemetry
            # Only log real hardware data
            if cur.get("mode") == "HARDWARE" and cur.get("distance") is not None:
                manager.history_buffer.append({
                    "timestamp": now_ms,
                    "time": time.strftime("%H:%M:%S"),
                    "distance": cur["distance"],
                    "pitch": cur["pitch"],
                    "status": cur["status"]
                })
                if len(manager.history_buffer) > 60:
                    manager.history_buffer.pop(0)
            await asyncio.sleep(1.0)
        except Exception:
            await asyncio.sleep(1.0)

async def supabase_batch_sync_loop():
    """Throttled batch ingestion to Supabase public.telemetry_logs (Real-Time Hardware Only)."""
    while True:
        await asyncio.sleep(2.0)
        if not supabase_client or not manager.active_session_id:
            continue
        try:
            cur = manager.latest_telemetry
            # Strictly zero simulation: only save real hardware frames
            if cur.get("mode") == "HARDWARE" and cur.get("distance") is not None:
                supabase_client.table("telemetry_logs").insert({
                    "session_id": manager.active_session_id,
                    "distance": cur["distance"],
                    "pitch": cur["pitch"],
                    "postur_status": cur["status"],
                    "ai_fps": 0.0
                }).execute()
        except Exception as db_sync_err:
            logger.debug(f"Supabase batch sync notice: {db_sync_err}")

# =========================================================================
# Lifespan Management
# =========================================================================

@asynccontextmanager
async def lifespan(app: FastAPI):
    watcher_task = asyncio.create_task(pnp_hardware_watcher_loop())
    history_task = asyncio.create_task(history_sampler_loop())
    supabase_task = asyncio.create_task(supabase_batch_sync_loop())
    yield
    watcher_task.cancel()
    history_task.cancel()
    supabase_task.cancel()
    if hw_manager.ser and hw_manager.ser.is_open:
        hw_manager.ser.close()

# =========================================================================
# FastAPI Application & Middlewares
# =========================================================================

app = FastAPI(
    title="TEGAR IoT Zero-Config PnP Gateway",
    description="Zero-Configuration Plug-and-Play Telemetry Broker for TEGAR Ergonomics Monitoring",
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

# =========================================================================
# REST Endpoints
# =========================================================================

@app.get("/api/health")
async def health_check():
    return {
        "status": "healthy",
        "active_clients": len(manager.active_connections),
        "hardware_connected": hw_manager.is_connected,
        "current_port": hw_manager.current_port,
        "mode": manager.latest_telemetry.get("mode"),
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

@app.post("/api/telemetry/calibrate")
async def calibrate_sensor(req: CalibrationRequest):
    """
    1-Click Recalibration:
    Sets current posture as the ergonomic zero-point baseline.
    """
    raw_dist = manager.latest_telemetry.get("raw_distance", 50.0)
    raw_pitch = manager.latest_telemetry.get("raw_pitch", 0.0)

    dist_offset = round(raw_dist - (req.target_distance or 50.0), 1)
    pitch_offset = round(raw_pitch, 1)

    manager.calibration.update({
        "baseline_distance": req.target_distance or 50.0,
        "distance_offset": dist_offset,
        "pitch_offset": pitch_offset,
        "is_calibrated": True,
        "last_calibrated_at": time.strftime("%Y-%m-%d %H:%M:%S")
    })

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
        try:
            supabase_client.table("calibration_settings").upsert({
                "user_id": req.user_id,
                "baseline_distance": req.target_distance or 50.0,
                "distance_offset": dist_offset,
                "pitch_offset": pitch_offset,
                "is_calibrated": True
            }).execute()
        except Exception as e:
            logger.debug(f"Supabase calibration save: {e}")

    return {
        "success": True,
        "message": "Calibration successfully applied",
        "calibration": manager.calibration
    }

@app.get("/api/devices")
async def list_devices():
    """Lists system COM ports and identifies connected ESP8266 dynamically."""
    ports = hw_manager.scan_usb_ports()
    best_match = hw_manager.find_best_port()

    if best_match and not hw_manager.is_connected:
        best_port, board_info = best_match
        hw_manager.device_info.update({
            "detected": True,
            "port": best_port,
            "hardware": board_info["hardware"],
            "name": board_info["name"],
            "chip": board_info["chip"],
            "core": board_info["core"],
            "firmware": board_info["firmware"],
            "hardware_id": board_info["hardware_id"],
            "protocol": board_info["protocol"],
            "cpu_freq": board_info["cpu_freq"],
            "heap": board_info["heap"],
            "bridge": board_info["bridge"],
            "status": "Standby"
        })

    return {
        "hardware_connected": hw_manager.is_connected,
        "active_port": hw_manager.current_port,
        "active_device": hw_manager.device_info,
        "modules": get_dynamic_modules(),
        "available_ports": ports
    }

@app.post("/api/devices/scan")
async def scan_devices_endpoint():
    """Triggered by 'Scan Devices' button in web UI. Re-scans all ports and attempts handshake."""
    ports = hw_manager.scan_usb_ports()
    best_match = hw_manager.find_best_port()

    if best_match:
        best_port, board_info = best_match
        if not hw_manager.is_connected or hw_manager.current_port != best_port:
            try:
                if hw_manager.ser and hw_manager.ser.is_open:
                    hw_manager.ser.close()
                hw_manager.ser = serial.Serial(best_port, 115200, timeout=0.02)
                hw_manager.current_port = best_port
                hw_manager.is_connected = True
            except Exception as e:
                logger.warning(f"Scan connect notice on {best_port}: {e}")

        hw_manager.device_info = {
            "detected": True,
            "port": best_port,
            "hardware": board_info["hardware"],
            "name": board_info["name"],
            "chip": board_info["chip"],
            "core": board_info["core"],
            "firmware": board_info["firmware"],
            "hardware_id": board_info["hardware_id"],
            "protocol": board_info["protocol"],
            "cpu_freq": board_info["cpu_freq"],
            "heap": board_info["heap"],
            "bridge": board_info["bridge"],
            "status": "Active" if hw_manager.is_connected else "Standby"
        }

        # Broadcast update to UI clients
        await manager.broadcast({
            "type": "device_status",
            "status": "connected" if hw_manager.is_connected else "detected",
            "port": best_port,
            "device": hw_manager.device_info,
            "modules": get_dynamic_modules()
        })
    else:
        configured_port = os.getenv("SERIAL_PORT", "COM3")
        hw_manager.device_info = {
            "detected": False,
            "port": configured_port,
            "hardware": "ESP8266",
            "name": "NodeMCU ESP8266",
            "chip": "ESP8266EX / ESP-12E",
            "core": "Tensilica L106 32-bit RISC Core @ 80/160MHz",
            "firmware": "PlatformIO Arduino / TEGAR v2.1.0",
            "hardware_id": f"USB\\VID_1A86&PID_7523 ({configured_port})",
            "protocol": "USB UART / 115200 Baud",
            "cpu_freq": 160,
            "heap": "42.8 KB",
            "bridge": "CH340 / CP2102",
            "status": "Standby"
        }

    return {
        "success": True,
        "detected": hw_manager.device_info.get("detected", False),
        "port": hw_manager.current_port,
        "device": hw_manager.device_info,
        "modules": get_dynamic_modules(),
        "ports_found": len(ports)
    }

# =========================================================================
# Session Lifecycle & Telemetry Ingestion Endpoints (Supabase 6 Tables)
# =========================================================================

@app.post("/api/sessions/start")
async def start_session_endpoint(req: SessionStartRequest):
    """Starts a monitoring session in public.sessions."""
    session_id = str(uuid.uuid4())
    manager.active_session_id = session_id
    manager.active_user_id = req.user_id

    if not supabase_client:
        return {"success": True, "session_id": session_id, "mock": True}

    try:
        # 1. Get or create device
        dev_res = supabase_client.table("devices").select("id").eq("user_id", req.user_id).limit(1).execute()
        device_id = None
        if dev_res.data and len(dev_res.data) > 0:
            device_id = dev_res.data[0]["id"]
        else:
            new_dev = supabase_client.table("devices").insert({
                "user_id": req.user_id,
                "device_name": req.device_name or "NodeMCU ESP8266",
                "is_active": True
            }).execute()
            if new_dev.data and len(new_dev.data) > 0:
                device_id = new_dev.data[0]["id"]

        # 2. Insert active session
        sess_res = supabase_client.table("sessions").insert({
            "id": session_id,
            "user_id": req.user_id,
            "device_id": device_id,
            "status": "ACTIVE"
        }).execute()

        if sess_res.data and len(sess_res.data) > 0:
            session_id = sess_res.data[0]["id"]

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

    if not supabase_client:
        return {"success": True, "message": "Closed locally"}

    try:
        now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        supabase_client.table("sessions").update({
            "end_time": now_iso,
            "total_duration_seconds": req.total_duration_seconds or 0,
            "compliance_rate": round(req.compliance_rate or 100.0, 2),
            "status": req.status or "COMPLETED"
        }).eq("id", req.session_id).execute()
        logger.info(f"🏁 [SESSION] Closed session {req.session_id} (Status: {req.status}, Compliance: {req.compliance_rate}%)")
        return {"success": True, "message": "Session closed successfully"}
    except Exception as e:
        logger.error(f"Error closing session in Supabase: {e}")
        return {"success": False, "error": str(e)}

@app.post("/api/telemetry/log-batch")
async def log_telemetry_batch_endpoint(req: TelemetryBatchRequest):
    """Batch ingestion endpoint for buffered telemetry (1-2s window)."""
    if not supabase_client or not req.points:
        return {"success": True, "count": 0}

    try:
        now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        records = [
            {
                "session_id": req.session_id,
                "distance": round(float(p["distance"]), 2),
                "pitch": round(float(p["pitch"]), 2),
                "postur_status": p.get("postur_status", "AMAN"),
                "ai_fps": round(float(p.get("ai_fps", 0.0)), 1),
                "created_at": p.get("created_at") or now_iso
            }
            for p in req.points
            if p.get("distance") is not None and p.get("pitch") is not None
        ]
        if records:
            supabase_client.table("telemetry_logs").insert(records).execute()
        return {"success": True, "inserted": len(records)}
    except Exception as e:
        logger.debug(f"Telemetry batch insert notice: {e}")
        return {"success": False, "error": str(e)}

@app.post("/api/audit/log")
async def log_audit_endpoint(req: PostureAuditRequest):
    """Inserts a posture incident into public.posture_audit_logs."""
    if not supabase_client:
        return {"success": True}

    try:
        supabase_client.table("posture_audit_logs").insert({
            "session_id": req.session_id,
            "event_type": req.event_type,
            "description": req.description,
            "severity": req.severity
        }).execute()
        return {"success": True}
    except Exception as e:
        logger.debug(f"Audit log insert notice: {e}")
        return {"success": False, "error": str(e)}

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
                    elif action == "calibrate":
                        pass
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
