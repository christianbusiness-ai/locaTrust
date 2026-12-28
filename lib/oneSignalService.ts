import { supabase } from '@/src/lib/supabase';

declare global {
  interface Window {
    OneSignalDeferred?: Array<(OneSignal: any) => void | Promise<void>>;
    OneSignal?: any;
  }
}

export type PushNotificationCategory =
  | 'demande'
  | 'visite'
  | 'paiement'
  | 'caution'
  | 'recu'
  | 'contrat'
  | 'maintenance'
  | 'message'
  | 'rappel'
  | 'abonnement'
  | 'logement'
  | 'admin';

export interface UserNotificationPreferences {
  user_id?: string;
  push_enabled: boolean;
  demandes_enabled: boolean;
  paiements_enabled: boolean;
  contrats_enabled: boolean;
  maintenance_enabled: boolean;
  messages_enabled: boolean;
  rappels_enabled: boolean;
  abonnements_enabled: boolean;
  updated_at?: string;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: UserNotificationPreferences = {
  push_enabled: true,
  demandes_enabled: true,
  paiements_enabled: true,
  contrats_enabled: true,
  maintenance_enabled: true,
  messages_enabled: true,
  rappels_enabled: true,
  abonnements_enabled: true,
};

export interface OneSignalDeviceStatus {
  supported: boolean;
  permission: 'default' | 'granted' | 'denied';
  optedIn: boolean;
  subscriptionId: string | null;
  externalId: string | null;
}

export interface TriggerPushPayload {
  idempotencyKey: string;
  eventType: string;
  category: PushNotificationCategory;
  recipientUserId?: string;
  recipientUserIds?: string[];
  actorUserId?: string;
  allowSelfConfirmation?: boolean;
  internalNotificationId?: string;
  title: string;
  body: string;
  targetUrl?: string;
  targetTab?: string;
  conversationKey?: string;
  propertyId?: string;
  metadata?: Record<string, any>;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const APP_ORIGIN = 'https://locatrust.site';

let lastIdentifiedUserId: string | null = null;

function isUuid(val?: string | null): boolean {
  return Boolean(val && UUID_REGEX.test(val.trim()));
}

function runWithOneSignal<T = void>(fn: (OneSignal: any) => Promise<T> | T, timeoutMs = 6000): Promise<T | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);

  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, timeoutMs);

    try {
      if (typeof (window as any).__locatrustLoadOneSignal === 'function') {
        (window as any).__locatrustLoadOneSignal();
      }
      window.OneSignalDeferred = window.OneSignalDeferred || [];
      window.OneSignalDeferred.push(async (OneSignal: any) => {
        try {
          const result = await fn(OneSignal);
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            resolve(result);
          }
        } catch (err) {
          console.warn('[OneSignal] Erreur exécution SDK:', err);
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            resolve(null);
          }
        }
      });
    } catch {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        resolve(null);
      }
    }
  });
}

/**
 * Associe l'appareil courant au compte Supabase authentifié via OneSignal External ID.
 * Supporte nativement plusieurs appareils (téléphone + ordinateur) pour un même utilisateur.
 */
export async function identifyOneSignalUser(
  userId: string,
  meta?: { role?: string; accountType?: string }
): Promise<boolean> {
  if (!isUuid(userId)) return false;
  if (lastIdentifiedUserId === userId) return true;

  const ok = await runWithOneSignal(async (OneSignal) => {
    await OneSignal.login(userId);
    if (meta?.role || meta?.accountType) {
      try {
        const tags: Record<string, string> = {};
        if (meta.role) tags.role = String(meta.role);
        if (meta.accountType) tags.account_type = String(meta.accountType);
        await OneSignal.User.addTags(tags);
      } catch {
        // Non bloquant
      }
    }
    lastIdentifiedUserId = userId;
    return true;
  });

  return Boolean(ok);
}

/**
 * Dissocie l'appareil de l'utilisateur courant dans OneSignal (utilisé uniquement si
 * l'utilisateur change de compte ou désactive explicitement les Push sur cet appareil).
 */
export async function logoutOneSignalUser(): Promise<void> {
  lastIdentifiedUserId = null;
  await runWithOneSignal(async (OneSignal) => {
    await OneSignal.logout();
  });
}

/**
 * Retourne l'état réel de permission navigateur et d'abonnement OneSignal sur cet appareil.
 */
export async function getOneSignalDeviceStatus(): Promise<OneSignalDeviceStatus> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return {
      supported: false,
      permission: 'denied',
      optedIn: false,
      subscriptionId: null,
      externalId: null,
    };
  }

  const nativePermission = Notification.permission as 'default' | 'granted' | 'denied';
  const sdkStatus = await runWithOneSignal(async (OneSignal) => {
    const supported =
      typeof OneSignal?.Notifications?.isPushSupported === 'function'
        ? Boolean(OneSignal.Notifications.isPushSupported())
        : true;
    const optedIn = Boolean(OneSignal?.User?.PushSubscription?.optedIn);
    const subscriptionId = OneSignal?.User?.PushSubscription?.id || null;
    const externalId = OneSignal?.User?.externalId || null;
    return {
      supported,
      permission: nativePermission,
      optedIn: optedIn && nativePermission === 'granted',
      subscriptionId,
      externalId,
    };
  }, 3500);

  if (sdkStatus) return sdkStatus;

  return {
    supported: 'serviceWorker' in navigator && 'PushManager' in window,
    permission: nativePermission,
    optedIn: nativePermission === 'granted',
    subscriptionId: null,
    externalId: lastIdentifiedUserId,
  };
}

/**
 * Demande explicitement l'autorisation navigateur et abonne l'appareil à OneSignal.
 * Ne doit être appelée QUE suite à un clic volontaire de l'utilisateur.
 */
export async function requestOneSignalOptIn(userId?: string): Promise<{
  success: boolean;
  permission: 'default' | 'granted' | 'denied';
  optedIn: boolean;
  error?: string;
}> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return {
      success: false,
      permission: 'denied',
      optedIn: false,
      error: 'Votre navigateur ne prend pas en charge les notifications Push.',
    };
  }

  if (Notification.permission === 'denied') {
    return {
      success: false,
      permission: 'denied',
      optedIn: false,
      error:
        'Les notifications sont bloquées dans les paramètres de votre navigateur. Autorisez locatrust.site dans les réglages du navigateur puis réessayez.',
    };
  }

  const res = await runWithOneSignal(async (OneSignal) => {
    if (userId && isUuid(userId)) {
      await OneSignal.login(userId);
      lastIdentifiedUserId = userId;
    }

    if (Notification.permission !== 'granted') {
      await OneSignal.Notifications.requestPermission();
    }

    if (Notification.permission === 'granted' && OneSignal?.User?.PushSubscription?.optIn) {
      await OneSignal.User.PushSubscription.optIn();
    }

    const optedIn = Boolean(OneSignal?.User?.PushSubscription?.optedIn) && Notification.permission === 'granted';
    return {
      success: optedIn,
      permission: Notification.permission as 'default' | 'granted' | 'denied',
      optedIn,
    };
  }, 15000);

  if (!res) {
    return {
      success: false,
      permission: Notification.permission as 'default' | 'granted' | 'denied',
      optedIn: false,
      error: 'Le service OneSignal est momentanément indisponible sur ce navigateur (vérifiez un éventuel bloqueur de scripts).',
    };
  }

  return res;
}

/**
 * Désabonne uniquement l'appareil courant des notifications Push OneSignal.
 */
export async function optOutOneSignalDevice(): Promise<boolean> {
  const res = await runWithOneSignal(async (OneSignal) => {
    if (OneSignal?.User?.PushSubscription?.optOut) {
      await OneSignal.User.PushSubscription.optOut();
    }
    return true;
  });
  return Boolean(res);
}

/**
 * Charge les préférences de notification depuis Supabase (Source de vérité serveur).
 */
export async function getUserNotificationPreferences(userId: string): Promise<UserNotificationPreferences> {
  if (!isUuid(userId)) return { ...DEFAULT_NOTIFICATION_PREFERENCES };

  try {
    const { data, error } = await supabase
      .from('user_notification_preferences')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (error || !data) {
      return { ...DEFAULT_NOTIFICATION_PREFERENCES, user_id: userId };
    }

    return {
      user_id: data.user_id,
      push_enabled: data.push_enabled ?? true,
      demandes_enabled: data.demandes_enabled ?? true,
      paiements_enabled: data.paiements_enabled ?? true,
      contrats_enabled: data.contrats_enabled ?? true,
      maintenance_enabled: data.maintenance_enabled ?? true,
      messages_enabled: data.messages_enabled ?? true,
      rappels_enabled: data.rappels_enabled ?? true,
      abonnements_enabled: data.abonnements_enabled ?? true,
      updated_at: data.updated_at,
    };
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES, user_id: userId };
  }
}

/**
 * Enregistre les préférences de notification dans Supabase (synchronisées sur tous les appareils).
 */
export async function saveUserNotificationPreferences(
  userId: string,
  prefs: Partial<UserNotificationPreferences>
): Promise<{ success: boolean; error?: string }> {
  if (!isUuid(userId)) {
    return { success: false, error: 'Utilisateur non identifié.' };
  }

  try {
    const payload = {
      user_id: userId,
      push_enabled: prefs.push_enabled ?? true,
      demandes_enabled: prefs.demandes_enabled ?? true,
      paiements_enabled: prefs.paiements_enabled ?? true,
      contrats_enabled: prefs.contrats_enabled ?? true,
      maintenance_enabled: prefs.maintenance_enabled ?? true,
      messages_enabled: prefs.messages_enabled ?? true,
      rappels_enabled: prefs.rappels_enabled ?? true,
      abonnements_enabled: prefs.abonnements_enabled ?? true,
      updated_at: new Date().toISOString(),
    };

    const { error } = await supabase
      .from('user_notification_preferences')
      .upsert(payload, { onConflict: 'user_id' });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erreur lors de la sauvegarde.' };
  }
}

/**
 * Informe le serveur que l'utilisateur consulte actuellement une conversation précise
 * afin d'éviter les notifications Push inutiles pour chaque message entrant.
 */
export async function updateActiveChatPresence(conversationKey: string | null): Promise<void> {
  try {
    await supabase.rpc('set_active_chat_presence', {
      p_conversation_key: conversationKey ? String(conversationKey).trim() : '',
    });
  } catch {
    // Non bloquant si la migration SQL n'est pas encore exécutée
  }
}

/**
 * Construit un lien profond sécurisé vers la page exacte LocaTrust.
 */
export function buildPushTargetUrl(targetTab?: string, explicitUrl?: string): string {
  if (explicitUrl && explicitUrl.trim()) {
    if (explicitUrl.startsWith('http://') || explicitUrl.startsWith('https://')) {
      return explicitUrl.trim();
    }
    return `${APP_ORIGIN}${explicitUrl.startsWith('/') ? '' : '/'}${explicitUrl.trim()}`;
  }

  const tab = (targetTab || 'overview').trim();
  if (!tab || tab === 'overview') {
    return `${APP_ORIGIN}/dashboard`;
  }
  return `${APP_ORIGIN}/dashboard?tab=${encodeURIComponent(tab)}`;
}

/**
 * Déclenche une notification Push OneSignal via le backend sécurisé (jamais de clé REST côté client).
 * Le serveur valide le JWT Supabase, vérifie les préférences utilisateur, applique l'idempotence
 * et transmet à OneSignal.
 */
export async function triggerOneSignalPush(payload: TriggerPushPayload): Promise<{
  ok: boolean;
  status?: string;
  skipped?: boolean;
  error?: string;
}> {
  if (typeof window === 'undefined') return { ok: false, error: 'SSR context' };

  const recipients = Array.from(
    new Set(
      [
        ...(payload.recipientUserId ? [payload.recipientUserId] : []),
        ...(Array.isArray(payload.recipientUserIds) ? payload.recipientUserIds : []),
      ].filter((id) => isUuid(id))
    )
  );

  if (recipients.length === 0) {
    return { ok: false, skipped: true, status: 'no_valid_recipient' };
  }

  // Protection client supplémentaire contre l'auto-notification (également vérifiée côté serveur)
  const filteredRecipients = payload.allowSelfConfirmation
    ? recipients
    : recipients.filter((id) => !payload.actorUserId || id !== payload.actorUserId);

  if (filteredRecipients.length === 0) {
    return { ok: true, skipped: true, status: 'skipped_self' };
  }

  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData?.session?.access_token;
    if (!accessToken) {
      return { ok: false, skipped: true, status: 'no_auth_session' };
    }

    const requestBody = {
      idempotencyKey: payload.idempotencyKey,
      eventType: payload.eventType,
      category: payload.category,
      recipientUserIds: filteredRecipients,
      actorUserId: payload.actorUserId || sessionData.session?.user?.id,
      allowSelfConfirmation: Boolean(payload.allowSelfConfirmation),
      internalNotificationId: isUuid(payload.internalNotificationId) ? payload.internalNotificationId : undefined,
      title: payload.title,
      body: payload.body,
      targetUrl: buildPushTargetUrl(payload.targetTab, payload.targetUrl),
      conversationKey: payload.conversationKey,
      propertyId: isUuid(payload.propertyId) ? payload.propertyId : undefined,
      metadata: payload.metadata || {},
    };

    // Appel principal : Vercel Serverless Function sécurisée (/api/push/send)
    const response = await fetch('/api/push/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(requestBody),
    });

    if (response.ok) {
      const json = await response.json().catch(() => ({}));
      return { ok: true, status: json?.status || 'sent' };
    }

    // Fallback optionnel : Supabase Edge Function si déployée et /api/push/send indisponible (ex: dev local Vite)
    const supabaseUrl = (import.meta as any)?.env?.VITE_SUPABASE_URL;
    if (supabaseUrl && (response.status === 404 || response.status === 502)) {
      const edgeRes = await fetch(`${supabaseUrl}/functions/v1/send-onesignal-push`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(requestBody),
      });
      if (edgeRes.ok) {
        const json = await edgeRes.json().catch(() => ({}));
        return { ok: true, status: json?.status || 'sent' };
      }
    }

    const errJson = await response.json().catch(() => ({}));
    return { ok: false, error: errJson?.error || `HTTP ${response.status}` };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Erreur réseau push' };
  }
}
