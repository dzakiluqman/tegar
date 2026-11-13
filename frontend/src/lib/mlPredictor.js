/**
 * TEGAR IoT - Client-Side Machine Learning Postural Fatigue & Risk Predictor
 * =========================================================================
 * Implements the Cumulative Ergonomic Strain with EWMA & Logistic Risk Forecasting (EWMA-CES) model.
 * 
 * Works 100% self-contained in the browser (Zero-Backend Cloud Architecture for Vercel)
 * and produces results identical to the Python backend ml_predictor.py.
 */

export const ALL_HOURS = Array.from({ length: 24 }, (_, i) => `${i < 10 ? '0' : ''}${i}.00`);

export const STANDARD_HOURS = [
  '08.00', '09.00', '10.00', '11.00', '12.00',
  '13.00', '14.00', '15.00', '16.00', '17.00'
];

/**
 * Extracts the 24-hour hour in Western Indonesia Time (WIB / UTC+7).
 * Handles ISO strings with 'Z', '+07:00', or other offsets.
 */
export function getWIBHour(timestamp) {
  if (!timestamp) return 0;
  const d = new Date(timestamp);
  if (isNaN(d.getTime())) return 0;
  // Convert UTC time to UTC+7
  const utcHours = d.getUTCHours();
  return (utcHours + 7) % 24;
}

/**
 * Computes instantaneous ergonomic strain based on neck flexion (pitch) and screen distance.
 * St = w_pitch * max(0, pitch - 10°) + w_dist * max(0, 45cm - dist) + status_penalty
 */
function calculateInstantaneousStrain(pitch, dist, status) {
  const p = Number(pitch) || 0.0;
  const d = Number(dist) || 50.0;

  const pitchStrain = Math.max(0.0, p - 10.0) * 1.5;
  const distStrain = Math.max(0.0, 45.0 - d) * 1.2;

  let statusPenalty = 0.0;
  if (status === 'BAHAYA' || status === 'DANGER') statusPenalty = 25.0;
  else if (status === 'WASPADA' || status === 'WARNING') statusPenalty = 10.0;

  return pitchStrain + distStrain + statusPenalty;
}

/**
 * Maps cumulative fatigue score to a 0% - 100% risk probability using a logistic sigmoid function.
 */
function logisticRisk(fatigueScore, midpoint = 35.0, steepness = 0.08) {
  if (fatigueScore <= 0) return 0.0;
  const val = 100.0 / (1.0 + Math.exp(-steepness * (fatigueScore - midpoint)));
  return Math.max(0.0, Math.min(100.0, val));
}

/**
 * Processes telemetry logs and computes hourly fatigue forecasting and actionable insights.
 * 
 * @param {Array} telemetryLogs - Array of raw or aggregated telemetry logs from Supabase
 * @returns {Object} Forecast object containing dataset, peak_hour, peak_fatigue_start/end, insights
 */
export function computeHourlyFatigueForecast(telemetryLogs = []) {
  const hourlyBuckets = {};
  ALL_HOURS.forEach((h) => {
    hourlyBuckets[h] = {
      pitches: [],
      distances: [],
      dangerCount: 0,
      warningCount: 0,
      safeCount: 0,
      total: 0,
      rawStrains: [],
    };
  });

  // 1. Bucket telemetry into all 24 hours (WIB)
  if (Array.isArray(telemetryLogs)) {
    telemetryLogs.forEach((log) => {
      const created = log.created_at;
      if (!created) return;

      const hour = getWIBHour(created);
      const hStr = hour < 10 ? `0${hour}.00` : `${hour}.00`;

      if (hourlyBuckets[hStr]) {
        const p = parseFloat(log.pitch) || 0.0;
        const d = parseFloat(log.distance) || 50.0;
        const st = log.postur_status || 'AMAN';

        const bucket = hourlyBuckets[hStr];
        bucket.total++;
        bucket.pitches.push(p);
        bucket.distances.push(d);

        if (st === 'BAHAYA' || st === 'DANGER') bucket.dangerCount++;
        else if (st === 'WASPADA' || st === 'WARNING') bucket.warningCount++;
        else bucket.safeCount++;

        const strain = calculateInstantaneousStrain(p, d, st);
        bucket.rawStrains.push(strain);
      }
    });
  }

  // 2. Exponentially Weighted Moving Average (EWMA) across all 24 hours
  const alpha = 0.65; // Weight given to current hour vs accumulated fatigue
  let accumulatedFatigue = 0.0;

  const loggedHourNums = ALL_HOURS.filter((h) => hourlyBuckets[h].total > 0).map((h) => parseInt(h.split('.')[0], 10));
  const hasLogs = loggedHourNums.length > 0;
  const lastLoggedHour = hasLogs ? Math.max(...loggedHourNums) : -1;

  let lastObservedPitch = 0.0;
  let lastObservedDist = 50.0;
  let lastObservedStrain = 0.0;

  const allHoursDataset = [];
  const hourlyMap = {};
  let maxRisk = 0.0;
  let peakHour = '14.00';

  let totalBahaya = 0;
  let allPitches = [];
  let allDists = [];

  ALL_HOURS.forEach((h) => {
    const b = hourlyBuckets[h];
    const hInt = parseInt(h.split('.')[0], 10);
    totalBahaya += b.dangerCount;
    allPitches = allPitches.concat(b.pitches);
    allDists = allDists.concat(b.distances);

    if (b.total > 0) {
      const meanPitch = b.pitches.reduce((a, c) => a + c, 0) / b.pitches.length;
      const meanDist = b.distances.reduce((a, c) => a + c, 0) / b.distances.length;
      const meanStrain = b.rawStrains.reduce((a, c) => a + c, 0) / b.rawStrains.length;

      lastObservedPitch = meanPitch;
      lastObservedDist = meanDist;
      lastObservedStrain = meanStrain;

      // EWMA cumulative fatigue model
      accumulatedFatigue = alpha * meanStrain + (1.0 - alpha) * accumulatedFatigue;

      // Logistic risk formulation (0% - 100%)
      const dangerRatio = (b.dangerCount / b.total) * 100.0;
      const warningRatio = (b.warningCount / b.total) * 100.0;
      const rawRisk = logisticRisk(accumulatedFatigue) * 0.7 + dangerRatio * 0.2 + warningRatio * 0.1;
      const risk = Math.min(100, Math.round(rawRisk));

      let status = 'safe';
      let statusLabel = 'Safe';
      if (b.dangerCount > 0 || risk >= 60) {
        status = 'danger';
        statusLabel = 'Danger';
      } else if (b.warningCount > 0 || risk >= 35) {
        status = 'warning';
        statusLabel = 'Warning';
      }

      // Bar height for visual representation
      const height = Math.min(95, Math.max(18, Math.round(dangerRatio * 0.75 + (meanPitch / 30.0) * 35)));

      if (risk > maxRisk) {
        maxRisk = risk;
        peakHour = h;
      }

      const slotObj = {
        hour: h,
        height,
        status,
        statusLabel,
        distance: Number(meanDist.toFixed(1)),
        pitch: Number(meanPitch.toFixed(1)),
        risk,
        hasData: true,
        isPrediction: false,
        sampleCount: b.total,
      };
      allHoursDataset.push(slotObj);
      hourlyMap[h] = slotObj;
    } else if (hasLogs && hInt > lastLoggedHour && hInt <= lastLoggedHour + 4) {
      // Progressive EWMA Ergonomic Fatigue Forecasting for upcoming hours
      const hourOffset = hInt - lastLoggedHour;
      // Postural drift projection: neck flexion increases by ~1.6° per hour of continuous sitting, screen distance decreases by ~1.2 cm
      const projectedPitch = Math.min(30.0, Number((lastObservedPitch + hourOffset * 1.6).toFixed(1)));
      const projectedDist = Math.max(30.0, Number((lastObservedDist - hourOffset * 1.2).toFixed(1)));
      const projectedInstantStrain = calculateInstantaneousStrain(projectedPitch, projectedDist, 'WASPADA');
      accumulatedFatigue = alpha * projectedInstantStrain + (1.0 - alpha) * accumulatedFatigue;

      const projectedRisk = Math.min(100, Math.round(logisticRisk(accumulatedFatigue) * 0.85 + (projectedPitch / 30.0) * 15.0));

      let status = 'safe';
      let statusLabel = 'Predicted Safe';
      if (projectedRisk >= 60) {
        status = 'danger';
        statusLabel = 'Predicted Danger';
      } else if (projectedRisk >= 35) {
        status = 'warning';
        statusLabel = 'Predicted Warning';
      }

      const height = Math.min(95, Math.max(20, Math.round(projectedRisk * 0.75 + (projectedPitch / 30.0) * 35)));

      if (projectedRisk > maxRisk) {
        maxRisk = projectedRisk;
        peakHour = h;
      }

      const slotObj = {
        hour: h,
        height,
        status,
        statusLabel,
        distance: projectedDist,
        pitch: projectedPitch,
        risk: projectedRisk,
        hasData: true,
        isPrediction: true,
        sampleCount: 0,
      };
      allHoursDataset.push(slotObj);
      hourlyMap[h] = slotObj;
    } else {
      // Natural decay during breaks/inactivity
      accumulatedFatigue = accumulatedFatigue * 0.5;

      const slotObj = {
        hour: h,
        height: 14,
        status: 'standby',
        statusLabel: 'Standby',
        distance: '--',
        pitch: '--',
        risk: 0,
        hasData: false,
        isPrediction: false,
        sampleCount: 0,
      };
      allHoursDataset.push(slotObj);
      hourlyMap[h] = slotObj;
    }
  });

  // Standard 10-hour subset for default displays
  const dataset = STANDARD_HOURS.map((h) => hourlyMap[h]);

  const avgPitch = allPitches.length > 0 ? Number((allPitches.reduce((a, c) => a + c, 0) / allPitches.length).toFixed(1)) : 0.0;
  const avgDist = allDists.length > 0 ? Number((allDists.reduce((a, c) => a + c, 0) / allDists.length).toFixed(1)) : 50.0;

  // 3. Formulate Actionable Ergonomic AI Coaching Tips
  const insights = [];
  const peakHourNum = parseInt(peakHour.split('.')[0], 10);
  const peakEndHour = `${String(peakHourNum + 2).padStart(2, '0')}.00`;

  if (totalBahaya > 0 || maxRisk > 0 || allPitches.length > 0) {
    // A. Preemptive Micro-Break Advice
    insights.push({
      id: 'ml-fatigue-peak',
      category: 'Break Reminder',
      badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
      title: `Preemptive Micro-Break (${peakHour} WIB)`,
      description: `The EWMA model predicts cumulative postural strain peaks around ${peakHour} WIB (Risk Level: ${maxRisk}%). Taking a 3-minute stretch prior to this window helps prevent cervical muscle strain.`,
      actionLabel: 'Schedule Break',
    });

    // B. Pitch & Spine Alignment Coaching
    if (avgPitch > 12.0) {
      insights.push({
        id: 'ml-pitch-warning',
        category: 'Posture Coaching',
        badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/30',
        title: 'Elevate Screen Advisory',
        description: `Average neck flexion reached ${avgPitch}° (exceeding the 10° ergonomic threshold). Raise your monitor by ~3-5 cm to restore neutral eye-level alignment.`,
        actionLabel: 'Calibrate',
      });
    } else {
      insights.push({
        id: 'ml-pitch-good',
        category: 'Posture Coaching',
        badgeClass: 'bg-[#9764E9]/20 text-purple-300 border-[#9764E9]/30',
        title: 'Neutral Spine Alignment',
        description: `Neck inclination maintained at ${avgPitch}°, safely within the neutral ergonomic zone (0°–10°). Maintain relaxed upright back support.`,
        actionLabel: 'Noted',
      });
    }

    // C. Compliance Rate Summary
    const totalLogs = telemetryLogs.length;
    const safeLogs = telemetryLogs.filter((l) => l.postur_status === 'AMAN' || l.postur_status === 'SAFE').length;
    const compRate = totalLogs > 0 ? Number(((safeLogs / totalLogs) * 100).toFixed(1)) : 100.0;

    insights.push({
      id: 'ml-compliance-summary',
      category: 'Telemetry Summary',
      badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
      title: `Ergonomic Compliance: ${compRate}%`,
      description: `Across ${totalLogs} aggregated telemetry samples, average screen distance is ${avgDist} cm with ${totalBahaya} posture hazard alerts.`,
      actionLabel: 'Audit Logs',
    });
  } else {
    insights.push({
      id: 'ml-standby-guide',
      category: 'System Ready',
      badgeClass: 'bg-[#9764E9]/20 text-purple-300 border-[#9764E9]/30',
      title: 'Active Telemetry Monitoring',
      description: 'TEGAR IoT system is ready. Real-time telemetry data will automatically calibrate your daily postural fatigue model.',
      actionLabel: 'Start Session',
    });
  }

  return {
    peak_hour: peakHour,
    peak_fatigue_start: `${peakHour.replace('.', ':')}:00`,
    peak_fatigue_end: `${peakEndHour.replace('.', ':')}:00`,
    max_risk: maxRisk,
    total_records: telemetryLogs.length,
    total_bahaya: totalBahaya,
    average_pitch: avgPitch,
    average_distance: avgDist,
    dataset,
    all_hours_dataset: allHoursDataset,
    hourly_map: hourlyMap,
    insights,
    timestamp: Date.now(),
  };
}

