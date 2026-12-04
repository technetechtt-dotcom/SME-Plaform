import { useState, type ReactNode } from 'react';
import { CertificateVerification } from './components/CertificateVerification';
import { ApiPortal } from './components/ApiPortal';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { FeaturesPage, InvestorDemoPage, MarketingHome, PricingPage, SecurityPage, SharedPassportPage } from './components/PublicPages';
import { LoginPage } from './components/LoginPage';
import { OrganizationDashboard } from './components/dashboards/OrganizationDashboard';
import { MentorDashboard } from './components/dashboards/MentorDashboard';
import { SMEDashboard } from './components/dashboards/SMEDashboard';
import { PlatformProvider } from './contexts/PlatformContext';
import { ToastProvider } from './contexts/ToastContext';
import { Role } from './types/platform';

export function App() {
  // Authenticated API portal is the production path. Demo dashboards remain available for UI/programme demos.
  if (import.meta.env.PROD || import.meta.env.VITE_DEMO_MODE !== 'true') {
    const path = window.location.pathname.replace(/\/+$/,'') || '/';
    const params = new URLSearchParams(window.location.search);
    const shared = path.match(/^\/shared-passport\/(.+)$/);
    let publicPage: ReactNode = null;
    if (path === '/verify-certificate') publicPage = <CertificateVerification initialId={params.get('id') || ''}/>;
    else if (shared) publicPage = <SharedPassportPage token={shared[1]} />;
    else if (path === '/investor-demo') publicPage = <InvestorDemoPage />;
    else if (path === '/pricing') publicPage = <PricingPage />;
    else if (path === '/security') publicPage = <SecurityPage />;
    else if (path === '/features') publicPage = <FeaturesPage />;
    else if (path === '/' && !params.get('action') && !params.get('token')) publicPage = <MarketingHome />;
    return (
      <ToastProvider>
        <AppErrorBoundary>
          {publicPage ?? <ApiPortal />}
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
