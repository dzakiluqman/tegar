import urllib.request
import json

url_front = "https://nksmmrvniqyilgcsefyc.supabase.co"
key_front = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5rc21tcnZuaXF5aWxnY3NlZnljIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwNzgzNjMsImV4cCI6MjEwODY1NDM2M30.nlQxsFraVzrVIsGa4yJz85C6jHXj3enkgC4aWYj0MVU"

def test_supabase(url, key, label):
    print(f"\n--- Testing {label} ({url}) ---")
    req = urllib.request.Request(
        f"{url}/rest/v1/telemetry_logs?select=*&order=created_at.desc&limit=5",
        headers={
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json"
        }
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode('utf-8'))
            print(f"Status: {resp.status}, count returned: {len(data)}")
            for item in data:
                print(item)
    except Exception as e:
        print(f"Error querying {label}: {e}")

test_supabase(url_front, key_front, "Frontend Project (nksmmrvniqyilgcsefyc)")

