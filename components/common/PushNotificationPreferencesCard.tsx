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
      {/* Statut de l'appareil courant & bouton Opt-in / Opt-out OneSignal */}
      <div className="p-4 sm:p-5 rounded-2xl border border-blue-200 bg-gradient-to-br from-blue-50/80 via-white to-slate-50 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                deviceStatus?.optedIn
                  ? 'bg-emerald-100 text-emerald-700'
                  : deviceStatus?.permission === 'denied'
                  ? 'bg-rose-100 text-rose-700'
                  : 'bg-blue-100 text-blue-700'
              }`}
            >
              {deviceStatus?.optedIn ? (
                <BellRing className="w-5 h-5" />
              ) : deviceStatus?.permission === 'denied' ? (
                <BellOff className="w-5 h-5" />
              ) : (
                <Smartphone className="w-5 h-5" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="font-black text-slate-900 text-sm">Notifications Push (Téléphone & Ordinateur)</h4>
                {deviceStatus?.optedIn ? (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-extrabold text-[10px]">
                    Actives sur cet appareil
                  </span>
                ) : deviceStatus?.permission === 'denied' ? (
                  <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-extrabold text-[10px]">
                    Bloquées par le navigateur
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-extrabold text-[10px]">
                    Non activées
                  </span>
                )}
              </div>
              <p className="text-slate-600 mt-0.5 leading-relaxed">
                Recevez vos alertes de paiements, contrats, demandes et messages même lorsque LocaTrust est fermé.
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
                  className="px-3 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-extrabold flex items-center gap-1.5 transition-all disabled:opacity-50"
                >
                  {sendingTest ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5 text-blue-600" />}
                  <span>Tester</span>
                </button>
                <button
                  type="button"
                  onClick={handleDisableDevicePush}
                  disabled={togglingDevice}
                  className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold flex items-center gap-1.5 transition-all disabled:opacity-50"
                >
                  {togglingDevice ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BellOff className="w-3.5 h-3.5" />}
                  <span>Désactiver ici</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleEnableDevicePush}
                disabled={togglingDevice || deviceStatus?.supported === false}
                className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold shadow-sm flex items-center gap-2 transition-all disabled:opacity-50"
              >
                {togglingDevice ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bell className="w-4 h-4" />}
                <span>Activer les notifications Push</span>
              </button>
            )}
          </div>
        </div>

        {deviceStatus?.permission === 'denied' && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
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
