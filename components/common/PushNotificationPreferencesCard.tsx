'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  AlertTriangle,
  Smartphone,
  ShieldCheck,
  Send,
  Loader2,
} from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  OneSignalDeviceStatus,
  UserNotificationPreferences,
  getOneSignalDeviceStatus,
  getUserNotificationPreferences,
  identifyOneSignalUser,
  optOutOneSignalDevice,
  requestOneSignalOptIn,
  saveUserNotificationPreferences,
  triggerOneSignalPush,
} from '@/lib/oneSignalService';

interface PushNotificationPreferencesCardProps {
  userRole?: 'proprietaire' | 'agence' | 'locataire' | 'admin';
}

export const PushNotificationPreferencesCard: React.FC<PushNotificationPreferencesCardProps> = ({
  userRole = 'proprietaire',
}) => {
  const { user, profile } = useAuth();
  const [prefs, setPrefs] = useState<UserNotificationPreferences>({ ...DEFAULT_NOTIFICATION_PREFERENCES });
  const [deviceStatus, setDeviceStatus] = useState<OneSignalDeviceStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [togglingDevice, setTogglingDevice] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  const showFeedback = (type: 'success' | 'error' | 'info', message: string) => {
    setFeedback({ type, message });
    window.setTimeout(() => {
      setFeedback((curr) => (curr?.message === message ? null : curr));
    }, 5000);
  };

  const refreshStatus = useCallback(async () => {
    const status = await getOneSignalDeviceStatus();
    setDeviceStatus(status);
  }, []);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      try {
        const [loadedPrefs, status] = await Promise.all([
          user?.id ? getUserNotificationPreferences(user.id) : Promise.resolve({ ...DEFAULT_NOTIFICATION_PREFERENCES }),
          getOneSignalDeviceStatus(),
        ]);
        if (!mounted) return;
        setPrefs(loadedPrefs);
        setDeviceStatus(status);
      } finally {
        if (mounted) setLoading(false);
      }
    };
    load();
    return () => {
      mounted = false;
    };
  }, [user?.id]);

  const handleTogglePref = async (key: keyof UserNotificationPreferences, value: boolean) => {
    const nextPrefs = { ...prefs, [key]: value };
    setPrefs(nextPrefs);
    if (!user?.id) return;

    setSaving(true);
    const res = await saveUserNotificationPreferences(user.id, nextPrefs);
    setSaving(false);

    if (res.success) {
      showFeedback('success', 'Préférences enregistrées et synchronisées sur tous vos appareils.');
    } else {
      showFeedback('error', res.error || 'Impossible de sauvegarder vos préférences.');
    }
  };

  const handleEnableDevicePush = async () => {
    setTogglingDevice(true);
    try {
      const res = await requestOneSignalOptIn(user?.id);
      await refreshStatus();
      if (res.success) {
        if (user?.id && !prefs.push_enabled) {
          const updated = { ...prefs, push_enabled: true };
          setPrefs(updated);
          await saveUserNotificationPreferences(user.id, updated);
        }
        showFeedback('success', 'Notifications Push activées sur cet appareil !');
      } else {
        showFeedback('error', res.error || "L'autorisation de notification n'a pas été accordée.");
      }
    } finally {
      setTogglingDevice(false);
    }
  };

  const handleDisableDevicePush = async () => {
    setTogglingDevice(true);
    try {
      await optOutOneSignalDevice();
      await refreshStatus();
      showFeedback('info', 'Notifications Push désactivées sur cet appareil. Vos notifications internes restent actives.');
    } finally {
      setTogglingDevice(false);
    }
  };

  const handleSendTestPush = async () => {
    if (!user?.id) return;
    setSendingTest(true);
    try {
      await identifyOneSignalUser(user.id, {
        role: profile?.role || 'user',
        accountType: profile?.account_type || userRole,
      });
      const res = await triggerOneSignalPush({
        idempotencyKey: `test_push:${user.id}:${Date.now()}`,
        eventType: 'TEST_PUSH',
        category: 'rappel',
        recipientUserId: user.id,
        actorUserId: user.id,
        allowSelfConfirmation: true,
        title: 'LocaTrust — Notifications actives',
        body: 'Votre appareil est bien connecté à OneSignal. Vous recevrez vos alertes importantes en temps réel.',
        targetUrl: 'https://locatrust.site/dashboard?tab=settings',
      });
      if (res.ok) {
        showFeedback('success', 'Notification Push de test envoyée ! Vérifiez votre barre de notifications.');
      } else {
        showFeedback('error', res.error || "Échec de l'envoi du test Push.");
      }
    } finally {
      setSendingTest(false);
    }
  };

  const isTenant = userRole === 'locataire';
  const categoryItems: Array<{
    key: keyof UserNotificationPreferences;
    title: string;
    description: string;
    visible?: boolean;
  }> = [
    {
      key: 'demandes_enabled',
      title: 'Demandes de location & visites',
      description: isTenant
        ? 'Acceptation ou refus de vos demandes de location et visites.'
        : 'Nouvelles demandes de location, demandes de visite et annulations.',
    },
    {
      key: 'paiements_enabled',
      title: 'Paiements de loyers, cautions & reçus',
      description: isTenant
        ? 'Validation ou rejet de vos paiements et disponibilité de vos quittances.'
        : 'Paiements déclarés par vos locataires et confirmation de reçus émis.',
    },
    {
      key: 'contrats_enabled',
      title: 'Contrats de bail & signatures',
      description: 'Transmission de bail, signatures des parties et finalisation de contrat.',
    },
    {
      key: 'maintenance_enabled',
      title: 'Maintenance & gestion des logements',
      description: 'Nouveaux signalements, réponses aux tickets et changements de statut.',
    },
    {
      key: 'messages_enabled',
      title: 'Messagerie directe',
      description: 'Nouveaux messages reçus (uniquement lorsque vous ne consultez pas déjà la conversation).',
    },
    {
      key: 'rappels_enabled',
      title: "Rappels automatiques d'échéance",
      description: isTenant
        ? "Rappels avant l'échéance, le jour J et alertes en cas de retard de loyer."
        : 'Rappels des paiements en attente de validation et suivi des échéances.',
    },
    {
      key: 'abonnements_enabled',
      title: 'Abonnement LocaTrust',
      description: "Rappels avant expiration et confirmations de renouvellement d'abonnement.",
      visible: !isTenant,
    },
  ];

  if (loading) {
    return (
      <div className="p-6 rounded-2xl border border-slate-200 bg-slate-50 flex items-center justify-center gap-2 text-xs font-bold text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
        <span>Chargement de vos préférences de notifications...</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 text-xs">
      {/* Carte moderne d'activation des notifications Push LocaTrust */}
      <div className="relative overflow-hidden p-5 sm:p-6 rounded-3xl bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 text-white shadow-lg border border-slate-800 space-y-4">
        <div className="pointer-events-none absolute -top-12 -right-12 w-40 h-40 rounded-full bg-blue-500/20 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-10 -left-10 w-36 h-36 rounded-full bg-amber-500/15 blur-2xl" />

        <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-md border ${
                deviceStatus?.optedIn
                  ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                  : deviceStatus?.permission === 'denied'
                  ? 'bg-rose-500/20 border-rose-400/40 text-rose-300'
                  : 'bg-blue-500/25 border-blue-400/40 text-blue-200'
              }`}
            >
              {deviceStatus?.optedIn ? (
                <BellRing className="w-6 h-6" />
              ) : deviceStatus?.permission === 'denied' ? (
                <BellOff className="w-6 h-6" />
              ) : (
                <Smartphone className="w-6 h-6" />
              )}
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="font-black text-white text-sm sm:text-base tracking-tight">
                  Alertes Push LocaTrust en temps réel
                </h4>
                {deviceStatus?.optedIn ? (
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-200 font-extrabold text-[10px]">
                    Activées sur cet appareil
                  </span>
                ) : deviceStatus?.permission === 'denied' ? (
                  <span className="px-2.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/30 text-rose-200 font-extrabold text-[10px]">
                    Bloquées par le navigateur
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/30 text-amber-200 font-extrabold text-[10px]">
                    Désactivées par défaut
                  </span>
                )}
              </div>
              <p className="text-slate-300 leading-relaxed max-w-xl">
                Recevez instantanément vos alertes de loyers, quittances, contrats, demandes et messages sur votre téléphone ou ordinateur — désactivable à tout moment ici.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {deviceStatus?.optedIn ? (
              <>
                <button
                  type="button"
                  onClick={handleSendTestPush}
                  disabled={sendingTest}
                  className="px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white font-extrabold flex items-center gap-1.5 transition-all disabled:opacity-50"
                >
                  {sendingTest ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5 text-blue-300" />}
                  <span>Tester</span>
                </button>
                <button
                  type="button"
                  onClick={handleDisableDevicePush}
                  disabled={togglingDevice}
                  className="px-3.5 py-2.5 rounded-xl bg-rose-500/90 hover:bg-rose-600 text-white font-extrabold flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
                >
                  {togglingDevice ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BellOff className="w-3.5 h-3.5" />}
                  <span>Désactiver</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleEnableDevicePush}
                disabled={togglingDevice || deviceStatus?.supported === false}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-blue-500 to-indigo-500 hover:from-blue-600 hover:to-indigo-600 text-white font-black shadow-md shadow-blue-900/40 flex items-center gap-2 transition-all active:scale-95 disabled:opacity-50"
              >
                {togglingDevice ? <Loader2 className="w-4 h-4 animate-spin" /> : <BellRing className="w-4 h-4" />}
                <span>Activer les notifications</span>
              </button>
            )}
          </div>
        </div>

        {deviceStatus?.permission === 'denied' && (
          <div className="relative p-3 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-100 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
            <span>
              Votre navigateur bloque actuellement les notifications pour <strong>locatrust.site</strong>. Cliquez sur
              l&apos;icône de cadenas dans la barre d&apos;adresse pour réautoriser les notifications.
            </span>
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border font-bold flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : feedback.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-blue-50 border-blue-200 text-blue-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Interrupteur global du compte (tous appareils) */}
      <label className="flex items-center justify-between p-4 bg-white rounded-2xl border-2 border-slate-200 hover:border-blue-300 cursor-pointer transition-colors">
        <div>
          <span className="font-black text-slate-900 block text-sm">
            Recevoir les notifications Push sur mon compte
          </span>
          <span className="text-slate-500">
            Désactive ou réactive globalement les envois Push OneSignal pour tous vos appareils.
          </span>
        </div>
        <input
          type="checkbox"
          checked={prefs.push_enabled}
          disabled={saving}
          onChange={(e) => handleTogglePref('push_enabled', e.target.checked)}
          className="w-5 h-5 text-blue-600 rounded-lg cursor-pointer"
        />
      </label>

      {/* Préférences par catégorie */}
      <div className={`space-y-2.5 transition-opacity ${prefs.push_enabled ? 'opacity-100' : 'opacity-50 pointer-events-none'}`}>
        {categoryItems
          .filter((item) => item.visible !== false)
          .map((item) => (
            <label
              key={item.key}
              className="flex items-center justify-between gap-3 p-3.5 bg-slate-50 hover:bg-slate-100/80 rounded-2xl border border-slate-200 cursor-pointer transition-colors"
            >
              <div>
                <span className="font-extrabold text-slate-900 block">{item.title}</span>
                <span className="text-slate-500">{item.description}</span>
              </div>
              <input
                type="checkbox"
                checked={Boolean(prefs[item.key])}
                disabled={saving || !prefs.push_enabled}
                onChange={(e) => handleTogglePref(item.key, e.target.checked)}
                className="w-5 h-5 text-blue-600 rounded-lg cursor-pointer shrink-0"
              />
            </label>
          ))}
      </div>

      {/* Garantie d'historique interne */}
      <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-start gap-2.5 text-slate-600">
        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong className="text-slate-800">Historique interne préservé :</strong> même si vous désactivez les
          notifications Push, toutes les alertes importantes concernant vos paiements, reçus et contrats restent
          accessibles dans votre centre de notifications interne LocaTrust.
        </p>
      </div>
    </div>
  );
};
