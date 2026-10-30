-- =========================================================================
-- TEGAR IoT Ergonomic Monitoring System - Complete Supabase Database Schema
-- =========================================================================
-- This script sets up:
-- 1. public.profiles (Auth sync)
-- 2. public.devices (Hardware IoT Plug-and-Play registration)
-- 3. public.calibration_settings (Personal ergonomic zero-point offsets)
-- 4. public.telemetry_events (Audit logs & posture alerts)
-- 5. public.telemetry_logs (Throttled periodic telemetry data points)
-- 6. public.posture_daily_summaries (Aggregated ergonomics for Insights)
-- Run this script in the Supabase Dashboard -> SQL Editor.
-- =========================================================================

-- Enable UUID extension if not already enabled
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- =========================================================================
-- 1. public.profiles
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
  email TEXT NOT NULL,
  full_name TEXT,
  avatar_url TEXT,
  role TEXT DEFAULT 'operator',
  created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::TEXT, NOW()) NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::TEXT, NOW()) NOT NULL
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public profiles are viewable by authenticated users" ON public.profiles;
CREATE POLICY "Public profiles are viewable by authenticated users" 
  ON public.profiles FOR SELECT 
  TO authenticated 
  USING (true);

DROP POLICY IF EXISTS "Users can insert their own profile" ON public.profiles;
CREATE POLICY "Users can insert their own profile" 
  ON public.profiles FOR INSERT 
  TO authenticated 
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
CREATE POLICY "Users can update their own profile" 
  ON public.profiles FOR UPDATE 
  TO authenticated 
  USING (auth.uid() = id);

-- Trigger to populate public.profiles on new user signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER 
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, avatar_url)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(
      NEW.raw_user_meta_data->>'full_name',
      SPLIT_PART(NEW.email, '@', 1)
    ),
    NEW.raw_user_meta_data->>'avatar_url'
  )
  ON CONFLICT (id) DO UPDATE
  SET 
    email = EXCLUDED.email,
    full_name = COALESCE(EXCLUDED.full_name, public.profiles.full_name),
    updated_at = NOW();

  -- Also initialize default calibration settings for new user
  INSERT INTO public.calibration_settings (user_id, baseline_distance, baseline_pitch)
  VALUES (NEW.id, 50.0, 0.0)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Trigger to update updated_at timestamp
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS set_profiles_updated_at ON public.profiles;
CREATE TRIGGER set_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- =========================================================================
-- 2. public.devices (Plug-and-Play Hardware Registry)
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  device_uid TEXT NOT NULL,
  name TEXT NOT NULL,
  hardware_type TEXT NOT NULL DEFAULT 'NodeMCU ESP8266',
  connection_link TEXT DEFAULT 'USB COM3',
  baud_rate TEXT DEFAULT '115200 baud (CDC Serial)',
  status TEXT DEFAULT 'Active', -- 'Active' | 'Disconnected' | 'Standby'
  specs JSONB DEFAULT '{}'::jsonb,
  last_sync TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT uq_user_device UNIQUE (user_id, device_uid)
);

ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own devices" ON public.devices;
CREATE POLICY "Users can view their own devices"
  ON public.devices FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR user_id IS NULL);

DROP POLICY IF EXISTS "Users can insert their own devices" ON public.devices;
CREATE POLICY "Users can insert their own devices"
  ON public.devices FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id OR user_id IS NULL);

DROP POLICY IF EXISTS "Users can update their own devices" ON public.devices;
CREATE POLICY "Users can update their own devices"
  ON public.devices FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id OR user_id IS NULL);

DROP POLICY IF EXISTS "Users can delete their own devices" ON public.devices;
CREATE POLICY "Users can delete their own devices"
  ON public.devices FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- =========================================================================
-- 3. public.calibration_settings (Zero-Point Baseline Offsets)
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.calibration_settings (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  baseline_distance NUMERIC(5,1) DEFAULT 50.0,
  distance_offset NUMERIC(5,1) DEFAULT 0.0,
  pitch_offset NUMERIC(5,1) DEFAULT 0.0,
  is_calibrated BOOLEAN DEFAULT false,
  last_calibrated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.calibration_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own calibration" ON public.calibration_settings;
CREATE POLICY "Users can view their own calibration"
  ON public.calibration_settings FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can upsert their own calibration" ON public.calibration_settings;
CREATE POLICY "Users can upsert their own calibration"
  ON public.calibration_settings FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- =========================================================================
-- 4. public.telemetry_events (Audit Trail & Notifications)
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.telemetry_events (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL, -- 'BAHAYA' | 'WASPADA' | 'AMAN' | 'CALIBRATE' | 'SYSTEM'
  message TEXT NOT NULL,
  metadata JSONB DEFAULT '{}'::jsonb,
  is_read BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_telemetry_events_user_time 
  ON public.telemetry_events (user_id, created_at DESC);

ALTER TABLE public.telemetry_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own events" ON public.telemetry_events;
CREATE POLICY "Users can view their own events"
  ON public.telemetry_events FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR user_id IS NULL);

DROP POLICY IF EXISTS "Users can insert telemetry events" ON public.telemetry_events;
CREATE POLICY "Users can insert telemetry events"
  ON public.telemetry_events FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id OR user_id IS NULL);

-- =========================================================================
-- 5. public.telemetry_logs (Throttled Periodic Telemetry History)
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.telemetry_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  device_uid TEXT DEFAULT 'esp8266-main',
  distance NUMERIC(5,1) NOT NULL,
  pitch NUMERIC(5,1) NOT NULL,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_telemetry_logs_user_time 
  ON public.telemetry_logs (user_id, created_at DESC);

ALTER TABLE public.telemetry_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own telemetry logs" ON public.telemetry_logs;
CREATE POLICY "Users can view their own telemetry logs"
  ON public.telemetry_logs FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR user_id IS NULL);

DROP POLICY IF EXISTS "Users can insert telemetry logs" ON public.telemetry_logs;
CREATE POLICY "Users can insert telemetry logs"
  ON public.telemetry_logs FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id OR user_id IS NULL);

-- =========================================================================
-- 6. public.posture_daily_summaries (Aggregations for Insights Page)
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.posture_daily_summaries (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  summary_date DATE DEFAULT CURRENT_DATE NOT NULL,
  hour_slot INT NOT NULL, -- 0 - 23
  safe_duration_sec INT DEFAULT 0,
  warning_duration_sec INT DEFAULT 0,
  danger_duration_sec INT DEFAULT 0,
  avg_distance NUMERIC(5,1) DEFAULT 50.0,
  avg_pitch NUMERIC(5,1) DEFAULT 6.0,
  compliance_rate NUMERIC(5,2) DEFAULT 100.0,
  calculated_risk INT DEFAULT 15,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT uq_user_date_slot UNIQUE (user_id, summary_date, hour_slot)
);

CREATE INDEX IF NOT EXISTS idx_posture_summaries_user_date 
  ON public.posture_daily_summaries (user_id, summary_date DESC);

ALTER TABLE public.posture_daily_summaries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own summaries" ON public.posture_daily_summaries;
CREATE POLICY "Users can view their own summaries"
  ON public.posture_daily_summaries FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR user_id IS NULL);

DROP POLICY IF EXISTS "Users can upsert summaries" ON public.posture_daily_summaries;
CREATE POLICY "Users can upsert summaries"
  ON public.posture_daily_summaries FOR ALL
  TO authenticated
  USING (auth.uid() = user_id OR user_id IS NULL)
  WITH CHECK (auth.uid() = user_id OR user_id IS NULL);

-- =========================================================================
-- End of Schema
-- =========================================================================
