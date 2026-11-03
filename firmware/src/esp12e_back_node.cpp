/**
 * ============================================================================
 * TEGAR IoT - Node 1: ESP-12E Wearable Back Posture Node
 * ============================================================================
 * Hardware: NodeMCU ESP8266 / ESP-12E
 * Placement: Upper Spine / Back Wearable Harness
 * Sensor: InvenSense MPU-6050 6-Axis MotionTracking IMU (I2C)
 * 
 * Pinout Mapping:
 *   - MPU-6050 SDA  -> GPIO 4 (NodeMCU D2)
 *   - MPU-6050 SCL  -> GPIO 5 (NodeMCU D1)
 *   - MPU-6050 VCC  -> 3.3V
 *   - MPU-6050 GND  -> GND
 *
 * Stream Protocol: USB Serial @ 115200 Baud (~20 Hz / 50ms)
 * Output Format (JSON): {"node":"esp12e","pitch":12.4,"roll":1.1,"status":"WASPADA"}
 * ============================================================================
 */

#include <Arduino.h>
#include <Wire.h>
#include <ArduinoJson.h>

const uint8_t MPU_ADDR = 0x68;
const unsigned long STREAM_INTERVAL_MS = 50; // 20 Hz update rate

unsigned long lastStreamMillis = 0;

// Filtered pitch angle
float pitchAngle = 0.0;
float rollAngle  = 0.0;

bool initMPU() {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x6B); // PWR_MGMT_1 register
  Wire.write(0x00); // Wake up MPU-6050
  byte err = Wire.endTransmission(true);
  return (err == 0);
}

void readMPU(float &outPitch, float &outRoll) {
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

    // Simple complementary/exponential low-pass smoothing (alpha = 0.3)
    outPitch = (outPitch * 0.7) + (rawPitch * 0.3);
    outRoll  = (outRoll  * 0.7) + (rawRoll  * 0.3);
  }
}

void setup() {
  Serial.begin(115200);
  delay(200);

  // Fast I2C Bus: SDA=GPIO4 (D2), SCL=GPIO5 (D1) at 400kHz
  Wire.begin(4, 5);
  Wire.setClock(400000);

  bool ok = initMPU();
  if (ok) {
    Serial.println("\n[ESP12E] MPU-6050 initialized successfully on I2C (D2/D1).");
  } else {
    Serial.println("\n[ESP12E-WARN] MPU-6050 not detected at 0x68. Check wiring!");
  }
}

void loop() {
  unsigned long now = millis();

  readMPU(pitchAngle, rollAngle);

  if (now - lastStreamMillis >= STREAM_INTERVAL_MS) {
    lastStreamMillis = now;

    // Local posture estimation for standalone logging
    String localStatus = "AMAN";
    if (pitchAngle > 25.0) {
      localStatus = "BAHAYA";
    } else if (pitchAngle > 10.0) {
      localStatus = "WASPADA";
    }

    // High-speed JSON stream for TEGAR Dual Fusion Engine
    StaticJsonDocument<128> doc;
    doc["node"]     = "esp12e";
    doc["role"]     = "back_posture";
    doc["pitch"]    = serialized(String(pitchAngle, 1));
    doc["roll"]     = serialized(String(rollAngle, 1));
    doc["status"]   = localStatus;
    doc["ts"]       = now;

    serializeJson(doc, Serial);
    Serial.println();
  }

  delay(5);
}

