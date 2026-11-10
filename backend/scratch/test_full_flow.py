import urllib.request
import json
import urllib.error

url = "https://nksmmrvniqyilgcsefyc.supabase.co"
key = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5rc21tcnZuaXF5aWxnY3NlZnljIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwNzgzNjMsImV4cCI6MjEwODY1NDM2M30.nlQxsFraVzrVIsGa4yJz85C6jHXj3enkgC4aWYj0MVU"

email = "test_tegar_operator@example.com"
pwd = "TegarPassword123!"

# 1. Sign in
auth_payload = json.dumps({"email": email, "password": pwd}).encode('utf-8')
req = urllib.request.Request(
    f"{url}/auth/v1/token?grant_type=password",
    data=auth_payload,
    headers={"apikey": key, "Content-Type": "application/json"}
)
with urllib.request.urlopen(req, timeout=5) as r:
    res = json.loads(r.read().decode('utf-8'))
    user_token = res["access_token"]
    user_id = res["user"]["id"]
    print("Logged in user:", user_id)

# 2. Insert into profiles
prof_payload = json.dumps({
    "id": user_id,
    "email": email,
    "full_name": "Tegar Test Operator"
}).encode('utf-8')
req_prof = urllib.request.Request(
    f"{url}/rest/v1/profiles",
    data=prof_payload,
    headers={
        "apikey": key,
        "Authorization": f"Bearer {user_token}",
        "Content-Type": "application/json",
        "Prefer": "return=representation,resolution=merge-duplicates"
    }
)
try:
    with urllib.request.urlopen(req_prof, timeout=5) as r_prof:
        print("Profile created/upserted:", r_prof.status)
except urllib.error.HTTPError as e:
    print("Profile error:", e.read().decode('utf-8'))

# 3. Create Session
sess_payload = json.dumps({
    "user_id": user_id,
    "status": "ACTIVE",
    "compliance_rate": 100.0
}).encode('utf-8')
req_sess = urllib.request.Request(
    f"{url}/rest/v1/sessions",
    data=sess_payload,
    headers={
        "apikey": key,
        "Authorization": f"Bearer {user_token}",
        "Content-Type": "application/json",
        "Prefer": "return=representation"
    }
)
sess_id = None
try:
    with urllib.request.urlopen(req_sess, timeout=5) as r_sess:
        sess_data = json.loads(r_sess.read().decode('utf-8'))
        sess_id = sess_data[0]["id"]
        print("Session created successfully! Session ID:", sess_id)
except urllib.error.HTTPError as e:
    print("Session error:", e.read().decode('utf-8'))

# 4. Insert Telemetry Log linked to Session
if sess_id:
    log_payload = json.dumps([{
        "session_id": sess_id,
        "distance": 42.5,
        "pitch": 6.8,
        "postur_status": "WASPADA",
        "ai_fps": 26.5
    }]).encode('utf-8')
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
            data = json.loads(r_log.read().decode('utf-8'))
            print(">>> SUCCESS! Telemetry log inserted into Supabase:", data)
    except urllib.error.HTTPError as e:
        print(">>> FAILED to insert telemetry log:", e.read().decode('utf-8'))

