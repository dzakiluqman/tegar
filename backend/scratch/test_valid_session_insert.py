import urllib.request
import json
import urllib.error

url = "https://nksmmrvniqyilgcsefyc.supabase.co"
key = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5rc21tcnZuaXF5aWxnY3NlZnljIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwNzgzNjMsImV4cCI6MjEwODY1NDM2M30.nlQxsFraVzrVIsGa4yJz85C6jHXj3enkgC4aWYj0MVU"
sess_id = "bdbb16a3-4c1c-4b30-b344-618292936be4"

test_payload = json.dumps([{
    "session_id": sess_id,
    "distance": 38.2,
    "pitch": 4.1,
    "postur_status": "WASPADA",
    "ai_fps": 26.0
}]).encode('utf-8')

req = urllib.request.Request(
    f"{url}/rest/v1/telemetry_logs",
    data=test_payload,
    headers={
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
        "Prefer": "return=representation"
    }
)

try:
    with urllib.request.urlopen(req, timeout=5) as resp:
        data = json.loads(resp.read().decode('utf-8'))
        print(">>> SUCCESS! Inserted row with session_id:", data)
except urllib.error.HTTPError as e:
    print(f"HTTPError {e.code}: {e.read().decode('utf-8')}")
except Exception as e:
    print("Error:", e)

