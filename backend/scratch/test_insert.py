import urllib.request
import json
import urllib.error

url_front = "https://nksmmrvniqyilgcsefyc.supabase.co"
key_front = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5rc21tcnZuaXF5aWxnY3NlZnljIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwNzgzNjMsImV4cCI6MjEwODY1NDM2M30.nlQxsFraVzrVIsGa4yJz85C6jHXj3enkgC4aWYj0MVU"

def test_insert():
    payload = json.dumps([{
        "distance": 45.0,
        "pitch": 10.0,
        "postur_status": "AMAN",
        "ai_fps": 30.0
    }]).encode('utf-8')
    req = urllib.request.Request(
        f"{url_front}/rest/v1/telemetry_logs",
        data=payload,
        headers={
            "apikey": key_front,
            "Authorization": f"Bearer {key_front}",
            "Content-Type": "application/json",
            "Prefer": "return=representation"
        }
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode('utf-8'))
            print("INSERT SUCCESS:", data)
    except urllib.error.HTTPError as e:
        print(f"HTTPError {e.code}: {e.read().decode('utf-8')}")
    except Exception as e:
        print(f"Error: {e}")

test_insert()

