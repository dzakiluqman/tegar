import urllib.request
import json
import urllib.error

url = "https://nksmmrvniqyilgcsefyc.supabase.co"
key = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5rc21tcnZuaXF5aWxnY3NlZnljIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwNzgzNjMsImV4cCI6MjEwODY1NDM2M30.nlQxsFraVzrVIsGa4yJz85C6jHXj3enkgC4aWYj0MVU"

def test_auth_and_insert():
    email = "test_tegar_operator@example.com"
    pwd = "TegarPassword123!"

    # 1. Try signing in
    auth_payload = json.dumps({"email": email, "password": pwd}).encode('utf-8')
    req = urllib.request.Request(
        f"{url}/auth/v1/token?grant_type=password",
        data=auth_payload,
        headers={"apikey": key, "Content-Type": "application/json"}
    )
    user_token = None
    user_id = None
    try:
        with urllib.request.urlopen(req, timeout=5) as r:
            res = json.loads(r.read().decode('utf-8'))
            user_token = res["access_token"]
            user_id = res["user"]["id"]
            print("Signed in existing test user:", user_id)
    except urllib.error.HTTPError as e:
        # If user does not exist, try sign up
        print("Sign-in failed, trying signup...")
        signup_payload = json.dumps({"email": email, "password": pwd, "data": {"full_name": "Tegar Test"}}).encode('utf-8')
        req_up = urllib.request.Request(
            f"{url}/auth/v1/signup",
            data=signup_payload,
            headers={"apikey": key, "Content-Type": "application/json"}
        )
        try:
            with urllib.request.urlopen(req_up, timeout=5) as r_up:
                res_up = json.loads(r_up.read().decode('utf-8'))
                user_token = res_up.get("access_token")
                user_id = res_up.get("user", {}).get("id")
                print("Signed up user:", user_id, "token:", bool(user_token))
        except urllib.error.HTTPError as e_up:
            print("Signup error:", e_up.read().decode('utf-8'))

    if not user_token:
        print("No access token acquired.")
        return

    # 2. Try creating session with user_token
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
            print("Created session:", sess_id)
    except urllib.error.HTTPError as e_sess:
        print("Session creation error:", e_sess.read().decode('utf-8'))

    # 3. Try inserting telemetry log with user_token
    log_payload = json.dumps([{
        "session_id": sess_id,
        "distance": 55.0,
        "pitch": 5.0,
        "postur_status": "AMAN",
        "ai_fps": 28.0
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
            log_data = json.loads(r_log.read().decode('utf-8'))
            print("Successfully inserted telemetry log with authenticated user!", log_data)
    except urllib.error.HTTPError as e_log:
        print("Telemetry log insert error:", e_log.read().decode('utf-8'))

test_auth_and_insert()

