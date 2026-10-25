# 🌐 TEGAR IoT - Realtime Posture & Ergonomics Telemetry Monitoring System

Sistem pemantauan telemetri ergonomi berbasis IoT industri untuk mendeteksi jarak duduk dan sudut kemiringan postur tubuh (*pitch angle*) secara *real-time* dengan visualisasi dashboard modern berstandar enterprise.

---

## 🏛️ Arsitektur Sistem

```
┌─────────────────────────┐
│   ESP8266 Hardware      │  (NodeMCU + HC-SR04 + MPU-6050 + LED + Buzzer)
│  Baca Sensor Jarak & MPU│
└────────────┬────────────┘
             │ USB Serial 115200 Baud (~16 Hz / 60ms)
             ▼
┌─────────────────────────┐
│   Python Serial Bridge  │  (`bridge.py`)
│  Zero-Lag Buffer Slicing│  - Buang backlog buffer lama
└────────────┬────────────┘  - Auto-reconnect & fallback mock mode
             │ WebSocket Frame (`ws://127.0.0.1:8000/ws/telemetry`)
             ▼
┌─────────────────────────┐
│   FastAPI Backend       │  (`main.py` - Port 8000)
│   WebSocket Broker      │  - Broadcast instan ke seluruh dashboard klien
└────────────┬────────────┘
             │ WebSocket Event Stream
             ▼
┌─────────────────────────┐
│   React Web Dashboard   │  (Vite + React + Tailwind + Chart.js - Port 5173)
│   Industrial SaaS UI    │  - Kartu KPI, Grafik Realtime, Status Badge, Audio Alert
└─────────────────────────┘
```

---

## 🔌 Skema Pinout Hardware (NodeMCU ESP8266)

| Komponen | Pin Sensor / Modul | Pin NodeMCU | GPIO ESP8266 | Fungsi |
| :--- | :--- | :--- | :--- | :--- |
| **HC-SR04** | `TRIG` | **D4** | GPIO2 | Trigger pulsa ultrasonik |
| **HC-SR04** | `ECHO` | **D8** | GPIO15 | Menerima pantulan pulsa |
| **MPU-6050** | `SDA` | **D2** | GPIO4 | I2C Data (Akselerometer) |
| **MPU-6050** | `SCL` | **D1** | GPIO5 | I2C Clock (Fast 400kHz) |
| **LED Merah** | Anoda (+) | **D5** | GPIO14 | Indikator status **BAHAYA** |
| **LED Kuning**| Anoda (+) | **D6** | GPIO12 | Indikator status **WASPADA** |
| **LED Hijau** | Anoda (+) | **D7** | GPIO13 | Indikator status **AMAN** |
| **Buzzer** | Signal / VCC | **D0** | GPIO16 | Alarm audio peringatan |
| **Power** | `VCC` & `GND` | **3V3/VIN** & **GND** | - | Catu daya sensor |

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

## 🚀 Quick Start (Cara Menjalankan Sistem)

### Opsi A: 1-Klik Jalankan Semua (Rekomendasi di Windows)
Dobel klik file:
```
start_all.bat
```
Skrip ini akan otomatis membuka 3 jendela terminal untuk Backend, Serial Bridge, dan Web Dashboard.

Untuk mematikan seluruh service sekaligus:
Dobel klik file:
```
stop_all.bat
```

---

### Opsi B: Jalankan Manual via Terminal


#### 1. Colokkan Perangkat Keras
Hubungkan kabel USB ESP8266 ke port laptop/PC (biasanya terdeteksi sebagai `COM3`).

#### 2. Terminal 1: Jalankan FastAPI Backend
```bash
cd backend
python -m uvicorn main:app --port 8000
```
> Server backend aktif di: `http://127.0.0.1:8000`

#### 3. Terminal 2: Jalankan Python Serial Bridge
```bash
cd backend
python -u bridge.py -p COM3
```
> *Catatan:* Jika hardware belum dicolok, bridge otomatis menyalakan **Mock Generator** sehingga dashboard tetap bisa dicoba tanpa alat fisik.

#### 4. Terminal 3: Jalankan Web Dashboard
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
