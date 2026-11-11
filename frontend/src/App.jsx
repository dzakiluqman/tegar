import React from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import AuthLayout from './components/auth/AuthLayout';
import TelemetryDashboard from './components/dashboard/TelemetryDashboard';
import InsightsPage from './components/insights/InsightsPage';
import DevicesPage from './components/devices/DevicesPage';
import PreferencesPage from './components/preferences/PreferencesPage';
import ErrorBoundary from './components/common/ErrorBoundary';
import { Loader2 } from 'lucide-react';

function AppContent() {
  const { currentView, loading, user, navigateTo } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0c0d14] flex flex-col items-center justify-center text-zinc-300">
        <div className="relative w-14 h-14 rounded-full overflow-hidden flex items-center justify-center bg-gradient-to-br from-[#28293F] to-[#9764E9] shadow-xl shadow-[#9764E9]/30 mb-4 animate-pulse">
          <img
            src="/assets/logo tegar background gradient.png"
            alt="TEGAR Logo"
            className="w-full h-full object-cover"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
        </div>
        <div className="flex items-center gap-2 text-sm font-medium text-zinc-400 font-sans">
          <Loader2 className="w-4 h-4 animate-spin text-[#9764E9]" />
          <span>Loading TEGAR IoT System...</span>
        </div>
      </div>
    );
  }

  // Strict Auth Guard: Unauthenticated users can ONLY see AuthLayout (Login or Register)
  if (!user) {
    return <AuthLayout />;
  }

  // Protected Routes for Authenticated Users:
  // Route: /devices
  if (currentView === 'devices') {
    return (
      <DevicesPage
        onNavigateTab={(tab) => {
          if (tab === 'Dashboard' || tab === 'Overview') navigateTo('dashboard');
          else if (tab === 'Insights') navigateTo('insights');
          else if (tab === 'Devices') navigateTo('devices');
          else if (tab === 'Preferences') navigateTo('preferences');
        }}
      />
    );
  }

  // Route: /insights
  if (currentView === 'insights') {
    return (
      <InsightsPage
        onNavigateTab={(tab) => {
          if (tab === 'Dashboard' || tab === 'Overview') navigateTo('dashboard');
          else if (tab === 'Devices') navigateTo('devices');
          else if (tab === 'Insights') navigateTo('insights');
          else if (tab === 'Preferences') navigateTo('preferences');
        }}
      />
    );
  }

  // Route: /preferences
  if (currentView === 'preferences') {
    return (
      <PreferencesPage
        onNavigateTab={(tab) => {
          if (tab === 'Dashboard' || tab === 'Overview') navigateTo('dashboard');
          else if (tab === 'Insights') navigateTo('insights');
          else if (tab === 'Devices') navigateTo('devices');
          else if (tab === 'Preferences') navigateTo('preferences');
        }}
      />
    );
  }

  // Route: /dashboard (Default authenticated view)
  return (
    <TelemetryDashboard
      onNavigateTab={(tab) => {
        if (tab === 'Dashboard' || tab === 'Overview') navigateTo('dashboard');
        else if (tab === 'Insights') navigateTo('insights');
        else if (tab === 'Devices') navigateTo('devices');
        else if (tab === 'Preferences') navigateTo('preferences');
      }}
    />
  );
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
