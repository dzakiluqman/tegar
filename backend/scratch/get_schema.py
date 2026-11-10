import urllib.request
import json

url_front = "https://nksmmrvniqyilgcsefyc.supabase.co"
key_front = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5rc21tcnZuaXF5aWxnY3NlZnljIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwNzgzNjMsImV4cCI6MjEwODY1NDM2M30.nlQxsFraVzrVIsGa4yJz85C6jHXj3enkgC4aWYj0MVU"

req = urllib.request.Request(
    f"{url_front}/rest/v1/",
    headers={
        "apikey": key_front,
        "Authorization": f"Bearer {key_front}"
    }
)

try:
    with urllib.request.urlopen(req, timeout=5) as resp:
        schema = json.loads(resp.read().decode('utf-8'))
        print("Definitions in OpenAPI:")
        for name, defn in schema.get("definitions", {}).items():
            print(f"- {name}: {list(defn.get('properties', {}).keys())}")
except Exception as e:
    print("Error:", e)

