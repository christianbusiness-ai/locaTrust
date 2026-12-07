'use client';

import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, Home, Loader2 } from 'lucide-react';
import { getPublicPropertyById, PublicCatalogProperty } from '@/src/lib/db';
import { PublicPropertyDetailModal } from '@/components/landing/PublicPropertyDetailModal';

export const PublicPropertyPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [property, setProperty] = useState<PublicCatalogProperty | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    if (!id) {
      setProperty(null);
      setLoading(false);
      return;
    }
    getPublicPropertyById(id).then((res) => {
      if (!active) return;
      setProperty(res.data);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FAFBFC] flex flex-col items-center justify-center gap-3 p-6">
        <Loader2 className="w-8 h-8 animate-spin text-slate-600" />
        <p className="text-xs font-bold text-slate-500">Chargement de l'annonce...</p>
      </div>
    );
  }

  if (!property) {
    return (
      <div className="min-h-screen bg-[#FAFBFC] flex items-center justify-center p-6">
        <div className="bg-white rounded-3xl border border-slate-200 p-8 sm:p-10 max-w-md w-full text-center shadow-sm space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
            <Home className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-extrabold text-slate-900">Annonce indisponible</h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            Ce logement n'est plus disponible ou a déjà été loué sur LocaTrust.
          </p>
          <Link
            to="/"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Retour au catalogue</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <PublicPropertyDetailModal
      property={property}
      onClose={() => navigate('/')}
      asPage
    />
  );
};
