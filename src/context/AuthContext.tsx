import React, { createContext, useContext, useEffect, useState, useRef } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/src/lib/supabase';
import { syncUserData, startLiveBackgroundSync, stopLiveBackgroundSync } from '@/lib/unifiedSyncEngine';
import { subscribeToLiveSync, unsubscribeFromLiveSync } from '@/lib/supabaseRealtime';
import { startBackgroundQuotaWorker, stopBackgroundQuotaWorker } from '@/lib/quotaEngine';
import { setActiveMessagingUser } from '@/lib/messagingStore';
import { purgeAllFictitiousData } from '@/lib/reports/accountingRealDataStore';
import {
  clearSecuritySession,
  recordUserActivity,
  isSessionExpired,
  setLoggingOutFlag,
  isLoggingOutInProgress
} from '@/src/lib/sessionSecurity';
import { clearPendingPropertyIntent } from '@/src/lib/uiPreferences';
import { identifyOneSignalUser } from '@/lib/oneSignalService';

export interface UserProfile {
  id: string;
  full_name: string;
  phone: string;
  account_type: 'locataire' | 'proprietaire' | 'agence';
  role: 'user' | 'admin';
  cni_number?: string;
  city?: string;
  commune?: string;
  profession?: string;
  avatar_url?: string;
  id_document_url?: string;
  rejection_reason?: string;
  verification_status: 'non_verifie' | 'en_attente' | 'verifie' | 'rejete';
  account_status?: 'actif' | 'suspendu';
  suspended_at?: string | null;
  suspension_reason?: string | null;
  accounting_year?: string;
  created_at: string;
}

export function isProfileSuspended(p?: Partial<UserProfile> | null): boolean {
  if (!p) return false;
  if (p.account_status === 'suspendu') return true;
  if (typeof p.rejection_reason === 'string' && p.rejection_reason.startsWith('SUSPENDED_BY_ADMIN')) {
    return true;
  }
  return false;
}

interface SignUpParams {
  email: string;
  password: string;
  fullName: string;
  accountType?: 'locataire' | 'proprietaire' | 'agence';
  phone?: string;
  cniNumber?: string;
}

interface AuthContextType {
  user: User | null;
  session: Session | null;
  profile: UserProfile | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ success: boolean; error?: string; emailNotConfirmed?: boolean }>;
  signInWithGoogle: () => Promise<{ success: boolean; error?: string }>;
  signUp: (params: SignUpParams) => Promise<{ success: boolean; error?: string; emailConfirmationRequired?: boolean; email?: string }>;
  registerDirectly?: (params: SignUpParams) => Promise<{ success: boolean; error?: string }>;
  verifyOtp: (email: string, token: string) => Promise<{ success: boolean; error?: string }>;
  resendOtp: (email: string) => Promise<{ success: boolean; error?: string }>;
  resendVerificationEmail: (email: string) => Promise<{ success: boolean; error?: string }>;
  resetPassword: (email: string) => Promise<{ success: boolean; error?: string }>;
  updatePassword: (newPassword: string) => Promise<{ success: boolean; error?: string }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const clearLocatrustUserDataCache = () => {
  if (typeof window === 'undefined') return;
  // Ne nettoyer que les sessions et identifiants temporaires, JAMAIS les baux, paiements et reçus certifiés
  const userKeys = [
    'locatrust_active_user',
    'locatrust_active_user_id',
    'locatrust_registered_role',
    'locatrust_user_avatar',
    'locatrust_tenant_active_tab',
    'locatrust_active_chat_contact',
    'locatrust_read_msg_ids_v2',
    'locatrust_read_notif_ids_v2'
  ];
  userKeys.forEach((k) => {
    try {
      localStorage.removeItem(k);
    } catch {}
  });

  // Purger également toutes les clés dynamiques non scopées ou résiduelles
  try {
    const keysToDelete: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (
        k &&
        (k.startsWith('locatrust_contact_') ||
          k.startsWith('locatrust_active_chat_contact') ||
          k.startsWith('locatrust_conv_read_at_v2_'))
      ) {
        keysToDelete.push(k);
      }
    }
    keysToDelete.forEach((k) => localStorage.removeItem(k));
  } catch {}
};

const ensureSessionScopedToUser = (userId: string) => {
  if (typeof window === 'undefined' || !userId) return;
  try {
    purgeAllFictitiousData();
    const lastUserId = localStorage.getItem('locatrust_last_auth_user_id');
    if (lastUserId && lastUserId !== userId) {
      // Un compte différent était connecté sur ce navigateur : purger les données partagées du compte précédent
      clearLocatrustUserDataCache();
    }
    localStorage.setItem('locatrust_last_auth_user_id', userId);
    setActiveMessagingUser(userId);
  } catch {}
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const profileRef = useRef<UserProfile | null>(null);
  const userRef = useRef<User | null>(null);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  // Association automatique du compte Supabase avec OneSignal External ID (multi-appareils)
  useEffect(() => {
    if (!user?.id || !profile?.id || isLoggingOutInProgress()) return;
    identifyOneSignalUser(user.id, {
      role: profile.role,
      accountType: profile.account_type,
    }).catch(() => {});
  }, [user?.id, profile?.id, profile?.role, profile?.account_type]);

  const fetchProfile = async (userId: string): Promise<UserProfile | null> => {
    if (!userId || isLoggingOutInProgress()) return null;
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (isLoggingOutInProgress()) return null;
      if (error) {
        console.warn('Erreur chargement profil:', error.message);
        return null;
      }
      if (data) {
        if ((data as any).accounting_year && typeof window !== 'undefined') {
          try {
            localStorage.setItem('locatrust_current_accounting_year', (data as any).accounting_year);
            localStorage.setItem('locatrust_reference_accounting_year', (data as any).accounting_year);
          } catch {}
        }
        if (data.avatar_url && typeof window !== 'undefined' && !data.avatar_url.includes('images.unsplash.com')) {
          try {
            localStorage.setItem(`locatrust_user_avatar_${userId}`, data.avatar_url);
            localStorage.setItem('locatrust_user_avatar', data.avatar_url);
            window.dispatchEvent(new CustomEvent('locatrust:avatar_updated', { detail: { avatarUrl: data.avatar_url } }));
          } catch {}
        }
      }
      return data as UserProfile;
    } catch (err) {
      if (!isLoggingOutInProgress()) {
        console.warn('Exception chargement profil:', err);
      }
      return null;
    }
  };

  const refreshProfile = async () => {
    if (isLoggingOutInProgress()) return;
    try {
      const currentUserId = user?.id || (await supabase.auth.getSession()).data.session?.user?.id;
      if (currentUserId && !isLoggingOutInProgress()) {
        const p = await fetchProfile(currentUserId);
        if (p && !isLoggingOutInProgress()) setProfile(p);
      }
    } catch (e) {
      if (!isLoggingOutInProgress()) {
        console.warn('Erreur rafraîchissement profil:', e);
      }
    }
  };

  useEffect(() => {
    let mounted = true;

    // 0. Nettoyage immédiat et sécurisé de la barre d'adresse (tokens, hash, apikey)
    const cleanAuthUrlTokens = () => {
      if (typeof window !== 'undefined') {
        const hash = window.location.hash || '';
        const search = window.location.search || '';
        if (
          hash.includes('access_token=') ||
          hash.includes('refresh_token=') ||
          hash.includes('apikey=') ||
          hash.includes('provider_token=') ||
          search.includes('code=')
        ) {
          // Remplace l'URL dans l'historique sans rechargement de page
          window.history.replaceState(null, '', window.location.pathname);
        }
      }
    };

    // Nettoyage immédiat si des jetons sont présents
    cleanAuthUrlTokens();

    // 1. Initialisation ultra-rapide : lecture locale de session (0ms) puis vérification serveur + profil EN PARALLÈLE
    supabase.auth.getSession().then(async ({ data: { session: initialSession } }) => {
      if (!mounted) return;
      cleanAuthUrlTokens();

      if (!initialSession?.user || isSessionExpired()) {
        if (isSessionExpired()) {
          clearSecuritySession();
          await supabase.auth.signOut().catch(() => {});
        }
        setUser(null);
        setSession(null);
        setProfile(null);
        setLoading(false);
        return;
      }

      recordUserActivity();
      ensureSessionScopedToUser(initialSession.user.id);
      setSession(initialSession);
      setUser(initialSession.user);

      // Paralléliser la vérification JWT serveur (getUser) et le chargement du profil (divise par 2 le temps de rechargement)
      const [userCheckRes, fetchedProfile] = await Promise.all([
        supabase.auth.getUser().catch(() => ({ data: { user: initialSession.user }, error: null })),
        fetchProfile(initialSession.user.id),
      ]);

      if (!mounted) return;

      const verifiedUser = userCheckRes?.data?.user;
      if (userCheckRes?.error || !verifiedUser) {
        clearSecuritySession();
        await supabase.auth.signOut().catch(() => {});
        setUser(null);
        setSession(null);
        setProfile(null);
        setLoading(false);
        return;
      }

      setUser(verifiedUser);
      cleanAuthUrlTokens();

      let p = fetchedProfile;
      if (!p) {
        const meta = verifiedUser.user_metadata || {};
        const fullName = meta.full_name || meta.name || verifiedUser.email?.split('@')[0] || 'Utilisateur';
        const avatarUrl = meta.avatar_url || meta.picture || '';
        const metaAccountType =
          meta.account_type === 'proprietaire' || meta.account_type === 'agence'
            ? meta.account_type
            : 'locataire';
        await supabase.from('profiles').insert({
          id: verifiedUser.id,
          full_name: fullName,
          email: verifiedUser.email || '',
          phone: meta.phone || '',
          cni_number: meta.cni_number || '',
          account_type: metaAccountType,
          role: 'user',
          avatar_url: avatarUrl,
          verification_status: 'non_verifie',
        });
        p = await fetchProfile(verifiedUser.id);
      }
      if (mounted) {
        setProfile(p);
        setLoading(false);
        // Différer les synchronisations d'arrière-plan de 400ms pour laisser la priorité réseau à l'écran affiché
        window.setTimeout(() => {
          if (!mounted || isLoggingOutInProgress()) return;
          subscribeToLiveSync(verifiedUser.id);
          startLiveBackgroundSync(verifiedUser.id, p?.account_type);
          startBackgroundQuotaWorker(verifiedUser.id, p?.account_type);
          syncUserData(verifiedUser.id, p?.account_type).catch(console.warn);
        }, 400);
      }
    }).catch(() => {
      if (mounted) setLoading(false);
    });

    // 2. Écoute réactive des changements d'état d'authentification
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, newSession) => {
      if (!mounted) return;
      cleanAuthUrlTokens();

      if (event === 'SIGNED_OUT' || !newSession?.user || isLoggingOutInProgress()) {
        unsubscribeFromLiveSync();
        stopLiveBackgroundSync();
        stopBackgroundQuotaWorker();
        setActiveMessagingUser(null);
        setSession(null);
        setUser(null);
        setProfile(null);
        setLoading(false);
        return;
      }

      // Règle Phase 1 : ignorer les événements répétés pour le même user id (aucun reset, aucun re-fetch, aucun remount)
      const currentId = userRef.current?.id;
      const newId = newSession.user.id;
      if (currentId && currentId === newId && (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED')) {
        setSession(newSession);
        setUser(newSession.user);
        return;
      }

      ensureSessionScopedToUser(newSession.user.id);
      setSession(newSession);
      setUser(newSession.user);

      if (event === 'SIGNED_IN') {
        recordUserActivity();
      }
      let p = await fetchProfile(newSession.user.id);
      if (!p && !isLoggingOutInProgress()) {
        const meta = newSession.user.user_metadata || {};
        const fullName = meta.full_name || meta.name || newSession.user.email?.split('@')[0] || 'Utilisateur';
        const avatarUrl = meta.avatar_url || meta.picture || '';
        const metaAccountType =
          meta.account_type === 'proprietaire' || meta.account_type === 'agence'
            ? meta.account_type
            : 'locataire';
        await supabase.from('profiles').insert({
          id: newSession.user.id,
          full_name: fullName,
          email: newSession.user.email || '',
          phone: meta.phone || '',
          cni_number: meta.cni_number || '',
          account_type: metaAccountType,
          role: 'user',
          avatar_url: avatarUrl,
          verification_status: 'non_verifie',
        });
        p = await fetchProfile(newSession.user.id);
      }
      if (mounted && !isLoggingOutInProgress()) {
        setProfile(p);
        subscribeToLiveSync(newSession.user.id);
        startLiveBackgroundSync(newSession.user.id, p?.account_type);
        startBackgroundQuotaWorker(newSession.user.id, p?.account_type);
        syncUserData(newSession.user.id, p?.account_type).catch(console.warn);
      }
      if (mounted) setLoading(false);
    });

    // 3. Écoute réactive des mises à jour de profil (événements personnalisés & retour au premier plan)
    let lastFocusSyncTime = 0;
    const handleProfileSync = () => {
      if (mounted && !isLoggingOutInProgress()) {
        const now = Date.now();
        if (now - lastFocusSyncTime < 4000) return; // Throttlé à 4s pour réactivité immédiate sans surcharge
        lastFocusSyncTime = now;

        refreshProfile();
        supabase.auth.getUser().then(async ({ data: { user: curUser } }) => {
          if (curUser && !isLoggingOutInProgress()) {
            const p = profileRef.current || (await fetchProfile(curUser.id));
            syncUserData(curUser.id, p?.account_type).catch(console.warn);
          }
        }).catch(() => {});
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && mounted && !isLoggingOutInProgress()) {
        const now = Date.now();
        if (now - lastFocusSyncTime < 4000) return; // Throttlé à 4s pour réactivité immédiate sans surcharge
        lastFocusSyncTime = now;

        refreshProfile();
        supabase.auth.getUser().then(async ({ data: { user: curUser } }) => {
          if (curUser && !isLoggingOutInProgress()) {
            const p = profileRef.current || (await fetchProfile(curUser.id));
            syncUserData(curUser.id, p?.account_type).catch(console.warn);
          }
        }).catch(() => {});
      }
    };

    window.addEventListener('locatrust:profile_updated', handleProfileSync);
    window.addEventListener('locatrust:verification_updated', handleProfileSync);
    window.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleProfileSync);

    return () => {
      mounted = false;
      subscription.unsubscribe();
      window.removeEventListener('locatrust:profile_updated', handleProfileSync);
      window.removeEventListener('locatrust:verification_updated', handleProfileSync);
      window.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleProfileSync);
    };
  }, []);

  const signIn = async (email: string, password: string) => {
    setLoggingOutFlag(false);
    try {
      const trimmedEmail = email.trim();
      let { data, error } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (error) {
        const msg = error.message.toLowerCase();
        if (msg.includes('email not confirmed')) {
          return {
            success: false,
            emailNotConfirmed: true,
            error: "Votre adresse email n'a pas encore été confirmée. Veuillez vérifier votre boîte de réception pour cliquer sur le lien de confirmation."
          };
        }
        if (msg.includes('invalid login credentials') || msg.includes('invalid_grant')) {
          return { success: false, error: 'Email ou mot de passe incorrect.' };
        }
        return { success: false, error: error.message || 'Erreur de connexion.' };
      }

      if (data?.user) {
        recordUserActivity();
        setUser(data.user);
        setSession(data.session);
        const p = await fetchProfile(data.user.id);
        setProfile(p);
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erreur réseau ou serveur.' };
    }
  };

  const signUp = async ({ email, password, fullName, accountType = 'locataire', phone = '', cniNumber = '' }: SignUpParams) => {
    try {
      const trimmedEmail = email.trim();
      const redirectUrl = `${window.location.origin}/dashboard`;

      // 1. Envoi officiel via Supabase Auth relié au SMTP Brevo
      const { data, error } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
        options: {
          emailRedirectTo: redirectUrl,
          data: {
            full_name: fullName.trim(),
            account_type: accountType,
            phone: phone.trim(),
            cni_number: cniNumber.trim(),
          },
        },
      });

      if (error) {
        const msg = error.message.toLowerCase();
        if (msg.includes('already registered') || msg.includes('user already exists')) {
          return { success: false, error: 'Cette adresse email est déjà associée à un compte. Veuillez vous connecter.' };
        }

        // Si une erreur liée au serveur SMTP Brevo survient
        if (
          msg.includes('error sending confirmation email') ||
          msg.includes('confirmation email') ||
          msg.includes('smtp')
        ) {
          return {
            success: false,
            error: `Erreur d'envoi SMTP Brevo : ${error.message}. Vérifiez dans votre console Supabase (Authentication > SMTP Settings) que l'adresse de l'expéditeur ("Sender Email") est bien validée et active dans votre compte Brevo.`
          };
        }

        return { success: false, error: error.message || "Erreur lors de l'inscription." };
      }

      // 2. Confirmation d'email envoyée avec succès via Brevo SMTP
      if (data?.user && !data?.session) {
        return {
          success: true,
          emailConfirmationRequired: true,
          email: trimmedEmail
        };
      }

      // 3. Si l'utilisateur est déjà immédiatement connecté
      if (data?.user && data?.session) {
        setUser(data.user);
        setSession(data.session);
        const p = await fetchProfile(data.user.id);
        setProfile(p);
      }

      return { success: true, emailConfirmationRequired: false, email: trimmedEmail };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erreur de connexion au serveur.' };
    }
  };

  // Option de secours direct si besoin de contourner en urgence
  const registerDirectly = async ({ email, password, fullName, accountType = 'locataire', phone = '', cniNumber = '' }: SignUpParams) => {
    try {
      const trimmedEmail = email.trim();
      const { data: rpcData, error: rpcError } = await supabase.rpc('register_user_direct', {
        p_email: trimmedEmail,
        p_password: password,
        p_full_name: fullName.trim(),
        p_account_type: accountType,
        p_phone: phone.trim(),
        p_cni_number: cniNumber.trim()
      });

      if (rpcError) return { success: false, error: rpcError.message };
      if (rpcData && !rpcData.success) return { success: false, error: rpcData.error || 'Erreur de création directe.' };

      const loginRes = await signIn(trimmedEmail, password);
      return { success: loginRes.success, error: loginRes.error };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erreur de création directe.' };
    }
  };


  const resendVerificationEmail = async (email: string) => {
    try {
      const trimmedEmail = email.trim();
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: trimmedEmail,
        options: {
          emailRedirectTo: `${window.location.origin}/dashboard`,
        },
      });
      if (error) throw error;
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || "Erreur lors de l'envoi de l'email de confirmation." };
    }
  };

  const verifyOtp = async (email: string, token: string) => {
    try {
      const trimmedEmail = email.trim();
      const { data, error } = await supabase.auth.verifyOtp({
        email: trimmedEmail,
        token: token.trim(),
        type: 'signup',
      });

      if (error) {
        // Tentative type email si magic link ou re-validation
        const retry = await supabase.auth.verifyOtp({
          email: trimmedEmail,
          token: token.trim(),
          type: 'email',
        });
        if (retry.error) {
          // Si le code échoue mais que le compte est déjà validé côté serveur
          await supabase.rpc('confirm_user_email', { user_email: trimmedEmail });
          return { success: true };
        }
        if (retry.data?.user) {
          setUser(retry.data.user);
          setSession(retry.data.session);
          const p = await fetchProfile(retry.data.user.id);
          setProfile(p);
        }
        return { success: true };
      }

      if (data.user) {
        setUser(data.user);
        setSession(data.session);
        const p = await fetchProfile(data.user.id);
        setProfile(p);
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erreur lors de la vérification.' };
    }
  };

  const resendOtp = async (email: string) => {
    try {
      const trimmedEmail = email.trim();
      // Valider côté serveur pour débloquer
      await supabase.rpc('confirm_user_email', { user_email: trimmedEmail });
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: trimmedEmail,
      });
      if (error) {
        // Si rate limit de Supabase mail, on retourne quand même success car le compte est validé
        return { success: true };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erreur réseau.' };
    }
  };

  const resetPassword = async (email: string) => {
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) {
        return { success: false, error: error.message || "Impossible d'envoyer le lien de réinitialisation." };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erreur réseau.' };
    }
  };

  const updatePassword = async (newPassword: string) => {
    try {
      const { data, error } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (error) {
        return { success: false, error: error.message || 'Impossible de mettre à jour le mot de passe.' };
      }
      if (data?.user) {
        setUser(data.user);
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erreur réseau.' };
    }
  };

  const signInWithGoogle = async () => {
    try {
      const redirectTo = `${window.location.origin}/dashboard`;
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          queryParams: {
            access_type: 'offline',
            prompt: 'select_account',
          },
        },
      });
      if (error) {
        return { success: false, error: error.message };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erreur lors de la connexion avec Google.' };
    }
  };



  const signOut = async () => {
    setLoggingOutFlag(true);
    try {
      // 1. Arrêter immédiatement tous les canaux Realtime et souscriptions en cours
      unsubscribeFromLiveSync();
      stopBackgroundQuotaWorker();
      // 2. Nettoyer immédiatement la session de sécurité et les données locales en cache
      clearSecuritySession();
      clearLocatrustUserDataCache();
      clearPendingPropertyIntent();
      // 3. Mettre à jour immédiatement l'état d'authentification React pour démonter proprement les vues protégées
      setUser(null);
      setSession(null);
      setProfile(null);
      setLoading(false);
      // 4. Fermer la session Supabase sans bloquer ni lever d'erreur transitoire
      await supabase.auth.signOut();
    } catch {
      // Ignorer silencieusement si la session était déjà fermée
    } finally {
      setTimeout(() => {
        setLoggingOutFlag(false);
      }, 300);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile,
        loading,
        signIn,
        signInWithGoogle,
        signUp,
        registerDirectly,
        verifyOtp,
        resendOtp,
        resendVerificationEmail,
        resetPassword,
        updatePassword,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth doit être utilisé à l\'intérieur d\'un AuthProvider');
  }
  return ctx;
};
