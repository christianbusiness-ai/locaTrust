// api/push/send.js
// Vercel Serverless Function sécurisée pour l'envoi de notifications Push OneSignal.
// La clé secrète ONESIGNAL_REST_API_KEY reste strictement côté serveur.
// Gère : authentification JWT Supabase, préférences utilisateur, présence chat actif,
// idempotence stricte (zéro doublon), journalisation et retry sur échec.

export const config = {
  runtime: 'nodejs',
};

const DEFAULT_ONESIGNAL_APP_ID = '03bdb701-cf4b-49bd-af86-2e3b782fa9b7';
const DEFAULT_APP_ORIGIN = 'https://locatrust.site';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(val) {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

function getEnv(name, fallback = '') {
  return (process.env[name] || fallback).trim();
}

function mapCategoryToPrefColumn(category) {
  switch (String(category || '').toLowerCase()) {
    case 'demande':
    case 'visite':
    case 'candidature':
      return 'demandes_enabled';
    case 'paiement':
    case 'caution':
    case 'recu':
      return 'paiements_enabled';
    case 'contrat':
      return 'contrats_enabled';
    case 'maintenance':
    case 'logement':
      return 'maintenance_enabled';
    case 'message':
      return 'messages_enabled';
    case 'rappel':
      return 'rappels_enabled';
    case 'abonnement':
      return 'abonnements_enabled';
    default:
      return null;
  }
}

async function supabaseRestFetch(path, options = {}) {
  const supabaseUrl = getEnv('SUPABASE_URL') || getEnv('VITE_SUPABASE_URL') || getEnv('NEXT_PUBLIC_SUPABASE_URL');
  const serviceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    return { ok: false, status: 500, data: null, error: 'SUPABASE_SERVICE_ROLE_KEY manquante côté serveur' };
  }

  const res = await fetch(`${supabaseUrl.replace(/\/$/, '')}${path}`, {
    ...options,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  return { ok: res.ok, status: res.status, data, error: res.ok ? null : (data?.message || data?.error || text) };
}

async function verifyCallerJwt(authHeader) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const supabaseUrl = getEnv('SUPABASE_URL') || getEnv('VITE_SUPABASE_URL') || getEnv('NEXT_PUBLIC_SUPABASE_URL');
  const anonKey = getEnv('SUPABASE_ANON_KEY') || getEnv('VITE_SUPABASE_ANON_KEY') || getEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY');
  if (!supabaseUrl || !anonKey) return null;

  try {
    const res = await fetch(`${supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, {
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) return null;
    const user = await res.json();
    return user && isUuid(user.id) ? user : null;
  } catch {
    return null;
  }
}

async function sendOneSignalNotification({ appId, restApiKey, recipientUserId, title, body, targetUrl, metadata }) {
  const payload = {
    app_id: appId,
    target_channel: 'push',
    include_aliases: {
      external_id: [recipientUserId],
    },
    headings: {
      fr: title,
      en: title,
    },
    contents: {
      fr: body,
      en: body,
    },
    url: targetUrl,
    chrome_web_icon: `${DEFAULT_APP_ORIGIN}/icon-192.png`,
    chrome_web_badge: `${DEFAULT_APP_ORIGIN}/favicon-32x32.png`,
    data: metadata || {},
  };

  // Supporte les deux formats de clé OneSignal (v2 "os_v2_app_..." via Key et legacy Basic)
  const authPrefix = restApiKey.startsWith('os_v2_') ? 'Key' : 'Basic';

  const res = await fetch('https://api.onesignal.com/notifications', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Authorization: `${authPrefix} ${restApiKey}`,
    },
    body: JSON.stringify(payload),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok || (Array.isArray(json?.errors) && json.errors.length > 0 && !json?.id)) {
    return {
      ok: false,
      error: Array.isArray(json?.errors) ? json.errors.join('; ') : (json?.error || `OneSignal HTTP ${res.status}`),
      raw: json,
    };
  }

  return {
    ok: true,
    oneSignalId: json?.id || null,
    raw: json,
  };
}

async function upsertDeliveryLog(row) {
  return supabaseRestFetch('/rest/v1/push_delivery_logs?on_conflict=idempotency_key', {
    method: 'POST',
    headers: {
      Prefer: 'resolution=merge-duplicates,return=representation',
    },
    body: JSON.stringify(row),
  });
}

async function getExistingLog(idempotencyKey) {
  const encoded = encodeURIComponent(idempotencyKey);
  const res = await supabaseRestFetch(
    `/rest/v1/push_delivery_logs?idempotency_key=eq.${encoded}&select=id,status,attempt_count,onesignal_notification_id&limit=1`
  );
  if (res.ok && Array.isArray(res.data) && res.data.length > 0) {
    return res.data[0];
  }
  return null;
}

async function getUserPrefs(userId) {
  const res = await supabaseRestFetch(
    `/rest/v1/user_notification_preferences?user_id=eq.${encodeURIComponent(userId)}&select=*&limit=1`
  );
  if (res.ok && Array.isArray(res.data) && res.data.length > 0) {
    return res.data[0];
  }
  return null;
}

export async function dispatchPushEvent(params) {
  const appId = getEnv('ONESIGNAL_APP_ID', DEFAULT_ONESIGNAL_APP_ID);
  const restApiKey = getEnv('ONESIGNAL_REST_API_KEY');
  const hasServiceKey = Boolean(getEnv('SUPABASE_SERVICE_ROLE_KEY'));

  if (!restApiKey) {
    return {
      ok: false,
      status: 503,
      error:
        'ONESIGNAL_REST_API_KEY non configurée côté serveur. Ajoutez la clé REST API OneSignal dans les variables d’environnement Vercel/Supabase.',
    };
  }

  const {
    idempotencyKey,
    eventType = 'GENERIC_EVENT',
    category = 'rappel',
    recipientUserIds = [],
    actorUserId = null,
    allowSelfConfirmation = false,
    internalNotificationId = null,
    title,
    body,
    targetUrl = `${DEFAULT_APP_ORIGIN}/dashboard`,
    conversationKey = null,
    metadata = {},
    allowRetry = false,
  } = params;

  const uniqueRecipients = Array.from(new Set(recipientUserIds.filter(isUuid)));
  if (uniqueRecipients.length === 0) {
    return { ok: true, status: 200, results: [], message: 'Aucun destinataire UUID valide.' };
  }

  const cleanTitle = String(title || 'LocaTrust').slice(0, 120);
  const cleanBody = String(body || '').slice(0, 400);
  const cleanUrl = String(targetUrl || `${DEFAULT_APP_ORIGIN}/dashboard`).startsWith('http')
    ? String(targetUrl)
    : `${DEFAULT_APP_ORIGIN}${String(targetUrl).startsWith('/') ? '' : '/'}${String(targetUrl)}`;

  const results = [];

  for (const recipientId of uniqueRecipients) {
    const perRecipientKey = `${String(idempotencyKey || `${eventType}:${Date.now()}`)}:${recipientId}`;

    // 1. Interdiction stricte d'auto-notification sauf confirmation explicite
    if (actorUserId && recipientId === actorUserId && !allowSelfConfirmation) {
      results.push({ recipientId, status: 'skipped_self' });
      continue;
    }

    // 2. Contrôle d'idempotence (zéro doublon)
    let previousAttempts = 0;
    if (hasServiceKey) {
      const existing = await getExistingLog(perRecipientKey);
      if (existing) {
        if (existing.status !== 'failed' || !allowRetry || existing.attempt_count >= 3) {
          results.push({
            recipientId,
            status: 'duplicate_skipped',
            existingStatus: existing.status,
            oneSignalId: existing.onesignal_notification_id,
          });
          continue;
        }
        previousAttempts = Number(existing.attempt_count) || 0;
      }
    }

    // 3. Préférences utilisateur & présence dans la conversation active
    if (hasServiceKey) {
      const prefs = await getUserPrefs(recipientId);
      if (prefs) {
        const prefCol = mapCategoryToPrefColumn(category);
        const categoryEnabled = prefCol ? prefs[prefCol] !== false : true;
        if (prefs.push_enabled === false || !categoryEnabled) {
          await upsertDeliveryLog({
            idempotency_key: perRecipientKey,
            event_type: eventType,
            category,
            recipient_user_id: recipientId,
            actor_user_id: isUuid(actorUserId) ? actorUserId : null,
            internal_notification_id: isUuid(internalNotificationId) ? internalNotificationId : null,
            title: cleanTitle,
            body: cleanBody,
            target_url: cleanUrl,
            metadata,
            status: 'skipped_pref',
            attempt_count: previousAttempts,
            last_attempt_at: new Date().toISOString(),
          });
          results.push({ recipientId, status: 'skipped_pref' });
          continue;
        }

        // Ne pas envoyer de Push message si le destinataire consulte déjà cette conversation (< 45s)
        if (
          category === 'message' &&
          conversationKey &&
          prefs.active_conversation_id &&
          prefs.active_conversation_id === String(conversationKey) &&
          prefs.active_conversation_at
        ) {
          const ageMs = Date.now() - new Date(prefs.active_conversation_at).getTime();
          if (ageMs >= 0 && ageMs < 45000) {
            await upsertDeliveryLog({
              idempotency_key: perRecipientKey,
              event_type: eventType,
              category,
              recipient_user_id: recipientId,
              actor_user_id: isUuid(actorUserId) ? actorUserId : null,
              internal_notification_id: isUuid(internalNotificationId) ? internalNotificationId : null,
              title: cleanTitle,
              body: cleanBody,
              target_url: cleanUrl,
              metadata,
              status: 'skipped_active_chat',
              attempt_count: previousAttempts,
              last_attempt_at: new Date().toISOString(),
            });
            results.push({ recipientId, status: 'skipped_active_chat' });
            continue;
          }
        }
      }
    }

    // 4. Envoi réel à l'API REST OneSignal
    const delivery = await sendOneSignalNotification({
      appId,
      restApiKey,
      recipientUserId: recipientId,
      title: cleanTitle,
      body: cleanBody,
      targetUrl: cleanUrl,
      metadata: {
        ...metadata,
        eventType,
        category,
        targetUrl: cleanUrl,
      },
    });

    // 5. Enregistrement du statut de livraison (séparé du statut is_read interne)
    if (hasServiceKey) {
      await upsertDeliveryLog({
        idempotency_key: perRecipientKey,
        event_type: eventType,
        category,
        recipient_user_id: recipientId,
        actor_user_id: isUuid(actorUserId) ? actorUserId : null,
        internal_notification_id: isUuid(internalNotificationId) ? internalNotificationId : null,
        title: cleanTitle,
        body: cleanBody,
        target_url: cleanUrl,
        metadata,
        status: delivery.ok ? 'sent' : 'failed',
        onesignal_notification_id: delivery.oneSignalId || null,
        error_message: delivery.ok ? null : String(delivery.error || 'Unknown OneSignal error'),
        attempt_count: previousAttempts + 1,
        last_attempt_at: new Date().toISOString(),
      });
    }

    results.push({
      recipientId,
      status: delivery.ok ? 'sent' : 'failed',
      oneSignalId: delivery.oneSignalId || null,
      error: delivery.ok ? undefined : delivery.error,
    });
  }

  return { ok: true, status: 200, results };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  try {
    // Authentification : soit secret interne serveur (Cron/Webhook), soit JWT Supabase valide
    const cronSecret = getEnv('CRON_SECRET') || getEnv('INTERNAL_PUSH_SECRET');
    const providedSecret = req.headers['x-internal-secret'] || req.headers['x-cron-secret'];
    const isInternalAuthorized = Boolean(cronSecret && providedSecret && providedSecret === cronSecret);

    let callerUser = null;
    if (!isInternalAuthorized) {
      callerUser = await verifyCallerJwt(req.headers.authorization || req.headers.Authorization);
      if (!callerUser) {
        return res.status(401).json({ ok: false, error: 'Authentification Supabase requise.' });
      }
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});

    if (!body.title || !body.body) {
      return res.status(400).json({ ok: false, error: 'Champs title et body obligatoires.' });
    }

    const recipientUserIds = Array.isArray(body.recipientUserIds)
      ? body.recipientUserIds
      : body.recipientUserId
      ? [body.recipientUserId]
      : [];

    const result = await dispatchPushEvent({
      idempotencyKey: body.idempotencyKey || `evt:${Date.now()}`,
      eventType: body.eventType || 'APP_EVENT',
      category: body.category || 'rappel',
      recipientUserIds,
      actorUserId: callerUser ? callerUser.id : body.actorUserId,
      allowSelfConfirmation: Boolean(body.allowSelfConfirmation),
      internalNotificationId: body.internalNotificationId,
      title: body.title,
      body: body.body,
      targetUrl: body.targetUrl,
      conversationKey: body.conversationKey,
      metadata: body.metadata || {},
      allowRetry: isInternalAuthorized && Boolean(body.allowRetry),
    });

    return res.status(result.status || 200).json(result);
  } catch (err) {
    console.error('[api/push/send] Erreur:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Erreur interne serveur Push' });
  }
}
