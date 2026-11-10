import os
from dotenv import load_dotenv
load_dotenv()

from supabase import create_client

url = os.getenv("SUPABASE_URL") or os.getenv("VITE_SUPABASE_URL", "")
key = os.getenv("SUPABASE_ANON_KEY") or os.getenv("VITE_SUPABASE_ANON_KEY", "")

print("URL found:", url)
print("Key length:", len(key))

sb = create_client(url, key)
res = sb.table("telemetry_logs").select("*").limit(2).execute()
print("Supabase query via supabase-py:", res.data)

