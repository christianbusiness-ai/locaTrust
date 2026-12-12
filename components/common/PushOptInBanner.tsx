'use client';

import React, { useEffect, useState } from 'react';
import { BellRing, X, Loader2 } from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { getOneSignalDeviceStatus, requestOneSignalOptIn } from '@/lib/oneSignalService';

const DISMISS_KEY = 'locatrust_push_banner_dismissed_v1';

/**
 * Bandeau discret et non intrusif proposé dans l'espace membre connecté.
 * Ne force JAMAIS la popup navigateur dès l'arrivée sur le site.
 */
export const PushOptInBanner: React.FC = () => {
  const { user } = useAuth();
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!user?.id || typeof window === 'undefined') {
      setVisible(false);
      return;
    }

    try {
      if (localStorage.getItem(DISMISS_KEY) === '1') {
        setVisible(false);
        return;
      }
    } catch {}

    let active = true;
    getOneSignalDeviceStatus().then((status) => {
      if (!active) return;
      if (status.supported && status.permission === 'default' && !status.optedIn) {
        setVisible(true);
      } else {
        setVisible(false);
      }
    });

    return () => {
      active = false;
    };
  }, [user?.id]);

  if (!visible || !user?.id) return null;

  const handleDismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {}
  };

  const handleEnable = async () => {
    setLoading(true);
    try {
      const res = await requestOneSignalOptIn(user.id);
      if (res.success || res.permission === 'denied') {
        setVisible(false);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mb-4 rounded-2xl border border-blue-200 bg-gradient-to-r from-blue-50 via-white to-indigo-50 px-4 py-3 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fadeIn">
      <div className="flex items-start sm:items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-sm">
          <BellRing className="w-4 h-4" />
        </div>
        <div className="text-xs">
          <p className="font-black text-slate-900">Ne manquez aucune alerte importante</p>
          <p className="text-slate-600">
            Activez les notifications Push pour être prévenu de vos paiements, contrats, demandes et messages même hors de LocaTrust.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
        <button
          type="button"
          onClick={handleEnable}
          disabled={loading}
          className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BellRing className="w-3.5 h-3.5" />}
          <span>Activer</span>
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Plus tard"
          className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
