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
        await new Promise((r) => setTimeout(r, 650));
        if (!email || !password) {
          return { data: { user: null, session: null }, error: { message: 'Email dan kata sandi wajib diisi.' } };
        }
        if (password.length < 6) {
          return { data: { user: null, session: null }, error: { message: 'Kredensial tidak valid. Kata sandi minimal 6 karakter.' } };
        }

        // Retrieve existing mock profile if available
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
        await new Promise((r) => setTimeout(r, 750));
        if (!email || !password) {
          return { data: { user: null, session: null }, error: { message: 'Email dan kata sandi wajib diisi.' } };
        }
        if (password.length < 6) {
          return { data: { user: null, session: null }, error: { message: 'Kata sandi minimal 6 karakter.' } };
        }

        const fullName = options?.data?.full_name || email.split('@')[0];
        const user = {
          id: `usr_${btoa(email).slice(0, 12)}`,
          email,
          user_metadata: {
            full_name: fullName,
          },
          created_at: new Date().toISOString(),
        };

        // Save profile
        try {
          const profiles = JSON.parse(localStorage.getItem(self.profilesKey) || '{}');
          profiles[email] = {
            id: user.id,
            email,
            full_name: fullName,
            created_at: new Date().toISOString(),
          };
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
        await new Promise((r) => setTimeout(r, 200));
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
        // Fire initial event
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
          async eq(column, val) {
            try {
              const profiles = JSON.parse(localStorage.getItem(self.profilesKey) || '{}');
              const match = Object.values(profiles).find((p) => p[column] === val);
              return { data: match ? [match] : [], error: null };
            } catch {
              return { data: [], error: null };
            }
          },
          async single() {
            const session = self._getSession();
            if (!session?.user) return { data: null, error: { message: 'Not found' } };
            return {
              data: {
                id: session.user.id,
                email: session.user.email,
                full_name: session.user.user_metadata?.full_name || session.user.email.split('@')[0],
              },
              error: null,
            };
          },
        };
      },
      async upsert(record) {
        try {
          const profiles = JSON.parse(localStorage.getItem(self.profilesKey) || '{}');
          if (record.email) {
            profiles[record.email] = { ...(profiles[record.email] || {}), ...record };
            localStorage.setItem(self.profilesKey, JSON.stringify(profiles));
          }
          return { data: record, error: null };
        } catch (e) {
          return { data: null, error: e };
        }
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
  console.info(
    'ℹ️ [TEGAR] Supabase credentials not set in .env. Initializing local reactive client for offline development and testing.'
  );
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

    if (error) {
      console.warn('Note: profiles table sync:', error.message);
    }
    return data;
  } catch (err) {
    console.warn('Error during syncUserProfile:', err);
    return null;
  }
}
