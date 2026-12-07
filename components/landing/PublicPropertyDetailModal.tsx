'use client';

import React, { useState } from 'react';
import {
  X,
  MapPin,
  Bed,
  Bath,
  Maximize2,
  ShieldCheck,
  Calendar,
  Send,
  MessageCircle,
  Home,
  Building2,
  ChevronLeft,
  ChevronRight,
  Lock,
  ArrowRight,
  CheckCircle2,
  Sofa,
  Sparkles,
  UserPlus,
  LogIn
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { PublicCatalogProperty } from '@/src/lib/db';
import { formatFCFA } from '@/lib/utils';
import { useAuth } from '@/src/context/AuthContext';
import { PendingPropertyAction, setPendingPropertyIntent } from '@/src/lib/uiPreferences';

interface PublicPropertyDetailModalProps {
  property: PublicCatalogProperty;
  onClose: () => void;
  asPage?: boolean;
}

const ACTION_LABELS: Record<PendingPropertyAction, string> = {
  visit: 'Demander une visite',
  apply: 'Envoyer une demande de location',
  contact: 'Contacter le bailleur / l’agence',
  contract: 'Demander un contrat de bail'
};

export const PublicPropertyDetailModal: React.FC<PublicPropertyDetailModalProps> = ({
  property,
  onClose,
  asPage = false
}) => {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const [photoIndex, setPhotoIndex] = useState(0);
  const [authPromptAction, setAuthPromptAction] = useState<PendingPropertyAction | null>(null);

  const photos = property.photos || [];
  const activePhoto = photos[photoIndex] || null;

  const locationParts = [property.quartier, property.commune, property.city, property.country].filter(Boolean);
  const fullLocation = locationParts.join(', ');

  const handleProtectedAction = (action: PendingPropertyAction) => {
    setPendingPropertyIntent(property.id, action, property.title);

    if (user && profile) {
      // Utilisateur déjà connecté -> redirection directe vers son espace avec reprise d'action si locataire
      if (profile.account_type === 'locataire' && profile.role !== 'admin') {
        navigate(
          `/dashboard?tab=search&propertyId=${encodeURIComponent(property.id)}&action=${encodeURIComponent(action)}`
        );
      } else {
        navigate('/dashboard');
      }
      return;
    }

    // Visiteur non connecté -> afficher l'invitation à se connecter ou créer un compte
    setAuthPromptAction(action);
  };

  const goToRegister = () => {
    const action = authPromptAction || 'visit';
    setPendingPropertyIntent(property.id, action, property.title);
    navigate(
      `/register?role=locataire&propertyId=${encodeURIComponent(property.id)}&action=${encodeURIComponent(action)}`
    );
  };

  const goToLogin = () => {
    const action = authPromptAction || 'visit';
    setPendingPropertyIntent(property.id, action, property.title);
    navigate(
      `/login?propertyId=${encodeURIComponent(property.id)}&action=${encodeURIComponent(action)}`
    );
  };

  const content = (
    <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden w-full max-w-4xl mx-auto flex flex-col max-h-[92vh]">
      {/* Barre supérieure */}
      <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-100 bg-white sticky top-0 z-10">
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-extrabold uppercase tracking-wide shrink-0">
            Disponible
          </span>
          <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold capitalize truncate">
            {property.type.replace(/-/g, ' ')}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors shrink-0"
          aria-label="Fermer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Contenu scrollable */}
      <div className="overflow-y-auto flex-1 p-5 sm:p-6 space-y-6">
        {/* Galerie photos */}
        <div className="relative rounded-2xl overflow-hidden bg-slate-100 aspect-[16/9] sm:aspect-[21/10]">
          {activePhoto ? (
            <img
              src={activePhoto}
              alt={property.title}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-2 bg-gradient-to-br from-slate-100 to-slate-200">
              <Home className="w-12 h-12 text-slate-300" />
              <span className="text-xs font-semibold">Aucune photo publiée pour cette annonce</span>
            </div>
          )}

          {photos.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => setPhotoIndex((prev) => (prev === 0 ? photos.length - 1 : prev - 1))}
                className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 hover:bg-white text-slate-900 shadow-lg flex items-center justify-center"
                aria-label="Photo précédente"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => setPhotoIndex((prev) => (prev === photos.length - 1 ? 0 : prev + 1))}
                className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 hover:bg-white text-slate-900 shadow-lg flex items-center justify-center"
                aria-label="Photo suivante"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
              <div className="absolute bottom-3 right-3 px-2.5 py-1 rounded-full bg-slate-900/75 text-white text-[11px] font-bold">
                {photoIndex + 1} / {photos.length}
              </div>
            </>
          )}
        </div>

        {/* Miniatures si plusieurs photos */}
        {photos.length > 1 && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {photos.map((url, idx) => (
              <button
                key={`${property.id}-thumb-${idx}`}
                type="button"
                onClick={() => setPhotoIndex(idx)}
                className={`w-16 h-12 rounded-xl overflow-hidden border-2 shrink-0 transition-all ${
                  idx === photoIndex ? 'border-slate-900 scale-105' : 'border-transparent opacity-70 hover:opacity-100'
                }`}
              >
                <img src={url} alt="" className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        )}

        {/* En-tête titre + prix */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-100">
          <div className="space-y-1.5">
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
              {property.title}
            </h2>
            <div className="flex items-center gap-1.5 text-xs sm:text-sm text-slate-600 font-medium">
              <MapPin className="w-4 h-4 text-blue-600 shrink-0" />
              <span>{fullLocation || "Côte d'Ivoire"}</span>
            </div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 pt-1">
              {property.publisher_type === 'agence' ? (
                <>
                  <Building2 className="w-3.5 h-3.5 text-purple-600" />
                  <span>Annonce publiée par une agence immobilière sur LocaTrust</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Annonce publiée par un propriétaire sur LocaTrust</span>
                </>
              )}
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 sm:min-w-[220px] shrink-0">
            <span className="text-[10px] uppercase font-extrabold tracking-wider text-slate-400">
              Loyer mensuel
            </span>
            <div className="text-2xl font-black text-slate-900 mt-0.5">
              {formatFCFA(property.rent)}
            </div>
            {property.charges > 0 && (
              <p className="text-[11px] text-slate-500 font-semibold mt-1">
                + {formatFCFA(property.charges)} de charges
              </p>
            )}
            {property.caution > 0 && (
              <div className="mt-2 pt-2 border-t border-slate-200/70 flex items-center gap-1.5 text-[11px] font-bold text-emerald-700">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>Caution : {formatFCFA(property.caution)}</span>
              </div>
            )}
          </div>
        </div>

        {/* Caractéristiques */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {property.bedrooms !== null && (
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-100 flex items-center gap-2.5">
              <Bed className="w-4 h-4 text-slate-500 shrink-0" />
              <div>
                <p className="text-[10px] font-bold uppercase text-slate-400">Chambres</p>
                <p className="text-xs font-extrabold text-slate-900">{property.bedrooms}</p>
              </div>
            </div>
          )}
          {property.bathrooms !== null && (
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-100 flex items-center gap-2.5">
              <Bath className="w-4 h-4 text-slate-500 shrink-0" />
              <div>
                <p className="text-[10px] font-bold uppercase text-slate-400">Salles de bain</p>
                <p className="text-xs font-extrabold text-slate-900">{property.bathrooms}</p>
              </div>
            </div>
          )}
          {property.surface !== null && (
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-100 flex items-center gap-2.5">
              <Maximize2 className="w-4 h-4 text-slate-500 shrink-0" />
              <div>
                <p className="text-[10px] font-bold uppercase text-slate-400">Surface</p>
                <p className="text-xs font-extrabold text-slate-900">{property.surface} m²</p>
              </div>
            </div>
          )}
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-100 flex items-center gap-2.5">
            <Sofa className="w-4 h-4 text-slate-500 shrink-0" />
            <div>
              <p className="text-[10px] font-bold uppercase text-slate-400">Équipement</p>
              <p className="text-xs font-extrabold text-slate-900">{property.furnished ? 'Meublé' : 'Non meublé'}</p>
            </div>
          </div>
        </div>

        {/* Description */}
        {property.description && (
          <div className="space-y-2">
            <h3 className="text-sm font-extrabold text-slate-900">Description du logement</h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed whitespace-pre-line">
              {property.description}
            </p>
          </div>
        )}

        {/* Équipements */}
        {property.equipments && property.equipments.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-extrabold text-slate-900">Équipements & commodités</h3>
            <div className="flex flex-wrap gap-2">
              {property.equipments.map((eq) => (
                <span
                  key={eq}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-bold"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{eq}</span>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Garantie légale & confidentialité */}
        <div className="p-4 rounded-2xl bg-blue-50/70 border border-blue-100 flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
          <div className="text-xs text-blue-900 leading-relaxed">
            <strong>Protection LocaTrust :</strong> Les coordonnées personnelles du bailleur sont protégées. Créez gratuitement un compte Locataire pour demander une visite, contacter le bailleur ou soumettre votre dossier en toute sécurité.
          </div>
        </div>

        {/* Invitation à se connecter / s'inscrire (si action déclenchée sans compte) */}
        {authPromptAction && !user && (
          <div className="p-5 rounded-2xl bg-slate-900 text-white border border-slate-800 shadow-xl space-y-4 animate-fadeIn">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                    Compte requis pour continuer
                  </span>
                  <h4 className="text-sm sm:text-base font-extrabold text-white mt-0.5">
                    {ACTION_LABELS[authPromptAction]}
                  </h4>
                  <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                    Connectez-vous ou créez votre compte <strong>Locataire</strong> gratuitement. Le logement <strong>« {property.title} »</strong> et votre action seront automatiquement conservés après votre inscription.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAuthPromptAction(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={goToRegister}
                className="flex-1 py-2.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs flex items-center justify-center gap-2 transition-all"
              >
                <UserPlus className="w-4 h-4" />
                <span>Créer un compte Locataire</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={goToLogin}
                className="flex-1 py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/20 text-white font-extrabold text-xs border border-white/20 flex items-center justify-center gap-2 transition-all"
              >
                <LogIn className="w-4 h-4" />
                <span>J'ai déjà un compte (Connexion)</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Barre d'actions fixe en bas */}
      <div className="px-5 sm:px-6 py-4 border-t border-slate-100 bg-slate-50/90 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <button
          type="button"
          onClick={() => handleProtectedAction('visit')}
          className="flex-1 py-2.5 px-4 rounded-xl bg-[#3D231E] hover:bg-[#2B1814] text-white font-extrabold text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
        >
          <Calendar className="w-4 h-4" />
          <span>Demander une visite</span>
        </button>
        <button
          type="button"
          onClick={() => handleProtectedAction('apply')}
          className="flex-1 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
        >
          <Send className="w-4 h-4" />
          <span>Demande de location</span>
        </button>
        <button
          type="button"
          onClick={() => handleProtectedAction('contact')}
          className="sm:w-auto py-2.5 px-4 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 font-extrabold text-xs transition-all flex items-center justify-center gap-2 cursor-pointer"
        >
          <MessageCircle className="w-4 h-4" />
          <span>Contacter</span>
        </button>
      </div>
    </div>
  );

  if (asPage) {
    return (
      <div className="min-h-screen bg-[#FAFBFC] py-8 px-4 sm:px-6">
        {content}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 animate-fadeIn"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {content}
    </div>
  );
};
