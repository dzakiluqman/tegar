#!/usr/bin/env python3
"""
TEGAR IoT - Zero-Lag High-Performance Serial-to-WebSocket Bridge
Eliminates serial backlog buffering and streams realtime posture metrics to FastAPI backend.
"""

import sys
import os
import time
import json
import re
import argparse
import random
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
        # Immediately flush stale startup buffer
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
        # Drain initial snapshot message sent by FastAPI broker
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

def run_mock_stream(ws_url: str):
    """
    Mock generator for testing & validation when hardware COM port is not connected.
    Simulates realistic posture movements with smooth transitions.
    """
    print("\n" + "=" * 60)
    print("  TEGAR IoT - MOCK HARDWARE TELEMETRY STREAM RUNNING")
    print(f"  Target WebSocket: {ws_url}")
    print("  Press Ctrl+C to stop.")
    print("=" * 60 + "\n")

    ws = None
    dist = 48.0
    pitch = 8.0
    phase = 0

    while True:
        try:
            if ws is None:
                ws = connect_websocket(ws_url)
                if not ws:
                    time.sleep(1.0)
                    continue

            # Process incoming control frames (e.g., PING from FastAPI/uvicorn)
            drain_ws(ws)

            # Simulate natural posture transitions:
            # phase 0: AMAN (good posture: distance 45-55cm, pitch 4-9 deg)
            # phase 1: WASPADA (mild slouch: distance 25-35cm, pitch 14-22 deg)
            # phase 2: BAHAYA (severe hunch: distance 8-13cm, pitch 28-36 deg)
            phase_step = (int(time.time() / 8)) % 3
            if phase_step == 0:
                target_dist = 50.0 + random.uniform(-3, 3)
                target_pitch = 6.5 + random.uniform(-1.5, 1.5)
            elif phase_step == 1:
                target_dist = 30.0 + random.uniform(-4, 4)
                target_pitch = 18.0 + random.uniform(-2, 2)
            else:
                target_dist = 11.5 + random.uniform(-2, 2)
                target_pitch = 31.0 + random.uniform(-3, 3)

            # Smooth exponential smoothing towards target
            dist += (target_dist - dist) * 0.25
            pitch += (target_pitch - pitch) * 0.25

            status = compute_status(dist, pitch)
            payload = {
                "distance": round(dist, 1),
                "pitch": round(pitch, 1),
                "status": status,
                "timestamp": round(time.time() * 1000, 2)
            }

            ws.send(json.dumps(payload))
            print(f"[MOCK STREAM] {status:<7} | Jarak: {payload['distance']:>4.1f} cm | Pitch: {payload['pitch']:>4.1f}\u00b0 | Latency: <1ms")
            time.sleep(0.06)  # ~16Hz stream rate (~60ms)

        except (websocket.WebSocketException, OSError, ConnectionError) as e:
            print(f"[WS-ERR] Disconnected ({e}), reconnecting in 1s...")
            if ws:
                try:
                    ws.close()
                except Exception:
                    pass
            ws = None
            time.sleep(1.0)
        except KeyboardInterrupt:
            print("\n[STOP] Mock stream terminated by user.")
            break

def main():
    parser = argparse.ArgumentParser(description="TEGAR IoT Zero-Lag Serial-to-WebSocket Bridge")
    parser.add_argument("-p", "--port", default=DEFAULT_SERIAL_PORT, help="Serial port (e.g., COM3, COM4)")
    parser.add_argument("-b", "--baud", type=int, default=DEFAULT_BAUD_RATE, help="Serial baud rate (default 115200)")
    parser.add_argument("-w", "--ws", default=DEFAULT_WS_URL, help="FastAPI WebSocket URL")
    parser.add_argument("--mock", action="store_true", help="Run with mock telemetry simulator")
    args = parser.parse_args()

    print("=" * 65)
    print("  TEGAR IoT - Zero-Lag Industrial Serial-WebSocket Bridge v2.0")
    print("  Target Port :", args.port)
    print("  Baud Rate   :", args.baud)
    print("  WebSocket   :", args.ws)
    print("=" * 65)

    if args.mock:
        run_mock_stream(args.ws)
        return

    # Check available ports
    all_ports = [p.device for p in serial.tools.list_ports.comports()]
    usb_ports = [
        p.device for p in serial.tools.list_ports.comports()
        if p.vid is not None or "USB" in (p.hwid or "").upper() or "USB" in (p.description or "").upper()
    ]
    print(f"[*] Available system COM ports: {all_ports if all_ports else 'None found'}")
    if usb_ports:
        print(f"[*] Detected USB Serial devices: {usb_ports}")

    target_port = args.port
    if target_port in all_ports and (target_port in usb_ports or target_port != DEFAULT_SERIAL_PORT):
        # Explicit user port or matching USB port
        pass
    elif usb_ports:
        print(f"[!] Target {target_port} not found, auto-selecting detected USB device: {usb_ports[0]}")
        target_port = usb_ports[0]
    else:
        print(f"[!] No ESP8266 / USB serial hardware detected (target {target_port} not available).")
        print(f"[*] Switching automatically to mock stream mode for development testing.")
        print(f"[*] Tip: Connect your ESP8266 and pass -p COM_PORT to connect real hardware.")
        run_mock_stream(args.ws)
        return

    ser = None
    ws = None
    line_buffer = ""
    last_reconnect_attempt = 0

    while True:
        try:
            # 1. Ensure Serial Port is connected
            if ser is None or not ser.is_open:
                now = time.time()
                if now - last_reconnect_attempt > 2.0:
                    last_reconnect_attempt = now
                    ser = connect_serial(target_port, args.baud)
                    if ser is None:
                        # Re-scan ports in case USB re-enumerated
                        current_ports = find_candidate_ports()
                        if current_ports and target_port not in current_ports:
                            target_port = current_ports[0]
                            print(f"[SERIAL] Switched to re-enumerated port {target_port}")
                time.sleep(0.05)
                continue

            # 2. Ensure WebSocket is connected
            if ws is None:
                ws = connect_websocket(args.ws)
                if ws is None:
                    time.sleep(1.0)
                    continue

            # Process incoming control frames (e.g., server PINGs)
            drain_ws(ws)

            # 3. ZERO-LAG BUFFER MANAGEMENT
            # Check how many bytes are queued in the OS/driver serial buffer
            in_waiting = ser.in_waiting
            if in_waiting > 0:
                # Read all pending bytes at once to prevent stale queue accumulation
                raw_chunk = ser.read(in_waiting).decode("utf-8", errors="ignore")
                line_buffer += raw_chunk

                # If buffer size grows abnormally (> 4096 bytes), truncate to avoid memory leaks
                if len(line_buffer) > 4096:
                    line_buffer = line_buffer[-512:]
                    ser.reset_input_buffer()

                # Process newline separated frames
                if "\n" in line_buffer:
                    lines = line_buffer.split("\n")
                    # Preserve incomplete trailing snippet for the next read cycle
                    line_buffer = lines[-1]
                    complete_lines = lines[:-1]

                    # Zero-lag technique: Iterate backwards from newest complete line
                    # to obtain freshest valid telemetry frame, discarding historical backlog
                    for line in reversed(complete_lines):
                        payload = parse_sensor_data(line)
                        if payload:
                            # Forward freshest telemetry frame immediately via WebSocket
                            try:
                                ws.send(json.dumps(payload))
                                print(
                                    f"[LIVE STREAM] {payload['status']:<7} | "
                                    f"Dist: {payload['distance']:>5.1f} cm | "
                                    f"Pitch: {payload['pitch']:>5.1f}\u00b0"
                                )
                            except Exception as ws_send_err:
                                print(f"[WS-ERR] Failed to send frame: {ws_send_err}")
                                if ws:
                                    try:
                                        ws.close()
                                    except Exception:
                                        pass
                                ws = None
                            # Break after forwarding freshest telemetry frame
                            break

            # Micro-sleep to yield CPU while keeping loop frequency > 100 Hz (<10ms latency)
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

if __name__ == "__main__":
    main()