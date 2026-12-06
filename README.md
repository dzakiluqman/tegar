# 🌐 TEGAR — Teknologi Ergonomi Anti Rungkuk

> **Tugas Mata Kuliah Teknologi Sistem Terintegrasi — Optimasi Performa Sistem Terintegrasi**  
> **Kelompok 4:**
> - **Kartika Salsabila**
> - **Dzakii Luqman Faid**

---

## 1. Identitas Proyek & Arsitektur Sistem

**TEGAR (Teknologi Ergonomi Anti Rungkuk)** adalah sistem pemantauan postur duduk berbasis IoT *real-time* yang menggabungkan sensor wearable, sensor ultrasonik meja, visi komputer (**MediaPipe Pose**), aktuator peringatan fisik (LED lalu lintas & active buzzer), layanan backend **FastAPI**, basis data cloud **Supabase (`tegar-db`)**, serta dasbor web **React + Vite (`tegar.space`)**.

### Ringkasan Arsitektur Terintegrasi

```text
┌───────────────────────────────────────┐     ┌───────────────────────────────────────────┐
│   Node 1: ESP-12E (Wearable Back)     │     │   Node 2: ESP32-S3-CAM (Desk Gateway)     │
│ - MPU-6050 6-Axis IMU (I2C D2/D1)     │     │ - HC-SR04 Ultrasonic (Trig 41 / Echo 42)  │
│ - Mengukur sudut kemiringan (Pitch)   │     │ - Kamera OV3660 / OV2640 (MJPEG :81)      │
│ - Wi-Fi UDP (:8888) / USB Serial      │     │ - Traffic Light LED & Active Buzzer       │
└──────────────────┬────────────────────┘     └────────────────────┬──────────────────────┘
                   │                                               │
                   └───────────────────────┬───────────────────────┘
                                           ▼
                   ┌───────────────────────────────────────────────┐
                   │     Backend FastAPI & Data Fusion Engine      │
                   │ - backend/main.py, dual_fusion.py, bridge.py  │
                   │ - MediaPipe Pose (backend/vision_pipeline.py) │
                   │ - TelemetryBatchBuffer & PostureStabilizer    │
                   └───────────────┬───────────────┬───────────────┘
                                   │               │
         WebSocket / REST (GZip)   │               │ Batched & Throttled I/O
                                   ▼               ▼
                   ┌───────────────────────┐   ┌───────────────────────────────┐
                   │ Dasbor Web tegar.space│◄─►│   Supabase Cloud (tegar-db)   │
                   │ - React 19 + Vite 8   │   │ - profiles, devices, sessions │
                   │ - Web Serial & Webcam │   │ - telemetry_logs, audit_logs  │
                   │   MediaPipe Pose      │   │ - ai_analytics_summary        │
                   └───────────────────────┘   └───────────────────────────────┘
```

### Ambang Batas Ergonomi (`backend/dual_fusion.py`)

| Status | Jarak (`HC-SR04`) | Pitch (`MPU-6050`) | Leher / Pose (`MediaPipe`) | Indikator LED & Buzzer |
| :--- | :--- | :--- | :--- | :--- |
| **AMAN** | `> 45.0 cm` | `<= 10.0°` | `<= 12.0°` & tidak membungkuk | LED Hijau aktif, Buzzer mati |
| **WASPADA** | `25.0 – 45.0 cm` | `10.1° – 25.0°` | `12.1° – 25.0°` | LED Kuning aktif, Beep berkala |
| **BAHAYA** | `< 25.0 cm` | `> 25.0°` | `> 25.0°` atau `is_slouching` | LED Merah aktif, Alarm Buzzer aktif |
| **STANDBY** | Tidak terbaca / `< 0` | Tidak terbaca | Tidak ada pembacaan | Standby (Mode Zero-Simulation) |

---

## 2. Struktur Branch & Riwayat Optimasi

Repositori ini memisahkan kondisi kode sebelum dan sesudah optimasi ke dalam dua branch utama agar pengujian perbandingan (**A/B Benchmark**) dapat direproduksi secara adil:

| Branch | Peran | Deskripsi |
| :--- | :--- | :--- |
| **`baseline`** | Titik awal (*before optimization*) | Menyimpan kondisi kode awal yang bersih sebelum dilakukan optimasi performa, tanpa modifikasi logika optimasi. |
| **`optimized`** | Kode hasil optimasi (*after optimization*) | Bercabang dari `baseline`, berisi perbaikan bottleneck terstruktur per kategori (Telemetri/Supabase, Pemrosesan & Aliran Data, Frontend Dasbor), suite benchmark, serta dokumentasi. |

### Bottleneck yang Ditemukan & Implementasi Optimasi (`optimized`)

#### A. Pengiriman & Penyimpanan Telemetri ke Supabase (`tegar-db`)
| Bottleneck (`baseline`) | Optimasi Diterapkan (`optimized`) | Lokasi File |
| :--- | :--- | :--- |
| Pemanggilan `supabase_client.table(...).execute()` dilakukan secara **sinkron & blocking** di dalam endpoint `async def` (`/api/sessions/start`, `/api/sessions/close`, `/api/telemetry/calibrate`, `/api/insights/prediction`) sehingga memblokir *event loop* FastAPI saat beban konkuren. | Seluruh operasi Supabase I/O dipindahkan ke `asyncio.to_thread(...)` agar *event loop* tetap responsif menangani WebSocket dan request paralel. | [backend/main.py](backend/main.py) |
| `POST /api/telemetry/log-batch` dan `supabase_batch_sync_loop` tetap mengirim `INSERT` berulang meski nilai sensor stabil (dan berisiko `TypeError` saat nilai `None` di mode parsial). | Penambahan **`TelemetryBatchBuffer`** dengan *connection reuse*, window batching (`5s`), deduplikasi pembacaan stabil (`|Δdist| < 1.0 cm`, `|Δpitch| < 0.8°`) dalam *heartbeat* `15s`, *immediate flush* saat status berubah, serta guard `None`. | [backend/main.py](backend/main.py), [frontend/src/lib/supabase.js](frontend/src/lib/supabase.js) |
| `GET /api/insights/prediction` menjalankan `SELECT *` + upsert `ai_analytics_summary` di setiap request; `createMonitoringSession` di frontend juga memicu request ganda ke `/api/sessions/start`. | Penambahan TTL cache (`30s` di backend, `15s` di frontend), *column projection* (`select('distance,pitch,postur_status,ai_fps,created_at')`), pembatasan `.limit(2000)`, serta throttling upsert per user (`60s`) dan penghapusan insert sesi ganda. | [backend/main.py](backend/main.py), [backend/ml_predictor.py](backend/ml_predictor.py), [frontend/src/lib/supabase.js](frontend/src/lib/supabase.js) |

#### B. Pemrosesan & Aliran Data Real-Time
| Bottleneck (`baseline`) | Optimasi Diterapkan (`optimized`) | Lokasi File |
| :--- | :--- | :--- |
| `pnp_hardware_watcher_loop` melakukan `sleep(0.01)` dan menyiarkan snapshot WebSocket hingga **100 Hz**, bahkan ketika tidak ada frame baru yang masuk dari serial/UDP/vision. | Pelacakan `ingest_seq` pada `DualDataFusionEngine` + rate-limiter broadcast maks `~20 Hz` (`50ms`), dengan *instant bypass* saat terjadi transisi status ergonomi. | [backend/dual_fusion.py](backend/dual_fusion.py), [backend/main.py](backend/main.py) |
| Noise sensor HC-SR04 / MPU-6050 di sekitar ambang batas (`25 cm`, `45 cm`, `10°`, `25°`) menyebabkan status `AMAN ↔ WASPADA ↔ BAHAYA` berkedip cepat, memicu buzzer & log audit berulang. | Penambahan **`PostureStatusStabilizer`** (histeresis deadband `±1.5 cm` / `±1.0°` dan jendela konfirmasi `250ms`) serta *cooldown* `3.0s` per tipe insiden audit. | [backend/dual_fusion.py](backend/dual_fusion.py), [backend/main.py](backend/main.py) |
| `_render_worker` pada pipeline visi tetap menggambar kerangka OpenCV dan kompresi JPEG (`cv2.imencode`) pada 30 FPS meski tidak ada klien yang menonton `/api/vision/stream`. | Pelacakan `_active_stream_clients` pada `generate_mjpeg_stream`; melewati rendering & encoding JPEG saat tidak ada viewer aktif, serta melewati inferensi MediaPipe jika `_frame_seq` belum berubah. | [backend/vision_pipeline.py](backend/vision_pipeline.py) |
| Endpoint REST belum mengaktifkan kompresi respons, `GET /api/devices` memanggil `scan_usb_ports()` secara sinkron setiap hit, dan React melakukan re-render setiap paket sensor masuk. | Aktivasi `GZipMiddleware(minimum_size=500)`, cache `scan_usb_ports()` selama `2.0s` + `asyncio.to_thread`, memoization `PitchGauge` & `DualSensorGraph` (`React.memo`), throttling UI telemetry `65ms`, dan guard probe `127.0.0.1:8000` saat berjalan di cloud. | [backend/main.py](backend/main.py), [frontend/src/components/dashboard/TelemetryDashboard.jsx](frontend/src/components/dashboard/TelemetryDashboard.jsx) |

#### C. Performa Frontend / Dasbor Web (`tegar.space`)
| Bottleneck (`baseline`) | Optimasi Diterapkan (`optimized`) | Dampak Terukur (Build Lokal) |
| :--- | :--- | :--- |
| `frontend/public/assets/auth-banner.jpg` berukuran **942,635 bytes** (~943 KB) dan `logo tegar background gradient.png` berukuran **33,814 bytes**. | Konversi & kompresi ke format WebP + JPEG/PNG teroptimasi via `<picture>`, disertai `width`, `height`, dan `decoding="async"` untuk mencegah CLS. | `auth-banner.webp`: **137,838 bytes** (-85.4%); `logo-tegar.webp`: **3,306 bytes** (-90.2%). |
| `frontend/index.html` memuat skrip eksternal `@mediapipe/pose/pose.js` secara *eager* di halaman login dan memuat banyak bobot font Google Fonts (`Inter` + bobot `300/800/italic`) secara sinkron. | Menghapus `<script>` MediaPipe *eager* (sudah di-load dinamis saat kamera diaktifkan di `mediapipePose.js`), memangkas bobot font ke varian terpakai, serta memuat font secara *non-render-blocking*. | Mengurangi *unused JS* & mempercepat FCP/TBT pada load awal. |
| Seluruh halaman (`AuthLayout`, `TelemetryDashboard`, `InsightsPage`, `DevicesPage`, `PreferencesPage`) digabung dalam satu chunk JS monolith **613.82 kB** (`gzip: 166.68 kB`). | Route-based code splitting (`React.lazy` + `Suspense`) di [App.jsx](frontend/src/App.jsx) dan vendor chunk splitting (`react-vendor`, `supabase-vendor`, `icons-vendor`) di [vite.config.js](frontend/vite.config.js) + header cache immutable di [vercel.json](vercel.json). | Chunk entry utama turun ke **28.05 kB** (`gzip: 10.02 kB`); `AuthLayout` **10.04 kB**; warning >500 kB hilang sepenuhnya. |

---

## 3. Panduan Instalasi & Menjalankan Aplikasi

### Prasyarat
- **Python 3.10+** (disarankan virtual environment di `backend/venv`)
- **Node.js 20+** & **npm**
- *(Opsional untuk pengujian)* **k6**, **Apache JMeter 5.6+**, dan **Google Chrome** / **Lighthouse CLI**

### Konfigurasi Environment Variables

Salin template environment dan isi dengan kredensial Anda sendiri (**jangan pernah commit file `.env`**):

1. **Backend (`backend/.env` dari `backend/.env.example`):**
   ```env
   SUPABASE_URL=YOUR_SUPABASE_URL
   SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
   DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@db.YOUR_PROJECT_REF.supabase.co:5432/postgres
   SERIAL_PORT=COM3
   BAUD_RATE=115200
   WS_URL=ws://127.0.0.1:8000/ws/telemetry
   ```

2. **Frontend (`frontend/.env` dari `frontend/.env.example`):**
   ```env
   VITE_SUPABASE_URL=YOUR_SUPABASE_URL
   VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
   ```

### Instalasi Dependensi

```powershell
# 1. Backend
cd backend
python -m venv venv
.\venv\Scripts\activate
pip install -r requirements.txt
cd ..

# 2. Frontend
cd frontend
npm install
cd ..
```

### Menjalankan Aplikasi (Berlaku untuk `baseline` maupun `optimized`)

Pilih branch yang ingin diuji (`git checkout baseline` atau `git checkout optimized`), lalu jalankan:

**Terminal 1 — Backend FastAPI (Port `8000`):**
```powershell
cd backend
.\venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000
```

**Terminal 2 — Frontend Mode Development (`5173`) atau Production Preview (`4173`, direkomendasikan untuk Lighthouse):**
```powershell
cd frontend
# Mode development:
npm run dev

# ATAU Mode production preview (untuk audit Lighthouse yang akurat):
npm run build
npm run preview -- --port 4173
```

---

## 4. Panduan Reproduksi Pengujian (Lighthouse & k6 / JMeter)

Seluruh skrip uji dan panduan detail tersedia di folder [`benchmarks/`](benchmarks/):
- [benchmarks/BENCHMARK_GUIDE.md](benchmarks/BENCHMARK_GUIDE.md) — Langkah pengujian lengkap
- [benchmarks/k6-telemetry-load.js](benchmarks/k6-telemetry-load.js) — Skrip beban k6 (20–50 VUs, read + batch write)
- [benchmarks/jmeter-tegar-plan.jmx](benchmarks/jmeter-tegar-plan.jmx) — Test Plan Apache JMeter
- [benchmarks/run-lighthouse.ps1](benchmarks/run-lighthouse.ps1) — Otomasi Google Lighthouse Mobile & Desktop (Incognito)

### A. Menjalankan Uji Backend (k6)

```powershell
# 1. Pastikan uvicorn berjalan pada branch `baseline`, lalu jalankan:
k6 run -e TARGET_URL=http://127.0.0.1:8000 --summary-export=benchmarks/k6-baseline.json benchmarks/k6-telemetry-load.js

# 2. Pindah ke branch `optimized`, restart uvicorn, lalu jalankan skenario identik:
k6 run -e TARGET_URL=http://127.0.0.1:8000 --summary-export=benchmarks/k6-optimized.json benchmarks/k6-telemetry-load.js
```

### B. Menjalankan Uji Frontend (Google Lighthouse Incognito)

```powershell
# 1. Build & preview branch `baseline` di port 4173, lalu audit:
.\benchmarks\run-lighthouse.ps1 -BranchLabel baseline -TargetUrl "http://127.0.0.1:4173"

# 2. Build & preview branch `optimized` di port 4173, lalu audit:
.\benchmarks\run-lighthouse.ps1 -BranchLabel optimized -TargetUrl "http://127.0.0.1:4173"

# Atau audit domain produksi Anda:
.\benchmarks\run-lighthouse.ps1 -BranchLabel optimized -TargetUrl "https://YOUR_TARGET_URL"
```

---

### Format Pencatatan Hasil Pengujian (Untuk Laporan Optimasi PDF)

> **Catatan:** Jangan mengarang angka pengukuran. Isi tabel berikut menggunakan angka median hasil eksekusi aktual di lingkungan Anda.

#### Tabel 1. Hasil Pengujian Frontend — Google Lighthouse (Mobile & Desktop, Incognito)

| Mode | Metrik | `baseline` | `optimized` | Perubahan ($\Delta$) |
| :--- | :--- | :---: | :---: | :---: |
| **Mobile** | Performance Score | `[isi]` | `[isi]` | `[isi]` |
| **Mobile** | First Contentful Paint (FCP) | `[isi ms/s]` | `[isi ms/s]` | `[isi %]` |
| **Mobile** | Largest Contentful Paint (LCP) | `[isi ms/s]` | `[isi ms/s]` | `[isi %]` |
| **Mobile** | Total Blocking Time (TBT) | `[isi ms]` | `[isi ms]` | `[isi %]` |
| **Mobile** | Cumulative Layout Shift (CLS) | `[isi]` | `[isi]` | `[isi]` |
| **Desktop** | Performance Score | `[isi]` | `[isi]` | `[isi]` |
| **Desktop** | First Contentful Paint (FCP) | `[isi ms/s]` | `[isi ms/s]` | `[isi %]` |
| **Desktop** | Largest Contentful Paint (LCP) | `[isi ms/s]` | `[isi ms/s]` | `[isi %]` |
| **Desktop** | Total Blocking Time (TBT) | `[isi ms]` | `[isi ms]` | `[isi %]` |
| **Desktop** | Cumulative Layout Shift (CLS) | `[isi]` | `[isi]` | `[isi]` |

#### Tabel 2. Hasil Pengujian Beban Backend & Telemetri — k6 / Apache JMeter

| Alat Uji | Metrik | `baseline` | `optimized` | Perubahan ($\Delta$) |
| :--- | :--- | :---: | :---: | :---: |
| **k6 / JMeter** | Avg Response Time (`http_req_duration` avg) | `[isi ms]` | `[isi ms]` | `[isi %]` |
| **k6 / JMeter** | p95 Latency (`http_req_duration` p95) | `[isi ms]` | `[isi ms]` | `[isi %]` |
| **k6 / JMeter** | Throughput (`http_reqs` / RPS) | `[isi req/s]` | `[isi req/s]` | `[isi %]` |
| **k6 / JMeter** | Error Rate (`http_req_failed`) | `[isi %]` | `[isi %]` | `[isi %]` |

---

## 5. Referensi Endpoint API & WebSocket

- `WS  /ws/telemetry` — Streaming telemetri real-time & binding sesi
- `GET /api/health` — Status kesehatan gateway, port hardware, dan klien aktif
- `GET /api/telemetry` — Snapshot telemetri terakhir
- `GET /api/telemetry/history` — Buffer riwayat 60 detik terakhir
- `GET /api/telemetry/events` — Riwayat kejadian/alert postur
- `GET /api/devices` — Topologi 6 modul hardware TEGAR & deteksi port COM
- `GET /api/insights/prediction` — Prediksi jam rawan kelelahan postur (ML)
- `GET /api/vision/stream` — Stream MJPEG dengan overlay pose MediaPipe
- `POST /api/telemetry/log-batch` — Ingesti batch telemetri teragregasi ke Supabase
- `POST /api/telemetry/calibrate` — Kalibrasi titik nol (*zero-point tare*)
- `POST /api/sessions/start` & `POST /api/sessions/close` — Manajemen sesi pemantauan
