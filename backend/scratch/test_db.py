import os
import psycopg2

db_url = "postgresql://postgres:[OX3ugRQvetyoLMAT]@db.[cmjczokqgewufzjehkcz].supabase.co:5432/postgres"

# Clean brackets if they were literal or placeholders
clean_url = db_url.replace("[", "").replace("]", "")
print("Testing DB connection to:", clean_url.split("@")[-1])

try:
    conn = psycopg2.connect(clean_url, connect_timeout=5)
    cur = conn.cursor()
    cur.execute("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public';")
    tables = [r[0] for r in cur.fetchall()]
    print("Connected! Public tables:", tables)
    for t in tables:
        cur.execute(f"SELECT COUNT(*) FROM {t};")
        cnt = cur.fetchone()[0]
        print(f" - {t}: {cnt} rows")
    cur.close()
    conn.close()
except Exception as e:
    print("Database connection error:", e)

