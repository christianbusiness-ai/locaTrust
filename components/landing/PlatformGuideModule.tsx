'use client';

import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  Home,
  Building2,
  Briefcase,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  Lock,
  Sparkles,
  Mic,
  QrCode,
  Check,
  Send,
  Scale,
  CreditCard,
  Search,
  FileText,
  Calendar,
  BookOpen,
  Compass,
  Menu,
  X
} from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { supabase } from '@/src/lib/supabase';

export const PlatformGuideModule: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Formulaire de contact
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactSubmitting, setContactSubmitting] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);
  const [contactSubmitted, setContactSubmitted] = useState(false);

  useEffect(() => {
    if (location.hash) {
      const targetId = location.hash.replace('#', '');
      const el = document.getElementById(targetId);
      if (el) {
        setTimeout(() => el.scrollIntoView({ behavior: 'smooth' }), 80);
      }
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [location.hash]);

  const scrollToSection = (id: string) => {
    setMobileMenuOpen(false);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <div className="min-h-screen bg-[#FAFBFC] text-slate-900 font-sans selection:bg-slate-900 selection:text-white relative overflow-x-hidden antialiased">
      {/* Barre de navigation publique */}
      <div className="fixed top-3 sm:top-4 inset-x-0 z-50 px-2.5 sm:px-6 pointer-events-none">
        <div className="max-w-5xl mx-auto pointer-events-auto">
          <header className="rounded-full bg-white/95 backdrop-blur-md border border-slate-200/90 shadow-[0_8px_30px_rgb(0,0,0,0.06)] px-3 sm:px-6 py-1.5 sm:py-2.5 flex items-center justify-between">
            <Link to="/" className="flex items-center gap-2 shrink-0 py-0.5" title="LocaTrust Catalogue">
              <img
                src="/locatrust-official-logo.png"
                alt="LocaTrust"
                className="h-6 sm:h-8 w-auto object-contain"
              />
            </Link>

            <nav className="hidden md:flex items-center gap-5 text-xs font-bold text-slate-600">
              <Link to="/" className="hover:text-slate-950 transition-colors py-1">
                Catalogue
              </Link>
              <button type="button" onClick={() => scrollToSection('guide')} className="hover:text-slate-950 transition-colors py-1">
                Comment ça marche
              </button>
              <button type="button" onClick={() => scrollToSection('vision')} className="hover:text-slate-950 transition-colors py-1">
                Vision
              </button>
              <button type="button" onClick={() => scrollToSection('values')} className="hover:text-slate-950 transition-colors py-1">
                Valeurs
              </button>
              <button type="button" onClick={() => scrollToSection('pricing')} className="hover:text-slate-950 transition-colors py-1">
                Tarifs
              </button>
              <button type="button" onClick={() => scrollToSection('contact')} className="hover:text-slate-950 transition-colors py-1">
                Contact
              </button>
            </nav>

            <div className="flex items-center gap-1.5 sm:gap-2">
              {user ? (
                <button
                  type="button"
                  onClick={() => navigate('/dashboard')}
                  className="px-3.5 sm:px-5 py-1.5 sm:py-2 rounded-full bg-[#3D231E] hover:bg-[#2B1814] text-white font-extrabold text-[11px] sm:text-xs shadow-md transition-all flex items-center gap-1.5"
                >
                  <span>Mon Espace</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => navigate('/login')}
                    className="hidden sm:inline-flex text-xs font-bold text-slate-700 hover:text-slate-950 px-3 py-1.5 transition-colors"
                  >
                    Connexion
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/register')}
                    className="px-3.5 sm:px-5 py-1.5 sm:py-2 rounded-full bg-[#3D231E] hover:bg-[#2B1814] text-white font-extrabold text-[11px] sm:text-xs shadow-md transition-all flex items-center gap-1.5"
                  >
                    <span>Créer un compte</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="md:hidden p-1.5 rounded-full text-slate-700 hover:bg-slate-100"
                aria-label="Ouvrir le menu"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </header>
        </div>
      </div>

      {mobileMenuOpen && (
        <div className="fixed inset-x-3 top-16 z-50 md:hidden bg-white/95 backdrop-blur-xl border border-slate-200 rounded-3xl p-4 shadow-2xl flex flex-col gap-1.5">
          <Link to="/" onClick={() => setMobileMenuOpen(false)} className="py-2 px-3 rounded-xl text-sm font-bold text-slate-800 hover:bg-slate-100">
            Retour au Catalogue
          </Link>
          <button type="button" onClick={() => scrollToSection('guide')} className="text-left py-2 px-3 rounded-xl text-sm font-bold text-slate-800 hover:bg-slate-100">
            Comment utiliser LocaTrust
          </button>
          <button type="button" onClick={() => scrollToSection('vision')} className="text-left py-2 px-3 rounded-xl text-sm font-bold text-slate-800 hover:bg-slate-100">
            Notre Vision
          </button>
          <button type="button" onClick={() => scrollToSection('values')} className="text-left py-2 px-3 rounded-xl text-sm font-bold text-slate-800 hover:bg-slate-100">
            Nos Valeurs
          </button>
          <button type="button" onClick={() => scrollToSection('pricing')} className="text-left py-2 px-3 rounded-xl text-sm font-bold text-slate-800 hover:bg-slate-100">
            Tarifs SaaS
          </button>
          <button type="button" onClick={() => scrollToSection('contact')} className="text-left py-2 px-3 rounded-xl text-sm font-bold text-slate-800 hover:bg-slate-100">
            Contact
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 1. MODULE GUIDE : COMMENT UTILISER LOCATRUST & CE QU'IL PERMET DE FAIRE   */}
      {/* ========================================================================= */}
      <section id="guide" className="pt-28 pb-12 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <div className="mb-6">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 hover:text-slate-950 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Retour au catalogue des logements</span>
          </Link>
        </div>

        <div className="text-center max-w-3xl mx-auto mb-10 flex flex-col items-center gap-3">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-50 border border-blue-200 text-blue-800 text-xs font-extrabold">
            <BookOpen className="w-3.5 h-3.5" />
            <span>Guide complet d'utilisation LocaTrust</span>
          </div>
          <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
            Comment utiliser LocaTrust et ce que la plateforme vous permet de faire
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-medium">
            LocaTrust réunit un catalogue immobilier public transparent et des espaces privés dédiés à chaque profil — Locataire, Propriétaire et Agence immobilière — en conformité stricte avec la Loi ivoirienne n° 2019-576 et l'AUDCG OHADA.
          </p>
        </div>

        {/* Parcours par profil */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-12">
          {/* Profil Locataire */}
          <div className="bg-white rounded-3xl p-6 sm:p-7 border border-slate-200 shadow-sm flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                  <Home className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-blue-600">Espace Locataire</span>
                  <h3 className="text-base font-extrabold text-slate-900">Trouver & Louer sereinement</h3>
                </div>
              </div>
              <ol className="space-y-2.5 text-xs text-slate-600 font-medium">
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-blue-50 text-blue-700 font-black text-[11px] flex items-center justify-center shrink-0">1</span>
                  <span><strong>Explorez librement</strong> tous les logements disponibles sur le catalogue public sans créer de compte.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-blue-50 text-blue-700 font-black text-[11px] flex items-center justify-center shrink-0">2</span>
                  <span><strong>Créez votre compte Locataire</strong> au moment de demander une visite, contacter un bailleur ou postuler — votre logement est conservé automatiquement.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-blue-50 text-blue-700 font-black text-[11px] flex items-center justify-center shrink-0">3</span>
                  <span><strong>Signez votre bail certifié</strong> (caution plafonnée à 2 mois max), déclarez vos loyers Mobile Money et téléchargez vos quittances QR Code 24h/24.</span>
                </li>
              </ol>
            </div>
            <button
              type="button"
              onClick={() => navigate('/register?role=locataire')}
              className="w-full py-2.5 rounded-2xl bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white font-extrabold text-xs transition-colors"
            >
              Ouvrir un compte Locataire (Gratuit)
            </button>
          </div>

          {/* Profil Propriétaire */}
          <div className="bg-white rounded-3xl p-6 sm:p-7 border border-slate-200 shadow-sm flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-emerald-600">Espace Propriétaire</span>
                  <h3 className="text-base font-extrabold text-slate-900">Publier & Sécuriser vos biens</h3>
                </div>
              </div>
              <ol className="space-y-2.5 text-xs text-slate-600 font-medium">
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-emerald-50 text-emerald-700 font-black text-[11px] flex items-center justify-center shrink-0">1</span>
                  <span><strong>Publiez vos logements</strong> avec photos, loyer et localisation : ils apparaissent immédiatement dans la marketplace publique dès qu'ils sont disponibles.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-emerald-50 text-emerald-700 font-black text-[11px] flex items-center justify-center shrink-0">2</span>
                  <span><strong>Rédigez vos baux par dictée vocale IA</strong> en 41 points juridiques conformes à la Loi 2019-576, sans risque de clause abusive ni double signature.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-emerald-50 text-emerald-700 font-black text-[11px] flex items-center justify-center shrink-0">3</span>
                  <span><strong>Encaissez et tracez vos loyers</strong>, gérez vos cautions, maintenance et exports comptables — 0 FCFA sur les biens vacants.</span>
                </li>
              </ol>
            </div>
            <button
              type="button"
              onClick={() => navigate('/register?role=proprietaire')}
              className="w-full py-2.5 rounded-2xl bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white font-extrabold text-xs transition-colors"
            >
              Créer un compte Propriétaire
            </button>
          </div>

          {/* Profil Agence */}
          <div className="bg-white rounded-3xl p-6 sm:p-7 border border-slate-200 shadow-sm flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-purple-600 text-white flex items-center justify-center shrink-0">
                  <Briefcase className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-purple-600">Espace Agence</span>
                  <h3 className="text-base font-extrabold text-slate-900">Gérer vos mandats à grande échelle</h3>
                </div>
              </div>
              <ol className="space-y-2.5 text-xs text-slate-600 font-medium">
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-purple-50 text-purple-700 font-black text-[11px] flex items-center justify-center shrink-0">1</span>
                  <span><strong>Centralisez vos propriétaires mandants</strong> et diffusez automatiquement tous leurs lots disponibles sur le catalogue LocaTrust.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-purple-50 text-purple-700 font-black text-[11px] flex items-center justify-center shrink-0">2</span>
                  <span><strong>Émettez des baux d'habitation ou commerciaux AUDCG</strong> avec en-tête d'agence agréée et suivi automatique des honoraires.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-purple-50 text-purple-700 font-black text-[11px] flex items-center justify-center shrink-0">3</span>
                  <span><strong>Pilotez votre équipe</strong>, les visites, les candidatures et les bilans comptables individuels par propriétaire.</span>
                </li>
              </ol>
            </div>
            <button
              type="button"
              onClick={() => navigate('/register?role=agence')}
              className="w-full py-2.5 rounded-2xl bg-purple-50 hover:bg-purple-600 text-purple-700 hover:text-white font-extrabold text-xs transition-colors"
            >
              Créer un compte Agence
            </button>
          </div>
        </div>

        {/* Résumé rapide en 4 étapes */}
        <div className="bg-slate-900 text-white rounded-3xl p-6 sm:p-8 shadow-xl">
          <h2 className="text-base sm:text-lg font-extrabold mb-5 flex items-center gap-2">
            <Compass className="w-5 h-5 text-amber-400" />
            <span>Votre parcours type en 4 étapes sur LocaTrust</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-white/5 border border-white/10">
              <Search className="w-5 h-5 text-amber-400 mb-2" />
              <h4 className="font-bold text-xs mb-1">1. Recherche & Filtres</h4>
              <p className="text-[11px] text-slate-300 leading-relaxed">Filtrez par pays, ville, commune, quartier, type et budget directement sur la page d'accueil.</p>
            </div>
            <div className="p-4 rounded-2xl bg-white/5 border border-white/10">
              <Calendar className="w-5 h-5 text-amber-400 mb-2" />
              <h4 className="font-bold text-xs mb-1">2. Visite & Candidature</h4>
              <p className="text-[11px] text-slate-300 leading-relaxed">Demandez une visite ou candidatez en ligne depuis votre espace locataire sécurisé.</p>
            </div>
            <div className="p-4 rounded-2xl bg-white/5 border border-white/10">
              <FileText className="w-5 h-5 text-amber-400 mb-2" />
              <h4 className="font-bold text-xs mb-1">3. Bail Certifié 41-Points</h4>
              <p className="text-[11px] text-slate-300 leading-relaxed">Signature électronique des deux parties, verrouillage anti-conflit et conformité Loi 2019-576.</p>
            </div>
            <div className="p-4 rounded-2xl bg-white/5 border border-white/10">
              <QrCode className="w-5 h-5 text-amber-400 mb-2" />
              <h4 className="font-bold text-xs mb-1">4. Loyers & Quittances QR</h4>
              <p className="text-[11px] text-slate-300 leading-relaxed">Suivi transparent des paiements, cautions consignées et reçus vérifiables par QR Code.</p>
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* 2. NOTRE VISION / À PROPOS (Transférée de l'ancienne page d'accueil)      */}
      {/* ========================================================================= */}
      <section id="vision" className="py-10 sm:py-14 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <div className="max-w-3xl mx-auto text-center flex flex-col items-center gap-3 mb-8 sm:mb-10">
          <span className="text-[11px] uppercase font-extrabold tracking-[0.2em] text-slate-400">
            À PROPOS DE NOTRE MISSION
          </span>
          <h2 className="text-lg sm:text-xl lg:text-2xl font-bold text-slate-800 leading-relaxed tracking-tight">
            Nous croyons que trouver le bon logement ou gérer son patrimoine doit être une expérience limpide et sécurisée. Avec une maîtrise rigoureuse du Code de la Construction et de l'AUDCG OHADA, notre plateforme apporte une conformité juridique complète, des opportunités vérifiées et un service personnalisé — pour que chaque espace devienne un véritable chez-soi.
          </h2>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 lg:gap-5 rounded-3xl overflow-hidden mb-10">
          <div className="group overflow-hidden rounded-2xl h-44 sm:h-56 lg:h-64 relative">
            <img
              src="https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=800&q=80"
              alt="Cuisine d'architecte contemporaine"
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-3">
              <span className="text-white text-xs font-bold">Cuisines équipées</span>
            </div>
          </div>
          <div className="group overflow-hidden rounded-2xl h-44 sm:h-56 lg:h-64 relative">
            <img
              src="https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=800&q=80"
              alt="Espace salon lumineux et épuré"
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-3">
              <span className="text-white text-xs font-bold">Salons lumineux</span>
            </div>
          </div>
          <div className="group overflow-hidden rounded-2xl h-44 sm:h-56 lg:h-64 relative">
            <img
              src="https://images.unsplash.com/photo-1618221195710-dd6b41faaea6?auto=format&fit=crop&w=800&q=80"
              alt="Intérieur élégant et chaleureux"
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-3">
              <span className="text-white text-xs font-bold">Finitions soignées</span>
            </div>
          </div>
          <div className="group overflow-hidden rounded-2xl h-44 sm:h-56 lg:h-64 relative">
            <img
              src="https://images.unsplash.com/photo-1600566753376-12c8ab7fb75b?auto=format&fit=crop&w=800&q=80"
              alt="Terrasse et jardin paysager"
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-3">
              <span className="text-white text-xs font-bold">Espaces extérieurs</span>
            </div>
          </div>
        </div>

        {/* Notre approche */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-6 flex flex-col gap-4">
            <span className="text-[11px] uppercase font-extrabold tracking-[0.2em] text-slate-400">
              NOTRE APPROCHE
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight leading-[1.2]">
              Rapprocher les personnes de logements d'exception.
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-medium">
              LocaTrust a standardisé l'ensemble du cycle locatif ivoirien pour éliminer toute friction : contrats opposables en justice, séquestre des dépôts de garantie, quittances numériques générées automatiquement et suivi contradictoire.
            </p>
            <div className="space-y-2.5 pt-1">
              <div className="flex items-center gap-3 text-xs sm:text-sm font-bold text-slate-800">
                <div className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <Check className="w-3 h-3" />
                </div>
                <span>Contrats de bail 41-points avec dictée vocale IA</span>
              </div>
              <div className="flex items-center gap-3 text-xs sm:text-sm font-bold text-slate-800">
                <div className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <Check className="w-3 h-3" />
                </div>
                <span>Séquestre et restitution garantie des cautions (plafond 2 mois)</span>
              </div>
              <div className="flex items-center gap-3 text-xs sm:text-sm font-bold text-slate-800">
                <div className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <Check className="w-3 h-3" />
                </div>
                <span>QR Code officiel garantissant l'authenticité des quittances</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="rounded-3xl overflow-hidden shadow-xl border border-slate-200/80">
              <img
                src="https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=1400&q=85"
                alt="Salon contemporain chaleureux et lumineux"
                className="w-full h-[280px] sm:h-[360px] object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* 3. NOS VALEURS & ENGAGEMENTS                                              */}
      {/* ========================================================================= */}
      <section id="values" className="py-10 sm:py-14 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <div className="text-center max-w-2xl mx-auto mb-8 flex flex-col items-center gap-2.5">
          <span className="text-[11px] uppercase font-extrabold tracking-[0.2em] text-slate-400">
            NOS ENGAGEMENTS
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Ce qui guide notre manière d'agir.
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 leading-relaxed font-medium">
            Des principes immuables pour transformer durablement l'immobilier locatif en Afrique francophone et protéger chaque partie prenante.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
          {[
            {
              icon: Scale,
              title: 'Intégrité & Respect des Lois',
              text: "Nous appliquons à la lettre l'Article 414 de la Loi 2019-576 plafonnant strictement le dépôt de garantie à 2 mois maximum."
            },
            {
              icon: Mic,
              title: 'Dictée Vocale & IA Juridique',
              text: "Chaque propriétaire ou agence peut dicter oralement ses exigences. Notre moteur IA catégorise les clauses et cite les articles du Code de l'Habitat."
            },
            {
              icon: ShieldCheck,
              title: 'Séquestre des Cautions',
              text: 'Les dépôts de garantie sont tracés et consignés en toute neutralité. Le calculateur officiel déduit uniquement les factures réelles justifiées.'
            },
            {
              icon: QrCode,
              title: 'QR Code Inviolable',
              text: 'Chaque contrat et quittance émis par LocaTrust porte un token cryptographique scannable publiquement par les banques, ambassades et administrations.'
            },
            {
              icon: CreditCard,
              title: 'Paiements Locaux Intégrés',
              text: 'Prise en charge native de Wave, Orange Money, MTN Moov et virements bancaires, avec émission instantanée du reçu horodaté.'
            },
            {
              icon: Lock,
              title: 'Verrouillage Anti-Conflit',
              text: "Dès qu'un bailleur et son locataire finalisent un contrat, le bien est automatiquement verrouillé et les autres candidats sont prévenus courtoisement."
            }
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="bg-white p-6 rounded-3xl border border-slate-200/90 shadow-sm flex flex-col gap-3">
                <div className="w-9 h-9 rounded-2xl bg-[#3D231E]/10 text-[#3D231E] flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
                <h3 className="font-extrabold text-base text-slate-900">{item.title}</h3>
                <p className="text-xs text-slate-500 leading-relaxed font-medium">{item.text}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* ========================================================================= */}
      {/* 4. TARIFS SAAS LOCATRUST                                                  */}
      {/* ========================================================================= */}
      <section id="pricing" className="py-10 sm:py-14 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <div className="text-center max-w-3xl mx-auto mb-8 flex flex-col items-center gap-2.5">
          <span className="text-[11px] uppercase font-extrabold tracking-[0.2em] text-slate-400">
            TRANSPARENCE TARIFAIRE & ÉQUITÉ
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Vous payez uniquement pour les logements actuellement loués avec un contrat actif.
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 leading-relaxed font-medium">
            Aucune fonctionnalité n'est restreinte : propriétaire et agence bénéficient de l'intégralité du SaaS. Les logements vacants ne consomment aucun quota et ne sont jamais facturés.
          </p>
        </div>

        <div className="max-w-4xl mx-auto mb-6 p-5 rounded-3xl bg-emerald-50/90 border border-emerald-200 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm font-black text-emerald-950">Zéro facturation sur vos logements vacants</h4>
              <p className="text-xs text-emerald-900 leading-relaxed mt-1 font-medium">
                <em>Vous gérez 10 logements, mais seulement 3 sont actuellement loués avec un contrat actif ? Votre quota est calculé sur 3 logements, pas sur 10.</em>
              </p>
            </div>
          </div>
          <span className="px-3 py-1.5 rounded-full bg-emerald-600 text-white text-[10px] font-black uppercase tracking-wider shrink-0">
            0 FCFA si vacant
          </span>
        </div>

        <div className="max-w-4xl mx-auto mb-8 p-5 rounded-3xl bg-slate-900 text-white border border-slate-800 shadow-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-9 h-9 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-sm font-extrabold text-white">
                Mêmes fonctionnalités ouvertes pour tous • Seule la gestion multi-mandats distingue l'agence
              </h4>
              <p className="text-xs text-slate-300 leading-relaxed mt-0.5">
                Que vous ayez 1 studio ou un immeuble entier, vous profitez de tous les outils d'exportation, de génération et d'audit légal.
              </p>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full bg-white/10 text-amber-300 text-[10px] font-black uppercase tracking-wider shrink-0 border border-white/10">
            Zéro bridage
          </span>
        </div>

        <div className="max-w-4xl mx-auto mb-10 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-bold text-slate-700">
          <div className="p-4 rounded-2xl border border-slate-200 bg-white text-center flex flex-col gap-1">
            <span className="text-slate-500 text-[11px]">1 logement actif</span>
            <span className="text-base sm:text-lg font-black text-slate-900">500 FCFA / mois</span>
          </div>
          <div className="p-4 rounded-2xl border border-slate-200 bg-white text-center flex flex-col gap-1">
            <span className="text-slate-500 text-[11px]">2 à 10 logements actifs</span>
            <span className="text-base sm:text-lg font-black text-slate-900">2 000 FCFA / mois</span>
          </div>
          <div className="p-4 rounded-2xl border border-slate-200 bg-white text-center flex flex-col gap-1">
            <span className="text-slate-500 text-[11px]">11 à 20 logements actifs</span>
            <span className="text-base sm:text-lg font-black text-slate-900">5 000 FCFA / mois</span>
          </div>
          <div className="p-4 rounded-2xl border border-slate-200 bg-white text-center flex flex-col gap-1">
            <span className="text-slate-500 text-[11px]">Plus de 20 logements actifs</span>
            <span className="text-base sm:text-lg font-black text-slate-900">10 000 FCFA / mois</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
          {/* Locataire */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm flex flex-col justify-between gap-5">
            <div>
              <span className="text-xs font-black text-slate-400 uppercase tracking-wider">Locataire</span>
              <h3 className="text-lg font-extrabold text-slate-900 mt-1">Candidat & Locataire</h3>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-3xl font-black text-slate-900">0 FCFA</span>
                <span className="text-xs font-bold text-slate-400">/ toujours gratuit</span>
              </div>
              <div className="space-y-2.5 pt-4 border-t border-slate-100 mt-5 text-xs text-slate-700 font-medium">
                <div className="flex items-center gap-2"><Check className="w-4 h-4 text-emerald-600 shrink-0" /><span>Dossier KYC & candidatures certifiées</span></div>
                <div className="flex items-center gap-2"><Check className="w-4 h-4 text-emerald-600 shrink-0" /><span>Signature manuscrite certifiée</span></div>
                <div className="flex items-center gap-2"><Check className="w-4 h-4 text-emerald-600 shrink-0" /><span>Quittances avec QR code 24/7</span></div>
                <div className="flex items-center gap-2"><Check className="w-4 h-4 text-emerald-600 shrink-0" /><span>Suivi du séquestre et restitution de caution</span></div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('/register?role=locataire')}
              className="w-full py-2.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-800 font-extrabold text-xs transition-colors"
            >
              Créer mon compte Locataire
            </button>
          </div>

          {/* Propriétaire */}
          <div className="bg-slate-900 text-white rounded-3xl p-6 border border-slate-800 shadow-2xl flex flex-col justify-between gap-5">
            <div>
              <span className="text-xs font-black text-amber-300 uppercase tracking-wider">Bailleur Particulier</span>
              <h3 className="text-lg font-extrabold text-white mt-1">Propriétaire Indépendant</h3>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-3xl font-black text-white">Dès 500 F</span>
                <span className="text-xs font-bold text-slate-400">/ mois (0 F si vacant)</span>
              </div>
              <div className="space-y-2.5 pt-4 border-t border-slate-800 mt-5 text-xs text-slate-200 font-medium">
                <div className="flex items-center gap-2"><Check className="w-4 h-4 text-emerald-400 shrink-0" /><span>0 FCFA pour les biens vacants</span></div>
                <div className="flex items-center gap-2"><Check className="w-4 h-4 text-emerald-400 shrink-0" /><span>Baux 41-points & Dictée vocale IA</span></div>
                <div className="flex items-center gap-2"><Check className="w-4 h-4 text-emerald-400 shrink-0" /><span>Validation loyers Mobile Money</span></div>
                <div className="flex items-center gap-2"><Check className="w-4 h-4 text-emerald-400 shrink-0" /><span>Exports comptables & bilans financiers</span></div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('/register?role=proprietaire')}
              className="w-full py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs transition-colors"
            >
              Gérer mon parc immobilier
            </button>
          </div>

          {/* Agence */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-sm flex flex-col justify-between gap-5">
            <div>
              <span className="text-xs font-black text-slate-400 uppercase tracking-wider">Professionnels</span>
              <h3 className="text-lg font-extrabold text-slate-900 mt-1">Agence & Cabinet Immo</h3>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-3xl font-black text-slate-900">Dès 500 F</span>
                <span className="text-xs font-bold text-slate-400">/ mois selon lots actifs</span>
              </div>
              <div className="space-y-2.5 pt-4 border-t border-slate-100 mt-5 text-xs text-slate-700 font-medium">
                <div className="flex items-center gap-2"><Check className="w-4 h-4 text-blue-600 shrink-0" /><span>0 FCFA sur les mandats vacants</span></div>
                <div className="flex items-center gap-2"><Check className="w-4 h-4 text-blue-600 shrink-0" /><span>Module exclusif Multi-Mandats illimité</span></div>
                <div className="flex items-center gap-2"><Check className="w-4 h-4 text-blue-600 shrink-0" /><span>Baux avec agrément & cachet RCCM</span></div>
                <div className="flex items-center gap-2"><Check className="w-4 h-4 text-blue-600 shrink-0" /><span>Calcul automatisé des honoraires</span></div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('/register?role=agence')}
              className="w-full py-2.5 rounded-full bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs transition-colors"
            >
              Créer mon compte Agence
            </button>
          </div>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* 5. CONTACT & GUICHET NUMÉRIQUE                                            */}
      {/* ========================================================================= */}
      <section id="contact" className="py-10 sm:py-14 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <div className="max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-12 gap-6 sm:gap-8 items-start">
          <div className="md:col-span-7 bg-white rounded-3xl p-6 sm:p-7 border border-slate-200/90 shadow-md">
            <h3 className="text-lg sm:text-xl font-black text-slate-900 mb-1.5">
              Une question juridique ou un besoin d'accompagnement ?
            </h3>
            <p className="text-xs text-slate-500 mb-5">
              Notre équipe d'experts en gestion locative vous répond rapidement.
            </p>

            {contactSubmitted ? (
              <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-center flex flex-col items-center gap-2.5">
                <CheckCircle2 className="w-8 h-8 text-emerald-600" />
                <h4 className="font-bold text-sm">Message bien reçu !</h4>
                <p className="text-xs text-emerald-700 leading-relaxed">
                  Merci de nous avoir contactés. Un conseiller LocaTrust prendra contact avec vous rapidement.
                </p>
                <button
                  type="button"
                  onClick={() => setContactSubmitted(false)}
                  className="mt-1 text-xs font-bold text-emerald-700 underline"
                >
                  Envoyer un autre message
                </button>
              </div>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setContactError(null);
                  setContactSubmitting(true);
                  try {
                    const { error } = await supabase.from('contact_messages').insert({
                      full_name: contactName.trim(),
                      contact_channel: contactEmail.trim(),
                      message: contactMessage.trim()
                    });
                    if (error) {
                      setContactError("Impossible d'envoyer le message pour le moment. Veuillez réessayer.");
                      return;
                    }
                    setContactSubmitted(true);
                    setContactName('');
                    setContactEmail('');
                    setContactMessage('');
                  } catch {
                    setContactError("Erreur réseau lors de l'envoi du message.");
                  } finally {
                    setContactSubmitting(false);
                  }
                }}
                className="flex flex-col gap-3.5"
              >
                {contactError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">
                    {contactError}
                  </div>
                )}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Votre nom complet *</label>
                  <input
                    type="text"
                    required
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="Ex: Koffi Emmanuel"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Email ou WhatsApp *</label>
                  <input
                    type="text"
                    required
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="Ex: emmanuel@gmail.com ou +225 07 00 00 00"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Votre message *</label>
                  <textarea
                    required
                    rows={3}
                    value={contactMessage}
                    onChange={(e) => setContactMessage(e.target.value)}
                    placeholder="Bonjour, je souhaiterais des informations sur..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-slate-900 resize-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={contactSubmitting}
                  className="mt-1 w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs shadow-md transition-all flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{contactSubmitting ? 'Envoi en cours...' : 'Envoyer ma demande'}</span>
                </button>
              </form>
            )}
          </div>

          <div className="md:col-span-5 flex flex-col gap-4">
            <div className="bg-slate-900 text-white rounded-3xl p-6 flex flex-col gap-3 shadow-lg">
              <img
                src="/locatrust-official-logo.png"
                alt="LocaTrust"
                className="h-6 w-auto object-contain brightness-0 invert self-start"
              />
              <h4 className="text-sm font-bold text-white">Guichet Numérique Certifié</h4>
              <p className="text-xs text-slate-300 leading-relaxed">
                Toutes vos démarches sont protégées sous l'égide de la Loi ivoirienne n° 2019-576. Vos données restent strictement confidentielles.
              </p>
              <div className="space-y-2 pt-2 border-t border-slate-800 text-xs text-slate-300">
                <div className="flex items-center gap-2"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" /><span>Assistance continue 7j/7</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" /><span>Conformité juridique certifiée</span></div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-3xl p-6 flex flex-col gap-2.5 shadow-sm">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <h4 className="text-sm font-bold text-slate-900">Sécurité & Neutralité</h4>
              <p className="text-xs text-slate-500 leading-relaxed">
                LocaTrust est l'infrastructure numérique de confiance qui régule, scelle et protège vos baux locatifs.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Bandeau Découvrir / Publier transféré depuis la page d'accueil */}
      <section className="py-8 sm:py-10 px-4 sm:px-6 lg:px-8 max-w-6xl mx-auto">
        <div className="rounded-3xl bg-gradient-to-r from-slate-950 via-slate-900 to-[#3D231E] p-6 sm:p-8 text-white shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-amber-300">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Découvrir la plateforme LocaTrust</span>
            </div>
            <h3 className="text-lg sm:text-2xl font-extrabold tracking-tight">
              Nos garanties juridiques et nos tarifs en un coup d'œil
            </h3>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Baux certifiés 41-points, caution plafonnée à 2 mois (Loi 2019-576), quittances QR Code et tarifs transparents : démarrez en 2 minutes.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => scrollToSection('pricing')}
              className="px-5 py-2.5 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs shadow-lg transition-all inline-flex items-center gap-2"
            >
              <BookOpen className="w-4 h-4" />
              <span>Voir les Tarifs</span>
            </button>
            {!user && (
              <button
                type="button"
                onClick={() => navigate('/register')}
                className="px-5 py-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white font-extrabold text-xs border border-white/20 transition-all"
              >
                Publier un logement
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Pied de page */}
      <footer className="bg-slate-950 text-slate-400 py-10 px-4 sm:px-6 lg:px-8 border-t border-slate-900">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <p>© {new Date().getFullYear()} LocaTrust. Tous droits réservés.</p>
          <div className="flex items-center gap-4">
            <Link to="/" className="hover:text-white transition-colors">Catalogue</Link>
            <Link to="/privacy" className="hover:text-white transition-colors">Confidentialité</Link>
            <Link to="/terms" className="hover:text-white transition-colors">Conditions</Link>
          </div>
        </div>
      </footer>
    </div>
  );
};
