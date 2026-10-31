-- =========================================================================
-- TEGAR IoT Ergonomic Monitoring System - Complete Supabase Database Schema
-- Production Ready: 6 Tables, Indexes, and Full RLS Policies
-- =========================================================================

-- Enable UUID extension if not already enabled
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- =========================================================================
-- 1. Tabel Profiles (Ekstensi dari Supabase Auth users)
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
    full_name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- =========================================================================
-- 2. Tabel Devices (Perangkat IoT ESP8266 / ESP32-S3)
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.devices (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    device_name TEXT NOT NULL DEFAULT 'NodeMCU ESP8266',
    mac_address TEXT UNIQUE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- =========================================================================
-- 3. Tabel Sessions (Sesi Monitoring Pengguna)
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.sessions (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    device_id UUID REFERENCES public.devices(id) ON DELETE SET NULL,
    start_time TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    end_time TIMESTAMP WITH TIME ZONE,
    total_duration_seconds INTEGER DEFAULT 0,
    compliance_rate NUMERIC(5,2) DEFAULT 100.00, -- Persentase kepatuhan postur ideal
    status TEXT DEFAULT 'ACTIVE' -- ACTIVE, COMPLETED, INTERRUPTED
);

-- =========================================================================
-- 4. Tabel Telemetry Logs (Data Real-time Jarak & Pitch)
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.telemetry_logs (
    id BIGSERIAL PRIMARY KEY,
    session_id UUID REFERENCES public.sessions(id) ON DELETE CASCADE NOT NULL,
    distance NUMERIC(5,2) NOT NULL, -- dalam cm (HC-SR04)
    pitch NUMERIC(5,2) NOT NULL,    -- dalam derajat (MPU-6050)
    postur_status TEXT NOT NULL,     -- AMAN, WASPADA, BAHAYA
    ai_fps NUMERIC(4,1) DEFAULT 0.0, -- FPS dari MediaPipe Pose
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- =========================================================================
-- 5. Tabel Posture Audit Logs & Riwayat Kejadian Postur
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.posture_audit_logs (
    id BIGSERIAL PRIMARY KEY,
    session_id UUID REFERENCES public.sessions(id) ON DELETE CASCADE NOT NULL,
    event_type TEXT NOT NULL,        -- TRANSITION_TO_BAHAYA, BUZZER_TRIGGERED, USER_WARNING
    description TEXT NOT NULL,
    severity TEXT NOT NULL,          -- INFO, WARNING, CRITICAL
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- =========================================================================
-- 6. Tabel AI Analytics Summary (Prediksi Jam Rawan Bungkuk & Statistik Harian)
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.ai_analytics_summary (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
    summary_date DATE NOT NULL,
    peak_fatigue_start TIME,         -- Jam mulai rawan bungkuk (Contoh: 14:00:00)
    peak_fatigue_end TIME,           -- Jam selesai rawan bungkuk (Contoh: 15:30:00)
    total_bahaya_count INTEGER DEFAULT 0,
    average_pitch NUMERIC(5,2),
    recommendation_text TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT unique_user_date UNIQUE(user_id, summary_date)
);

-- =========================================================================
-- INDEKS UNTUK OPTIMALISASI PERFORMA REAL-TIME & QUERY GRAFIK
-- =========================================================================
CREATE INDEX IF NOT EXISTS idx_telemetry_session_created ON public.telemetry_logs(session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_session_created ON public.posture_audit_logs(session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_user_date ON public.sessions(user_id, start_time DESC);
CREATE INDEX IF NOT EXISTS idx_devices_user ON public.devices(user_id);
CREATE INDEX IF NOT EXISTS idx_ai_summary_user_date ON public.ai_analytics_summary(user_id, summary_date DESC);

-- =========================================================================
-- ROW LEVEL SECURITY (RLS) SUPABASE
-- =========================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telemetry_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.posture_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_analytics_summary ENABLE ROW LEVEL SECURITY;

-- 1. Profiles Policies
DROP POLICY IF EXISTS "User can manage their own profile" ON public.profiles;
CREATE POLICY "User can manage their own profile" ON public.profiles FOR ALL USING (auth.uid() = id);

-- 2. Devices Policies
DROP POLICY IF EXISTS "User can manage their own devices" ON public.devices;
CREATE POLICY "User can manage their own devices" ON public.devices FOR ALL USING (auth.uid() = user_id);

-- 3. Sessions Policies
DROP POLICY IF EXISTS "User can manage their own sessions" ON public.sessions;
CREATE POLICY "User can manage their own sessions" ON public.sessions FOR ALL USING (auth.uid() = user_id);

-- 4. Telemetry Logs Policies (SELECT + INSERT)
DROP POLICY IF EXISTS "User can view telemetry logs via session" ON public.telemetry_logs;
CREATE POLICY "User can view telemetry logs via session" ON public.telemetry_logs FOR SELECT 
USING (EXISTS (SELECT 1 FROM public.sessions WHERE sessions.id = telemetry_logs.session_id AND sessions.user_id = auth.uid()));

DROP POLICY IF EXISTS "User can insert telemetry logs via session" ON public.telemetry_logs;
CREATE POLICY "User can insert telemetry logs via session" ON public.telemetry_logs FOR INSERT 
WITH CHECK (EXISTS (SELECT 1 FROM public.sessions WHERE sessions.id = telemetry_logs.session_id AND sessions.user_id = auth.uid()));

-- 5. Posture Audit Logs Policies (SELECT + INSERT)
DROP POLICY IF EXISTS "User can view audit logs via session" ON public.posture_audit_logs;
CREATE POLICY "User can view audit logs via session" ON public.posture_audit_logs FOR SELECT 
USING (EXISTS (SELECT 1 FROM public.sessions WHERE sessions.id = posture_audit_logs.session_id AND sessions.user_id = auth.uid()));

DROP POLICY IF EXISTS "User can insert audit logs via session" ON public.posture_audit_logs;
CREATE POLICY "User can insert audit logs via session" ON public.posture_audit_logs FOR INSERT 
WITH CHECK (EXISTS (SELECT 1 FROM public.sessions WHERE sessions.id = posture_audit_logs.session_id AND sessions.user_id = auth.uid()));

-- 6. AI Analytics Summary Policies (ALL)
DROP POLICY IF EXISTS "User can view their own ai analytics" ON public.ai_analytics_summary;
CREATE POLICY "User can view their own ai analytics" ON public.ai_analytics_summary FOR ALL USING (auth.uid() = user_id);

-- =========================================================================
-- TRIGGER AUTO-CREATE PROFILE ON SIGNUP
-- =========================================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER 
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(
      NEW.raw_user_meta_data->>'full_name',
      SPLIT_PART(NEW.email, '@', 1)
    )
  )
  ON CONFLICT (id) DO UPDATE
  SET 
    email = EXCLUDED.email,
    full_name = COALESCE(EXCLUDED.full_name, public.profiles.full_name),
    updated_at = NOW();

  -- Register default device for new user
  INSERT INTO public.devices (user_id, device_name, is_active)
  VALUES (NEW.id, 'NodeMCU ESP8266', true)
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
