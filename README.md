# 🌐 TEGAR IoT - Realtime Posture & Ergonomics Telemetry Monitoring System

Sistem pemantauan telemetri ergonomi berbasis IoT industri untuk mendeteksi jarak duduk dan sudut kemiringan postur tubuh (*pitch angle*) secara *real-time* dengan visualisasi dashboard modern berstandar enterprise.

---

## 🏛️ Arsitektur Sistem (Dual-Node Configuration)

```
┌─────────────────────────────────┐       ┌─────────────────────────────────┐
│     Node 1: ESP-12E (Punggung)  │       │   Node 2: ESP32-S3-CAM (Meja)   │
│  - MPU-6050 6-Axis IMU (I2C)    │       │  - HC-SR04 Ultrasonic Sonar    │
│  - Baca Pitch Kemiringan Tubuh  │       │  - OV2640 / OV3660 AI Vision    │
│                                 │       │  - Traffic Light LEDs (R/Y/G)   │
│                                 │       │  - Active Buzzer Alarm          │
└────────────────┬────────────────┘       └────────────────┬────────────────┘
                 │ USB Serial 115200 Baud                  │ USB Serial 115200 Baud
                 └───────────────────┬─────────────────────┘
                                     ▼
                     ┌───────────────────────────────┐
                     │     TEGAR Data Fusion Engine  │
                     │  - Asynchronous Dual Ingestion│
                     │  - Timestamp Sync & Alignment │
                     │  - Strict Zero Simulation     │
                     └───────────────┬───────────────┘
                                     │ WebSocket Telemetry Stream
                                     ▼
                     ┌───────────────────────────────┐
                     │    FastAPI Gateway Broker     │
                     │  - Port 8000 / Dynamic PnP    │
                     │  - REST APIs & Supabase Sync  │
                     └───────────────┬───────────────┘
                                     │ WebSocket Realtime Packet
                                     ▼
                     ┌───────────────────────────────┐
                     │   React Web SaaS Dashboard    │
                     │  - Port 5173 / Vite + Tailwind│
                     │  - 6 Modular Cards & Insights │
                     └───────────────────────────────┘
```

---

## 🔌 Skema Pinout Hardware (Dual-MCU System)

### 1. Node 1: ESP-12E (Dipasang di Punggung / Wearable Back Node)
| Komponen | Pin Sensor / Modul | Pin NodeMCU | GPIO ESP8266 | Fungsi |
| :--- | :--- | :--- | :--- | :--- |
| **MPU-6050** | `SDA` | **D2** | **GPIO4** | I2C Data line (Akselerometer/Gyro) |
| **MPU-6050** | `SCL` | **D1** | **GPIO5** | I2C Clock (Fast Mode 400kHz) |
| **MPU-6050** | `VCC` & `GND` | **3V3** & **GND** | - | Catu daya sensor (3.3V) |

### 2. Node 2: ESP32-S3-CAM (Dipasang di Meja / Dekat Layar / Desk Gateway)
| Komponen | Pin Modul / Aktuator | Pin ESP32-S3 | Fungsi |
| :--- | :--- | :--- | :--- |
| **HC-SR04** | `TRIG` | **GPIO 41** | Trigger pulsa ultrasonik ToF |
| **HC-SR04** | `ECHO` | **GPIO 42** | Menerima pantulan pulsa sonar |
| **Traffic Light** | `RED` (Merah) | **GPIO 1** | Indikator visual status **BAHAYA** |
| **Traffic Light** | `YEL` (Kuning) | **GPIO 2** | Indikator visual status **WASPADA** |
| **Traffic Light** | `GRN` (Hijau) | **GPIO 3** | Indikator visual status **AMAN** |
| **Buzzer Aktif** | `Control Pin (I/O)` | **GPIO 47** | Alarm audio peringatan ergonomi |
| **Kamera On-Board** | `DVP Pins` | **GPIO 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16, 17, 18** | OV2640 / OV3660 Visual Pose Tracking (Dedicated Bus) |
| **Power Supply** | `VCC` & `GND` | **5V / 3V3** & **GND** | Daya sensor sonar & aktuator |

---

## 📦 Instalasi Dependensi Awal (First Time Setup)

Sebelum menjalankan sistem untuk pertama kali setelah clone:

```bash
# 1. Setup Backend Python
cd backend
python -m venv venv
# Windows:
.\venv\Scripts\activate
# Linux/macOS:
# source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env

# 2. Setup Frontend React
cd ../frontend
npm install
cd ..
```

---

## 🚀 SOP Penggunaan Harian (3 Langkah Cepat)

Untuk menyalakan seluruh ekosistem TEGAR IoT secara instan setiap hari:

### Langkah 1: Colokkan Kedua USB Mikrokontroler
- Hubungkan **ESP-12E** (Node Punggung) ke port USB laptop/PC.
- Hubungkan **ESP32-S3-CAM** (Node Meja) ke port USB laptop/PC.
*(Sistem backend sudah dilengkapi fitur Plug-and-Play (PnP) otomatis yang mendeteksi port COM dan melakukan handshake data secara mandiri tanpa konfigurasi manual).*

### Langkah 2: Jalankan 1-Klik Launcher
Dobel klik file:
```cmd
start_all.bat
```
Skrip otomatis akan:
1. **Memeriksa & Mengaktifkan Windows Mobile Hotspot** pada band **2.4 GHz** via PowerShell Runtime (`ensure_hotspot_24ghz.ps1`). *(Penting: ESP32-S3 hanya mendukung radio 2.4 GHz)*.
2. **Menjalankan Backend FastAPI** di port `8000` dengan engine sinkronisasi telemetri dual-node murni (`DUAL_SYNCED`).
3. **Menjalankan Frontend React (Vite)** di port `5173`.
4. **Membuka browser otomatis** ke `http://localhost:5173`.

### Langkah 3: Pantau Telemetri & Kamera di Dashboard
- Dashboard akan langsung menampilkan status **DUAL SYNCED**, grafik telemetri jarak, kemiringan pitch, dan indikator ergonomi secara real-time.
- Pada card **ESP32-S3 Video Vision Stream**:
  - IP stream kamera otomatis terdeteksi (misal `http://192.168.137.xx:81/stream`).
  - Klik tombol **"Tampilkan Video"** untuk melihat live feed video kamera OV2640 secara langsung.

---

## 🛑 Cara Mematikan Sistem
Dobel klik file:
```cmd
stop_all.bat
```
Seluruh proses background backend, frontend, dan node process akan dihentikan secara bersih (*graceful shutdown*).

---

## 🛠️ Opsi Jalankan Manual via Terminal (Pengembangan/Debug)

Jika Anda ingin menjalankan komponen secara terpisah untuk keperluan *debugging*:

#### 1. Pastikan Mobile Hotspot 2.4 GHz Aktif
```powershell
powershell -ExecutionPolicy Bypass -File .\ensure_hotspot_24ghz.ps1
```

#### 2. Terminal 1: Jalankan FastAPI Backend
```bash
cd backend
.\venv\Scripts\python.exe -m uvicorn main:app --host 0.0.0.0 --port 8000
```
> Server backend aktif di: `http://127.0.0.1:8000` (otomatis mendeteksi COM3 & COM6).

#### 3. Terminal 2: Jalankan Web Dashboard
```bash
cd frontend
npm run dev
```
> Akses dashboard melalui browser: **`http://localhost:5173/`**

---

## 📊 Ambang Batas Logika Ergonomi (Thresholds)

Sistem mengklasifikasikan postur tubuh ke dalam 3 level status:

| Status | Syarat Jarak | Syarat Kemiringan (Pitch) | Indikator LED | Buzzer |
| :--- | :--- | :--- | :--- | :--- |
| **AMAN** | > 45 cm | ≤ 10.0° | Hijau Aktif | Mati |
| **WASPADA** | 15 cm - 45 cm | 10.1° - 25.0° | Kuning Aktif | Beep berkala (150ms) |
| **BAHAYA** | < 15 cm | > 25.0° | Merah Aktif | Menyala terus-menerus |
| **ERROR / STANDBY** | ≤ 0 atau > 400 cm | - | Semua Mati | Mati |

---

## 🛠️ Panduan Flash Firmware ESP8266 (PlatformIO)

Jika ingin memperbarui program di dalam mikrokontroler:

1. Buka folder `firmware`.
2. Compile dan upload langsung ke port COM3:
   ```bash
   cd firmware
   pio run -t upload --upload-port COM3
   ```
3. Pantau Serial Monitor:
   ```bash
   pio device monitor -b 115200
   ```

---

## 🧪 Testing Tanpa Hardware (Mock Mode)

Jika Anda ingin mendemokan dashboard di komputer lain tanpa membawa ESP8266:
Cukup jalankan:
```bash
cd backend
python bridge.py --mock
```
Bridge akan menghasilkan simulasi gerakan duduk alami (Aman -> Waspada -> Bahaya) dengan latensi <1ms.

---

## 📡 REST API & WebSocket Reference

- **WebSocket Live Telemetry**: `ws://127.0.0.1:8000/ws/telemetry`
- **Health Check**: `GET http://127.0.0.1:8000/api/health`
- **Snapshot Telemetri Terakhir**: `GET http://127.0.0.1:8000/api/telemetry`
