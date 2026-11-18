/**
 * ============================================================================
 * TEGAR IoT - Node 1: ESP-12E Wearable Spine Tracker (Wireless ESP-NOW + UDP + Serial)
 * ============================================================================
 * Hardware: NodeMCU ESP8266 / ESP-12E
 * Placement: Wearable Belt / Spine Harness
 * Power: 5V 1A Battery Pack / Mini Powerbank via Micro-USB
 * Sensor: InvenSense MPU-6050 6-Axis MotionTracking IMU (I2C)
 * 
 * Pinout Mapping:
 *   - MPU-6050 SDA  -> GPIO 4 (NodeMCU D2)
 *   - MPU-6050 SCL  -> GPIO 5 (NodeMCU D1)
 *   - MPU-6050 VCC  -> 3.3V
 *   - MPU-6050 GND  -> GND
 *   - Fan Merah (+) -> PIN VIN (5V direct from Powerbank/USB rail)
 *   - Fan Hitam (-) -> PIN G (GND) -> Constant active cooler (bypasses 3.3V LDO)
 *   - Onboard LED   -> GPIO 2 (NodeMCU D4, Active-LOW heartbeat)
 *
 * Communication:
 *   - Primary: ESP-NOW 2.4 GHz Peer-to-Peer Packet Broadcast to ESP32-S3 (Zero-Setup PnP, <2ms)
 *   - Secondary: Wi-Fi UDP Datagram to Laptop Gateway (192.168.137.1:8888)
 *   - Tertiary: USB Serial CDC @ 115200 Baud (~20 Hz / 50ms)
 * ============================================================================
 */

#include <Arduino.h>
#include <ESP8266WiFi.h>
#include <espnow.h>
#include <WiFiUdp.h>
#include <Wire.h>
#include <ArduinoJson.h>

// ============================================================================
// ESP-NOW Peer-to-Peer Binary Telemetry Struct
// ============================================================================
typedef struct __attribute__((packed)) {
  float pitch;
  float roll;
  uint32_t ts;
} EspNowSpinePacket;

EspNowSpinePacket spinePacket;
uint8_t broadcastMac[] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};
bool espNowInitialized = false;

// ============================================================================
// Wi-Fi & UDP Configuration (Optional Fallback)
// ============================================================================
const char* WIFI_SSID = "DESKTOP-HFO5QOR 3636";
const char* WIFI_PASS = "33907Wz{";
const char* SOFTAP_SSID = "TEGAR-CAM";
const char* SOFTAP_PASS = "tegar12345";
const char* LAPTOP_GATEWAY_IP = "192.168.137.1";
const char* SOFTAP_GATEWAY_IP = "192.168.4.1";
const uint16_t UDP_PORT = 8888;

WiFiUDP udp;

// ============================================================================
// MPU-6050 Hardware, Actuators & Timing
// ============================================================================
const uint8_t MPU_ADDR = 0x68;
const unsigned long STREAM_INTERVAL_MS = 50; // 20 Hz telemetry stream
const int PIN_LED = 2; // Onboard blue LED (GPIO 2 / D4)

// Active Buzzer on Wearable Spine Node (Pin D5 primary, D6 & D0 mirrored)
const int PIN_BUZZER      = 14; // GPIO 14 (NodeMCU D5)
const int PIN_BUZZER_ALT1 = 12; // GPIO 12 (NodeMCU D6)
const int PIN_BUZZER_ALT2 = 16; // GPIO 16 (NodeMCU D0)

inline void setBuzzer(uint8_t state) {
  digitalWrite(PIN_BUZZER, state);
  digitalWrite(PIN_BUZZER_ALT1, state);
  digitalWrite(PIN_BUZZER_ALT2, state);
}

unsigned long lastStreamMillis = 0;
unsigned long lastWifiCheck = 0;
bool mpuAvailable = false;
bool wifiConnected = false;
volatile bool remoteAlarmActive = false;
volatile unsigned long remoteAlarmUntil = 0;

// Filtered pitch & roll angles
float pitchAngle = 0.0;
float rollAngle  = 0.0;
float basePitch  = 0.0;  // Ergonomic upright baseline tare offset
bool isCalibrated = false;

inline float getEffectivePitch() {
  return isCalibrated ? abs(pitchAngle - basePitch) : abs(pitchAngle);
}

void calibrateZeroBaseline() {
  basePitch = pitchAngle;
  isCalibrated = true;
  Serial.printf("[ESP12E-CAL] Posture zero-baseline calibrated: %.1f deg\n", basePitch);
}

bool initMPU() {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x6B); // PWR_MGMT_1
  Wire.write(0x00); // Wake up MPU-6050
  byte err = Wire.endTransmission(true);
  return (err == 0);
}

void readMPU(float &outPitch, float &outRoll) {
  if (!mpuAvailable) return;

  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x3B); // ACCEL_XOUT_H
  Wire.endTransmission(false);

  if (Wire.requestFrom((uint8_t)MPU_ADDR, (size_t)6, true) == 6) {
    int16_t ax = Wire.read() << 8 | Wire.read();
    int16_t ay = Wire.read() << 8 | Wire.read();
    int16_t az = Wire.read() << 8 | Wire.read();

    float x = (float)ax;
    float y = (float)ay;
    float z = (float)az;

    // Pitch: Sagittal forward/backward flexion angle relative to vertical spine Y-axis
    // Reference: Zulkifli et al. (IEEE 2021), Gonzalez et al. (MDPI Sensors 2022)
    // Upright posture: az ~ 0, |ay| ~ 1g -> atan2(0, 1g) = 0.0 deg (SAFE)
    // Forward slouching: az increases, ay decreases -> rawPitch increases smoothly
    float rawPitch = atan2((float)az, (float)abs(ay)) * 180.0 / M_PI;
    // Normalize if board is mounted horizontally (az ~ 1g upright) so upright is near 0.0 deg
    if (rawPitch > 45.0f) {
      rawPitch = abs(90.0f - rawPitch);
    }
    // Roll: Lateral side tilt angle (degrees)
    float rawRoll  = atan2(x, sqrt(y * y + z * z)) * 180.0 / M_PI;

    // Smooth low-pass filter (alpha = 0.3)
    outPitch = (outPitch * 0.7f) + (rawPitch * 0.3f);
    outRoll  = (outRoll  * 0.7f) + (rawRoll  * 0.3f);
  }
}

void initEspNow() {
  WiFi.mode(WIFI_STA);
  WiFi.disconnect();
  wifi_set_channel(1); // Lock hardware radio to 2.4 GHz Channel 1

  if (esp_now_init() == 0) {
    espNowInitialized = true;
    esp_now_set_self_role(ESP_NOW_ROLE_CONTROLLER);
    esp_now_add_peer(broadcastMac, ESP_NOW_ROLE_SLAVE, 1, NULL, 0);
    Serial.println("[ESP12E] ESP-NOW Radio initialized on Channel 1 (Peer-to-Peer Active).");
  } else {
    Serial.println("[ESP12E-ERR] ESP-NOW initialization failed!");
  }
}

void maintainWiFi() {
  static unsigned long lastReconnect = 0;
  unsigned long now = millis();
  if (now - lastWifiCheck >= 2500) {
    lastWifiCheck = now;
    if (WiFi.status() == WL_CONNECTED) {
      if (!wifiConnected) {
        wifiConnected = true;
        Serial.printf("\n[ESP12E] Connected to Hotspot! IP: %s\n", WiFi.localIP().toString().c_str());
        udp.begin(UDP_PORT);
      }
    } else {
      if (wifiConnected) {
        wifiConnected = false;
        Serial.println("[ESP12E] WiFi disconnected from Hotspot.");
      }
      if (now - lastReconnect >= 5000) {
        lastReconnect = now;
        static bool toggleAp = false;
        toggleAp = !toggleAp;
        const char* targetSsid = toggleAp ? SOFTAP_SSID : WIFI_SSID;
        const char* targetPass = toggleAp ? SOFTAP_PASS : WIFI_PASS;
        Serial.printf("[ESP12E] Auto-reconnecting WiFi to '%s'...\n", targetSsid);
        WiFi.disconnect();
        WiFi.begin(targetSsid, targetPass);
      }
      // Re-anchor to Channel 1 so ESP-NOW broadcasts are never lost during background scanning
      wifi_set_channel(1);
    }
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_LED, OUTPUT);
  digitalWrite(PIN_LED, HIGH); // Turn off active-low LED initially

  delay(200);
  Serial.println("\n========================================================");
  Serial.println("  TEGAR IoT - Node 1: ESP-12E Wearable Spine Tracker");
  Serial.println("  Hardware: MPU-6050 (D2/D1) | Fan: Hardwired VIN & G");
  Serial.println("  Wireless: ESP-NOW Peer-to-Peer + UDP Broadcast");
  Serial.println("========================================================");

  // Fast I2C Bus: SDA=GPIO4 (D2), SCL=GPIO5 (D1) at 400kHz
  Wire.begin(4, 5);
  Wire.setClock(400000);

  // Initialize Active Buzzer pins (D5 primary, D6 & D0 mirrored)
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_BUZZER_ALT1, OUTPUT);
  pinMode(PIN_BUZZER_ALT2, OUTPUT);
  setBuzzer(LOW);

  // Power-on self-test chirp
  Serial.println("[ESP12E] POST: Testing Active Buzzer (D5/D6/D0)...");
  setBuzzer(HIGH);
  delay(150);
  setBuzzer(LOW);

  mpuAvailable = initMPU();
  if (mpuAvailable) {
    Serial.println("[ESP12E] MPU-6050 initialized successfully on I2C (D2/D1).");
  } else {
    Serial.println("[ESP12E-WARN] MPU-6050 not detected at 0x68. Verify wiring!");
  }

  // 1. Initialize ESP-NOW (Primary Zero-Setup Radio)
  initEspNow();

  // 2. Also start Wi-Fi Station in background if hotspot is configured
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  WiFi.setAutoReconnect(true);
}

void loop() {
  unsigned long now = millis();

  // 1. Read MPU sensor
  readMPU(pitchAngle, rollAngle);

  // 2. Maintain background Wi-Fi for UDP fallback
  maintainWiFi();

  // 3. Check for incoming UDP commands from backend / desk node
  if (wifiConnected) {
    int packetSize = udp.parsePacket();
    if (packetSize > 0) {
      char incomingBuf[128];
      int len = udp.read(incomingBuf, sizeof(incomingBuf) - 1);
      if (len > 0) {
        incomingBuf[len] = '\0';
        String cmd = String(incomingBuf);
        cmd.trim();
        if (cmd.equalsIgnoreCase("CMD:CALIBRATE") || cmd.equalsIgnoreCase("CALIBRATE")) {
          calibrateZeroBaseline();
        } else if (cmd.startsWith("STATUS:BAHAYA") || cmd.startsWith("CMD:BUZZ=1") || cmd.equalsIgnoreCase("BUZZ_ON")) {
          remoteAlarmActive = true;
          remoteAlarmUntil = now + 1500; // Hold remote alarm for 1.5 seconds per packet
          Serial.println("[ESP12E] Remote Alarm Triggered via UDP!");
        } else if (cmd.startsWith("STATUS:AMAN") || cmd.startsWith("CMD:BUZZ=0") || cmd.equalsIgnoreCase("BUZZ_OFF")) {
          remoteAlarmActive = false;
        }
      }
    }
  }

  // Check Serial commands for Calibration
  if (Serial.available()) {
    String serialCmd = Serial.readStringUntil('\n');
    serialCmd.trim();
    if (serialCmd.equalsIgnoreCase("CMD:CALIBRATE") || serialCmd.equalsIgnoreCase("CALIBRATE")) {
      calibrateZeroBaseline();
    }
  }

  if (now > remoteAlarmUntil) {
    remoteAlarmActive = false;
  }

  // 4. Autonomous posture alarm + remote trigger based on Effective Relative Pitch
  float effectivePitch = getEffectivePitch();

  if (effectivePitch > 25.0f || remoteAlarmActive) {
    setBuzzer(HIGH);
  } else if (effectivePitch > 10.0f) {
    // Gentle warning pulse: 120ms pulse every 1.5s
    bool pulse = ((now % 1500) < 120);
    setBuzzer(pulse ? HIGH : LOW);
  } else {
    setBuzzer(LOW);
  }

  // 5. Periodic Telemetry Stream (20 Hz / 50ms)
  if (now - lastStreamMillis >= STREAM_INTERVAL_MS) {
    lastStreamMillis = now;

    String localStatus = "AMAN";
    if (effectivePitch > 25.0f) {
      localStatus = "BAHAYA";
    } else if (effectivePitch > 10.0f) {
      localStatus = "WASPADA";
    }

    // A. Broadcast via ESP-NOW to ESP32-S3 (Primary Zero-Latency Link)
    if (espNowInitialized) {
      spinePacket.pitch = effectivePitch;
      spinePacket.roll = rollAngle;
      spinePacket.ts = now;
      esp_now_send(broadcastMac, (uint8_t *)&spinePacket, sizeof(spinePacket));
    }

    // B. Build JSON Payload for Serial CDC & UDP Fallback
    StaticJsonDocument<200> doc;
    doc["node"]     = "esp12e";
    doc["role"]     = "wearable_spine";
    doc["pitch"]    = serialized(String(effectivePitch, 1));
    doc["roll"]     = serialized(String(rollAngle, 1));
    doc["status"]   = localStatus;
    doc["esp_now"]  = espNowInitialized ? "ACTIVE" : "STANDBY";
    doc["wifi"]     = wifiConnected ? "CONNECTED" : "STANDBY";
    doc["ts"]       = now;

    // C. Send UDP Datagram (if Wi-Fi happens to be connected)
    if (wifiConnected) {
      char udpBuf[200];
      size_t len = serializeJson(doc, udpBuf);
      udp.beginPacket(LAPTOP_GATEWAY_IP, UDP_PORT);
      udp.write((const uint8_t*)udpBuf, len);
      udp.endPacket();

      udp.beginPacket(SOFTAP_GATEWAY_IP, UDP_PORT);
      udp.write((const uint8_t*)udpBuf, len);
      udp.endPacket();
    }

    // D. Send JSON via USB Serial CDC (Fallback / Debug mode)
    serializeJson(doc, Serial);
    Serial.println();

    // Heartbeat LED flash
    digitalWrite(PIN_LED, (now % 600 < 60) ? LOW : HIGH);
  }
}
