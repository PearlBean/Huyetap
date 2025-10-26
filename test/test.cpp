#include <Arduino.h>
#include <WiFi.h>
#include <PubSubClient.h>
#include <DHT.h>

// ================== USER CONFIG ==================
#define WIFI_SSID        "P4"
#define WIFI_PASS        "p45024ltm"

// Cách 1: Broker riêng của bạn trên shiftr
//  - host dạng: "your-instance.cloud.shiftr.io"
//  - user/pass là cặp credentials của instance
#define MQTT_HOST        "tecute123.cloud.shiftr.io"
#define MQTT_PORT        1883              // 1883 (TCP) | 8883 (TLS, xem phần dưới)
#define MQTT_USER        "tecute123"
#define MQTT_PASS        "Q4c7odRocUcSNXlK"

// (Tuỳ chọn) Test nhanh bằng broker public:
//  #define MQTT_HOST      "public.cloud.shiftr.io"
//  #define MQTT_USER      "public"
//  #define MQTT_PASS      "public"

// Chân DHT11 & loại DHT
#define DHT_PIN          4
#define DHT_TYPE         DHT11

// Chu kỳ publish
#define PUBLISH_INTERVAL_MS 10000UL  // 10s

// Base topic theo thiết bị
String deviceId = "esp32-dht11";
String baseTopic = "sensors/" + deviceId;      // ví dụ: sensors/esp32-dht11
// =================================================

DHT dht(DHT_PIN, DHT_TYPE);
WiFiClient wifiClient;           // TCP thường
PubSubClient mqtt(wifiClient);

unsigned long lastPub = 0;

// Kết nối WiFi
void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.printf("Connecting WiFi SSID: %s\n", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  uint8_t tries = 0;
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
    if (++tries >= 60) break; // ~30s
  }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("WiFi connected. IP: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("WiFi connect FAILED");
  }
}

// Callback khi nhận message (nếu có subscribe)
void onMqttMessage(char* topic, byte* payload, unsigned int len) {
  Serial.print("[MQTT] Message on ");
  Serial.print(topic);
  Serial.print(": ");
  for (unsigned int i = 0; i < len; i++) Serial.print((char)payload[i]);
  Serial.println();
}

// Kết nối MQTT
void connectMQTT() {
  if (mqtt.connected()) return;

  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMqttMessage);

  // Last Will & Testament
  String willTopic = baseTopic + "/status";
  const char* willPayload = "offline";
  bool willRetain = true;
  int willQos = 0;

  Serial.printf("[MQTT] Connecting to %s ...\n", MQTT_HOST);
  // clientId nên duy nhất
  String clientId = deviceId + "-" + String((uint32_t)ESP.getEfuseMac(), HEX);

  if (mqtt.connect(clientId.c_str(), MQTT_USER, MQTT_PASS,
                   willTopic.c_str(), willQos, willRetain, willPayload)) {
    Serial.println("[MQTT] Connected");

    // Announce online
    mqtt.publish(willTopic.c_str(), "online", true);

    // (Tuỳ chọn) subscribe lệnh điều khiển/b cấu hình
    // String cmdTopic = baseTopic + "/cmd/#";
    // mqtt.subscribe(cmdTopic.c_str(), 0);
  } else {
    Serial.printf("[MQTT] Connect failed, rc=%d\n", mqtt.state());
  }
}

void publishDHT() {
  float h = dht.readHumidity();
  float t = dht.readTemperature();      // °C
  float hi = NAN;

  // DHT11 có thể trả NaN khi đọc lỗi
  if (isnan(h) || isnan(t)) {
    Serial.println("[DHT] Read failed (NaN). Skipping publish.");
    return;
  }

  // Heat Index (°C) – công thức của Adafruit DHT lib
  hi = dht.computeHeatIndex(t, h, false);

  // JSON payload
  char payload[128];
  // ví dụ: {"temp":27.3,"humi":72.5,"heatIndex":28.1,"rssi":-55}
  snprintf(payload, sizeof(payload),
           "{\"temp\":%.2f,\"humi\":%.2f,\"heatIndex\":%.2f,\"rssi\":%d}",
           t, h, hi, WiFi.RSSI());

  String topic = baseTopic + "/state";
  bool ok = mqtt.publish(topic.c_str(), payload, true); // retain = true
  Serial.printf("[MQTT] Publish %s => %s (%s)\n",
                topic.c_str(), payload, ok ? "OK" : "FAIL");

  // (Tuỳ chọn) publish từng giá trị lẻ
  // char buf[16];
  // dtostrf(t, 0, 2, buf); mqtt.publish((baseTopic + "/temp").c_str(), buf, true);
  // dtostrf(h, 0, 2, buf); mqtt.publish((baseTopic + "/humi").c_str(), buf, true);
  // dtostrf(hi,0, 2, buf); mqtt.publish((baseTopic + "/heatIndex").c_str(), buf, true);
}

void setup() {
  Serial.begin(115200);
  delay(100);
  Serial.println("\n== ESP32 DHT11 -> MQTT (shiftr.io) ==");

  dht.begin();
  connectWiFi();
  connectMQTT();

  // Online ngay lần đầu
  if (mqtt.connected()) {
    mqtt.publish((baseTopic + "/status").c_str(), "online", true);
  }
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) connectWiFi();
  if (!mqtt.connected()) connectMQTT();
  mqtt.loop();

  unsigned long now = millis();
  if (now - lastPub >= PUBLISH_INTERVAL_MS) {
    lastPub = now;
    publishDHT();
  }
}
