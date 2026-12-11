import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  FileText,
  AlertTriangle,
  ShieldCheck,
  CheckCircle2,
  Scale,
  Sparkles,
  Download,
  X,
  QrCode,
  Send,
  Building2,
  Check,
  AlertCircle,
  HelpCircle,
  Eye,
  Lock,
  UserCheck,
  Trash2,
  PenTool,
  MapPin,
  Mic,
  MicOff,
  Bell,
  ExternalLink,
  Info,
  CheckCircle
} from 'lucide-react';
import { formatFCFA, generateUniqueContractNumber } from '@/lib/utils';
import { parseDateSafe, resolveContractDueDay } from '@/lib/payments/rentScheduleEngine';
import { getLocaTrustVerificationQR } from '@/lib/qrCode';
import { LOCATRUST_QR_CODE_DATA_URL, LOCATRUST_QR_CODE_URL } from '@/lib/qrCodeData';
import { Logo } from '@/components/common/Logo';
import { generateOfficialContractPdf } from '@/lib/contractPdfGenerator';
import { SignatureModal } from '@/components/common/SignatureModal';
import { persistOwnerSignature, persistTenantSignature, getStoredOwnerSignature, resolveBestPartyCni, isProvisionalOrPlaceholderCni } from '@/lib/contractPartyResolver';
import {
  runLegalAnalysisEngine,
  IVORIAN_CITIES,
  AnalyzedClauseItem,
  cleanClauseLine,
  LeaseType,
  reorganizeAndReformulateClauses,
  cleanDictationRepetitions,
  ReorganizationResult
} from '@/lib/legalAnalysisEngine';
import {
  notifyWaitingListCandidatesOnLeaseFinalized,
  pushGlobalNotification,
  WaitingListCandidateNotification
} from '@/lib/waitingListNotifications';
import {
  getStoredMessages,
  saveStoredMessages,
  ChatMessage,
  ChatContractAttachment,
  sendContractToTenant
} from '@/lib/messagingStore';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/context/AuthContext';
import { broadcastLiveEvent } from '@/lib/supabaseRealtime';
import {
  normalizeLeaseType,
  validateDepositRule,
  formatOfficialDepositClause,
  DepositConfigMode,
  NormalizedLeaseType,
  getLeaseTypeLabel
} from '@/lib/leaseCautionManager';

interface LegalContractGeneratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  isAgency?: boolean;
  startAtStep?: 'form' | 'verification' | 'preview' | 'transmission';
  initialData?: {
    id?: string;
    contractNumber?: string;
    startAtStep?: 'form' | 'verification' | 'preview' | 'transmission';
    tenantId?: string;
    tenantEmail?: string;
    tenantAddress?: string;
    ownerId?: string;
    ownerName?: string;
    ownerPhone?: string;
    ownerEmail?: string;
    ownerAddress?: string;
    ownerCni?: string;
    tenantName?: string;
    tenantPhone?: string;
    tenantCni?: string;
    propertyId?: string;
    propertyTitle?: string;
    propertyAddress?: string;
    propertySurface?: number;
    propertyRooms?: number;
    propertyBedrooms?: number;
    propertyBathrooms?: number;
    propertyEquipments?: string[];
    propertyPhotos?: string[];
    propertyDescription?: string;
    rentAmount?: number;
    cautionAmount?: number;
    chargesAmount?: number;
    propertyCity?: string;
    propertyCommune?: string;
    durationMonths?: number;
    startDate?: string;
    leaseType?: LeaseType;
    usageDestination?: 'habitation' | 'professionnel';
    authorizedActivity?: string;
    propertyType?: string;
    ownerDestinationAuthorized?: boolean;
    dueDay?: number;
    paymentFrequency?: 'mensuel' | 'trimestriel';
    mandantName?: string;
    declaredEquipments?: string;
    ownerSignatureUrl?: string | null;
    tenantSignatureUrl?: string | null;
  };
  onContractFinalized?: (contractData: {
    contractNumber: string;
    tenantName: string;
    propertyTitle: string;
    durationMonths?: number;
    startDate?: string;
    declaredEquipments?: string;
  }) => void;
  onContractTransmitted?: (contractData: {
    contractNumber: string;
    tenantName: string;
    propertyTitle: string;
    durationMonths?: number;
    startDate?: string;
    declaredEquipments?: string;
  }) => void;
}

export interface AnalyzedClause {
  id: string;
  source: 'proprietaire' | 'locataire' | 'logement';
  originalText: string;
  status: 'compatible' | 'clarification' | 'incompatible';
  legalReference?: string;
  explanation: string;
}

export const LegalContractGeneratorModal: React.FC<LegalContractGeneratorModalProps> = ({
  isOpen,
  onClose,
  isAgency = false,
  startAtStep,
  initialData,
  onContractFinalized,
  onContractTransmitted
}) => {
  const { user, profile } = useAuth();

  useEffect(() => {
    if (isOpen && typeof document !== 'undefined') {
      document.body.style.overflow = 'hidden';
    }
    return () => {
      if (typeof document !== 'undefined') {
        document.body.style.overflow = 'unset';
      }
    };
  }, [isOpen]);

  // Parties & Property
  const [tenantName, setTenantName] = useState<string>(initialData?.tenantName || "");
  const [tenantPhone, setTenantPhone] = useState<string>(initialData?.tenantPhone || '');
  const [tenantCni, setTenantCni] = useState<string>(initialData?.tenantCni || '');
  const [tenantEmail, setTenantEmail] = useState<string>(initialData?.tenantEmail || '');
  const [tenantAddress, setTenantAddress] = useState<string>(
    initialData?.tenantAddress || 'Abidjan - Côte d\'Ivoire'
  );

  const [ownerName, setOwnerName] = useState<string>(
    initialData?.ownerName || profile?.full_name || user?.user_metadata?.full_name || (isAgency ? 'Agence Immobilière Agréée' : 'Propriétaire Bailleur')
  );
  const [ownerPhone, setOwnerPhone] = useState<string>(
    initialData?.ownerPhone || profile?.phone || user?.user_metadata?.phone || (typeof window !== 'undefined' ? localStorage.getItem('locatrust_user_phone') : null) || '+225 07 00 00 00 00'
  );
  const [ownerEmail, setOwnerEmail] = useState<string>(
    initialData?.ownerEmail || user?.email || (profile as any)?.email || 'contact@locatrust.ci'
  );
  const formatCleanPartyAddress = (rawAddr?: string | null, commune?: string | null, city?: string | null): string => {
    const abidjanCommunes = ['cocody', 'plateau', 'marcory', 'treichville', 'koumassi', 'port-bouët', 'port-bouet', 'yopougon', 'abobo', 'adjamé', 'adjame', 'attécoubé', 'attecoube', 'bingerville', 'songon', 'anyama'];
    let candidate = (rawAddr || '').trim();
    if (candidate) {
      const parts = candidate.split(',').map((p) => p.trim()).filter(Boolean);
      if (parts.length === 2 && parts[1].toLowerCase() === 'abidjan' && !abidjanCommunes.includes(parts[0].toLowerCase())) {
        return parts[0];
      }
      if (parts.length === 2 && parts[0].toLowerCase() === parts[1].toLowerCase()) {
        return parts[0];
      }
      return candidate;
    }
    const cleanCommune = (commune || '').trim();
    const cleanCity = (city || '').trim();
    if (cleanCommune && cleanCity) {
      if (cleanCommune.toLowerCase() === cleanCity.toLowerCase()) return cleanCommune;
      if (cleanCity.toLowerCase() === 'abidjan' && !abidjanCommunes.includes(cleanCommune.toLowerCase())) {
        return cleanCommune;
      }
      return `${cleanCommune}, ${cleanCity}`;
    }
    return cleanCommune || cleanCity || 'Côte d\'Ivoire';
  };

  const [ownerAddress, setOwnerAddress] = useState<string>(() =>
    formatCleanPartyAddress(
      initialData?.ownerAddress || (profile as any)?.address || (typeof window !== 'undefined' ? localStorage.getItem('locatrust_user_address') : null),
      profile?.commune,
      profile?.city
    )
  );
  const [ownerCni, setOwnerCni] = useState<string>(() =>
    resolveBestPartyCni(
      [
        profile?.cni_number,
        (profile as any)?.rccm_number,
        user?.user_metadata?.cni_number,
        typeof window !== 'undefined' ? localStorage.getItem('locatrust_user_cni') : null,
        initialData?.ownerCni
      ],
      'owner'
    )
  );
  const [mandantName, setMandantName] = useState<string>(initialData?.mandantName || '');

  const [propertyTitle, setPropertyTitle] = useState<string>(initialData?.propertyTitle || 'Appartement 3 pièces');

  // Ville et Commune (Côte d'Ivoire - Section 15 du cahier des charges)
  const [propertyCity, setPropertyCity] = useState<string>(initialData?.propertyCity || 'Abidjan');
  const [propertyCommune, setPropertyCommune] = useState<string>(initialData?.propertyCommune || 'Cocody');
  const [propertyStreet, setPropertyStreet] = useState<string>('');

  // Adresse complète calculée dynamiquement
  const computedAddress = useMemo(() => {
    const parts: string[] = [];
    if (propertyStreet.trim()) parts.push(propertyStreet.trim());
    if (propertyCommune.trim()) parts.push(propertyCommune.trim());
    if (propertyCity.trim()) parts.push(propertyCity.trim());
    if (parts.length === 0) return 'Côte d\'Ivoire';
    return parts.join(', ') + ' - Côte d\'Ivoire';
  }, [propertyStreet, propertyCommune, propertyCity]);

  const [propertyAddress, setPropertyAddress] = useState<string>(
    initialData?.propertyAddress || computedAddress
  );

  useEffect(() => {
    if (propertyStreet.trim()) {
      setPropertyAddress(computedAddress);
    } else if (initialData?.propertyAddress) {
      setPropertyAddress(initialData.propertyAddress);
    } else if (computedAddress && computedAddress !== 'Côte d\'Ivoire') {
      setPropertyAddress(computedAddress);
    }
  }, [computedAddress, initialData?.propertyAddress, propertyStreet]);

  const [propertyDestination, setPropertyDestination] = useState<string>(
    initialData?.usageDestination === 'professionnel'
      ? (initialData.authorizedActivity ? `Usage Professionnel - ${initialData.authorizedActivity}` : 'Usage Professionnel / Commercial (OHADA AUDCG)')
      : 'Habitation Principale'
  );

  // Financials
  const [rent, setRent] = useState<number>(initialData?.rentAmount || 150000);
  const [advanceMonths, setAdvanceMonths] = useState<number>(2);
  const [cautionMonths, setCautionMonths] = useState<number>(() => {
    const isPro = initialData?.leaseType === 'professionnel' || initialData?.usageDestination === 'professionnel';
    return isPro ? 3 : 2;
  });
  const [depositMode, setDepositMode] = useState<DepositConfigMode>('MONTHS');
  const [customDepositAmount, setCustomDepositAmount] = useState<number>(() => {
    if (initialData?.cautionAmount) return initialData.cautionAmount;
    const baseRent = initialData?.rentAmount || 150000;
    const isPro = initialData?.leaseType === 'professionnel' || initialData?.usageDestination === 'professionnel';
    return isPro ? baseRent * 3 : baseRent * 2;
  });
  const [chargesAmount, setChargesAmount] = useState<number>(
    initialData?.chargesAmount ?? (initialData as any)?.charges ?? 0
  );
  const [dueDay, setDueDay] = useState<number>(() => {
    if (typeof initialData?.dueDay === 'number' && initialData.dueDay >= 1 && initialData.dueDay <= 31) {
      return initialData.dueDay;
    }
    const d = parseDateSafe(initialData?.startDate || new Date());
    return d.getDate() || 7;
  });
  const [cautionPaidAmount, setCautionPaidAmount] = useState<number>(initialData?.cautionAmount || 300000);
  const [cautionReceiptNumber, setCautionReceiptNumber] = useState<string>('DEP-2026-CI-00984');
  const [contractNumber] = useState<string>(() => initialData?.contractNumber || generateUniqueContractNumber());
  const [leaseType, setLeaseType] = useState<LeaseType>(
    initialData?.leaseType || initialData?.usageDestination || 'habitation'
  );

  const effectiveCautionAmount = depositMode === 'MONTHS' ? Math.round(rent * cautionMonths) : customDepositAmount;
  const effectiveCautionMonths = rent > 0 ? Number((effectiveCautionAmount / rent).toFixed(2)) : cautionMonths;
  const normalizedLegalLeaseType: NormalizedLeaseType = leaseType === 'professionnel' ? 'PROFESSIONAL' : 'RESIDENTIAL';

  const depositValidation = validateDepositRule({
    leaseType: normalizedLegalLeaseType,
    monthlyRent: rent,
    depositAmount: effectiveCautionAmount,
    depositMonths: effectiveCautionMonths,
    configMode: depositMode
  });
  const [propertyType, setPropertyType] = useState<string>(initialData?.propertyType || '');
  const [authorizedActivity, setAuthorizedActivity] = useState<string>(initialData?.authorizedActivity || '');
  const [ownerDestinationAuthorized, setOwnerDestinationAuthorized] = useState<boolean>(
    initialData?.ownerDestinationAuthorized ?? true
  );
  const [fiscalStatus, setFiscalStatus] = useState<'non_enregistre' | 'en_cours' | 'enregistre'>('en_cours');
  const [startDate, setStartDate] = useState<string>(initialData?.startDate || new Date().toISOString().split('T')[0]);
  const [durationInput, setDurationInput] = useState<string>(
    initialData?.durationMonths ? String(initialData.durationMonths) : ''
  );
  const durationMonths = durationInput.trim() ? Math.max(1, Number(durationInput.trim()) || 0) : 0;

  // Équipements déclarés saisis par le propriétaire ou l'agence à la création du contrat
  const [declaredEquipments, setDeclaredEquipments] = useState<string>(
    initialData?.declaredEquipments || ''
  );

  // Real Property Characteristics published by Landlord (Loi 2019-576 & bail certifié)
  const [propertySurface, setPropertySurface] = useState<number | undefined>(initialData?.propertySurface);
  const [propertyRooms, setPropertyRooms] = useState<number | undefined>(initialData?.propertyRooms);
  const [propertyBedrooms, setPropertyBedrooms] = useState<number | undefined>(initialData?.propertyBedrooms);
  const [propertyBathrooms, setPropertyBathrooms] = useState<number | undefined>(initialData?.propertyBathrooms);
  const [propertyEquipments, setPropertyEquipments] = useState<string[]>(initialData?.propertyEquipments || []);
  const [propertyPhotos, setPropertyPhotos] = useState<string[]>(initialData?.propertyPhotos || []);
  const [propertyDescription, setPropertyDescription] = useState<string>(initialData?.propertyDescription || '');

  // Notifications des candidats en liste d'attente
  const [notifiedCandidates, setNotifiedCandidates] = useState<WaitingListCandidateNotification[]>([]);
  // Zoom QR Code modal
  const [showQrZoomModal, setShowQrZoomModal] = useState<boolean>(false);

  const prevIsOpenRef = React.useRef(false);

  React.useEffect(() => {
    const isOpeningNow = isOpen && !prevIsOpenRef.current;
    prevIsOpenRef.current = isOpen;

    if (isOpeningNow) {
      const stepToStart = startAtStep || initialData?.startAtStep || 'form';
      setCurrentStep(stepToStart);
      if (initialData?.tenantName) {
        setAccompanyingMessage(
          `Bonjour ${initialData.tenantName}, voici le contrat de bail d'habitation certifié conforme Loi n° 2019-576 pour « ${initialData.propertyTitle || 'le logement'} ».\nJ'y ai apposé ma signature électronique certifiée. Merci de bien vouloir le relire et y apposer votre signature manuscrite pour finaliser la location.`
        );
      }

      if (initialData) {
        if (initialData.tenantName) setTenantName(initialData.tenantName);
        if (initialData.tenantPhone) setTenantPhone(initialData.tenantPhone);
        setTenantCni(resolveBestPartyCni([initialData.tenantCni], 'tenant'));
        if (initialData.tenantEmail) setTenantEmail(initialData.tenantEmail);
        if (initialData.tenantAddress) setTenantAddress(initialData.tenantAddress);
        if (initialData.ownerName) setOwnerName(initialData.ownerName);
        else if (profile?.full_name) setOwnerName(profile.full_name);

        if (initialData.ownerPhone) setOwnerPhone(initialData.ownerPhone);
        else if (profile?.phone) setOwnerPhone(profile.phone);

        if (initialData.ownerEmail) setOwnerEmail(initialData.ownerEmail);
        else if (user?.email || (profile as any)?.email) setOwnerEmail(user?.email || (profile as any)?.email);

        setOwnerAddress(
          formatCleanPartyAddress(
            initialData.ownerAddress || (profile as any)?.address || (typeof window !== 'undefined' ? localStorage.getItem('locatrust_user_address') : null),
            profile?.commune,
            profile?.city
          )
        );

        setOwnerCni(
          resolveBestPartyCni(
            [
              profile?.cni_number,
              (profile as any)?.rccm_number,
              user?.user_metadata?.cni_number,
              typeof window !== 'undefined' ? localStorage.getItem('locatrust_user_cni') : null,
              initialData.ownerCni
            ],
            'owner'
          )
        );

        // Récupérer les informations complètes du locataire depuis la table profiles si disponible
        if (initialData.tenantId) {
          supabase
            .from('profiles')
            .select('full_name, phone, email, cni_number, address')
            .eq('id', initialData.tenantId)
            .maybeSingle()
            .then(({ data: tProf }) => {
              if (tProf) {
                if (tProf.full_name) setTenantName(tProf.full_name);
                if (tProf.phone) setTenantPhone(tProf.phone);
                if (tProf.email) setTenantEmail(tProf.email);
                setTenantCni((prev) => resolveBestPartyCni([tProf.cni_number, prev, initialData.tenantCni], 'tenant'));
                if (tProf.address) setTenantAddress(tProf.address);
              }
            });
        }

        if (initialData.propertyTitle) setPropertyTitle(initialData.propertyTitle);
        if (initialData.propertyCity) setPropertyCity(initialData.propertyCity);
        if (initialData.propertyCommune) setPropertyCommune(initialData.propertyCommune);
        if (initialData.propertyAddress) setPropertyAddress(initialData.propertyAddress);
        if (typeof initialData.rentAmount === 'number') setRent(initialData.rentAmount);
        if (typeof initialData.cautionAmount === 'number') setCautionPaidAmount(initialData.cautionAmount);
        if (typeof initialData.dueDay === 'number' && initialData.dueDay >= 1 && initialData.dueDay <= 31) {
          setDueDay(initialData.dueDay);
        } else {
          const parsedS = parseDateSafe(initialData.startDate || new Date());
          setDueDay(parsedS.getDate() || 7);
        }
        if (typeof initialData.chargesAmount === 'number') setChargesAmount(initialData.chargesAmount);
        if (typeof initialData.durationMonths === 'number' && initialData.durationMonths > 0) {
          setDurationInput(String(initialData.durationMonths));
        } else {
          setDurationInput('');
        }
        setDeclaredEquipments(initialData.declaredEquipments || '');
        if (initialData.startDate) setStartDate(initialData.startDate);
        if (initialData.leaseType || initialData.usageDestination) {
          setLeaseType(initialData.leaseType || initialData.usageDestination || 'habitation');
        }
        if (initialData.propertyType) setPropertyType(initialData.propertyType);
        if (initialData.authorizedActivity) setAuthorizedActivity(initialData.authorizedActivity);
        if (typeof initialData.ownerDestinationAuthorized === 'boolean') {
          setOwnerDestinationAuthorized(initialData.ownerDestinationAuthorized);
        }
        if (initialData.usageDestination === 'professionnel') {
          setPropertyDestination(
            initialData.authorizedActivity
              ? `Usage Professionnel - ${initialData.authorizedActivity}`
              : 'Usage Professionnel / Commercial (OHADA AUDCG)'
          );
        }

        // Récupération des informations réelles du bien publiées par le bailleur
        let publishedProp: any = null;
        if (typeof window !== 'undefined') {
          try {
            const rawProps = localStorage.getItem('locatrust_properties');
            if (rawProps) {
              const list = JSON.parse(rawProps);
              if (Array.isArray(list)) {
                if (initialData.propertyId) {
                  publishedProp = list.find((p: any) => p.id === initialData.propertyId);
                }
                if (!publishedProp && initialData.propertyTitle) {
                  publishedProp = list.find(
                    (p: any) => p.title?.trim().toLowerCase() === initialData.propertyTitle?.trim().toLowerCase()
                  );
                }
              }
            }
          } catch (e) {
            console.warn('Erreur lecture locatrust_properties:', e);
          }
        }

        // Si non trouvé dans le cache local, charger directement depuis Supabase
        if (!publishedProp && initialData.propertyId) {
          try {
            supabase
              .from('properties')
              .select('*')
              .eq('id', initialData.propertyId)
              .maybeSingle()
              .then(({ data }) => {
                if (data) {
                  if (typeof initialData.propertySurface !== 'number' && typeof data.surface === 'number') setPropertySurface(data.surface);
                  if (typeof initialData.propertyRooms !== 'number' && typeof data.rooms === 'number') setPropertyRooms(data.rooms);
                  if (typeof initialData.propertyBedrooms !== 'number' && typeof data.bedrooms === 'number') setPropertyBedrooms(data.bedrooms);
                  if (typeof initialData.propertyBathrooms !== 'number' && typeof data.bathrooms === 'number') setPropertyBathrooms(data.bathrooms);
                  if (!initialData.propertyEquipments && Array.isArray(data.equipments)) setPropertyEquipments(data.equipments);
                  if (!initialData.propertyPhotos && Array.isArray(data.photos)) setPropertyPhotos(data.photos);
                  if (!initialData.propertyDescription && data.description) setPropertyDescription(data.description);
                  if (typeof initialData.chargesAmount !== 'number' && typeof data.charges === 'number') setChargesAmount(data.charges);
                  if (!initialData.propertyCity && data.city) setPropertyCity(data.city);
                  if (!initialData.propertyCommune && data.commune) setPropertyCommune(data.commune);
                  if (!initialData.propertyAddress && data.address) setPropertyAddress(data.address);
                }
              });
          } catch {}
        }

        const resSurface = initialData.propertySurface ?? publishedProp?.surface;
        const resRooms = initialData.propertyRooms ?? publishedProp?.rooms;
        const resBedrooms = initialData.propertyBedrooms ?? publishedProp?.bedrooms;
        const resBathrooms = initialData.propertyBathrooms ?? publishedProp?.bathrooms;
        const resEquipments = initialData.propertyEquipments ?? publishedProp?.equipments ?? [];
        const resPhotos = initialData.propertyPhotos ?? publishedProp?.photos ?? [];
        const resDesc = initialData.propertyDescription ?? publishedProp?.description ?? '';

        if (resSurface !== undefined) setPropertySurface(resSurface);
        if (resRooms !== undefined) setPropertyRooms(resRooms);
        if (resBedrooms !== undefined) setPropertyBedrooms(resBedrooms);
        if (resBathrooms !== undefined) setPropertyBathrooms(resBathrooms);
        setPropertyEquipments(resEquipments);
        setPropertyPhotos(resPhotos);
        setPropertyDescription(resDesc);
      }
    }
  }, [isOpen, initialData]);

  // Conditions Particulières Saisies (Sections 1, 3, 4 du Cahier des Charges)
  // Strictement initialisées vides ou avec les données réelles saisies (aucune clause fictive pré-enregistrée)
  const [ownerCustomConditions, setOwnerCustomConditions] = useState<string>(
    initialData?.ownerCustomConditions || (initialData as any)?.owner_custom_conditions || ''
  );
  const [tenantCustomRequests, setTenantCustomRequests] = useState<string>(
    initialData?.tenantCustomRequests || (initialData as any)?.tenant_custom_requests || ''
  );
  const [propertySpecificRules, setPropertySpecificRules] = useState<string>(
    initialData?.propertySpecificRules || (initialData as any)?.property_specific_rules || ''
  );

  // Workflow steps: 'form' -> 'verification' -> 'preview' -> 'transmission' -> 'success'
  const [currentStep, setCurrentStep] = useState<'form' | 'verification' | 'preview' | 'transmission' | 'success'>(
    startAtStep || initialData?.startAtStep || 'form'
  );
  const [isTransmitting, setIsTransmitting] = useState<boolean>(false);
  const [accompanyingMessage, setAccompanyingMessage] = useState<string>(
    `Bonjour, voici votre contrat de bail d'habitation certifié conforme Loi n° 2019-576. J'y ai apposé ma signature manuscrite électronique certifiée. Merci de bien vouloir le relire et y apposer votre signature pour finaliser la location.`
  );

  // Real Handwritten Signature States (LocaTrust Legal Digital Signatures)
  // Chaque nouveau contrat exige obligatoirement une nouvelle signature apposée sur ce document précis (aucune réutilisation automatique)
  const [ownerSignatureUrl, setOwnerSignatureUrl] = useState<string | null>(null);
  const [tenantSignatureUrl, setTenantSignatureUrl] = useState<string | null>(null);
  const [activeSigningParty, setActiveSigningParty] = useState<'proprietaire' | 'locataire' | null>(null);

  // Synchronisation dynamique de l'étape à l'ouverture initiale du modal (sans pré-remplir d'ancienne signature)
  const isFirstOpenRef = React.useRef(false);
  React.useEffect(() => {
    if (isOpen && !isFirstOpenRef.current) {
      isFirstOpenRef.current = true;
      const targetStep = startAtStep || initialData?.startAtStep;
      if (targetStep) {
        setCurrentStep(targetStep);
      }
      setOwnerSignatureUrl((initialData as any)?.contractFinalized ? (initialData?.ownerSignatureUrl || null) : null);
      setTenantSignatureUrl((initialData as any)?.tenantSigned ? (initialData?.tenantSignatureUrl || null) : null);
    } else if (!isOpen) {
      isFirstOpenRef.current = false;
    }
  }, [isOpen, startAtStep]);

  // Inline Clause Editing State
  const [editingClauseId, setEditingClauseId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState<string>('');

  // Voice Input (Saisie Vocale / Microphone Continue, Isolée par Zone et Réactive)
  const [listeningField, setListeningField] = useState<'owner' | 'tenant' | 'property' | null>(null);
  const [interimTranscript, setInterimTranscript] = useState<string>('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recognitionRef = React.useRef<any>(null);
  const activeVoiceFieldRef = React.useRef<'owner' | 'tenant' | 'property' | null>(null);
  const pendingInterimRef = React.useRef<string>('');
  const voiceSessionIdRef = React.useRef<number>(0);

  // Reorganization & Legal Reformulation State (Loi 2019-576 & OHADA)
  const [reorganizationReport, setReorganizationReport] = useState<ReorganizationResult | null>(null);
  const [originalClausesBackup, setOriginalClausesBackup] = useState<{
    owner: string;
    tenant: string;
    property: string;
  } | null>(null);
  const [isReorganizing, setIsReorganizing] = useState<boolean>(false);

  const commitTextToField = React.useCallback(
    (field: 'owner' | 'tenant' | 'property', textToAppend: string) => {
      let clean = cleanDictationRepetitions(textToAppend.trim());
      if (!clean) return;

      // Nettoyer les répétitions immédiates de mots bégayés (ex: "le le" -> "le")
      clean = clean.replace(/\b([a-zA-ZÀ-ÿ]{2,})\s+\1\b/gi, '$1');
      // Nettoyer les pointillés excessifs
      clean = clean.replace(/\.{2,}/g, '.');

      const appendSmart = (prevText: string) => {
        if (!prevText || !prevText.trim()) return clean;
        const prevTrim = prevText.trim();

        // Éviter de réinsérer deux fois la même phrase exactement à la fin
        if (prevTrim.endsWith(clean)) return prevTrim;

        // Si la fin du texte précédent ne se termine pas par une ponctuation finale (. ! ? :)
        // cela signifie que l'utilisateur a juste marqué une pause dans sa phrase : on concatène avec un espace
        const endsWithSentenceTerminator = /[.!?:]$/.test(prevTrim);
        if (!endsWithSentenceTerminator) {
          const prevWords = prevTrim.split(/\s+/);
          const nextWords = clean.split(/\s+/);
          if (
            prevWords.length > 0 &&
            nextWords.length > 0 &&
            prevWords[prevWords.length - 1].toLowerCase() === nextWords[0].toLowerCase()
          ) {
            return `${prevTrim} ${nextWords.slice(1).join(' ')}`;
          }
          return `${prevTrim} ${clean}`;
        }

        // Si le texte précédent s'est bien terminé par un point, commencer une nouvelle ligne / règle
        return `${prevTrim}\n${clean}`;
      };

      if (field === 'owner') {
        setOwnerCustomConditions((prev) => appendSmart(prev));
      } else if (field === 'tenant') {
        setTenantCustomRequests((prev) => appendSmart(prev));
      } else if (field === 'property') {
        setPropertySpecificRules((prev) => appendSmart(prev));
      }
    },
    []
  );

  const stopActiveVoiceInput = React.useCallback(() => {
    // Invalider immédiatement toute session vocale en cours pour empêcher tout onresult/onend tardif (zéro fuite ou doublon)
    voiceSessionIdRef.current += 1;

    // 1. Commiter immédiatement le texte en cours s'il n'avait pas encore reçu isFinal
    const fieldToCommit = activeVoiceFieldRef.current;
    const interimToCommit = pendingInterimRef.current.trim();
    activeVoiceFieldRef.current = null;
    pendingInterimRef.current = '';

    if (fieldToCommit && interimToCommit) {
      commitTextToField(fieldToCommit, interimToCommit);
    }

    if (recognitionRef.current) {
      const oldRecognition = recognitionRef.current;
      recognitionRef.current = null;
      try {
        oldRecognition.onstart = null;
        oldRecognition.onresult = null;
        oldRecognition.onerror = null;
        oldRecognition.onend = null;
        if (typeof oldRecognition.stop === 'function') {
          oldRecognition.stop();
        }
      } catch (e) {
        // ignore
      }
    }

    setListeningField(null);
    setInterimTranscript('');
  }, [commitTextToField]);

  useEffect(() => {
    return () => {
      stopActiveVoiceInput();
    };
  }, [stopActiveVoiceInput]);

  const handleToggleVoiceInput = (field: 'owner' | 'tenant' | 'property') => {
    if (typeof window === 'undefined') return;
    setVoiceError(null);

    // Si on clique sur le même champ déjà en écoute : arrêt et validation
    if (listeningField === field) {
      stopActiveVoiceInput();
      return;
    }

    // Arrêt propre et isolation complète de toute reconnaissance active préalable
    stopActiveVoiceInput();

    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setVoiceError("La dictée vocale n'est pas prise en charge par ce navigateur. Utilisez Chrome ou Edge, ou saisissez directement au clavier.");
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      const sessionId = ++voiceSessionIdRef.current;
      recognitionRef.current = recognition;
      activeVoiceFieldRef.current = field;
      pendingInterimRef.current = '';

      recognition.lang = 'fr-FR';
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        if (voiceSessionIdRef.current !== sessionId || recognitionRef.current !== recognition) return;
        setListeningField(field);
        setInterimTranscript('');
      };

      recognition.onresult = (event: any) => {
        if (voiceSessionIdRef.current !== sessionId || recognitionRef.current !== recognition) return;
        let interim = '';
        let finalChunk = '';

        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const res = event.results[i];
          if (res.isFinal) {
            finalChunk += res[0].transcript;
          } else {
            interim += res[0].transcript;
          }
        }

        if (interim) {
          pendingInterimRef.current = interim;
          setInterimTranscript(interim);
        }

        if (finalChunk && finalChunk.trim()) {
          const spokenText = finalChunk.trim();
          pendingInterimRef.current = '';
          setInterimTranscript('');
          commitTextToField(field, spokenText);
        }
      };

      recognition.onerror = (event: any) => {
        if (voiceSessionIdRef.current !== sessionId || recognitionRef.current !== recognition) return;
        if (event.error === 'aborted' || event.error === 'no-speech') {
          return;
        }
        console.warn('Speech recognition warning:', event.error);
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setVoiceError("L'accès au microphone a été refusé. Autorisez le micro dans la barre d'adresse de votre navigateur puis réessayez.");
        } else if (event.error === 'audio-capture') {
          setVoiceError("Aucun microphone disponible sur cet appareil.");
        } else {
          setVoiceError("La dictée vocale a été interrompue. Cliquez de nouveau sur le micro pour reprendre.");
        }
        stopActiveVoiceInput();
      };

      recognition.onend = () => {
        // Ignorer strictement tout onend provenant d'une ancienne session déjà fermée ou remplacée
        if (voiceSessionIdRef.current !== sessionId || recognitionRef.current !== recognition) return;
        const remainingInterim = pendingInterimRef.current.trim();
        activeVoiceFieldRef.current = null;
        pendingInterimRef.current = '';
        recognitionRef.current = null;
        if (remainingInterim) {
          commitTextToField(field, remainingInterim);
        }
        setListeningField(null);
        setInterimTranscript('');
      };

      recognition.start();
    } catch (err) {
      console.error('Speech recognition error:', err);
      setVoiceError("Impossible de démarrer le microphone pour cette zone.");
      stopActiveVoiceInput();
    }
  };

  // Helper pour insérer rapidement des phrases types parlées (ex: démonstration de dictée)
  const handleInsertDictationSample = (field: 'owner' | 'tenant' | 'property', sampleText: string) => {
    commitTextToField(field, sampleText);
    stopActiveVoiceInput();
  };

  // --------------------------------------------------------------------------
  // ANALYSE, CLASSEMENT ET REFORMULATION JURIDIQUE PAR IA (LOI 2019-576 & OHADA)
  // --------------------------------------------------------------------------
  const handleRunClauseReorganization = () => {
    const rawTotal = `${ownerCustomConditions} ${tenantCustomRequests} ${propertySpecificRules}`.trim();
    if (!rawTotal) {
      alert("Veuillez d'abord saisir ou dicter vos clauses particulières avant de lancer l'analyse.");
      return;
    }

    setIsReorganizing(true);

    // Sauvegarde initiale pour permettre l'annulation si souhaité
    if (!originalClausesBackup) {
      setOriginalClausesBackup({
        owner: ownerCustomConditions,
        tenant: tenantCustomRequests,
        property: propertySpecificRules
      });
    }

    try {
      const result = reorganizeAndReformulateClauses({
        ownerText: ownerCustomConditions,
        tenantText: tenantCustomRequests,
        propertyText: propertySpecificRules,
        leaseType
      });

      if (!result.allAlreadyCorrect) {
        // Mettre à jour les 3 zones uniquement si des erreurs ou reformulations ont été nécessaires
        setOwnerCustomConditions(result.ownerFormattedText);
        setTenantCustomRequests(result.tenantFormattedText);
        setPropertySpecificRules(result.propertyFormattedText);
      }
      setReorganizationReport(result);
    } catch (err) {
      console.error('Reorganization error:', err);
    } finally {
      setIsReorganizing(false);
    }
  };

  const handleRestoreOriginalClauses = () => {
    if (originalClausesBackup) {
      setOwnerCustomConditions(originalClausesBackup.owner);
      setTenantCustomRequests(originalClausesBackup.tenant);
      setPropertySpecificRules(originalClausesBackup.property);
      setReorganizationReport(null);
      setOriginalClausesBackup(null);
    }
  };

  if (!isOpen) return null;

  const totalCautionRequired = effectiveCautionAmount;
  const isCautionFullyPaid = cautionPaidAmount >= totalCautionRequired;

  // --------------------------------------------------------------------------
  // LOCATRUST CERTIFIED COMPLIANCE ENGINE (Section 1 à 14 du Cahier des Charges)
  // RÈGLE ABSOLUE : N'analyse QUE les clauses réellement présentes.
  // --------------------------------------------------------------------------
  const analysisReport = useMemo(() => {
    return runLegalAnalysisEngine({
      leaseType,
      ownerConditionsText: ownerCustomConditions,
      tenantRequestsText: tenantCustomRequests,
      propertyRulesText: propertySpecificRules,
      advanceMonths,
      cautionMonths: effectiveCautionMonths,
      rent,
      city: propertyCity,
      commune: propertyCommune,
      propertyType,
      usageDestination: leaseType,
      authorizedActivity,
      ownerDestinationAuthorized
    });
  }, [
    leaseType,
    ownerCustomConditions,
    tenantCustomRequests,
    propertySpecificRules,
    advanceMonths,
    effectiveCautionMonths,
    rent,
    propertyCity,
    propertyCommune,
    propertyType,
    authorizedActivity,
    ownerDestinationAuthorized
  ]);

  const blockingClauses = useMemo(() => {
    return analysisReport.clauses.filter((c) => c.status === 'non_conforme');
  }, [analysisReport]);

  const toVerifyClauses = useMemo(() => {
    return analysisReport.clauses.filter((c) => c.status === 'a_verifier');
  }, [analysisReport]);

  const compliantClauses = useMemo(() => {
    return analysisReport.clauses.filter((c) => c.status === 'conforme');
  }, [analysisReport]);

  // Communes disponibles pour la ville sélectionnée
  const availableCommunes = useMemo(() => {
    const cityFound = IVORIAN_CITIES.find(
      (c) => c.name.toLowerCase() === propertyCity.toLowerCase()
    );
    return cityFound?.communes || [];
  }, [propertyCity]);

  // Actions : Supprimer la clause problématique (Option 2 - Section 6)
  const handleDeleteClause = (clause: AnalyzedClauseItem) => {
    if (clause.fieldSource === 'ownerCustomConditions') {
      setOwnerCustomConditions((prev) => {
        const lines = prev.split('\n');
        if (typeof clause.lineIndex === 'number' && lines[clause.lineIndex] !== undefined) {
          lines.splice(clause.lineIndex, 1);
          return lines.join('\n');
        }
        return lines.filter((l) => cleanClauseLine(l) !== clause.rawText).join('\n');
      });
    } else if (clause.fieldSource === 'tenantCustomRequests') {
      setTenantCustomRequests((prev) => {
        const lines = prev.split('\n');
        if (typeof clause.lineIndex === 'number' && lines[clause.lineIndex] !== undefined) {
          lines.splice(clause.lineIndex, 1);
          return lines.join('\n');
        }
        return lines.filter((l) => cleanClauseLine(l) !== clause.rawText).join('\n');
      });
    } else if (clause.fieldSource === 'propertySpecificRules') {
      setPropertySpecificRules((prev) => {
        const lines = prev.split('\n');
        if (typeof clause.lineIndex === 'number' && lines[clause.lineIndex] !== undefined) {
          lines.splice(clause.lineIndex, 1);
          return lines.join('\n');
        }
        return lines.filter((l) => cleanClauseLine(l) !== clause.rawText).join('\n');
      });
    } else if (clause.fieldSource === 'advanceMonths') {
      setAdvanceMonths(2);
    } else if (clause.fieldSource === 'cautionMonths') {
      setCautionMonths(2);
    }
    if (editingClauseId === clause.id) {
      setEditingClauseId(null);
    }
  };

  // Actions : Corriger directement la clause problématique (Option 1 - Section 6)
  const handleSaveClauseEdit = (clause: AnalyzedClauseItem, newText: string) => {
    if (clause.fieldSource === 'ownerCustomConditions') {
      setOwnerCustomConditions((prev) => {
        const lines = prev.split('\n');
        if (typeof clause.lineIndex === 'number' && lines[clause.lineIndex] !== undefined) {
          lines[clause.lineIndex] = newText;
          return lines.join('\n');
        }
        return lines.map((l) => (cleanClauseLine(l) === clause.rawText ? newText : l)).join('\n');
      });
    } else if (clause.fieldSource === 'tenantCustomRequests') {
      setTenantCustomRequests((prev) => {
        const lines = prev.split('\n');
        if (typeof clause.lineIndex === 'number' && lines[clause.lineIndex] !== undefined) {
          lines[clause.lineIndex] = newText;
          return lines.join('\n');
        }
        return lines.map((l) => (cleanClauseLine(l) === clause.rawText ? newText : l)).join('\n');
      });
    } else if (clause.fieldSource === 'propertySpecificRules') {
      setPropertySpecificRules((prev) => {
        const lines = prev.split('\n');
        if (typeof clause.lineIndex === 'number' && lines[clause.lineIndex] !== undefined) {
          lines[clause.lineIndex] = newText;
          return lines.join('\n');
        }
        return lines.map((l) => (cleanClauseLine(l) === clause.rawText ? newText : l)).join('\n');
      });
    }
    setEditingClauseId(null);
  };

  // Vérification de compatibilité globale pour la continuation
  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!durationInput.trim() || durationMonths <= 0) {
      alert("Veuillez sélectionner ou saisir la durée du contrat (en mois) avant de continuer.");
      return;
    }
    if (!depositValidation.valid) {
      alert(`⛔ ${depositValidation.error}`);
      return;
    }
    if (!analysisReport.isGlobalCompliant) {
      alert(
        `⛔ ALERTE LOCATRUST CONFORMITÉ : ${analysisReport.blockingCount} clause(s) sont incompatibles avec les dispositions impératives du droit applicable. Veuillez les corriger ou les supprimer avant de poursuivre.`
      );
      return;
    }
    setCurrentStep('verification');
  };


  const handleProceedToPreview = () => {
    setCurrentStep('preview');
  };

  const [activeVerificationToken, setActiveVerificationToken] = useState<string>('');
  const [transmitAfterOwnerSignature, setTransmitAfterOwnerSignature] = useState<boolean>(false);

  const handleFinalSignAndTransmit = async (overrideOwnerSig?: string | any) => {
    // 0. Le bailleur doit obligatoirement avoir apposé une nouvelle signature pour ce contrat
    const effectiveOwnerSig = (typeof overrideOwnerSig === 'string' && overrideOwnerSig) ? overrideOwnerSig : ownerSignatureUrl;
    if (!effectiveOwnerSig) {
      setTransmitAfterOwnerSignature(true);
      setActiveSigningParty('proprietaire');
      return;
    }

    setIsTransmitting(true);
    const targetTenantId = (initialData as any)?.tenant_id || (initialData as any)?.tenantId || 'usr_tenant';
    const targetOwnerId = (initialData as any)?.owner_id || (initialData as any)?.ownerId || user?.id || 'usr_owner';
    const targetAppId = (initialData as any)?.id;
    const rawPropId = (initialData as any)?.propertyId || (initialData as any)?.property_id;
    const generatedContractUuid = crypto.randomUUID();

    const computedStartDate = startDate || new Date().toISOString().split('T')[0];
    const computedEndDate = (() => {
      try {
        const d = new Date(computedStartDate);
        if (isNaN(d.getTime())) {
          const fallback = new Date();
          fallback.setMonth(fallback.getMonth() + Number(durationMonths || 12));
          return fallback.toISOString().split('T')[0];
        }
        d.setMonth(d.getMonth() + Number(durationMonths || 12));
        return d.toISOString().split('T')[0];
      } catch {
        return computedStartDate;
      }
    })();

    // 1. Enregistrement automatique et dynamique dans le registre de vérification officiel LocaTrust
    try {
      const { registerContractInVerificationRegistry } = await import('@/lib/verificationRegistry');
      const reg = registerContractInVerificationRegistry({
        contractNumber,
        ownerName,
        tenantName,
        propertyTitle,
        propertyAddress,
        rentAmount: rent,
        cautionAmount: effectiveCautionAmount
      });
      setActiveVerificationToken(reg.token);
    } catch (err) {
      console.warn('Contract registry error:', err);
    }

    // 2. Résolution fiable des UUID (Propriétaire, Locataire, Logement, Candidature)
    let finalOwnerId: string | null = null;
    let finalTenantId: string | null = null;
    let finalPropId: string | null = null;
    let resolvedAppRow: any = null;

    const isValidUuid = (str?: string) =>
      Boolean(str && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str));

    try {
      if (targetAppId && isValidUuid(targetAppId)) {
        const { data: appData } = await supabase
          .from('rental_applications')
          .select('*')
          .eq('id', targetAppId)
          .maybeSingle();
        if (appData) {
          resolvedAppRow = appData;
        }
      }

      finalOwnerId = isValidUuid(targetOwnerId)
        ? targetOwnerId
        : (user?.id && isValidUuid(user.id)
          ? user.id
          : (resolvedAppRow?.owner_id && isValidUuid(resolvedAppRow.owner_id) ? resolvedAppRow.owner_id : null));

      finalTenantId = isValidUuid(targetTenantId)
        ? targetTenantId
        : (resolvedAppRow?.tenant_id && isValidUuid(resolvedAppRow.tenant_id) ? resolvedAppRow.tenant_id : null);

      if (!finalTenantId && (tenantEmail || tenantName || tenantPhone)) {
        try {
          if (tenantEmail) {
            const { data: profByEmail } = await supabase
              .from('profiles')
              .select('id')
              .ilike('email', tenantEmail.trim())
              .limit(1)
              .maybeSingle();
            if (profByEmail?.id) finalTenantId = profByEmail.id;
          }
          if (!finalTenantId && tenantName) {
            const { data: profByName } = await supabase
              .from('profiles')
              .select('id')
              .ilike('full_name', tenantName.trim())
              .limit(1)
              .maybeSingle();
            if (profByName?.id) finalTenantId = profByName.id;
          }
        } catch {}
      }

      finalPropId = isValidUuid(rawPropId)
        ? rawPropId
        : (resolvedAppRow?.property_id && isValidUuid(resolvedAppRow.property_id) ? resolvedAppRow.property_id : null);

      if (!finalPropId && propertyTitle) {
        try {
          let propQ = supabase.from('properties').select('id, owner_id').ilike('title', propertyTitle.trim()).limit(1);
          if (finalOwnerId) propQ = propQ.eq('owner_id', finalOwnerId);
          const { data: matchedProps } = await propQ;
          if (matchedProps && matchedProps[0]?.id) {
            finalPropId = matchedProps[0].id;
            if (!finalOwnerId && matchedProps[0].owner_id) finalOwnerId = matchedProps[0].owner_id;
          }
        } catch {}
      }

      if (!resolvedAppRow && finalTenantId && finalPropId) {
        try {
          const { data: foundApp } = await supabase
            .from('rental_applications')
            .select('*')
            .eq('property_id', finalPropId)
            .eq('tenant_id', finalTenantId)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (foundApp) resolvedAppRow = foundApp;
        } catch {}
      }
    } catch (resolveErr) {
      console.warn('Resolution UUID notice:', resolveErr);
    }

    // 3. Mise à jour de la candidature dans localStorage ET dans Supabase (avec métadonnées complètes dans documents JSONB)
    const nextAppStatus = tenantSignatureUrl ? 'contrat_actif' : 'en_attente_signature_locataire';
    const existingDocsObj =
      resolvedAppRow?.documents && typeof resolvedAppRow.documents === 'object' && !Array.isArray(resolvedAppRow.documents)
        ? resolvedAppRow.documents
        : {};
    const contractDocsPayload = {
      ...existingDocsObj,
      contract_id: generatedContractUuid,
      contract_number: contractNumber,
      contract_transmitted: true,
      contract_status: nextAppStatus,
      candidate_selected: true,
      owner_signed: true,
      owner_signature_url: effectiveOwnerSig,
      tenant_signed: Boolean(tenantSignatureUrl),
      tenant_signature_url: tenantSignatureUrl || null,
      duration_months: Number(durationMonths),
      start_date: computedStartDate,
      end_date: computedEndDate,
      payment_due_day: Number(dueDay),
      due_day: Number(dueDay),
      declared_equipments: declaredEquipments.trim(),
      owner_id: finalOwnerId || targetOwnerId,
      owner_name: ownerName,
      owner_phone: ownerPhone,
      owner_cni: ownerCni,
      tenant_id: finalTenantId || targetTenantId,
      tenant_name: tenantName,
      tenant_phone: tenantPhone,
      tenant_cni: tenantCni,
      property_id: finalPropId || rawPropId,
      property_title: propertyTitle,
      property_address: propertyAddress,
      property_city: propertyCity,
      property_commune: propertyCommune,
      rent_amount: Number(rent || 0),
      caution_amount: Number(effectiveCautionAmount || 0),
      charges_amount: Number(chargesAmount || 0),
      surface: propertySurface,
      rooms: propertyRooms,
      bedrooms: propertyBedrooms,
      bathrooms: propertyBathrooms
    };

    try {
      const { registerContractInVerificationRegistry } = await import('@/lib/verificationRegistry');
      const reg = registerContractInVerificationRegistry({
        contractNumber,
        ownerId: finalOwnerId || targetOwnerId,
        tenantId: finalTenantId || targetTenantId,
        ownerName,
        tenantName,
        propertyTitle,
        propertyAddress,
        rentAmount: rent,
        cautionAmount: effectiveCautionAmount,
        startDate: computedStartDate,
        durationMonths,
        isTenantSigned: Boolean(tenantSignatureUrl)
      });
      setActiveVerificationToken(reg.token);
    } catch {}

    try {
      const appsRaw = localStorage.getItem('locatrust_rental_applications');
      const appsList = appsRaw ? JSON.parse(appsRaw) : [];
      if (Array.isArray(appsList)) {
        let matchedLocal = false;
        const updatedApps = appsList.map((a: any) => {
          const isMatch =
            (targetAppId && a.id === targetAppId) ||
            (resolvedAppRow?.id && a.id === resolvedAppRow.id) ||
            (a.tenant_name === tenantName && a.property_title === propertyTitle) ||
            (a.property_id && (finalPropId || rawPropId) && a.property_id === (finalPropId || rawPropId) && (a.tenant_id === finalTenantId || a.tenant_name === tenantName));

          if (isMatch) {
            matchedLocal = true;
            return {
              ...a,
              status: nextAppStatus,
              candidate_selected: true,
              contract_id: generatedContractUuid,
              contract_number: contractNumber,
              contract_transmitted: true,
              duration_months: Number(durationMonths),
              start_date: computedStartDate,
              declared_equipments: declaredEquipments.trim(),
              owner_signed: true,
              owner_signature_url: effectiveOwnerSig,
              tenant_signed: Boolean(tenantSignatureUrl),
              tenant_signature_url: tenantSignatureUrl || a.tenant_signature_url,
              documents: contractDocsPayload
            };
          }
          return a;
        });

        if (!matchedLocal && (targetAppId || resolvedAppRow?.id)) {
          updatedApps.unshift({
            ...(resolvedAppRow || {}),
            id: targetAppId || resolvedAppRow?.id,
            property_id: finalPropId || rawPropId,
            property_title: propertyTitle,
            property_address: propertyAddress,
            owner_id: finalOwnerId || targetOwnerId,
            owner_name: ownerName,
            tenant_id: finalTenantId || targetTenantId,
            tenant_name: tenantName,
            tenant_phone: tenantPhone,
            rent_amount: Number(rent || 0),
            caution_amount: Number(effectiveCautionAmount || 0),
            status: nextAppStatus,
            candidate_selected: true,
            contract_id: generatedContractUuid,
            contract_number: contractNumber,
            contract_transmitted: true,
            duration_months: Number(durationMonths),
            start_date: computedStartDate,
            declared_equipments: declaredEquipments.trim(),
            owner_signed: true,
            owner_signature_url: effectiveOwnerSig,
            tenant_signed: Boolean(tenantSignatureUrl),
            tenant_signature_url: tenantSignatureUrl || null,
            documents: contractDocsPayload
          });
        }

        localStorage.setItem('locatrust_rental_applications', JSON.stringify(updatedApps));
        window.dispatchEvent(
          new CustomEvent('locatrust:applications-updated', { detail: { updatedApps } })
        );
      }
    } catch (e) {
      console.warn('Erreur mise à jour candidatures localStorage:', e);
    }

    // Mise à jour résiliente multi-étapes dans Supabase rental_applications
    const appIdToUpdate = (targetAppId && isValidUuid(targetAppId)) ? targetAppId : resolvedAppRow?.id;
    if (appIdToUpdate) {
      try {
        const { error: upErr1 } = await supabase
          .from('rental_applications')
          .update({
            status: nextAppStatus,
            contract_number: contractNumber,
            tenant_signed: Boolean(tenantSignatureUrl),
            contract_finalized: Boolean(tenantSignatureUrl),
            documents: contractDocsPayload
          })
          .eq('id', appIdToUpdate);

        if (upErr1) {
          const { error: upErr2 } = await supabase
            .from('rental_applications')
            .update({
              status: nextAppStatus,
              documents: contractDocsPayload
            })
            .eq('id', appIdToUpdate);

          if (upErr2) {
            const { error: upErr3 } = await supabase
              .from('rental_applications')
              .update({
                status: 'acceptee',
                documents: contractDocsPayload
              })
              .eq('id', appIdToUpdate);

            if (upErr3) {
              await supabase
                .from('rental_applications')
                .update({ documents: contractDocsPayload })
                .eq('id', appIdToUpdate);
            }
          }
        }
      } catch (err: any) {
        console.warn('Erreur mise à jour Supabase rental_applications:', err?.message);
      }
    }

    // 4. Inscription résiliente dans la table Supabase contracts (compatible avec toutes les contraintes CHECK)
    try {
      if (finalOwnerId && finalTenantId && finalPropId) {
        let insertedOk = false;

        // Tentative 1 : Schéma complet avec status en_attente_signature_locataire + end_date
        const { error: cntErr1 } = await supabase.from('contracts').insert({
          id: generatedContractUuid,
          contract_number: contractNumber,
          owner_id: finalOwnerId,
          tenant_id: finalTenantId,
          property_id: finalPropId,
          monthly_rent: Number(rent || 0),
          caution_amount: Number(effectiveCautionAmount || 0),
          deposit_amount: Number(effectiveCautionAmount || 0),
          charges_amount: Number(chargesAmount || 0),
          duration_months: Number(durationMonths || 12),
          start_date: computedStartDate,
          end_date: computedEndDate,
          status: tenantSignatureUrl ? 'actif' : 'en_attente_signature_locataire',
          owner_signed: true,
          owner_signed_at: new Date().toISOString(),
          tenant_signed: Boolean(tenantSignatureUrl),
          tenant_signed_at: tenantSignatureUrl ? new Date().toISOString() : null,
          owner_signature: effectiveOwnerSig,
          tenant_signature: tenantSignatureUrl || null
        });

        if (!cntErr1) {
          insertedOk = true;
        } else {
          // Tentative 2 : Avec status 'brouillon' (accepté par toutes les contraintes CHECK et triggers RLS)
          const { error: cntErr2 } = await supabase.from('contracts').insert({
            id: generatedContractUuid,
            contract_number: contractNumber,
            owner_id: finalOwnerId,
            tenant_id: finalTenantId,
            property_id: finalPropId,
            monthly_rent: Number(rent || 0),
            caution_amount: Number(effectiveCautionAmount || 0),
            deposit_amount: Number(effectiveCautionAmount || 0),
            charges_amount: Number(chargesAmount || 0),
            duration_months: Number(durationMonths || 12),
            start_date: computedStartDate,
            end_date: computedEndDate,
            status: tenantSignatureUrl ? 'actif' : 'brouillon',
            owner_signed: true,
            owner_signed_at: new Date().toISOString(),
            tenant_signed: Boolean(tenantSignatureUrl),
            tenant_signed_at: tenantSignatureUrl ? new Date().toISOString() : null,
            owner_signature: effectiveOwnerSig,
            tenant_signature: tenantSignatureUrl || null
          });

          if (!cntErr2) {
            insertedOk = true;
          } else {
            // Tentative 3 : Colonnes standard 20260923_owner_espace.sql
            const { error: cntErr3 } = await supabase.from('contracts').insert({
              id: generatedContractUuid,
              contract_number: contractNumber,
              owner_id: finalOwnerId,
              tenant_id: finalTenantId,
              property_id: finalPropId,
              monthly_rent: Number(rent || 0),
              caution_amount: Number(effectiveCautionAmount || 0),
              charges_amount: Number(chargesAmount || 0),
              duration_months: Number(durationMonths || 12),
              start_date: computedStartDate,
              end_date: computedEndDate,
              status: tenantSignatureUrl ? 'actif' : 'brouillon',
              owner_signed: true,
              tenant_signed: Boolean(tenantSignatureUrl)
            });

            if (!cntErr3) {
              insertedOk = true;
            } else {
              // Tentative 4 : Colonnes standard 20261003_profiles_and_rls.sql
              const { error: cntErr4 } = await supabase.from('contracts').insert({
                id: generatedContractUuid,
                contract_number: contractNumber,
                owner_id: finalOwnerId,
                tenant_id: finalTenantId,
                property_id: finalPropId,
                monthly_rent: Number(rent || 0),
                deposit_amount: Number(effectiveCautionAmount || 0),
                charges_amount: Number(chargesAmount || 0),
                duration_months: Number(durationMonths || 12),
                start_date: computedStartDate,
                end_date: computedEndDate,
                status: tenantSignatureUrl ? 'actif' : 'brouillon'
              });
              if (!cntErr4) insertedOk = true;
            }
          }
        }

        if (insertedOk) {
          try {
            broadcastLiveEvent('CONTRACT_FINALIZED', {
              contractId: generatedContractUuid,
              actorId: finalOwnerId,
              targetUserId: finalTenantId,
              propertyId: finalPropId,
              data: { contractNumber, rent, caution: effectiveCautionAmount }
            });
          } catch {}
        }
      }
    } catch (dbErr) {
      console.warn('Supabase contract insert notice:', dbErr);
    }

    // 5. Inscription dans le registre des contrats (locatrust_contracts)
    const finalEquipmentsArray = declaredEquipments.trim() ? [declaredEquipments.trim()] : [];
    try {
      const contractsRaw = localStorage.getItem('locatrust_contracts');
      const existingContracts = contractsRaw ? JSON.parse(contractsRaw) : [];
      const newContractRecord = {
        id: generatedContractUuid,
        contract_number: contractNumber,
        property_id: finalPropId || rawPropId,
        tenant_id: finalTenantId || targetTenantId,
        owner_id: finalOwnerId || targetOwnerId,
        lease_type: normalizedLegalLeaseType,
        usage_destination: leaseType,
        deposit_amount: effectiveCautionAmount,
        deposit_months: effectiveCautionMonths,
        deposit_configuration_mode: depositMode,
        deposit_currency: 'FCFA',
        deposit_rules_version: '2019-576-v1',
        property: {
          id: finalPropId || rawPropId || `prop_${Date.now()}`,
          title: propertyTitle,
          city: propertyCity,
          commune: propertyCommune,
          rent: rent,
          caution: effectiveCautionAmount,
          deposit_amount: effectiveCautionAmount,
          usage_destination: leaseType,
          surface: propertySurface,
          rooms: propertyRooms,
          bedrooms: propertyBedrooms,
          bathrooms: propertyBathrooms,
          equipments: finalEquipmentsArray,
          declared_equipments: declaredEquipments.trim(),
          status: tenantSignatureUrl ? 'loue' : 'disponible'
        },
        owner: {
          id: finalOwnerId || targetOwnerId,
          full_name: ownerName,
          phone: ownerPhone,
          cni_number: ownerCni
        },
        tenant: {
          id: finalTenantId || targetTenantId,
          full_name: tenantName,
          phone: tenantPhone,
          cni_number: tenantCni
        },
        owner_cni: ownerCni,
        tenant_cni: tenantCni,
        rent,
        monthly_rent: rent,
        caution: effectiveCautionAmount,
        caution_amount: effectiveCautionAmount,
        charges: chargesAmount,
        charges_amount: chargesAmount,
        duration_months: durationMonths,
        start_date: computedStartDate,
        end_date: computedEndDate,
        payment_due_day: Number(dueDay),
        due_day: Number(dueDay),
        status: tenantSignatureUrl ? 'actif' : 'en_attente_signature_locataire',
        owner_signed: true,
        tenant_signed: Boolean(tenantSignatureUrl),
        owner_signature_url: effectiveOwnerSig,
        tenant_signature_url: tenantSignatureUrl,
        surface: propertySurface,
        rooms: propertyRooms,
        bedrooms: propertyBedrooms,
        bathrooms: propertyBathrooms,
        equipments: finalEquipmentsArray,
        declared_equipments: declaredEquipments.trim()
      };
      const updatedContracts = [
        newContractRecord,
        ...existingContracts.filter((c: any) => 
          c.contract_number !== contractNumber && 
          c.id !== generatedContractUuid &&
          (!finalPropId || c.property_id !== finalPropId)
        )
      ];
      localStorage.setItem('locatrust_contracts', JSON.stringify(updatedContracts));
      window.dispatchEvent(
        new CustomEvent('locatrust:contracts-updated', { detail: { contracts: updatedContracts } })
      );

      // Si le locataire a déjà signé, marquer immédiatement le logement comme 'loue'
      const activePropId = finalPropId || rawPropId;
      if (tenantSignatureUrl && activePropId) {
        try {
          await supabase.from('properties').update({ status: 'loue' }).eq('id', activePropId);
          const rawProps = localStorage.getItem('locatrust_properties');
          if (rawProps) {
            const pList = JSON.parse(rawProps);
            if (Array.isArray(pList)) {
              const uList = pList.map((p: any) => (p.id === activePropId || p._id === activePropId) ? { ...p, status: 'loue' } : p);
              localStorage.setItem('locatrust_properties', JSON.stringify(uList));
            }
          }
        } catch {}
        broadcastLiveEvent('PROPERTY_RENTED', { propertyId: activePropId, data: { status: 'loue' } });
      }

      broadcastLiveEvent('CONTRACT_TRANSMITTED', {
        propertyId: activePropId,
        contractId: contractNumber,
        targetUserId: finalTenantId || targetTenantId,
        data: { contract: newContractRecord }
      });
    } catch (e) {
      console.warn('Erreur registre contrats:', e);
    }

    // 6. Notification réelle et persistante au locataire (avec snapshot complet du contrat dans payload/data)
    const notifPayloadData = {
      action: 'sign_contract',
      contract_id: generatedContractUuid,
      contractNumber,
      property_id: finalPropId || rawPropId,
      property_title: propertyTitle,
      property_address: propertyAddress,
      property_city: propertyCity,
      property_commune: propertyCommune,
      owner_id: finalOwnerId || targetOwnerId,
      owner_name: ownerName,
      owner_phone: ownerPhone,
      tenant_id: finalTenantId || targetTenantId,
      tenant_name: tenantName,
      tenant_phone: tenantPhone,
      rent: Number(rent || 0),
      caution: Number(effectiveCautionAmount || 0),
      charges: Number(chargesAmount || 0),
      duration_months: Number(durationMonths || 12),
      start_date: computedStartDate,
      end_date: computedEndDate,
      declared_equipments: declaredEquipments.trim(),
      owner_signature_url: effectiveOwnerSig,
      surface: propertySurface,
      rooms: propertyRooms,
      bedrooms: propertyBedrooms,
      bathrooms: propertyBathrooms,
      targetTab: 'contracts'
    };

    try {
      pushGlobalNotification({
        title: 'Nouveau contrat de bail à signer',
        description: `Votre contrat de bail pour « ${propertyTitle} » vous a été transmis. Veuillez l'examiner et apposer votre signature certifiée dans l'onglet Contrats.`,
        category: 'contrat',
        targetUserId: finalTenantId || targetTenantId,
        targetTab: 'contracts',
        targetRole: 'locataire',
        link: '/dashboard',
        payload: notifPayloadData
      });

      const recipientTenantId = finalTenantId || (isValidUuid(targetTenantId) ? targetTenantId : null);
      if (recipientTenantId) {
        const { error: nErr1 } = await supabase.from('notifications').insert({
          user_id: recipientTenantId,
          title: 'Nouveau contrat de bail à signer',
          message: `Votre contrat de bail pour « ${propertyTitle} » vous a été transmis. Veuillez l'examiner et apposer votre signature certifiée dans l'onglet Contrats.`,
          description: `Votre contrat de bail pour « ${propertyTitle} » vous a été transmis. Veuillez l'examiner et apposer votre signature certifiée dans l'onglet Contrats.`,
          content: `Votre contrat de bail pour « ${propertyTitle} » vous a été transmis. Veuillez l'examiner et apposer votre signature certifiée dans l'onglet Contrats.`,
          type: 'contrat',
          category: 'contrat',
          target_role: 'locataire',
          read: false,
          is_read: false,
          data: notifPayloadData,
          payload: notifPayloadData
        });

        if (nErr1) {
          const { error: nErr2 } = await supabase.from('notifications').insert({
            user_id: recipientTenantId,
            title: 'Nouveau contrat de bail à signer',
            content: `Votre contrat de bail pour « ${propertyTitle} » vous a été transmis. Veuillez l'examiner et apposer votre signature certifiée dans l'onglet Contrats.`,
            type: 'contrat',
            read: false,
            payload: notifPayloadData
          });
          if (nErr2) {
            await supabase.from('notifications').insert({
              user_id: recipientTenantId,
              title: 'Nouveau contrat de bail à signer',
              message: `Votre contrat de bail pour « ${propertyTitle} » vous a été transmis. Veuillez l'examiner et apposer votre signature certifiée dans l'onglet Contrats.`,
              type: 'contrat',
              is_read: false,
              data: notifPayloadData
            });
          }
        }
      }
    } catch (notifErr) {
      console.warn('Erreur notification locataire contrat:', notifErr);
    }

    if (onContractTransmitted) {
      try {
        onContractTransmitted({
          contractNumber,
          tenantName,
          propertyTitle,
          durationMonths,
          startDate: computedStartDate,
          declaredEquipments: declaredEquipments.trim()
        });
      } catch (e) {
        console.warn('onContractTransmitted error:', e);
      }
    }

    // 7. Notification automatique aux demandeurs en liste d'attente si le bail est déjà scellé
    if (tenantSignatureUrl) {
      try {
        const notified = notifyWaitingListCandidatesOnLeaseFinalized({
          propertyTitle,
          propertyAddress,
          chosenTenantName: tenantName,
          contractNumber
        });
        setNotifiedCandidates(notified);
      } catch (notifErr) {
        console.warn('Waiting list notification error:', notifErr);
      }

      if (onContractFinalized) {
        try {
          onContractFinalized({
            contractNumber,
            tenantName,
            propertyTitle,
            durationMonths,
            startDate: computedStartDate,
            declaredEquipments: declaredEquipments.trim()
          });
        } catch (e) {
          console.warn('onContractFinalized error:', e);
        }
      }
    }

    // 8. Animation festive de célébration + Fermeture immédiate de tous les dossiers de création de contrat
    try {
      const confettiModule = await import('canvas-confetti');
      const fn = (confettiModule as any)?.default || confettiModule;
      if (typeof fn === 'function') {
        fn({ particleCount: 80, spread: 70, origin: { y: 0.6 }, colors: ['#0038FF', '#10B981', '#F59E0B', '#EC4899'] });
      }
    } catch (e) {
      console.warn('Confetti error:', e);
    }

    setIsTransmitting(false);
    onClose();
  };

  const handleExportPDF = async () => {
    await generateOfficialContractPdf({
      contractNumber,
      isAgency,
      ownerName,
      mandantName: isAgency ? (mandantName || initialData?.mandantName) : undefined,
      ownerPhone,
      ownerEmail,
      ownerAddress,
      ownerCni,
      tenantName,
      tenantPhone,
      tenantEmail,
      tenantAddress,
      tenantCni,
      propertyTitle,
      propertyAddress,
      surface: propertySurface,
      rooms: propertyRooms,
      bedrooms: propertyBedrooms,
      bathrooms: propertyBathrooms,
      equipments: declaredEquipments.trim() ? [declaredEquipments.trim()] : [],
      amenities: declaredEquipments.trim() ? [declaredEquipments.trim()] : [],
      propertyDescription: propertyDescription,
      durationMonths,
      startDate,
      rent,
      cautionAmount: effectiveCautionAmount,
      cautionMonths: effectiveCautionMonths,
      advanceMonths,
      chargesAmount,
      dueDay,
      ownerSignatureUrl,
      tenantSignatureUrl,
      leaseType,
      usageDestination: leaseType,
      authorizedActivity,
      ownerCustomConditions,
      tenantCustomRequests,
      propertySpecificRules,
      customConditions: Array.from(
        new Set(
          compliantClauses
            .filter((c) => c.fieldSource !== 'advanceMonths' && c.fieldSource !== 'cautionMonths')
            .map((c) => (c.reformulatedText || c.rawText).trim())
        )
      )
    });
  };

  const modalContent = (
    <div
      id="legal-contract-modal-overlay"
      className="fixed inset-0 z-[99999] pointer-events-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 font-sans"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`bg-white rounded-2xl w-full max-h-[92vh] overflow-y-auto p-4 sm:p-6 shadow-2xl border border-slate-200 flex flex-col gap-5 text-slate-800 transition-all ${currentStep === 'preview' ? 'max-w-4xl' : currentStep === 'success' ? 'max-w-lg' : 'max-w-2xl'
          }`}
        onClick={(e) => e.stopPropagation()}
      >

        {/* Header Modal */}
        <div className="flex items-center justify-between border-b pb-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-100 text-amber-900 flex items-center justify-center font-black shadow-sm">
              <Scale className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-lg font-black text-slate-900">
                {currentStep === 'form' && 'Formulaire de Préparation du Bail Certifié Ivoirien'}
                {currentStep === 'verification' && 'Écran de Vérification & Compliance du Bail'}
                {currentStep === 'preview' && 'Contrat de Bail Final Certifié (41 Points Légaux)'}
                {currentStep === 'transmission' && 'Transmission du Contrat de Bail au Locataire'}
                {currentStep === 'success' && 'Contrat Certifié & Transmis avec Succès !'}
              </h3>
              <p className="text-xs text-slate-500 font-medium">
                Conforme aux dispositions impératives du Code de la Construction et de l'Habitat (Loi n°2019-576)
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* STEP 1: PREPARATION FORM WITH ALL CLAUSE INPUTS */}
        {currentStep === 'form' && (
          <form onSubmit={handleFormSubmit} className="flex flex-col gap-6 text-xs">

            {/* Parties & Property Details */}
            {/* 1. Identification des Parties & du Bien Immobilier */}
            <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col gap-3 sm:gap-4">
              <span className="font-black text-slate-900 text-xs uppercase tracking-wider flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-blue-600" />
                1. Identification des Parties & Régime Juridique
              </span>

              {/* Sélection du Type de Bail & Régime Juridique (Sections 10 & 11) */}
              <div className="p-3 sm:p-4 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                <div className="flex flex-col gap-0.5">
                  <span className="font-black text-slate-900 text-xs flex items-center gap-1.5">
                    <Scale className="w-3.5 h-3.5 text-blue-600" />
                    Régime Juridique du Contrat :
                  </span>
                  <span className="text-[11px] text-slate-600 font-medium">
                    {leaseType === 'habitation'
                      ? 'Bail d\'habitation : Loi n° 2019-576 du 26 juin 2019 (Code de la Construction et de l\'Habitat)'
                      : 'Bail commercial / professionnel : Acte Uniforme OHADA (AUDCG)'}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setLeaseType('habitation')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all ${leaseType === 'habitation'
                        ? 'bg-blue-600 text-white shadow-sm ring-2 ring-blue-600/20'
                        : 'bg-slate-100 border border-slate-200 text-slate-700 hover:bg-slate-200'
                      }`}
                  >
                    Bail d'Habitation (Loi CI 2019-576)
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeaseType('professionnel')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all ${leaseType === 'professionnel'
                        ? 'bg-blue-600 text-white shadow-sm ring-2 ring-blue-600/20'
                        : 'bg-slate-100 border border-slate-200 text-slate-700 hover:bg-slate-200'
                      }`}
                  >
                    Bail Professionnel (OHADA)
                  </button>
                </div>
              </div>

              {/* Ligne 1 : Bailleur / Agence et Preneur */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                <div>
                  <label className="font-bold text-slate-700 block mb-1 text-[11px] sm:text-xs">
                    {isAgency ? 'Nom de la Société Immobilière' : 'Nom du Bailleur (Propriétaire) *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all outline-none"
                    placeholder={isAgency ? "Ex: Nom officiel de l'Agence" : "Ex: Kouassi Amadou"}
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1 text-[11px] sm:text-xs">
                    Nom du Preneur (Locataire) *
                  </label>
                  <input
                    type="text"
                    required
                    value={tenantName}
                    onChange={(e) => setTenantName(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all outline-none"
                    placeholder="Ex: Locataire"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1 text-[11px] sm:text-xs">
                    {isAgency ? 'N° RCCM / CNI de l\'Agence ou du Bailleur' : 'N° CNI / Passeport du Bailleur'}
                  </label>
                  <input
                    type="text"
                    value={isProvisionalOrPlaceholderCni(ownerCni) ? '' : ownerCni}
                    onChange={(e) => setOwnerCni(e.target.value.trim() || 'CI00236543 (Provisoire)')}
                    className="w-full p-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all outline-none font-mono"
                    placeholder="Saisir N° CNI/Passeport réel (sinon N° provisoire CI00236543)"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1 text-[11px] sm:text-xs">
                    N° CNI / Passeport du Locataire
                  </label>
                  <input
                    type="text"
                    value={isProvisionalOrPlaceholderCni(tenantCni) ? '' : tenantCni}
                    onChange={(e) => setTenantCni(e.target.value.trim() || 'CI00662233 (Provisoire)')}
                    className="w-full p-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all outline-none font-mono"
                    placeholder="Saisir N° CNI/Passeport réel (sinon N° provisoire CI00662233)"
                  />
                </div>
              </div>

              {/* Ligne 2 : Titre, Destination & Équipements déclarés */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                <div>
                  <label className="font-bold text-slate-700 block mb-1 text-[11px] sm:text-xs">
                    Désignation & Titre du Bien *
                  </label>
                  <input
                    type="text"
                    required
                    value={propertyTitle}
                    onChange={(e) => setPropertyTitle(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all outline-none"
                    placeholder="Ex: Villa 4 pièces ou Appartement 3 pièces"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1 text-[11px] sm:text-xs">
                    Usage & Destination des Lieux
                  </label>
                  <input
                    type="text"
                    required
                    value={propertyDestination}
                    onChange={(e) => setPropertyDestination(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all outline-none"
                    placeholder="Ex: Habitation Principale ou Usage Commercial"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="font-bold text-slate-700 block mb-1 text-[11px] sm:text-xs">
                    Équipements déclarés (optionnel)
                  </label>
                  <input
                    type="text"
                    value={declaredEquipments}
                    onChange={(e) => setDeclaredEquipments(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all outline-none"
                    placeholder="Saisir les équipements déclarés (ex: Compteurs CIE/SODECI individuels, sanitaires...). Laisser vide si aucun."
                  />
                </div>
              </div>

              {/* Ligne 3 : Localisation - Ville, Commune & Quartier (Section 15 du Cahier des Charges) */}
              <div className="p-3.5 rounded-xl bg-white border border-slate-200 flex flex-col gap-3">
                <span className="font-bold text-slate-800 text-[11px] sm:text-xs flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-blue-600" />
                  Localisation en Côte d'Ivoire (Saisie libre ou sélection — Bouaké, Yamoussoukro, Abidjan, etc.)
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1 text-[11px]">
                      Ville *
                    </label>
                    <input
                      type="text"
                      required
                      list="ivorian-cities-datalist"
                      value={propertyCity}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPropertyCity(val);
                        const cityMatch = IVORIAN_CITIES.find(
                          (c) => c.name.toLowerCase() === val.toLowerCase()
                        );
                        if (cityMatch && !cityMatch.communes.includes(propertyCommune)) {
                          setPropertyCommune('');
                        }
                      }}
                      placeholder="Saisir ou sélectionner la ville"
                      className="w-full p-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                    />
                    <datalist id="ivorian-cities-datalist">
                      {IVORIAN_CITIES.map((c) => (
                        <option key={c.name} value={c.name} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1 text-[11px]">
                      Commune *
                    </label>
                    <input
                      type="text"
                      required
                      list="ivorian-communes-datalist"
                      value={propertyCommune}
                      onChange={(e) => setPropertyCommune(e.target.value)}
                      placeholder="Saisir ou sélectionner la commune"
                      className="w-full p-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                    />
                    <datalist id="ivorian-communes-datalist">
                      {availableCommunes.map((comm) => (
                        <option key={comm} value={comm} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1 text-[11px]">
                      Quartier / Rue / Précisions
                    </label>
                    <input
                      type="text"
                      value={propertyStreet}
                      onChange={(e) => setPropertyStreet(e.target.value)}
                      placeholder="Ex: Riviera 3, Rue des Jardins"
                      className="w-full p-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                    />
                  </div>
                </div>

                <div className="text-[11px] text-slate-500 font-medium pt-1 border-t border-slate-100 flex items-center justify-between">
                  <span>Adresse enregistrée : <strong className="text-slate-800">{propertyAddress}</strong></span>
                  <span className="text-[10px] text-blue-600 font-bold">100% Modifiable</span>
                </div>
              </div>
            </div>

            {/* 2. Conditions Financières, Durée du Bail & Plafonds Légaux (Art. 415 & 416) */}
            <div className="p-4 sm:p-5 rounded-2xl bg-amber-50/70 border border-amber-200 flex flex-col gap-3 sm:gap-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <span className="font-black text-amber-950 text-xs uppercase tracking-wider flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0" />
                  2. Conditions Financières & Durée du Bail (Loi n° 2019-576)
                </span>
                <span className="text-[11px] font-bold text-amber-800">Plafonnés à 2 Mois Max (Art. 415/416)</span>
              </div>

              {/* Ligne 1 : Durée du contrat & Date de début du bail (Saisie Bailleur) */}
              <div className="p-3.5 rounded-xl bg-white/90 border border-amber-300/80 flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <label className="font-extrabold text-amber-950 text-xs flex items-center gap-1.5">
                    <span>Durée du Contrat de Bail & Prise d'Effet *</span>
                  </label>
                  <span className="text-[11px] font-black text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
                    {durationMonths > 0
                      ? `${durationMonths} mois${Math.floor(durationMonths / 12) > 0 ? ` (${Math.floor(durationMonths / 12)} an${Math.floor(durationMonths / 12) > 1 ? 's' : ''}${durationMonths % 12 > 0 ? ` ${durationMonths % 12} mois` : ''})` : ''}`
                      : 'À sélectionner ou saisir'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                  {/* Durée du bail avec presets et saisie libre */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] text-slate-500 font-semibold mr-1">Raccourcis :</span>
                      {[1, 2, 3, 6, 12, 24, 36].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setDurationInput(String(m))}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all ${durationMonths === m
                              ? 'bg-amber-600 text-white shadow-xs'
                              : 'bg-amber-100/70 text-amber-950 hover:bg-amber-200/70 border border-amber-300'
                            }`}
                        >
                          {m === 12 ? '12 mois (1 an)' : m === 24 ? '24 mois (2 ans)' : m === 36 ? '36 mois (3 ans)' : `${m} mois`}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <input
                          type="text"
                          inputMode="numeric"
                          required
                          value={durationInput}
                          onChange={(e) => setDurationInput(e.target.value.replace(/[^0-9]/g, ''))}
                          placeholder="Saisir la durée en mois (ex: 6, 12)"
                          className="w-full h-10 px-3 pr-14 rounded-xl border border-amber-300 font-extrabold text-xs bg-white focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 outline-none"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-amber-900 pointer-events-none">
                          mois
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-500 font-medium">Reconductible</span>
                    </div>
                  </div>

                  {/* Date de prise d'effet */}
                  <div className="flex flex-col">
                    <label className="font-bold text-amber-950 block mb-1 text-[11px]">
                      Date de prise d'effet (Entrée en vigueur)
                    </label>
                    <input
                      type="date"
                      required
                      value={startDate}
                      onChange={(e) => {
                        const val = e.target.value;
                        setStartDate(val);
                        if (val) {
                          const d = parseDateSafe(val);
                          if (!isNaN(d.getTime())) {
                            setDueDay(d.getDate());
                          }
                        }
                      }}
                      className="w-full h-10 px-3 rounded-xl border border-amber-300 font-bold text-xs bg-white focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Grille financière principale : Loyer, Charges, Avance & Échéance */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 items-end">
                <div className="flex flex-col">
                  <label className="font-bold text-amber-950 block mb-1 text-[11px] sm:text-xs truncate" title="Loyer Mensuel HC (FCFA)">
                    Loyer HC (FCFA) *
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={rent}
                    onChange={(e) => setRent(Math.max(0, Number(e.target.value)))}
                    className="w-full h-10 px-3 rounded-xl border border-amber-300 font-extrabold text-xs bg-white focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 outline-none"
                  />
                </div>
                <div className="flex flex-col">
                  <label className="font-bold text-amber-950 block mb-1 text-[11px] sm:text-xs truncate" title="Charges Mensuelles (FCFA) - 0 si comprises">
                    Charges / mois (FCFA)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={chargesAmount}
                    onChange={(e) => setChargesAmount(Math.max(0, Number(e.target.value)))}
                    placeholder="0 si comprises"
                    className="w-full h-10 px-3 rounded-xl border border-amber-300 font-bold text-xs bg-white focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 outline-none"
                  />
                </div>
                <div className="flex flex-col">
                  <label className="font-bold text-amber-950 block mb-1 text-[11px] sm:text-xs truncate" title="Mois d'Avance (Max 2)">
                    Mois d'Avance (Max 2)
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    max={leaseType === 'habitation' ? 2 : undefined}
                    value={advanceMonths}
                    onChange={(e) => setAdvanceMonths(Number(e.target.value))}
                    className={`w-full h-10 px-3 rounded-xl border font-bold text-xs bg-white outline-none ${leaseType === 'habitation' && advanceMonths > 2
                        ? 'border-rose-500 text-rose-900 bg-rose-50'
                        : 'border-amber-300 focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500'
                      }`}
                  />
                </div>
                <div className="flex flex-col">
                  <label className="font-bold text-amber-950 block mb-1 text-[11px] sm:text-xs truncate" title="Jour d'échéance">
                    Jour d'échéance
                  </label>
                  <select
                    value={dueDay}
                    onChange={(e) => setDueDay(Number(e.target.value))}
                    className="w-full h-10 px-2.5 rounded-xl border border-amber-300 text-xs font-bold bg-white focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 outline-none"
                  >
                    {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                      <option key={d} value={d}>
                        Le {d < 10 ? `0${d}` : d} du mois
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Bloc Dédié : Dépôt de Garantie / Caution (Habitation vs Professionnel / Commercial) */}
              <div className="p-3.5 sm:p-4 rounded-xl bg-white border border-amber-200/80 flex flex-col gap-3 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0" />
                    <div>
                      <span className="font-bold text-slate-900 text-xs block">
                        Dépôt de Garantie (Caution) — Régime : {leaseType === 'professionnel' ? 'Bail Professionnel / Commercial' : 'Bail d\'Habitation'}
                      </span>
                      <span className="text-[11px] text-slate-500 font-medium">
                        {leaseType === 'habitation'
                          ? 'Plafond légal strict de 2 mois de loyer (Loi n° 2019-576 Art. 416)'
                          : 'Régime contractuel entre parties — saisie libre en mois ou montant'}
                      </span>
                    </div>
                  </div>

                  {/* Bascule Mode : En mois vs Montant personnalisé */}
                  <div className="inline-flex rounded-lg p-0.5 bg-slate-100 border border-slate-200 self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => setDepositMode('MONTHS')}
                      className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition-all ${depositMode === 'MONTHS'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                        }`}
                    >
                      En nombre de mois
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDepositMode('CUSTOM_AMOUNT');
                        if (!customDepositAmount || customDepositAmount === 0) {
                          setCustomDepositAmount(rent * cautionMonths);
                        }
                      }}
                      className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition-all ${depositMode === 'CUSTOM_AMOUNT'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                        }`}
                    >
                      Montant personnalisé (FCFA)
                    </button>
                  </div>
                </div>

                {/* Saisie selon le mode sélectionné */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                  {depositMode === 'MONTHS' ? (
                    <div>
                      <label className="font-bold text-slate-700 block mb-1 text-[11px]">
                        Nombre de mois de caution {leaseType === 'habitation' ? '(Maximum 2 mois)' : ''}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        max={leaseType === 'habitation' ? 2 : undefined}
                        value={cautionMonths}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setCautionMonths(val);
                          setCustomDepositAmount(Math.round(rent * val));
                        }}
                        className={`w-full h-10 px-3 rounded-xl border font-bold text-xs bg-white outline-none ${leaseType === 'habitation' && cautionMonths > 2
                            ? 'border-rose-500 text-rose-900 bg-rose-50 focus:ring-2 focus:ring-rose-500/20'
                            : 'border-slate-300 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500'
                          }`}
                        placeholder={leaseType === 'habitation' ? 'Ex: 2 mois' : 'Ex: 3 mois'}
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="font-bold text-slate-700 block mb-1 text-[11px]">
                        Montant du dépôt de garantie (en FCFA)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="10000"
                        value={customDepositAmount}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setCustomDepositAmount(val);
                          if (rent > 0) {
                            setCautionMonths(Number((val / rent).toFixed(2)));
                          }
                        }}
                        className={`w-full h-10 px-3 rounded-xl border font-bold text-xs bg-white outline-none ${leaseType === 'habitation' && customDepositAmount > rent * 2
                            ? 'border-rose-500 text-rose-900 bg-rose-50 focus:ring-2 focus:ring-rose-500/20'
                            : 'border-slate-300 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500'
                          }`}
                        placeholder="Ex: 1 500 000"
                      />
                    </div>
                  )}

                  {/* Synthèse du calcul en temps réel */}
                  <div className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200/60 text-xs flex flex-col justify-center">
                    <span className="text-[11px] text-amber-900 font-medium">Synthèse de la garantie enregistrée :</span>
                    <span className="font-black text-amber-950 text-sm">
                      {new Intl.NumberFormat('fr-FR').format(effectiveCautionAmount)} FCFA
                      <span className="text-xs font-semibold text-amber-800 ml-1.5">
                        — soit {effectiveCautionMonths} mois de loyer
                      </span>
                    </span>
                  </div>
                </div>

                {/* Bannière de validation ou mention d'information juridique contextuelle */}
                {!depositValidation.valid ? (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs flex items-start gap-2.5 animate-fadeIn">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div className="flex-1">
                      <strong className="block font-bold">Dépassement de plafond de garantie</strong>
                      <span>{depositValidation.error}</span>
                    </div>
                  </div>
                ) : leaseType === 'professionnel' ? (
                  <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-950 text-xs flex items-start gap-2.5">
                    <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                    <div className="flex-1 text-[11px] leading-relaxed">
                      <strong className="block font-bold text-blue-900 mb-0.5">Régime juridique commercial</strong>
                      <span>{depositValidation.infoNote}</span>
                    </div>
                  </div>
                ) : (
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="font-semibold">
                      Garantie conforme à la Loi ivoirienne n° 2019-576 (Art. 416 : plafonné à 2 mois maximum).
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* 3. Clauses Réellement Saisies par les Parties (Sections 1, 3, 4) */}
            <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col gap-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="font-black text-slate-900 text-xs uppercase tracking-wider flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-blue-600" />
                  3. Conditions & Clauses Particulières Réellement Saisies
                </span>
                <span className="text-[11px] text-slate-500 font-semibold">
                  Saisie libre au clavier ou dictée vocale par microphone
                </span>
              </div>

              {voiceError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center justify-between gap-3 animate-fadeIn">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{voiceError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setVoiceError(null)}
                    className="p-1 rounded-lg hover:bg-rose-100 text-rose-600 shrink-0"
                    aria-label="Fermer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Owner Conditions */}
              <div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 mb-1.5">
                  <label className="font-bold text-slate-800 text-xs">
                    Conditions Particulières du Propriétaire (obligations, règles maison, stationnement, travaux, etc.)
                  </label>
                  <button
                    type="button"
                    onClick={() => handleToggleVoiceInput('owner')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all shadow-sm shrink-0 self-start sm:self-auto ${listeningField === 'owner'
                        ? 'bg-rose-600 text-white animate-pulse shadow-rose-500/30'
                        : 'bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200'
                      }`}
                    title="Parler au micro pour dicter vos conditions (retranscription automatique)"
                  >
                    {listeningField === 'owner' ? (
                      <>
                        <MicOff className="w-3.5 h-3.5" />
                        <span>Dictée en cours... (Cliquez pour arrêter)</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5 text-blue-600" />
                        <span>Dictée Vocale / Micro</span>
                      </>
                    )}
                  </button>
                </div>
                <textarea
                  rows={5}
                  value={ownerCustomConditions}
                  onChange={(e) => setOwnerCustomConditions(e.target.value)}
                  className="w-full p-3.5 rounded-xl border text-xs leading-relaxed bg-white font-medium focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none min-h-[140px] resize-y"
                  placeholder="Saisissez ou dictez les règles proposées par le propriétaire (respect du voisinage, entretien spécifique, etc.)..."
                />
                {/* Visualiseur de dictée en cours pour le propriétaire */}
                {listeningField === 'owner' && (
                  <div className="mt-1.5 p-3 rounded-xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 animate-fadeIn">
                    <div className="flex items-center gap-2 overflow-hidden">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-ping shrink-0" />
                      <span className="text-[11px] text-rose-900 font-semibold truncate">
                        {interimTranscript ? (
                          <>Retranscription en direct : <span className="font-bold italic">« {interimTranscript} »</span></>
                        ) : (
                          "🎙️ Microphone actif (Zone Propriétaire) — Parlez, la retranscription s'insère ici..."
                        )}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          handleInsertDictationSample(
                            'owner',
                            'Respect strict du calme après 22h et interdiction de percer les carreaux sans accord.'
                          )
                        }
                        className="px-2 py-1 rounded-lg bg-white border border-rose-300 text-rose-700 hover:bg-rose-100 text-[10px] font-bold"
                        title="Tester une phrase dictée"
                      >
                        Exemple dicté
                      </button>
                      <button
                        type="button"
                        onClick={stopActiveVoiceInput}
                        className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-black transition-colors shadow-xs"
                      >
                        Valider & Arrêter
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Tenant Requests */}
              <div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 mb-1.5">
                  <label className="font-bold text-slate-800 text-xs">
                    Demandes Particulières du Locataire (aménagements, paiements, etc.)
                  </label>
                  <button
                    type="button"
                    onClick={() => handleToggleVoiceInput('tenant')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all shadow-sm shrink-0 self-start sm:self-auto ${listeningField === 'tenant'
                        ? 'bg-rose-600 text-white animate-pulse shadow-rose-500/30'
                        : 'bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200'
                      }`}
                    title="Parler au micro pour dicter les demandes du locataire"
                  >
                    {listeningField === 'tenant' ? (
                      <>
                        <MicOff className="w-3.5 h-3.5" />
                        <span>Dictée en cours... (Cliquez pour arrêter)</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5 text-blue-600" />
                        <span>Dictée Vocale / Micro</span>
                      </>
                    )}
                  </button>
                </div>
                <textarea
                  rows={5}
                  value={tenantCustomRequests}
                  onChange={(e) => setTenantCustomRequests(e.target.value)}
                  className="w-full p-3.5 rounded-xl border text-xs leading-relaxed bg-white font-medium focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none min-h-[140px] resize-y"
                  placeholder="Saisissez ou dictez les demandes particulières du locataire (aménagements convenus, modes et dates de paiement convenus, etc.)..."
                />
                {/* Visualiseur de dictée en cours pour le locataire */}
                {listeningField === 'tenant' && (
                  <div className="mt-1.5 p-3 rounded-xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 animate-fadeIn">
                    <div className="flex items-center gap-2 overflow-hidden">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-ping shrink-0" />
                      <span className="text-[11px] text-rose-900 font-semibold truncate">
                        {interimTranscript ? (
                          <>Retranscription en direct : <span className="font-bold italic">« {interimTranscript} »</span></>
                        ) : (
                          "🎙️ Microphone actif (Zone Locataire) — Parlez, le texte s'insère uniquement ici..."
                        )}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          handleInsertDictationSample(
                            'tenant',
                            'Option de règlement par Wave ou Orange Money au plus tard le 05 du mois.'
                          )
                        }
                        className="px-2 py-1 rounded-lg bg-white border border-rose-300 text-rose-700 hover:bg-rose-100 text-[10px] font-bold"
                        title="Tester une phrase dictée"
                      >
                        Exemple dicté
                      </button>
                      <button
                        type="button"
                        onClick={stopActiveVoiceInput}
                        className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-black transition-colors shadow-xs"
                      >
                        Valider & Arrêter
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Property Specific Rules */}
              <div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 mb-1.5">
                  <label className="font-bold text-slate-800 text-xs">
                    Règles Particulières du Logement & Copropriété (faïence, poubelles, équipements)
                  </label>
                  <button
                    type="button"
                    onClick={() => handleToggleVoiceInput('property')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all shadow-sm shrink-0 self-start sm:self-auto ${listeningField === 'property'
                        ? 'bg-rose-600 text-white animate-pulse shadow-rose-500/30'
                        : 'bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200'
                      }`}
                    title="Parler au micro pour dicter les règles spécifiques au bien"
                  >
                    {listeningField === 'property' ? (
                      <>
                        <MicOff className="w-3.5 h-3.5" />
                        <span>Dictée en cours... (Cliquez pour arrêter)</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5 text-blue-600" />
                        <span>Dictée Vocale / Micro</span>
                      </>
                    )}
                  </button>
                </div>
                <textarea
                  rows={5}
                  value={propertySpecificRules}
                  onChange={(e) => setPropertySpecificRules(e.target.value)}
                  className="w-full p-3.5 rounded-xl border text-xs leading-relaxed bg-white font-medium focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none min-h-[140px] resize-y"
                  placeholder="Saisissez ou dictez les règles spécifiques au bien (protection des revêtements, règles d'usage des communs, etc.)..."
                />
                {/* Visualiseur de dictée en cours pour le logement */}
                {listeningField === 'property' && (
                  <div className="mt-1.5 p-3 rounded-xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 animate-fadeIn">
                    <div className="flex items-center gap-2 overflow-hidden">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-ping shrink-0" />
                      <span className="text-[11px] text-rose-900 font-semibold truncate">
                        {interimTranscript ? (
                          <>Retranscription en direct : <span className="font-bold italic">« {interimTranscript} »</span></>
                        ) : (
                          "🎙️ Microphone actif (Règles Logement) — Parlez, le texte s'insère ici..."
                        )}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          handleInsertDictationSample(
                            'property',
                            'Interdiction de percer les carreaux de faïence et respect du tri dans le local poubelle.'
                          )
                        }
                        className="px-2 py-1 rounded-lg bg-white border border-rose-300 text-rose-700 hover:bg-rose-100 text-[10px] font-bold"
                        title="Tester une phrase dictée"
                      >
                        Exemple dicté
                      </button>
                      <button
                        type="button"
                        onClick={stopActiveVoiceInput}
                        className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-black transition-colors shadow-xs"
                      >
                        Valider & Arrêter
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* BOUTON OFFICIEL : ANALYSE & REFORMULATION JURIDIQUE DES PHRASES DICTÉES (Points 4 & 5) */}
              <div className="mt-3 p-4 rounded-2xl bg-gradient-to-r from-blue-50 via-indigo-50 to-emerald-50 border-2 border-blue-200 shadow-sm flex flex-col gap-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start sm:items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-black shadow shrink-0">
                      <Scale className="w-5 h-5 text-amber-300" />
                    </div>
                    <div>
                      <h4 className="font-black text-slate-900 text-xs sm:text-sm flex items-center gap-1.5 flex-wrap">
                        <span>Analyse, Classement & Reformulation Juridique</span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black border border-emerald-200">
                          Code de la Construction 2019-576 & OHADA
                        </span>
                      </h4>
                      <p className="text-[11px] text-slate-600 font-medium">
                        Comprend vos phrases familières ou dictées, sépare les obligations et les reclasse dans la bonne section.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleRunClauseReorganization}
                    disabled={isReorganizing}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-black text-xs shadow-md flex items-center justify-center gap-2 transition-all transform active:scale-95 cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    <Sparkles className="w-4 h-4 text-amber-300" />
                    <span>{isReorganizing ? 'Analyse en cours...' : 'Analyser & Reformuler les Clauses'}</span>
                  </button>
                </div>

                {/* Audit & Rapport de reformulation */}
                {reorganizationReport && (
                  reorganizationReport.allAlreadyCorrect || reorganizationReport.logs.length === 0 ? (
                    <div className="p-3.5 bg-emerald-50 rounded-xl border border-emerald-300 text-xs flex items-center gap-2.5 text-emerald-900 font-bold animate-fadeIn">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Aucune erreur détectée. Aucun résultat à corriger.</span>
                    </div>
                  ) : (
                    <div className="p-3.5 bg-white rounded-xl border border-blue-200 text-xs flex flex-col gap-3 animate-fadeIn">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          <span className="font-black text-slate-900">
                            Clauses analysées, corrigées et reformulées en français soutenu
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px]">
                          {reorganizationReport.movedCount > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 font-bold">
                              {reorganizationReport.movedCount} clause(s) reclassée(s)
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded-md bg-blue-100 text-blue-900 font-bold">
                            {reorganizationReport.reformulatedCount} clause(s) corrigée(s)
                          </span>
                          {reorganizationReport.correctedViolationsCount > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white font-bold">
                              {reorganizationReport.correctedViolationsCount} erreur(s) légale(s) signalée(s)
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Détail des clauses traitées */}
                      <div className="flex flex-col gap-2 max-h-60 overflow-y-auto pr-1">
                        {reorganizationReport.logs.map((log, idx) => {
                          const isLegalError =
                            log.caseCategory === 'C' ||
                            log.caseCategory === 'D' ||
                            log.isCorrectedAbuse ||
                            log.hasLegalViolation;
                          return (
                            <div
                              key={idx}
                              className={`p-3 rounded-xl border text-[11px] flex flex-col gap-1.5 ${
                                isLegalError
                                  ? 'bg-rose-50 border-2 border-rose-500 text-rose-950 shadow-xs'
                                  : log.caseCategory === 'B'
                                  ? 'bg-blue-50/70 border-blue-200 text-blue-950'
                                  : 'bg-emerald-50/60 border-emerald-200 text-emerald-950'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className={`font-extrabold ${isLegalError ? 'text-rose-900' : 'text-slate-800'}`}>
                                  {log.assignedField === 'owner'
                                    ? '→ Conditions Propriétaire'
                                    : log.assignedField === 'tenant'
                                      ? '→ Demandes Locataire'
                                      : '→ Règles Copropriété'}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  {log.caseCategory && (
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                        isLegalError
                                          ? 'bg-rose-600 text-white border border-rose-700'
                                          : log.caseCategory === 'B'
                                          ? 'bg-blue-100 text-blue-800 border border-blue-300'
                                          : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                      }`}
                                    >
                                      {log.caseLabel || `Cas ${log.caseCategory}`}
                                    </span>
                                  )}
                                  {log.legalCitation && (
                                    <span className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                                      isLegalError
                                        ? 'bg-rose-100 text-rose-900 border-rose-300 font-bold'
                                        : 'text-slate-600 bg-white/80'
                                    }`}>
                                      {log.legalCitation}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className={`${isLegalError ? 'text-rose-700' : 'text-slate-500'} line-through text-[10.5px]`}>
                                Phrase d'origine : « {log.rawText} »
                              </div>
                              <div className={`font-bold ${isLegalError ? 'text-rose-950' : 'text-slate-900'}`}>
                                {log.caseCategory === 'D'
                                  ? `Non retenue (illicite) : ${log.reformulatedText}`
                                  : `Reformulation légale : ${log.reformulatedText}`}
                              </div>
                              {log.abuseReason && (
                                <div className="text-[10.5px] font-bold text-rose-800 bg-white/90 p-2 rounded-lg border border-rose-300 mt-0.5">
                                  ⚠️ {log.abuseReason}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t text-[11px]">
                        <span className="text-slate-500">
                          Les zones ci-dessus ont été mises à jour avec les clauses corrigées et reformulées en français soutenu.
                        </span>
                        <button
                          type="button"
                          onClick={handleRestoreOriginalClauses}
                          className="text-blue-600 hover:text-blue-800 font-bold underline"
                        >
                          Rétablir le texte brut initial
                        </button>
                      </div>
                    </div>
                  )
                )}
              </div>
            </div>

            {/* 4. MODULE D'ANALYSE JURIDIQUE LOCATRUST (Sections 5 à 14) */}
            <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col gap-4">

              {/* En-tête de l'analyse avec régime et sources */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center font-black">
                      <Scale className="w-4 h-4" />
                    </span>
                    <div>
                      <h4 className="font-black text-slate-900 text-xs sm:text-sm">
                        Analyse Juridique des Clauses Réellement Saisies
                      </h4>
                      <span className="text-[11px] text-slate-500 font-semibold">
                        Régime : <strong className="text-blue-700">{analysisReport.legalRegimeLabel}</strong>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-[11px] font-black flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    {compliantClauses.length} Conforme(s)
                  </span>
                  {toVerifyClauses.length > 0 && (
                    <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 text-[11px] font-black flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                      {toVerifyClauses.length} À vérifier
                    </span>
                  )}
                  {blockingClauses.length > 0 ? (
                    <span className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-black flex items-center gap-1 animate-pulse">
                      <AlertTriangle className="w-3.5 h-3.5 text-white" />
                      {blockingClauses.length} Bloquante(s)
                    </span>
                  ) : (
                    <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-black">
                      0 Bloquante
                    </span>
                  )}
                </div>
              </div>


              {/* SECTION 5 DU CAHIER DES CHARGES : INTERFACE DES ANOMALIES JURIDIQUES DÉTECTÉES */}
              {blockingClauses.length > 0 && (
                <div className="flex flex-col gap-3">
                  <span className="font-black text-rose-900 text-xs uppercase tracking-wider flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-rose-600" />
                    Anomalies Juridiques Réellement Détectées ({blockingClauses.length})
                  </span>

                  {blockingClauses.map((clause) => (
                    <div
                      key={clause.id}
                      className="p-4 sm:p-5 rounded-2xl border-2 border-rose-400 bg-rose-50/90 flex flex-col gap-3.5 text-xs shadow-sm transition-all"
                    >
                      {/* Header carte anomalie */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <div className="p-2 rounded-xl bg-rose-600 text-white shrink-0 mt-0.5">
                            <AlertTriangle className="w-5 h-5" />
                          </div>
                          <div>
                            <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1">
                              ⚠️ {(clause as any).alertLevelLabel || (clause.alertLevel ? `NIVEAU ${clause.alertLevel} - NON-CONFORMITÉ` : 'NIVEAU 3 - NON-CONFORMITÉ')}
                            </span>
                            <h4 className="text-sm font-black text-rose-950 mt-1">{clause.title}</h4>
                            <span className="text-[11px] font-extrabold text-rose-700">
                              Partie concernée : {clause.sourceParty === 'proprietaire' ? 'Propriétaire (Bailleur)' : clause.sourceParty === 'locataire' ? 'Locataire (Preneur)' : clause.sourceParty === 'financier' ? 'Conditions Financières (Bailleur)' : 'Règlement du Logement'}
                            </span>
                          </div>
                        </div>
                        <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded-lg bg-rose-200 text-rose-900 shrink-0">
                          🔴 Bloquant
                        </span>
                      </div>

                      {/* Clause exacte détectée */}
                      <div className="p-3 bg-white rounded-xl border border-rose-200 flex flex-col gap-1">
                        <span className="text-[10px] font-extrabold text-slate-500 uppercase">Clause réellement écrite par le propriétaire :</span>
                        <p className="font-bold text-slate-900 text-xs italic">« {clause.rawText} »</p>
                      </div>

                      {/* Interprétation comprise */}
                      {clause.understoodMeaning && (
                        <div className="p-3 bg-blue-50/80 rounded-xl border border-blue-200 flex flex-col gap-1">
                          <span className="text-[10px] font-extrabold text-blue-900 uppercase flex items-center gap-1">
                            <Sparkles className="w-3 h-3 text-blue-600" /> Interprétation comprise par le système :
                          </span>
                          <p className="font-bold text-blue-950 text-xs">{clause.understoodMeaning}</p>
                        </div>
                      )}

                      {/* Règle juridique concernée */}
                      <div className="p-3 rounded-xl bg-rose-100/70 border border-rose-200 text-[11px] flex flex-col gap-1">
                        <span className="font-black text-rose-900 uppercase text-[10px] flex items-center gap-1.5">
                          <Scale className="w-3.5 h-3.5 text-rose-700" /> Règle juridique concernée :
                        </span>
                        <span className="font-bold text-slate-900">{clause.legalBasis.law}</span>
                        <span className="text-slate-700 font-semibold">{clause.legalBasis.article} • {clause.legalBasis.sourceHierarchy}</span>
                      </div>

                      {/* Explication du problème */}
                      <div className="flex flex-col gap-1">
                        <span className="text-[10px] font-extrabold text-slate-600 uppercase">Explication du problème détecté :</span>
                        <p className="text-xs text-rose-950 font-medium leading-relaxed bg-white/70 p-2.5 rounded-xl border border-rose-200">
                          {clause.explanation}
                        </p>
                      </div>

                      {/* Correction proposée */}
                      {clause.proposedCorrection && (
                        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-[11px] flex flex-col gap-1">
                          <span className="font-black text-emerald-900 uppercase text-[10px] flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-emerald-600" /> Correction proposée :
                          </span>
                          <span className="font-bold text-emerald-950">« {clause.proposedCorrection} »</span>
                        </div>
                      )}

                      {/* Actions : Corriger ou Supprimer */}
                      {editingClauseId === clause.id ? (
                        <div className="p-3.5 bg-white rounded-xl border border-rose-300 flex flex-col gap-2.5 animate-fadeIn">
                          <span className="font-black text-slate-900 text-xs">Modifier directement le texte de la clause :</span>
                          <textarea
                            rows={3}
                            value={editingText}
                            onChange={(e) => setEditingText(e.target.value)}
                            className="w-full p-2.5 rounded-lg border border-slate-300 text-xs font-medium focus:ring-2 focus:ring-blue-500 outline-none"
                          />
                          {clause.proposedCorrection && (
                            <button
                              type="button"
                              onClick={() => setEditingText(clause.proposedCorrection || '')}
                              className="text-[11px] text-blue-700 hover:text-blue-900 font-bold text-left underline flex items-center gap-1"
                            >
                              <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                              Utiliser la correction légale proposée : "{clause.proposedCorrection}"
                            </button>
                          )}
                          <div className="flex items-center justify-end gap-2 pt-2 border-t">
                            <button
                              type="button"
                              onClick={() => setEditingClauseId(null)}
                              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs"
                            >
                              Annuler
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveClauseEdit(clause, editingText)}
                              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-sm flex items-center gap-1"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Enregistrer et Réanalyser
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-rose-200">
                          <button
                            type="button"
                            onClick={() => handleDeleteClause(clause)}
                            className="px-3.5 py-2 rounded-xl bg-white hover:bg-rose-100 text-rose-700 border border-rose-300 font-black text-xs transition-colors flex items-center gap-1.5 shadow-sm"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>SUPPRIMER</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setEditingClauseId(clause.id);
                              setEditingText(clause.proposedCorrection || clause.rawText);
                            }}
                            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs transition-colors shadow-sm flex items-center gap-1.5"
                          >
                            <PenTool className="w-3.5 h-3.5" />
                            <span>CORRIGER</span>
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Clauses à vérifier */}
              {toVerifyClauses.length > 0 && (
                <div className="flex flex-col gap-2">
                  <span className="font-bold text-amber-900 text-xs uppercase tracking-wider flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 text-amber-600" />
                    Points d'Attention Juridique ({toVerifyClauses.length})
                  </span>
                  {toVerifyClauses.map((clause) => (
                    <div
                      key={clause.id}
                      className="p-3.5 rounded-xl border border-amber-300 bg-amber-50/70 text-xs flex flex-col gap-2"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <span className="px-2 py-0.5 rounded-md bg-amber-500 text-white text-[9px] font-black uppercase tracking-wider mr-2 inline-block">
                            {(clause as any).alertLevelLabel || (clause.alertLevel ? `NIVEAU ${clause.alertLevel} - AVERTISSEMENT` : 'NIVEAU 2 - AVERTISSEMENT')}
                          </span>
                          <span className="font-black text-slate-900">{clause.title}</span>
                        </div>
                        <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-amber-200 text-amber-900">
                          À vérifier
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-700 font-medium">{clause.explanation}</p>
                      <span className="text-[10px] text-slate-500 font-bold">Réf : {clause.legalBasis.law} ({clause.legalBasis.article})</span>
                    </div>
                  ))}
                </div>
              )}


              {/* SECTION 13 DU CAHIER DES CHARGES : ÉTAT GLOBAL DE L'ANALYSE */}
              {analysisReport.isGlobalCompliant ? (
                <div className="p-5 rounded-2xl bg-emerald-50 border-2 border-emerald-400 text-emerald-950 flex flex-col gap-3 animate-fadeIn shadow-sm">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
                      <div>
                        <span className="font-black text-sm uppercase tracking-wide block text-emerald-950">
                          ✓ ANALYSE TERMINÉE — AUCUNE ANOMALIE DÉTECTÉE
                        </span>
                        <span className="text-xs font-semibold text-emerald-800">
                          Le propriétaire peut continuer la génération du bail en toute sécurité.
                        </span>
                      </div>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-emerald-600 text-white text-xs font-black self-start sm:self-auto shadow-sm">
                      100% Conforme
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-emerald-200 text-xs font-bold text-emerald-900">
                    <div className="flex items-center gap-1.5 bg-white/80 p-2 rounded-lg border border-emerald-200">
                      <Check className="w-4 h-4 text-emerald-600" />
                      <span>✓ Clause conforme</span>
                    </div>
                    <div className="flex items-center gap-1.5 bg-white/80 p-2 rounded-lg border border-emerald-200">
                      <Check className="w-4 h-4 text-emerald-600" />
                      <span>✓ Règle conforme</span>
                    </div>
                    <div className="flex items-center gap-1.5 bg-white/80 p-2 rounded-lg border border-emerald-200">
                      <Check className="w-4 h-4 text-emerald-600" />
                      <span>✓ Conditions conformes</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-5 rounded-2xl bg-rose-50 border-2 border-rose-400 text-rose-950 flex flex-col gap-2.5 animate-fadeIn shadow-sm">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
                      <span className="font-black text-sm uppercase tracking-wide">
                        ⚠️ ANOMALIE DÉTECTÉE ({analysisReport.blockingCount})
                      </span>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-rose-600 text-white text-xs font-black">
                      Action requise
                    </span>
                  </div>
                  <p className="text-xs font-bold text-rose-900 leading-relaxed">
                    Veuillez corriger ou supprimer la ou les clauses incompatibles avec le droit locatif applicable ci-dessus. L'analyse se relancera automatiquement après chaque modification.
                  </p>
                </div>
              )}

              {/* AVERTISSEMENT LÉGAL OFFICIEL LOCATRUST */}
              <div className="p-3.5 bg-white/90 rounded-xl border border-slate-200 text-[11px] text-slate-600 flex items-start gap-2.5 leading-relaxed">
                <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-black text-slate-800 block text-[10px] uppercase tracking-wider mb-0.5">
                    Avertissement Légal Officiel LocaTrust
                  </span>
                  <p className="text-[11px] text-slate-600 font-medium">
                    {(analysisReport as any)?.disclaimer || "LocaTrust est un assistant technologique d'aide à la rédaction et à la vérification de conformité contractuelle. Il ne se substitue ni au conseil d'un professionnel du droit habilité (avocat, notaire, commissaire de justice), ni au pouvoir souverain d'appréciation des juridictions ivoiriennes et communautaires compétentes."}
                  </p>
                </div>
              </div>
            </div>

            {/* BOUTON « VALIDER ET CONTINUER » (Section 8) */}
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 sm:gap-3 pt-3 border-t">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 text-center transition-colors"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={!analysisReport.isGlobalCompliant}
                className={`px-6 py-3 rounded-xl text-white font-extrabold text-xs shadow-lg flex items-center justify-center gap-2 transition-all ${!analysisReport.isGlobalCompliant
                    ? 'bg-slate-400 cursor-not-allowed opacity-75'
                    : 'bg-blue-600 hover:bg-blue-500 cursor-pointer shadow-blue-500/25'
                  }`}
              >
                {analysisReport.isGlobalCompliant ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                    <span>VALIDER ET CONTINUER</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>VALIDER ET CONTINUER (Bloqué - {analysisReport.blockingCount} anomalie{analysisReport.blockingCount > 1 ? 's' : ''})</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}


        {/* STEP 2: PRE-GENERATION VERIFICATION SCREEN (Prompt 6) */}
        {currentStep === 'verification' && (
          <div className="flex flex-col gap-6 text-xs">
            <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col gap-6">

              <div className="flex items-center justify-between border-b pb-4">
                <div className="flex flex-col">
                  <span className="text-base font-black text-slate-900">Rapport de Conformité LocaTrust</span>
                  <span className="text-xs text-slate-500">Vérification intégrale des règles légales et des clauses saisies</span>
                </div>
                <span className="px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-black flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4" /> Bail Prêt à la Génération
                </span>
              </div>

              {/* Summary Checklist */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl bg-white border border-slate-200 flex flex-col gap-1">
                  <span className="text-[10px] font-extrabold text-slate-400 uppercase">PARTIES & LOCALISATION</span>
                  <span className="font-black text-slate-900">{ownerName} & {tenantName}</span>
                  <span className="text-[11px] text-slate-600 font-semibold">{propertyTitle}</span>
                  <span className="text-[10px] text-blue-700 font-bold">{propertyAddress}</span>
                </div>
                <div className="p-4 rounded-xl bg-white border border-slate-200 flex flex-col gap-1">
                  <span className="text-[10px] font-extrabold text-slate-400 uppercase">LOYER & CAUTION</span>
                  <span className="font-black text-blue-700">{formatFCFA(rent)} / mois</span>
                  <span className="text-[11px] text-slate-500">Caution : {formatFCFA(rent * cautionMonths)} ({cautionMonths} mois)</span>
                  <span className="text-[10px] text-emerald-700 font-bold">Avance : {advanceMonths} mois (Conforme Art. 415)</span>
                </div>
                <div className="p-4 rounded-xl bg-white border border-slate-200 flex flex-col gap-1">
                  <span className="text-[10px] font-extrabold text-slate-400 uppercase">ANALYSE JURIDIQUE</span>
                  <span className="font-black text-emerald-700">✓ 100% Conforme ({compliantClauses.length} clause{compliantClauses.length > 1 ? 's' : ''})</span>
                  <span className="text-[11px] text-slate-600 font-medium">
                    {leaseType === 'habitation'
                      ? 'Code de la Construction (Loi n°2019-576)'
                      : 'Bail Professionnel (OHADA AUDCG)'}
                  </span>
                  <span className="text-[10px] text-emerald-600 font-bold">0 anomalie bloquante</span>
                </div>
              </div>

              {/* Status Verification Bullet Checklist */}
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-col gap-2 text-emerald-950 font-bold">
                <span className="flex items-center gap-2 text-sm font-black">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  ✓ Informations complètes du bailleur, locataire et localisation ({propertyCity}{propertyCommune ? `, ${propertyCommune}` : ''})
                </span>
                <span className="flex items-center gap-2 text-sm font-black">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  ✓ {analysisReport.categories.length} catégories juridiques analysées et validées
                </span>
                <span className="flex items-center gap-2 text-sm font-black">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  ✓ Respect strict des dispositions impératives ({leaseType === 'habitation' ? 'Loi n° 2019-576' : 'OHADA AUDCG'})
                </span>
              </div>

            </div>

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5 sm:gap-3 pt-3 border-t">
              <button
                type="button"
                onClick={() => setCurrentStep('form')}
                className="px-4 py-2.5 rounded-xl bg-slate-100 font-bold text-slate-700 text-center"
              >
                &laquo; Modifier le Formulaire
              </button>

              <button
                type="button"
                onClick={handleProceedToPreview}
                className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-xs shadow-lg flex items-center justify-center gap-2"
              >
                <FileText className="w-4 h-4" />
                <span>Générer le Contrat de Bail Final 41-Points</span>
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: 41-POINT FULL CONTRACT RENDER WITH ALL SECTIONS & ARTICLES (Prompts 4 & 5) */}
        {currentStep === 'preview' && (
          <div className="flex flex-col gap-6 text-xs">
            {/* The Document Sheet */}
            <div className="p-6 sm:p-10 rounded-3xl border border-slate-200 bg-white font-sans text-slate-800 shadow-xl flex flex-col gap-6 relative">

              {/* Header Banner inside Document */}
              <div className="flex items-start justify-between border-b pb-6">
                <div>
                  {isAgency ? (
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-blue-600 text-white flex items-center justify-center font-black shadow-md">
                        <Building2 className="w-6 h-6" />
                      </div>
                      <div className="flex flex-col">
                        <span className="text-xl font-black text-slate-900 tracking-tight">{ownerName}</span>
                        <span className="text-xs text-blue-600 font-extrabold uppercase tracking-wider">Agence Immobilière Agréée</span>
                      </div>
                    </div>
                  ) : (
                    <Logo size="md" variant="light" showSubtitle={true} />
                  )}
                </div>

                <div className="flex flex-col sm:flex-row items-end sm:items-center gap-3.5">
                  <div className="flex flex-col items-end gap-1 text-right">
                    <span className="text-lg sm:text-xl font-black text-blue-900 tracking-tight">CONTRAT DE BAIL</span>
                    <span className="px-3 py-1 rounded-md bg-amber-500 text-slate-950 text-xs font-black shadow-sm">
                      N° {contractNumber}
                    </span>
                    <span className="text-[11px] text-slate-600 font-bold">
                      Durée : <strong>{durationMonths} mois</strong> • Début : <strong>{startDate}</strong>
                    </span>
                  </div>

                  {/* QR Code officiel LocaTrust - Grand format HD & scannable */}
                  <div
                    onClick={() => setShowQrZoomModal(true)}
                    className="p-2 bg-white border-2 border-blue-400/50 hover:border-blue-600 rounded-2xl shadow-sm hover:shadow-md flex flex-col items-center gap-1 cursor-pointer transition-all group shrink-0"
                    title="Cliquer pour agrandir le QR Code ou tester le scan"
                  >
                    <div className="w-24 h-24 sm:w-28 sm:h-28 bg-white p-1 rounded-xl flex items-center justify-center">
                      <img
                        src={getLocaTrustVerificationQR(`/verify/contrat/${contractNumber}`, 320)}
                        alt={`Authentification QR Code Officiel LocaTrust ${contractNumber}`}
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="flex flex-col items-center text-center">
                      <span className="text-[10px] font-black text-blue-900 uppercase tracking-tight flex items-center gap-1 group-hover:text-blue-700">
                        <QrCode className="w-3 h-3 text-blue-600" />
                        Scanner Authenticité
                      </span>
                      <span className="text-[9px] text-slate-400 font-semibold">
                        Caméra Mobile (ISO 18004)
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Entre les soussignés */}
              <div className="flex flex-col gap-4">
                <span className="text-xs font-bold text-slate-500 italic">Entre les soussignés :</span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Bailleur / Agence */}
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col gap-1 text-xs">
                    <span className="text-[11px] font-black text-slate-900 uppercase tracking-wide">
                      {isAgency ? 'LA SOCIÉTÉ IMMOBILIÈRE (MANDATAIRE) :' : 'LE PROPRIÉTAIRE (BAILLEUR) :'}
                    </span>
                    <span className="text-slate-700"><strong>Nom :</strong> {ownerName}</span>
                    <span className="text-slate-700"><strong>Téléphone :</strong> {ownerPhone || 'Non renseigné'}</span>
                    <span className="text-slate-700"><strong>Email :</strong> {ownerEmail || user?.email || 'contact@locatrust.ci'}</span>
                    <span className="text-slate-700"><strong>Adresse :</strong> {ownerAddress || 'Abidjan - Côte d\'Ivoire'}</span>
                    <span className="text-slate-700"><strong>Pièce d'identité :</strong> {ownerCni ? `CNI / RCCM N° ${ownerCni}` : 'Identité certifiée'}</span>
                  </div>

                  {/* Locataire */}
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col gap-1 text-xs">
                    <span className="text-[11px] font-black text-slate-900 uppercase tracking-wide">
                      LE LOCATAIRE (PRENEUR) :
                    </span>
                    <span className="text-slate-700"><strong>Nom :</strong> {tenantName}</span>
                    <span className="text-slate-700"><strong>Téléphone :</strong> {tenantPhone || 'Non renseigné'}</span>
                    <span className="text-slate-700"><strong>Email :</strong> {tenantEmail || 'Non renseigné'}</span>
                    <span className="text-slate-700"><strong>Adresse :</strong> {tenantAddress || 'Abidjan - Côte d\'Ivoire'}</span>
                    <span className="text-slate-700"><strong>Pièce d'identité :</strong> {tenantCni ? `CNI N° ${tenantCni}` : 'En cours de vérification'}</span>
                  </div>
                </div>

                <span className="text-xs font-bold text-slate-500 italic">Il a été convenu et arrêté ce qui suit :</span>
              </div>

              {/* ARTICLE 1 : DÉSIGNATION DU BIEN AVEC PHOTO */}
              <div className="flex flex-col gap-3">
                <span className="font-black text-blue-900 text-xs uppercase tracking-wide">
                  ARTICLE 1 : DÉSIGNATION DU BIEN
                </span>
                <p className="text-xs text-slate-700 leading-relaxed">
                  M./Mme <strong>{ownerName}</strong>, ci-après dénommé(e) « le Bailleur », donne en location à M./Mme <strong>{tenantName}</strong>, ci-après dénommé(e) « le Preneur », qui accepte, le bien immobilier désigné ci-après :
                </p>

                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row gap-4 items-center">
                  <img
                    src={
                      propertyPhotos && propertyPhotos.length > 0 && propertyPhotos[0]
                        ? propertyPhotos[0]
                        : 'https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=600&q=80'
                    }
                    alt={propertyTitle || 'Bien immobilier'}
                    className="w-full sm:w-44 h-32 rounded-xl object-cover border shrink-0"
                  />
                  <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs text-slate-700">
                    <div><strong>Type :</strong> {propertyTitle}</div>
                    <div><strong>Localisation :</strong> {propertyAddress}</div>
                    <div><strong>Surface réelle :</strong> {propertySurface ? `${propertySurface} m²` : 'Non renseignée'}</div>
                    <div>
                      <strong>Composition :</strong>{' '}
                      {[
                        propertyRooms ? `${propertyRooms} pièce(s)` : null,
                        propertyBedrooms ? `${propertyBedrooms} chambre(s)` : null,
                        propertyBathrooms ? `${propertyBathrooms} salle(s) d'eau` : null
                      ]
                        .filter(Boolean)
                        .join(', ') || 'Logement complet aménagé'}
                    </div>
                    <div className="sm:col-span-2">
                      <strong>Équipements déclarés :</strong>{' '}
                      {declaredEquipments.trim()}
                    </div>
                    <div className="sm:col-span-2"><strong>Usage :</strong> {propertyDestination}</div>
                  </div>
                </div>
              </div>

              {/* ARTICLE 2 : DURÉE */}
              <div className="flex flex-col gap-1 text-xs text-slate-700">
                <span className="font-black text-blue-900 uppercase tracking-wide">
                  ARTICLE 2 : DURÉE
                </span>
                <p className="leading-relaxed">
                  Le présent contrat est conclu pour une durée déterminée de <strong>{durationMonths} mois</strong>, commençant le <strong>{startDate}</strong>. Il se renouvelle tacitement par période de même durée sauf dénonciation par l'une des parties dans les conditions prévues à l'article 8.
                </p>
              </div>

              {/* ARTICLES 3, 4, 5 : CONDITIONS FINANCIÈRES (AVEC PILLS ORANGE EXACTES) */}
              <div className="flex flex-col gap-3">

                {/* Article 3 : Loyer */}
                <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50/50 flex items-center justify-between gap-4">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-black text-slate-900 text-xs">ARTICLE 3 : LOYER</span>
                    <span className="text-xs text-slate-600">
                      Le locataire s'engage à payer au bailleur un loyer mensuel payable le <strong>{dueDay < 10 ? '0' + dueDay : dueDay} de chaque mois</strong> (1ère échéance le <strong>{(() => {
                        const sObj = parseDateSafe(startDate);
                        const firstDue = new Date(sObj.getFullYear(), sObj.getMonth() + 1, 1);
                        const maxDay = new Date(firstDue.getFullYear(), firstDue.getMonth() + 1, 0).getDate();
                        firstDue.setDate(Math.min(dueDay, maxDay));
                        return firstDue.toLocaleDateString('fr-FR');
                      })()}</strong>). Tout paiement avant cette date est comptabilisé en avance ; passé ce jour, le loyer est en retard.
                    </span>
                    <span className="text-[11px] text-slate-500">Mode de paiement accepté : Mobile Money (Orange Money, MTN Money, Wave) ou virement bancaire.</span>
                  </div>
                  <span className="text-base font-black text-amber-700 bg-white px-4 py-2 rounded-xl border border-amber-300 shadow-sm shrink-0">
                    {formatFCFA(rent)}
                  </span>
                </div>

                {/* Article 4 : Caution */}
                <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50/50 flex items-center justify-between gap-4">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-black text-slate-900 text-xs">ARTICLE 4 : CAUTION (DÉPÔT DE GARANTIE)</span>
                    <span className="text-xs text-slate-600">À la signature du présent contrat, le locataire verse au bailleur une caution (plafonné à 2 mois max, Art. 416).</span>
                    <span className="text-[11px] text-slate-500">Cette caution sera restituée dans un délai maximal d'un (01) mois après la fin du bail, déduction faite des réparations locatives. Reçu N° {cautionReceiptNumber}.</span>
                  </div>
                  <span className="text-base font-black text-amber-700 bg-white px-4 py-2 rounded-xl border border-amber-300 shadow-sm shrink-0">
                    {formatFCFA(rent * cautionMonths)}
                  </span>
                </div>

                {/* Article 5 : Charges */}
                <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-black text-slate-900 text-xs">
                      {chargesAmount > 0 ? "ARTICLE 5 : PROVISION SUR CHARGES LOCATIVES D'USAGE" : "ARTICLE 5 : CHARGES (AUCUNE PROVISION EXIGÉE)"}
                    </span>
                    <span className="text-xs text-slate-600">
                      {chargesAmount > 0
                        ? "Le locataire paiera en plus du loyer, une provision sur charges (eau, électricité parties communes, ordures). Décompte annuel et régularisation sur justificatifs."
                        : "Aucune provision sur charges n'est exigée du preneur (charges comprises dans le loyer ou abonnement direct auprès des concessionnaires CIE / SODECI)."}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {chargesAmount > 0
                        ? "Les impôts fonciers et taxes grevant la propriété foncière demeurent à la charge exclusive du bailleur (Art. 417)."
                        : "Les taxes et impôts fonciers incombent intégralement au bailleur."}
                    </span>
                  </div>
                  <span className="text-base font-black text-amber-700 bg-white px-4 py-2 rounded-xl border border-amber-300 shadow-sm shrink-0 self-end sm:self-center">
                    {chargesAmount > 0 ? `${formatFCFA(chargesAmount)} / mois` : "Aucune provision exigée"}
                  </span>
                </div>

              </div>

              {/* ARTICLE 6 & 7 : OBLIGATIONS DES PARTIES */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/80 flex flex-col gap-1.5 text-xs">
                  <span className="font-black text-blue-900 uppercase tracking-wide">
                    ARTICLE 6 : OBLIGATIONS DU LOCATAIRE
                  </span>
                  <ul className="list-disc pl-4 space-y-1 text-slate-600 text-[11px]">
                    <li>Payer le loyer et les charges aux dates convenues.</li>
                    <li>User paisiblement des lieux en bon père de famille.</li>
                    <li>Entretenir le logement et effectuer les petites réparations.</li>
                    <li>Ne pas transformer les lieux sans l'accord écrit du bailleur.</li>
                    <li>Informer le bailleur de tout sinistre ou dommage.</li>
                    <li>Respecter le règlement intérieur et le voisinage.</li>
                    <li>Restituer les lieux en bon état à la fin du contrat.</li>
                  </ul>
                </div>

                <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/80 flex flex-col gap-1.5 text-xs">
                  <span className="font-black text-blue-900 uppercase tracking-wide">
                    ARTICLE 7 : OBLIGATIONS DU PROPRIÉTAIRE
                  </span>
                  <ul className="list-disc pl-4 space-y-1 text-slate-600 text-[11px]">
                    <li>Remettre au locataire un logement en bon état et décent.</li>
                    <li>Assurer la jouissance paisible des lieux.</li>
                    <li>Effectuer les grosses réparations nécessaires (structure, toiture).</li>
                    <li>Maintenir le logement en état d'habitabilité conforme.</li>
                    <li>Respecter la vie privée du locataire.</li>
                    <li>Fournir les quittances de paiement après chaque encaissement.</li>
                  </ul>
                </div>
              </div>

              {/* ARTICLE 8 : CONDITIONS PARTICULIÈRES RÉELLEMENT CONVENUES ET REFORMULÉES */}
              {compliantClauses.filter(c => c.fieldSource !== 'advanceMonths' && c.fieldSource !== 'cautionMonths').length > 0 && (
                <div className="p-4 rounded-2xl border border-blue-200 bg-blue-50/50 flex flex-col gap-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-black text-blue-900 uppercase tracking-wide block">
                      ARTICLE 8 : CONDITIONS PARTICULIÈRES CONVENUES ENTRE LES PARTIES
                    </span>
                    <span className="text-[10px] font-black text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded">
                      ✓ Validées et reformulées en droit
                    </span>
                  </div>
                  <p className="text-slate-600 text-[11px]">
                    Dans le cadre de la liberté contractuelle et en conformité stricte avec les dispositions d'ordre public de la {leaseType === 'habitation' ? 'Loi n° 2019-576' : 'réglementation OHADA AUDCG'}, les parties ont convenu des conditions particulières suivantes, rédigées en termes juridiques :
                  </p>
                  <ul className="list-disc pl-4 space-y-1.5 text-slate-800 text-[11px] font-medium mt-1">
                    {Array.from(
                      new Map(
                        compliantClauses
                          .filter((c) => c.fieldSource !== 'advanceMonths' && c.fieldSource !== 'cautionMonths')
                          .map((c) => {
                            const text = (c.reformulatedText || c.rawText).trim();
                            const key = text.toLowerCase();
                            return [key, { ...c, displayText: text }];
                          })
                      ).values()
                    ).map((c) => (
                      <li key={c.id}>
                        <strong>{c.displayText}</strong>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* ARTICLE 9 & 10 : RÉSILIATION ET LITIGES */}
              <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/80 flex flex-col gap-2 text-xs">
                <div>
                  <span className="font-black text-blue-900 uppercase tracking-wide block">
                    ARTICLE 9 : RÉSILIATION
                  </span>
                  <p className="text-slate-600 text-[11px] mt-0.5">
                    {leaseType === 'professionnel'
                      ? "En cas d'inexécution par le preneur ou le bailleur de ses obligations, la résiliation judiciaire du bail ne peut être poursuivie qu'après mise en demeure par exploit de commissaire de justice restée infructueuse pendant un délai statutaire d'un (1) mois (Article 133 de l'AUDCG OHADA et Article 14 de la Loi n° 2025-221)."
                      : "En cas de manquement grave par l'une des parties à ses obligations, l'autre partie pourra poursuivre la résiliation du bail après mise en demeure par acte extrajudiciaire d'un délai d'un (1) mois restée sans effet, constatée par la juridiction compétente avec concours exclusif d'un Commissaire de Justice (Art. 450 Loi n° 2019-576 et Loi n° 2025-221)."}
                  </p>
                </div>
                <div className="pt-2 border-t border-slate-200">
                  <span className="font-black text-blue-900 uppercase tracking-wide block">
                    ARTICLE 10 : LITIGES & JURIDICTION COMPÉTENTE
                  </span>
                  <p className="text-slate-600 text-[11px] mt-0.5">
                    {leaseType === 'professionnel'
                      ? "Tout litige relatif à l'interprétation ou à l'exécution du présent bail relève de la compétence exclusive de la Juridiction Commerciale compétente (Tribunal de Commerce), conformément aux dispositions de l'Acte Uniforme OHADA portant sur le Droit Commercial Général."
                      : "Tout litige relatif à l'interprétation ou à l'exécution du présent contrat sera soumis à conciliation amiable. À défaut d'accord, il sera porté devant les juridictions civiles compétentes du Tribunal de Première Instance d'Abidjan."}
                  </p>
                </div>
              </div>

              {/* SIGNATURES SECTION WITH EXACT GOLDEN SEAL & SIGNATURES */}
              <div className="pt-6 border-t border-slate-200 flex flex-col gap-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-center">

                  {/* Bailleur / Agence Signature */}
                  <div className="flex flex-col gap-2 p-5 rounded-2xl bg-slate-50 border border-slate-200 text-center">
                    <span className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider">
                      {isAgency ? 'LA SOCIÉTÉ IMMOBILIÈRE' : 'LE PROPRIÉTAIRE (BAILLEUR)'}
                    </span>
                    <span className="font-black text-slate-900 text-xs">{ownerName}</span>

                    <div className="min-h-[70px] flex items-center justify-center my-2 p-2 bg-white rounded-xl border border-slate-200 shadow-inner">
                      {ownerSignatureUrl ? (
                        <img
                          src={ownerSignatureUrl}
                          alt="Signature manuscrite du propriétaire"
                          className="max-h-16 max-w-full object-contain"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => setActiveSigningParty('proprietaire')}
                          className="px-3.5 py-1.5 rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 font-extrabold text-xs flex items-center gap-1.5 transition-all shadow-sm"
                        >
                          <PenTool className="w-3.5 h-3.5" />
                          <span>Signer le contrat (Bailleur)</span>
                        </button>
                      )}
                    </div>

                    {ownerSignatureUrl ? (
                      <span className="text-[10px] font-bold text-emerald-600 flex items-center justify-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Signature manuscrite certifiée
                      </span>
                    ) : (
                      <span className="text-[10px] text-amber-600 font-bold">
                        En attente de signature
                      </span>
                    )}
                  </div>

                  {/* Locataire Signature */}
                  <div className="flex flex-col gap-2 p-5 rounded-2xl bg-slate-50 border border-slate-200 text-center">
                    <span className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider">
                      LE LOCATAIRE (PRENEUR)
                    </span>
                    <span className="font-black text-slate-900 text-xs">{tenantName}</span>

                    <div className="min-h-[70px] flex items-center justify-center my-2 p-2 bg-white rounded-xl border border-slate-200 shadow-inner">
                      {tenantSignatureUrl ? (
                        <img
                          src={tenantSignatureUrl}
                          alt="Signature manuscrite du locataire"
                          className="max-h-16 max-w-full object-contain"
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center p-2.5 text-center bg-slate-100 rounded-xl border border-dashed border-slate-300 w-full">
                          <Lock className="w-4 h-4 text-slate-500 mb-1" />
                          <span className="text-[11px] font-black text-slate-800">
                            Réservé au locataire ({tenantName})
                          </span>
                          <span className="text-[9.5px] text-slate-500 mt-0.5 leading-tight">
                            Le bailleur ne peut pas signer à la place du preneur (Art. 408)
                          </span>
                        </div>
                      )}
                    </div>

                    {tenantSignatureUrl ? (
                      <span className="text-[10px] font-bold text-emerald-600 flex items-center justify-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Signature manuscrite certifiée
                      </span>
                    ) : (
                      <span className="text-[10px] text-amber-600 font-bold">
                        En attente de signature
                      </span>
                    )}
                  </div>

                </div>

                {/* Central Round Official Stamp Seal (Tampon Rond de Certification LocaTrust - Point 2.1) */}
                <div className="mx-auto flex flex-col items-center justify-center my-4 select-none">
                  <div className="w-32 h-32 rounded-full border-2 border-amber-600 border-dashed p-1 flex items-center justify-center text-center bg-gradient-to-b from-amber-50/80 via-white/70 to-amber-50/80 shadow-md relative group">
                    <div className="w-full h-full rounded-full border-2 border-amber-600/90 flex flex-col items-center justify-between p-2.5 bg-white/70">
                      <span className="text-[7.2px] font-black text-amber-800 tracking-wider uppercase leading-tight text-center">
                        RÉPUBLIQUE DE CÔTE D'IVOIRE
                      </span>
                      <div className="flex items-center gap-1 text-[7px] text-amber-600 -my-0.5">
                        <span>★</span>
                        <span>★</span>
                        <span>★</span>
                      </div>
                      <div className="flex flex-col items-center leading-none">
                        <span className="text-[10px] font-black text-slate-900 tracking-tight">
                          LOCATRUST
                        </span>
                        <span className="text-[6.5px] font-extrabold text-amber-700 uppercase mt-0.5">
                          BAIL CONFORME & CERTIFIÉ
                        </span>
                      </div>
                      <span className="text-[5.5px] font-bold text-slate-500 leading-none">
                        {leaseType === 'professionnel' ? 'AUDCG OHADA • LOI 2025-221' : 'LOI N° 2019-576 & 2025-221'}
                      </span>
                      <span className="text-[6.2px] font-black text-amber-800 tracking-wider uppercase leading-none">
                        ABIDJAN • SÉCURITÉ JURIDIQUE
                      </span>
                    </div>
                  </div>
                  <span className="text-[10px] font-black text-slate-500 mt-1.5 uppercase tracking-wider flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-amber-600" /> Sceau Officiel de Certification Numérique
                  </span>
                </div>
              </div>

            </div>

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-3 border-t">
              <button
                type="button"
                onClick={() => setCurrentStep('verification')}
                className="px-4 py-2.5 rounded-xl bg-slate-100 font-bold text-slate-700 text-center"
              >
                &laquo; Retour à la Vérification
              </button>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3">
                {tenantSignatureUrl ? (
                  <button
                    type="button"
                    onClick={handleExportPDF}
                    className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow"
                  >
                    <Download className="w-4 h-4" />
                    <span>Télécharger le contrat final signé</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => alert("Téléchargement bloqué : Le contrat officiel final ne peut pas être téléchargé tant que le locataire n'a pas apposé sa signature.")}
                    className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-400 border border-slate-300 font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-not-allowed"
                    title="Téléchargement bloqué : En attente de signature du locataire"
                  >
                    <Lock className="w-4 h-4 text-amber-600" />
                    <span>Téléchargement bloqué (En attente du locataire)</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isTransmitting}
                  onClick={() => {
                    if (!ownerSignatureUrl) {
                      setTransmitAfterOwnerSignature(true);
                      setActiveSigningParty('proprietaire');
                    } else {
                      handleFinalSignAndTransmit(ownerSignatureUrl);
                    }
                  }}
                  className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-xs shadow-lg flex items-center justify-center gap-2 transition-all hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  <span>{isTransmitting ? 'Transmission en cours...' : 'Transmettre le contrat'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3.5: TRANSMISSION FORM TO TENANT (Dedicated transmission screen) */}
        {currentStep === 'transmission' && (
          <div className="flex flex-col gap-5 py-3 animate-fadeIn max-w-2xl mx-auto w-full">
            {/* Header info */}
            <div className="p-4 rounded-2xl bg-blue-50/80 border border-blue-200 flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-sm mt-0.5">
                <Send className="w-5 h-5" />
              </div>
              <div className="flex flex-col gap-1">
                <h4 className="text-sm font-black text-blue-950">
                  Prêt pour transmission immédiate au locataire
                </h4>
                <p className="text-xs text-blue-800 leading-relaxed">
                  Le contrat de bail 41-points va être envoyé directement dans l'espace de <strong>{tenantName}</strong> avec votre signature et le QR Code légal d'authenticité.
                </p>
              </div>
            </div>

            {/* Document Details Card */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-start gap-4">
              <div className="w-12 h-12 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0 shadow-md">
                <FileText className="w-6 h-6 text-amber-400" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-black text-slate-900 text-sm truncate">
                    {propertyTitle}
                  </h4>
                  <span className="text-xs font-mono font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-lg border border-blue-200 shrink-0">
                    N° {contractNumber}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5 truncate">{propertyAddress}</p>
                <div className="flex flex-wrap items-center gap-3 mt-2 text-xs text-slate-600 font-semibold">
                  <span>Loyer : <strong className="text-slate-900">{formatFCFA(rent)}/mois</strong></span>
                  <span>•</span>
                  <span>Caution : <strong className="text-slate-900">{formatFCFA(effectiveCautionAmount)}</strong></span>
                  <span>•</span>
                  <span>Durée : <strong className="text-slate-900">{durationMonths} mois</strong></span>
                </div>
              </div>
            </div>

            {/* Destinataire Card */}
            <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center font-black text-sm shrink-0">
                  {tenantName ? tenantName.slice(0, 2).toUpperCase() : 'LO'}
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Destinataire (Preneur)</span>
                  <h4 className="text-sm font-black text-slate-900">{tenantName}</h4>
                  <span className="text-xs text-slate-500 font-medium">{tenantPhone} • CNI: {tenantCni}</span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 px-3 py-1 bg-emerald-50 text-emerald-800 rounded-xl text-xs font-bold border border-emerald-200 shrink-0">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>Dossier certifié</span>
              </div>
            </div>

            {/* Signature Status */}
            <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs flex items-center justify-between">
              <div className="flex items-center gap-3">
                <PenTool className="w-5 h-5 text-blue-600" />
                <div>
                  <span className="text-xs font-black text-slate-900 block">Signature du bailleur</span>
                  <span className="text-[11px] text-slate-500 font-medium">
                    {ownerSignatureUrl ? 'Votre signature manuscrite certifiée est apposée.' : 'Signature requise avant la transmission.'}
                  </span>
                </div>
              </div>
              {ownerSignatureUrl ? (
                <span className="px-3 py-1 rounded-xl bg-emerald-100 text-emerald-800 text-xs font-extrabold flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" /> Signé
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveSigningParty('proprietaire')}
                  className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black shadow"
                >
                  Signer maintenant
                </button>
              )}
            </div>

            {/* Actions */}
            <div className="flex items-center justify-between pt-4 border-t gap-3">
              <button
                type="button"
                onClick={() => setCurrentStep('preview')}
                className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition"
              >
                &laquo; Retour à l'aperçu
              </button>

              <button
                type="button"
                disabled={isTransmitting}
                onClick={() => handleFinalSignAndTransmit(ownerSignatureUrl)}
                className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 text-white font-black text-xs shadow-lg flex items-center gap-2 transition-all disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>{isTransmitting ? 'Transmission en cours...' : 'Transmettre le contrat'}</span>
              </button>
            </div>
          </div>
        )}

      </div>

      {/* Interactive Handwritten Signature Modal */}
      {activeSigningParty && (
        <SignatureModal
          isOpen={!!activeSigningParty}
          onClose={() => {
            setTransmitAfterOwnerSignature(false);
            setActiveSigningParty(null);
          }}
          onConfirmSignature={(signatureUrl) => {
            if (activeSigningParty === 'proprietaire') {
              setOwnerSignatureUrl(signatureUrl);
              const shouldAutoTransmit = transmitAfterOwnerSignature;
              setTransmitAfterOwnerSignature(false);
              setActiveSigningParty(null);
              if (shouldAutoTransmit) {
                handleFinalSignAndTransmit(signatureUrl);
              }
            } else {
              setTenantSignatureUrl(signatureUrl);
              setActiveSigningParty(null);
            }
          }}
          signerName={activeSigningParty === 'proprietaire' ? ownerName : tenantName}
          signerRole={activeSigningParty}
          documentTitle="Contrat de Bail d'Habitation 41-Points"
          documentNumber={contractNumber}
        />
      )}

      {/* Modal QR Code Agrandissement & Scan Smartphone Direct */}
      {showQrZoomModal && (
        <div
          className="fixed inset-0 z-[100] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setShowQrZoomModal(false)}
        >
          <div
            className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl border border-slate-200 flex flex-col items-center text-center gap-4 animate-scaleUp"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between w-full">
              <span className="text-xs font-black uppercase tracking-wider text-blue-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                Vérification Officielle LocaTrust
              </span>
              <button
                type="button"
                onClick={() => setShowQrZoomModal(false)}
                className="p-1 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="w-56 h-56 sm:w-64 sm:h-64 bg-white p-3 rounded-2xl border-2 border-slate-200 shadow-inner flex items-center justify-center">
              <img
                src={getLocaTrustVerificationQR(`/verify/contrat/${contractNumber}`, 400)}
                alt={`QR Code officiel agrandi ${contractNumber}`}
                className="w-full h-full object-contain"
              />
            </div>

            <div className="flex flex-col gap-1 text-xs">
              <span className="font-extrabold text-slate-900">
                Pointez la caméra de votre smartphone
              </span>
              <p className="text-[11px] text-slate-500">
                Ce QR Code haute définition certifie l'authenticité légale du contrat <strong>N° {contractNumber}</strong> selon la Loi n° 2019-576.
              </p>
              <span className="text-[11px] font-mono text-blue-700 bg-blue-50 py-1 px-2.5 rounded-lg border border-blue-200 mt-1">
                /verify/contrat/{contractNumber}
              </span>
            </div>

            <a
              href={`/verify/contrat/${contractNumber}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black text-xs shadow-md flex items-center justify-center gap-1.5 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Ouvrir la page de vérification</span>
            </a>
          </div>
        </div>
      )}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};


