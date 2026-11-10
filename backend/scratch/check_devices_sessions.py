import os
from dotenv import load_dotenv
load_dotenv()
from supabase import create_client

url = os.getenv("SUPABASE_URL")
key = os.getenv("SUPABASE_ANON_KEY")
sb = create_client(url, key)

print("--- 1. Querying 'devices' ---")
dev_res = sb.table("devices").select("*").execute()
print(f"Total devices: {len(dev_res.data)}")
for d in dev_res.data[:5]:
    print(" ", d)

print("\n--- 2. Querying 'sessions' ---")
sess_res = sb.table("sessions").select("*").execute()
print(f"Total sessions: {len(sess_res.data)}")
for s in sess_res.data[:5]:
    print(" ", s)

print("\n--- 3. Testing Insert into 'devices' with anon key ---")
try:
    test_dev = sb.table("devices").insert({
        "device_name": "Test Probe Device",
        "is_active": True
    }).execute()
    print("Devices insert success:", test_dev.data)
except Exception as e:
    print("Devices insert error:", e)

print("\n--- 4. Testing Insert into 'sessions' with anon key ---")
try:
    test_s = sb.table("sessions").insert({
        "status": "TEST",
        "compliance_rate": 100.0
    }).execute()
    print("Sessions insert success:", test_s.data)
except Exception as e:
    print("Sessions insert error:", e)

