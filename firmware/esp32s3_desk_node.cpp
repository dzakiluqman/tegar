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
#include <esp_now.h>
#include "esp_camera.h"
#include "esp_http_server.h"
#include <ArduinoJson.h>
#include "soc/soc.h"
#include "soc/rtc_cntl_reg.h"

// ============================================================================
// ESP-NOW Wearable Node Ingestion Struct & State
// ============================================================================
typedef struct __attribute__((packed)) {
  float pitch;
  float roll;
  uint32_t ts;
} EspNowSpinePacket;

volatile float remotePitch = 0.0;
volatile float remoteRoll = 0.0;
volatile unsigned long lastEsp12eRx = 0;
volatile bool esp12eOnline = false;

#if defined(ESP_ARDUINO_VERSION_MAJOR) && (ESP_ARDUINO_VERSION_MAJOR >= 3)
void onEspNowRecv(const esp_now_recv_info_t *recv_info, const uint8_t *incomingData, int len) {
#else
void onEspNowRecv(const uint8_t *mac, const uint8_t *incomingData, int len) {
#endif
  if (len == sizeof(EspNowSpinePacket)) {
    EspNowSpinePacket pkt;
    memcpy(&pkt, incomingData, sizeof(pkt));
    remotePitch = pkt.pitch;
    remoteRoll = pkt.roll;
    lastEsp12eRx = millis();
    esp12eOnline = true;
  }
}

// ============================================================================
// Wi-Fi Configuration
// ============================================================================
const char* WIFI_SSID = "DESKTOP-RNLHTQJ 1120";
const char* WIFI_PASS = "5Y3:m449";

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

const int PIN_LED_RED = 1;
const int PIN_LED_YEL = 2;
const int PIN_LED_GRN = 3;
const int PIN_BUZZER  = 47;

#define BUZZ_ON  HIGH
#define BUZZ_OFF LOW

const unsigned long STREAM_INTERVAL_MS = 50;  // 20 Hz serial telemetry
const unsigned long BUZZ_PULSE_MS      = 150; // Beep pulse for WASPADA

unsigned long lastStreamMillis = 0;
unsigned long lastBuzzToggle   = 0;
bool buzzToggleState = false;

// Ultrasonic distance filter
float filteredDistance = 50.0;
int timeoutCount = 0;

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
    vTaskDelay(pdMS_TO_TICKS(1));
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
  config.send_wait_timeout = 4;
  config.recv_wait_timeout = 4;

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
  config.jpeg_quality = 12;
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
    s->set_vflip(s, 1);   // 1 = Flip vertical (fixes upside-down orientation for OV5640!)
    s->set_hmirror(s, 1); // 1 = Mirror horizontal (natural orientation)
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

  long duration = pulseIn(PIN_ECHO, HIGH, 12000); // 12ms timeout (~200cm max, prevents CPU starvation)
  if (duration <= 0) {
    timeoutCount++;
    return (timeoutCount < 2) ? filteredDistance : 999.0;
  }

  timeoutCount = 0;
  float d = duration * 0.0343 / 2.0;

  if (d >= 2.0 && d <= 250.0) {
    // Instant snap for rapid movements to eliminate all lag
    if (abs(d - filteredDistance) > 8.0) {
      filteredDistance = d;
    } else {
      filteredDistance = (filteredDistance * 0.7) + (d * 0.3);
    }
  }
  return filteredDistance;
}

void updateActuators(const String &status) {
  unsigned long now = millis();

  if (status == "BAHAYA" || status == "DANGER") {
    digitalWrite(PIN_LED_RED, HIGH);
    digitalWrite(PIN_LED_YEL, LOW);
    digitalWrite(PIN_LED_GRN, LOW);
    digitalWrite(PIN_BUZZER,  BUZZ_ON);

  } else if (status == "WASPADA" || status == "WARNING") {
    digitalWrite(PIN_LED_RED, LOW);
    digitalWrite(PIN_LED_YEL, HIGH);
    digitalWrite(PIN_LED_GRN, LOW);

    if (now - lastBuzzToggle >= BUZZ_PULSE_MS) {
      lastBuzzToggle = now;
      buzzToggleState = !buzzToggleState;
      digitalWrite(PIN_BUZZER, buzzToggleState ? BUZZ_ON : BUZZ_OFF);
    }

  } else if (status == "AMAN" || status == "SAFE") {
    digitalWrite(PIN_LED_RED, LOW);
    digitalWrite(PIN_LED_YEL, LOW);
    digitalWrite(PIN_LED_GRN, HIGH);
    digitalWrite(PIN_BUZZER,  BUZZ_OFF);

  } else {
    // STANDBY
    digitalWrite(PIN_LED_RED, LOW);
    digitalWrite(PIN_LED_YEL, LOW);
    digitalWrite(PIN_LED_GRN, LOW);
    digitalWrite(PIN_BUZZER,  BUZZ_OFF);
  }
}

static String cmdBuffer = "";

void runActuatorDiagnostic() {
  Serial.println("[ESP32S3] *** DIAGNOSTIC: Testing Actuators ***");
  digitalWrite(PIN_LED_RED, HIGH);
  delay(150);
  digitalWrite(PIN_LED_RED, LOW);
  digitalWrite(PIN_LED_YEL, HIGH);
  delay(150);
  digitalWrite(PIN_LED_YEL, LOW);
  digitalWrite(PIN_LED_GRN, HIGH);
  delay(150);
  digitalWrite(PIN_LED_GRN, LOW);
  digitalWrite(PIN_BUZZER, BUZZ_ON);
  delay(100);
  digitalWrite(PIN_BUZZER, BUZZ_OFF);
  Serial.println("[ESP32S3] *** DIAGNOSTIC: Actuator Test Completed ***");
}

void processIncomingCommands() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      cmdBuffer.trim();
      if (cmdBuffer.startsWith("STATUS:")) {
        currentStatus = cmdBuffer.substring(7);
        currentStatus.toUpperCase();
      } else if (cmdBuffer.equalsIgnoreCase("CMD:TEST_ACTUATORS") || cmdBuffer.equalsIgnoreCase("CMD:TEST")) {
        runActuatorDiagnostic();
      } else if (cmdBuffer.startsWith("CMD:")) {
        int eqIdx = cmdBuffer.indexOf('=');
        if (eqIdx != -1) {
          String key = cmdBuffer.substring(4, eqIdx);
          String val = cmdBuffer.substring(eqIdx + 1);
          if (key.equalsIgnoreCase("STATUS")) {
            currentStatus = val;
            currentStatus.toUpperCase();
          } else if (key.equalsIgnoreCase("BUZZER")) {
            digitalWrite(PIN_BUZZER, val.equalsIgnoreCase("ON") ? BUZZ_ON : BUZZ_OFF);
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
        Serial.printf("\n[ESP32S3] WiFi Connected to Hotspot! IP: %s\n", camIp.c_str());
      }
    } else {
      if (wifiConnected) {
        wifiConnected = false;
        camIp = "";
        Serial.println("[ESP32S3] WiFi disconnected from Hotspot.");
      }
      // Auto-reconnect every 5 seconds until connected!
      if (now - lastReconnectAttempt >= 5000) {
        lastReconnectAttempt = now;
        Serial.printf("[ESP32S3] Auto-reconnecting WiFi to '%s'...\n", WIFI_SSID);
        WiFi.disconnect();
        WiFi.begin(WIFI_SSID, WIFI_PASS);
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

  // Actuator Pins (Tri-Color LEDs: GPIO 1, 2, 3 | Active Buzzer: GPIO 47)
  pinMode(PIN_LED_RED, OUTPUT);
  pinMode(PIN_LED_YEL, OUTPUT);
  pinMode(PIN_LED_GRN, OUTPUT);
  pinMode(PIN_BUZZER,  OUTPUT);

  // Power-On Self-Test (POST): Visual & Audio Confirmation
  digitalWrite(PIN_LED_RED, HIGH);
  delay(120);
  digitalWrite(PIN_LED_RED, LOW);
  digitalWrite(PIN_LED_YEL, HIGH);
  delay(120);
  digitalWrite(PIN_LED_YEL, LOW);
  digitalWrite(PIN_LED_GRN, HIGH);
  delay(120);
  digitalWrite(PIN_LED_GRN, LOW);
  digitalWrite(PIN_BUZZER,  BUZZ_ON);
  delay(80);
  digitalWrite(PIN_BUZZER,  BUZZ_OFF);

  // 2. Wi-Fi Configuration with Inrush Current Limiting
  Serial.printf("[ESP32S3] Starting SoftAP '%s' and connecting to '%s'...\n", AP_SSID, WIFI_SSID);
  WiFi.persistent(false);
  WiFi.mode(WIFI_AP_STA);

  // Crucial: Set TX power immediately AFTER Wi-Fi mode initialization to 11 dBm (cuts peak current from 450mA to ~160mA)
  WiFi.setTxPower(WIFI_POWER_11dBm);
  // Re-assert BOD disable in case Wi-Fi HAL driver re-enabled it
  WRITE_PERI_REG(RTC_CNTL_BROWN_OUT_REG, 0);

  delay(150);
  bool apStarted = WiFi.softAP(AP_SSID, AP_PASS, 1, 0, 4);
  Serial.printf("[ESP32S3] SoftAP started: %s, AP IP: %s\n", apStarted ? "YES" : "NO", WiFi.softAPIP().toString().c_str());

  delay(150);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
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

    // Read distance only at the telemetry rate (prevents CPU starvation from pulseIn)
    float dist = readDistanceCM();
    bool esp12eLive = (now - lastEsp12eRx < 3000) && (lastEsp12eRx > 0);
    float chipTemp = temperatureRead();

    // Autonomous Local Actuator Logic:
    // If backend has not sent status or status is STANDBY, calculate status directly from distance & remote pitch!
    String activeStatus = currentStatus;
    if (activeStatus == "STANDBY" || activeStatus == "") {
      if ((dist > 0 && dist < 15.0) || (esp12eLive && remotePitch > 25.0)) {
        activeStatus = "BAHAYA";
      } else if ((dist >= 15.0 && dist <= 45.0) || (esp12eLive && remotePitch > 10.0)) {
        activeStatus = "WASPADA";
      } else if (dist > 45.0 || dist == 999.0) {
        activeStatus = "AMAN";
      }
    }

    // Update physical LEDs & Buzzer
    updateActuators(activeStatus);

    StaticJsonDocument<340> doc;
    doc["node"]          = "esp32s3";
    doc["role"]          = "desk_gateway";
    doc["distance"]      = serialized(String(dist, 1));
    if (esp12eLive) {
      doc["pitch"]       = serialized(String(remotePitch, 1));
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
