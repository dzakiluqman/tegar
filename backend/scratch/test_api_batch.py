import urllib.request
import json
import time

payload = json.dumps({
    "session_id": "bdbb16a3-4c1c-4b30-b344-618292936be4",
    "points": [
        {"distance": 45.5, "pitch": 7.2, "postur_status": "AMAN", "ai_fps": 27.0}
    ]
}).encode('utf-8')

req = urllib.request.Request(
    "http://127.0.0.1:8000/api/telemetry/log-batch",
    data=payload,
    headers={"Content-Type": "application/json"}
)

with urllib.request.urlopen(req, timeout=5) as resp:
    print("Endpoint response:", resp.read().decode('utf-8'))

time.sleep(1)

# Now check Supabase count
from dotenv import load_dotenv
import os
load_dotenv()
from supabase import create_client
url = os.getenv("SUPABASE_URL")
key = os.getenv("SUPABASE_ANON_KEY")
sb = create_client(url, key)
res = sb.table("telemetry_logs").select("*").order("created_at", desc=True).limit(5).execute()
print(f"telemetry_logs currently has {len(res.data)} latest records:")
for r in res.data:
    print(" -", r)

