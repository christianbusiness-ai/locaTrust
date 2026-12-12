// api/push/cron-reminders.js
// Moteur de rappels automatiques OneSignal + Notifications Internes LocaTrust.
// Exécuté automatiquement chaque matin via Vercel Cron (08h00 UTC = 08h00 Abidjan)
// ou manuellement avec le header Authorization: Bearer <CRON_SECRET>.
//
// Rappels gérés sur les dates et statuts réels dans Supabase :
// 1. Rappel avant la date d'échéance du loyer (J-3) — jamais si déjà payé/validé
// 2. Rappel le jour de l'échéance (Jour J) — jamais si déjà payé/validé
// 3. Alerte en cas de retard de paiement (dès J+1 après l'échéance) — jamais si déjà payé/validé
// 4. Rappel au propriétaire/agence des paiements déclarés en attente de validation (> 24h)
// 5. Rappel avant expiration d'un abonnement (J-7 et J-2)
// 6. Retry automatique des livraisons Push OneSignal en échec (< 3 tentatives, sans doublon)

import { dispatchPushEvent } from './send.js';

export const config = {
  runtime: 'nodejs',
};

const APP_ORIGIN = 'https://locatrust.site';
const PAID_STATUSES = new Set(['valide', 'confirme', 'paye', 'paid', 'approved', 'valide_bailleur']);
const PENDING_STATUSES = new Set(['declare', 'en_attente', 'pending', 'en_attente_validation']);

function getEnv(name, fallback = '') {
  return (process.env[name] || fallback).trim();
}

async function supabaseRest(path, options = {}) {
  const supabaseUrl = getEnv('SUPABASE_URL') || getEnv('VITE_SUPABASE_URL') || getEnv('NEXT_PUBLIC_SUPABASE_URL');
  const serviceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    throw new Error('SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY manquante pour le cron de rappels.');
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

  return { ok: res.ok, status: res.status, data };
}

async function createInternalNotification({ userId, title, message, category, link, data }) {
  try {
    await supabaseRest('/rest/v1/notifications', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        user_id: userId,
        title,
        message,
        type: category,
        category,
        read: false,
        is_read: false,
        link,
        data: data || {},
      }),
    });
  } catch {
    // Non bloquant
  }
}

function getMonthKey(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function getDayKey(date) {
  return date.toISOString().slice(0, 10);
}

function isMonthAlreadyPaid(payments, contractId, monthKey) {
  return payments.some((p) => {
    if (p.contract_id !== contractId) return false;
    const status = String(p.status || '').toLowerCase();
    if (!PAID_STATUSES.has(status)) return false;

    const period = String(p.month_period || p.rent_month || p.period || p.created_at || '');
    return period.startsWith(monthKey);
  });
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  // Protection du cron : autoriser Vercel Cron ou secret CRON_SECRET
  const cronSecret = getEnv('CRON_SECRET');
  const authHeader = req.headers.authorization || req.headers.Authorization || '';
  const isVercelCron = Boolean(req.headers['x-vercel-cron']);
  if (cronSecret && !isVercelCron && authHeader !== `Bearer ${cronSecret}`) {
    return res.status(401).json({ ok: false, error: 'Non autorisé' });
  }

  const now = new Date();
  const todayDay = now.getUTCDate();
  const monthKey = getMonthKey(now);
  const dayKey = getDayKey(now);

  const summary = {
    date: dayKey,
    rentBeforeDue: 0,
    rentDueToday: 0,
    rentLate: 0,
    pendingValidationOwner: 0,
    subscriptionExpiring: 0,
    retriedFailed: 0,
    errors: [],
  };

  try {
    // 1. Contrats actifs + paiements du mois courant
    const [contractsRes, paymentsRes] = await Promise.all([
      supabaseRest(
        `/rest/v1/contracts?status=in.(actif,active,contrat_actif,en_cours)&select=id,contract_number,property_id,owner_id,tenant_id,monthly_rent,payment_due_day,end_date`
      ),
      supabaseRest(
        `/rest/v1/rent_payments?select=id,contract_id,tenant_id,owner_id,amount,status,month_period,rent_month,created_at&order=created_at.desc&limit=1000`
      ),
    ]);

    const contracts = Array.isArray(contractsRes.data) ? contractsRes.data : [];
    const payments = Array.isArray(paymentsRes.data) ? paymentsRes.data : [];

    for (const contract of contracts) {
      if (!contract.tenant_id) continue;
      const dueDay = Math.min(28, Math.max(1, Number(contract.payment_due_day) || 5));

      // Ne jamais envoyer de rappel pour un loyer déjà payé et validé
      if (isMonthAlreadyPaid(payments, contract.id, monthKey)) {
        continue;
      }

      const amountLabel = contract.monthly_rent
        ? `${Number(contract.monthly_rent).toLocaleString('fr-FR')} FCFA`
        : 'votre loyer';

      // A. Rappel 3 jours avant échéance
      if (todayDay === Math.max(1, dueDay - 3) && dueDay > 3) {
        const title = 'Rappel de paiement';
        const body = `Votre prochaine échéance de loyer (${amountLabel}) approche (le ${dueDay} du mois). Pensez à effectuer votre paiement.`;
        const result = await dispatchPushEvent({
          idempotencyKey: `reminder:rent_before:${contract.id}:${monthKey}`,
          eventType: 'RENT_REMINDER_BEFORE_DUE',
          category: 'rappel',
          recipientUserIds: [contract.tenant_id],
          title,
          body,
          targetUrl: `${APP_ORIGIN}/dashboard?tab=payments`,
          metadata: { contractId: contract.id, monthKey },
        });
        if (result.results?.some((r) => r.status === 'sent')) {
          summary.rentBeforeDue++;
          await createInternalNotification({
            userId: contract.tenant_id,
            title,
            message: body,
            category: 'paiement',
            link: '/dashboard?tab=payments',
            data: { contractId: contract.id, monthKey },
          });
        }
      }

      // B. Rappel le jour de l'échéance
      if (todayDay === dueDay) {
        const title = "Échéance de loyer aujourd'hui";
        const body = `Votre loyer (${amountLabel}) est attendu aujourd'hui. Déclarez votre paiement dès qu'il est effectué pour obtenir votre quittance.`;
        const result = await dispatchPushEvent({
          idempotencyKey: `reminder:rent_due:${contract.id}:${monthKey}`,
          eventType: 'RENT_REMINDER_DUE_DAY',
          category: 'rappel',
          recipientUserIds: [contract.tenant_id],
          title,
          body,
          targetUrl: `${APP_ORIGIN}/dashboard?tab=payments`,
          metadata: { contractId: contract.id, monthKey },
        });
        if (result.results?.some((r) => r.status === 'sent')) {
          summary.rentDueToday++;
          await createInternalNotification({
            userId: contract.tenant_id,
            title,
            message: body,
            category: 'paiement',
            link: '/dashboard?tab=payments',
            data: { contractId: contract.id, monthKey },
          });
        }
      }

      // C. Alerte dès le dépassement du jour d'échéance (J+1 et relance J+5)
      const daysLate = todayDay - dueDay;
      if (daysLate === 1 || daysLate === 5) {
        const title = 'Alerte retard de loyer';
        const body = `Votre loyer (${amountLabel}) est en retard de ${daysLate} jour${daysLate > 1 ? 's' : ''} (échéance le ${dueDay}). Régularisez rapidement sur LocaTrust.`;
        const result = await dispatchPushEvent({
          idempotencyKey: `reminder:rent_late:${contract.id}:${monthKey}:d${daysLate}`,
          eventType: 'RENT_LATE_ALERT',
          category: 'rappel',
          recipientUserIds: [contract.tenant_id],
          title,
          body,
          targetUrl: `${APP_ORIGIN}/dashboard?tab=payments`,
          metadata: { contractId: contract.id, monthKey, daysLate },
        });
        if (result.results?.some((r) => r.status === 'sent')) {
          summary.rentLate++;
          await createInternalNotification({
            userId: contract.tenant_id,
            title,
            message: body,
            category: 'paiement',
            link: '/dashboard?tab=payments',
            data: { contractId: contract.id, monthKey, daysLate },
          });
        }
      }
    }

    // 2. Rappel au propriétaire/agence pour les paiements déclarés en attente de validation (> 24h)
    const twentyFourHoursAgo = Date.now() - 24 * 60 * 60 * 1000;
    for (const pmt of payments) {
      const status = String(pmt.status || '').toLowerCase();
      if (!PENDING_STATUSES.has(status) || !pmt.owner_id) continue;
      const createdAtMs = new Date(pmt.created_at || 0).getTime();
      if (!createdAtMs || createdAtMs > twentyFourHoursAgo) continue;

      const amountLabel = pmt.amount ? `${Number(pmt.amount).toLocaleString('fr-FR')} FCFA` : 'un loyer';
      const title = 'Paiement en attente de validation';
      const body = `Un paiement déclaré (${amountLabel}) attend votre vérification depuis plus de 24h. Validez-le pour émettre la quittance.`;
      const result = await dispatchPushEvent({
        idempotencyKey: `reminder:pending_pmt:${pmt.id}:${dayKey}`,
        eventType: 'OWNER_PENDING_PAYMENT_REMINDER',
        category: 'rappel',
        recipientUserIds: [pmt.owner_id],
        title,
        body,
        targetUrl: `${APP_ORIGIN}/dashboard?tab=payments`,
        metadata: { paymentId: pmt.id },
      });
      if (result.results?.some((r) => r.status === 'sent')) {
        summary.pendingValidationOwner++;
      }
    }

    // 3. Rappel avant expiration d'un abonnement (J-7 et J-2)
    const subsRes = await supabaseRest(
      `/rest/v1/subscriptions?status=in.(active,actif,trialing)&select=id,user_id,plan_name,current_period_end,expires_at`
    ).catch(() => ({ ok: false, data: [] }));

    const subscriptions = Array.isArray(subsRes.data) ? subsRes.data : [];
    for (const sub of subscriptions) {
      const expRaw = sub.current_period_end || sub.expires_at;
      if (!expRaw || !sub.user_id) continue;
      const daysRemaining = Math.ceil((new Date(expRaw).getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
      if (daysRemaining === 7 || daysRemaining === 2) {
        const title = 'Votre abonnement expire bientôt';
        const body = `Votre abonnement LocaTrust arrive à échéance dans ${daysRemaining} jours. Renouvelez-le pour éviter toute interruption.`;
        const result = await dispatchPushEvent({
          idempotencyKey: `reminder:sub_exp:${sub.id}:d${daysRemaining}`,
          eventType: 'SUBSCRIPTION_EXPIRING_REMINDER',
          category: 'abonnement',
          recipientUserIds: [sub.user_id],
          title,
          body,
          targetUrl: `${APP_ORIGIN}/dashboard?tab=subscription`,
          metadata: { subscriptionId: sub.id, daysRemaining },
        });
        if (result.results?.some((r) => r.status === 'sent')) {
          summary.subscriptionExpiring++;
          await createInternalNotification({
            userId: sub.user_id,
            title,
            message: body,
            category: 'abonnement',
            link: '/dashboard?tab=subscription',
            data: { subscriptionId: sub.id, daysRemaining },
          });
        }
      }
    }

    // 4. Retry automatique des notifications Push en échec (< 3 tentatives, sans doublon)
    const failedLogsRes = await supabaseRest(
      `/rest/v1/push_delivery_logs?status=eq.failed&attempt_count=lt.3&select=*&limit=25`
    ).catch(() => ({ ok: false, data: [] }));

    const failedLogs = Array.isArray(failedLogsRes.data) ? failedLogsRes.data : [];
    for (const log of failedLogs) {
      const baseKey = String(log.idempotency_key || '').replace(new RegExp(`:${log.recipient_user_id}$`), '');
      const retryRes = await dispatchPushEvent({
        idempotencyKey: baseKey,
        eventType: log.event_type,
        category: log.category,
        recipientUserIds: [log.recipient_user_id],
        actorUserId: log.actor_user_id,
        allowSelfConfirmation: true,
        internalNotificationId: log.internal_notification_id,
        title: log.title,
        body: log.body,
        targetUrl: log.target_url,
        metadata: log.metadata || {},
        allowRetry: true,
      });
      if (retryRes.results?.some((r) => r.status === 'sent')) {
        summary.retriedFailed++;
      }
    }

    return res.status(200).json({ ok: true, summary });
  } catch (err) {
    console.error('[api/push/cron-reminders] Erreur:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Erreur cron rappels', summary });
  }
}
