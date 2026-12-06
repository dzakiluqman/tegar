import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

/**
 * TEGAR IoT - k6 Load & Performance Benchmark Script
 * ==================================================
 * Digunakan secara identik pada branch `baseline` dan `optimized`
 * untuk mengukur: Avg Response Time, p95 Latency, Throughput (RPS), dan Error Rate.
 *
 * Cara Menjalankan:
 *   k6 run -e TARGET_URL=http://127.0.0.1:8000 benchmarks/k6-telemetry-load.js
 *
 * Simpan output JSON untuk laporan:
 *   k6 run -e TARGET_URL=http://127.0.0.1:8000 --summary-export=benchmarks/results-baseline.json benchmarks/k6-telemetry-load.js
 *   k6 run -e TARGET_URL=http://127.0.0.1:8000 --summary-export=benchmarks/results-optimized.json benchmarks/k6-telemetry-load.js
 */

const TARGET_URL = (__ENV.TARGET_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');
const TEST_USER_ID = __ENV.TEST_USER_ID || 'YOUR_TEST_USER_ID';
const TEST_SESSION_ID = __ENV.TEST_SESSION_ID || '00000000-0000-0000-0000-000000000000';
const ENABLE_WRITE_TEST = (__ENV.ENABLE_WRITE_TEST || 'true').toLowerCase() === 'true';

const errorRate = new Rate('tegar_error_rate');
const insightsDuration = new Trend('tegar_insights_duration_ms');
const devicesDuration = new Trend('tegar_devices_duration_ms');
const batchDuration = new Trend('tegar_batch_duration_ms');

export const options = {
  stages: [
    { duration: '10s', target: 20 }, // Warm-up & ramp-up ke 20 Virtual Users
    { duration: '30s', target: 50 }, // Beban puncak konstan 50 Virtual Users
    { duration: '10s', target: 0 },  // Ramp-down
  ],
  thresholds: {
    http_req_failed: ['rate<0.05'],
    http_req_duration: ['p(95)<500'],
  },
};

export default function () {
  const jsonHeaders = {
    headers: {
      'Content-Type': 'application/json',
      'Accept-Encoding': 'gzip, deflate',
    },
  };

  group('1. Health & Live Telemetry Read', () => {
    const resHealth = http.get(`${TARGET_URL}/api/health`, jsonHeaders);
    const okHealth = check(resHealth, {
      'GET /api/health status 200': (r) => r.status === 200,
    });
    errorRate.add(!okHealth);

    const resTelem = http.get(`${TARGET_URL}/api/telemetry`, jsonHeaders);
    const okTelem = check(resTelem, {
      'GET /api/telemetry status 200': (r) => r.status === 200,
    });
    errorRate.add(!okTelem);

    const resHist = http.get(`${TARGET_URL}/api/telemetry/history`, jsonHeaders);
    const okHist = check(resHist, {
      'GET /api/telemetry/history status 200': (r) => r.status === 200,
    });
    errorRate.add(!okHist);
  });

  group('2. Hardware Topology & ML Insights Read', () => {
    const resDevices = http.get(`${TARGET_URL}/api/devices`, jsonHeaders);
    devicesDuration.add(resDevices.timings.duration);
    const okDevices = check(resDevices, {
      'GET /api/devices status 200': (r) => r.status === 200,
    });
    errorRate.add(!okDevices);

    const insightsUrl =
      TEST_USER_ID && TEST_USER_ID !== 'YOUR_TEST_USER_ID'
        ? `${TARGET_URL}/api/insights/prediction?user_id=${encodeURIComponent(TEST_USER_ID)}`
        : `${TARGET_URL}/api/insights/prediction`;
    const resInsights = http.get(insightsUrl, jsonHeaders);
    insightsDuration.add(resInsights.timings.duration);
    const okInsights = check(resInsights, {
      'GET /api/insights/prediction status 200': (r) => r.status === 200,
    });
    errorRate.add(!okInsights);
  });

  if (ENABLE_WRITE_TEST) {
    group('3. Telemetry Batch Ingestion', () => {
      const payload = JSON.stringify({
        session_id: TEST_SESSION_ID,
        points: [
          { distance: 52.4, pitch: 6.2, postur_status: 'AMAN', ai_fps: 28.5 },
          { distance: 51.8, pitch: 6.8, postur_status: 'AMAN', ai_fps: 29.0 },
          { distance: 44.0, pitch: 12.1, postur_status: 'WASPADA', ai_fps: 28.0 },
        ],
      });

      const resBatch = http.post(`${TARGET_URL}/api/telemetry/log-batch`, payload, jsonHeaders);
      batchDuration.add(resBatch.timings.duration);
      const okBatch = check(resBatch, {
        'POST /api/telemetry/log-batch status 200': (r) => r.status === 200,
      });
      errorRate.add(!okBatch);
    });
  }

  sleep(0.3);
}
