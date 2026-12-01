import { useState } from 'react';
import { ApiPortal } from './components/ApiPortal';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { LoginPage } from './components/LoginPage';
import { OrganizationDashboard } from './components/dashboards/OrganizationDashboard';
import { MentorDashboard } from './components/dashboards/MentorDashboard';
import { SMEDashboard } from './components/dashboards/SMEDashboard';
import { PlatformProvider } from './contexts/PlatformContext';
import { ToastProvider } from './contexts/ToastContext';
import { Role } from './types/platform';

export function App() {
  // Authenticated API portal is the production path. Demo dashboards remain available for UI/programme demos.
  if (import.meta.env.VITE_DEMO_MODE !== 'true') {
    return (
      <ToastProvider>
        <AppErrorBoundary>
          <ApiPortal />
        </AppErrorBoundary>
      </ToastProvider>
    );
  }
  return (
    <ToastProvider>
      <AppErrorBoundary>
        <DemoApp />
      </AppErrorBoundary>
    </ToastProvider>
  );
}

function DemoApp() {
  const [role, setRole] = useState<Role | null>(null);
  const logout = () => setRole(null);

  return (
    <PlatformProvider>
      {role === null && <LoginPage onLogin={setRole} />}
      {role === 'organization' && <OrganizationDashboard onLogout={logout} />}
      {role === 'mentor' && <MentorDashboard onLogout={logout} />}
      {role === 'beneficiary' && <SMEDashboard onLogout={logout} />}
    </PlatformProvider>
  );
}
