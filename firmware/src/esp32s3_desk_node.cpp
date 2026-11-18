/**
 * ============================================================================
 * TEGAR IoT - Node 2: ESP32-S3-CAM Desk Vision & Actuator Gateway (Dual AP + STA)
 * ============================================================================
 * Hardware: ESP32-S3-CAM (Xtensa Dual-Core LX7 @ 240MHz + 8MB PSRAM)
 * Placement: Desk / Monitor Mount facing the user
 * 
 * Pinout Mapping (Conflict-Free with DVP Camera Bus):
 *   - HC-SR04 Trig Pin        -> GPIO 41
 *   - HC-SR04 Echo Pin        -> GPIO 42
 *   - Traffic Light RED (LED) -> GPIO 1  (BAHAYA)
 *   - Traffic Light YEL (LED) -> GPIO 2  (WASPADA)
 *   - Traffic Light GRN (LED) -> GPIO 3  (AMAN)
 *   - Active Buzzer Pin       -> GPIO 47 (Alarm Control)
 *   - Camera (OV2640/OV3660)  -> Dedicated DVP Bus (GPIO 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16, 17, 18)
 *
 * Wi-Fi & Vision:
 *   - Dual Wi-Fi Mode: Station (Hotspot) + SoftAP ("TEGAR-CAM")
 *   - Hosts high-performance HTTP MJPEG Stream Server at port 81 (/stream)
 *   - Concurrently streams JSON Telemetry over USB Serial @ 115200 (~20 Hz)
 * ============================================================================
 */

#include <Arduino.h>
#include <WiFi.h>
#include <ESPmDNS.h>
#include <esp_now.h>
#include "esp_camera.h"
#include "esp_http_server.h"
#include <ArduinoJson.h>
#include "soc/soc.h"
#include "soc/rtc_cntl_reg.h"
#include "driver/gpio.h"

// Completely override ESP-IDF brownout initialization
// This prevents brownout.c.obj from libesp_hw_support.a from ever being linked,
// stopping rtc_brownout_isr_handler from triggering the software BOD reboot!
extern "C" void esp_brownout_init(void) {
  WRITE_PERI_REG(RTC_CNTL_BROWN_OUT_REG, 0);
}

extern "C" void esp_brownout_disable(void) {
  WRITE_PERI_REG(RTC_CNTL_BROWN_OUT_REG, 0);
}

// ============================================================================
// ESP-NOW Wearable Node Ingestion Struct & State
// ============================================================================
typedef struct __attribute__((packed)) {
  float pitch;
  float roll;
  uint32_t ts;
} EspNowSpinePacket;

volatile float rawRemotePitch = 0.0;
volatile float baseRemotePitch = 0.0;
volatile bool isRemotePitchCalibrated = false;
volatile float remotePitch = 0.0;
volatile float remoteRoll = 0.0;
volatile unsigned long lastEsp12eRx = 0;
volatile bool esp12eOnline = false;

inline float getEffectiveRemotePitch() {
  if (isRemotePitchCalibrated) {
    return abs(rawRemotePitch - baseRemotePitch);
  }
  // Upright normalization: if raw reading is horizontal (~70-90 deg when upright), normalize to ~0 deg
  if (rawRemotePitch > 45.0f) {
    return abs(90.0f - rawRemotePitch);
  }
  return abs(rawRemotePitch);
}

#if defined(ESP_ARDUINO_VERSION_MAJOR) && (ESP_ARDUINO_VERSION_MAJOR >= 3)
void onEspNowRecv(const esp_now_recv_info_t *recv_info, const uint8_t *incomingData, int len) {
#else
void onEspNowRecv(const uint8_t *mac, const uint8_t *incomingData, int len) {
#endif
  if (len == sizeof(EspNowSpinePacket)) {
    EspNowSpinePacket pkt;
    memcpy(&pkt, incomingData, sizeof(pkt));
    rawRemotePitch = pkt.pitch;
    remoteRoll = pkt.roll;
    remotePitch = getEffectiveRemotePitch();
    lastEsp12eRx = millis();
    esp12eOnline = true;
  }
}

// ============================================================================
// Wi-Fi Multi-Network Configuration
// ============================================================================
struct WifiCredential {
  const char* ssid;
  const char* pass;
};

const WifiCredential KNOWN_NETWORKS[] = {
  {"Waroeng Kemboelan", "kembulanwae"},
  {"DESKTOP-HFO5QOR 3636", "33907Wz{"}
};
const int NUM_NETWORKS = 2;
int currentNetworkIndex = 0;

const char* AP_SSID = "TEGAR-CAM";
const char* AP_PASS = "tegar12345";

// ============================================================================
// Camera DVP Pinout (ESP32-S3-CAM / ESP32S3-EYE Profile)
// ============================================================================
#define PWDN_GPIO_NUM     -1
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM     15
#define SIOD_GPIO_NUM     4   // I2C SDA
#define SIOC_GPIO_NUM     5   // I2C SCL

#define Y9_GPIO_NUM       16
#define Y8_GPIO_NUM       17
#define Y7_GPIO_NUM       18
#define Y6_GPIO_NUM       12
#define Y5_GPIO_NUM       10
#define Y4_GPIO_NUM       8
#define Y3_GPIO_NUM       9
#define Y2_GPIO_NUM       11
#define VSYNC_GPIO_NUM    6
#define HREF_GPIO_NUM     7
#define PCLK_GPIO_NUM     13

// ============================================================================
// Ultrasonic & Relocated Actuator Pins
// ============================================================================
const int PIN_TRIG = 41;
const int PIN_ECHO = 42;

// Dual-Header Traffic Light Pins (Both Left Header Option A & Right Header Option B)
// Option B (Right Header): Pin 10 = GPIO 38 (Red), Pin 9 = GPIO 39 (Yel), Pin 8 = GPIO 40 (Grn)
// Option A (Left Header):  Pin 14 = GPIO 1 (Red),  Pin 13 = GPIO 2 (Yel),  Pin 12 = GPIO 3 (Grn)
const int PIN_LED_RED_L  = 1;
const int PIN_LED_RED_R  = 38;
const int PIN_LED_GRN_L  = 3;
const int PIN_LED_GRN_R  = 40;

// Multi-pin Yellow LED mirroring: guarantees lighting up across header variants (GPIO 2, 39, 48, 45, 46)
const int YEL_PINS[] = {2, 39, 48, 45, 46};
const int NUM_YEL_PINS = 5;

bool ledInverted = false; // false = Common Cathode (Active-HIGH); true = Common Anode (Active-LOW)

inline uint8_t getLedVal(uint8_t req) {
  if (ledInverted) {
    return (req == HIGH) ? LOW : HIGH;
  }
  return req;
}

inline void setRedLed(uint8_t state) {
  uint8_t val = getLedVal(state);
  int lvl = (val == HIGH) ? 1 : 0;
  digitalWrite(PIN_LED_RED_L, val);
  digitalWrite(PIN_LED_RED_R, val);
  gpio_set_level((gpio_num_t)PIN_LED_RED_L, lvl);
  gpio_set_level((gpio_num_t)PIN_LED_RED_R, lvl);
}

inline void setYelLed(uint8_t state) {
  uint8_t val = getLedVal(state);
  int lvl = (val == HIGH) ? 1 : 0;
  // Ensure GPIO 39 and GPIO 2 are driven via both Arduino HAL & low-level IDF GPIO matrix
  gpio_set_level(GPIO_NUM_39, lvl);
  gpio_set_level(GPIO_NUM_2, lvl);
  for (int i = 0; i < NUM_YEL_PINS; i++) {
    digitalWrite(YEL_PINS[i], val);
    gpio_set_level((gpio_num_t)YEL_PINS[i], lvl);
  }
}

inline void setGreenLed(uint8_t state) {
  uint8_t val = getLedVal(state);
  int lvl = (val == HIGH) ? 1 : 0;
  digitalWrite(PIN_LED_GRN_L, val);
  digitalWrite(PIN_LED_GRN_R, val);
  gpio_set_level((gpio_num_t)PIN_LED_GRN_L, lvl);
  gpio_set_level((gpio_num_t)PIN_LED_GRN_R, lvl);
}

// Multi-pin buzzer mirroring (Dedicated buzzer pins: GPIO 47, 21, 14)
const int BUZZER_PINS[] = {47, 21, 14};
const int NUM_BUZZER_PINS = 3;

bool buzzInverted = true; // Default: true for standard Active-LOW buzzer modules (PNP driven)
bool isBuzzerMuted = false; // Software mute switch
float baseDistance = 50.0f; // Calibrated distance zero-baseline
bool isDistanceCalibrated = false;
unsigned long calibrationGraceUntil = 0; // Cooldown timer after recalibration

// High-Impedance (Tri-State) Buzzer Controller
// When OFF, sets pin to INPUT (High-Z) to eliminate the 1.7V leakage current that causes humming!
void setBuzzerState(bool turnOn) {
  if (isBuzzerMuted && turnOn) {
    turnOn = false;
  }
  for (int i = 0; i < NUM_BUZZER_PINS; i++) {
    int p = BUZZER_PINS[i];
    if (turnOn) {
      pinMode(p, OUTPUT);
      digitalWrite(p, buzzInverted ? LOW : HIGH);
    } else {
      digitalWrite(p, buzzInverted ? HIGH : LOW);
      pinMode(p, INPUT); // Floating High-Z cuts leakage current to 0 uA
    }
  }
}

unsigned long manualOverrideUntil = 0;

const unsigned long STREAM_INTERVAL_MS = 50;  // 20 Hz serial telemetry
const unsigned long BUZZ_PULSE_MS      = 150; // Beep pulse for WASPADA

unsigned long lastStreamMillis = 0;
unsigned long lastBuzzToggle   = 0;
bool buzzToggleState = false;

// Ultrasonic distance filter with zero-phantom memory & spike debounce
float filteredDistance = 999.0;
int timeoutCount = 0;
int validConsecutiveCount = 0;

// Current actuator state (controlled by backend fused posture status)
String currentStatus = "STANDBY";

// Wi-Fi & Camera state
bool cameraInitialized = false;
bool wifiConnected = false;
String camIp = "";
String apIp = "192.168.4.1";
httpd_handle_t stream_httpd = NULL;

// ============================================================================
// HTTP MJPEG Stream Server
// ============================================================================
#define PART_BOUNDARY "123456789000000000000987654321"
static const char* _STREAM_CONTENT_TYPE = "multipart/x-mixed-replace;boundary=" PART_BOUNDARY;
static const char* _STREAM_BOUNDARY = "\r\n--" PART_BOUNDARY "\r\n";
static const char* _STREAM_PART = "Content-Type: image/jpeg\r\nContent-Length: %u\r\n\r\n";

static esp_err_t stream_handler(httpd_req_t *req) {
  camera_fb_t * fb = NULL;
  esp_err_t res = ESP_OK;
  char part_buf[64];

  Serial.println("[ESP32S3] stream_handler: Client connected, initiating MJPEG stream...");

  res = httpd_resp_set_type(req, _STREAM_CONTENT_TYPE);
  if (res != ESP_OK) return res;

  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  httpd_resp_set_hdr(req, "X-Framerate", "25");

  while (true) {
    fb = esp_camera_fb_get();
    if (!fb) {
      Serial.println("[ESP32S3] stream: esp_camera_fb_get() returned NULL");
      vTaskDelay(pdMS_TO_TICKS(50));
      continue;
    }

    if (res == ESP_OK) {
      res = httpd_resp_send_chunk(req, _STREAM_BOUNDARY, strlen(_STREAM_BOUNDARY));
    }
    if (res == ESP_OK) {
      size_t hlen = snprintf(part_buf, 64, _STREAM_PART, fb->len);
      res = httpd_resp_send_chunk(req, part_buf, hlen);
    }
    if (res == ESP_OK) {
      res = httpd_resp_send_chunk(req, (const char *)fb->buf, fb->len);
    }
    esp_camera_fb_return(fb);
    fb = NULL;

    if (res != ESP_OK) {
      Serial.printf("[ESP32S3] stream: client disconnected (res=%d)\n", res);
      break;
    }
    // Controlled frame pacing (~22-25 FPS) prevents WiFi lwIP socket buffer overflow (res=45062)
    // and ensures ESP-NOW 2.4 GHz packets from ESP-12E retain RF airtime without collision!
    vTaskDelay(pdMS_TO_TICKS(35));
  }
  return res;
}

static esp_err_t capture_handler(httpd_req_t *req) {
  camera_fb_t * fb = NULL;
  for (int i = 0; i < 5; i++) {
    fb = esp_camera_fb_get();
    if (fb) break;
    vTaskDelay(pdMS_TO_TICKS(30));
  }
  if (!fb) {
    httpd_resp_send_500(req);
    return ESP_FAIL;
  }
  httpd_resp_set_type(req, "image/jpeg");
  httpd_resp_set_hdr(req, "Content-Disposition", "inline; filename=capture.jpg");
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  esp_err_t res = httpd_resp_send(req, (const char *)fb->buf, fb->len);
  esp_camera_fb_return(fb);
  return res;
}

void startCameraServer() {
  if (stream_httpd != NULL) return;

  httpd_config_t config = HTTPD_DEFAULT_CONFIG();
  config.server_port = 81;
  config.ctrl_port = 32768;
  config.stack_size = 8192;
  config.max_open_sockets = 4;
  config.lru_purge_enable = true;
  config.send_wait_timeout = 8;
  config.recv_wait_timeout = 8;

  httpd_uri_t stream_uri = {
    .uri       = "/stream",
    .method    = HTTP_GET,
    .handler   = stream_handler,
    .user_ctx  = NULL
  };

  httpd_uri_t capture_uri = {
    .uri       = "/capture",
    .method    = HTTP_GET,
    .handler   = capture_handler,
    .user_ctx  = NULL
  };

  if (httpd_start(&stream_httpd, &config) == ESP_OK) {
    httpd_register_uri_handler(stream_httpd, &stream_uri);
    httpd_register_uri_handler(stream_httpd, &capture_uri);
    Serial.println("[ESP32S3] MJPEG Server listening on port 81 (/stream)");
  }
}

// ============================================================================
// Camera Driver Initialization
// ============================================================================
bool initCamera() {
  camera_config_t config;
  memset(&config, 0, sizeof(camera_config_t));
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM;
  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;
  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;
  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;
  config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk = XCLK_GPIO_NUM;
  config.pin_pclk = PCLK_GPIO_NUM;
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  config.frame_size = FRAMESIZE_QVGA; // 320x240 for high framerate & stability
  config.jpeg_quality = 14;
  config.fb_count = 2;
  config.grab_mode = CAMERA_GRAB_LATEST;

  if (psramFound()) {
    config.fb_location = CAMERA_FB_IN_PSRAM;
    Serial.println("[ESP32S3] PSRAM detected: using QVGA in PSRAM");
  } else {
    config.fb_location = CAMERA_FB_IN_DRAM;
    Serial.println("[ESP32S3] No PSRAM: using QVGA in DRAM");
  }

  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("[ESP32S3] Camera probe/init error: 0x%x\n", err);
    return false;
  }

  esp_log_level_set("cam_hal", ESP_LOG_ERROR);

  sensor_t * s = esp_camera_sensor_get();
  if (s != NULL) {
    s->set_vflip(s, 1);   // 1 = Flip vertical (fixes upside-down orientation!)
    s->set_hmirror(s, 1); // 1 = Mirroring horizontal natural
  }
  Serial.println("[ESP32S3] On-board OV2640/OV3660 Camera initialized.");
  return true;
}

// ============================================================================
// Ultrasonic Sensor & Actuators
// ============================================================================
float readDistanceCM() {
  digitalWrite(PIN_TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(PIN_TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(PIN_TRIG, LOW);

  // 25ms timeout allows clean acoustic flight up to ~400 cm without false clipping
  long duration = pulseIn(PIN_ECHO, HIGH, 10000); // 10ms timeout (~170 cm max range, avoids starving WiFi/lwIP)
  if (duration <= 0) {
    timeoutCount++;
    validConsecutiveCount = 0;
    // When out of range for >= 2 cycles, definitively clean filteredDistance to 999.0
    if (timeoutCount >= 2) {
      filteredDistance = 999.0;
    }
    return filteredDistance;
  }

  float d = duration * 0.0343f / 2.0f;

  if (d >= 2.0f && d <= 250.0f) {
    timeoutCount = 0;
    validConsecutiveCount++;

    // If previously in out-of-range state (999.0), require at least 2 consecutive valid readings
    // to reject any single stray electrical motor spike or acoustic glitch
    if (filteredDistance >= 990.0f) {
      if (validConsecutiveCount >= 2) {
        filteredDistance = d;
      }
    } else {
      // Rapid responsiveness with smooth exponential filter
      if (abs(d - filteredDistance) > 10.0f) {
        filteredDistance = d;
      } else {
        filteredDistance = (filteredDistance * 0.6f) + (d * 0.4f);
      }
    }
  } else {
    // Distance out of valid physical range (>250cm or <2cm)
    timeoutCount++;
    validConsecutiveCount = 0;
    if (timeoutCount >= 2) {
      filteredDistance = 999.0;
    }
  }

  return filteredDistance;
}

void updateActuators(const String &status) {
  if (status == "BAHAYA" || status == "DANGER") {
    setRedLed(HIGH);
    setYelLed(LOW);
    setGreenLed(LOW);
    setBuzzerState(true); // Active Buzzer sounds on BAHAYA

  } else if (status == "WASPADA" || status == "WARNING") {
    setRedLed(LOW);
    setYelLed(HIGH);
    setGreenLed(LOW);
    // Denyut ritmis: beep 120ms ON, 380ms OFF (siklus 500ms)
    unsigned long cycle = millis() % 500;
    setBuzzerState(cycle < 120);

  } else if (status == "AMAN" || status == "SAFE") {
    setRedLed(LOW);
    setYelLed(LOW);
    setGreenLed(HIGH);
    setBuzzerState(false);

  } else {
    // STANDBY
    setRedLed(LOW);
    setYelLed(LOW);
    setGreenLed(LOW);
    setBuzzerState(false);
  }
}

static String cmdBuffer = "";

void runActuatorDiagnostic() {
  manualOverrideUntil = millis() + 4500;
  Serial.println("[ESP32S3] *** DIAGNOSTIC: Testing Dual-Header Traffic Light & Buzzer ***");
  Serial.println("[ESP32S3] 1/3 RED LED (Option B: GPIO 38 | Option A: GPIO 1) + Buzzer ON...");
  setRedLed(HIGH);
  setYelLed(LOW);
  setGreenLed(LOW);
  setBuzzerState(true);
  delay(300);
  setBuzzerState(false);
  delay(300);

  Serial.println("[ESP32S3] 2/3 YELLOW LED (Option B: GPIO 39 | Option A: GPIO 2) ON...");
  setRedLed(LOW);
  setYelLed(HIGH);
  setGreenLed(LOW);
  delay(800);

  Serial.println("[ESP32S3] 3/3 GREEN LED (Option B: GPIO 40 | Option A: GPIO 3) ON...");
  setRedLed(LOW);
  setYelLed(LOW);
  setGreenLed(HIGH);
  delay(600);

  setRedLed(LOW);
  setYelLed(LOW);
  setGreenLed(LOW);
  setBuzzerState(false);
  Serial.println("[ESP32S3] *** DIAGNOSTIC: Traffic Light & Buzzer Test Completed ***");
}

void processIncomingCommands() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      cmdBuffer.trim();
      if (cmdBuffer.startsWith("STATUS:")) {
        currentStatus = cmdBuffer.substring(7);
        currentStatus.toUpperCase();
      } else if (cmdBuffer.equalsIgnoreCase("CMD:CALIBRATE") || cmdBuffer.equalsIgnoreCase("CALIBRATE")) {
        baseRemotePitch = rawRemotePitch;
        isRemotePitchCalibrated = true;
        remotePitch = 0.0;
        setBuzzerState(false);
        if (filteredDistance > 3.0f && filteredDistance < 250.0f) {
          baseDistance = filteredDistance;
          isDistanceCalibrated = true;
          Serial.printf("[ESP32S3] Distance tare baseline calibrated to %.1f cm.\n", baseDistance);
        } else {
          baseDistance = 50.0f;
        }
        calibrationGraceUntil = millis() + 3000;
        currentStatus = "AMAN";
        updateActuators("AMAN");
        Serial.printf("[ESP32S3] Calibration Tare Active: Pitch baseline=%.1f deg, Distance baseline=%.1f cm. Buzzer silenced, 3-sec grace active.\n", baseRemotePitch, baseDistance);
      } else if (cmdBuffer.equalsIgnoreCase("CMD:MUTE") || cmdBuffer.equalsIgnoreCase("CMD:MUTE=1") || cmdBuffer.equalsIgnoreCase("CMD:BUZZER=0")) {
        isBuzzerMuted = true;
        setBuzzerState(false);
        Serial.println("[ESP32S3] Active Buzzer MUTED.");
      } else if (cmdBuffer.equalsIgnoreCase("CMD:UNMUTE") || cmdBuffer.equalsIgnoreCase("CMD:MUTE=0") || cmdBuffer.equalsIgnoreCase("CMD:BUZZER=1")) {
        isBuzzerMuted = false;
        Serial.println("[ESP32S3] Active Buzzer UNMUTED.");
      } else if (cmdBuffer.equalsIgnoreCase("CMD:TEST_ACTUATORS") || cmdBuffer.equalsIgnoreCase("CMD:TEST") || cmdBuffer.equalsIgnoreCase("CMD:STROBE")) {
        runActuatorDiagnostic();
      } else if (cmdBuffer.startsWith("CMD:")) {
        int eqIdx = cmdBuffer.indexOf('=');
        if (eqIdx != -1) {
          String key = cmdBuffer.substring(4, eqIdx);
          String val = cmdBuffer.substring(eqIdx + 1);
          if (key.equalsIgnoreCase("STATUS")) {
            currentStatus = val;
            currentStatus.toUpperCase();
          } else if (key.equalsIgnoreCase("LED_RED")) {
            manualOverrideUntil = millis() + 4000;
            setRedLed((val == "1" || val.equalsIgnoreCase("ON")) ? HIGH : LOW);
            Serial.printf("[ESP32S3] Manual RED LED: %s\n", val.c_str());
          } else if (key.equalsIgnoreCase("LED_YEL")) {
            manualOverrideUntil = millis() + 4000;
            setYelLed((val == "1" || val.equalsIgnoreCase("ON")) ? HIGH : LOW);
            Serial.printf("[ESP32S3] Manual YELLOW LED: %s\n", val.c_str());
          } else if (key.equalsIgnoreCase("LED_GRN")) {
            manualOverrideUntil = millis() + 4000;
            setGreenLed((val == "1" || val.equalsIgnoreCase("ON")) ? HIGH : LOW);
            Serial.printf("[ESP32S3] Manual GREEN LED: %s\n", val.c_str());
          } else if (key.equalsIgnoreCase("LED_POLARITY")) {
            ledInverted = val.equalsIgnoreCase("INVERT") || val.equalsIgnoreCase("ANODE");
            Serial.printf("[ESP32S3] LED Polarity set to: %s\n", ledInverted ? "INVERTED (Common Anode)" : "NORMAL (Common Cathode)");
          } else if (key.equalsIgnoreCase("BUZZER")) {
            setBuzzerState(val.equalsIgnoreCase("ON") || val == "1");
            Serial.printf("[ESP32S3] Manual BUZZER: %s\n", val.c_str());
          } else if (key.equalsIgnoreCase("BUZZ_POLARITY")) {
            buzzInverted = val.equalsIgnoreCase("INVERT");
            Serial.printf("[ESP32S3] Buzzer polarity set to: %s\n", buzzInverted ? "INVERTED (Active-Low)" : "NORMAL (Active-High)");
          } else if (key.equalsIgnoreCase("VFLIP")) {
            sensor_t * cs = esp_camera_sensor_get();
            if (cs != NULL) {
              cs->set_vflip(cs, val.toInt());
              Serial.printf("[ESP32S3] Camera vflip set to %d\n", val.toInt());
            }
          } else if (key.equalsIgnoreCase("HMIRROR")) {
            sensor_t * cs = esp_camera_sensor_get();
            if (cs != NULL) {
              cs->set_hmirror(cs, val.toInt());
              Serial.printf("[ESP32S3] Camera hmirror set to %d\n", val.toInt());
            }
          }
        }
      }
      cmdBuffer = "";
    } else {
      if (cmdBuffer.length() < 64) {
        cmdBuffer += c;
      }
    }
  }
}

void maintainWiFi() {
  static unsigned long lastWifiCheck = 0;
  static unsigned long lastReconnectAttempt = 0;
  unsigned long now = millis();

  if (now - lastWifiCheck >= 2000) {
    lastWifiCheck = now;
    if (WiFi.status() == WL_CONNECTED) {
      if (!wifiConnected) {
        wifiConnected = true;
        camIp = WiFi.localIP().toString();
        Serial.printf("\n[ESP32S3] WiFi Connected to '%s'! IP: %s\n", KNOWN_NETWORKS[currentNetworkIndex].ssid, camIp.c_str());
        if (MDNS.begin("tegar-cam")) {
          MDNS.addService("http", "tcp", 81);
          Serial.println("[ESP32S3] mDNS active: http://tegar-cam.local:81/stream");
        }
        if (cameraInitialized && stream_httpd == NULL) {
          startCameraServer();
        }
      }
    } else {
      if (wifiConnected) {
        wifiConnected = false;
        camIp = "";
        Serial.println("[ESP32S3] WiFi disconnected.");
      }
      // Auto-reconnect cycling through known networks every 5 seconds until connected!
      if (now - lastReconnectAttempt >= 5000) {
        lastReconnectAttempt = now;
        currentNetworkIndex = (currentNetworkIndex + 1) % NUM_NETWORKS;
        const char* targetSsid = KNOWN_NETWORKS[currentNetworkIndex].ssid;
        const char* targetPass = KNOWN_NETWORKS[currentNetworkIndex].pass;
        Serial.printf("[ESP32S3] Auto-reconnecting WiFi to '%s'...\n", targetSsid);
        WiFi.disconnect();
        WiFi.begin(targetSsid, targetPass);
      }
    }
  }
}

// ============================================================================
// Setup & Main Loop
// ============================================================================
void setup() {
  // 1. Immediately disable hardware Brownout Detector
  WRITE_PERI_REG(RTC_CNTL_BROWN_OUT_REG, 0);

  Serial.begin(115200);
  delay(300);

  // HC-SR04 Ultrasonic Sensor Pins
  pinMode(PIN_TRIG, OUTPUT);
  pinMode(PIN_ECHO, INPUT);

  // Actuator Pins (Dual-Header Traffic Light LEDs & Buzzer)
  // Explicitly release GPIO 39 from JTAG MTCK and GPIO 2 from strapping matrix
  gpio_reset_pin((gpio_num_t)PIN_LED_RED_L);
  gpio_set_direction((gpio_num_t)PIN_LED_RED_L, GPIO_MODE_OUTPUT);
  pinMode(PIN_LED_RED_L, OUTPUT);

  gpio_reset_pin((gpio_num_t)PIN_LED_RED_R);
  gpio_set_direction((gpio_num_t)PIN_LED_RED_R, GPIO_MODE_OUTPUT);
  pinMode(PIN_LED_RED_R, OUTPUT);

  gpio_reset_pin(GPIO_NUM_39);
  gpio_set_direction(GPIO_NUM_39, GPIO_MODE_OUTPUT);
  gpio_reset_pin(GPIO_NUM_2);
  gpio_set_direction(GPIO_NUM_2, GPIO_MODE_OUTPUT);
  for (int i = 0; i < NUM_YEL_PINS; i++) {
    gpio_reset_pin((gpio_num_t)YEL_PINS[i]);
    gpio_set_direction((gpio_num_t)YEL_PINS[i], GPIO_MODE_OUTPUT);
    pinMode(YEL_PINS[i], OUTPUT);
  }

  gpio_reset_pin((gpio_num_t)PIN_LED_GRN_L);
  gpio_set_direction((gpio_num_t)PIN_LED_GRN_L, GPIO_MODE_OUTPUT);
  pinMode(PIN_LED_GRN_L, OUTPUT);

  gpio_reset_pin((gpio_num_t)PIN_LED_GRN_R);
  gpio_set_direction((gpio_num_t)PIN_LED_GRN_R, GPIO_MODE_OUTPUT);
  pinMode(PIN_LED_GRN_R, OUTPUT);

  setRedLed(LOW);
  setYelLed(LOW);
  setGreenLed(LOW);
  setBuzzerState(false);

  // Power-On Self-Test (POST): Visual Confirmation
  Serial.println("[ESP32S3] *** POWER-ON SELF-TEST: TRAFFIC LIGHT ***");
  Serial.println("[ESP32S3] [POST 1/3] RED LED (GPIO 38 & 1) ON...");
  setRedLed(HIGH);
  delay(300);
  setRedLed(LOW);

  Serial.println("[ESP32S3] [POST 2/3] YELLOW LED (GPIO 39 & 2) ON...");
  setYelLed(HIGH);
  delay(500); // 500ms extended for visible boot confirmation
  setYelLed(LOW);

  Serial.println("[ESP32S3] [POST 3/3] GREEN LED (GPIO 40 & 3) ON...");
  setGreenLed(HIGH);
  delay(200);
  setGreenLed(LOW);

  // Power-On Self-Test (POST): Audible Confirmation for Buzzer
  Serial.println("[ESP32S3] [POST BUZZER] Testing Active Buzzer Chirp...");
  setBuzzerState(true);
  delay(80);
  setBuzzerState(false);

  Serial.println("[ESP32S3] *** POST COMPLETED ***");

  // 2. Wi-Fi Configuration: Robust High-Power Station Mode (Dedicated to Host Link)
  const char* initialSsid = KNOWN_NETWORKS[0].ssid;
  const char* initialPass = KNOWN_NETWORKS[0].pass;
  Serial.printf("[ESP32S3] Connecting Wi-Fi to '%s'...\n", initialSsid);
  WiFi.persistent(false);
  WiFi.mode(WIFI_STA);

  // Full 19.5 dBm RF power for robust streaming without dropped frames
  WiFi.setTxPower(WIFI_POWER_19_5dBm);
  WRITE_PERI_REG(RTC_CNTL_BROWN_OUT_REG, 0);
  WiFi.setSleep(false);

  WiFi.begin(initialSsid, initialPass);
  WiFi.setAutoReconnect(true);

  // Initialize ESP-NOW Receiver for Wearable Node (ESP-12E)
  if (esp_now_init() == ESP_OK) {
    #if defined(ESP_ARDUINO_VERSION_MAJOR) && (ESP_ARDUINO_VERSION_MAJOR >= 3)
    esp_now_register_recv_cb(onEspNowRecv);
    #else
    esp_now_register_recv_cb(esp_now_recv_cb_t(onEspNowRecv));
    #endif
    Serial.println("[ESP32S3] ESP-NOW Radio listening for ESP-12E Wearable Spine Node.");
  } else {
    Serial.println("[ESP32S3-ERR] ESP-NOW initialization failed!");
  }

  // 2. Camera hardware
  Serial.println("[ESP32S3] Initializing Camera Hardware...");
  cameraInitialized = initCamera();

  // 3. Start HTTP Server once network stack is initialized
  if (cameraInitialized) {
    // Quick test grab to verify DMA pipeline
    camera_fb_t * test_fb = esp_camera_fb_get();
    if (test_fb) {
      Serial.printf("[ESP32S3] SENSOR SNAPSHOT OK! %u bytes, %dx%d\n", test_fb->len, test_fb->width, test_fb->height);
      esp_camera_fb_return(test_fb);
    } else {
      Serial.println("[ESP32S3] WARNING: Initial test snapshot returned NULL");
    }
    startCameraServer();
  }

  Serial.println("[ESP32S3] Desk Gateway Online. Sonar:41/42 | LEDs:1,2,3 | Buzzer:47");
}

void loop() {
  unsigned long now = millis();

  // 1. Maintain background Wi-Fi connection with auto-retry
  maintainWiFi();

  // 2. Process actuator commands from backend
  processIncomingCommands();

  // 3. Periodic Sensor & Telemetry (20 Hz / 50ms)
  if (now - lastStreamMillis >= STREAM_INTERVAL_MS) {
    lastStreamMillis = now;

    // Read distance at 10 Hz (100ms) to ensure lwIP WiFi stack and Camera DMA have 90%+ idle time
    static unsigned long lastDistSample = 0;
    static float cachedDist = 999.0f;
    if (now - lastDistSample >= 100) {
      lastDistSample = now;
      cachedDist = readDistanceCM();
    }
    float dist = cachedDist;
    bool esp12eLive = (now - lastEsp12eRx < 3000) && (lastEsp12eRx > 0);
    if (esp12eLive) {
      remotePitch = getEffectiveRemotePitch();
    }
    float chipTemp = temperatureRead();

    // Local Autonomous Safety Priority (Synced with Frontend & Calibration Tare):
    String activeStatus = "AMAN";
    if (millis() < calibrationGraceUntil) {
      activeStatus = "AMAN"; // 3-second grace period after calibration suppresses buzzer & alarms
    } else {
      if (isDistanceCalibrated && baseDistance > 0 && dist < 250.0f) {
        float deltaDist = abs(dist - baseDistance);
        if (deltaDist > 20.0f) {
          activeStatus = "BAHAYA";
        } else if (deltaDist > 10.0f) {
          activeStatus = "WASPADA";
        }
      } else {
        if (dist > 0 && dist < 25.0) {
          activeStatus = "BAHAYA"; // Immediate danger close (0 - 25cm)
        } else if (dist >= 25.0 && dist <= 45.0) {
          activeStatus = "WASPADA"; // Warning distance (25 - 45cm)
        }
      }

      if (esp12eLive && remotePitch > 25.0) {
        activeStatus = "BAHAYA"; // Immediate spine slouching (>25 deg)
      } else if (esp12eLive && remotePitch > 10.0 && activeStatus != "BAHAYA") {
        activeStatus = "WASPADA"; // Warning pitch (10 - 25 deg)
      } else if (activeStatus == "AMAN" && currentStatus != "" && currentStatus != "STANDBY") {
        activeStatus = currentStatus; // Sinergi status backend jika sensor lokal aman
      }
    }

    // Update physical LEDs (paused during manual test override)
    if (millis() > manualOverrideUntil) {
      updateActuators(activeStatus);
    }

    StaticJsonDocument<340> doc;
    doc["node"]          = "esp32s3";
    doc["role"]          = "desk_gateway";
    doc["distance"]      = serialized(String(dist, 1));
    if (esp12eLive) {
      doc["pitch"]       = serialized(String(remotePitch, 1));
      doc["raw_pitch"]   = serialized(String(rawRemotePitch, 1));
      doc["roll"]        = serialized(String(remoteRoll, 1));
    }
    doc["esp12e_online"] = esp12eLive;
    doc["status"]        = activeStatus;
    doc["soc_temp"]      = serialized(String(chipTemp, 1));
    doc["ai_fps"]        = 30.0;
    doc["cam_ok"]        = cameraInitialized;
    doc["cam_ip"]        = camIp;
    doc["ap_ip"]         = "192.168.4.1";
    doc["cam_stream"]    = wifiConnected ? ("http://" + camIp + ":81/stream") : "http://192.168.4.1:81/stream";
    doc["wifi"]          = wifiConnected ? "CONNECTED" : "CONNECTING";
    doc["ts"]            = now;

    serializeJson(doc, Serial);
    Serial.println();
  }

  // Yield to FreeRTOS scheduler so Camera DMA & HTTP server run smoothly
  vTaskDelay(pdMS_TO_TICKS(2));
}
