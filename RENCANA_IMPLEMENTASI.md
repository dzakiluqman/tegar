# RENCANA IMPLEMENTASI LENGKAP: PERBAIKAN HARDWARE, PINOUT LENGKAP, DAN DETEKSI WIRELESS TEGAR IOT

**Dokumen**: Rencana Implementasi Sistem TEGAR Dual-Node IoT  
**Target Sistem**:  
* **Node 1 (Wearable)**: NodeMCU ESP-12E / ESP8266 + MPU-6050 (6-Axis IMU) + Active Fan Cooler  
* **Node 2 (Desk Gateway)**: ESP32-S3-CAM (Xtensa Dual-Core LX7) + HC-SR04 + OV5640 Cam + Tri-Color Traffic Light + Active Buzzer  
* **Host Gateway**: FastAPI Backend (`COM4` Serial + UDP Listener + Supabase + MediaPipe Vision)  
* **Client Interface**: Vite React 18 Telemetry Dashboard  

---

## DAFTAR ISI
1. [Ringkasan Eksekutif & Akar Masalah (Root Cause Diagnostic)](#1-ringkasan-eksekutif--akar-masalah-root-cause-diagnostic)
2. [Tabel Konfigurasi Pin Lengkap (Full Hardware Pinout Matrix)](#2-tabel-konfigurasi-pin-lengkap-full-hardware-pinout-matrix)
3. [Diagram Rangkaian & Topologi Bebas Konflik](#3-diagram-rangkaian--topologi-bebas-konflik)
4. [Arsitektur Komunikasi Nirkabel Zero-Dependency](#4-arsitektur-komunikasi-nirkabel-zero-dependency)
5. [Rencana Modifikasi Perangkat Lunak & Firmware](#5-rencana-modifikasi-perangkat-lunak--firmware)
6. [Panduan Langkah Demi Langkah Pengujian & Verifikasi](#6-panduan-langkah-demi-langkah-pengujian--verifikasi)
7. [Matriks Mitigasi Kendala (Troubleshooting Checklist)](#7-matriks-mitigasi-kendala-troubleshooting-checklist)

---

## 1. RINGKASAN EKSEKUTIF & AKAR MASALAH (ROOT CAUSE DIAGNOSTIC)

### A. Mengapa Kamera OV5640, Traffic Light, dan Active Buzzer Tidak Menyala?
Penyebab utama dari kendala ini adalah **Tabrakan Jalur Pin Fisik (Pin Conflict) Kritis** antara aktuator dan bus internal kamera:

1. **Jalur Bus Kamera ESP32-S3 (DVP / SCCB Bus)**:
   Pada board ESP32-S3-CAM, pin **GPIO 4, 5, 6, dan 7** terhubung langsung secara internal ke soket pita kamera FPC:
   * **GPIO 4** = `SIOD` (SCCB Data / Jalur Data I2C Kamera)
   * **GPIO 5** = `SIOC` (SCCB Clock / Jalur Sinyal Clock I2C Kamera)
   * **GPIO 6** = `VSYNC` (Sinyal Vertikal Frame Sync Sensor Kamera)
   * **GPIO 7** = `HREF` (Sinyal Horizontal Reference Baris Gambar)

2. **Dampak Tabrakan**:
   * Jika lampu Traffic Light (Merah/Kuning/Hijau) atau Buzzer dihubungkan ke GPIO 4, 5, 6, atau 7, rangkaian LED dan koil piezo buzzer **menarik jatuh (*pull-down/short*) sinyal clock dan data I2C kamera ke ground**. Akibatnya, chip ESP32-S3 mengalami kegagalan komunikasi (*Camera probe failed with error 0x20002 / 0x105*), dan kamera tidak dapat menyala atau streaming.
   * Di sisi lain, firmware resmi TEGAR (`esp32s3_desk_node.cpp`) mengendalikan pin:
     * **Merah (RED)**: **GPIO 1**
     * **Kuning (YEL)**: **GPIO 2**
     * **Hijau (GRN)**: **GPIO 3**
     * **Active Buzzer**: **GPIO 47**
   * Karena kabel dicolokkan ke GPIO 4, 5, 6, 7 sementara firmware mengalirkan arus ke GPIO 1, 2, 3, 47, lampu LED dan Buzzer **tidak pernah menerima tegangan trigger sama sekali**.

3. **Karakteristik Active Buzzer & Ground Traffic Light**:
   * Modul Traffic Light (model 4-pin standar) adalah jenis *Common Cathode*. Pin berlabel `GND` harus tersambung ke `GND` ESP32-S3.
   * Modul Active Buzzer memiliki transistor pemicu. Sebagian modul beroperasi secara *Active-HIGH* (berbunyi saat diberi 3.3V/5V), dan sebagian lainnya *Active-LOW* (berbunyi saat ditarik ke 0V/GND). Firmware perlu mendukung pembalikan polaritas secara fleksibel.

---

### B. Mengapa ESP-12E dan MPU-6050 (Wireless) Tidak Terdeteksi?
Tiga faktor penghalang deteksi nirkabel teridentifikasi:

1. **Bug Subnet Windows Mobile Hotspot (APIPA `169.254.x.x`)**:
   * Audit adapter jaringan Windows pada laptop membuktikan:
     * Adapter Hotspot (`Microsoft Wi-Fi Direct Virtual Adapter #2` / `Local Area Connection* 2`) mendapatkan alamat otomatis APIPA: `169.254.38.106` (DHCP Service Windows macet).
     * Subnet statis `192.168.137.1` justru terikat ke adapter fisik `Ethernet 2` yang sedang *Disconnected*.
   * Ketika ESP-12E mencoba mengirim paket data UDP ke gateway `192.168.137.1:8888`, paket tersebut **hilang/drop total** di interface Windows.

2. **Interferensi Channel Hopping pada Radio ESP8266**:
   * Protokol **ESP-NOW** bekerja dengan mengunci radio ke frekuensi tertentu (**2.4 GHz Channel 1**).
   * Pada firmware awal `esp12e_wearable_node.cpp`, pemanggilan `WiFi.begin()` terus-menerus mencoba menyambung ke Hotspot yang bermasalah, memaksa radio ESP8266 melompat-lompat frekuensi (*channel hopping* dari 1 hingga 13). Saat radio melompat keluar dari Channel 1, paket data sudut punggung MPU-6050 gagal ditangkap oleh ESP32-S3.

3. **Pin Seleksi I2C MPU-6050 (`AD0`) Mengambang**:
   * Sensor GY-521 MPU-6050 membutuhkan pin `AD0` dihubungkan ke `GND` agar alamat komunikasi I2C terkunci pasti di `0x68`. Jika dibiarkan mengambang (*floating*), chip MPU-6050 tidak merespons perintah *wake up* register `0x6B`.

---

## 2. TABEL KONFIGURASI PIN LENGKAP (FULL HARDWARE PINOUT MATRIX)

### A. NODE 2: ESP32-S3-CAM (Desk Gateway, Sensor Jarak, Kamera, & Aktuator)
*Papan ini terhubung ke Laptop via kabel USB Tipe-C / Micro-USB pada port serial `COM4`.*

| Komponen / Modul | Pin Modul | Terhubung ke Pin ESP32-S3 | Deskripsi Teknis & Fungsi |
| :--- | :--- | :--- | :--- |
| **Sensor HC-SR04** | `VCC` | **5V / VIN** | Sumber daya sensor ultrasonik (5V stabil) |
| | `GND` | **GND** | Ground bersama |
| | `Trig` | **GPIO 41** | Pulsa pemicu ultrasonik (10 µs HIGH) |
| | `Echo` | **GPIO 42** | Pembacaan pantulan gelombang suara (timeout 12ms) |
| **Traffic Light Module** | `GND` | **GND** | Katoda bersama (*Common Cathode*) |
| *(3-Color LED Unit)* | `R` (Red) | **GPIO 1** | Indikator Postur BAHAYA / Terlalu Dekat (<15 cm) |
| | `Y` (Yellow) | **GPIO 2** | Indikator Postur WASPADA (15 - 45 cm) |
| | `G` (Green) | **GPIO 3** | Indikator Postur AMAN / Ergonomis (>45 cm) |
| **Active Buzzer Module** | `VCC` | **3.3V atau 5V** | Sumber daya modul buzzer aktif |
| | `GND` | **GND** | Ground bersama |
| | `I/O` atau `SIG` | **GPIO 47** | Sinyal kendali alarm piezo (Active-High) |
| **Kamera OV5640** | FPC Ribbon | **Soket DVP Onboard** | 16-Pin pita fleksibel (pin emas menghadap PCB) |
| *(DVP Internal Bus)* | *Internal* | *GPIO 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16, 17, 18* | **DILARANG MENGHUBUNGKAN KABEL APAPUN KE PIN INI** |

> [!CAUTION]
> **PERINGATAN KERAS**:  
> JANGAN PERNAH menyambungkan kabel Traffic Light atau Buzzer ke **GPIO 4, 5, 6, atau 7**. Pin tersebut adalah jalur internal kamera DVP. Pelanggaran pada pin ini akan langsung merusak transmisi frame OV5640!

---

### B. NODE 1: NodeMCU ESP-12E / ESP8266 (Wearable Spine Tracker & Fan)
*Papan ini dipasang pada rompi / sabuk punggung pengguna, ditenagai oleh Powerbank / Baterai 5V.*

| Komponen / Modul | Pin Modul | Terhubung ke Pin NodeMCU ESP-12E | Deskripsi Teknis & Fungsi |
| :--- | :--- | :--- | :--- |
| **Sensor MPU-6050** | `VCC` | **3.3V** (atau **VIN** 5V) | Suplai tegangan modul GY-521 (onboard 3.3V LDO) |
| *(6-Axis IMU)* | `GND` | **G** (GND) | Ground referensi bersama |
| | `SCL` | **Pin D1 (GPIO 5)** | Jalur I2C Clock Hardware (Frekuensi 400 kHz) |
| | `SDA` | **Pin D2 (GPIO 4)** | Jalur I2C Data Hardware |
| | `AD0` | **G** (GND) | **Wajib disambung ke GND** (Kunci I2C Address `0x68`) |
| | `INT` | *Dibiarkan Kosong* | Tidak digunakan dalam mode polling 20 Hz |
| **Mini Active Fan** | Kabel Merah (+) | **Pin VIN** | 5V langsung dari jalur powerbank/USB |
| *(Pendingin Sabuk)* | Kabel Hitam (-) | **Pin G** (GND) | Ground kipas aktif pendingin punggung |
| **Indikator Onboard** | Onboard Blue | **Pin D4 (GPIO 2)** | Kedip detak jantung (*heartbeat*) setiap transmisi |

---

## 3. DIAGRAM RANGKAIAN & TOPOLOGI BEBAS KONFLIK

```mermaid
graph TD
    subgraph ESP32S3_UNIT ["ESP32-S3-CAM Desk Gateway (COM4)"]
        S3_CHIP["ESP32-S3 Dual-Core LX7"]
        OV5640["Kamera OV5640 (Soket DVP Onboard)"]
        SONAR["HC-SR04 Sonar"]
        TL_LED["Traffic Light Module (R/Y/G)"]
        BUZZER["Active Piezo Buzzer"]

        OV5640 ===|"DVP Dedicated Bus<br/>(GPIO 4, 5, 6, 7, 8-18)"| S3_CHIP
        SONAR ---|"Trig: GPIO 41<br/>Echo: GPIO 42"| S3_CHIP
        TL_LED ---|"Red: GPIO 1<br/>Yel: GPIO 2<br/>Grn: GPIO 3"| S3_CHIP
        BUZZER ---|"Signal: GPIO 47"| S3_CHIP
    end

    subgraph ESP12E_UNIT ["ESP-12E Wearable Back Node (Powerbank)"]
        ESP8266["NodeMCU ESP8266"]
        MPU["MPU-6050 IMU Sensor"]
        FAN["Active Cooling Fan"]

        MPU ---|"SCL: Pin D1 (GPIO 5)<br/>SDA: Pin D2 (GPIO 4)<br/>AD0: Ground"| ESP8266
        FAN ---|"Daya 5V: Pin VIN & GND"| ESP8266
    end

    subgraph BACKEND_HOST ["Laptop Host (FastAPI Backend)"]
        FASTAPI["FastAPI Engine (Port 8000)"]
        VISION["MediaPipe Vision Pipeline"]
        FUSION["Dual Telemetry Fusion"]
        SUPABASE[("Supabase Cloud DB")]
    end

    ESP8266 ==>|"ESP-NOW Radio Broadcast<br/>(2.4 GHz Channel 1, <2ms)"| S3_CHIP
    S3_CHIP ==>|"USB CDC Serial Stream (COM4 @ 115200 Baud)<br/>JSON Telemetry Fused: Distance + Pitch"| FASTAPI
    FASTAPI --> FUSION
    VISION --> FUSION
    FUSION --> SUPABASE
    FUSION -.->|"Feedback Perintah Status<br/>STATUS:BAHAYA/WASPADA/AMAN"| S3_CHIP
```

---

## 4. ARSITEKTUR KOMUNIKASI NIRKABEL ZERO-DEPENDENCY

Untuk membebaskan sistem dari ketergantungan Windows Mobile Hotspot yang sering mengalami konflik subnetting, arsitektur nirkabel dirancang dengan sistem **Dual-Path Zero Setup**:

### Jalur Utama: ESP-NOW Peer-to-Peer Radio (Channel 1 Terkunci)
1. **Bebas Router & Hotspot**: Node Wearable (ESP-12E) dan Node Meja (ESP32-S3) berkomunikasi langsung antar-antena chip Wi-Fi menggunakan protokol IEEE 802.11 Action Frames (ESP-NOW) pada frekuensi 2.4 GHz Channel 1.
2. **Latensi Sangat Rendah (<2 ms)**: Paket biner terkompresi `EspNowSpinePacket` (berisi nilai float `pitch`, `roll`, dan timestamp `ts`) dikirimkan tanpa overhead handshake TCP/IP.
3. **Agregator USB Tunggal**: Saat ESP32-S3 menerima paket dari ESP-12E, firmware ESP32-S3 secara otomatis menyatukan data sudut punggung (`pitch`) dengan data jarak ultrasonik (`distance`) ke dalam satu baris JSON serial USB `COM4`. Laptop langsung menerima data kedua modul tanpa perlu membuka koneksi Wi-Fi apapun.

### Jalur Cadangan: Direct SoftAP UDP (`TEGAR-CAM`)
* Jika diinginkan koneksi Wi-Fi IP, ESP-12E dikonfigurasi untuk menyambung langsung ke jaringan Access Point yang dipancarkan oleh ESP32-S3:
  * **SSID**: `TEGAR-CAM`
  * **Password**: `tegar12345`
  * **Target IP ESP32-S3**: `192.168.4.1` (Port 8888)
* Arsitektur ini menjamin koneksi nirkabel tetap berjalan 100% mandiri meskipun laptop tidak terkoneksi ke internet atau hotspot Windows mati.

---

## 5. RENCANA MODIFIKASI PERANGKAT LUNAK & FIRMWARE

### A. Modifikasi `firmware/src/esp32s3_desk_node.cpp`
1. **Konfirmasi Pin & Driver Aktuator**:
   * Memastikan deklarasi pin mutlak:
     ```cpp
     const int PIN_TRIG    = 41;
     const int PIN_ECHO    = 42;
     const int PIN_LED_RED = 1;
     const int PIN_LED_YEL = 2;
     const int PIN_LED_GRN = 3;
     const int PIN_BUZZER  = 47;
     ```
2. **Power-On Self-Test (POST) Visual & Audio**:
   * Menjalankan sequence pengujian fisik saat pertama kali dinyalakan:
     * LED Merah menyala 120 ms $\to$ Mati
     * LED Kuning menyala 120 ms $\to$ Mati
     * LED Hijau menyala 120 ms $\to$ Mati
     * Buzzer berbunyi beep 80 ms $\to$ Mati
   * Menjadi bukti langsung bagi pengguna bahwa lampu dan buzzer terpasang dengan benar pada pin yang tepat.
3. **Optimasi Clock Kamera OV5640**:
   * Mengatur `config.xclk_freq_hz = 20000000;` dengan fallback ke `10000000;` jika terjadi jitter tegangan inrush.
   * Mengaktifkan filter format JPEG QVGA (320x240) dengan alokasi buffer di PSRAM 8MB untuk menjamin kestabilan frame rate 25–30 FPS.
4. **Command Handler Serial Real-Time**:
   * Menerima perintah serial:
     * `STATUS:BAHAYA` $\to$ Nyalakan LED Merah & Buzzer terus menerus.
     * `STATUS:WASPADA` $\to$ Nyalakan LED Kuning & Buzzer pulsa interval 150 ms.
     * `STATUS:AMAN` $\to$ Nyalakan LED Hijau & Matikan Buzzer.
     * `CMD:TEST_ACTUATORS` $\to$ Menjalankan sequence flash seluruh aktuator untuk pengujian instan.
     * `CMD:BUZZ_POLARITY=INVERT` $\to$ Mengubah logika buzzer jika modul bertipe Active-Low.

---

### B. Modifikasi `firmware/src/esp12e_wearable_node.cpp`
1. **Kunci Radio Frekuensi Channel 1**:
   * Mengunci hardware radio secara permanen ke Channel 1 tanpa proses auto-hopping scanning:
     ```cpp
     WiFi.mode(WIFI_STA);
     WiFi.disconnect();
     wifi_set_channel(1);
     ```
2. **Validasi Inisialisasi MPU-6050 & Heartbeat**:
   * Melakukan pembacaan data giroskop/akselerometer dengan filter eksponensial ($\alpha = 0.3$) pada frekuensi 20 Hz (setiap 50 ms).
   * Mengedipkan LED biru onboard (`GPIO 2 / Pin D4`) setiap kali paket data berhasil dikirimkan ke udara.
3. **Pengalihan Target Fallback ke `TEGAR-CAM`**:
   * Jika mode UDP digunakan, arahkan SSID ke `TEGAR-CAM` dengan gateway `192.168.4.1` (bukan hotspot laptop).

---

### C. Modifikasi `backend/main.py`
1. **Sinkronisasi Metadata Perangkat Dinamis**:
   * Memperbarui informasi pin pada objek modul di endpoint `/api/devices`:
     * Traffic Light & Buzzer: `"connectionLink": "ESP32-S3 GPIO 1, 2, 3 (LED) & 47 (Buzzer)"`
     * HC-SR04: `"connectionLink": "ESP32-S3 GPIO 41 (Trig) / 42 (Echo)"`
     * MPU-6050: `"connectionLink": "ESP-12E I2C (SDA: D2/GPIO4, SCL: D1/GPIO5, AD0: GND)"`
2. **Penyempurnaan Endpoint `/api/actuators/test`**:
   * Mengirimkan sinyal langsung `CMD:TEST_ACTUATORS\n` ke port `COM4` saat tombol pengujian ditekan pada antarmuka web.
3. **Penyempurnaan URL Stream Kamera**:
   * Menjaga stream kamera tetap responsif dengan mendeteksi alamat IP Station dari Wi-Fi lokal, atau otomatis fallback ke SoftAP `http://192.168.4.1:81/stream`.

---

## 6. PANDUAN LANGKAH DEMI LANGKAH PENGUJIAN & VERIFIKASI

### Langkah 1: Pemeriksaan & Perbaikan Kabel Fisik
1. Lepas kabel Traffic Light dari GPIO 4, 5, 6 $\to$ Pasang ke **GPIO 1 (R)**, **GPIO 2 (Y)**, **GPIO 3 (G)**, dan **GND**.
2. Lepas kabel Buzzer dari GPIO 7 $\to$ Pasang ke **GPIO 47 (SIG)**, **5V/3.3V (VCC)**, dan **GND**.
3. Pastikan kabel pita fleksibel OV5640 terpasang lurus dan rapat di soket FPC ESP32-S3 dengan pin tembaga menghadap ke board.
4. Pada node ESP-12E, pasang kabel jumper dari pin **AD0** sensor MPU-6050 ke pin **GND**.

### Langkah 2: Uji Coba Power-On Self-Test (POST)
1. Colokkan kabel USB ESP32-S3 ke Laptop (Port `COM4`).
2. Amati LED modul:
   * Lampu Merah $\to$ Kuning $\to$ Hijau harus menyala bergantian selama ~120 ms masing-masing.
   * Buzzer harus berbunyi *beep* pendek selama ~80 ms.
3. Jika POST menyala, maka seluruh jalur fisik aktuator dinyatakan **100% Normal & Bebas Konflik**.

### Langkah 3: Pengujian Manual via Web API / Dashboard
1. Buka PowerShell dan jalankan perintah test aktuator:
   ```powershell
   Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8000/api/actuators/test'
   ```
2. Amati respon lampu Traffic Light berkedip dan buzzer berbunyi.
3. Dekatkan tangan ke sensor HC-SR04 (<15 cm):
   * Nilai jarak di dashboard langsung berubah real-time.
   * Lampu LED Merah langsung menyala dan buzzer berbunyi alarm (Postur BAHAYA).
4. Jauhkan tangan (>45 cm):
   * Lampu LED Hijau menyala tenang (Postur AMAN).

### Langkah 4: Verifikasi Node Wireless (ESP-12E & MPU-6050)
1. Nyalakan ESP-12E via powerbank/baterai.
2. Amati LED biru onboard berkedip cepat (menandakan transmisi aktif).
3. Di dashboard TEGAR (`http://localhost:5173`), amati kartu **MPU-6050 Motion Sensor**:
   * Status berubah menjadi **Active**.
   * Angka kemiringan torso (*Torso Angle*) berubah saat modul dimiringkan maju/mundur.

### Langkah 5: Verifikasi Video Stream OV5640
1. Di dashboard TEGAR, amati jendela **Visual Posture Tracking**:
   * Feed video dari kamera OV5640 menampilkan visual live stream.
   * Titik-titik tulang MediaPipe mengunci postur kepala dan bahu secara otomatis.

---

## 7. MATRIKS MITIGASI KENDALA (TROUBLESHOOTING CHECKLIST)

| Gejala Masalah | Penyebab Potensial | Tindakan Korektif |
| :--- | :--- | :--- |
| **Kamera tetap blank/hitam** | Kabel pita FPC longgar atau pin emas terbalik | Buka klip soket FPC, pastikan pin emas menghadap ke bawah menuju PCB, lalu kunci kembali dengan rapat. |
| **Lampu menyala tapi buzzer diam saat BAHAYA** | Modul buzzer bertipe *Active-LOW* | Kirim perintah serial `CMD:BUZZ_POLARITY=INVERT` melalui Serial Monitor atau jalankan test route API. |
| **Buzzer berbunyi terus menerus tanpa henti** | Polaritas buzzer terbalik (Active-Low menerima HIGH) | Balik nilai konstanta `BUZZ_ON` menjadi `LOW` dan `BUZZ_OFF` menjadi `HIGH` pada firmware. |
| **ESP-12E menyala tapi dashboard tetap "Standby"** | Pin AD0 MPU-6050 tidak di-ground-kan | Sambungkan pin AD0 ke GND agar alamat chip terkunci pasti di `0x68`. Pastikan SCL di D1 dan SDA di D2. |
| **Jarak HC-SR04 tidak berubah** | Pin Trig/Echo tertukar | Pastikan pin Trig masuk ke GPIO 41 dan pin Echo masuk ke GPIO 42 pada ESP32-S3. |
| **ESP32-S3 restart berulang kali (Bootloop)** | Tegangan inrush Wi-Fi melebihi suplai USB | Pastikan baris `WRITE_PERI_REG(RTC_CNTL_BROWN_OUT_REG, 0);` aktif di `setup()` dan gunakan kabel USB berkualitas baik. |

---

*Dokumen ini dibuat secara otomatis sebagai panduan implementasi resmi sistem TEGAR IoT.*

