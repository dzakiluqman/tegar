#!/usr/bin/env python3
"""
TEGAR IoT - Zero-Lag High-Performance Dual-Serial-to-WebSocket Bridge
====================================================================
Streams and fuses realtime posture metrics from dual physical microcontrollers:
  1. ESP-12E (Wearable Back Node: MPU-6050 Pitch via I2C)
  2. ESP32-S3-CAM (Desk Node: HC-SR04 Sonar, OV2640/3660 Vision, Traffic Light, Buzzer)

Features:
  - Concurrent dual serial port listeners with zero-lag buffer slicing.
  - High-precision timestamp synchronization and sensor data fusion.
  - Bidirectional actuator feedback: writes status to ESP32-S3 to control LEDs & Buzzer.
  - Pure Real-Time Hardware Only (Strictly Zero Simulation).
"""

import sys
import os
import time
import json
import threading
import argparse
import serial
import serial.tools.list_ports
import websocket

# Import shared fusion engine
try:
    from dual_fusion import (
        DualDataFusionEngine,
        parse_multi_node_frame,
        classify_port,
        ESP12E_SPEC,
        ESP32S3_SPEC
    )
except ImportError:
    # Handle direct directory invocation
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from dual_fusion import (
        DualDataFusionEngine,
        parse_multi_node_frame,
        classify_port,
        ESP12E_SPEC,
        ESP32S3_SPEC
    )

DEFAULT_BAUD_RATE   = int(os.getenv("BAUD_RATE", 115200))
DEFAULT_WS_URL      = os.getenv("WS_URL", "ws://127.0.0.1:8000/ws/telemetry")
DEFAULT_ESP12E_PORT = os.getenv("ESP12E_PORT", None)
DEFAULT_ESP32_PORT  = os.getenv("ESP32S3_PORT", None)

def find_system_serial_ports() -> list:
    """Lists non-Bluetooth serial communication ports."""
    ports = []
    for p in serial.tools.list_ports.comports():
        desc = (p.description or "").upper()
        hwid = (p.hwid or "").upper()
        if "BLUETOOTH" in desc or "BTH" in hwid or "BTHENUM" in hwid:
            continue
        ports.append(p)
    return ports

def auto_discover_dual_ports(pref_12e: str = None, pref_s3: str = None) -> tuple:
    """
    Auto-discovers and maps system ports to ESP-12E and ESP32-S3-CAM.
    Returns: (esp12e_port, esp32s3_port)
    """
    ports = find_system_serial_ports()
    esp12e_candidate = pref_12e
    esp32s3_candidate = pref_s3

    # Check preferences validity
    avail_devices = [p.device for p in ports]

    # Map by VID/PID and string signatures if not explicitly set
    for p in ports:
        cls = classify_port(p)
        if cls == "ESP32S3" and not esp32s3_candidate:
            esp32s3_candidate = p.device
        elif cls == "ESP12E" and not esp12e_candidate:
            esp12e_candidate = p.device

    # Fallback assignment if 2 ports found but signatures are generic
    remaining = [d for d in avail_devices if d not in (esp12e_candidate, esp32s3_candidate)]
    if not esp32s3_candidate and remaining:
        esp32s3_candidate = remaining.pop(0)
    if not esp12e_candidate and remaining:
        esp12e_candidate = remaining.pop(0)

    return esp12e_candidate, esp32s3_candidate

def connect_serial_safe(port: str, baud: int):
    """Safely opens serial port without freezing."""
    if not port:
        return None
    try:
        ser = serial.Serial(port, baud, timeout=0.01)
        ser.reset_input_buffer()
        print(f"[*] [SERIAL] Successfully connected to {port} @ {baud} baud", flush=True)
        return ser
    except Exception as e:
        print(f"[!] [SERIAL-WARN] Unable to open {port}: {e}", flush=True)
        return None

def connect_websocket(ws_url: str):
    """Connects to FastAPI WebSocket broker."""
    try:
        clean_url = ws_url.replace("localhost", "127.0.0.1")
        ws = websocket.WebSocket()
        ws.connect(clean_url, timeout=2.0)
        ws.settimeout(0.05)
        try:
            ws.recv() # drain initial snapshot
        except Exception:
            pass
        print(f"[*] [WS] Connected to broker at {clean_url}", flush=True)
        return ws
    except Exception as e:
        print(f"[!] [WS-WARN] WebSocket connection failed ({ws_url}): {e}", flush=True)
        return None

class DualBridgeRunner:
    """Manages concurrent serial listeners and fused streaming."""
    def __init__(self, esp12e_port: str, esp32s3_port: str, baud: int, ws_url: str):
        self.esp12e_port = esp12e_port
        self.esp32s3_port = esp32s3_port
        self.baud = baud
        self.ws_url = ws_url

        self.fusion = DualDataFusionEngine()
        self.running = True

        self.ser_12e: Optional[serial.Serial] = None
        self.ser_s3: Optional[serial.Serial] = None
        self.ws: Optional[websocket.WebSocket] = None

        self.last_status_sent = "STANDBY"
        self.lock = threading.Lock()

    def serial_worker_12e(self):
        """Worker thread for ESP-12E (Wearable Back: MPU-6050 Pitch)."""
        buffer = ""
        last_reconnect = 0

        while self.running:
            try:
                if not self.ser_12e or not self.ser_12e.is_open:
                    now = time.time()
                    if now - last_reconnect > 2.0 and self.esp12e_port:
                        last_reconnect = now
                        self.ser_12e = connect_serial_safe(self.esp12e_port, self.baud)
                    time.sleep(0.1)
                    continue

                in_waiting = self.ser_12e.in_waiting
                if in_waiting > 0:
                    raw_chunk = self.ser_12e.read(in_waiting).decode("utf-8", errors="ignore")
                    buffer += raw_chunk

                    if len(buffer) > 4096:
                        buffer = buffer[-512:]
                        self.ser_12e.reset_input_buffer()

                    if "\n" in buffer:
                        lines = buffer.split("\n")
                        buffer = lines[-1]
                        for line in reversed(lines[:-1]):
                            parsed = parse_multi_node_frame(line)
                            if parsed and parsed.get("pitch") is not None:
                                with self.lock:
                                    self.fusion.ingest_esp12e(parsed, self.esp12e_port)
                                break

                time.sleep(0.005)

            except serial.SerialException as se:
                print(f"[!] [ESP12E-ERR] Serial error on {self.esp12e_port}: {se}")
                if self.ser_12e:
                    try:
                        self.ser_12e.close()
                    except Exception:
                        pass
                self.ser_12e = None
                time.sleep(1.0)
            except Exception as e:
                time.sleep(0.1)

    def serial_worker_s3(self):
        """Worker thread for ESP32-S3-CAM (Desk Node: HC-SR04 Sonar, Vision & Actuators)."""
        buffer = ""
        last_reconnect = 0

        while self.running:
            try:
                if not self.ser_s3 or not self.ser_s3.is_open:
                    now = time.time()
                    if now - last_reconnect > 2.0 and self.esp32s3_port:
                        last_reconnect = now
                        self.ser_s3 = connect_serial_safe(self.esp32s3_port, self.baud)
                    time.sleep(0.1)
                    continue

                in_waiting = self.ser_s3.in_waiting
                if in_waiting > 0:
                    raw_chunk = self.ser_s3.read(in_waiting).decode("utf-8", errors="ignore")
                    buffer += raw_chunk

                    if len(buffer) > 4096:
                        buffer = buffer[-512:]
                        self.ser_s3.reset_input_buffer()

                    if "\n" in buffer:
                        lines = buffer.split("\n")
                        buffer = lines[-1]
                        for line in reversed(lines[:-1]):
                            parsed = parse_multi_node_frame(line)
                            if parsed:
                                with self.lock:
                                    if parsed.get("distance") is not None and parsed.get("pitch") is not None:
                                        self.fusion.ingest_combined(parsed, self.esp32s3_port)
                                    elif parsed.get("distance") is not None:
                                        self.fusion.ingest_esp32s3(parsed, self.esp32s3_port)
                                    elif parsed.get("pitch") is not None:
                                        self.fusion.ingest_esp12e(parsed, self.esp32s3_port)
                                break

                time.sleep(0.005)

            except serial.SerialException as se:
                print(f"[!] [ESP32S3-ERR] Serial error on {self.esp32s3_port}: {se}")
                if self.ser_s3:
                    try:
                        self.ser_s3.close()
                    except Exception:
                        pass
                self.ser_s3 = None
                time.sleep(1.0)
            except Exception as e:
                time.sleep(0.1)

    def send_actuator_feedback(self, status: str):
        """Sends status command to ESP32-S3 to control hardware Traffic Light LEDs & Buzzer."""
        if not self.ser_s3 or not self.ser_s3.is_open:
            return
        try:
            cmd = f"STATUS:{status}\n"
            self.ser_s3.write(cmd.encode("utf-8"))
        except Exception:
            pass

    def run(self):
        """Main fusion broadcaster loop (~16 Hz stream rate)."""
        t1 = threading.Thread(target=self.serial_worker_12e, daemon=True)
        t2 = threading.Thread(target=self.serial_worker_s3, daemon=True)
        t1.start()
        t2.start()

        print("\n" + "=" * 65)
        print("  TEGAR IoT - DUAL HARDWARE REALTIME BRIDGE ACTIVE")
        print(f"  Node 1 (Back Spine) : ESP-12E    @ {self.esp12e_port or 'Scanning...'}")
        print(f"  Node 2 (Desk Vision): ESP32-S3   @ {self.esp32s3_port or 'Scanning...'}")
        print(f"  Target WebSocket    : {self.ws_url}")
        print("  Strictly Zero Simulation: Waiting for physical serial data...")
        print("=" * 65 + "\n")

        last_print = 0

        while self.running:
            try:
                # 1. Maintain WebSocket connection
                if self.ws is None:
                    self.ws = connect_websocket(self.ws_url)
                    if not self.ws:
                        time.sleep(1.0)
                        continue

                # 2. Drain incoming frames (PING / PONG or calibration)
                try:
                    self.ws.settimeout(0.001)
                    frame = self.ws.recv()
                    if frame:
                        try:
                            msg = json.loads(frame)
                            if msg.get("type") == "calibration_updated" and "calibration" in msg:
                                cal = msg["calibration"]
                                self.fusion.set_calibration(
                                    cal.get("baseline_distance", 50.0),
                                    cal.get("distance_offset", 0.0),
                                    cal.get("pitch_offset", 0.0)
                                )
                                print(f"[*] Calibration synced: Pitch offset {cal.get('pitch_offset')}°")
                        except Exception:
                            pass
                except Exception:
                    pass

                # 3. Compute Synchronized Fused Packet
                with self.lock:
                    snapshot = self.fusion.get_fused_snapshot()

                # Zero Simulation: only send if physical hardware is actively streaming
                if snapshot.get("mode") in ("HARDWARE", "HARDWARE_PARTIAL"):
                    payload_json = json.dumps(snapshot)
                    self.ws.send(payload_json)

                    # Trigger hardware actuator feedback loop if status changed
                    new_status = snapshot.get("status")
                    if new_status and new_status != self.last_status_sent:
                        self.last_status_sent = new_status
                        self.send_actuator_feedback(new_status)

                    # Periodic terminal telemetry logging (every ~500ms)
                    now = time.time()
                    if now - last_print > 0.5:
                        last_print = now
                        dist_str = f"{snapshot['distance']:>5.1f} cm" if snapshot['distance'] is not None else "  -- cm"
                        pitch_str = f"{snapshot['pitch']:>5.1f}°" if snapshot['pitch'] is not None else "  --°"
                        skew_str = f"{snapshot['fusion']['sync_skew_ms']:>4.1f} ms"
                        print(
                            f"[FUSED] {snapshot['status']:<7} | "
                            f"Dist: {dist_str} | Pitch: {pitch_str} | "
                            f"Sync Skew: {skew_str} | {snapshot['sync_state']}"
                        )

                time.sleep(0.05) # ~20Hz telemetry sampling rate

            except (websocket.WebSocketException, OSError, ConnectionError) as wse:
                print(f"[!] [WS-ERR] Disconnected ({wse}), reconnecting in 1s...")
                if self.ws:
                    try:
                        self.ws.close()
                    except Exception:
                        pass
                self.ws = None
                time.sleep(1.0)
            except KeyboardInterrupt:
                print("\n[*] Dual Bridge stopped by user.")
                self.running = False
                break
            except Exception as e:
                time.sleep(0.1)

        if self.ser_12e and self.ser_12e.is_open:
            self.ser_12e.close()
        if self.ser_s3 and self.ser_s3.is_open:
            self.ser_s3.close()
        if self.ws:
            try:
                self.ws.close()
            except Exception:
                pass

def main():
    parser = argparse.ArgumentParser(description="TEGAR IoT Zero-Lag Dual-Serial-to-WebSocket Bridge")
    parser.add_argument("-e", "--esp12e-port", default=DEFAULT_ESP12E_PORT, help="Serial port for ESP-12E (Wearable Back Node, e.g. COM3)")
    parser.add_argument("-s", "--esp32-port", default=DEFAULT_ESP32_PORT, help="Serial port for ESP32-S3-CAM (Desk Gateway Node, e.g. COM5)")
    parser.add_argument("-p", "--port", default=None, help="Legacy single-port argument")
    parser.add_argument("-b", "--baud", type=int, default=DEFAULT_BAUD_RATE, help="Serial baud rate (default 115200)")
    parser.add_argument("-w", "--ws", default=DEFAULT_WS_URL, help="FastAPI WebSocket URL")
    args = parser.parse_args()

    port_12e = args.esp12e_port
    port_s3  = args.esp32_port

    # If legacy -p provided without dual ports
    if args.port and not port_12e and not port_s3:
        port_12e, port_s3 = auto_discover_dual_ports(pref_s3=args.port)

    # Auto-discover if not fully specified
    if not port_12e or not port_s3:
        auto_12e, auto_s3 = auto_discover_dual_ports(port_12e, port_s3)
        port_12e = port_12e or auto_12e
        port_s3  = port_s3 or auto_s3

    runner = DualBridgeRunner(
        esp12e_port=port_12e,
        esp32s3_port=port_s3,
        baud=args.baud,
        ws_url=args.ws
    )
    runner.run()

if __name__ == "__main__":
    main()
