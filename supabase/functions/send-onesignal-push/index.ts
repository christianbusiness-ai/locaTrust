// supabase/functions/send-onesignal-push/index.ts
// Supabase Edge Function sécurisée pour l'envoi de notifications Push OneSignal.
// Déploiement : supabase functions deploy send-onesignal-push
// Secrets requis :
//   supabase secrets set ONESIGNAL_APP_ID=03bdb701-cf4b-49bd-af86-2e3b782fa9b7
//   supabase secrets set ONESIGNAL_REST_API_KEY=<votre_cle_rest_onesignal>

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-internal-secret',
};

const DEFAULT_APP_ID = '03bdb701-cf4b-49bd-af86-2e3b782fa9b7';
const DEFAULT_ORIGIN = 'https://locatrust.site';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_REGEX.test(v.trim());
}

function mapCategoryToPrefColumn(category: string): string | null {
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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Method Not Allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const appId = (Deno.env.get('ONESIGNAL_APP_ID') ?? DEFAULT_APP_ID).trim();
    const restApiKey = (Deno.env.get('ONESIGNAL_REST_API_KEY') ?? '').trim();
    const internalSecret = (Deno.env.get('INTERNAL_PUSH_SECRET') ?? '').trim();

    if (!restApiKey) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Secret ONESIGNAL_REST_API_KEY manquant dans Supabase Edge Functions.' }),
        { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    // Authentification : soit secret interne (Webhook/Cron), soit JWT Supabase utilisateur
    const providedSecret = req.headers.get('x-internal-secret') ?? '';
    const isInternal = Boolean(internalSecret && providedSecret === internalSecret);

    let callerId: string | null = null;
    if (!isInternal) {
      const authHeader = req.headers.get('Authorization') ?? '';
      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: userData, error: userErr } = await userClient.auth.getUser();
      if (userErr || !userData?.user?.id) {
        return new Response(JSON.stringify({ ok: false, error: 'Authentification requise.' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      callerId = userData.user.id;
    }

    const body = await req.json();
    const recipients: string[] = Array.from(
      new Set(
        (Array.isArray(body.recipientUserIds)
          ? body.recipientUserIds
          : body.recipientUserId
          ? [body.recipientUserId]
          : []
        ).filter(isUuid)
      )
    );

    const title = String(body.title || 'LocaTrust').slice(0, 120);
    const message = String(body.body || '').slice(0, 400);
    const category = String(body.category || 'rappel');
    const eventType = String(body.eventType || 'APP_EVENT');
    const targetUrl = String(body.targetUrl || `${DEFAULT_ORIGIN}/dashboard`);
    const actorUserId = callerId || (isUuid(body.actorUserId) ? body.actorUserId : null);
    const allowSelf = Boolean(body.allowSelfConfirmation);
    const conversationKey = body.conversationKey ? String(body.conversationKey) : null;
    const baseKey = String(body.idempotencyKey || `${eventType}:${Date.now()}`);

    const authPrefix = restApiKey.startsWith('os_v2_') ? 'Key' : 'Basic';
    const results: Array<Record<string, unknown>> = [];

    for (const recipientId of recipients) {
      const idemKey = `${baseKey}:${recipientId}`;

      if (actorUserId && recipientId === actorUserId && !allowSelf) {
        results.push({ recipientId, status: 'skipped_self' });
        continue;
      }

      // Idempotence stricte
      const { data: existing } = await adminClient
        .from('push_delivery_logs')
        .select('id, status, attempt_count, onesignal_notification_id')
        .eq('idempotency_key', idemKey)
        .maybeSingle();

      if (existing && (existing.status !== 'failed' || !body.allowRetry || existing.attempt_count >= 3)) {
        results.push({ recipientId, status: 'duplicate_skipped', existingStatus: existing.status });
        continue;
      }

      // Préférences utilisateur & présence chat actif
      const { data: prefs } = await adminClient
        .from('user_notification_preferences')
        .select('*')
        .eq('user_id', recipientId)
        .maybeSingle();

      if (prefs) {
        const prefCol = mapCategoryToPrefColumn(category);
        const catEnabled = prefCol ? (prefs as Record<string, unknown>)[prefCol] !== false : true;
        if (prefs.push_enabled === false || !catEnabled) {
          await adminClient.from('push_delivery_logs').upsert(
            {
              idempotency_key: idemKey,
              event_type: eventType,
              category,
              recipient_user_id: recipientId,
              actor_user_id: actorUserId,
              title,
              body: message,
              target_url: targetUrl,
              status: 'skipped_pref',
              last_attempt_at: new Date().toISOString(),
            },
            { onConflict: 'idempotency_key' }
          );
          results.push({ recipientId, status: 'skipped_pref' });
          continue;
        }

        if (
          category === 'message' &&
          conversationKey &&
          prefs.active_conversation_id === conversationKey &&
          prefs.active_conversation_at
        ) {
          const ageMs = Date.now() - new Date(prefs.active_conversation_at).getTime();
          if (ageMs >= 0 && ageMs < 45000) {
            await adminClient.from('push_delivery_logs').upsert(
              {
                idempotency_key: idemKey,
                event_type: eventType,
                category,
                recipient_user_id: recipientId,
                actor_user_id: actorUserId,
                title,
                body: message,
                target_url: targetUrl,
                status: 'skipped_active_chat',
                last_attempt_at: new Date().toISOString(),
              },
              { onConflict: 'idempotency_key' }
            );
            results.push({ recipientId, status: 'skipped_active_chat' });
            continue;
          }
        }
      }

      // Appel API OneSignal
      const osRes = await fetch('https://api.onesignal.com/notifications', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Authorization: `${authPrefix} ${restApiKey}`,
        },
        body: JSON.stringify({
          app_id: appId,
          target_channel: 'push',
          include_aliases: { external_id: [recipientId] },
          headings: { fr: title, en: title },
          contents: { fr: message, en: message },
          url: targetUrl,
          chrome_web_icon: `${DEFAULT_ORIGIN}/icon-192.png`,
          chrome_web_badge: `${DEFAULT_ORIGIN}/favicon-32x32.png`,
          data: { ...(body.metadata || {}), eventType, category, targetUrl },
        }),
      });

      const osJson = await osRes.json().catch(() => ({}));
      const ok = osRes.ok && !(Array.isArray(osJson?.errors) && osJson.errors.length > 0 && !osJson?.id);

      await adminClient.from('push_delivery_logs').upsert(
        {
          idempotency_key: idemKey,
          event_type: eventType,
          category,
          recipient_user_id: recipientId,
          actor_user_id: actorUserId,
          internal_notification_id: isUuid(body.internalNotificationId) ? body.internalNotificationId : null,
          title,
          body: message,
          target_url: targetUrl,
          metadata: body.metadata || {},
          status: ok ? 'sent' : 'failed',
          onesignal_notification_id: osJson?.id || null,
          error_message: ok ? null : String(osJson?.errors?.join?.('; ') || osJson?.error || `HTTP ${osRes.status}`),
          attempt_count: (existing?.attempt_count || 0) + 1,
          last_attempt_at: new Date().toISOString(),
        },
        { onConflict: 'idempotency_key' }
      );

      results.push({ recipientId, status: ok ? 'sent' : 'failed', oneSignalId: osJson?.id || null });
    }

    return new Response(JSON.stringify({ ok: true, results }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: (err as Error)?.message || 'Internal error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
