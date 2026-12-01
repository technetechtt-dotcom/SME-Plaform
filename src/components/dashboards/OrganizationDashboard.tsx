import { useState } from 'react';
import {
  AlertTriangleIcon,
  BarChartIcon,
  BriefcaseIcon,
  ClipboardCheckIcon,
  FileCheckIcon,
  FileTextIcon,
  HandshakeIcon,
  HomeIcon,
  LayersIcon,
  PieChartIcon,
  SearchIcon,
  TrendingUpIcon,
  UserIcon,
  WalletIcon
} from 'lucide-react';
import { DashboardShell } from '../common/DashboardShell';
import { ComingSoonPage } from '../common/ComingSoonPage';
import { NavSection } from '../common/Sidebar';
import { useOrgScope } from '../../hooks/useOrgScope';
import { OrgOverviewPage } from '../pages/organization/OrgOverviewPage';
import { ProgrammesPage } from '../pages/organization/ProgrammesPage';
import { ApplicationsPage } from '../pages/organization/ApplicationsPage';
import { ServiceProvidersPage } from '../pages/organization/ServiceProvidersPage';
import { MEReviewsPage } from '../pages/organization/MEReviewsPage';
import { FundingOverviewPage } from '../pages/organization/FundingOverviewPage';
import { OrgProfilePage } from '../pages/organization/OrgProfilePage';

interface OrganizationDashboardProps {
  onLogout: () => void;
}

const icon = 'w-5 h-5';

export function OrganizationDashboard({ onLogout }: OrganizationDashboardProps) {
  const [active, setActive] = useState('overview');
  const { organization, pendingReports, pendingSignoffs, applications } = useOrgScope();

  const sections: NavSection[] = [
    {
      items: [
        { id: 'overview', label: 'Overview', icon: <HomeIcon className={icon} /> },
        { id: 'programmes', label: 'Programmes', icon: <LayersIcon className={icon} /> },
        {
          id: 'applications',
          label: 'Applications',
          icon: <FileTextIcon className={icon} />,
          badge: applications.filter((a) => a.status === 'Pending review').length
        },
        { id: 'providers', label: 'Service providers', icon: <BriefcaseIcon className={icon} /> },
        {
          id: 'reviews',
          label: 'M&E reviews',
          icon: <FileCheckIcon className={icon} />,
          badge: pendingReports.length + pendingSignoffs.length
        }
      ]
    },
    {
      label: 'Funding & investment',
      items: [
        { id: 'funding', label: 'Funding overview', icon: <WalletIcon className={icon} /> },
        { id: 'dealflow', label: 'Deal flow', icon: <SearchIcon className={icon} /> },
        { id: 'portfolio', label: 'Portfolio', icon: <PieChartIcon className={icon} /> },
        { id: 'coinvestments', label: 'Co-investments', icon: <HandshakeIcon className={icon} /> },
        { id: 'analytics', label: 'Predictive analytics', icon: <TrendingUpIcon className={icon} /> }
      ]
    },
    {
      label: 'Impact & compliance',
      items: [
        { id: 'impact', label: 'Impact reports', icon: <BarChartIcon className={icon} /> },
        { id: 'compliance', label: 'Compliance', icon: <ClipboardCheckIcon className={icon} /> },
        { id: 'risk', label: 'Risk & alerts', icon: <AlertTriangleIcon className={icon} /> }
      ]
    },
    {
      items: [{ id: 'profile', label: 'Profile', icon: <UserIcon className={icon} /> }]
    }
  ];

  const preview = (title: string, description: string) => (
    <ComingSoonPage
      title={title}
      description={description}
      availableInstead={[
        { label: 'Go to funding overview', onClick: () => setActive('funding') },
        { label: 'Go to programmes', onClick: () => setActive('programmes') },
        { label: 'Go to M&E reviews', onClick: () => setActive('reviews') }
      ]}
    />
  );

  const renderPage = () => {
    switch (active) {
      case 'programmes':
        return <ProgrammesPage />;
      case 'applications':
        return <ApplicationsPage />;
      case 'providers':
        return <ServiceProvidersPage />;
      case 'reviews':
        return <MEReviewsPage />;
      case 'funding':
        return <FundingOverviewPage />;
      case 'dealflow':
        return preview('Deal flow', 'Investor-style deal screening will connect once capital markets APIs are enabled.');
      case 'portfolio':
        return preview('Portfolio tracking', 'Portfolio valuation and ROI tracking need investment ledger APIs.');
      case 'coinvestments':
        return preview('Co-investments', 'Syndicate and co-investment workflows are not live in this release.');
      case 'analytics':
        return preview('Predictive analytics', 'AI forecasts require the analytics service and verified historical data.');
      case 'impact':
        return preview('Impact reports', 'Government-style impact packs will publish from approved M&E and returns data.');
      case 'compliance':
        return preview('Compliance monitoring', 'Regulator-grade compliance monitoring needs verified evidence stores.');
      case 'risk':
        return preview('Risk & alerts', 'Enterprise risk alerting needs threshold rules and notification delivery.');
      case 'profile':
        return <OrgProfilePage onLogout={onLogout} />;
      default:
        return <OrgOverviewPage onNavigate={setActive} />;
    }
  };

  return (
    <DashboardShell
      role="organization"
      userName={organization.name}
      subtitle="Programme team"
      contextLabel={`${organization.shortName} · Organization portal`}
      sections={sections}
      activeItem={active}
      onNavigate={setActive}
      onLogout={onLogout}
    >
      {renderPage()}
    </DashboardShell>
  );
}
