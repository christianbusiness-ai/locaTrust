import React, { useState, useEffect, Suspense, lazy } from 'react';
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useNavigate,
  useParams
} from 'react-router-dom';
import { AuthProvider, useAuth } from '@/src/context/AuthContext';
import { ProtectedRoute } from '@/src/components/auth/ProtectedRoute';
import { UserRole } from '@/types/database.types';

import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { LoginPage } from '@/src/pages/LoginPage';
import { isLoggingOutInProgress, isSessionExpired } from '@/src/lib/sessionSecurity';
import { SkeletonDevDiagnosticBadge } from '@/components/common/SkeletonLoader';

// Helper de chargement dynamique avec purge de cache automatique lors des déploiements
function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  chunkName: string
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    const sessionKey = `locatrust_retry_${chunkName}`;
    try {
      const res = await factory();
      sessionStorage.removeItem(sessionKey);
      return res;
    } catch (err: any) {
      if (isLoggingOutInProgress()) {
        return { default: (() => null) as unknown as T };
      }
      console.warn(`[LocaTrust] Erreur chargement bundle ${chunkName}, nouvelle tentative immédiate...`, err);

      try {
        await new Promise((r) => setTimeout(r, 150));
        const retryRes = await factory();
        sessionStorage.removeItem(sessionKey);
        return retryRes;
      } catch (retryErr) {
        console.warn(`[LocaTrust] Échec second chargement bundle ${chunkName}:`, retryErr);
      }

      const hasRetried = sessionStorage.getItem(sessionKey);
      if (!hasRetried && typeof window !== 'undefined') {
        sessionStorage.setItem(sessionKey, '1');
        if ('caches' in window) {
          try {
            const names = await caches.keys();
            await Promise.all(names.map((n) => caches.delete(n)));
          } catch {}
        }
        window.location.reload();
      }

      // Évite de propager l'erreur pour ne pas flasher la boîte rouge d'erreur
      return { default: (() => null) as unknown as T };
    }
  });
}

// Code Splitting / Lazy Loading résistant aux rechargements sur mobile (LoginPage est statique pour transition instantanée 0ms à la déconnexion)
const RegisterPage = lazyWithRetry(() => import('@/src/pages/RegisterPage').then(m => ({ default: m.RegisterPage })), 'register');
const VerifyEmailPage = lazyWithRetry(() => import('@/src/pages/VerifyEmailPage').then(m => ({ default: m.VerifyEmailPage })), 'verifyEmail');
const ForgotPasswordPage = lazyWithRetry(() => import('@/src/pages/ForgotPasswordPage').then(m => ({ default: m.ForgotPasswordPage })), 'forgotPw');
const ResetPasswordPage = lazyWithRetry(() => import('@/src/pages/ResetPasswordPage').then(m => ({ default: m.ResetPasswordPage })), 'resetPw');
const ProfilePage = lazyWithRetry(() => import('@/src/pages/ProfilePage').then(m => ({ default: m.ProfilePage })), 'profile');
const PrivacyPolicyPage = lazyWithRetry(() => import('@/src/pages/PrivacyPolicyPage').then(m => ({ default: m.PrivacyPolicyPage })), 'privacy');
const TermsPage = lazyWithRetry(() => import('@/src/pages/TermsPage').then(m => ({ default: m.TermsPage })), 'terms');
const DashboardPage = lazyWithRetry(() => import('@/src/pages/DashboardPage').then(m => ({ default: m.DashboardPage })), 'dashboard');
const DocumentVerificationView = lazyWithRetry(() => import('@/components/verification/DocumentVerificationView').then(m => ({ default: m.DocumentVerificationView })), 'docVerify');
const RegisterModal = lazyWithRetry(() => import('@/components/auth/RegisterModal').then(m => ({ default: m.RegisterModal })), 'regModal');
const LoginModal = lazyWithRetry(() => import('@/components/auth/LoginModal').then(m => ({ default: m.LoginModal })), 'loginModal');
const PlatformGuideModule = lazyWithRetry(() => import('@/components/landing/PlatformGuideModule').then(m => ({ default: m.PlatformGuideModule })), 'platformGuide');
const PublicPropertyPage = lazyWithRetry(() => import('@/components/landing/PublicPropertyPage').then(m => ({ default: m.PublicPropertyPage })), 'publicProperty');
const LandingPageView = lazyWithRetry(() => import('@/components/landing/LandingPageView').then(m => ({ default: m.LandingPageView })), 'landingPage');
const GlobalCallModal = lazyWithRetry(() => import('@/components/common/GlobalCallModal').then(m => ({ default: m.GlobalCallModal })), 'globalCallModal');

import { TopProgressBar } from '@/components/common/TopProgressBar';
import { DashboardPageSkeleton } from '@/components/common/SkeletonLoader';
import { PwaInstallPrompt } from '@/components/common/PwaInstallPrompt';

// Composant de vérification publique QR Code
const QrVerificationWrapper: React.FC<{ forcedType?: 'contrat' | 'recu' | 'dossier' }> = ({ forcedType }) => {
  const navigate = useNavigate();
  const params = useParams();
  const token = params.token || '';

  // Déduction intelligente du type selon l'URL et le format du jeton
  let typeParam: 'contrat' | 'recu' | 'dossier' = (params.type as any) || forcedType;
  if (!typeParam) {
    const upper = token.toUpperCase();
    if (upper.startsWith('TOK_PRF_') || upper.startsWith('PROOF-')) {
      typeParam = 'dossier';
    } else if (
      upper.startsWith('TOK_REC_') ||
      upper.startsWith('REC-') ||
      upper.startsWith('CAUT-') ||
      upper.startsWith('REST-') ||
      upper.startsWith('IMP-') ||
      upper.startsWith('RRC-') ||
      upper.startsWith('ESP-') ||
      upper.startsWith('WAV-') ||
      upper.startsWith('OM-') ||
      upper.startsWith('MTN-')
    ) {
      typeParam = 'recu';
    } else {
      typeParam = 'contrat';
    }
  }

  return (
    <Suspense fallback={<DashboardPageSkeleton />}>
      <DocumentVerificationView
        type={typeParam}
        token={token}
        onNavigateBack={() => navigate('/')}
        onNavigateToDocument={(t, tok) => navigate(`/verification/${t}/${tok}`)}
      />
    </Suspense>
  );
};

// Page d'accueil / Marketplace immobilière publique (redirige automatiquement les utilisateurs connectés vers leur espace)
const HomePage: React.FC<{ allowAuthenticatedBrowse?: boolean }> = ({ allowAuthenticatedBrowse = false }) => {
  const navigate = useNavigate();
  const { user, profile, loading } = useAuth();
  const [isRegisterOpen, setIsRegisterOpen] = useState(false);
  const [isLoginOpen, setIsLoginOpen] = useState(false);

  // Tout utilisateur connecté (Propriétaire, Agence, Locataire, Admin) est redirigé vers son espace dédié
  if (
    !allowAuthenticatedBrowse &&
    !loading &&
    user &&
    profile &&
    !isLoggingOutInProgress() &&
    !isSessionExpired()
  ) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <>
      <LandingPageView
        onOpenRegister={() => navigate('/register')}
        onOpenLogin={() => navigate('/login')}
        onEnterSaaS={() => {
          if (user) {
            navigate('/dashboard');
          } else {
            navigate('/login');
          }
        }}
      />

      {isLoginOpen && (
        <Suspense fallback={null}>
          <LoginModal
            isOpen={isLoginOpen}
            onClose={() => setIsLoginOpen(false)}
            onOpenRegister={() => {
              setIsLoginOpen(false);
              navigate('/register');
            }}
            onSuccessLogin={() => {
              setIsLoginOpen(false);
              navigate('/dashboard');
            }}
          />
        </Suspense>
      )}

      {isRegisterOpen && (
        <Suspense fallback={null}>
          <RegisterModal
            isOpen={isRegisterOpen}
            onClose={() => setIsRegisterOpen(false)}
            onSuccessRegister={() => {
              setIsRegisterOpen(false);
              navigate('/dashboard');
            }}
          />
        </Suspense>
      )}
    </>
  );
};

import { subscribeToLiveSync, unsubscribeFromLiveSync } from '@/lib/supabaseRealtime';

// Gestionnaire global de synchronisation Realtime multi-appareils (Desktop ↔ Mobile)
const LiveSyncManager: React.FC = () => {
  const { user } = useAuth();

  useEffect(() => {
    if (!user?.id || isLoggingOutInProgress()) {
      unsubscribeFromLiveSync();
      return;
    }

    const unsubscribe = subscribeToLiveSync(user.id);

    let lastSyncTime = 0;
    const triggerGlobalSync = () => {
      if (!user?.id || isLoggingOutInProgress()) return;
      const now = Date.now();
      if (now - lastSyncTime < 3000) return; // Limiter la fréquence de synchronisation globale à 3s pour réactivité instantanée
      lastSyncTime = now;

      subscribeToLiveSync(user.id);
      window.dispatchEvent(new CustomEvent('locatrust:applications-updated'));
      window.dispatchEvent(new CustomEvent('locatrust:contracts-updated'));
      window.dispatchEvent(new CustomEvent('locatrust:payments-updated'));
      window.dispatchEvent(new CustomEvent('locatrust:cautions_updated'));
      window.dispatchEvent(new CustomEvent('locatrust:properties-updated'));
      window.dispatchEvent(new CustomEvent('locatrust:messages-updated'));
      window.dispatchEvent(new CustomEvent('locatrust:notifications-updated'));
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !isLoggingOutInProgress()) {
        triggerGlobalSync();
      }
    };

    window.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', triggerGlobalSync);

    return () => {
      unsubscribe();
      window.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', triggerGlobalSync);
    };
  }, [user?.id]);

  return null;
};

// Gestionnaire du bouton retour physique / tactile des smartphones (Android, Samsung Galaxy, iPhone)
// Empêche la déconnexion inopinée lors de l'appui sur le bouton 'Retour' du téléphone et revient à l'onglet précédent
const MobileBackButtonManager: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();

  useEffect(() => {
    if (user?.id && !isLoggingOutInProgress() && typeof window !== 'undefined') {
      try {
        if (!window.history.state?.locatrustApp) {
          window.history.pushState({ locatrustApp: true }, '', window.location.href);
        }
      } catch {}

      const handlePopState = () => {
        if (isLoggingOutInProgress()) return;

        // 1. Fermer les modales ouvertes en priorité
        const openModal = document.querySelector('.animate-scaleUp, [role="dialog"], .fixed.inset-0');
        if (openModal) {
          window.dispatchEvent(new CustomEvent('locatrust:close_active_modals'));
          try {
            window.history.pushState({ locatrustApp: true }, '', window.location.href);
          } catch {}
          return;
        }

        // 2. Si l'historique a reculé vers /login, /register ou /, rester dans le dashboard connecté
        const currentPath = window.location.pathname;
        if (currentPath === '/login' || currentPath === '/register' || currentPath === '/') {
          navigate('/dashboard', { replace: true });
          try {
            window.history.pushState({ locatrustApp: true }, '', '/dashboard');
          } catch {}
          return;
        }

        // 3. Sinon, revenir à l'onglet/écran précédent à l'intérieur du dashboard
        window.dispatchEvent(new CustomEvent('locatrust:mobile_back'));
        try {
          window.history.pushState({ locatrustApp: true }, '', window.location.href);
        } catch {}
      };

      window.addEventListener('popstate', handlePopState);
      return () => {
        window.removeEventListener('popstate', handlePopState);
      };
    }
  }, [user?.id, navigate]);

  return null;
};

// Ne charge le module WebRTC d'appel vidéo/audio que pour les utilisateurs connectés
const AuthenticatedCallLayer: React.FC = () => {
  const { user } = useAuth();
  if (!user?.id) return null;
  return (
    <Suspense fallback={null}>
      <GlobalCallModal />
    </Suspense>
  );
};

export default function App() {
  return (
    <BrowserRouter>
      <ErrorBoundary>
        <TopProgressBar />
        <AuthProvider>
          <LiveSyncManager />
          <MobileBackButtonManager />
          <AuthenticatedCallLayer />
          <Suspense fallback={<DashboardPageSkeleton />}>
            <Routes>
              {/* Routes Publiques d'Authentification */}
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/verify-email" element={<VerifyEmailPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />

              {/* Pages Légales Publiques (Exigées par Google OAuth & Conformité) */}
              <Route path="/privacy" element={<PrivacyPolicyPage />} />
              <Route path="/politique-de-confidentialite" element={<PrivacyPolicyPage />} />
              <Route path="/terms" element={<TermsPage />} />
              <Route path="/conditions" element={<TermsPage />} />

              {/* Routes Privées Sécurisées */}
              <Route
                path="/profile"
                element={
                  <ProtectedRoute>
                    <ProfilePage />
                  </ProtectedRoute>
                }
              />

              <Route
                path="/dashboard"
                element={
                  <ProtectedRoute>
                    <DashboardPage />
                  </ProtectedRoute>
                }
              />

              {/* Routes Publiques de Scan QR Code */}
              <Route path="/verify/:token" element={<QrVerificationWrapper />} />
              <Route path="/verify/contrat/:token" element={<QrVerificationWrapper forcedType="contrat" />} />
              <Route path="/verify/recu/:token" element={<QrVerificationWrapper forcedType="recu" />} />
              <Route path="/verify/dossier/:token" element={<QrVerificationWrapper forcedType="dossier" />} />
              <Route path="/verification/contrat/:token" element={<QrVerificationWrapper forcedType="contrat" />} />
              <Route path="/verification/recu/:token" element={<QrVerificationWrapper forcedType="recu" />} />
              <Route path="/verification/dossier/:token" element={<QrVerificationWrapper forcedType="dossier" />} />
              <Route path="/verification/:type/:token" element={<QrVerificationWrapper />} />

              {/* Pages publiques Marketplace : Guide / À propos / Détail d'un logement / Catalogue */}
              <Route path="/a-propos" element={<PlatformGuideModule />} />
              <Route path="/guide" element={<PlatformGuideModule />} />
              <Route path="/logements/:id" element={<PublicPropertyPage />} />
              <Route path="/catalogue" element={<HomePage allowAuthenticatedBrowse />} />

              {/* Page d'accueil / Marketplace Publique */}
              <Route path="/" element={<HomePage />} />

              {/* Redirection par défaut */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>

          {/* Bannière et Modal d'installation PWA (Accessible sur tout le site) */}
          <PwaInstallPrompt />

          {/* Dev Only Skeleton Diagnostic Counter (Phase 0) */}
          {process.env.NODE_ENV !== 'production' && <SkeletonDevDiagnosticBadge />}
        </AuthProvider>
      </ErrorBoundary>
    </BrowserRouter>
  );
}
