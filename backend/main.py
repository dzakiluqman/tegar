from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from typing import List, Optional
import json
import time
import logging

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("tegar_backend")

app = FastAPI(
    title="TEGAR IoT Telemetry API",
    description="High-performance backend & WebSocket broker for TEGAR Ergonomics Telemetry Monitoring",
    version="2.0.0"
)

# Robust CORS Configuration for local and remote dashboards
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class TelemetryPayload(BaseModel):
    distance: float = Field(..., description="Distance in cm")
    pitch: float = Field(..., description="Pitch angle in degrees")
    status: str = Field(..., description="AMAN | WASPADA | BAHAYA | STANDBY")
    timestamp: Optional[float] = Field(default=None, description="Unix timestamp in ms")

class ConnectionManager:
    def __init__(self):
        self.active_connections: List[WebSocket] = []
        self.latest_telemetry: dict = {
            "distance": 0.0,
            "pitch": 0.0,
            "status": "STANDBY",
            "timestamp": time.time() * 1000
        }

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.append(websocket)
        logger.info(f"WebSocket client connected. Total clients: {len(self.active_connections)}")
        # Send initial snapshot immediately to eliminate blank screen state
        try:
            await websocket.send_json({
                "type": "telemetry",
                **self.latest_telemetry
            })
        except Exception as e:
            logger.warning(f"Error sending initial state: {e}")

    def disconnect(self, websocket: WebSocket):
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)
            logger.info(f"WebSocket client disconnected. Total clients: {len(self.active_connections)}")

    async def broadcast(self, message: dict, sender: Optional[WebSocket] = None):
        """Broadcast payload to all connected clients (except sender if specified)."""
        # Ensure timestamp is attached
        if "timestamp" not in message or not message["timestamp"]:
            message["timestamp"] = round(time.time() * 1000, 2)
        
        # Update latest cached telemetry
        self.latest_telemetry.update({
            "distance": message.get("distance", self.latest_telemetry["distance"]),
            "pitch": message.get("pitch", self.latest_telemetry["pitch"]),
            "status": message.get("status", self.latest_telemetry["status"]),
            "timestamp": message["timestamp"]
        })

        disconnected: List[WebSocket] = []
        for connection in self.active_connections:
            # We broadcast to all dashboard clients; if sender is the serial bridge,
            # sender doesn't need its own echo, but dashboards will receive it
            if connection == sender:
                continue
            try:
                await connection.send_json(message)
            except Exception:
                disconnected.append(connection)

        # Cleanup dead sockets
        for dead_ws in disconnected:
            self.disconnect(dead_ws)

manager = ConnectionManager()

# 1. Health check & Telemetry Snapshot APIs
@app.get("/api/health")
async def health_check():
    return {
        "status": "healthy",
        "active_clients": len(manager.active_connections),
        "latest_telemetry": manager.latest_telemetry,
        "server_time_ms": round(time.time() * 1000, 2)
    }

@app.get("/api/telemetry")
async def get_latest_telemetry():
    return manager.latest_telemetry

# 2. HTTP POST Ingestion (Fallback from ESP8266 WiFi)
@app.post("/api/telemetry")
async def receive_telemetry(data: TelemetryPayload):
    payload = data.model_dump()
    if not payload.get("timestamp"):
        payload["timestamp"] = round(time.time() * 1000, 2)
    await manager.broadcast(payload)
    return {"message": "Data broadcasted", "data": payload}

# 3. High-Performance WebSocket Ingestion & Broadcast Endpoint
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
                    # Broadcast immediately to all connected web dashboards
                    await manager.broadcast(data, sender=websocket)
            except json.JSONDecodeError:
                logger.warning(f"Received non-JSON message: {text}")
    except WebSocketDisconnect:
        manager.disconnect(websocket)
    except Exception as e:
        logger.error(f"WebSocket session error: {e}")
        manager.disconnect(websocket)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)