import React, { Suspense, lazy } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import ErrorBoundary from './components/common/ErrorBoundary';
import { Loader2 } from 'lucide-react';

// Route-based code splitting to shrink initial bundle for fast FCP/LCP/TBT
const AuthLayout = lazy(() => import('./components/auth/AuthLayout'));
const TelemetryDashboard = lazy(() => import('./components/dashboard/TelemetryDashboard'));
const InsightsPage = lazy(() => import('./components/insights/InsightsPage'));
const DevicesPage = lazy(() => import('./components/devices/DevicesPage'));
const PreferencesPage = lazy(() => import('./components/preferences/PreferencesPage'));

function AppLoader({ message = 'Loading TEGAR IoT System...' }) {
  return (
    <div className="min-h-screen bg-[#0c0d14] flex flex-col items-center justify-center text-zinc-300">
      <div className="relative w-14 h-14 rounded-full overflow-hidden flex items-center justify-center bg-gradient-to-br from-[#28293F] to-[#9764E9] shadow-xl shadow-[#9764E9]/30 mb-4 animate-pulse">
        <img
          src="/assets/logo-tegar.webp"
          alt="TEGAR Logo"
          width="56"
          height="56"
          decoding="async"
          className="w-full h-full object-cover"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
        />
      </div>
      <div className="flex items-center gap-2 text-sm font-medium text-zinc-400 font-sans">
        <Loader2 className="w-4 h-4 animate-spin text-[#9764E9]" />
        <span>{message}</span>
      </div>
    </div>
  );
}

function AppContent() {
  const { currentView, loading, user, navigateTo } = useAuth();

  if (loading) {
    return <AppLoader />;
  }

  const handleTabNavigate = (tab) => {
    if (tab === 'Dashboard' || tab === 'Overview') navigateTo('dashboard');
    else if (tab === 'Insights') navigateTo('insights');
    else if (tab === 'Devices') navigateTo('devices');
    else if (tab === 'Preferences') navigateTo('preferences');
  };

  // Strict Auth Guard: Unauthenticated users can ONLY see AuthLayout (Login or Register)
  if (!user) {
    return (
      <Suspense fallback={<AppLoader />}>
        <AuthLayout />
      </Suspense>
    );
  }

  let viewComponent;
  if (currentView === 'devices') {
    viewComponent = <DevicesPage onNavigateTab={handleTabNavigate} />;
  } else if (currentView === 'insights') {
    viewComponent = <InsightsPage onNavigateTab={handleTabNavigate} />;
  } else if (currentView === 'preferences') {
    viewComponent = <PreferencesPage onNavigateTab={handleTabNavigate} />;
  } else {
    viewComponent = <TelemetryDashboard onNavigateTab={handleTabNavigate} />;
  }

  return <Suspense fallback={<AppLoader />}>{viewComponent}</Suspense>;
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </ErrorBoundary>
  );
}
