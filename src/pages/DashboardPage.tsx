import React, { Suspense, lazy } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth, isProfileSuspended } from '@/src/context/AuthContext';
import { ShieldAlert, LogOut } from 'lucide-react';
import { isLoggingOutInProgress } from '@/src/lib/sessionSecurity';
import { DashboardPageSkeleton } from '@/components/common/SkeletonLoader';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';

function lazyDashboardWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  roleKey: string
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    const key = `locatrust_dash_retry_${roleKey}`;
    try {
      const res = await factory();
      sessionStorage.removeItem(key);
      return res;
    } catch (err: any) {
      if (isLoggingOutInProgress()) {
        return { default: (() => null) as unknown as T };
      }
      console.warn(`[LocaTrust] Erreur chargement dashboard ${roleKey}, nouvelle tentative immédiate...`, err);

      // Tentative de rattrapage immédiat (résout les micro-coupures réseau)
      try {
        await new Promise((r) => setTimeout(r, 150));
        const retryRes = await factory();
        sessionStorage.removeItem(key);
        return retryRes;
      } catch (retryErr) {
        console.warn(`[LocaTrust] Échec second chargement dashboard ${roleKey}:`, retryErr);
      }

      const hasRetried = sessionStorage.getItem(key);
      if (!hasRetried && typeof window !== 'undefined') {
        sessionStorage.setItem(key, '1');
        if ('caches' in window) {
          try {
            const names = await caches.keys();
            await Promise.all(names.map((n) => caches.delete(n)));
          } catch {}
        }
        window.location.reload();
      }

      // Au lieu de throw err (ce qui déclencherait le flash de l'ErrorBoundary rouge),
      // on renvoie le Skeleton élégant pendant que le rechargement s'exécute en arrière-plan.
      return { default: (() => <DashboardPageSkeleton />) as unknown as T };
    }
  });
}

// Lazy loading ciblé par rôle pour diviser par 4 le poids du dashboard
const TenantDashboardPage = lazyDashboardWithRetry(() => import('@/app/(locataire)/dashboard/page'), 'tenant');
const ProprietaireDashboardPage = lazyDashboardWithRetry(() => import('@/app/(proprietaire)/dashboard/page'), 'proprietaire');
const AgencyDashboardPage = lazyDashboardWithRetry(() => import('@/app/(agence)/dashboard/page'), 'agence');
const AdminDashboardPage = lazyDashboardWithRetry(() => import('@/app/(admin)/dashboard/page'), 'admin');

export const DashboardPage: React.FC = () => {
  const { user, profile, loading, signOut } = useAuth();
  const navigate = useNavigate();

  const handleExitToLanding = async () => {
    try {
      await signOut();
    } catch (e) {
      console.warn('SignOut error:', e);
    }
    navigate('/login', { replace: true });
  };

  // Si l'utilisateur est en cours de déconnexion ou n'est plus authentifié, rediriger proprement sans jamais tenter de charger un autre dashboard
  if (isLoggingOutInProgress() || (!loading && !user)) {
    return <Navigate to="/login" replace />;
  }

  // Si le profil est encore en cours de chargement depuis Supabase, afficher le skeleton
  if (loading || !profile) {
    return <DashboardPageSkeleton />;
  }

  // Blocage strict si le compte a été suspendu par l'administration dans Supabase
  if (profile.role !== 'admin' && isProfileSuspended(profile)) {
    const reasonText =
      profile.suspension_reason ||
      (profile.rejection_reason?.startsWith('SUSPENDED_BY_ADMIN:')
        ? profile.rejection_reason.replace('SUSPENDED_BY_ADMIN:', '').trim()
        : '');

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 sm:p-6 font-sans">
        <div className="max-w-md w-full bg-white rounded-3xl border border-rose-200 shadow-xl p-6 sm:p-8 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-black text-slate-900">Compte suspendu</h1>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            Votre compte LocaTrust a été temporairement suspendu par l'administration. L'accès à votre espace est désactivé jusqu'à réactivation.
          </p>
          {reasonText && (
            <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800">
              Motif : {reasonText}
            </div>
          )}
          <button
            type="button"
            onClick={handleExitToLanding}
            className="w-full py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Se déconnecter</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <Suspense fallback={<DashboardPageSkeleton />}>
        {profile.role === 'admin' ? (
          <AdminDashboardPage currentRole="admin" onExitToLanding={handleExitToLanding} />
        ) : profile.account_type === 'proprietaire' ? (
          <ProprietaireDashboardPage currentRole="proprietaire" isDemo={false} onExitToLanding={handleExitToLanding} />
        ) : profile.account_type === 'agence' ? (
          <AgencyDashboardPage currentRole="agence" isDemo={false} onExitToLanding={handleExitToLanding} />
        ) : (
          <TenantDashboardPage currentRole="locataire" isDemo={false} onExitToLanding={handleExitToLanding} />
        )}
      </Suspense>
    </ErrorBoundary>
  );
};
