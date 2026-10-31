#!/usr/bin/env python3
"""
TEGAR IoT - Zero-Lag High-Performance Serial-to-WebSocket Bridge
Eliminates serial backlog buffering and streams realtime posture metrics to FastAPI backend.
MODE: Pure Real-Time Hardware Only (Zero Simulation Data)
"""

import sys
import os
import time
import json
import re
import argparse
import serial
import serial.tools.list_ports
import websocket

DEFAULT_SERIAL_PORT = os.getenv("SERIAL_PORT", "COM3")
DEFAULT_BAUD_RATE   = int(os.getenv("BAUD_RATE", 115200))
DEFAULT_WS_URL      = os.getenv("WS_URL", "ws://127.0.0.1:8000/ws/telemetry")

def parse_sensor_data(line: str) -> dict:
    """
    Parses incoming serial string into structured telemetry payload.
    Supports both JSON format and raw formatted serial strings.
    """
    if not line:
        return None
        
    line = line.strip()
    
    # 1. Try parsing JSON format
    if line.startswith("{") and line.endswith("}"):
        try:
            data = json.loads(line)
            if "distance" in data and "pitch" in data:
                return {
                    "distance": round(float(data["distance"]), 1),
                    "pitch": round(float(data["pitch"]), 1),
                    "status": data.get("status", compute_status(float(data["distance"]), float(data["pitch"]))),
                    "timestamp": round(time.time() * 1000, 2)
                }
        except (json.JSONDecodeError, ValueError):
            pass

    # 2. Try parsing formatted serial output:
    # "Jarak: 32.4 cm | Pitch: 12.1 deg | Status: WASPADA"
    pattern = r"Jarak:\s*([\d\.]+)\s*cm\s*\|\s*(?:Pitch|Sudut):\s*([\d\.-]+)"
    match = re.search(pattern, line, re.IGNORECASE)
    
    if match:
        try:
            distance = float(match.group(1))
            pitch = float(match.group(2))
            
            # Check if status is included in the string
            status_match = re.search(r"Status:\s*([A-Za-z]+)", line, re.IGNORECASE)
            if status_match:
                status = status_match.group(1).upper()
            else:
                status = compute_status(distance, pitch)
                
            return {
                "distance": round(distance, 1),
                "pitch": round(pitch, 1),
                "status": status,
                "timestamp": round(time.time() * 1000, 2)
            }
        except (ValueError, IndexError):
            return None
            
    return None

def compute_status(distance: float, pitch: float) -> str:
    """Computes ergonomic status from distance (cm) and pitch angle (degrees)."""
    if distance <= 0 or distance > 400:
        return "ERROR"
    if (0 < distance < 15) or (pitch > 25.0):
        return "BAHAYA"
    elif (15 <= distance <= 45) or (10.0 < pitch <= 25.0):
        return "WASPADA"
    else:
        return "AMAN"

def find_candidate_ports() -> list:
    """List available serial communication ports."""
    return [p.device for p in serial.tools.list_ports.comports()]

def connect_serial(port: str, baud: int):
    """Attempt opening the serial port with a tiny timeout for non-blocking operations."""
    try:
        ser = serial.Serial(port, baud, timeout=0.01)
        ser.reset_input_buffer()
        print(f"[SERIAL] Successfully opened {port} @ {baud} baud (Buffer Cleared)")
        return ser
    except serial.SerialException as e:
        print(f"[SERIAL-WARN] Unable to open {port}: {e}")
        return None

def connect_websocket(ws_url: str):
    """Attempt connecting to the FastAPI WebSocket broker."""
    try:
        clean_url = ws_url.replace("localhost", "127.0.0.1")
        ws = websocket.WebSocket()
        ws.connect(clean_url, timeout=2.0)
        ws.settimeout(0.05)
        try:
            ws.recv()
        except Exception:
            pass
        print(f"[WS] Connected to broker at {clean_url}", flush=True)
        return ws
    except Exception as e:
        print(f"[WS-WARN] WebSocket connection failed ({ws_url}): {e}", flush=True)
        return None

def drain_ws(ws):
    """Drain any pending frames (e.g. server PINGs) to auto-reply with PONG."""
    if not ws:
        return
    try:
        ws.settimeout(0.001)
        ws.recv_frame()
    except (websocket.WebSocketTimeoutException, BlockingIOError, TimeoutError, OSError):
        pass
    except Exception:
        pass

def run_realtime_bridge(target_port: str, baud: int, ws_url: str):
    """Zero-lag hardware loop that continuously reads physical serial packets and forwards to WebSocket."""
    ser = None
    ws = None
    line_buffer = ""
    last_reconnect_attempt = 0

    print("\n" + "=" * 60)
    print("  TEGAR IoT - ZERO-LAG HARDWARE SERIAL BRIDGE ACTIVE")
    print(f"  Port: {target_port} @ {baud} baud | Target WS: {ws_url}")
    print("=" * 60 + "\n")

    while True:
        try:
            # 1. Ensure Serial Port is connected
            if ser is None or not ser.is_open:
                now = time.time()
                if now - last_reconnect_attempt > 2.0:
                    last_reconnect_attempt = now
                    ser = connect_serial(target_port, baud)
                    if ser is None:
                        current_ports = find_candidate_ports()
                        if current_ports and target_port not in current_ports:
                            target_port = current_ports[0]
                            print(f"[SERIAL] Switched to re-enumerated port {target_port}")
                time.sleep(0.05)
                continue

            # 2. Ensure WebSocket is connected
            if ws is None:
                ws = connect_websocket(ws_url)
                if ws is None:
                    time.sleep(1.0)
                    continue

            # Process incoming control frames
            drain_ws(ws)

            # 3. Read incoming hardware frames
            in_waiting = ser.in_waiting
            if in_waiting > 0:
                raw_chunk = ser.read(in_waiting).decode("utf-8", errors="ignore")
                line_buffer += raw_chunk

                if len(line_buffer) > 4096:
                    line_buffer = line_buffer[-512:]
                    ser.reset_input_buffer()

                if "\n" in line_buffer:
                    lines = line_buffer.split("\n")
                    line_buffer = lines[-1]
                    complete_lines = lines[:-1]

                    for line in reversed(complete_lines):
                        payload = parse_sensor_data(line)
                        if payload:
                            try:
                                ws.send(json.dumps(payload))
                                print(
                                    f"[LIVE STREAM] {payload['status']:<7} | "
                                    f"Dist: {payload['distance']:>5.1f} cm | "
                                    f"Pitch: {payload['pitch']:>5.1f}°"
                                )
                            except Exception as ws_send_err:
                                print(f"[WS-ERR] Failed to send frame: {ws_send_err}")
                                if ws:
                                    try:
                                        ws.close()
                                    except Exception:
                                        pass
                                ws = None
                            break

            time.sleep(0.005)

        except serial.SerialException as se:
            print(f"[SERIAL-ERR] Connection interrupted: {se}. Retrying...")
            if ser:
                try:
                    ser.close()
                except Exception:
                    pass
            ser = None
            time.sleep(1.0)
        except KeyboardInterrupt:
            print("\n[*] TEGAR Bridge stopped by user.")
            break
        except Exception as e:
            print(f"[UNEXPECTED-ERR] {e}")
            time.sleep(0.1)

    if ser and ser.is_open:
        ser.close()
    if ws:
        try:
            ws.close()
        except Exception:
            pass

def main():
    parser = argparse.ArgumentParser(description="TEGAR IoT Zero-Lag Serial-to-WebSocket Bridge (Pure Real-Time Hardware)")
    parser.add_argument("-p", "--port", default=DEFAULT_SERIAL_PORT, help="Serial port (e.g., COM3, COM4)")
    parser.add_argument("-b", "--baud", type=int, default=DEFAULT_BAUD_RATE, help="Serial baud rate (default 115200)")
    parser.add_argument("-w", "--ws", default=DEFAULT_WS_URL, help="FastAPI WebSocket URL")
    args = parser.parse_args()

    print("=" * 65)
    print("  TEGAR IoT - Zero-Lag Industrial Serial-WebSocket Bridge v2.0")
    print("  MODE: PURE REAL HARDWARE ONLY (Zero Simulation Data)")
    print(f"  Target Port : {args.port}")
    print(f"  Baud Rate   : {args.baud}")
    print(f"  WebSocket   : {args.ws}")
    print("=" * 65)

    run_realtime_bridge(args.port, args.baud, args.ws)

if __name__ == "__main__":
    main()
