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

// Fallback Local Mock Client for seamless demonstration if Supabase env is not configured yet
class MockSupabaseClient {
  constructor() {
    this.storageKey = 'tegar_mock_session';
    this.profilesKey = 'tegar_mock_profiles';
    this.devicesKey = 'tegar_mock_devices';
    this.calibrationKey = 'tegar_mock_calibration';
    this.eventsKey = 'tegar_mock_events';
    this.subscribers = new Set();
  }

  _getSession() {
    try {
      const data = localStorage.getItem(this.storageKey);
      return data ? JSON.parse(data) : null;
    } catch {
      return null;
    }
  }

  _setSession(session) {
    if (session) {
      localStorage.setItem(this.storageKey, JSON.stringify(session));
    } else {
      localStorage.removeItem(this.storageKey);
    }
    this._notify(session ? 'SIGNED_IN' : 'SIGNED_OUT', session);
  }

  _notify(event, session) {
    this.subscribers.forEach((cb) => {
      try {
        cb(event, session);
      } catch (err) {
        console.error('Mock auth callback error', err);
      }
    });
  }

  get auth() {
    const self = this;
    return {
      async signInWithPassword({ email, password }) {
        await new Promise((r) => setTimeout(r, 450));
        if (!email || !password) {
          return { data: { user: null, session: null }, error: { message: 'Email dan kata sandi wajib diisi.' } };
        }
        if (password.length < 6) {
          return { data: { user: null, session: null }, error: { message: 'Kata sandi minimal 6 karakter.' } };
        }

        let profiles = {};
        try {
          profiles = JSON.parse(localStorage.getItem(self.profilesKey) || '{}');
        } catch {
          profiles = {};
        }

        const user = {
          id: `usr_${btoa(email).slice(0, 12)}`,
          email,
          user_metadata: {
            full_name: profiles[email]?.full_name || email.split('@')[0],
          },
          created_at: new Date().toISOString(),
        };

        const session = {
          access_token: `mock_jwt_${Date.now()}`,
          token_type: 'bearer',
          user,
        };

        self._setSession(session);
        return { data: { user, session }, error: null };
      },

      async signUp({ email, password, options }) {
        await new Promise((r) => setTimeout(r, 550));
        if (!email || !password) {
          return { data: { user: null, session: null }, error: { message: 'Email dan kata sandi wajib diisi.' } };
        }

        const fullName = options?.data?.full_name || email.split('@')[0];
        const user = {
          id: `usr_${btoa(email).slice(0, 12)}`,
          email,
          user_metadata: { full_name: fullName },
          created_at: new Date().toISOString(),
        };

        try {
          const profiles = JSON.parse(localStorage.getItem(self.profilesKey) || '{}');
          profiles[email] = { id: user.id, email, full_name: fullName, created_at: new Date().toISOString() };
          localStorage.setItem(self.profilesKey, JSON.stringify(profiles));
        } catch (e) {
          console.warn('Failed saving mock profile', e);
        }

        const session = {
          access_token: `mock_jwt_${Date.now()}`,
          token_type: 'bearer',
          user,
        };

        self._setSession(session);
        return { data: { user, session }, error: null };
      },

      async signOut() {
        self._setSession(null);
        return { error: null };
      },

      async getSession() {
        const session = self._getSession();
        return { data: { session }, error: null };
      },

      async getUser() {
        const session = self._getSession();
        return { data: { user: session?.user || null }, error: null };
      },

      onAuthStateChange(callback) {
        self.subscribers.add(callback);
        const session = self._getSession();
        if (session) {
          callback('INITIAL_SESSION', session);
        }
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                self.subscribers.delete(callback);
              },
            },
          },
        };
      },
    };
  }

  from(tableName) {
    const self = this;
    return {
      select() {
        return {
          eq(column, val) {
            return {
              order() {
                return {
                  limit() {
                    return Promise.resolve({ data: [], error: null });
                  },
                };
              },
              single() {
                return Promise.resolve({ data: null, error: null });
              },
            };
          },
          order() {
            return {
              limit() {
                return Promise.resolve({ data: [], error: null });
              },
            };
          },
          limit() {
            return Promise.resolve({ data: [], error: null });
          },
        };
      },
      upsert(record) {
        return Promise.resolve({ data: record, error: null });
      },
      insert(record) {
        return Promise.resolve({ data: record, error: null });
      },
      update(record) {
        return {
          eq() {
            return Promise.resolve({ data: record, error: null });
          },
        };
      },
    };
  }
}

// Instantiate live or fallback client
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
    console.warn('⚠️ [TEGAR] Failed to initialize live Supabase client, falling back to mock client.', err);
    clientInstance = new MockSupabaseClient();
  }
} else {
  console.info('ℹ️ [TEGAR] Supabase credentials not set in .env. Initializing local reactive client.');
  clientInstance = new MockSupabaseClient();
}

export const supabase = clientInstance;

/**
 * Upsert user profile to public.profiles table
 */
export async function syncUserProfile(user, additionalData = {}) {
  if (!user || !user.id) return null;
  const fullName = additionalData.full_name || user.user_metadata?.full_name || user.email?.split('@')[0] || 'User';

  try {
    const { data, error } = await supabase
      .from('profiles')
      .upsert({
        id: user.id,
        email: user.email,
        full_name: fullName,
        updated_at: new Date().toISOString(),
        ...additionalData,
      }, { onConflict: 'id' });

    if (error) console.warn('Note: profiles table sync:', error.message);
    return data;
  } catch (err) {
    console.warn('Error during syncUserProfile:', err);
    return null;
  }
}

/**
 * Fetch and upsert device metadata to Supabase
 */
export async function syncDeviceToSupabase(userId, deviceData) {
  if (!userId || !deviceData) return null;
  try {
    const { data, error } = await supabase
      .from('devices')
      .upsert({
        user_id: userId,
        device_uid: deviceData.id || deviceData.device_uid,
        name: deviceData.name,
        hardware_type: deviceData.hardware || deviceData.hardware_type || 'NodeMCU ESP8266',
        connection_link: deviceData.connectionLink || deviceData.connection_link || 'USB COM3',
        baud_rate: deviceData.baudRate || deviceData.baud_rate || '115200 baud',
        status: deviceData.status || 'Active',
        specs: deviceData.specs || {},
        last_sync: new Date().toISOString(),
      }, { onConflict: 'user_id,device_uid' });

    if (error) console.warn('syncDeviceToSupabase note:', error.message);
    return data;
  } catch (err) {
    console.warn('Error syncing device to Supabase:', err);
    return null;
  }
}

/**
 * Fetch audit logs / events for user
 */
export async function fetchAuditEvents(userId, limit = 20) {
  try {
    let query = supabase.from('telemetry_events').select('*').order('created_at', { ascending: false }).limit(limit);
    if (userId) query = query.eq('user_id', userId);
    const { data, error } = await query;
    if (error) return [];
    return data || [];
  } catch {
    return [];
  }
}

/**
 * Save ergonomic zero-point calibration to Supabase
 */
export async function saveCalibrationOffset(userId, calibrationData) {
  if (!userId) return null;
  try {
    const { data, error } = await supabase
      .from('calibration_settings')
      .upsert({
        user_id: userId,
        baseline_distance: calibrationData.baseline_distance || 50.0,
        distance_offset: calibrationData.distance_offset || 0.0,
        pitch_offset: calibrationData.pitch_offset || 0.0,
        is_calibrated: true,
        last_calibrated_at: new Date().toISOString(),
      }, { onConflict: 'user_id' });

    if (error) console.warn('saveCalibrationOffset note:', error.message);
    return data;
  } catch (err) {
    console.warn('Error saving calibration to Supabase:', err);
    return null;
  }
}
