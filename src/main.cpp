/*
  ESP32 -> DHT11 -> HTTP POST JSON -> Node/Express -> MongoDB
  Tác giả: bạn & ChatGPT
  Board: ESP32 Dev Module (Arduino)

  THƯ VIỆN CẦN:
  - ESP32 Arduino core (Boards Manager)
  - DHT sensor library (Adafruit) + Adafruit Unified Sensor (Library Manager)

  NHỚ SỬA:
    - WIFI_SSID, WIFI_PASS
    - API_HOST, API_PORT, API_PATH
    - API_KEY (trùng .env bên server)
    - DHTPIN / DHTTYPE (nếu dùng DHT22 thì đổi DHTTYPE)
*/

#include <WiFi.h>
#include <HTTPClient.h>
#include "DHT.h"

// =================== CẤU HÌNH NGƯỜI DÙNG ===================
#define WIFI_SSID   "P4"          // <-- sửa
#define WIFI_PASS   "p45024ltm"      // <-- sửa

// Máy Windows chạy API: ipconfig cho thấy IPv4 = 192.168.1.20
#define API_HOST    "192.168.1.20"       // <-- sửa nếu khác
#define API_PORT    3000
#define API_PATH    "/api/dht"          // POST endpoint
#define API_KEY     "supersecretkey123" // <-- trùng với .env bên server
#define DEVICE_ID   "esp32-lab"         // định danh thiết bị

// Cảm biến
#define DHTPIN 4          // GPIO đọc DHT (ví dụ GPIO4)
#define DHTTYPE DHT11     // DHT11 (đổi thành DHT22 nếu cần)

// Chu kỳ gửi
const unsigned long SEND_INTERVAL_MS = 10000; // 10s
// =================== HẾT PHẦN CẤU HÌNH =====================

DHT dht(DHTPIN, DHTTYPE);
unsigned long lastSend = 0;

// Kết nối WiFi với timeout & tự restart nếu fail
void connectWiFi() {
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  Serial.print("Connecting WiFi");
  unsigned long t0 = millis();
  while (WiFi.status() != WL_CONNECTED) {
    Serial.print(".");
    delay(500);
    if (millis() - t0 > 20000) { // 20s timeout
      Serial.println("\nWiFi connect timeout. Restarting...");
      ESP.restart();
    }
  }
  Serial.print("\nWiFi connected: ");
  Serial.println(WiFi.localIP());
}

// Gửi 1 mẫu đọc (h, t) lên API. Trả true nếu thành công (2xx)
bool postReading(float h, float t) {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("WiFi lost, reconnecting...");
    connectWiFi();
  }

  // Tạo URL: http://<host>:<port>/api/dht
  String url = String("http://") + API_HOST + ":" + String(API_PORT) + String(API_PATH);
  Serial.print("POST ");
  Serial.println(url);

  // Tạo JSON thủ công để tránh phụ thuộc ArduinoJson
  // {"deviceId":"...","model":"DHT11","humidity":H,"temperature":T}
  String payload = "{";
  payload += "\"deviceId\":\"" + String(DEVICE_ID) + "\",";
  payload += "\"model\":\"" + String((DHTTYPE == DHT11) ? "DHT11" : "DHTxx") + "\",";
  payload += "\"humidity\":" + String(h, 2) + ",";
  payload += "\"temperature\":" + String(t, 2);
  payload += "}";

  WiFiClient client;        // HTTP không TLS
  HTTPClient http;
  http.setConnectTimeout(5000); // 5s
  if (!http.begin(client, url)) {
    Serial.println("HTTP begin() failed");
    return false;
  }
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-API-KEY", API_KEY);

  int code = http.POST((uint8_t*)payload.c_str(), payload.length());
  Serial.printf("HTTP status: %d\n", code);
  if (code > 0) {
    String resp = http.getString();
    Serial.println(resp);
  } else {
    Serial.printf("HTTP error: %s\n", http.errorToString(code).c_str());
  }
  http.end();

  return (code >= 200 && code < 300);
}

void setup() {
  Serial.begin(115200);
  delay(500);

  connectWiFi();

  dht.begin();
  Serial.println("ESP32 DHT -> Mongo via HTTP ready");
}

void loop() {
  unsigned long now = millis();
  if (now - lastSend >= SEND_INTERVAL_MS) {
    lastSend = now;

    // Đọc cảm biến
    float h = dht.readHumidity();
    float t = dht.readTemperature(); // Celsius

    if (isnan(h) || isnan(t)) {
      Serial.println("Failed to read from DHT! (NaN) Check wiring or pull-up resistor.");
      return;
    }

    Serial.printf("DHT -> H: %.2f %%  T: %.2f C\n", h, t);

    // Gửi về API
    if (!postReading(h, t)) {
      Serial.println("Send failed, will retry next interval.");
    }
  }
}
