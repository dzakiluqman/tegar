#include <Arduino.h>
#include <Wire.h>

// Hardware Pin Definitions (NodeMCU ESP8266)
const int TRIG_PIN = 2;  // D4 (GPIO2)
const int ECHO_PIN = 15; // D8 (GPIO15)

const int RED_PIN  = 14; // D5 (GPIO14) - BAHAYA
const int YEL_PIN  = 12; // D6 (GPIO12) - WASPADA
const int GRN_PIN  = 13; // D7 (GPIO13) - AMAN
const int BUZZ_PIN = 16; // D0 (GPIO16) - Active-Low Buzzer

const uint8_t MPU_ADDR = 0x68;

#define BUZZ_ON  LOW
#define BUZZ_OFF HIGH

// Timing Configurations
const unsigned long SERIAL_INTERVAL_MS = 60; // ~16Hz telemetry stream
const unsigned long BUZZER_INTERVAL_MS = 150; // Beep interval for WASPADA

unsigned long lastSerialMillis = 0;
unsigned long prevBuzzerMillis = 0;
bool buzzState = false;

// Ultrasonic sensor jitter filter
float lastValidDistance = 50.0;
int sonarErrorCount = 0;

float readDistance() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  long duration = pulseIn(ECHO_PIN, HIGH, 25000);
  if (duration == 0) {
    sonarErrorCount++;
    return (sonarErrorCount < 3) ? lastValidDistance : 999.0;
  }

  sonarErrorCount = 0;
  lastValidDistance = duration * 0.0343 / 2.0;
  return lastValidDistance;
}

float readPitchAngle() {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x3B);
  Wire.endTransmission(false);

  if (Wire.requestFrom((uint8_t)MPU_ADDR, (size_t)6, true) == 6) {
    int16_t acX = Wire.read() << 8 | Wire.read();
    int16_t acY = Wire.read() << 8 | Wire.read();
    int16_t acZ = Wire.read() << 8 | Wire.read();

    float x = (float)acX;
    float y = (float)acY;
    float z = (float)acZ;
    // Sagittal forward flexion angle relative to vertical spine Y-axis
    // Reference: Zulkifli et al. (IEEE 2021)
    float sagittal = atan2(z, abs(y)) * 180.0 / M_PI;
    return abs(sagittal);
  }
  return 0.0;
}

void setup() {
  Serial.begin(115200);
  delay(100);

  // Fast I2C: SDA=D2 (GPIO4), SCL=D1 (GPIO5) at 400kHz
  Wire.begin(4, 5);
  Wire.setClock(400000);

  // Wake up MPU-6050
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x6B);
  Wire.write(0);
  Wire.endTransmission(true);

  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);

  pinMode(RED_PIN, OUTPUT);
  pinMode(YEL_PIN, OUTPUT);
  pinMode(GRN_PIN, OUTPUT);
  pinMode(BUZZ_PIN, OUTPUT);

  digitalWrite(RED_PIN, LOW);
  digitalWrite(YEL_PIN, LOW);
  digitalWrite(GRN_PIN, LOW);
  digitalWrite(BUZZ_PIN, BUZZ_OFF);

  Serial.println("\n=== TEGAR SYSTEM READY ===");
}

void loop() {
  unsigned long currentMillis = millis();

  float distance = readDistance();
  float pitch = readPitchAngle();
  String status = "STANDBY";

  // Ergonomic Posture Classification
  if (distance <= 0 || distance > 400) {
    digitalWrite(RED_PIN, LOW);
    digitalWrite(YEL_PIN, LOW);
    digitalWrite(GRN_PIN, LOW);
    digitalWrite(BUZZ_PIN, BUZZ_OFF);
    status = "ERROR";
  } else if ((distance > 0 && distance < 15) || pitch > 25.0) {
    digitalWrite(RED_PIN, HIGH);
    digitalWrite(YEL_PIN, LOW);
    digitalWrite(GRN_PIN, LOW);
    digitalWrite(BUZZ_PIN, BUZZ_ON);
    status = "BAHAYA";
  } else if ((distance >= 15 && distance <= 45) || (pitch > 10.0 && pitch <= 25.0)) {
    digitalWrite(RED_PIN, LOW);
    digitalWrite(YEL_PIN, HIGH);
    digitalWrite(GRN_PIN, LOW);

    if (currentMillis - prevBuzzerMillis >= BUZZER_INTERVAL_MS) {
      prevBuzzerMillis = currentMillis;
      buzzState = !buzzState;
      digitalWrite(BUZZ_PIN, buzzState ? BUZZ_ON : BUZZ_OFF);
    }
    status = "WASPADA";
  } else if (distance > 45 && pitch <= 10.0) {
    digitalWrite(RED_PIN, LOW);
    digitalWrite(YEL_PIN, LOW);
    digitalWrite(GRN_PIN, HIGH);
    digitalWrite(BUZZ_PIN, BUZZ_OFF);
    status = "AMAN";
  }

  // Stream telemetry to serial bridge
  if (currentMillis - lastSerialMillis >= SERIAL_INTERVAL_MS) {
    lastSerialMillis = currentMillis;
    Serial.print("Jarak: ");
    Serial.print(distance, 1);
    Serial.print(" cm | Pitch: ");
    Serial.print(pitch, 1);
    Serial.print(" deg | Status: ");
    Serial.println(status);
  }

  delay(15);
}