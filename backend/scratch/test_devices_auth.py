import urllib.request, json, os
from dotenv import load_dotenv
load_dotenv()

url = os.getenv("SUPABASE_URL")
key = os.getenv("SUPABASE_ANON_KEY")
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
    tok = json.loads(r.read().decode('utf-8'))["access_token"]

# Test devices
dev_payload = json.dumps({"user_id": user_id, "device_name": "ESP32-S3 Desk Node", "is_active": True}).encode('utf-8')
req_dev = urllib.request.Request(
    f"{url}/rest/v1/devices",
    data=dev_payload,
    headers={"apikey": key, "Authorization": f"Bearer {tok}", "Content-Type": "application/json", "Prefer": "return=representation"}
)
try:
    with urllib.request.urlopen(req_dev, timeout=5) as r:
        print("Devices with Auth token:", r.read().decode('utf-8'))
except Exception as e:
    if hasattr(e, "read"):
        print("Devices Auth Error:", e.read().decode('utf-8'))
    else:
        print("Devices Error:", e)

