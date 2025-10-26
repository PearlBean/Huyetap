import 'dotenv/config';
import express from 'express';
import { MongoClient } from 'mongodb';
import morgan from 'morgan';
import cors from 'cors';
import Joi from 'joi';

const {
  PORT = 3000,
  MONGODB_URI,
  MONGODB_DB = 'sensordb',
  API_KEY,
  CORS_ORIGIN = '*',
} = process.env;

if (!MONGODB_URI) throw new Error('Missing MONGODB_URI');
if (!API_KEY) throw new Error('Missing API_KEY');

const app = express();
app.use(cors({ origin: CORS_ORIGIN }));
app.use(morgan('dev'));
app.use(express.json());

const client = new MongoClient(MONGODB_URI);
await client.connect();
const db = client.db(MONGODB_DB);
const readings = db.collection('dht_readings');

// Index gợi ý để truy vấn nhanh
await readings.createIndex({ deviceId: 1, ts: -1 });

const payloadSchema = Joi.object({
  deviceId: Joi.string().max(64).required(),
  model: Joi.string().valid('DHT11', 'DHT22', 'AM2302').default('DHT11'),
  humidity: Joi.number().min(0).max(100).required(),
  temperature: Joi.number().min(-40).max(125).required(),
  ts: Joi.date().iso().optional() // ESP32 có thể gửi, nếu không server sẽ set
});

function checkApiKey(req, res, next) {
  const key = req.header('X-API-KEY');
  if (!key || key !== API_KEY) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  next();
}

app.get('/health', (req, res) => res.json({ ok: true }));

app.post('/api/dht', checkApiKey, async (req, res) => {
  const { error, value } = payloadSchema.validate(req.body, { convert: true });
  if (error) return res.status(400).json({ error: error.message });

  const doc = {
    ...value,
    ts: value.ts ? new Date(value.ts) : new Date(),
    ip: req.ip,
  };

  const result = await readings.insertOne(doc);
  res.json({ insertedId: result.insertedId, ok: true });
});

app.get('/api/dht', checkApiKey, async (req, res) => {
  const { deviceId, limit = 50 } = req.query;
  const q = deviceId ? { deviceId } : {};
  const items = await readings.find(q).sort({ ts: -1 }).limit(Number(limit)).toArray();
  res.json(items);
});
app.get('/api/devices', checkApiKey, async (req, res) => {
  const ids = await readings.distinct('deviceId');
  res.json(ids.sort());
});
// GET /api/dht/series?deviceId=esp32-lab&minutes=1440&limit=2000&downsample=2
app.get('/api/dht/series', checkApiKey, async (req, res) => {
  const {
    deviceId,
    minutes = 1440,        // mặc định 24h
    limit = 2000,          // tối đa bản ghi trả về
    downsample = 1         // lấy 1 bản ghi mỗi N để nhẹ hơn
  } = req.query;

  const now = new Date();
  const from = new Date(now.getTime() - Number(minutes) * 60 * 1000);

  const q = { ts: { $gte: from } };
  if (deviceId) q.deviceId = deviceId;

  const cursor = readings.find(q)
    .project({ _id: 0, ts: 1, temperature: 1, humidity: 1, deviceId: 1 })
    .sort({ ts: 1 })                // trả về tăng dần
    .limit(Number(limit));

  const docs = await cursor.toArray();

  // Downsample đơn giản: giữ mỗi N điểm
  const step = Math.max(1, Number(downsample));
  const filt = docs.filter((_, i) => i % step === 0);

  const labels = filt.map(d => d.ts.toISOString());
  const temps  = filt.map(d => d.temperature);
  const hums   = filt.map(d => d.humidity);

  res.json({
    deviceId: deviceId || null,
    from,
    to: now,
    count: filt.length,
    labels,
    temperature: temps,
    humidity: hums
  });
});

import path from "path";
import { fileURLToPath } from "url";
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Serve frontend
app.use('/', express.static(path.join(__dirname, 'FE')));




app.listen(PORT, () => {
  console.log(`DHT API running on http://0.0.0.0:${PORT}`);
});
