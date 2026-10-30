import os
import sys
import time
import json
import re
import asyncio
import random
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
        
        # Telemetry State
        self.latest_telemetry: Dict[str, Any] = {
            "distance": 49.5,
            "pitch": 6.3,
            "raw_distance": 49.5,
            "raw_pitch": 6.3,
            "status": "AMAN",
            "timestamp": round(time.time() * 1000, 2),
            "mode": "SIMULATOR", # "HARDWARE" | "SIMULATOR"
            "device": "Standby Simulator"
        }
        
        # Calibration Offsets (Zero-Point Baseline)
        self.calibration = {
            "baseline_distance": 50.0,
            "distance_offset": 0.0,
            "pitch_offset": 0.0,
            "is_calibrated": False,
            "last_calibrated_at": None
        }

        # 60-second sliding history buffer (1 entry per second)
        self.history_buffer: List[Dict[str, Any]] = []
        self._init_history_buffer()

        # In-memory recent events/alerts log
        self.recent_events: List[Dict[str, Any]] = [
            {
                "id": 1,
                "time": time.strftime("%H:%M:%S"),
                "badge": "SYSTEM",
                "desc": "TEGAR IoT Gateway initialized (Plug-and-Play ready)"
            }
        ]

    def _init_history_buffer(self):
        """Pre-fill 60-second history so real-time graph has continuous data immediately."""
        now_ms = round(time.time() * 1000)
        for i in range(60, 0, -1):
            ts = now_ms - (i * 1000)
            self.history_buffer.append({
                "timestamp": ts,
                "time": time.strftime("%H:%M:%S", time.localtime(ts / 1000)),
                "distance": 49.5 + round(random.uniform(-1.0, 1.0), 1),
                "pitch": 6.3 + round(random.uniform(-0.8, 0.8), 1),
                "status": "AMAN"
            })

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
        # Pitch should not be arbitrarily negative due to offset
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

        # Event trigger on status transition to BAHAYA
        if status == "BAHAYA" and prev_status != "BAHAYA":
            event_item = {
                "id": int(now_ms),
                "time": time.strftime("%H:%M:%S"),
                "badge": "BAHAYA",
                "desc": f"Postur membungkuk terdeteksi! (Pitch: {cal_pitch}°, Jarak: {cal_dist} cm)"
            }
            self.recent_events.insert(0, event_item)
            if len(self.recent_events) > 50:
                self.recent_events.pop()
            
            # Broadcast event notification
            await self.broadcast({
                "type": "event",
                "event": event_item
            })

            # Save event to Supabase asynchronously
            if supabase_client:
                try:
                    supabase_client.table("telemetry_events").insert({
                        "event_type": "BAHAYA",
                        "message": event_item["desc"],
                        "metadata": {"distance": cal_dist, "pitch": cal_pitch}
                    }).execute()
                except Exception as db_err:
                    logger.debug(f"Supabase event insert: {db_err}")

manager = ConnectionManager()

# =========================================================================
# Zero-Config Plug-and-Play Hardware Watcher & Serial Worker
# =========================================================================

class HardwareManager:
    def __init__(self):
        self.current_port: Optional[str] = None
        self.ser: Optional[Any] = None
        self.is_connected: bool = False
        self.device_info: Dict[str, Any] = {
            "detected": False,
            "port": None,
            "hardware": "Belum terdeteksi",
            "chip": "None",
            "status": "Disconnected"
        }
        self.lock = asyncio.Lock()

    def scan_usb_ports(self) -> List[Dict[str, Any]]:
        """Scans system COM ports for ESP8266 / NodeMCU UART chips (CH340, CP2102, FTDI)."""
        if not HAS_SERIAL:
            return []

        candidates = []
        for p in serial.tools.list_ports.comports():
            desc = (p.description or "").upper()
            hwid = (p.hwid or "").upper()
            vid = p.vid or 0

            # Match CH340 (VID 0x1A86), CP2102 (VID 0x10C4), FTDI (VID 0x0403), or generic USB-Serial
            is_match = (
                vid in [0x1A86, 0x10C4, 0x0403, 0x2341, 0x303A] or
                "CH340" in desc or "CP210" in desc or "USB SERIAL" in desc or
                "USB-SERIAL" in desc or "UART" in desc or "ESP" in desc
            )

            candidates.append({
                "port": p.device,
                "description": p.description,
                "hwid": p.hwid,
                "is_esp_candidate": is_match,
                "vid": hex(vid) if vid else None
            })
        return candidates

    def find_best_port(self) -> Optional[str]:
        """Finds primary candidate port for ESP8266."""
        candidates = self.scan_usb_ports()
        # 1. Match specific USB serial adapter chips
        for c in candidates:
            if c["is_esp_candidate"]:
                return c["port"]
        # 2. If single COM port exists (non-COM1)
        usb_like = [c["port"] for c in candidates if c["port"] != "COM1"]
        return usb_like[0] if usb_like else None

    def parse_sensor_line(self, line: str) -> Optional[tuple[float, float]]:
        """Parses ESP8266 serial string into (distance, pitch)."""
        if not line:
            return None
        line = line.strip()

        # 1. JSON Format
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
            # 1. Check if hardware is plugged in and opened
            best_port = hw_manager.find_best_port()

            if best_port and (not hw_manager.ser or not hw_manager.ser.is_open or hw_manager.current_port != best_port):
                # Try opening hardware port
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
                        "hardware": "NodeMCU ESP8266 (USB Serial)",
                        "chip": "CH340 / CP2102",
                        "status": "Active"
                    }
                    logger.info(f"✨ [PnP DETECT] Hardware ESP8266 successfully attached on {best_port}!")
                    
                    # Broadcast device attached event to dashboard
                    await manager.broadcast({
                        "type": "device_status",
                        "status": "connected",
                        "port": best_port,
                        "device": "NodeMCU ESP8266"
                    })

                    # Record event
                    manager.recent_events.insert(0, {
                        "id": int(time.time() * 1000),
                        "time": time.strftime("%H:%M:%S"),
                        "badge": "SYSTEM",
                        "desc": f"Hardware terpasang di {best_port} (Streaming live)"
                    })

                except Exception as open_err:
                    hw_manager.is_connected = False
                    hw_manager.ser = None

            # 2. Read from Serial if hardware is connected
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
                                        device_name=f"ESP8266 ({hw_manager.current_port})"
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

                    # Broadcast disconnect event
                    await manager.broadcast({
                        "type": "device_status",
                        "status": "disconnected"
                    })
                    manager.recent_events.insert(0, {
                        "id": int(time.time() * 1000),
                        "time": time.strftime("%H:%M:%S"),
                        "badge": "SYSTEM",
                        "desc": "Hardware USB dicabut. Berpindah ke Standby Simulator."
                    })

            # 3. Fallback: Smooth Simulator when hardware is not plugged in
            # Cycle every 15 seconds through AMAN -> WASPADA -> BAHAYA -> AMAN
            phase_step = (int(time.time() / 10)) % 3
            if phase_step == 0:
                target_dist = 50.0 + random.uniform(-2, 2)
                target_pitch = 6.0 + random.uniform(-1, 1)
            elif phase_step == 1:
                target_dist = 32.0 + random.uniform(-3, 3)
                target_pitch = 16.0 + random.uniform(-2, 2)
            else:
                target_dist = 12.0 + random.uniform(-2, 2)
                target_pitch = 28.0 + random.uniform(-3, 3)

            sim_dist += (target_dist - sim_dist) * 0.15
            sim_pitch += (target_pitch - sim_pitch) * 0.15

            await manager.update_telemetry(
                raw_dist=sim_dist,
                raw_pitch=sim_pitch,
                mode="SIMULATOR",
                device_name="TEGAR Simulator (Colok USB untuk Live)"
            )
            await asyncio.sleep(0.08)

        except Exception as loop_err:
            logger.error(f"PnP Loop exception: {loop_err}")
            await asyncio.sleep(1.0)

async def history_sampler_loop():
    """Appends 1 entry per second to the 60-second sliding history buffer."""
    while True:
        try:
            now_ms = round(time.time() * 1000)
            cur = manager.latest_telemetry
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
    """Throttled batch ingestion to Supabase every 5 seconds."""
    while True:
        await asyncio.sleep(5.0)
        if not supabase_client:
            continue
        try:
            cur = manager.latest_telemetry
            # Insert periodic telemetry log
            supabase_client.table("telemetry_logs").insert({
                "distance": cur["distance"],
                "pitch": cur["pitch"],
                "status": cur["status"],
                "device_uid": "tegar-esp8266-main"
            }).execute()
        except Exception as db_sync_err:
            logger.debug(f"Supabase sync notice: {db_sync_err}")

# =========================================================================
# Lifespan Management
# =========================================================================

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: spawn tasks
    watcher_task = asyncio.create_task(pnp_hardware_watcher_loop())
    history_task = asyncio.create_task(history_sampler_loop())
    supabase_task = asyncio.create_task(supabase_batch_sync_loop())
    yield
    # Shutdown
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
    version="2.1.0",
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
    - Current pitch becomes 0.0°
    - Current distance is matched to target baseline (50.0 cm)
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

    log_desc = f"Sensor dikalibrasi ke posisi tegak: Offset pitch {pitch_offset}°, Offset jarak {dist_offset} cm."
    cal_event = {
        "id": int(time.time() * 1000),
        "time": time.strftime("%H:%M:%S"),
        "badge": "CALIBRATE",
        "desc": log_desc
    }
    manager.recent_events.insert(0, cal_event)

    # Broadcast calibration update to UI
    await manager.broadcast({
        "type": "calibration_updated",
        "calibration": manager.calibration,
        "event": cal_event
    })

    # Save to Supabase if client available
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
        "message": "Kalibrasi berhasil diterapkan",
        "calibration": manager.calibration
    }

@app.get("/api/devices")
async def list_devices():
    """Lists system COM ports and identifies connected ESP8266."""
    ports = hw_manager.scan_usb_ports()
    return {
        "hardware_connected": hw_manager.is_connected,
        "active_device": hw_manager.device_info,
        "available_ports": ports
    }

@app.post("/api/devices/scan")
async def scan_devices_endpoint():
    """Triggered by 'Scan Devices' button in web UI. Re-scans all ports and attempts handshake."""
    ports = hw_manager.scan_usb_ports()
    best_port = hw_manager.find_best_port()

    if best_port and not hw_manager.is_connected:
        try:
            if hw_manager.ser and hw_manager.ser.is_open:
                hw_manager.ser.close()
            hw_manager.ser = serial.Serial(best_port, 115200, timeout=0.02)
            hw_manager.current_port = best_port
            hw_manager.is_connected = True
            hw_manager.device_info = {
                "detected": True,
                "port": best_port,
                "hardware": "NodeMCU ESP8266 (USB Serial)",
                "chip": "CH340 / CP2102",
                "status": "Active"
            }
        except Exception as e:
            logger.warning(f"Scan connect error on {best_port}: {e}")

    return {
        "success": True,
        "detected": hw_manager.is_connected,
        "port": hw_manager.current_port,
        "device": hw_manager.device_info,
        "ports_found": len(ports)
    }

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
                    # Handle incoming client commands or external bridges
                    if data.get("action") == "calibrate":
                        pass
                    else:
                        await manager.broadcast(data, sender=websocket)
            except json.JSONDecodeError:
                pass
    except WebSocketDisconnect:
        manager.disconnect(websocket)
    except Exception as e:
        manager.disconnect(websocket)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
