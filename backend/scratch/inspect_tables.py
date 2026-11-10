import urllib.request
import json
import urllib.error

url_front = "https://nksmmrvniqyilgcsefyc.supabase.co"
key_front = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5rc21tcnZuaXF5aWxnY3NlZnljIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwNzgzNjMsImV4cCI6MjEwODY1NDM2M30.nlQxsFraVzrVIsGa4yJz85C6jHXj3enkgC4aWYj0MVU"

for table in ["sessions", "profiles", "devices", "telemetry_logs", "telemetry_events"]:
    req = urllib.request.Request(
        f"{url_front}/rest/v1/{table}?select=*&limit=5",
        headers={
            "apikey": key_front,
            "Authorization": f"Bearer {key_front}",
            "Content-Type": "application/json"
        }
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode('utf-8'))
            print(f"Table '{table}': {len(data)} rows found")
            if data:
                print(" Sample:", data[0])
    except urllib.error.HTTPError as e:
        print(f"Table '{table}' HTTPError {e.code}: {e.read().decode('utf-8')}")
    except Exception as e:
        print(f"Table '{table}' Error: {e}")

