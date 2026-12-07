'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  Home,
  ArrowRight,
  Menu,
  X,
  MapPin,
  Bed,
  Bath,
  Maximize2,
  Search,
  SlidersHorizontal,
  Download,
  Building2,
  Sparkles,
  RefreshCw,
  RotateCcw,
  BookOpen,
  Clock,
  Globe,
  CreditCard,
  Loader2,
  ArrowUpDown
} from 'lucide-react';
import { UserRole } from '@/types/database.types';
import { formatFCFA } from '@/lib/utils';
import {
  getPublicCatalogProperties,
  PublicCatalogFilters,
  PublicCatalogProperty
} from '@/src/lib/db';
import { useAuth } from '@/src/context/AuthContext';
import { PublicPropertyDetailModal } from '@/components/landing/PublicPropertyDetailModal';

interface LandingPageViewProps {
  onOpenRegister: () => void;
  onOpenLogin: () => void;
  onEnterSaaS: (role?: UserRole, asDemo?: boolean) => void;
}

const PROPERTY_TYPE_OPTIONS = [
  { value: 'tous', label: 'Tous les types' },
  { value: 'studio', label: 'Studio' },
  { value: 'chambre-salon', label: 'Chambre salon (2 pièces)' },
  { value: 'entree-coucher', label: 'Entrée coucher' },
  { value: 'appartement', label: 'Appartement' },
  { value: 'maison', label: 'Maison' },
  { value: 'villa', label: 'Villa' },
  { value: 'duplex', label: 'Duplex' },
  { value: 'bureau', label: 'Bureau' },
  { value: 'magasin', label: 'Magasin / Boutique' },
  { value: 'entrepot', label: 'Entrepôt' }
];

const COUNTRY_OPTIONS = [
  { value: 'tous', label: 'Tous les pays' },
  { value: "Côte d'Ivoire", label: "Côte d'Ivoire" },
  { value: 'Sénégal', label: 'Sénégal' },
  { value: 'Bénin', label: 'Bénin' },
  { value: 'Togo', label: 'Togo' },
  { value: 'Burkina Faso', label: 'Burkina Faso' },
  { value: 'Mali', label: 'Mali' },
  { value: 'Cameroun', label: 'Cameroun' },
  { value: 'Gabon', label: 'Gabon' }
];

const PAGE_SIZE = 12;

export const LandingPageView: React.FC<LandingPageViewProps> = ({
  onOpenRegister,
  onOpenLogin,
  onEnterSaaS
}) => {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Champs de la barre de recherche (Hero)
  const [countryInput, setCountryInput] = useState<string>('tous');
  const [cityInput, setCityInput] = useState<string>('');
  const [communeInput, setCommuneInput] = useState<string>('');
  const [quartierInput, setQuartierInput] = useState<string>('');
  const [typeInput, setTypeInput] = useState<string>('tous');
  const [minPriceInput, setMinPriceInput] = useState<string>('');
  const [maxPriceInput, setMaxPriceInput] = useState<string>('');

  // Filtres actifs appliqués au catalogue Supabase
  const [appliedFilters, setAppliedFilters] = useState<PublicCatalogFilters>({
    sortBy: 'recent',
    onlyRecent: false
  });
  const [catalogTab, setCatalogTab] = useState<'available' | 'recent'>('available');
  const [sortBy, setSortBy] = useState<'recent' | 'price_asc' | 'price_desc'>('recent');

  // Données réelles Supabase
  const [properties, setProperties] = useState<PublicCatalogProperty[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [page, setPage] = useState<number>(1);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Détail public d'un logement sélectionné
  const [selectedProperty, setSelectedProperty] = useState<PublicCatalogProperty | null>(null);

  const loadCatalog = useCallback(
    async (filtersToUse: PublicCatalogFilters, targetPage: number, append: boolean) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setErrorMsg(null);

      const res = await getPublicCatalogProperties(filtersToUse, targetPage, PAGE_SIZE);

      if (res.error) {
        setErrorMsg("Impossible de charger les annonces pour le moment. Veuillez réessayer.");
        if (!append) {
          setProperties([]);
          setTotalCount(0);
          setHasMore(false);
        }
      } else {
        setProperties((prev) => (append ? [...prev, ...res.data] : res.data));
        setTotalCount(res.totalCount);
        setHasMore(res.hasMore);
        setPage(targetPage);
      }

      setLoading(false);
      setLoadingMore(false);
    },
    []
  );

  // Chargement initial dès l'arrivée sur la page d'accueil
  useEffect(() => {
    loadCatalog(appliedFilters, 1, false);
  }, [appliedFilters, loadCatalog]);

  const scrollToSection = (id: string) => {
    setMobileMenuOpen(false);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    } else if (id === 'hero') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSearchSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const minVal = minPriceInput.trim() ? Number(minPriceInput.replace(/\s+/g, '')) : null;
    const maxVal = maxPriceInput.trim() ? Number(maxPriceInput.replace(/\s+/g, '')) : null;

    setAppliedFilters({
      country: countryInput !== 'tous' ? countryInput : undefined,
      city: cityInput.trim() || undefined,
      commune: communeInput.trim() || undefined,
      quartier: quartierInput.trim() || undefined,
      type: typeInput !== 'tous' ? typeInput : undefined,
      minPrice: minVal && !isNaN(minVal) ? minVal : null,
      maxPrice: maxVal && !isNaN(maxVal) ? maxVal : null,
      sortBy,
      onlyRecent: catalogTab === 'recent'
    });

    scrollToSection('properties');
  };

  const handleTabSwitch = (nextTab: 'available' | 'recent') => {
    setCatalogTab(nextTab);
    setAppliedFilters((prev) => ({
      ...prev,
      onlyRecent: nextTab === 'recent'
    }));
  };

  const handleSortChange = (nextSort: 'recent' | 'price_asc' | 'price_desc') => {
    setSortBy(nextSort);
    setAppliedFilters((prev) => ({
      ...prev,
      sortBy: nextSort
    }));
  };

  const handleResetFilters = () => {
    setCountryInput('tous');
    setCityInput('');
    setCommuneInput('');
    setQuartierInput('');
    setTypeInput('tous');
    setMinPriceInput('');
    setMaxPriceInput('');
    setCatalogTab('available');
    setSortBy('recent');
    setAppliedFilters({ sortBy: 'recent', onlyRecent: false });
  };

  const hasActiveFilters = Boolean(
    appliedFilters.country ||
      appliedFilters.city ||
      appliedFilters.commune ||
      appliedFilters.quartier ||
      appliedFilters.type ||
      appliedFilters.minPrice ||
      appliedFilters.maxPrice ||
      appliedFilters.onlyRecent
  );

  return (
    <div className="min-h-screen bg-[#FAFBFC] text-slate-900 font-sans selection:bg-slate-900 selection:text-white relative overflow-x-hidden antialiased">
      {/* ========================================================================= */}
      {/* 1. BARRE DE NAVIGATION PUBLIQUE SIMPLIFIÉE & PROFESSIONNELLE              */}
      {/* ========================================================================= */}
      <div className="fixed top-3 sm:top-4 inset-x-0 z-40 px-2.5 sm:px-6 pointer-events-none">
        <div className="max-w-5xl mx-auto pointer-events-auto">
          <header className="rounded-full bg-white/95 backdrop-blur-md border border-slate-200/90 shadow-[0_8px_30px_rgb(0,0,0,0.06)] px-3 sm:px-6 py-1.5 sm:py-2.5 flex items-center justify-between transition-all">
            {/* Logo officiel LocaTrust */}
            <div
              className="cursor-pointer flex items-center gap-1.5 sm:gap-2 shrink-0 py-0.5"
              onClick={() => scrollToSection('hero')}
              title="LocaTrust Accueil"
            >
              <img
                src="/locatrust-official-logo.png"
                alt="LocaTrust"
                className="h-6 sm:h-8 w-auto object-contain"
              />
            </div>

            {/* Liens essentiels centrés (Desktop) */}
            <nav className="hidden md:flex items-center gap-6 text-xs font-bold text-slate-600">
              <button
                type="button"
                onClick={() => scrollToSection('hero')}
                className="text-slate-950 font-extrabold transition-colors py-1"
              >
                Accueil
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('properties')}
                className="hover:text-slate-950 transition-colors py-1"
              >
                Propriétés
              </button>
              <Link
                to="/a-propos"
                className="hover:text-slate-950 transition-colors py-1"
              >
                Comment ça marche
              </Link>
            </nav>

            {/* Boutons d'action à droite */}
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => {
                  if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('locatrust:open_pwa_install'));
                  }
                }}
                className="hidden lg:inline-flex items-center gap-1.5 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-full transition-all active:scale-95 cursor-pointer border border-blue-200/60"
                title="Installer l'application sur votre appareil"
              >
                <Download className="w-3.5 h-3.5 text-blue-600" />
                <span>Installer l'app</span>
              </button>

              {user ? (
                <button
                  type="button"
                  onClick={() => onEnterSaaS()}
                  className="px-3.5 sm:px-5 py-1.5 sm:py-2 rounded-full bg-[#3D231E] hover:bg-[#2B1814] text-white font-extrabold text-[11px] sm:text-xs shadow-md transition-all hover:scale-[1.02] active:scale-95 flex items-center gap-1.5"
                >
                  <span className="whitespace-nowrap">Mon Espace Membre</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onOpenLogin}
                    className="hidden sm:inline-flex text-xs font-bold text-slate-700 hover:text-slate-950 px-2.5 sm:px-3 py-1.5 transition-colors"
                  >
                    Connexion
                  </button>
                  <button
                    type="button"
                    onClick={onOpenRegister}
                    className="px-3 sm:px-5 py-1.5 sm:py-2 rounded-full bg-[#3D231E] hover:bg-[#2B1814] text-white font-extrabold text-[11px] sm:text-xs shadow-md transition-all hover:scale-[1.02] active:scale-95 flex items-center gap-1 sm:gap-1.5"
                  >
                    <span className="whitespace-nowrap">Créer un compte</span>
                    <ArrowRight className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  </button>
                </>
              )}

              {/* Hamburger Mobile Toggle */}
              <button
                type="button"
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="md:hidden p-1.5 sm:p-2 rounded-full text-slate-700 hover:bg-slate-100 transition-colors"
                aria-label="Ouvrir le menu"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </header>
        </div>
      </div>

      {/* Menu mobile déroulant */}
      {mobileMenuOpen && (
        <div className="fixed inset-x-3 sm:inset-x-4 top-14 sm:top-16 z-50 md:hidden bg-white/95 backdrop-blur-xl border border-slate-200/90 rounded-3xl p-4 sm:p-5 shadow-2xl flex flex-col gap-2 max-h-[85vh] overflow-y-auto animate-fadeIn">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <img
              src="/locatrust-official-logo.png"
              alt="LocaTrust"
              className="h-6 w-auto object-contain"
            />
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="p-1 rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => scrollToSection('hero')}
            className="text-left py-2 px-3 rounded-xl text-sm font-bold text-slate-800 hover:bg-slate-100"
          >
            Accueil
          </button>
          <button
            type="button"
            onClick={() => scrollToSection('properties')}
            className="text-left py-2 px-3 rounded-xl text-sm font-bold text-slate-800 hover:bg-slate-100"
          >
            Propriétés disponibles
          </button>
          <Link
            to="/a-propos"
            onClick={() => setMobileMenuOpen(false)}
            className="text-left py-2 px-3 rounded-xl text-sm font-bold text-slate-800 hover:bg-slate-100"
          >
            Comment utiliser LocaTrust
          </Link>
          <Link
            to="/a-propos#pricing"
            onClick={() => setMobileMenuOpen(false)}
            className="text-left py-2 px-3 rounded-xl text-sm font-bold text-slate-800 hover:bg-slate-100"
          >
            Tarifs & Engagements
          </Link>
          <div className="pt-2 border-t border-slate-100 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('locatrust:open_pwa_install'));
                }
              }}
              className="w-full py-2.5 rounded-full text-center text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-md flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              <span>Installer l'application</span>
            </button>
            {user ? (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onEnterSaaS();
                }}
                className="w-full py-2.5 rounded-full text-center text-xs font-bold bg-[#3D231E] text-white shadow-md"
              >
                Accéder à mon Espace Membre
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenLogin();
                  }}
                  className="w-full py-2.5 rounded-full text-center text-xs font-bold text-slate-800 border border-slate-300 hover:bg-slate-50"
                >
                  Connexion
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenRegister();
                  }}
                  className="w-full py-2.5 rounded-full text-center text-xs font-bold bg-[#3D231E] text-white shadow-md"
                >
                  Créer un compte
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. ZONE PRINCIPALE AVEC L'ARRIÈRE-PLAN CONSERVÉ EXACTEMENT TEL QUEL       */}
      {/* ========================================================================= */}
      <section
        id="hero"
        className="relative min-h-[76vh] lg:min-h-[82vh] flex flex-col justify-between pt-24 pb-10 sm:pb-12 px-4 sm:px-6 lg:px-8 overflow-hidden"
      >
        {/* ARRIÈRE-PLAN EXISTANT CONSERVÉ INTÉGRALEMENT (NE PAS MODIFIER) */}
        <div className="absolute inset-0 z-0">
          <img
            src="https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=2400&q=85"
            alt="Villa Contemporaine d'Exception LocaTrust"
            className="w-full h-full object-cover object-center filter brightness-[0.92]"
          />
          {/* Overlay gradient supérieur pour lisibilité du titre + dégradé inférieur vers fond blanc */}
          <div className="absolute inset-0 bg-gradient-to-b from-slate-900/40 via-transparent to-[#FAFBFC]" />
        </div>

        {/* Texte principal adapté à la recherche immobilière */}
        <div className="relative z-10 max-w-4xl mx-auto text-center flex flex-col items-center gap-4 mt-4 sm:mt-8">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/20 backdrop-blur-md border border-white/30 text-white text-xs font-bold shadow-sm tracking-wide">
            <ShieldCheck className="w-3.5 h-3.5 text-amber-300" />
            <span>Marketplace Immobilière Certifiée • Conforme Loi n° 2019-576</span>
          </div>

          <h1 className="text-2xl sm:text-4xl md:text-5xl lg:text-6xl font-extrabold text-white tracking-tight leading-[1.15] sm:leading-[1.1] drop-shadow-sm px-2">
            Trouvez votre prochain logement en toute confiance.
          </h1>

          <p className="text-xs sm:text-sm lg:text-base text-white/95 font-medium max-w-2xl leading-relaxed drop-shadow-sm px-3">
            Découvrez des logements publiés par les propriétaires et les agences immobilières sur LocaTrust.
          </p>
        </div>

        {/* BARRE DE RECHERCHE MARKETPLACE COMPLÈTE (Pays, Ville, Commune, Quartier, Type, Prix min/max) */}
        <div className="relative z-10 max-w-6xl mx-auto w-full mt-6 sm:mt-8 px-1 sm:px-0">
          <form
            onSubmit={handleSearchSubmit}
            className="bg-white/95 backdrop-blur-xl rounded-2xl sm:rounded-3xl p-3 sm:p-4 shadow-2xl border border-white/80 space-y-2.5"
          >
            {/* Ligne 1 : Localisation complète (Pays, Ville, Commune, Quartier) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {/* Pays */}
              <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl sm:rounded-2xl bg-slate-50 border border-slate-200/80">
                <Globe className="w-4 h-4 text-slate-500 shrink-0" />
                <div className="flex flex-col min-w-0 flex-1">
                  <label htmlFor="search-country" className="text-[10px] uppercase font-bold text-slate-400">
                    Pays
                  </label>
                  <select
                    id="search-country"
                    value={countryInput}
                    onChange={(e) => setCountryInput(e.target.value)}
                    className="bg-transparent text-xs font-extrabold text-slate-900 focus:outline-none cursor-pointer w-full truncate"
                  >
                    {COUNTRY_OPTIONS.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Ville */}
              <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl sm:rounded-2xl bg-slate-50 border border-slate-200/80">
                <MapPin className="w-4 h-4 text-slate-500 shrink-0" />
                <div className="flex flex-col min-w-0 flex-1">
                  <label htmlFor="search-city" className="text-[10px] uppercase font-bold text-slate-400">
                    Ville
                  </label>
                  <input
                    id="search-city"
                    type="text"
                    value={cityInput}
                    onChange={(e) => setCityInput(e.target.value)}
                    placeholder="Ex: Abidjan, Bouaké..."
                    className="bg-transparent text-xs font-extrabold text-slate-900 placeholder:text-slate-400 placeholder:font-medium focus:outline-none w-full"
                  />
                </div>
              </div>

              {/* Commune */}
              <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl sm:rounded-2xl bg-slate-50 border border-slate-200/80">
                <Building2 className="w-4 h-4 text-slate-500 shrink-0" />
                <div className="flex flex-col min-w-0 flex-1">
                  <label htmlFor="search-commune" className="text-[10px] uppercase font-bold text-slate-400">
                    Commune
                  </label>
                  <input
                    id="search-commune"
                    type="text"
                    value={communeInput}
                    onChange={(e) => setCommuneInput(e.target.value)}
                    placeholder="Ex: Cocody, Yopougon..."
                    className="bg-transparent text-xs font-extrabold text-slate-900 placeholder:text-slate-400 placeholder:font-medium focus:outline-none w-full"
                  />
                </div>
              </div>

              {/* Quartier */}
              <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl sm:rounded-2xl bg-slate-50 border border-slate-200/80">
                <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                <div className="flex flex-col min-w-0 flex-1">
                  <label htmlFor="search-quartier" className="text-[10px] uppercase font-bold text-slate-400">
                    Quartier
                  </label>
                  <input
                    id="search-quartier"
                    type="text"
                    value={quartierInput}
                    onChange={(e) => setQuartierInput(e.target.value)}
                    placeholder="Ex: Angré, Riviera..."
                    className="bg-transparent text-xs font-extrabold text-slate-900 placeholder:text-slate-400 placeholder:font-medium focus:outline-none w-full"
                  />
                </div>
              </div>
            </div>

            {/* Ligne 2 : Type de logement, Prix min, Prix max, Bouton Rechercher */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-stretch">
              {/* Type de logement */}
              <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl sm:rounded-2xl bg-slate-50 border border-slate-200/80">
                <Home className="w-4 h-4 text-slate-500 shrink-0" />
                <div className="flex flex-col min-w-0 flex-1">
                  <label htmlFor="search-type" className="text-[10px] uppercase font-bold text-slate-400">
                    Type de logement
                  </label>
                  <select
                    id="search-type"
                    value={typeInput}
                    onChange={(e) => setTypeInput(e.target.value)}
                    className="bg-transparent text-xs font-extrabold text-slate-900 focus:outline-none cursor-pointer w-full truncate"
                  >
                    {PROPERTY_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Prix minimum */}
              <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl sm:rounded-2xl bg-slate-50 border border-slate-200/80">
                <CreditCard className="w-4 h-4 text-slate-500 shrink-0" />
                <div className="flex flex-col min-w-0 flex-1">
                  <label htmlFor="search-min-price" className="text-[10px] uppercase font-bold text-slate-400">
                    Prix minimum (FCFA)
                  </label>
                  <input
                    id="search-min-price"
                    type="number"
                    min="0"
                    step="5000"
                    value={minPriceInput}
                    onChange={(e) => setMinPriceInput(e.target.value)}
                    placeholder="Ex: 25 000"
                    className="bg-transparent text-xs font-extrabold text-slate-900 placeholder:text-slate-400 placeholder:font-medium focus:outline-none w-full"
                  />
                </div>
              </div>

              {/* Prix maximum */}
              <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl sm:rounded-2xl bg-slate-50 border border-slate-200/80">
                <CreditCard className="w-4 h-4 text-slate-500 shrink-0" />
                <div className="flex flex-col min-w-0 flex-1">
                  <label htmlFor="search-max-price" className="text-[10px] uppercase font-bold text-slate-400">
                    Prix maximum (FCFA)
                  </label>
                  <input
                    id="search-max-price"
                    type="number"
                    min="0"
                    step="5000"
                    value={maxPriceInput}
                    onChange={(e) => setMaxPriceInput(e.target.value)}
                    placeholder="Ex: 250 000"
                    className="bg-transparent text-xs font-extrabold text-slate-900 placeholder:text-slate-400 placeholder:font-medium focus:outline-none w-full"
                  />
                </div>
              </div>

              {/* Bouton Rechercher */}
              <button
                type="submit"
                className="w-full min-h-[46px] py-2.5 px-5 rounded-xl sm:rounded-2xl bg-[#3D231E] hover:bg-[#2B1814] text-white font-extrabold text-xs sm:text-sm shadow-lg transition-all flex items-center justify-center gap-2 active:scale-95 cursor-pointer"
              >
                <Search className="w-4 h-4" />
                <span>Rechercher</span>
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* 3. CATALOGUE IMMOBILIER DIRECTEMENT VISIBLE (100% DONNÉES RÉELLES)        */}
      {/* ========================================================================= */}
      <section id="properties" className="py-10 sm:py-14 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        {/* En-tête du catalogue + onglets & tri */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 mb-7">
          <div>
            <span className="text-[11px] uppercase font-extrabold tracking-[0.2em] text-slate-400">
              ANNONCES PUBLIÉES EN DIRECT
            </span>
            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-slate-900 tracking-tight mt-1">
              Découvrez nos logements disponibles
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 font-medium mt-1">
              {loading
                ? 'Chargement des annonces disponibles...'
                : totalCount > 0
                ? `${totalCount} logement${totalCount > 1 ? 's' : ''} disponible${totalCount > 1 ? 's' : ''} publié${totalCount > 1 ? 's' : ''} sur LocaTrust`
                : 'Catalogue connecté en temps réel aux publications des propriétaires et agences.'}
            </p>
          </div>

          {/* Contrôles : Onglets (Disponibles / Récents) + Tri + Réinitialiser */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex p-1 rounded-full bg-white border border-slate-200 shadow-xs">
              <button
                type="button"
                onClick={() => handleTabSwitch('available')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold transition-all ${
                  catalogTab === 'available'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Tous les disponibles
              </button>
              <button
                type="button"
                onClick={() => handleTabSwitch('recent')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold transition-all inline-flex items-center gap-1.5 ${
                  catalogTab === 'recent'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Récemment publiés</span>
              </button>
            </div>

            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-slate-200 text-xs font-bold text-slate-700">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={sortBy}
                onChange={(e) => handleSortChange(e.target.value as any)}
                className="bg-transparent font-bold text-xs text-slate-800 focus:outline-none cursor-pointer"
                aria-label="Trier les annonces"
              >
                <option value="recent">Plus récents</option>
                <option value="price_asc">Loyer croissant</option>
                <option value="price_desc">Loyer décroissant</option>
              </select>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Réinitialiser</span>
              </button>
            )}
          </div>
        </div>

        {/* État de chargement initial */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={`skeleton-${i}`}
                className="bg-white rounded-3xl overflow-hidden border border-slate-200/80 shadow-sm animate-pulse"
              >
                <div className="h-56 bg-slate-200" />
                <div className="p-5 space-y-3">
                  <div className="h-5 bg-slate-200 rounded-lg w-3/4" />
                  <div className="h-4 bg-slate-100 rounded-lg w-1/2" />
                  <div className="h-10 bg-slate-100 rounded-2xl w-full mt-4" />
                </div>
              </div>
            ))}
          </div>
        ) : errorMsg ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center max-w-xl mx-auto shadow-sm space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
              <RefreshCw className="w-6 h-6" />
            </div>
            <h3 className="text-base font-extrabold text-slate-900">Connexion au catalogue temporairement indisponible</h3>
            <p className="text-xs text-slate-500">{errorMsg}</p>
            <button
              type="button"
              onClick={() => loadCatalog(appliedFilters, 1, false)}
              className="px-5 py-2.5 rounded-full bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs inline-flex items-center gap-2"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Réessayer</span>
            </button>
          </div>
        ) : properties.length === 0 ? (
          /* Message professionnel exigé lorsqu'aucune annonce réelle n'est disponible */
          <div className="bg-white rounded-3xl border border-slate-200/90 p-10 sm:p-14 text-center max-w-2xl mx-auto shadow-sm space-y-4">
            <div className="w-14 h-14 rounded-3xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
              <Home className="w-7 h-7" />
            </div>
            <h3 className="text-lg sm:text-xl font-extrabold text-slate-900">
              {hasActiveFilters
                ? 'Aucun logement ne correspond à vos critères'
                : 'Aucun logement disponible pour le moment'}
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 leading-relaxed max-w-lg mx-auto">
              {hasActiveFilters
                ? "Essayez d'élargir votre zone de recherche, votre budget ou de réinitialiser les filtres pour consulter toutes les annonces publiées."
                : 'Aucun logement disponible pour le moment. De nouvelles annonces seront bientôt publiées sur LocaTrust.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="px-5 py-2.5 rounded-full bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs inline-flex items-center gap-2"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Voir toutes les annonces disponibles</span>
                </button>
              )}
              {!user && (
                <button
                  type="button"
                  onClick={onOpenRegister}
                  className="px-5 py-2.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-800 font-extrabold text-xs"
                >
                  Vous êtes propriétaire ? Publiez votre bien
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Grille responsive des annonces réelles */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {properties.map((prop) => {
                const mainPhoto = prop.photos?.[0] || null;
                const localArea = [prop.commune, prop.quartier].filter(Boolean).join(' • ');
                const cityCountry = [prop.city, prop.country].filter(Boolean).join(', ');

                return (
                  <article
                    key={prop.id}
                    className="bg-white rounded-3xl overflow-hidden border border-slate-200/90 shadow-sm hover:shadow-xl transition-all duration-300 flex flex-col group"
                  >
                    {/* Photo principale */}
                    <div
                      onClick={() => setSelectedProperty(prop)}
                      className="relative h-56 sm:h-60 overflow-hidden bg-slate-100 cursor-pointer"
                    >
                      {mainPhoto ? (
                        <img
                          src={mainPhoto}
                          alt={prop.title}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-slate-400 gap-1.5">
                          <Home className="w-10 h-10 text-slate-300" />
                          <span className="text-[11px] font-semibold">Photo non renseignée</span>
                        </div>
                      )}

                      {/* Badge disponibilité */}
                      <div className="absolute top-3.5 left-3.5 flex items-center gap-1.5">
                        <span className="px-3 py-1 rounded-full bg-emerald-600/95 backdrop-blur-md text-white text-[11px] font-extrabold shadow-sm">
                          Disponible
                        </span>
                        <span className="px-2.5 py-1 rounded-full bg-slate-900/75 backdrop-blur-md text-white text-[10px] font-bold capitalize">
                          {prop.type.replace(/-/g, ' ')}
                        </span>
                      </div>

                      {/* Badge éditeur (Agence / Propriétaire) */}
                      <div className="absolute bottom-3 left-3.5">
                        <span className="px-2.5 py-0.5 rounded-lg bg-white/90 backdrop-blur-sm text-slate-800 text-[10px] font-extrabold flex items-center gap-1 shadow-sm">
                          {prop.publisher_type === 'agence' ? (
                            <>
                              <Building2 className="w-3 h-3 text-purple-600" />
                              <span>Agence immobilière</span>
                            </>
                          ) : (
                            <>
                              <ShieldCheck className="w-3 h-3 text-emerald-600" />
                              <span>Propriétaire direct</span>
                            </>
                          )}
                        </span>
                      </div>
                    </div>

                    {/* Détails de la carte */}
                    <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                      <div>
                        <div className="flex items-start justify-between gap-2 mb-1.5">
                          <h3
                            onClick={() => setSelectedProperty(prop)}
                            className="font-extrabold text-base text-slate-900 group-hover:text-blue-600 transition-colors cursor-pointer line-clamp-1"
                          >
                            {prop.title}
                          </h3>
                          <span className="font-black text-sm sm:text-base text-slate-900 whitespace-nowrap">
                            {formatFCFA(prop.rent)}
                            <span className="text-[10px] font-semibold text-slate-400"> /mois</span>
                          </span>
                        </div>

                        <div className="space-y-0.5 text-xs text-slate-500 font-medium mb-3">
                          <div className="flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            <span className="truncate">{cityCountry || "Côte d'Ivoire"}</span>
                          </div>
                          {localArea && (
                            <p className="pl-5 text-[11px] text-slate-400 truncate">{localArea}</p>
                          )}
                        </div>

                        {/* Caractéristiques */}
                        <div className="flex flex-wrap items-center gap-3.5 text-xs font-semibold text-slate-600 pt-2.5 border-t border-slate-100">
                          {prop.bedrooms !== null && (
                            <div className="flex items-center gap-1.5">
                              <Bed className="w-4 h-4 text-slate-400" />
                              <span>{prop.bedrooms} ch.</span>
                            </div>
                          )}
                          {prop.bathrooms !== null && (
                            <div className="flex items-center gap-1.5">
                              <Bath className="w-4 h-4 text-slate-400" />
                              <span>{prop.bathrooms} sdb</span>
                            </div>
                          )}
                          {prop.surface !== null && (
                            <div className="flex items-center gap-1.5">
                              <Maximize2 className="w-4 h-4 text-slate-400" />
                              <span>{prop.surface} m²</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Bouton Voir le logement */}
                      <button
                        type="button"
                        onClick={() => setSelectedProperty(prop)}
                        className="w-full py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-900 text-slate-900 hover:text-white font-extrabold text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <span>Voir le logement</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Chargement progressif / Pagination */}
            {hasMore && (
              <div className="flex justify-center mt-10">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => loadCatalog(appliedFilters, page + 1, true)}
                  className="px-7 py-3 rounded-full bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs shadow-md transition-all inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {loadingMore ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Chargement...</span>
                    </>
                  ) : (
                    <>
                      <span>Charger plus de logements</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* ========================================================================= */}
      {/* 4. BANDEAU COMPACT VERS LE MODULE GUIDE / VISION / VALEURS / TARIFS       */}
      {/* ========================================================================= */}
      <section className="py-8 sm:py-10 px-4 sm:px-6 lg:px-8 max-w-6xl mx-auto">
        <div className="rounded-3xl bg-gradient-to-r from-slate-950 via-slate-900 to-[#3D231E] p-6 sm:p-8 text-white shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-amber-300">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Découvrir la plateforme LocaTrust</span>
            </div>
            <h3 className="text-lg sm:text-2xl font-extrabold tracking-tight">
              Comment utiliser LocaTrust, nos garanties juridiques et nos tarifs
            </h3>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Consultez notre guide complet pour locataires, propriétaires et agences : baux certifiés 41-points, caution plafonnée à 2 mois (Loi 2019-576), quittances QR Code et tarifs transparents.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              to="/a-propos"
              className="px-5 py-2.5 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs shadow-lg transition-all inline-flex items-center gap-2"
            >
              <BookOpen className="w-4 h-4" />
              <span>Guide & Tarifs</span>
            </Link>
            {!user && (
              <button
                type="button"
                onClick={onOpenRegister}
                className="px-5 py-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white font-extrabold text-xs border border-white/20 transition-all"
              >
                Publier un logement
              </button>
            )}
          </div>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* 5. PIED DE PAGE AVEC LIENS SECONDAIRES (Vision, Valeurs, Tarifs, Contact) */}
      {/* ========================================================================= */}
      <footer className="bg-slate-950 text-slate-400 py-12 px-4 sm:px-6 lg:px-8 border-t border-slate-900 mt-6">
        <div className="max-w-7xl mx-auto flex flex-col gap-10">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-7">
            <div className="flex flex-col gap-3">
              <img
                src="/locatrust-official-logo.png"
                alt="LocaTrust"
                className="h-8 w-auto object-contain brightness-0 invert self-start"
              />
              <p className="text-xs text-slate-500 leading-relaxed">
                Marketplace immobilière et plateforme SaaS de gestion locative certifiée conforme au Code de la Construction et de l'Habitat (Loi n° 2019-576) et à l'AUDCG OHADA.
              </p>
            </div>

            <div className="flex flex-col gap-2 text-xs">
              <h4 className="font-bold text-white text-sm">Marketplace & Infos</h4>
              <button type="button" onClick={() => scrollToSection('hero')} className="text-left hover:text-white transition-colors">
                Accueil
              </button>
              <button type="button" onClick={() => scrollToSection('properties')} className="text-left hover:text-white transition-colors">
                Propriétés disponibles
              </button>
              <Link to="/a-propos#guide" className="hover:text-white transition-colors">
                Comment utiliser LocaTrust
              </Link>
              <Link to="/a-propos#vision" className="hover:text-white transition-colors">
                Notre Vision & À propos
              </Link>
              <Link to="/a-propos#values" className="hover:text-white transition-colors">
                Nos Valeurs
              </Link>
              <Link to="/a-propos#pricing" className="hover:text-white transition-colors">
                Tarifs
              </Link>
              <Link to="/a-propos#contact" className="hover:text-white transition-colors">
                Contact
              </Link>
            </div>

            <div className="flex flex-col gap-2 text-xs">
              <h4 className="font-bold text-white text-sm">Cadre Juridique</h4>
              <span className="text-slate-500">Loi n° 2019-576 du 26 juin 2019</span>
              <span className="text-slate-500">Code de la Construction et de l'Habitat</span>
              <span className="text-slate-500">Acte Uniforme OHADA (AUDCG)</span>
              <Link to="/privacy" className="hover:text-white transition-colors">
                Politique de confidentialité
              </Link>
              <Link to="/terms" className="hover:text-white transition-colors">
                Conditions d'utilisation
              </Link>
            </div>

            <div className="flex flex-col gap-2 text-xs">
              <h4 className="font-bold text-white text-sm">Espace Membre</h4>
              <span className="text-slate-500">Locataires • Propriétaires • Agences</span>
              <span className="text-slate-500">Paiements : Wave, Orange, MTN, Cartes</span>
              <button
                type="button"
                onClick={user ? () => onEnterSaaS() : onOpenLogin}
                className="text-left text-amber-400 font-bold hover:underline mt-1.5"
              >
                {user ? 'Accéder à mon tableau de bord →' : 'Connexion à mon espace →'}
              </button>
            </div>
          </div>

          <div className="pt-6 border-t border-slate-900 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
            <p>© {new Date().getFullYear()} LocaTrust. Tous droits réservés.</p>
            <p className="font-mono text-[11px] text-slate-600">Plateforme certifiée • Inviolabilité garantie</p>
          </div>
        </div>
      </footer>

      {/* Modal de détail public d'un logement (consultation libre sans connexion) */}
      {selectedProperty && (
        <PublicPropertyDetailModal
          property={selectedProperty}
          onClose={() => setSelectedProperty(null)}
        />
      )}
    </div>
  );
};
