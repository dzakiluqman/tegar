# Panduan Pengujian Performa TEGAR (Lighthouse, k6, dan JMeter)

Dokumen ini berisi prosedur standar untuk menguji performa **branch `baseline`** dan **branch `optimized`** dengan skenario yang identik sehingga seluruh metrik pada laporan PDF dapat direproduksi secara valid.

---

## 1. Pengujian Frontend Web (`tegar.space`) — Google Lighthouse

> **Penting:** Untuk pengujian lokal yang akurat, **selalu uji hasil build produksi (`npm run build && npm run preview`)** pada port `4173`, bukan dev server Vite (`5173`), karena mode dev tidak melakukan minifikasi dan code-splitting.

### A. Checklist Pengujian Incognito (Chrome DevTools / CLI)
1. Buka Google Chrome dalam mode **Incognito** (`Ctrl + Shift + N`) agar ekstensi browser dan cache lama tidak memengaruhi hasil.
2. Pastikan target URL aktif:
   - Produksi lokal: `http://127.0.0.1:4173` (via `cd frontend && npm run build && npm run preview -- --port 4173`)
   - Atau domain deploy: `https://YOUR_TARGET_URL` (misalnya `https://tegar.space`).
3. Jalankan audit untuk **kedua profil**:
   - **Mobile** (Simulasi CPU 4x slowdown + Slow 4G throttling default Lighthouse)
   - **Desktop** (`--preset=desktop`)
4. Catat 5 metrik utama:
   - **Performance Score** (0–100)
   - **FCP** (*First Contentful Paint*)
   - **LCP** (*Largest Contentful Paint*)
   - **TBT** (*Total Blocking Time*)
   - **CLS** (*Cumulative Layout Shift*)
5. Lakukan minimal **3 kali run** per mode (Mobile & Desktop) dan ambil nilai **median** untuk menghindari noise jaringan/CPU.

### B. Perintah Otomatis via PowerShell (`benchmarks/run-lighthouse.ps1`)

#### Uji Branch `baseline`:
```powershell
git checkout baseline
cd frontend
npm run build
Start-Process powershell -ArgumentList "-NoExit", "-Command", "npm run preview -- --port 4173"
cd ..
.\benchmarks\run-lighthouse.ps1 -BranchLabel baseline -TargetUrl "http://127.0.0.1:4173"
```

#### Uji Branch `optimized`:
```powershell
git checkout optimized
cd frontend
npm run build
Start-Process powershell -ArgumentList "-NoExit", "-Command", "npm run preview -- --port 4173"
cd ..
.\benchmarks\run-lighthouse.ps1 -BranchLabel optimized -TargetUrl "http://127.0.0.1:4173"
```

*(Untuk menguji URL deploy seperti `https://YOUR_TARGET_URL`, cukup ganti parameter `-TargetUrl "https://YOUR_TARGET_URL"`).*

---

## 2. Pengujian Backend & Pipeline API — k6

Pastikan backend FastAPI sedang berjalan pada branch yang diuji:
```powershell
cd backend
.\venv\Scripts\activate
uvicorn main:app --host 127.0.0.1 --port 8000
```

### Jalankan k6 (Skenario Identik: ramp-up 20 VUs -> 50 VUs selama 50 detik)
```powershell
# Branch baseline
k6 run -e TARGET_URL=http://127.0.0.1:8000 --summary-export=benchmarks/k6-baseline.json benchmarks/k6-telemetry-load.js

# Branch optimized (setelah checkout optimized & restart uvicorn)
k6 run -e TARGET_URL=http://127.0.0.1:8000 --summary-export=benchmarks/k6-optimized.json benchmarks/k6-telemetry-load.js
```

Parameter opsional:
- `-e TEST_USER_ID=YOUR_SUPABASE_USER_UUID`
- `-e TEST_SESSION_ID=YOUR_ACTIVE_SESSION_UUID`
- `-e ENABLE_WRITE_TEST=false` (jika ingin menguji endpoint baca saja tanpa write batch)

---

## 3. Pengujian Backend & Pipeline API — Apache JMeter (Alternatif)

```powershell
# Branch baseline (Non-GUI mode)
jmeter -n -t benchmarks/jmeter-tegar-plan.jmx -JBASE_HOST=127.0.0.1 -JBASE_PORT=8000 -l benchmarks/jmeter-baseline.jtl -e -o benchmarks/jmeter-report-baseline

# Branch optimized (Non-GUI mode)
jmeter -n -t benchmarks/jmeter-tegar-plan.jmx -JBASE_HOST=127.0.0.1 -JBASE_PORT=8000 -l benchmarks/jmeter-optimized.jtl -e -o benchmarks/jmeter-report-optimized
```
