/**
 * ============================================================================
 * TEGAR IoT - Node 1: ESP-12E Wearable Spine Tracker (Wireless Wi-Fi UDP + Serial)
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
 *   - Onboard LED   -> GPIO 2 (NodeMCU D4, Active-LOW)
 *
 * Communication:
 *   - Primary: Wi-Fi 2.4 GHz UDP Datagram to Laptop Gateway (192.168.137.1:8888)
 *   - Secondary/Fallback: USB Serial CDC @ 115200 Baud (~20 Hz / 50ms)
 * ============================================================================
 */

#include <Arduino.h>
#include <ESP8266WiFi.h>
#include <WiFiUdp.h>
#include <Wire.h>
#include <ArduinoJson.h>

// ============================================================================
// Wi-Fi & UDP Configuration (Connects to Laptop Hotspot)
// ============================================================================
const char* WIFI_SSID = "DESKTOP-HFO5QOR 3636";
const char* WIFI_PASS = "33907Wz{";

const char* LAPTOP_GATEWAY_IP = "192.168.137.1";
const uint16_t UDP_PORT = 8888;

WiFiUDP udp;

// ============================================================================
// MPU-6050 Hardware & Timing
// ============================================================================
const uint8_t MPU_ADDR = 0x68;
const unsigned long STREAM_INTERVAL_MS = 50; // 20 Hz telemetry stream
const int PIN_LED = 2; // Onboard blue LED (GPIO 2 / D4)

unsigned long lastStreamMillis = 0;
unsigned long lastWifiCheck = 0;
bool mpuAvailable = false;
bool wifiConnected = false;

// Filtered pitch & roll angles
float pitchAngle = 0.0;
float rollAngle  = 0.0;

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

    // Pitch: Torso forward/backward inclination angle (degrees)
    float rawPitch = atan2(x, sqrt(y * y + z * z)) * 180.0 / M_PI;
    // Roll: Lateral side tilt angle (degrees)
    float rawRoll  = atan2(y, sqrt(x * x + z * z)) * 180.0 / M_PI;

    // Smooth filter (alpha = 0.3)
    outPitch = (outPitch * 0.7f) + (rawPitch * 0.3f);
    outRoll  = (outRoll  * 0.7f) + (rawRoll  * 0.3f);
  }
}

void maintainWiFi() {
  unsigned long now = millis();
  if (now - lastWifiCheck >= 2000) {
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
        Serial.println("\n[ESP12E] Wi-Fi disconnected. Reconnecting...");
        WiFi.reconnect();
      }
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
  Serial.println("========================================================");

  // Fast I2C Bus: SDA=GPIO4 (D2), SCL=GPIO5 (D1) at 400kHz
  Wire.begin(4, 5);
  Wire.setClock(400000);

  mpuAvailable = initMPU();
  if (mpuAvailable) {
    Serial.println("[ESP12E] MPU-6050 initialized successfully on I2C (D2/D1).");
  } else {
    Serial.println("[ESP12E-WARN] MPU-6050 not detected at 0x68. Verify wiring!");
  }

  // Connect to Windows Mobile Hotspot
  Serial.printf("[ESP12E] Connecting to 2.4 GHz Hotspot '%s'...\n", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.persistent(false);
  // Keep radio alive to avoid aggressive powerbank auto-shutoff
  WiFi.setSleepMode(WIFI_NONE_SLEEP);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  udp.begin(UDP_PORT);
}

void loop() {
  unsigned long now = millis();

  // 1. Maintain Wi-Fi connection
  maintainWiFi();

  // 2. Read MPU sensor
  readMPU(pitchAngle, rollAngle);

  // 3. Periodic Telemetry Stream (20 Hz / 50ms)
  if (now - lastStreamMillis >= STREAM_INTERVAL_MS) {
    lastStreamMillis = now;

    String localStatus = "AMAN";
    if (pitchAngle > 25.0f) {
      localStatus = "BAHAYA";
    } else if (pitchAngle > 10.0f) {
      localStatus = "WASPADA";
    }

    // Build JSON Payload
    StaticJsonDocument<192> doc;
    doc["node"]     = "esp12e";
    doc["role"]     = "wearable_spine";
    doc["pitch"]    = serialized(String(pitchAngle, 1));
    doc["roll"]     = serialized(String(rollAngle, 1));
    doc["status"]   = localStatus;
    doc["wifi"]     = wifiConnected ? "CONNECTED" : "CONNECTING";
    doc["ip"]       = wifiConnected ? WiFi.localIP().toString() : "";
    doc["ts"]       = now;

    // A. Send UDP Datagram to Laptop Server (Wireless Primary)
    if (wifiConnected) {
      char udpBuf[192];
      size_t len = serializeJson(doc, udpBuf);
      udp.beginPacket(LAPTOP_GATEWAY_IP, UDP_PORT);
      udp.write((const uint8_t*)udpBuf, len);
      udp.endPacket();

      // Brief heartbeat blink on onboard LED
      digitalWrite(PIN_LED, (now % 500 < 50) ? LOW : HIGH);
    } else {
      digitalWrite(PIN_LED, HIGH);
    }

    // B. Send JSON via USB Serial (Fallback / Charging mode)
    serializeJson(doc, Serial);
    Serial.println();
  }
}

