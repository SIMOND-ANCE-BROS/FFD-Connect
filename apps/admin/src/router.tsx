import { createBrowserRouter, Navigate } from 'react-router';
import { AppLayout } from './components/AppLayout';
import { AnnouncementsPage } from './pages/AnnouncementsPage';
import { AuditLogPage } from './pages/AuditLogPage';
import { ChairpersonCompetitionsPage } from './pages/ChairpersonCompetitionsPage';
import { CommitteesPage } from './pages/CommitteesPage';
import { DisciplinesPage } from './pages/DisciplinesPage';
import { DashboardPage } from './pages/DashboardPage';
import { HealthDataAccessLogPage } from './pages/HealthDataAccessLogPage';
import { LoginPage } from './pages/LoginPage';
import { ModerationDetailPage } from './pages/ModerationDetailPage';
import { ModerationPage } from './pages/ModerationPage';
import { LicenseClaimDetailPage } from './pages/LicenseClaimDetailPage';
import { LicenseClaimsPage } from './pages/LicenseClaimsPage';
import { LicenseRenewalDetailPage } from './pages/LicenseRenewalDetailPage';
import { LicenseRenewalsPage } from './pages/LicenseRenewalsPage';
import { NewUserPage } from './pages/NewUserPage';
import { RefundsDuePage } from './pages/RefundsDuePage';
import { UserDetailPage } from './pages/UserDetailPage';
import { ClubDetailPage } from './pages/ClubDetailPage';
import { ClubsPage } from './pages/ClubsPage';
import { CompetitionDetailPage } from './pages/CompetitionDetailPage';
import { CompetitionsPage } from './pages/CompetitionsPage';
import { TrackDetailPage } from './pages/TrackDetailPage';
import { TrackImportPage } from './pages/TrackImportPage';
import { TracksPage } from './pages/TracksPage';
import { PartnerReportPage } from './pages/PartnerReportPage';
import { PartnerSearchPage } from './pages/PartnerSearchPage';
import { NewClubPage } from './pages/NewClubPage';
import { UsersPage } from './pages/UsersPage';
import { RequireAdmin } from './session/RequireAdmin';

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    path: '/',
    element: (
      <RequireAdmin>
        <AppLayout />
      </RequireAdmin>
    ),
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'users', element: <UsersPage /> },
      { path: 'users/new', element: <NewUserPage /> },
      { path: 'users/:id', element: <UserDetailPage /> },
      { path: 'clubs', element: <ClubsPage /> },
      { path: 'clubs/new', element: <NewClubPage /> },
      { path: 'clubs/:id', element: <ClubDetailPage /> },
      { path: 'competitions', element: <CompetitionsPage /> },
      { path: 'competitions/:id', element: <CompetitionDetailPage /> },
      // TEMPORARY (#801, with #787).
      { path: 'chairperson-results', element: <ChairpersonCompetitionsPage /> },
      { path: 'moderation', element: <ModerationPage /> },
      { path: 'moderation/:id', element: <ModerationDetailPage /> },
      { path: 'license-claims', element: <LicenseClaimsPage /> },
      { path: 'license-claims/:id', element: <LicenseClaimDetailPage /> },
      { path: 'partner-search', element: <PartnerSearchPage /> },
      { path: 'partner-search/reports/:id', element: <PartnerReportPage /> },
      { path: 'license-renewals', element: <LicenseRenewalsPage /> },
      { path: 'license-renewals/:id', element: <LicenseRenewalDetailPage /> },
      { path: 'refunds-due', element: <RefundsDuePage /> },
      { path: 'tracks', element: <TracksPage /> },
      { path: 'tracks/import', element: <TrackImportPage /> },
      { path: 'tracks/:id', element: <TrackDetailPage /> },
      { path: 'announcements', element: <AnnouncementsPage /> },
      { path: 'committees', element: <CommitteesPage /> },
      { path: 'disciplines', element: <DisciplinesPage /> },
      { path: 'audit-log', element: <AuditLogPage /> },
      { path: 'health-data-access-log', element: <HealthDataAccessLogPage /> },
      {
        path: 'stats',
        // Lazy: keeps @mantine/charts and recharts out of the main bundle.
        lazy: () => import('./pages/StatsPage').then((m) => ({ Component: m.StatsPage })),
      },
      {
        path: 'usage',
        // Lazy: shares the charts chunk with /stats, out of the main bundle.
        lazy: () => import('./pages/UsagePage').then((m) => ({ Component: m.UsagePage })),
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]);
