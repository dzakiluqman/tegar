import urllib.request
import json
import urllib.error

url = "https://nksmmrvniqyilgcsefyc.supabase.co"
key = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5rc21tcnZuaXF5aWxnY3NlZnljIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwNzgzNjMsImV4cCI6MjEwODY1NDM2M30.nlQxsFraVzrVIsGa4yJz85C6jHXj3enkgC4aWYj0MVU"

# First, let's see if we can create a session or insert directly into telemetry_logs
print("--- 1. Testing Direct Insert to telemetry_logs with anon key ---")
test_payload = json.dumps([{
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
        print("SUCCESS! Inserted row:", data)
except urllib.error.HTTPError as e:
    print(f"HTTPError {e.code}: {e.read().decode('utf-8')}")
except Exception as e:
    print("Error:", e)

# 2. Check current row count in telemetry_logs
print("\n--- 2. Checking telemetry_logs count ---")
req_get = urllib.request.Request(
    f"{url}/rest/v1/telemetry_logs?select=*&order=created_at.desc&limit=5",
    headers={
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json"
    }
)
try:
    with urllib.request.urlopen(req_get, timeout=5) as resp:
        data = json.loads(resp.read().decode('utf-8'))
        print(f"telemetry_logs has {len(data)} latest rows:")
        for r in data:
            print(" -", r)
except urllib.error.HTTPError as e:
    print(f"HTTPError {e.code}: {e.read().decode('utf-8')}")
except Exception as e:
    print("Error:", e)

