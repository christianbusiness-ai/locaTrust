'use client';

import React, { useState, useEffect } from 'react';
import {
  X,
  Plus,
  FileText,
  CreditCard,
  Send,
  Building2,
  Phone,
  QrCode,
  Download,
  CheckCircle2,
  ShieldCheck,
  Calendar,
  DollarSign,
  User,
  MapPin,
  Sparkles,
  FileCheck,
  MessageSquare,
  ShieldAlert,
  ArrowRight,
  Scale,
  Upload,
  Video,
  Trash2,
  Film,
  Users,
  Camera,
  Lock
} from 'lucide-react';
import { formatFCFA } from '@/lib/utils';
import confetti from 'canvas-confetti';
import { createProperty, uploadFileToStorage } from '@/lib/supabase/services';
import { useAuth } from '@/src/context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { getAgencyMandates, saveAgencyMandate, syncAgencyMandatesFromDb } from '@/lib/agencyMandatesStore';
import { LegalContractGeneratorModal } from '@/components/contracts/LegalContractGeneratorModal';
import { sendChatMessage } from '@/lib/messagingStore';

// Helper pour compresser les vraies photos de l'utilisateur sans aucune perte de sujet
const compressImageToDataUrl = (file: File, maxWidth = 1280, maxHeight = 1280, quality = 0.82): Promise<string> => {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const src = e.target?.result as string;
      if (!src) return resolve('');
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        if (width > maxWidth || height > maxHeight) {
          if (width > height) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          } else {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        } else {
          resolve(src);
        }
      };
      img.onerror = () => resolve(src);
      img.src = src;
    };
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });
};

// 1. Ajouter un bien Modal
export const AddPropertyModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const isVerified = profile?.verification_status === 'verifie';
  const isSubscriptionExpired = typeof window !== 'undefined' && localStorage.getItem('locatrust_subscription_status') === 'expire';

  const [title, setTitle] = useState<string>('');
  const [propertyType, setPropertyType] = useState<string>('appartement');
  const [customType, setCustomType] = useState<string>('');
  const [usageDestination, setUsageDestination] = useState<string>('habitation');
  const [authorizedActivity, setAuthorizedActivity] = useState<string>('');
  const [ownerAuthorized, setOwnerAuthorized] = useState<boolean>(true);
  const [country, setCountry] = useState<string>("Côte d'Ivoire");
  const [city, setCity] = useState<string>('Abidjan');
  const [customCity, setCustomCity] = useState<string>('');
  const [commune, setCommune] = useState<string>('Cocody');
  const [customCommune, setCustomCommune] = useState<string>('');
  const [quartier, setQuartier] = useState<string>('');

  // Saisie fluide des montants (suppression du bug du zéro bloquant et auto-calcul caution Art. 414)
  const [rent, setRent] = useState<string>('250000');
  const [caution, setCaution] = useState<string>('500000');
  const [surface, setSurface] = useState<string>('');
  const [rooms, setRooms] = useState<string>('');
  const [bedrooms, setBedrooms] = useState<string>('');
  const [bathrooms, setBathrooms] = useState<string>('');

  // Caractéristiques adaptatives selon le type de bien (Magasin, Parking, Bureau, Entrepôt, Terrain)
  const [vitrineLength, setVitrineLength] = useState<string>('');
  const [ceilingHeight, setCeilingHeight] = useState<string>('');
  const [hasRideau, setHasRideau] = useState<boolean>(true);
  const [hasReserve, setHasReserve] = useState<boolean>(false);
  const [hasIndepCounters, setHasIndepCounters] = useState<boolean>(true);
  const [parkingPlaces, setParkingPlaces] = useState<string>('1');
  const [parkingType, setParkingType] = useState<string>('Box fermé');
  const [parkingSecure, setParkingSecure] = useState<boolean>(true);
  const [hasClim, setHasClim] = useState<boolean>(true);
  const [hasFibre, setHasFibre] = useState<boolean>(true);
  const [hasHeavyTruckAccess, setHasHeavyTruckAccess] = useState<boolean>(true);
  const [isServiced, setIsServiced] = useState<boolean>(true);

  const isCommercial = ['magasin', 'boutique'].includes(propertyType);
  const isParking = propertyType === 'parking';
  const isBureau = propertyType === 'bureau';
  const isEntrepot = propertyType === 'entrepot';
  const isTerrain = propertyType === 'terrain';

  const handleRentChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let raw = e.target.value.replace(/\D/g, '');
    if (!raw) {
      setRent('');
      setCaution('');
      return;
    }
    // Remplacement immédiat du zéro initial : "02" devient "2"
    raw = raw.replace(/^0+/, '') || '0';
    setRent(raw);
    const num = Number(raw);
    if (!isNaN(num) && num > 0) {
      // Calcul automatique selon Art. 414 de la Loi 2019-576 (max 2 mois)
      setCaution(String(num * 2));
    }
  };

  const handleCautionChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let raw = e.target.value.replace(/\D/g, '');
    if (!raw) {
      setCaution('');
      return;
    }
    raw = raw.replace(/^0+/, '') || '0';
    setCaution(raw);
  };

  const handleSurfaceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let raw = e.target.value.replace(/\D/g, '');
    if (!raw) {
      setSurface('');
      return;
    }
    raw = raw.replace(/^0+/, '') || '0';
    setSurface(raw);
  };

  const [description, setDescription] = useState<string>('');
  const [photosUrl, setPhotosUrl] = useState<string>('');
  const [photosCount, setPhotosCount] = useState<number>(3);
  const [videoUrl, setVideoUrl] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [isSuccess, setIsSuccess] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const isSubmittingRef = React.useRef<boolean>(false);

  // Sélecteur de fichiers local (Photos & Vidéo)
  const [photoFiles, setPhotoFiles] = useState<{ id: string; url: string; name: string }[]>([]);
  const photoInputRef = React.useRef<HTMLInputElement>(null);
  const [videoFile, setVideoFile] = useState<{ name: string; size: string; url: string } | null>(null);
  const [videoRawFile, setVideoRawFile] = useState<File | null>(null);
  const videoInputRef = React.useRef<HTMLInputElement>(null);

  // Mandats spécifiques strictement pour les Agences Immobilières (AUCUN accès pour les propriétaires)
  const isAgency = profile?.account_type === 'agence';
  const agencyId = user?.id;
  const [mandantsList, setMandantsList] = useState<{ id: string; full_name: string; phone?: string }[]>(() => {
    return isAgency && agencyId ? getAgencyMandates(agencyId) : [];
  });
  const [selectedMandantId, setSelectedMandantId] = useState<string>('new');
  const [customMandantName, setCustomMandantName] = useState<string>('');
  const [customMandantPhone, setCustomMandantPhone] = useState<string>('');

  useEffect(() => {
    if (!isAgency || !agencyId) return;

    const loadMandates = async () => {
      const list = await syncAgencyMandatesFromDb(agencyId);
      setMandantsList(list);
    };
    loadMandates();

    const handleUpdate = () => {
      setMandantsList(getAgencyMandates(agencyId));
    };
    window.addEventListener('locatrust:agency_mandates-updated', handleUpdate);
    return () => window.removeEventListener('locatrust:agency_mandates-updated', handleUpdate);
  }, [isAgency, agencyId]);

  if (!isOpen) return null;

  const handlePhotoFilesSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const files = Array.from(e.target.files);
    for (const file of files) {
      try {
        const compressedDataUrl = await compressImageToDataUrl(file);
        if (compressedDataUrl) {
          setPhotoFiles((prev) => [
            ...prev,
            {
              id: 'p_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
              url: compressedDataUrl,
              name: file.name
            }
          ]);
        }
      } catch (err) {
        console.warn('Erreur compression image:', err);
      }
    }
    e.target.value = '';
  };

  const handleRemovePhoto = (id: string) => {
    setPhotoFiles((prev) => prev.filter((p) => p.id !== id));
  };

  // Traitement des vidéos locales : utilise un Blob URL pour la prévisualisation
  const handleVideoFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const file = e.target.files[0];
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1) + ' Mo';
    const objectUrl = URL.createObjectURL(file);

    setVideoRawFile(file);
    setVideoFile({
      name: file.name,
      size: sizeMb,
      url: objectUrl
    });
    setVideoUrl(objectUrl);
    e.target.value = '';
  };

  const handleRemoveVideo = () => {
    if (videoFile?.url && videoFile.url.startsWith('blob:')) {
      try { URL.revokeObjectURL(videoFile.url); } catch {}
    }
    setVideoRawFile(null);
    setVideoFile(null);
    setVideoUrl('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || isSubmittingRef.current) return;

    if (isSubscriptionExpired) {
      setErrorMsg('⚠️ Publication impossible : votre abonnement SaaS LocaTrust est expiré. Veuillez le renouveler dans la section "Abonnement" pour ajouter de nouveaux biens.');
      return;
    }
    if (!isVerified) {
      setErrorMsg('⚠️ Publication non autorisée : votre compte propriétaire/agence doit être certifié par l\'administrateur avant de pouvoir publier une maison.');
      return;
    }

    const finalPhotos = photoFiles.length > 0
      ? photoFiles.map((p) => p.url)
      : photosUrl.split(',').map((s) => s.trim()).filter(Boolean);

    if (finalPhotos.length === 0) {
      setErrorMsg('⚠️ Veuillez sélectionner au moins une photo réelle du logement depuis votre appareil.');
      return;
    }

    if (isAgency && (selectedMandantId === 'new' || mandantsList.length === 0) && !customMandantName.trim()) {
      setErrorMsg('⚠️ Veuillez préciser le nom complet du propriétaire mandant pour ce bien.');
      return;
    }

    setErrorMsg('');
    isSubmittingRef.current = true;
    setLoading(true);

    try {
      const finalType = propertyType === 'autre' ? (customType.trim() || 'Logement') : propertyType;
      const finalCity = city === 'autre_ville' ? (customCity.trim() || 'Abidjan') : city;
      const finalCommune = (commune === 'autre_commune' || city === 'autre_ville') ? (customCommune.trim() || 'Cocody') : commune;
      const finalTitle = title.trim() || `${finalType.charAt(0).toUpperCase() + finalType.slice(1)} de standing - ${finalCommune}`;
      const numericRent = Number(rent) || 250000;
      const numericCaution = Number(caution) || (numericRent * 2);

      const isComm = ['magasin', 'boutique'].includes(propertyType);
      const isPark = propertyType === 'parking';
      const isBur = propertyType === 'bureau';
      const isEnt = propertyType === 'entrepot';
      const isTerr = propertyType === 'terrain';

      const numericSurface = surface.trim() ? Number(surface) : null;
      const numericRooms = isComm || isPark || isTerr ? null : (rooms.trim() ? Number(rooms) : null);
      const numericBedrooms = (isComm || isPark || isBur || isEnt || isTerr) ? null : (bedrooms.trim() ? Number(bedrooms) : null);
      const numericBathrooms = isPark || isTerr ? null : (bathrooms.trim() ? Number(bathrooms) : null);

      // Rapprochement du Mandant pour les Agences Immobilières
      let finalMandantName: string | undefined = undefined;
      let finalMandantId: string | undefined = undefined;

      if (isAgency && agencyId) {
        if (selectedMandantId === 'new' || mandantsList.length === 0) {
          finalMandantName = customMandantName.trim();
          const newMandate = saveAgencyMandate(agencyId, {
            full_name: finalMandantName,
            phone: customMandantPhone.trim(),
            email: '',
            properties_count: 1,
            active_tenants: 0,
            total_monthly_rent: 0,
            mandate_type: 'exclusif'
          });
          finalMandantId = newMandate.id;
          setMandantsList(getAgencyMandates(agencyId));
        } else {
          const found = mandantsList.find((m) => m.id === selectedMandantId);
          finalMandantName = found?.full_name || customMandantName.trim() || 'Propriétaire Mandant';
          finalMandantId = found?.id || selectedMandantId;
        }
      }

      const currentPublisherId = user?.id || profile?.id || '';
      const currentPublisherName = profile?.full_name || user?.user_metadata?.full_name || (isAgency ? 'Agence Immobilière Agréée' : 'Propriétaire Bailleur');
      const currentPublisherAvatar = profile?.avatar_url || (typeof window !== 'undefined' ? localStorage.getItem('locatrust_user_avatar') : null) || `https://ui-avatars.com/api/?name=${encodeURIComponent(currentPublisherName)}&background=1E40AF&color=fff`;
      const currentPublisherPhone = profile?.phone || user?.user_metadata?.phone || '+225 07 00 00 00 00';

      // Vidéo optionnelle : Téléversement direct rapide vers Supabase Storage
      const finalVideos: string[] = [];
      if (videoRawFile) {
        try {
          const fileExt = videoRawFile.name.split('.').pop() || 'mp4';
          const filePath = `videos/${currentPublisherId || 'properties'}/${Date.now()}_video.${fileExt}`;
          const uploadRes = await uploadFileToStorage('property_photos', filePath, videoRawFile);
          if (uploadRes?.publicUrl) {
            finalVideos.push(uploadRes.publicUrl);
          }
        } catch (vErr) {
          console.warn('Notice téléversement vidéo du bien:', vErr);
        }
      } else if (videoUrl.trim() && !videoUrl.startsWith('blob:')) {
        finalVideos.push(videoUrl.trim());
      }

      const newPropPayload = {
        title: finalTitle,
        type: finalType,
        usage_destination: usageDestination === 'habitation' ? ('habitation' as const) : ('professionnel' as const),
        authorized_activity: usageDestination === 'habitation' ? undefined : (authorizedActivity.trim() || 'Activité professionnelle'),
        owner_destination_authorized: ownerAuthorized,
        country,
        city: finalCity,
        commune: finalCommune,
        quartier: quartier.trim() || 'Centre',
        surface: numericSurface,
        rooms: numericRooms,
        bedrooms: numericBedrooms,
        bathrooms: numericBathrooms,
        vitrine_length: isComm && vitrineLength.trim() ? Number(vitrineLength) : undefined,
        ceiling_height: (isComm || isEnt) && ceilingHeight.trim() ? Number(ceilingHeight) : undefined,
        has_rideau: isComm ? hasRideau : undefined,
        has_reserve: isComm ? hasReserve : undefined,
        has_indep_counters: isComm ? hasIndepCounters : undefined,
        parking_places: isPark && parkingPlaces.trim() ? Number(parkingPlaces) : undefined,
        parking_type: isPark ? parkingType : undefined,
        parking_secure: isPark ? parkingSecure : undefined,
        has_clim: isBur ? hasClim : undefined,
        has_fibre: isBur ? hasFibre : undefined,
        has_heavy_truck_access: isEnt ? hasHeavyTruckAccess : undefined,
        is_serviced: isTerr ? isServiced : undefined,
        rent: numericRent,
        caution: numericCaution,
        description: description.trim(),
        status: 'disponible',
        photos: finalPhotos,
        videos: finalVideos,
        owner_id: currentPublisherId,
        owner_name: currentPublisherName,
        owner_avatar: currentPublisherAvatar,
        owner_phone: currentPublisherPhone,
        agency_id: isAgency ? currentPublisherId : undefined,
        agency_name: isAgency ? currentPublisherName : undefined,
        is_agency: isAgency,
        mandant_id: finalMandantId,
        mandant_name: finalMandantName
      };

      // 1. Sauvegarde obligatoire dans Supabase (Server is Source of Truth)
      let dbData = null;
      let dbErrorMsg: string | null = null;
      try {
        const dbPromise = createProperty(newPropPayload);
        const timeoutPromise = new Promise<{ data: null; error: any }>((resolve) =>
          setTimeout(() => resolve({ data: null, error: new Error('Délai dépassé lors de la connexion au serveur Supabase.') }), 15000)
        );
        const res = await Promise.race([dbPromise, timeoutPromise]);
        if (res.data) {
          dbData = res.data;
        } else if (res.error) {
          dbErrorMsg = res.error?.message || String(res.error);
        }
      } catch (dbErr: any) {
        dbErrorMsg = dbErr?.message || 'Erreur lors de la publication sur Supabase.';
        console.warn('Notice Supabase createProperty:', dbErr);
      }

      if (!dbData) {
        setErrorMsg(
          `Impossible d'enregistrer ce logement sur le serveur (${dbErrorMsg || 'erreur de connexion'}). Veuillez réessayer.`
        );
        setIsSubmitting(false);
        return;
      }

      // 2. Synchronisation locale immédiate sans doublon
      if (typeof window !== 'undefined') {
        const existing = localStorage.getItem('locatrust_properties');
        let list: any[] = [];
        if (existing) {
          try { list = JSON.parse(existing); } catch {}
        }
        const propToSave = dbData || {
          ...newPropPayload,
          id: crypto.randomUUID(),
          created_at: new Date().toISOString(),
          owner_id: currentPublisherId,
          owner_name: currentPublisherName,
          owner_avatar: currentPublisherAvatar,
          owner_phone: currentPublisherPhone,
          agency_id: isAgency ? currentPublisherId : undefined,
          agency_name: isAgency ? currentPublisherName : undefined,
          is_agency: isAgency,
          owner: {
            id: currentPublisherId,
            full_name: currentPublisherName,
            avatar_url: currentPublisherAvatar,
            phone: currentPublisherPhone,
            account_type: isAgency ? 'agence' : 'proprietaire'
          },
          location: { city: finalCity, commune: finalCommune, quartier: quartier.trim() || 'Centre' },
          pricing: { monthly_rent: numericRent, deposit_months: Math.round(numericCaution / numericRent) || 2 },
          surface: numericSurface,
          rooms: numericRooms,
          bedrooms: numericBedrooms,
          bathrooms: numericBathrooms,
          usage_destination: usageDestination === 'habitation' ? 'habitation' : 'professionnel',
          authorized_activity: usageDestination === 'habitation' ? undefined : authorizedActivity.trim(),
          owner_destination_authorized: ownerAuthorized,
          mandant_id: finalMandantId,
          mandant_name: finalMandantName
        };

        // Règle stricte anti-doublon : vérifier à la fois l'id et le titre/loyer/propriétaire
        const propKey = `${propToSave.title.trim().toLowerCase()}_${propToSave.owner_id}_${propToSave.rent}`;
        const existingIdx = list.findIndex(
          (p) => p && (p.id === propToSave.id || `${p.title?.trim().toLowerCase()}_${p.owner_id}_${p.rent}` === propKey)
        );

        if (existingIdx !== -1) {
          list[existingIdx] = { ...list[existingIdx], ...propToSave };
        } else {
          list.unshift(propToSave);
        }

        try {
          localStorage.setItem('locatrust_properties', JSON.stringify(list));
        } catch (quotaErr) {
          console.warn('Nettoyage cache pour quota localStorage:', quotaErr);
          const safeList = list.slice(0, 25);
          try {
            localStorage.setItem('locatrust_properties', JSON.stringify(safeList));
          } catch {}
        }

        window.dispatchEvent(new CustomEvent('locatrust:properties-updated', { detail: propToSave }));

        // 3. Synchronisation multi-appareils immédiate via le serveur central
        try {
          fetch('/api/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'save_property', property: propToSave })
          }).catch(() => {});
        } catch {}
      }

      confetti({
        particleCount: 50,
        spread: 45,
        origin: { y: 0.6 },
        colors: ['#1D4ED8', '#F59E0B', '#10B981']
      });
      setIsSuccess(true);
      setTimeout(() => {
        setIsSuccess(false);
        onClose();
      }, 1200);
    } catch (err: any) {
      console.error('Erreur lors de la publication:', err);
      setErrorMsg('⚠️ Une erreur est survenue lors de la publication : ' + (err?.message || 'Veuillez réessayer.'));
    } finally {
      isSubmittingRef.current = false;
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
      <div className="bg-white rounded-3xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl border border-slate-200">
        <div className="flex items-center justify-between border-b pb-4 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-100 text-blue-600 flex items-center justify-center">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">Publier un Nouveau Bien</h3>
              <p className="text-xs text-slate-500">Formulaire complet & souple avec géolocalisation</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 mb-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">
            {errorMsg}
          </div>
        )}

        {isSubscriptionExpired && (
          <div className="p-4 mb-3 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start gap-3 shadow-sm">
            <Lock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <span className="font-black text-sm block">Abonnement SaaS arrivé à échéance</span>
              <p className="text-amber-800 font-medium leading-relaxed">
                L'ajout de nouveaux biens est temporairement suspendu jusqu'au règlement de votre abonnement. Vos baux existants et l'accès de vos locataires restent 100% actifs.
              </p>
            </div>
          </div>
        )}

        {!isVerified ? (
          <div className="p-5 mb-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex flex-col gap-3 shadow-sm">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />
              <span className="font-black text-sm">Vérification KYC requise pour publier</span>
            </div>
            <p className="font-medium text-amber-800 leading-relaxed">
              Pour garantir la sécurité des locataires et éliminer les fausses annonces, la publication de logements est strictement réservée aux bailleurs et agences certifiés par l'administrateur.
            </p>
            <div className="text-[11px] font-bold text-amber-900 bg-white/70 p-2.5 rounded-xl border border-amber-200">
              Statut de votre compte : {profile?.verification_status === 'en_attente' ? '⏳ Dossier en cours d\'examen par l\'administrateur' : profile?.verification_status === 'rejete' ? `❌ Dossier rejeté (${profile.rejection_reason || 'Document illisible'})` : '⚠️ Aucune pièce d\'identité soumise'}
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigate('/profile');
                }}
                className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
              >
                <span>Faire valider mon compte (KYC)</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs hover:bg-slate-200"
              >
                Fermer
              </button>
            </div>
          </div>
        ) : (
          <div className="p-3 mb-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>Compte Certifié par l'Administration — Publication autorisée</span>
          </div>
        )}

        {isSuccess ? (
          <div className="py-8 flex flex-col items-center justify-center gap-3 text-center animate-fadeIn">
            <div className="w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center shadow-inner">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h4 className="text-base font-black text-slate-900">Bien publié avec succès !</h4>
            <p className="text-xs text-slate-600 max-w-xs">
              Votre bien est désormais actif dans votre patrimoine et visible selon vos règles de location.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Titre de l'annonce</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="ex: Appartement 3 pièces standing à Cocody Riviera 3"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:ring-2 focus:ring-blue-600 focus:outline-none"
              />
            </div>

            {/* CHOIX DU TYPE DE BIEN AVEC OPTION AUTRE (Point 6) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Type de bien</label>
                <select
                  value={propertyType}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPropertyType(val);
                    if (val === 'bureau') {
                      setUsageDestination('bureau');
                      if (!authorizedActivity) setAuthorizedActivity('Bureaux administratifs & commerciaux');
                    } else if (val === 'magasin' || val === 'boutique') {
                      setUsageDestination('boutique');
                      if (!authorizedActivity) setAuthorizedActivity('Commerce et magasin de vente au détail');
                    } else if (val === 'entrepot') {
                      setUsageDestination('industriel');
                      if (!authorizedActivity) setAuthorizedActivity('Entrepôt et stockage de marchandises');
                    } else if (['appartement', 'maison', 'villa', 'studio', 'chambre-salon', 'entree-coucher', 'duplex'].includes(val)) {
                      if (usageDestination === 'bureau' || usageDestination === 'boutique' || usageDestination === 'industriel') {
                        setUsageDestination('habitation');
                      }
                    }
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:ring-2 focus:ring-blue-600 focus:outline-none"
                >
                  <option value="appartement">Appartement</option>
                  <option value="maison">Maison</option>
                  <option value="studio">Studio</option>
                  <option value="chambre-salon">Chambre-salon</option>
                  <option value="entree-coucher">Entrée-coucher</option>
                  <option value="villa">Villa</option>
                  <option value="duplex">Duplex</option>
                  <option value="bureau">Bureau</option>
                  <option value="magasin">Magasin</option>
                  <option value="boutique">Boutique</option>
                  <option value="terrain">Terrain</option>
                  <option value="entrepot">Entrepôt</option>
                  <option value="parking">Parking</option>
                  <option value="autre">Autre (préciser)</option>
                </select>
              </div>

              {propertyType === 'autre' ? (
                <div>
                  <label className="text-xs font-bold text-blue-700 block mb-1">Précisez le type personnalisé</label>
                  <input
                    type="text"
                    required
                    value={customType}
                    onChange={(e) => setCustomType(e.target.value)}
                    placeholder="ex: Immeuble de rapport, Hangar..."
                    className="w-full px-3.5 py-2.5 rounded-xl border-2 border-blue-400 bg-blue-50/50 text-xs font-bold focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>
              ) : (
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">Pays</label>
                  <select
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  >
                    <option value="Côte d'Ivoire">Côte d'Ivoire</option>
                    <option value="Sénégal">Sénégal</option>
                    <option value="Cameroun">Cameroun</option>
                    <option value="Bénin">Bénin</option>
                    <option value="Togo">Togo</option>
                    <option value="Mali">Mali</option>
                    <option value="Burkina Faso">Burkina Faso</option>
                    <option value="Autre pays">Autre pays</option>
                  </select>
                </div>
              )}
            </div>

            {/* DESTINATION DU LOCAL (Classification juridique préparée en arrière-plan) */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                  <Scale className="w-3.5 h-3.5 text-blue-600" />
                  <span>Destination d'usage du local</span>
                </label>
                <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                  usageDestination === 'habitation' ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800'
                }`}>
                  {usageDestination === 'habitation' ? 'Bail Habitation (Loi 2019-576)' : 'Bail Professionnel (OHADA AUDCG)'}
                </span>
              </div>

              <select
                value={usageDestination}
                onChange={(e) => {
                  const val = e.target.value;
                  setUsageDestination(val);
                  if (val === 'habitation') {
                    setAuthorizedActivity('');
                  } else if (!authorizedActivity) {
                    if (val === 'bureau') setAuthorizedActivity('Bureaux administratifs & commerciaux');
                    else if (val === 'boutique') setAuthorizedActivity('Commerce et vente au détail');
                    else if (val === 'cabinet') setAuthorizedActivity('Cabinet professionnel / profession libérale');
                    else if (val === 'atelier') setAuthorizedActivity('Atelier d\'artisanat');
                    else if (val === 'industriel') setAuthorizedActivity('Activité industrielle et stockage');
                    else setAuthorizedActivity('Activité professionnelle');
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
              >
                <option value="habitation">Habitation (Logement principal)</option>
                <option value="bureau">Bureau / Activité professionnelle</option>
                <option value="boutique">Boutique / Magasin commercial</option>
                <option value="cabinet">Cabinet / Profession libérale</option>
                <option value="atelier">Atelier / Artisanat</option>
                <option value="industriel">Activité industrielle / Entrepôt</option>
                <option value="autre_pro">Autre activité professionnelle</option>
              </select>

              {usageDestination !== 'habitation' && (
                <div className="flex flex-col gap-2 pt-1 border-t border-slate-200">
                  <div>
                    <label className="text-[11px] font-bold text-blue-900 block mb-1">
                      Activité prévue autorisée dans les lieux :
                    </label>
                    <input
                      type="text"
                      required
                      value={authorizedActivity}
                      onChange={(e) => setAuthorizedActivity(e.target.value)}
                      placeholder="ex: Bureaux d'une société, Vente de vêtements, Cabinet dentaire..."
                      className="w-full px-3 py-2 rounded-xl border border-blue-300 bg-white text-xs font-semibold focus:ring-2 focus:ring-blue-600 focus:outline-none"
                    />
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer pt-0.5">
                    <input
                      type="checkbox"
                      checked={ownerAuthorized}
                      onChange={(e) => setOwnerAuthorized(e.target.checked)}
                      className="rounded text-blue-600 focus:ring-blue-500 w-3.5 h-3.5"
                    />
                    <span className="text-[11px] font-bold text-slate-700">
                      Le bailleur autorise expressément cette destination professionnelle (Art. 103 AUDCG)
                    </span>
                  </label>
                </div>
              )}

              <p className="text-[10px] text-slate-500 italic">
                {usageDestination === 'habitation'
                  ? "• Bail d'habitation : Plafonnement légal de la caution à 2 mois (Loi 2019-576) & enregistrement fiscal DGI obligatoire."
                  : "• Bail professionnel : Acte Uniforme OHADA AUDCG (liberté contractuelle des garanties & droit au renouvellement après 2 ans)."}
              </p>
            </div>

            {/* LOCALITÉS SOUPLES : VILLE, COMMUNE, QUARTIER */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Ville</label>
                {city === 'autre_ville' ? (
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      required
                      value={customCity}
                      onChange={(e) => setCustomCity(e.target.value)}
                      placeholder="ex: Korhogo, Daloa..."
                      className="w-full px-3 py-2 rounded-xl border-2 border-blue-400 bg-blue-50/50 text-xs font-bold focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setCity('Abidjan')}
                      className="px-2 py-1 text-[10px] font-bold text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200"
                    >
                      Liste
                    </button>
                  </div>
                ) : (
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  >
                    <option value="Abidjan">Abidjan</option>
                    <option value="Yamoussoukro">Yamoussoukro</option>
                    <option value="Bouaké">Bouaké</option>
                    <option value="San Pedro">San Pedro</option>
                    <option value="Grand-Bassam">Grand-Bassam</option>
                    <option value="Daloa">Daloa</option>
                    <option value="Korhogo">Korhogo</option>
                    <option value="Dakar">Dakar</option>
                    <option value="Douala">Douala</option>
                    <option value="autre_ville">+ Saisir une autre ville</option>
                  </select>
                )}
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Commune</label>
                {commune === 'autre_commune' || city === 'autre_ville' ? (
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      required
                      value={customCommune}
                      onChange={(e) => setCustomCommune(e.target.value)}
                      placeholder="Saisir la commune (ex: Commerce, Air France...)"
                      className="w-full px-3 py-2 rounded-xl border-2 border-blue-400 bg-blue-50/50 text-xs font-bold focus:outline-none"
                    />
                    {city !== 'autre_ville' && (
                      <button
                        type="button"
                        onClick={() => setCommune('Cocody')}
                        className="px-2 py-1 text-[10px] font-bold text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200"
                      >
                        Liste
                      </button>
                    )}
                  </div>
                ) : (
                  <select
                    value={commune}
                    onChange={(e) => setCommune(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  >
                    <option value="Cocody">Cocody</option>
                    <option value="Yopougon">Yopougon</option>
                    <option value="Marcory">Marcory</option>
                    <option value="Plateau">Plateau</option>
                    <option value="Koumassi">Koumassi</option>
                    <option value="Treichville">Treichville</option>
                    <option value="Port-Bouët">Port-Bouët</option>
                    <option value="Bingerville">Bingerville</option>
                    <option value="autre_commune">+ Saisir une autre commune</option>
                  </select>
                )}
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Quartier</label>
                <input
                  type="text"
                  required
                  value={quartier}
                  onChange={(e) => setQuartier(e.target.value)}
                  placeholder="ex: Angré 8ème tranche"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Loyer Mensuel (FCFA)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={rent}
                  onChange={handleRentChange}
                  placeholder="250000"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Caution (Max 2 mois Art. 414)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={caution}
                  onChange={handleCautionChange}
                  placeholder="500000"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
            </div>

            {/* CARACTÉRISTIQUES ADAPTATIVES PAR TYPE DE BIEN (Magasin, Parking, Bureau, Entrepôt, Terrain, Résidentiel) */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-blue-600" />
                  <span>
                    {isCommercial
                      ? 'Caractéristiques Commerciales (Magasin / Boutique)'
                      : isParking
                      ? 'Caractéristiques Emplacement Parking'
                      : isBureau
                      ? 'Caractéristiques Bureaux Professionnels'
                      : isEntrepot
                      ? 'Caractéristiques Entrepôt & Stockage'
                      : isTerrain
                      ? 'Caractéristiques du Terrain'
                      : 'Caractéristiques du Logement'}
                  </span>
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                  {propertyType.toUpperCase()}
                </span>
              </div>

              {/* 1. CAS MAGASIN / BOUTIQUE : ZÉRO CHAMBRE, SPÉCIFIQUEMENT ADAPTÉ AU COMMERCE */}
              {isCommercial && (
                <div className="flex flex-col gap-3 animate-fadeIn">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">Surface vente (m²)</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={surface}
                        onChange={handleSurfaceChange}
                        placeholder="ex: 45"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-600 focus:outline-none bg-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">Linéaire Vitrine (m)</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={vitrineLength}
                        onChange={(e) => setVitrineLength(e.target.value.replace(/\D/g, ''))}
                        placeholder="ex: 6"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-600 focus:outline-none bg-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">Hauteur Plafond (m)</label>
                      <input
                        type="text"
                        value={ceilingHeight}
                        onChange={(e) => setCeilingHeight(e.target.value)}
                        placeholder="ex: 3.2"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-600 focus:outline-none bg-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">Sanitaires / WC</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={bathrooms}
                        onChange={(e) => setBathrooms(e.target.value.replace(/\D/g, ''))}
                        placeholder="ex: 1"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-600 focus:outline-none bg-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 border-t border-slate-200">
                    <label className="flex items-center gap-2 cursor-pointer p-2 rounded-xl bg-white border border-slate-200 text-[11px] font-bold text-slate-700">
                      <input
                        type="checkbox"
                        checked={hasRideau}
                        onChange={(e) => setHasRideau(e.target.checked)}
                        className="rounded text-blue-600"
                      />
                      <span>Rideau métallique sécurisé</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer p-2 rounded-xl bg-white border border-slate-200 text-[11px] font-bold text-slate-700">
                      <input
                        type="checkbox"
                        checked={hasReserve}
                        onChange={(e) => setHasReserve(e.target.checked)}
                        className="rounded text-blue-600"
                      />
                      <span>Arrière-boutique / Réserve</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer p-2 rounded-xl bg-white border border-slate-200 text-[11px] font-bold text-slate-700">
                      <input
                        type="checkbox"
                        checked={hasIndepCounters}
                        onChange={(e) => setHasIndepCounters(e.target.checked)}
                        className="rounded text-blue-600"
                      />
                      <span>Compteurs CIE/SODECI dédiés</span>
                    </label>
                  </div>
                </div>
              )}

              {/* 2. CAS PARKING / BOX : ZÉRO PIÈCE, ZÉRO CHAMBRE, ZÉRO SDB */}
              {isParking && (
                <div className="flex flex-col gap-3 animate-fadeIn">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">Nombre de places de stationnement</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={parkingPlaces}
                        onChange={(e) => setParkingPlaces(e.target.value.replace(/\D/g, ''))}
                        placeholder="ex: 1"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-600 focus:outline-none bg-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">Type d'emplacement</label>
                      <select
                        value={parkingType}
                        onChange={(e) => setParkingType(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-600 focus:outline-none bg-white"
                      >
                        <option value="Box fermé">Box fermé individuel</option>
                        <option value="Place couverte (sous-sol)">Place couverte (sous-sol)</option>
                        <option value="Place extérieure sécurisée">Place extérieure sécurisée</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-slate-200">
                    <label className="flex items-center gap-2 cursor-pointer p-2 rounded-xl bg-white border border-slate-200 text-[11px] font-bold text-slate-700">
                      <input
                        type="checkbox"
                        checked={parkingSecure}
                        onChange={(e) => setParkingSecure(e.target.checked)}
                        className="rounded text-blue-600"
                      />
                      <span>Badge d'accès / Portail automatique</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer p-2 rounded-xl bg-white border border-slate-200 text-[11px] font-bold text-slate-700">
                      <input
                        type="checkbox"
                        checked={true}
                        readOnly
                        className="rounded text-blue-600"
                      />
                      <span>Gardiennage & surveillance 24/7</span>
                    </label>
                  </div>
                </div>
              )}

              {/* 3. CAS BUREAU : BUREAUX, SANITAIRES, FIBRE, CLIM (ZÉRO CHAMBRE) */}
              {isBureau && (
                <div className="flex flex-col gap-3 animate-fadeIn">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">Surface bureaux (m²)</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={surface}
                        onChange={handleSurfaceChange}
                        placeholder="ex: 120"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-600 focus:outline-none bg-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">Nombre de bureaux / postes</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={rooms}
                        onChange={(e) => setRooms(e.target.value.replace(/\D/g, ''))}
                        placeholder="ex: 4"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-600 focus:outline-none bg-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">Sanitaires / Toilettes</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={bathrooms}
                        onChange={(e) => setBathrooms(e.target.value.replace(/\D/g, ''))}
                        placeholder="ex: 2"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-600 focus:outline-none bg-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-slate-200">
                    <label className="flex items-center gap-2 cursor-pointer p-2 rounded-xl bg-white border border-slate-200 text-[11px] font-bold text-slate-700">
                      <input
                        type="checkbox"
                        checked={hasClim}
                        onChange={(e) => setHasClim(e.target.checked)}
                        className="rounded text-blue-600"
                      />
                      <span>Climatisation installée</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer p-2 rounded-xl bg-white border border-slate-200 text-[11px] font-bold text-slate-700">
                      <input
                        type="checkbox"
                        checked={hasFibre}
                        onChange={(e) => setHasFibre(e.target.checked)}
                        className="rounded text-blue-600"
                      />
                      <span>Câblage réseau / Fibre optique</span>
                    </label>
                  </div>
                </div>
              )}

              {/* 4. CAS ENTREPÔT : SURFACE, HAUTEUR, QUAI (ZÉRO CHAMBRE) */}
              {isEntrepot && (
                <div className="flex flex-col gap-3 animate-fadeIn">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">Surface stockage (m²)</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={surface}
                        onChange={handleSurfaceChange}
                        placeholder="ex: 500"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-600 focus:outline-none bg-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">Hauteur sous plafond (m)</label>
                      <input
                        type="text"
                        value={ceilingHeight}
                        onChange={(e) => setCeilingHeight(e.target.value)}
                        placeholder="ex: 7.5"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-600 focus:outline-none bg-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-slate-200">
                    <label className="flex items-center gap-2 cursor-pointer p-2 rounded-xl bg-white border border-slate-200 text-[11px] font-bold text-slate-700">
                      <input
                        type="checkbox"
                        checked={hasHeavyTruckAccess}
                        onChange={(e) => setHasHeavyTruckAccess(e.target.checked)}
                        className="rounded text-blue-600"
                      />
                      <span>Accès semi-remorques & gros porteurs</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer p-2 rounded-xl bg-white border border-slate-200 text-[11px] font-bold text-slate-700">
                      <input
                        type="checkbox"
                        checked={true}
                        readOnly
                        className="rounded text-blue-600"
                      />
                      <span>Zone sécurisée & clôturée</span>
                    </label>
                  </div>
                </div>
              )}

              {/* 5. CAS TERRAIN : SURFACE, ACD, VIABILITÉ (ZÉRO CHAMBRE, ZÉRO SDB) */}
              {isTerrain && (
                <div className="flex flex-col gap-3 animate-fadeIn">
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">Superficie du terrain (m²)</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={surface}
                      onChange={handleSurfaceChange}
                      placeholder="ex: 600"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-600 focus:outline-none bg-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-slate-200">
                    <label className="flex items-center gap-2 cursor-pointer p-2 rounded-xl bg-white border border-slate-200 text-[11px] font-bold text-slate-700">
                      <input
                        type="checkbox"
                        checked={isServiced}
                        onChange={(e) => setIsServiced(e.target.checked)}
                        className="rounded text-blue-600"
                      />
                      <span>Viabilisé CIE / SODECI</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer p-2 rounded-xl bg-white border border-slate-200 text-[11px] font-bold text-slate-700">
                      <input
                        type="checkbox"
                        checked={true}
                        readOnly
                        className="rounded text-blue-600"
                      />
                      <span>Arrêté ACD / Titre foncier approuvé</span>
                    </label>
                  </div>
                </div>
              )}

              {/* 6. CAS RÉSIDENTIEL : APPARTEMENT, MAISON, VILLA, DUPLEX, STUDIO */}
              {!isCommercial && !isParking && !isBureau && !isEntrepot && !isTerrain && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 animate-fadeIn">
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">Surface (m²)</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={surface}
                      onChange={handleSurfaceChange}
                      placeholder="ex: 75"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-600 focus:outline-none bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">Nombre de pièces</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={rooms}
                      onChange={(e) => setRooms(e.target.value.replace(/\D/g, ''))}
                      placeholder="ex: 3"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-600 focus:outline-none bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">Chambres</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={bedrooms}
                      onChange={(e) => setBedrooms(e.target.value.replace(/\D/g, ''))}
                      placeholder="ex: 2"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-600 focus:outline-none bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">Salles d'eau / SDB</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={bathrooms}
                      onChange={(e) => setBathrooms(e.target.value.replace(/\D/g, ''))}
                      placeholder="ex: 1"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-600 focus:outline-none bg-white"
                    />
                  </div>
                </div>
              )}

              <p className="text-[10px] text-slate-500 italic">
                {isCommercial
                  ? "• Local commercial : Les mentions obligatoires pour boutique/magasin sont transmises au contrat de bail professionnel (OHADA AUDCG)."
                  : isParking
                  ? "• Emplacement parking : Bail d'emplacement de véhicule avec conditions d'accès et sécurité."
                  : "• Seules les caractéristiques réelles saisies s'afficheront sur le fil locataire."}
              </p>
            </div>

            {/* SECTION 1: PHOTOS RÉELLES DU LOGEMENT (Explorateur de fichiers local) */}
            <div className="p-4 rounded-2xl bg-blue-50/60 border border-blue-200 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Camera className="w-4 h-4 text-blue-700" />
                  <span className="text-xs font-black text-blue-950">Photos Réelles du Logement *</span>
                </div>
                <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border ${
                  photoFiles.length > 0 ? 'bg-emerald-100 text-emerald-800 border-emerald-300' : 'bg-blue-100 text-blue-800 border-blue-200'
                }`}>
                  {photoFiles.length > 0 ? `✔ ${photoFiles.length} photo(s) sélectionnée(s)` : 'Au moins 1 photo requise'}
                </span>
              </div>

              {/* Input file masqué */}
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handlePhotoFilesSelect}
                className="hidden"
              />

              {/* Zone cliquable d'ouverture de l'explorateur de photos */}
              <div
                onClick={() => photoInputRef.current?.click()}
                className="p-5 border-2 border-dashed border-blue-300 hover:border-blue-500 bg-white hover:bg-blue-50/50 rounded-2xl flex flex-col items-center justify-center gap-2 cursor-pointer transition-all group shadow-sm active:scale-[0.99]"
              >
                <div className="w-11 h-11 rounded-2xl bg-blue-100 text-blue-600 flex items-center justify-center group-hover:scale-110 transition-transform">
                  <Upload className="w-5 h-5" />
                </div>
                <span className="text-xs font-black text-slate-900 text-center">
                  Cliquez ici pour choisir les photos depuis votre appareil
                </span>
                <span className="text-[11px] text-slate-500 text-center font-medium">
                  Galerie photo ou dossiers (JPG, PNG, WEBP) • Salon, Chambres, Cuisine, SDB
                </span>
              </div>

              {/* Aperçu des photos sélectionnées avec bouton de suppression */}
              {photoFiles.length > 0 && (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 pt-2 border-t border-blue-200">
                  {photoFiles.map((p, idx) => (
                    <div key={p.id} className="relative group rounded-xl overflow-hidden aspect-video bg-slate-200 border border-blue-200 shadow-sm">
                      <img src={p.url} alt={`Photo ${idx + 1}`} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemovePhoto(p.id);
                        }}
                        className="absolute top-1 right-1 p-1 rounded-full bg-rose-600 text-white shadow-md hover:bg-rose-700 transition-colors"
                        title="Supprimer cette photo"
                      >
                        <X className="w-3 h-3" />
                      </button>
                      <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/60 text-white text-[9px] font-bold">
                        #{idx + 1}
                      </span>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="rounded-xl border-2 border-dashed border-blue-300 hover:border-blue-500 aspect-video flex flex-col items-center justify-center gap-1 text-blue-600 hover:bg-blue-50/60 bg-white transition-all text-center"
                  >
                    <Plus className="w-4 h-4" />
                    <span className="text-[10px] font-bold">+ Ajouter</span>
                  </button>
                </div>
              )}
            </div>

            {/* SECTION 2: VIDÉO DU LOGEMENT (Optionnelle) */}
            <div className="p-4 rounded-2xl bg-purple-50/60 border border-purple-200 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Film className="w-4 h-4 text-purple-700" />
                  <span className="text-xs font-black text-purple-950">Vidéo de Visite Virtuelle (Optionnelle)</span>
                </div>
                <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border ${
                  videoFile ? 'bg-emerald-100 text-emerald-800 border-emerald-300' : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}>
                  {videoFile ? '✔ Fichier vidéo prêt' : 'Optionnelle'}
                </span>
              </div>

              {/* Input file masqué pour vidéo */}
              <input
                ref={videoInputRef}
                type="file"
                accept="video/*"
                onChange={handleVideoFileSelect}
                className="hidden"
              />

              {videoFile ? (
                <div className="p-3.5 rounded-xl bg-white border border-purple-200 flex items-center justify-between gap-3 shadow-sm">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-purple-600 text-white flex items-center justify-center shrink-0">
                      <Film className="w-5 h-5" />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="text-xs font-black text-slate-900 truncate">{videoFile.name}</span>
                      <span className="text-[11px] text-purple-700 font-bold">{videoFile.size} • Prêt pour la publication</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => videoInputRef.current?.click()}
                      className="px-2.5 py-1 rounded-lg bg-purple-50 text-purple-800 text-[11px] font-bold border border-purple-200 hover:bg-purple-100"
                    >
                      Remplacer
                    </button>
                    <button
                      type="button"
                      onClick={handleRemoveVideo}
                      className="p-1 rounded-lg text-rose-600 hover:bg-rose-50"
                      title="Supprimer la vidéo"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  onClick={() => videoInputRef.current?.click()}
                  className="p-5 border-2 border-dashed border-purple-300 hover:border-purple-500 bg-white hover:bg-purple-50/50 rounded-2xl flex flex-col items-center justify-center gap-2 cursor-pointer transition-all group shadow-sm active:scale-[0.99]"
                >
                  <div className="w-11 h-11 rounded-2xl bg-purple-100 text-purple-600 flex items-center justify-center group-hover:scale-110 transition-transform">
                    <Video className="w-5 h-5" />
                  </div>
                  <span className="text-xs font-black text-slate-900 text-center">
                    Cliquez ici pour choisir la vidéo de visite réelle
                  </span>
                  <span className="text-[11px] text-slate-500 text-center font-medium">
                    Sélection directe depuis votre appareil (MP4, MOV, WEBM)
                  </span>
                </div>
              )}
            </div>

            {/* SECTION 3: MANDAT DE GESTION & MANDANT (Spécifique aux Agences Immobilières) */}
            {isAgency && (
              <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-indigo-700" />
                    <span className="text-xs font-black text-indigo-950">Propriétaire Mandant du Bien *</span>
                  </div>
                  <span className="text-[10px] font-bold text-indigo-700 bg-white px-2 py-0.5 rounded-full border border-indigo-200">
                    Mandat Agence
                  </span>
                </div>

                {mandantsList.length > 0 ? (
                  <>
                    <div className="flex flex-col gap-1.5">
                      <label className="text-[11px] font-bold text-indigo-900">
                        Sélectionner le propriétaire mandant pour ce lot :
                      </label>
                      <select
                        value={selectedMandantId}
                        onChange={(e) => setSelectedMandantId(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-indigo-300 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                      >
                        {mandantsList.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.full_name} {m.phone ? `(${m.phone})` : ''}
                          </option>
                        ))}
                        <option value="new">+ Saisir un nouveau propriétaire mandant...</option>
                      </select>
                    </div>

                    {selectedMandantId === 'new' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-indigo-200 animate-fadeIn">
                        <div>
                          <label className="text-[11px] font-bold text-indigo-900 block mb-1">
                            Nom & Prénoms du mandant *
                          </label>
                          <input
                            type="text"
                            required
                            value={customMandantName}
                            onChange={(e) => setCustomMandantName(e.target.value)}
                            placeholder="Ex: M. Jean Konan"
                            className="w-full px-3 py-2 rounded-xl border border-indigo-300 bg-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-600"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-indigo-900 block mb-1">
                            Téléphone du mandant
                          </label>
                          <input
                            type="tel"
                            value={customMandantPhone}
                            onChange={(e) => setCustomMandantPhone(e.target.value)}
                            placeholder="+225 07 00 00 00 00"
                            className="w-full px-3 py-2 rounded-xl border border-indigo-300 bg-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-600"
                          />
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 animate-fadeIn">
                    <div>
                      <label className="text-[11px] font-bold text-indigo-900 block mb-1">
                        Nom & Prénoms du propriétaire mandant *
                      </label>
                      <input
                        type="text"
                        required
                        value={customMandantName}
                        onChange={(e) => setCustomMandantName(e.target.value)}
                        placeholder="Ex: M. Jean Konan"
                        className="w-full px-3 py-2 rounded-xl border border-indigo-300 bg-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-600"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-indigo-900 block mb-1">
                        Téléphone du propriétaire mandant
                      </label>
                      <input
                        type="tel"
                        value={customMandantPhone}
                        onChange={(e) => setCustomMandantPhone(e.target.value)}
                        placeholder="+225 07 00 00 00 00"
                        className="w-full px-3 py-2 rounded-xl border border-indigo-300 bg-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-600"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Description & Équipements</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Climatisation, chauffe-eau, sécurité 24h/7, parking..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:ring-2 focus:ring-blue-600 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t">
              <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100">
                Annuler
              </button>
              <button 
                type="submit" 
                disabled={loading || !isVerified || isSubscriptionExpired}
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black shadow-lg shadow-blue-600/30 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
              >
                {loading ? (
                  <span className="flex items-center gap-2">
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Publication en cours...</span>
                  </span>
                ) : !isVerified ? (
                  <span>🔒 Validation KYC requise pour publier</span>
                ) : isSubscriptionExpired ? (
                  <span>🔒 Abonnement expiré (Renouvellement requis)</span>
                ) : (
                  <span>Publier le bien</span>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

// 2. Créer un contrat Modal (Integrated with Full LocaTrust Compliance Engine)
export const CreateContractModal: React.FC<{ isOpen: boolean; onClose: () => void; initialData?: any }> = ({ isOpen, onClose, initialData }) => {
  return <LegalContractGeneratorModal isOpen={isOpen} onClose={onClose} initialData={initialData} />;
};

// 3. Confirmer un paiement Modal
export const ConfirmPaymentModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    confetti({ particleCount: 70, spread: 50, origin: { y: 0.6 } });
    alert('Paiement validé avec succès ! La quittance PDF a été envoyée au locataire.');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
      <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200">
        <div className="flex items-center justify-between border-b pb-4 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">Valider un Règlement de Loyer</h3>
              <p className="text-xs text-slate-500">Confirmez la réception des fonds</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">Locataire concerné</label>
            <select className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:ring-2 focus:ring-blue-600 focus:outline-none">
              <option>Candidat Locataire — Appartement 3 pièces Cocody (150 000 FCFA)</option>
              <option>Locataire — Studio Marcory Zone 4 (250 000 FCFA)</option>
              <option>Marc Kouassi — Villa Bingerville (80 000 FCFA)</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Montant Reçu (FCFA)</label>
              <input type="number" defaultValue="150000" className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:ring-2 focus:ring-blue-600 focus:outline-none" />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Moyen de Paiement</label>
              <select className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:ring-2 focus:ring-blue-600 focus:outline-none">
                <option>Orange Money (+225 07...)</option>
                <option>MTN Mobile Money (+225 05...)</option>
                <option>Wave (+225 01...)</option>
                <option>Virement Bancaire (SGBCI)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">Référence Transaction Mobile / IBAN</label>
            <input type="text" placeholder="ex: OM-TXN-99882233" defaultValue="OM-CI-2026-99211" className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:ring-2 focus:ring-blue-600 focus:outline-none" />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t">
            <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100">
              Annuler
            </button>
            <button type="submit" className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg shadow-emerald-600/30">
              Confirmer & Émettre Quittance
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// 4. Envoyer un rappel Modal
export const SendReminderModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    alert('Relance automatique transmise par SMS et WhatsApp au locataire !');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
      <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200">
        <div className="flex items-center justify-between border-b pb-4 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-purple-100 text-purple-700 flex items-center justify-center">
              <Send className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">Envoyer un Rappel de Loyer</h3>
              <p className="text-xs text-slate-500">Relance amiable par SMS et WhatsApp</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">Destinataire</label>
            <select className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:ring-2 focus:ring-blue-600 focus:outline-none">
              <option>Candidat Locataire (+225 05 67 89 45 12)</option>
              <option>Marc Kouassi (+225 07 11 22 33 44)</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">Message de Relance</label>
            <textarea
              rows={4}
              defaultValue="Bonjour M. Candidat Locataire, sauf erreur de notre part, le règlement de votre loyer du mois en cours (150 000 FCFA) est à échéance. Merci d'effectuer votre versement via LocaTrust Mobile Money."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:ring-2 focus:ring-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t">
            <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100">
              Annuler
            </button>
            <button type="submit" className="px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold shadow-lg shadow-purple-600/30">
              Envoyer maintenant (SMS + WhatsApp)
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// 5. Ajouter un compte de paiement Modal
export const AddPaymentAccountModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    alert('Moyen de paiement enregistré avec succès !');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
      <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200">
        <div className="flex items-center justify-between border-b pb-4 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">Ajouter un Compte de Encaissement</h3>
              <p className="text-xs text-slate-500">Orange Money, MTN, Wave ou RIB Bancaire</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">Opérateur / Type</label>
            <select className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:ring-2 focus:ring-blue-600 focus:outline-none">
              <option>Orange Money Côte d'Ivoire</option>
              <option>MTN Mobile Money</option>
              <option>Wave Côte d'Ivoire</option>
              <option>Virement Bancaire (RIB / IBAN)</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">Numéro de Téléphone ou RIB</label>
            <input type="text" required placeholder="+225 07 08 09 10 11" className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:ring-2 focus:ring-blue-600 focus:outline-none" />
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1">Nom du Titulaire du Compte</label>
            <input type="text" required defaultValue="" className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:ring-2 focus:ring-blue-600 focus:outline-none" />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t">
            <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100">
              Annuler
            </button>
            <button type="submit" className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-lg shadow-blue-600/30">
              Activer ce moyen de paiement
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// 6. Support Modal - Formulaire d'envoi de message direct au Support LocaTrust (Sans numéros directs ni coordonnées brutes)
export const SupportModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const { user, profile } = useAuth();
  const [subject, setSubject] = React.useState('');
  const [category, setCategory] = React.useState('Question générale');
  const [message, setMessage] = React.useState('');
  const [isSent, setIsSent] = React.useState(false);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) return;

    const senderId = user?.id || (typeof window !== 'undefined' ? localStorage.getItem('locatrust_last_auth_user_id') : '') || 'usr_client';
    const senderName = profile?.full_name || user?.user_metadata?.full_name || 'Client LocaTrust';
    const senderPhone = profile?.phone || '+225 07 00 00 00 00';
    const senderRole = profile?.account_type || 'locataire';

    // 1. Envoyer comme message réel dans le store de messagerie
    sendChatMessage(senderId, 'usr_support', `[${category} - ${subject.trim()}] ${message.trim()}`);

    // 2. Enregistrer le ticket d'assistance
    const ticketId = `TK-2026-${Math.floor(1000 + Math.random() * 9000)}`;
    const newTicket = {
      id: ticketId,
      sender_id: senderId,
      sender_name: senderName,
      sender_role: senderRole,
      sender_phone: senderPhone,
      sender_email: user?.email || 'client@locatrust.ci',
      subject: subject.trim(),
      message: message.trim(),
      category,
      status: 'en_attente',
      created_at: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
    };

    try {
      const raw = localStorage.getItem('locatrust_support_tickets');
      const list = raw ? JSON.parse(raw) : [];
      localStorage.setItem('locatrust_support_tickets', JSON.stringify([newTicket, ...(Array.isArray(list) ? list : [])]));
      window.dispatchEvent(new CustomEvent('locatrust:support_tickets_updated'));
      window.dispatchEvent(new CustomEvent('locatrust:messages_updated'));
      window.dispatchEvent(new CustomEvent('locatrust:messages-updated'));
    } catch {}

    setIsSent(true);
  };

  const handleResetAndClose = () => {
    setIsSent(false);
    setSubject('');
    setMessage('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
      <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 flex flex-col gap-4">
        
        {isSent ? (
          <div className="py-6 flex flex-col items-center text-center gap-3 animate-fadeIn">
            <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-black text-slate-900">Message envoyé avec succès !</h3>
            <p className="text-xs text-slate-600 max-w-sm leading-relaxed">
              Votre demande a été attribuée à un conseiller LocaTrust dédié (Ticket <strong>TK-{Math.floor(1000 + Math.random() * 9000)}</strong>). Vous recevrez la réponse directement dans votre messagerie dans un délai garanti de moins de 2 heures.
            </p>
            <button
              onClick={handleResetAndClose}
              className="mt-3 px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-md shadow-blue-600/30 transition-all active:scale-95"
            >
              Compris, fermer
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                  <MessageSquare className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">Assistance Client LocaTrust 7j/7</h3>
                  <p className="text-xs text-slate-500">Transmettez votre message directement à nos conseillers certifiés.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleResetAndClose}
                className="p-1 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col gap-3.5 text-left">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Objet de votre demande <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Ex: Précision sur ma quittance, question sur mon bail..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-600"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Catégorie
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="Paiement & Quittances">Paiement & Quittances de loyer</option>
                  <option value="Contrat de bail">Contrat de bail & Signatures</option>
                  <option value="Caution & Séquestre">Caution & Séquestre bancaire</option>
                  <option value="Maintenance">Maintenance & Réparations</option>
                  <option value="Question générale">Autre demande</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Votre Message <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Expliquez en détail votre besoin afin que nous puissions vous répondre au mieux..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none leading-relaxed"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleResetAndClose}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-xs shadow-md shadow-blue-600/30 transition-all active:scale-95 flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Envoyer mon message</span>
                </button>
              </div>
            </form>
          </>
        )}

      </div>
    </div>
  );
};
