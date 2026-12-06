import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

// Check whether live Supabase credentials are validly provided
export const isSupabaseConfigured = () => {
  return (
    typeof supabaseUrl === 'string' &&
    supabaseUrl.startsWith('https://') &&
    !supabaseUrl.includes('placeholder') &&
    !supabaseUrl.includes('your-project-id') &&
    typeof supabaseAnonKey === 'string' &&
    supabaseAnonKey.length > 20 &&
    !supabaseAnonKey.includes('placeholder')
  );
};

// Local storage keys for resilient offline queuing
const OFFLINE_TELEMETRY_QUEUE_KEY = 'tegar_offline_telemetry_queue';
const OFFLINE_AUDIT_QUEUE_KEY = 'tegar_offline_audit_queue';

// Detect whether local Python FastAPI gateway is reachable in current origin
const BACKEND_BASE_URL = (import.meta.env.VITE_BACKEND_URL || '').replace(/\/$/, '');
export function isLocalBackendAvailable() {
  if (BACKEND_BASE_URL) return true;
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1';
}
export function getBackendBaseUrl() {
  return BACKEND_BASE_URL || 'http://127.0.0.1:8000';
}

// In-memory TTL cache & write-deduplication state to minimize Supabase round-trips
const READ_CACHE_TTL_MS = 15000;
const readCache = new Map();
let lastFlushedTelemetry = null; // { sessionId, distance, pitch, status, flushedAt }
const TELEMETRY_HEARTBEAT_MS = 15000;
const DIST_DELTA_THRESHOLD = 1.0;
const PITCH_DELTA_THRESHOLD = 0.8;

// Instantiate live Supabase client
let clientInstance = null;
if (isSupabaseConfigured()) {
  try {
    clientInstance = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
    console.info('⚡ [TEGAR] Supabase live client connected.');
  } catch (err) {
    console.warn('⚠️ [TEGAR] Failed to initialize live Supabase client:', err);
  }
}

export const supabase = clientInstance;

import { computeHourlyFatigueForecast, getWIBHour } from './mlPredictor';

// =========================================================================
// Timezone Standardization: Official Western Indonesia Time (WIB / UTC+7)
// =========================================================================

/**
 * Generates an ISO 8601 string explicitly with +07:00 offset (WIB).
 * Example: "2026-11-10T17:55:00.123+07:00"
 */
export function getWIBTimestamp(date = new Date()) {
  const utcMs = date.getTime() + (date.getTimezoneOffset() * 60000);
  const wibMs = utcMs + (7 * 3600000);
  const wibDate = new Date(wibMs);
  const pad = (n) => String(n).padStart(2, '0');
  const padMs = (n) => String(n).padStart(3, '0');
  return `${wibDate.getFullYear()}-${pad(wibDate.getMonth() + 1)}-${pad(wibDate.getDate())}T${pad(wibDate.getHours())}:${pad(wibDate.getMinutes())}:${pad(wibDate.getSeconds())}.${padMs(wibDate.getMilliseconds())}+07:00`;
}

/**
 * Returns date in YYYY-MM-DD format based on WIB
 */
export function getWIBDateString(date = new Date()) {
  const utcMs = date.getTime() + (date.getTimezoneOffset() * 60000);
  const wibMs = utcMs + (7 * 3600000);
  const wibDate = new Date(wibMs);
  const pad = (n) => String(n).padStart(2, '0');
  return `${wibDate.getFullYear()}-${pad(wibDate.getMonth() + 1)}-${pad(wibDate.getDate())}`;
}

export { getWIBHour };

// =========================================================================
// 1. User Profiles (`public.profiles`)
// =========================================================================

export async function syncUserProfile(user, additionalData = {}) {
  if (!user || !user.id || !supabase) return null;
  const fullName =
    additionalData.full_name ||
    user.user_metadata?.full_name ||
    user.email?.split('@')[0] ||
    'Operator';

  try {
    const { data, error } = await supabase.from('profiles').upsert(
      {
        id: user.id,
        email: user.email,
        full_name: fullName,
        updated_at: getWIBTimestamp(),
      },
      { onConflict: 'id' }
    );

    if (error) console.warn('profiles upsert note:', error.message);
    return data;
  } catch (err) {
    console.warn('Error during syncUserProfile:', err);
    return null;
  }
}

// =========================================================================
// 2. Hardware Devices (`public.devices`)
// =========================================================================

export async function getOrCreateUserDevice(userId, deviceDetails = {}) {
  if (!userId || !supabase) return null;
  const devName = deviceDetails.name || deviceDetails.device_name || 'NodeMCU ESP8266';

  try {
    // 1. Check existing device
    const { data: existing } = await supabase
      .from('devices')
      .select('*')
      .eq('user_id', userId)
      .limit(1);

    if (existing && existing.length > 0) {
      return existing[0];
    }

    // 2. Insert new device
    const { data: inserted, error } = await supabase
      .from('devices')
      .insert({
        user_id: userId,
        device_name: devName,
        is_active: true,
      })
      .select()
      .single();

    if (error) {
      console.warn('devices insert note:', error.message);
      return null;
    }
    return inserted;
  } catch (err) {
    console.warn('Error in getOrCreateUserDevice:', err);
    return null;
  }
}

export async function syncDeviceToSupabase(userId, deviceDetails = {}) {
  if (!userId || !supabase) return null;
  const devName = deviceDetails.name || deviceDetails.device_name || 'ESP32-S3-WROOM-1';
  try {
    const { data: existing } = await supabase
      .from('devices')
      .select('id')
      .eq('user_id', userId)
      .limit(1);

    if (existing && existing.length > 0) {
      const { data, error } = await supabase
        .from('devices')
        .update({
          device_name: devName,
          is_active: deviceDetails.status !== 'Standby',
        })
        .eq('id', existing[0].id);
      return data;
    }

    const { data, error } = await supabase.from('devices').insert({
      user_id: userId,
      device_name: devName,
      is_active: deviceDetails.status !== 'Standby',
    });
    return data;
  } catch (err) {
    console.warn('syncDeviceToSupabase note:', err);
    return null;
  }
}

export async function saveCalibrationOffset(userId, calibrationData = {}) {
  if (!calibrationData) return null;
  try {
    localStorage.setItem(
      `tegar_calibration_${userId || 'default'}`,
      JSON.stringify(calibrationData)
    );
    return true;
  } catch (err) {
    console.warn('saveCalibrationOffset note:', err);
    return false;
  }
}

// =========================================================================
// 3. Monitoring Sessions (`public.sessions`)
// =========================================================================

export async function createMonitoringSession(userId, deviceId = null) {
  if (!userId || !supabase) return null;
  try {
    const { data, error } = await supabase
      .from('sessions')
      .insert({
        user_id: userId,
        device_id: deviceId,
        start_time: getWIBTimestamp(),
        status: 'ACTIVE',
        compliance_rate: 100.0,
      })
      .select()
      .single();

    if (error) {
      console.warn('createMonitoringSession note:', error.message);
      // Fallback: Notify local backend only when running locally or explicitly configured
      if (isLocalBackendAvailable()) {
        try {
          const res = await fetch(`${getBackendBaseUrl()}/api/sessions/start`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ user_id: userId }),
          });
          if (res.ok) {
            const bData = await res.json();
            return { id: bData.session_id, user_id: userId, status: 'ACTIVE' };
          }
        } catch {}
      }
      return null;
    }

    // Note: Active session binding to backend WebSocket is handled via { action: 'set_session' }
    // in TelemetryDashboard to avoid creating a duplicate row via /api/sessions/start.
    return data;
  } catch (err) {
    console.warn('Error in createMonitoringSession:', err);
    return null;
  }
}

export async function closeMonitoringSession(
  sessionId,
  durationSeconds = 0,
  complianceRate = 100.0,
  status = 'COMPLETED'
) {
  if (!sessionId) return null;
  const payload = {
    end_time: getWIBTimestamp(),
    total_duration_seconds: Math.max(0, Math.round(durationSeconds)),
    compliance_rate: Math.min(100, Math.max(0, Number(complianceRate.toFixed(2)))),
    status: status || 'COMPLETED',
  };

  // Try via frontend Supabase client
  if (supabase) {
    try {
      await supabase.from('sessions').update(payload).eq('id', sessionId);
    } catch (err) {
      console.warn('closeMonitoringSession supabase direct update note:', err);
    }
  }

  // Also notify local backend API (only when local/configured) to synchronize server state
  if (isLocalBackendAvailable()) {
    try {
      await fetch(`${getBackendBaseUrl()}/api/sessions/close`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: sessionId,
          total_duration_seconds: payload.total_duration_seconds,
          compliance_rate: payload.compliance_rate,
          status: payload.status,
        }),
        keepalive: true, // Enables delivery even during page unload
      });
    } catch {}
  }

  return payload;
}

// =========================================================================
// 4. Telemetry Logs Batching & Offline Resilience (`public.telemetry_logs`)
// =========================================================================

function getOfflineTelemetryQueue() {
  try {
    const raw = localStorage.getItem(OFFLINE_TELEMETRY_QUEUE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveOfflineTelemetryQueue(queue) {
  try {
    // Keep at most 500 items in offline buffer to preserve localStorage
    const trimmed = queue.slice(-500);
    localStorage.setItem(OFFLINE_TELEMETRY_QUEUE_KEY, JSON.stringify(trimmed));
  } catch {}
}

export async function insertTelemetryLogsBatch(sessionId, points) {
  if (!sessionId || !Array.isArray(points) || points.length === 0) return false;

  const validPoints = points
    .filter((p) => p && p.distance !== null && p.distance !== undefined && p.pitch !== null && p.pitch !== undefined)
    .map((p) => ({
      session_id: sessionId,
      distance: Number(Number(p.distance).toFixed(2)),
      pitch: Number(Number(p.pitch).toFixed(2)),
      postur_status: p.postur_status || p.status || 'AMAN',
      ai_fps: Number(Number(p.ai_fps || 0.0).toFixed(1)),
      created_at: p.created_at || getWIBTimestamp(),
    }));

  if (validPoints.length === 0) return true;

  // Downsample/Average window into 1 summary record to prevent database flooding
  let recordsToInsert = validPoints;
  if (validPoints.length > 1) {
    const sumDist = validPoints.reduce((acc, p) => acc + p.distance, 0);
    const sumPitch = validPoints.reduce((acc, p) => acc + p.pitch, 0);
    const sumFps = validPoints.reduce((acc, p) => acc + p.ai_fps, 0);
    let dominantStatus = 'AMAN';
    if (validPoints.some((p) => p.postur_status === 'BAHAYA' || p.status === 'BAHAYA')) {
      dominantStatus = 'BAHAYA';
    } else if (validPoints.some((p) => p.postur_status === 'WASPADA' || p.status === 'WASPADA')) {
      dominantStatus = 'WASPADA';
    }

    recordsToInsert = [{
      session_id: sessionId,
      distance: Number((sumDist / validPoints.length).toFixed(1)),
      pitch: Number((sumPitch / validPoints.length).toFixed(1)),
      postur_status: dominantStatus,
      ai_fps: Number((sumFps / validPoints.length).toFixed(1)),
      created_at: validPoints[validPoints.length - 1].created_at || getWIBTimestamp(),
    }];
  }

  // Skip redundant writes if posture & sensor values are steady within heartbeat window
  const candidate = recordsToInsert[0];
  const nowMs = Date.now();
  if (
    lastFlushedTelemetry &&
    lastFlushedTelemetry.sessionId === sessionId &&
    lastFlushedTelemetry.status === candidate.postur_status &&
    Math.abs(lastFlushedTelemetry.distance - candidate.distance) < DIST_DELTA_THRESHOLD &&
    Math.abs(lastFlushedTelemetry.pitch - candidate.pitch) < PITCH_DELTA_THRESHOLD &&
    nowMs - lastFlushedTelemetry.flushedAt < TELEMETRY_HEARTBEAT_MS
  ) {
    return true;
  }

  // 1. Try writing via Supabase directly
  let success = false;
  if (supabase && navigator.onLine) {
    try {
      const { error } = await supabase.from('telemetry_logs').insert(recordsToInsert);
      if (!error) {
        success = true;
      } else {
        console.warn('Supabase telemetry_logs insert error:', error.message);
      }
    } catch {
      success = false;
    }
  }

  // 2. If direct Supabase failed or offline, try local backend gateway batch proxy
  if (!success && isLocalBackendAvailable()) {
    try {
      const res = await fetch(`${getBackendBaseUrl()}/api/telemetry/log-batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: sessionId, points: recordsToInsert }),
      });
      if (res.ok) success = true;
    } catch {}
  }

  if (success) {
    lastFlushedTelemetry = {
      sessionId,
      distance: candidate.distance,
      pitch: candidate.pitch,
      status: candidate.postur_status,
      flushedAt: nowMs,
    };
  }

  // 3. Offline Resilience: Store to local queue for automatic background retry
  if (!success) {
    const queue = getOfflineTelemetryQueue();
    queue.push(...validPoints);
    saveOfflineTelemetryQueue(queue);
    console.info(`📦 [OFFLINE] Queued ${validPoints.length} telemetry points locally for sync.`);
  }

  return success;
}

// =========================================================================
// 5. Posture Audit Logs (`public.posture_audit_logs`)
// =========================================================================

function getOfflineAuditQueue() {
  try {
    const raw = localStorage.getItem(OFFLINE_AUDIT_QUEUE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveOfflineAuditQueue(queue) {
  try {
    const trimmed = queue.slice(-100);
    localStorage.setItem(OFFLINE_AUDIT_QUEUE_KEY, JSON.stringify(trimmed));
  } catch {}
}

export async function insertPostureAuditLog(
  sessionId,
  eventType,
  description,
  severity = 'WARNING'
) {
  if (!sessionId) return false;
  const record = {
    session_id: sessionId,
    event_type: eventType,
    description: description,
    severity: severity || 'WARNING',
    created_at: getWIBTimestamp(),
  };

  let success = false;
  if (supabase && navigator.onLine) {
    try {
      const { error } = await supabase.from('posture_audit_logs').insert(record);
      if (!error) success = true;
    } catch {
      success = false;
    }
  }

  if (!success && isLocalBackendAvailable()) {
    try {
      const res = await fetch(`${getBackendBaseUrl()}/api/audit/log`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(record),
      });
      if (res.ok) success = true;
    } catch {}
  }

  if (!success) {
    const queue = getOfflineAuditQueue();
    queue.push(record);
    saveOfflineAuditQueue(queue);
  }

  return success;
}

// =========================================================================
// Automatic Offline Queue Flush Worker
// =========================================================================

export async function flushOfflineQueues() {
  if (!navigator.onLine || !supabase) return;

  // 1. Flush telemetry queue
  const telemQueue = getOfflineTelemetryQueue();
  if (telemQueue.length > 0) {
    try {
      const chunk = telemQueue.slice(0, 50);
      const { error } = await supabase.from('telemetry_logs').insert(chunk);
      if (!error) {
        const remaining = telemQueue.slice(50);
        saveOfflineTelemetryQueue(remaining);
        console.info(`🔄 [SYNC] Flushed ${chunk.length} offline telemetry logs.`);
      }
    } catch {}
  }

  // 2. Flush audit queue
  const auditQueue = getOfflineAuditQueue();
  if (auditQueue.length > 0) {
    try {
      const { error } = await supabase.from('posture_audit_logs').insert(auditQueue);
      if (!error) {
        saveOfflineAuditQueue([]);
        console.info(`🔄 [SYNC] Flushed ${auditQueue.length} offline audit logs.`);
      }
    } catch {}
  }
}

// Setup background flush listeners
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    console.info('🌐 [ONLINE] Connection restored. Flushing offline queues...');
    flushOfflineQueues();
  });
  setInterval(flushOfflineQueues, 15000);
}

// =========================================================================
// 6. AI Analytics Summary (`public.ai_analytics_summary`)
// =========================================================================

export async function fetchAiAnalyticsSummary(userId, summaryDate = null) {
  if (!userId) return null;
  const targetDate = summaryDate || getWIBDateString();
  const cacheKey = `ai_summary:${userId}:${targetDate}`;
  const cached = readCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < READ_CACHE_TTL_MS) {
    return cached.value;
  }

  // 1. First attempt: Query live FastAPI ML Prediction endpoint (only when local/configured)
  if (isLocalBackendAvailable()) {
    try {
      const res = await fetch(`${getBackendBaseUrl()}/api/insights/prediction?user_id=${userId}`);
      if (res.ok) {
        const predData = await res.json();
        if (predData && predData.peak_hour) {
          const result = {
            summary_date: targetDate,
            peak_fatigue_start: predData.peak_fatigue_start || '14:00:00',
            peak_fatigue_end: predData.peak_fatigue_end || '16:00:00',
            total_bahaya_count: predData.total_bahaya || 0,
            average_pitch: predData.average_pitch,
            recommendation_text: predData.insights?.[0]?.description || '',
            ml_forecast: predData,
          };
          readCache.set(cacheKey, { ts: Date.now(), value: result });
          return result;
        }
      }
    } catch {}
  }

  // 2. Second attempt: Query Supabase public.ai_analytics_summary directly
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('ai_analytics_summary')
        .select('*')
        .eq('user_id', userId)
        .eq('summary_date', targetDate)
        .maybeSingle();

      if (!error && data && data.peak_fatigue_start) {
        readCache.set(cacheKey, { ts: Date.now(), value: data });
        return data;
      }
    } catch {}
  }

  // 3. Third attempt (Cloud / Vercel Zero-Backend Client-Side Fallback):
  // Run client-side EWMA-CES model directly using Supabase telemetry logs!
  if (supabase) {
    try {
      const { data: recentLogs } = await supabase
        .from('telemetry_logs')
        .select('distance, pitch, postur_status, ai_fps, created_at')
        .order('created_at', { ascending: false })
        .limit(500);

      if (recentLogs && recentLogs.length > 0) {
        const chronologicalLogs = [...recentLogs].reverse();
        const clientForecast = computeHourlyFatigueForecast(chronologicalLogs);
        if (clientForecast) {
          const result = {
            summary_date: targetDate,
            peak_fatigue_start: clientForecast.peak_fatigue_start || '14:00:00',
            peak_fatigue_end: clientForecast.peak_fatigue_end || '16:00:00',
            total_bahaya_count: clientForecast.total_bahaya || 0,
            average_pitch: clientForecast.average_pitch,
            recommendation_text: clientForecast.insights?.[0]?.description || '',
            ml_forecast: clientForecast,
          };
          readCache.set(cacheKey, { ts: Date.now(), value: result });
          return result;
        }
      }
    } catch (clientErr) {
      console.warn('Client ML forecast fallback note:', clientErr);
    }
  }

  return null;
}

export async function upsertAiAnalyticsSummary(userId, summaryData) {
  if (!userId || !supabase || !summaryData) return null;
  const targetDate = summaryData.summary_date || getWIBDateString();

  try {
    const { data, error } = await supabase.from('ai_analytics_summary').upsert(
      {
        user_id: userId,
        summary_date: targetDate,
        peak_fatigue_start: summaryData.peak_fatigue_start || '10:00:00',
        peak_fatigue_end: summaryData.peak_fatigue_end || '12:00:00',
        total_bahaya_count: summaryData.total_bahaya_count || 0,
        average_pitch: summaryData.average_pitch ? Number(summaryData.average_pitch.toFixed(2)) : null,
        recommendation_text: summaryData.recommendation_text || '',
        updated_at: getWIBTimestamp(),
      },
      { onConflict: 'user_id,summary_date' }
    );

    if (error) console.warn('upsertAiAnalyticsSummary note:', error.message);
    return data;
  } catch (err) {
    console.warn('Error in upsertAiAnalyticsSummary:', err);
    return null;
  }
}

// =========================================================================
// Aggregation Helper for Insights Calculation
// =========================================================================

export async function fetchTelemetryAggregations(userId, timeFilter = 'today') {
  if (!userId || !supabase) return null;

  const cacheKey = `telem_agg:${userId}:${timeFilter}`;
  const cached = readCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < READ_CACHE_TTL_MS) {
    return cached.value;
  }

  try {
    // 1. Calculate WIB date threshold
    let dateThreshold = new Date();
    if (timeFilter === '7d') {
      dateThreshold.setDate(dateThreshold.getDate() - 7);
    } else if (timeFilter === '30d') {
      dateThreshold.setDate(dateThreshold.getDate() - 30);
    } else {
      dateThreshold.setHours(0, 0, 0, 0);
    }
    const thresholdIso = getWIBDateString(dateThreshold) + 'T00:00:00+07:00';

    const { data: userSessions } = await supabase
      .from('sessions')
      .select('id, start_time, end_time, total_duration_seconds, compliance_rate, status')
      .eq('user_id', userId)
      .gte('start_time', thresholdIso);

    const sessionIds = userSessions && userSessions.length > 0 ? userSessions.map((s) => s.id) : [];

    // 2. Fetch telemetry logs (bounded to 2000 latest samples to keep query & aggregation fast)
    let logsQuery = supabase
      .from('telemetry_logs')
      .select('distance, pitch, postur_status, ai_fps, created_at')
      .order('created_at', { ascending: true })
      .limit(2000);

    if (sessionIds.length > 0) {
      logsQuery = logsQuery.in('session_id', sessionIds);
    } else {
      logsQuery = logsQuery.gte('created_at', thresholdIso);
    }

    const { data: logs } = await logsQuery;

    if (!logs || logs.length === 0) {
      return null;
    }

    // 3. Compute Real Metrics
    const totalCount = logs.length;
    const amanCount = logs.filter((l) => l.postur_status === 'AMAN' || l.postur_status === 'SAFE').length;
    const waspadaCount = logs.filter((l) => l.postur_status === 'WASPADA' || l.postur_status === 'WARNING').length;
    const bahayaCount = logs.filter((l) => l.postur_status === 'BAHAYA' || l.postur_status === 'DANGER').length;

    const complianceRate = totalCount > 0 ? (amanCount / totalCount) * 100 : 100;
    const avgPitch = logs.reduce((sum, l) => sum + Number(l.pitch || 0), 0) / totalCount;
    const avgDistance = logs.reduce((sum, l) => sum + Number(l.distance || 0), 0) / totalCount;

    // Hourly Distribution for Peak Fatigue (in official WIB hours, full 24-hour coverage)
    const hourlyBuckets = {};
    for (let h = 0; h <= 23; h++) {
      const hStr = h < 10 ? `0${h}.00` : `${h}.00`;
      hourlyBuckets[hStr] = { safe: 0, warning: 0, danger: 0, count: 0, pitches: [], distances: [] };
    }

    logs.forEach((log) => {
      const h = getWIBHour(log.created_at);
      const hStr = h < 10 ? `0${h}.00` : `${h}.00`;
      if (hourlyBuckets[hStr]) {
        hourlyBuckets[hStr].count++;
        hourlyBuckets[hStr].pitches.push(Number(log.pitch));
        hourlyBuckets[hStr].distances.push(Number(log.distance));
        if (log.postur_status === 'AMAN' || log.postur_status === 'SAFE') hourlyBuckets[hStr].safe++;
        else if (log.postur_status === 'WASPADA' || log.postur_status === 'WARNING') hourlyBuckets[hStr].warning++;
        else if (log.postur_status === 'BAHAYA' || log.postur_status === 'DANGER') hourlyBuckets[hStr].danger++;
      }
    });

    // Find peak fatigue hour
    let maxDanger = -1;
    let peakHour = '14.00';
    Object.keys(hourlyBuckets).forEach((h) => {
      if (hourlyBuckets[h].danger > maxDanger) {
        maxDanger = hourlyBuckets[h].danger;
        peakHour = h;
      }
    });

    const aggResult = {
      totalCount,
      amanCount,
      waspadaCount,
      bahayaCount,
      complianceRate: Number(complianceRate.toFixed(1)),
      avgPitch: Number(avgPitch.toFixed(1)),
      avgDistance: Number(avgDistance.toFixed(1)),
      hourlyBuckets,
      peakHour,
      logsCount: logs.length,
    };
    readCache.set(cacheKey, { ts: Date.now(), value: aggResult });
    return aggResult;
  } catch (err) {
    console.warn('Error computing telemetry aggregations:', err);
    return null;
  }
}
