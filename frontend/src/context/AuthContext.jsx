import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { supabase, isSupabaseConfigured, syncUserProfile } from '../lib/supabase';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  // View state: 'login' | 'register' | 'dashboard' | 'insights' | 'devices' | 'preferences'
  const determineInitialView = () => {
    const path = window.location.pathname.toLowerCase();
    if (path === '/register') return 'register';
    if (path === '/login') return 'login';
    if (path === '/insights') return 'insights';
    if (path === '/devices') return 'devices';
    if (path === '/preferences') return 'preferences';
    return 'dashboard';
  };

  const [currentView, setCurrentView] = useState(determineInitialView);

  // Fetch or refresh user profile from public.profiles
  const fetchProfile = useCallback(async (userId, fallbackEmail = '') => {
    if (!userId) {
      setProfile(null);
      return null;
    }
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single();

      if (!error && data) {
        setProfile(data);
        return data;
      } else {
        // Fallback to metadata
        const fallback = {
          id: userId,
          email: fallbackEmail,
          full_name: fallbackEmail ? fallbackEmail.split('@')[0] : 'Operator',
        };
        setProfile(fallback);
        return fallback;
      }
    } catch {
      const fallback = {
        id: userId,
        email: fallbackEmail,
        full_name: fallbackEmail ? fallbackEmail.split('@')[0] : 'Operator',
      };
      setProfile(fallback);
      return fallback;
    }
  }, []);

  // Synchronize browser URL bar and view state smoothly
  const navigateTo = useCallback((target) => {
    let viewName = 'login';
    let urlPath = '/login';

    if (target === 'register' || target === '/register') {
      viewName = 'register';
      urlPath = '/register';
    } else if (target === 'dashboard' || target === '/dashboard' || target === 'overview' || target === '/overview') {
      viewName = 'dashboard';
      urlPath = '/dashboard';
    } else if (target === 'insights' || target === '/insights') {
      viewName = 'insights';
      urlPath = '/insights';
    } else if (target === 'devices' || target === '/devices') {
      viewName = 'devices';
      urlPath = '/devices';
    } else if (target === 'preferences' || target === '/preferences') {
      viewName = 'preferences';
      urlPath = '/preferences';
    } else {
      viewName = 'login';
      urlPath = '/login';
    }

    setCurrentView(viewName);
    if (window.location.pathname !== urlPath) {
      window.history.pushState({ view: viewName }, '', urlPath);
    }
  }, []);

  // Handle browser back/forward buttons
  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname.toLowerCase();
      if (path === '/register') setCurrentView('register');
      else if (path === '/insights') setCurrentView('insights');
      else if (path === '/devices') setCurrentView('devices');
      else if (path === '/preferences') setCurrentView('preferences');
      else if (path === '/dashboard') setCurrentView('dashboard');
      else setCurrentView('login');
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Initial session check & auth state listener
  useEffect(() => {
    let mounted = true;

    async function initializeAuth() {
      try {
        const { data: { session: initialSession }, error } = await supabase.auth.getSession();
        if (error) {
          console.warn('Error fetching Supabase session:', error.message);
        }
        if (mounted) {
          setSession(initialSession);
          setUser(initialSession?.user || null);
          if (initialSession?.user) {
            await fetchProfile(initialSession.user.id, initialSession.user.email);
            // If already logged in and at /login or /register, navigate to dashboard
            const path = window.location.pathname.toLowerCase();
            if (path === '/login' || path === '/register' || path === '/') {
              navigateTo('dashboard');
            }
          }
        }
      } catch (err) {
        console.error('Auth initialization error:', err);
      } finally {
        if (mounted) setLoading(false);
      }
    }

    initializeAuth();

    // Subscribe to Supabase auth events
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, newSession) => {
      if (!mounted) return;
      setSession(newSession);
      const currentUser = newSession?.user || null;
      setUser(currentUser);

      if (currentUser) {
        await fetchProfile(currentUser.id, currentUser.email);
      } else {
        setProfile(null);
      }
    });

    return () => {
      mounted = false;
      if (subscription?.unsubscribe) {
        subscription.unsubscribe();
      }
    };
  }, [fetchProfile, navigateTo]);

  // Sign In implementation
  const signIn = async ({ email, password, rememberMe = false }) => {
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        return { data: null, error };
      }

      if (rememberMe) {
        localStorage.setItem('tegar_remember_email', email.trim());
      } else {
        localStorage.removeItem('tegar_remember_email');
      }

      if (data?.user) {
        setUser(data.user);
        setSession(data.session);
        await fetchProfile(data.user.id, data.user.email);
        navigateTo('dashboard');
      }

      return { data, error: null };
    } catch (err) {
      return {
        data: null,
        error: { message: err?.message || 'Terjadi kesalahan sistem saat mencoba login.' },
      };
    }
  };

  // Sign Up implementation
  const signUp = async ({ email, password, fullName }) => {
    try {
      const cleanEmail = email.trim();
      const cleanName = fullName.trim();

      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: {
            full_name: cleanName,
          },
        },
      });

      if (error) {
        return { data: null, error };
      }

      // Map into public.profiles schema immediately as client-side backup
      if (data?.user) {
        await syncUserProfile(data.user, { full_name: cleanName });
        setUser(data.user);
        setSession(data.session);
        await fetchProfile(data.user.id, cleanEmail);

        // Email confirmation is disabled in Supabase, navigate directly to dashboard
        if (data.session) {
          navigateTo('dashboard');
        } else if (data.user) {
          // If session wasn't directly created in response, immediately sign in with the new credentials
          const signInRes = await supabase.auth.signInWithPassword({
            email: cleanEmail,
            password,
          });
          if (signInRes.data?.session) {
            setUser(signInRes.data.user);
            setSession(signInRes.data.session);
            await fetchProfile(signInRes.data.user.id, cleanEmail);
          }
          navigateTo('dashboard');
        }
      }

      return { data, error: null };
    } catch (err) {
      return {
        data: null,
        error: { message: err?.message || 'Failed to create new account.' },
      };
    }
  };

  // Sign Out implementation
  const signOut = async () => {
    try {
      await supabase.auth.signOut();
      setUser(null);
      setSession(null);
      setProfile(null);
      navigateTo('login');
    } catch (err) {
      console.error('Sign out error:', err);
      // Force local clean
      setUser(null);
      setSession(null);
      setProfile(null);
      navigateTo('login');
    }
  };

  const value = {
    user,
    session,
    profile,
    loading,
    currentView,
    setCurrentView,
    navigateTo,
    signIn,
    signUp,
    signOut,
    refreshProfile: () => user && fetchProfile(user.id, user.email),
    isConfigured: isSupabaseConfigured(),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
