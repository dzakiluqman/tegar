import urllib.request
import json
import random

# Generate 100 simulated raw samples over 5 seconds
raw_points = []
for i in range(100):
    raw_points.append({
        "distance": round(40.0 + random.uniform(-2.0, 2.0), 1),
        "pitch": round(5.0 + random.uniform(-1.0, 1.0), 1),
        "postur_status": "AMAN",
        "ai_fps": 27.5
    })

# Add 1 slight slouch sample in the middle to test dominant status
raw_points[45]["postur_status"] = "WASPADA"

print(f"Sending batch of {len(raw_points)} raw samples...")
payload = json.dumps({
    "session_id": "bdbb16a3-4c1c-4b30-b344-618292936be4",
    "points": raw_points
}).encode('utf-8')

req = urllib.request.Request(
    "http://127.0.0.1:8000/api/telemetry/log-batch",
    data=payload,
    headers={"Content-Type": "application/json"}
)

with urllib.request.urlopen(req, timeout=5) as resp:
    res = json.loads(resp.read().decode('utf-8'))
    print("API Response:", res)
    assert res.get("inserted") == 1, f"Expected exactly 1 inserted record, got {res.get('inserted')}"

# Fetch latest record in Supabase to verify it contains the averaged values
import os
from dotenv import load_dotenv
load_dotenv()
from supabase import create_client

url = os.getenv("SUPABASE_URL")
key = os.getenv("SUPABASE_ANON_KEY")
sb = create_client(url, key)
latest = sb.table("telemetry_logs").select("*").order("id", desc=True).limit(1).execute()
print("\n>>> Latest record stored in Supabase:")
print(latest.data[0])

