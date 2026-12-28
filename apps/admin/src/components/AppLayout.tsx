import {
  ActionIcon,
  AppShell,
  Box,
  Burger,
  Button,
  Divider,
  Group,
  Image,
  ScrollArea,
  Stack,
  Text,
  useComputedColorScheme,
  useMantineColorScheme,
  VisuallyHidden,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useQuery } from '@tanstack/react-query';
import { Fragment, useEffect, useRef } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import {
  pendingClaimsCountQuery,
  pendingCountQuery,
  pendingPartnerCountQuery,
  pendingRenewalsCountQuery,
  topTurnierStatusQuery,
} from '../api/queries';
import { useSession } from '../session/sessionStore';
import { signOut } from '../session/sessionSync';
import { GlobalSearch } from './GlobalSearch';

/** Optional pages, shown only when the API says they are available. */
type Feature = 'topturnier';

interface NavPage {
  to: string;
  label: string;
  feature?: Feature;
}

interface NavSection extends NavPage {
  /** Total of the pending requests, shown as a badge. */
  badge?: 'requests';
  /** Related pages, listed under the section while one of its pages is open. */
  children?: readonly NavPage[];
}

/**
 * Menu of the back-office, in display order (#1418): one entry per daily task,
 * its related pages as children. Every page of the router is in this list.
 */
export const NAV_SECTIONS: readonly NavSection[] = [
  {
    to: '/',
    label: 'À traiter',
    badge: 'requests',
    children: [
      { to: '/license-renewals', label: 'Renouvellements' },
      { to: '/license-claims', label: 'Preuves de licence' },
      { to: '/moderation', label: 'Modération des musiques' },
      { to: '/partner-search', label: 'Recherche de partenaire' },
    ],
  },
  { to: '/users', label: 'Personnes' },
  { to: '/clubs', label: 'Clubs', children: [{ to: '/committees', label: 'Comités' }] },
  {
    to: '/competitions',
    label: 'Compétitions',
    children: [
      { to: '/refunds-due', label: 'Remboursements dus' },
      // TEMPORARY (#801, with #787): only when the backend enables it.
      {
        to: '/chairperson-results',
        label: 'Compétitions récentes (chairperson)',
        feature: 'topturnier',
      },
    ],
  },
  { to: '/tracks', label: 'Musiques' },
  { to: '/announcements', label: 'Annonces' },
  {
    to: '/stats',
    label: 'Chiffres',
    children: [
      { to: '/stats', label: 'Statistiques' },
      { to: '/usage', label: "Usage de l'app" },
    ],
  },
  {
    to: '/disciplines',
    label: 'Réglages et journaux',
    children: [
      { to: '/disciplines', label: 'Disciplines' },
      { to: '/audit-log', label: "Journal d'audit" },
      { to: '/health-data-access-log', label: 'Accès données de santé' },
    ],
  },
];

/** Consulted now and then: set apart from the daily entries by a line. */
const FIRST_OCCASIONAL_ENTRY = '/stats';

const HEADER_HEIGHT = 'calc(3.5rem + env(safe-area-inset-top))';

const isUnder = (pathname: string, to: string) =>
  pathname === to || (to !== '/' && pathname.startsWith(`${to}/`));

const isSectionOpen = (pathname: string, section: NavSection) =>
  isUnder(pathname, section.to) ||
  (section.children ?? []).some((page) => isUnder(pathname, page.to));

/**
 * Browser tab title: the name of the menu page, the closest one for a record.
 * Never the name of the person shown: it would stay in the browser history.
 */
export function documentTitle(pathname: string): string {
  const page = NAV_SECTIONS.flatMap((section) => [...(section.children ?? []), section])
    .filter(({ to }) => isUnder(pathname, to))
    .sort((a, b) => b.to.length - a.to.length)[0];
  return page ? `${page.label} — FFD Connect` : 'FFD Connect — Administration';
}

function MenuLink({
  page,
  current,
  open = false,
  sub = false,
  badge = 0,
  onClick,
}: {
  page: NavPage;
  /** The page shown right now. */
  current: boolean;
  /** One of the section's pages is shown. */
  open?: boolean;
  sub?: boolean;
  badge?: number;
  onClick: () => void;
}) {
  return (
    <Link
      to={page.to}
      className={sub ? 'app-nav-link app-nav-link-sub' : 'app-nav-link'}
      data-active={current || open || undefined}
      aria-current={current ? 'page' : undefined}
      onClick={onClick}
    >
      <span className="app-nav-label">{page.label}</span>
      {badge > 0 && (
        <span className="app-nav-badge app-tabular">
          {badge}
          <VisuallyHidden> en attente</VisuallyHidden>
        </span>
      )}
    </Link>
  );
}

function ColorSchemeToggle() {
  const { setColorScheme } = useMantineColorScheme();
  const computed = useComputedColorScheme('light', {
    getInitialValueInEffect: true,
  });
  const dark = computed === 'dark';
  return (
    <ActionIcon
      variant="subtle"
      color="white"
      size="lg"
      aria-label={dark ? 'Passer en thème clair' : 'Passer en thème sombre'}
      onClick={() => setColorScheme(dark ? 'light' : 'dark')}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {dark ? (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
          </>
        ) : (
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        )}
      </svg>
    </ActionIcon>
  );
}

export function AppLayout() {
  const user = useSession((s) => s.user);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [navOpened, { toggle: toggleNav, close: closeNav }] = useDisclosure(false);
  const pending = useQuery(pendingCountQuery);
  const { refetch } = pending;
  const renewals = useQuery(pendingRenewalsCountQuery);
  const { refetch: refetchRenewals } = renewals;
  const claims = useQuery(pendingClaimsCountQuery);
  const { refetch: refetchClaims } = claims;
  const partners = useQuery(pendingPartnerCountQuery);
  const { refetch: refetchPartners } = partners;
  // Refreshed on navigation (and invalidated after a decision), never polled:
  // every request wakes the scale-to-zero backend.
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    void refetch();
    void refetchRenewals();
    void refetchClaims();
    void refetchPartners();
  }, [pathname, refetch, refetchRenewals, refetchClaims, refetchPartners]);
  useEffect(() => {
    document.title = documentTitle(pathname);
    // Signing out leaves the layout: the login page keeps the general title.
    return () => {
      document.title = documentTitle('');
    };
  }, [pathname]);
  // On a phone the menu covers the page: any navigation (link, back button) closes it.
  useEffect(() => {
    closeNav();
  }, [pathname, closeNav]);

  // Configuration only, read once per session: the API never reaches the site for it.
  const topTurnier = useQuery(topTurnierStatusQuery);
  const features: Record<Feature, boolean> = {
    topturnier: topTurnier.data?.enabled === true,
  };

  // No total while a queue is unknown: a smaller number would look like the truth.
  const known = [pending.data, claims.data, renewals.data, partners.data];
  const requests = known.every((d) => d !== undefined)
    ? known.reduce((sum, d) => sum + (d?.count ?? 0), 0)
    : 0;
  const fullName = [user?.firstName, user?.lastName].filter(Boolean).join(' ');
  const logout = () => {
    signOut();
    navigate('/login', { replace: true });
  };

  const brand = (
    <Group gap="xs" wrap="nowrap" miw={0}>
      <Image src="/icons/icon-192.png" alt="" w={30} h={30} radius="sm" />
      <Box miw={0} lh={1.15}>
        <Text fw={700} size="md" truncate>
          FFD Connect
        </Text>
        <Text size="xs" c="rgba(255,255,255,0.75)" truncate>
          Administration
        </Text>
      </Box>
    </Group>
  );

  return (
    <AppShell
      // The header only carries the burger: on a computer the menu holds everything.
      header={{ height: { base: HEADER_HEIGHT, sm: 0 } }}
      navbar={{
        width: 248,
        breakpoint: 'sm',
        collapsed: { mobile: !navOpened },
      }}
      padding={{ base: 'sm', sm: 'lg' }}
    >
      <AppShell.Header
        hiddenFrom="sm"
        withBorder={false}
        bg="var(--app-header-bg)"
        c="white"
        pt="env(safe-area-inset-top)"
        style={{ borderBottom: '1px solid rgba(255,255,255,0.15)' }}
      >
        <Group h="100%" px="xs" gap="xs" wrap="nowrap">
          <Burger
            opened={navOpened}
            onClick={toggleNav}
            size="sm"
            color="white"
            aria-label={navOpened ? 'Fermer le menu' : 'Ouvrir le menu'}
            aria-expanded={navOpened}
            aria-controls="admin-navbar"
          />
          {brand}
        </Group>
      </AppShell.Header>
      <AppShell.Navbar
        id="admin-navbar"
        aria-label="Menu principal"
        component="nav"
        className="app-nav"
        withBorder={false}
      >
        <AppShell.Section
          visibleFrom="sm"
          p="md"
          pt="calc(var(--mantine-spacing-md) + env(safe-area-inset-top))"
        >
          {brand}
        </AppShell.Section>
        <AppShell.Section grow component={ScrollArea} px="sm" py={{ base: 'sm', sm: 0 }}>
          <Stack gap={2}>
            {NAV_SECTIONS.map((section) => {
              const pages = (section.children ?? []).filter(
                (page) => !page.feature || features[page.feature],
              );
              const open = isSectionOpen(pathname, section);
              // A section that opens on its first child leaves « current page » to it.
              const ownPage = !pages.some((page) => page.to === section.to);
              return (
                <Fragment key={section.label}>
                  {section.to === FIRST_OCCASIONAL_ENTRY && (
                    <Divider my="xs" color="rgba(255,255,255,0.2)" />
                  )}
                  <MenuLink
                    page={section}
                    current={ownPage && isUnder(pathname, section.to)}
                    open={open}
                    badge={section.badge ? requests : 0}
                    onClick={closeNav}
                  />
                  {open && pages.length > 0 && (
                    <Stack gap={2} role="group" aria-label={section.label}>
                      {pages.map((page) => (
                        <MenuLink
                          key={page.to}
                          page={page}
                          sub
                          current={isUnder(pathname, page.to)}
                          onClick={closeNav}
                        />
                      ))}
                    </Stack>
                  )}
                </Fragment>
              );
            })}
          </Stack>
        </AppShell.Section>
        <AppShell.Section
          p="sm"
          pb="calc(var(--mantine-spacing-sm) + env(safe-area-inset-bottom))"
          style={{ borderTop: '1px solid rgba(255,255,255,0.2)' }}
        >
          <Group justify="space-between" wrap="nowrap" gap="xs">
            <Text size="sm" truncate pl={4}>
              {fullName}
            </Text>
            <ColorSchemeToggle />
          </Group>
          <Button
            variant="outline"
            color="white"
            size="xs"
            fullWidth
            mt="xs"
            onClick={logout}
            style={{ borderColor: 'rgba(255,255,255,0.45)' }}
          >
            Déconnexion
          </Button>
        </AppShell.Section>
      </AppShell.Navbar>
      <AppShell.Main
        bg="var(--app-canvas)"
        className="app-main"
        pb="calc(var(--mantine-spacing-lg) + env(safe-area-inset-bottom))"
      >
        <Box maw={1400} mx="auto">
          <GlobalSearch />
          <Outlet />
        </Box>
      </AppShell.Main>
    </AppShell>
  );
}
