import urllib.request
import json
import urllib.error

url = "https://nksmmrvniqyilgcsefyc.supabase.co"
key = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5rc21tcnZuaXF5aWxnY3NlZnljIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwNzgzNjMsImV4cCI6MjEwODY1NDM2M30.nlQxsFraVzrVIsGa4yJz85C6jHXj3enkgC4aWYj0MVU"
user_token = None
user_id = "8acf9701-aba4-424a-986f-181a421097fa"
email = "test_tegar_operator@example.com"
pwd = "TegarPassword123!"

auth_payload = json.dumps({"email": email, "password": pwd}).encode('utf-8')
req = urllib.request.Request(
    f"{url}/auth/v1/token?grant_type=password",
    data=auth_payload,
    headers={"apikey": key, "Content-Type": "application/json"}
)
with urllib.request.urlopen(req, timeout=5) as r:
    user_token = json.loads(r.read().decode('utf-8'))["access_token"]

# Try inserting with user_id
sess_id = "bdbb16a3-4c1c-4b30-b344-618292936be4"
for attempt in [
    {"session_id": sess_id, "distance": 42.5, "pitch": 6.8, "postur_status": "WASPADA", "ai_fps": 26.5, "user_id": user_id},
    {"session_id": sess_id, "distance": 42.5, "pitch": 6.8, "postur_status": "WASPADA"},
]:
    log_payload = json.dumps([attempt]).encode('utf-8')
    req_log = urllib.request.Request(
        f"{url}/rest/v1/telemetry_logs",
        data=log_payload,
        headers={
            "apikey": key,
            "Authorization": f"Bearer {user_token}",
            "Content-Type": "application/json",
            "Prefer": "return=representation"
        }
    )
    try:
        with urllib.request.urlopen(req_log, timeout=5) as r_log:
            print("SUCCESS with payload:", attempt)
            print("Response:", r_log.read().decode('utf-8'))
            break
    except urllib.error.HTTPError as e:
        print("Failed with payload keys:", list(attempt.keys()), "Error:", e.read().decode('utf-8'))

