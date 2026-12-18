import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Calendar, CalendarRange, Inbox, Users } from 'lucide-react';
import { useAuth } from './hooks/useAuth';
import { useRefreshSignals } from './hooks/useRefreshSignals';
import { signOut, updateOwnFullName, updatePassword } from './services/auth';
import { listShiftSwapRequests } from './services/swaps';
import { listAllProfilesForManager } from './services/team';
import { listUnavailabilities } from './services/unavailabilities';
import { AppShell, type NavItem } from './components/AppShell';
import { AlertBanner, LoadingSkeleton, PullToRefreshIndicator } from './components/ui';

const AccountModal = lazy(() =>
  import('./components/AccountModal').then((m) => ({ default: m.AccountModal })),
);
const AuthView = lazy(() => import('./views/AuthView').then((m) => ({ default: m.AuthView })));
const EmployeeHomeView = lazy(() =>
  import('./views/EmployeeHomeView').then((m) => ({ default: m.EmployeeHomeView })),
);
const EmployeeRequestsView = lazy(() =>
  import('./views/EmployeeRequestsView').then((m) => ({ default: m.EmployeeRequestsView })),
);
const EmployeeTeamScheduleView = lazy(() =>
  import('./views/EmployeeTeamScheduleView').then((m) => ({ default: m.EmployeeTeamScheduleView })),
);
const ManagerPlannerView = lazy(() =>
  import('./views/ManagerPlannerView').then((m) => ({ default: m.ManagerPlannerView })),
);
const ManagerRequestsView = lazy(() =>
  import('./views/ManagerRequestsView').then((m) => ({ default: m.ManagerRequestsView })),
);
const ManagerTeamView = lazy(() =>
  import('./views/ManagerTeamView').then((m) => ({ default: m.ManagerTeamView })),
);
const PendingAccountView = lazy(() =>
  import('./views/PendingAccountView').then((m) => ({ default: m.PendingAccountView })),
);

type ManagerNavId = 'planner' | 'requests' | 'team';
type EmployeeNavId = 'home' | 'team_schedule' | 'requests';

export function App() {
  const { state, refreshProfile } = useAuth();
  const [managerNav, setManagerNav] = useState<ManagerNavId>('planner');
  const [employeeNav, setEmployeeNav] = useState<EmployeeNavId>('home');
  const [refreshToken, setRefreshToken] = useState(0);
  const [pendingBadgeCount, setPendingBadgeCount] = useState(0);
  const [pendingUsersBadgeCount, setPendingUsersBadgeCount] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);

  const badgeControllerRef = useRef<AbortController | null>(null);

  const activeProfile = state.status === 'authenticated' && state.profile.isActive ? state.profile : null;

  const refreshBadges = useCallback(async () => {
    if (!activeProfile) {
      return;
    }
    badgeControllerRef.current?.abort();
    const controller = new AbortController();
    badgeControllerRef.current = controller;

    if (activeProfile.appRole === 'manager') {
      const [unavailRes, swapRes, profRes] = await Promise.all([
        listUnavailabilities(controller.signal),
        listShiftSwapRequests(controller.signal),
        listAllProfilesForManager(controller.signal),
      ]);
      if (controller.signal.aborted) return;

      const uCount = unavailRes.ok
        ? unavailRes.value.filter((u) => u.status === 'pending').length
        : 0;
      const sCount = swapRes.ok
        ? swapRes.value.filter((s) => s.status === 'pending_manager').length
        : 0;
      const pCount = profRes.ok
        ? profRes.value.filter((p) => !p.isActive).length
        : 0;

      setPendingBadgeCount(uCount + sCount);
      setPendingUsersBadgeCount(pCount);
    } else {
      const swapRes = await listShiftSwapRequests(controller.signal);
      if (controller.signal.aborted) return;
      if (swapRes.ok) {
        const incoming = swapRes.value.filter(
          (s) => s.targetEmployeeId === activeProfile.id && s.status === 'pending_colleague',
        ).length;
        const openBoard = swapRes.value.filter(
          (s) => s.status === 'open' && s.requesterId !== activeProfile.id,
        ).length;
        setPendingBadgeCount(incoming + openBoard);
        setPendingUsersBadgeCount(0);
      }
    }
  }, [activeProfile]);

  const triggerManualRefresh = useCallback(() => {
    setIsRefreshing(true);
    setRefreshToken((t) => t + 1);
    void refreshBadges().finally(() => setIsRefreshing(false));
  }, [refreshBadges]);

  useEffect(() => {
    if (activeProfile) {
      void refreshBadges();
    }
    return () => {
      badgeControllerRef.current?.abort();
    };
  }, [activeProfile, refreshBadges, refreshToken]);

  const { pullDistance, pullReady } = useRefreshSignals(
    triggerManualRefresh,
    activeProfile !== null,
  );

  const handleSignOut = async () => {
    setAccountModalOpen(false);
    await signOut();
    await refreshProfile();
  };

  const handleUpdateOwnFullName = useCallback(
    async (fullName: string) => {
      if (!activeProfile) {
        return updateOwnFullName('', fullName);
      }
      const res = await updateOwnFullName(activeProfile.id, fullName);
      if (res.ok) {
        await refreshProfile();
        setRefreshToken((t) => t + 1);
      }
      return res;
    },
    [activeProfile, refreshProfile],
  );

  const handleUpdateOwnPassword = useCallback((newPassword: string) => updatePassword(newPassword), []);

  if (state.status === 'config_error') {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <h1 style={{ margin: 0, fontSize: 18 }}>Configurazione mancante</h1>
          <AlertBanner tone="danger" message={state.error.message} />
        </div>
      </div>
    );
  }

  if (state.status === 'loading') {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <LoadingSkeleton rows={3} />
        </div>
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <h1 style={{ margin: 0, fontSize: 18 }}>Errore di caricamento</h1>
          <AlertBanner tone="danger" message={state.error.message} />
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-primary" onClick={() => void refreshProfile()}>
              Riprova
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => void handleSignOut()}>
              Esci
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (state.status === 'unauthenticated' || state.status === 'recovery') {
    return (
      <Suspense
        fallback={
          <div className="auth-page">
            <div className="auth-card">
              <LoadingSkeleton rows={3} />
            </div>
          </div>
        }
      >
        <AuthView
          recoveryMode={state.status === 'recovery'}
          onSuccess={() => void refreshProfile()}
        />
      </Suspense>
    );
  }

  const profile = state.profile;

  if (!profile.isActive) {
    return (
      <Suspense
        fallback={
          <div className="auth-page">
            <div className="auth-card">
              <LoadingSkeleton rows={3} />
            </div>
          </div>
        }
      >
        <PendingAccountView
          profile={profile}
          busy={false}
          onCheckAgain={() => void refreshProfile()}
          onSignOut={() => void handleSignOut()}
        />
      </Suspense>
    );
  }

  if (profile.appRole === 'manager') {
    const navItems: readonly NavItem[] = [
      { id: 'planner', label: 'Pianificazione', icon: <CalendarRange size={17} /> },
      {
        id: 'requests',
        label: 'Richieste',
        icon: <Inbox size={17} />,
        badgeCount: pendingBadgeCount,
      },
      {
        id: 'team',
        label: 'Team',
        icon: <Users size={17} />,
        badgeCount: pendingUsersBadgeCount,
      },
    ];

    return (
      <AppShell
        profile={profile}
        navItems={navItems}
        activeNavId={managerNav}
        onSelectNav={(id) => {
          if (id === 'planner' || id === 'requests' || id === 'team') {
            setManagerNav(id);
          }
        }}
        onRefresh={triggerManualRefresh}
        isRefreshing={isRefreshing}
        onOpenAccount={() => setAccountModalOpen(true)}
        onSignOut={() => void handleSignOut()}
      >
        <PullToRefreshIndicator pullDistance={pullDistance} pullReady={pullReady} />
        <Suspense fallback={<LoadingSkeleton rows={4} />}>
          {managerNav === 'planner' ? (
            <ManagerPlannerView
              currentUserId={profile.id}
              refreshToken={refreshToken}
              onMutated={() => void refreshBadges()}
            />
          ) : managerNav === 'requests' ? (
            <ManagerRequestsView
              refreshToken={refreshToken}
              onMutated={() => void refreshBadges()}
            />
          ) : (
            <ManagerTeamView
              currentUserId={profile.id}
              refreshToken={refreshToken}
              onMutated={() => void refreshBadges()}
            />
          )}
        </Suspense>
        <Suspense fallback={null}>
          <AccountModal
            isOpen={accountModalOpen}
            profile={profile}
            onClose={() => setAccountModalOpen(false)}
            onUpdateFullName={handleUpdateOwnFullName}
            onUpdatePassword={handleUpdateOwnPassword}
          />
        </Suspense>
      </AppShell>
    );
  }

  const employeeNavItems: readonly NavItem[] = [
    { id: 'home', label: 'I miei turni', icon: <Calendar size={17} /> },
    { id: 'team_schedule', label: 'Team', icon: <Users size={17} /> },
    {
      id: 'requests',
      label: 'Richieste',
      icon: <Inbox size={17} />,
      badgeCount: pendingBadgeCount,
    },
  ];

  return (
    <AppShell
      profile={profile}
      navItems={employeeNavItems}
      activeNavId={employeeNav}
      onSelectNav={(id) => {
        if (id === 'home' || id === 'team_schedule' || id === 'requests') {
          setEmployeeNav(id);
        }
      }}
      onRefresh={triggerManualRefresh}
      isRefreshing={isRefreshing}
      onOpenAccount={() => setAccountModalOpen(true)}
      onSignOut={() => void handleSignOut()}
    >
      <PullToRefreshIndicator pullDistance={pullDistance} pullReady={pullReady} />
      <Suspense fallback={<LoadingSkeleton rows={4} />}>
        {employeeNav === 'home' ? (
          <EmployeeHomeView
            profile={profile}
            refreshToken={refreshToken}
            onMutated={() => void refreshBadges()}
          />
        ) : employeeNav === 'team_schedule' ? (
          <EmployeeTeamScheduleView
            currentUserId={profile.id}
            currentDepartmentId={profile.departmentId}
            refreshToken={refreshToken}
          />
        ) : (
          <EmployeeRequestsView
            profile={profile}
            refreshToken={refreshToken}
            onMutated={() => void refreshBadges()}
          />
        )}
      </Suspense>
      <Suspense fallback={null}>
        <AccountModal
          isOpen={accountModalOpen}
          profile={profile}
          onClose={() => setAccountModalOpen(false)}
          onUpdateFullName={handleUpdateOwnFullName}
          onUpdatePassword={handleUpdateOwnPassword}
        />
      </Suspense>
    </AppShell>
  );
}
