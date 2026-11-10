import os
from dotenv import load_dotenv
load_dotenv()
from supabase import create_client

url = os.getenv("SUPABASE_URL")
key = os.getenv("SUPABASE_ANON_KEY")
sb = create_client(url, key)

res = sb.table("telemetry_logs").select("id", count="exact").execute()
print(f"Total count of rows in telemetry_logs: {res.count}")

