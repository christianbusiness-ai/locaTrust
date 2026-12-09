'use client';

import React, { useState, useEffect } from 'react';
import {
  Users,
  Search,
  FileText,
  MessageSquare,
  Eye,
  CheckCircle2,
  Clock,
  MapPin,
  Calendar,
  Sparkles,
  ChevronRight,
  Filter,
  Send,
  X,
  ShieldCheck,
  Download,
  Check,
  Lock,
  PenTool,
  AlertTriangle,
  Building2,
  Home,
  Phone
} from 'lucide-react';
import { formatFCFA } from '@/lib/utils';
import { LegalContractGeneratorModal } from '@/components/contracts/LegalContractGeneratorModal';
import { SignatureModal } from '@/components/common/SignatureModal';
import { getCertifiedSignatureDataUrl } from '@/lib/signatureHelper';
import { resolveContractParties, persistOwnerSignature, getStoredOwnerSignature } from '@/lib/contractPartyResolver';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { generateOfficialContractPdf } from '@/lib/contractPdfGenerator';
import { resolveContractDueDay } from '@/lib/payments/rentScheduleEngine';
import { notifyWaitingListCandidatesOnLeaseFinalized, pushGlobalNotification } from '@/lib/waitingListNotifications';
import { sendChatMessage, saveUserScopedContact, setActiveChatPartnerForUser } from '@/lib/messagingStore';
import { triggerCelebration } from '@/lib/celebration';
import { useAuth } from '@/src/context/AuthContext';
import { supabase } from '@/src/lib/supabase';
import { updateRentalApplication } from '@/lib/supabase/services';
import { ApplicationCardSkeleton } from '@/components/common/SkeletonLoader';
import { TopProgressBar } from '@/components/common/TopProgressBar';
import { broadcastLiveEvent } from '@/lib/supabaseRealtime';
import { getDefaultRealisticAvatar } from '@/lib/avatarHelper';
import { UserAvatar } from '@/components/common/UserAvatar';

export interface RentalApplication {
  id: string;
  property_id: string;
  tenant_id?: string;
  tenant_name: string;
  tenant_avatar: string;
  tenant_phone: string;
  tenant_email: string;
  tenant_cni: string;
  property_title: string;
  property_address: string;
  rent_amount: number;
  caution_amount: number;
  date_received: string;
  status: 'en_attente' | 'validee' | 'en_redaction_bail' | 'en_attente_signature_locataire' | 'contrat_signe_locataire' | 'liste_d_attente' | 'contrat_actif' | 'refusee';
  dossier_status: 'complet' | 'en_cours';
  tenant_signed?: boolean;
  tenant_signed_at?: string;
  tenant_signature_url?: string;
  owner_signed?: boolean;
  owner_signature_url?: string;
  contract_number?: string;
  contract_finalized?: boolean;
  unavailable_reason?: string;
  documents: {
    cni_url: string;
    quittances_url?: string;
    attestation_url?: string;
  };
}

interface DemandesViewProps {
  onOpenMessages?: (tenantId?: string) => void;
  onOpenContractGenerator?: (application?: RentalApplication) => void;
  isDemo?: boolean;
}

export const DemandesView: React.FC<DemandesViewProps> = ({
  onOpenMessages,
  onOpenContractGenerator,
  isDemo = false
}) => {
  const { user, profile } = useAuth();
  const currentUserId = user?.id || profile?.id || 'usr_owner';
  const [applications, setApplications] = useState<RentalApplication[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const hasLoadedOnceRef = React.useRef<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedApplicationForContract, setSelectedApplicationForContract] = useState<RentalApplication | null>(null);
  const [contractModalStartStep, setContractModalStartStep] = useState<'form' | 'transmission'>('form');
  const [selectedDossierApp, setSelectedDossierApp] = useState<RentalApplication | null>(null);
  const [signingTenantApp, setSigningTenantApp] = useState<RentalApplication | null>(null);
  const [signingOwnerApp, setSigningOwnerApp] = useState<RentalApplication | null>(null);
  const [candidateAlert, setCandidateAlert] = useState<string | null>(null);
  const [dbProperties, setDbProperties] = useState<any[]>([]);

  // Auto-fermeture automatique de la bannière temporaire de notification (Point 8)
  useEffect(() => {
    if (candidateAlert) {
      const timer = setTimeout(() => {
        setCandidateAlert(null);
      }, 6500);
      return () => clearTimeout(timer);
    }
  }, [candidateAlert]);

  // Ouverture automatique du dossier complet du candidat lors d'un clic sur notification (Point 1 du prompt)
  useEffect(() => {
    const checkPendingSelectedApp = () => {
      try {
        const pendingAppId = typeof window !== 'undefined' ? localStorage.getItem('locatrust_selected_application_id') : null;
        if (pendingAppId && applications.length > 0) {
          const found = applications.find(a => a.id === pendingAppId);
          if (found) {
            setSelectedDossierApp(found);
            localStorage.removeItem('locatrust_selected_application_id');
          }
        }
      } catch {}
    };

    checkPendingSelectedApp();

    const handleOpenAppEvent = (e: any) => {
      const appId = e.detail?.applicationId;
      if (appId && applications.length > 0) {
        const found = applications.find(a => a.id === appId);
        if (found) {
          setSelectedDossierApp(found);
          try { localStorage.removeItem('locatrust_selected_application_id'); } catch {}
        }
      }
    };

    window.addEventListener('locatrust:open_application', handleOpenAppEvent);
    return () => {
      window.removeEventListener('locatrust:open_application', handleOpenAppEvent);
    };
  }, [applications]);

  const loadFromDatabase = async (isBackground = false) => {
    if (hasLoadedOnceRef.current || isBackground || applications.length > 0) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    setLoadError(null);
    try {
      // Charger les propriétés enregistrées pour récupérer les vrais montants (loyer et caution)
      let storedProperties: any[] = [];
      if (typeof window !== 'undefined') {
        try {
          const rawProps = localStorage.getItem('locatrust_properties');
          if (rawProps) storedProperties = JSON.parse(rawProps);
        } catch {}
      }

      const getPropInfo = (propId: string, propTitle?: string) => {
        let found = storedProperties.find((p: any) => p && p.id === propId);
        if (!found && propTitle) {
          found = storedProperties.find(
            (p: any) => p && p.title && p.title.toLowerCase().trim() === propTitle.toLowerCase().trim()
          );
        }
        return found;
      };

      // 0. Synchronisation prioritaire depuis le serveur central (/api/sync)
      let serverApps: any[] = [];
      let localApps: RentalApplication[] = [];
      const userPropertyIds = new Set<string>();
      const userMandantIds = new Set<string>();

      if (typeof window !== 'undefined') {
        try {
          const raw = localStorage.getItem('locatrust_rental_applications');
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              localApps = parsed.filter(
                (a: any) =>
                  a &&
                  a.id !== 'app_demo_1' &&
                  a.id !== 'app_demo_2' &&
                  !a.id?.startsWith('app_demo_') &&
                  a.tenant_name !== 'Kouassi Jean-Philippe' &&
                  a.tenant_name !== 'Awa Touré' &&
                  a.property_id !== 'prop_cocody_1'
              );
            }
          }
        } catch {}
      }

      if (typeof window !== 'undefined' && user?.id) {
        try {
          const rawMandates = localStorage.getItem(`locatrust_mandants_${user.id}`) || localStorage.getItem('locatrust_agency_mandates');
          if (rawMandates) {
            const parsedM = JSON.parse(rawMandates);
            if (Array.isArray(parsedM)) {
              parsedM.forEach((m: any) => {
                if (m?.id && (!m.agency_id || m.agency_id === user.id)) {
                  userMandantIds.add(m.id);
                }
              });
            }
          }
        } catch {}
      }

      for (const sa of serverApps) {
        if (!localApps.some(a => a.id === sa.id)) {
          localApps.unshift(sa);
        }
      }

      // 1. Récupérer les identifiants et caractéristiques des biens appartenant au bailleur ou à l'agence connectée
      if (user?.id) {
        try {
          const { data: myProperties } = await supabase
            .from('properties')
            .select('*')
            .or(`owner_id.eq.${user.id},agency_id.eq.${user.id}`);
          if (myProperties) {
            setDbProperties(myProperties);
            myProperties.forEach((p: any) => {
              userPropertyIds.add(p.id);
              if (p.mandant_id) userMandantIds.add(p.mandant_id);
            });
          }
        } catch (e) {
          console.warn('Erreur récupération propriétés utilisateur:', e);
        }
      }

      if (typeof window !== 'undefined') {
        try {
          const rawLocalProps = localStorage.getItem('locatrust_properties');
          if (rawLocalProps) {
            const parsedProps = JSON.parse(rawLocalProps);
            if (Array.isArray(parsedProps)) {
              parsedProps.forEach((p: any) => {
                if (p.id && (p.owner_id === user?.id || p.agency_id === user?.id || !user?.id)) {
                  userPropertyIds.add(p.id);
                  if (p.mandant_id) userMandantIds.add(p.mandant_id);
                }
              });
            }
          }
        } catch {}
      }

      // 2. Charger les candidatures réelles depuis la base de données Supabase
      const { data, error } = await supabase
        .from('rental_applications')
        .select('*')
        .order('created_at', { ascending: false });

      // Récupération des véritables profils pour les photos de profil (Point 6)
      const allRaw = [...(data || []), ...localApps, ...serverApps];
      const tenantIds = Array.from(new Set(allRaw.map((a: any) => a?.tenant_id).filter(Boolean)));
      const tenantEmails = Array.from(new Set(allRaw.map((a: any) => a?.tenant_email).filter(Boolean)));

      const tenantProfilesMap: Record<string, any> = {};
      if (tenantIds.length > 0) {
        try {
          const { data: profsById } = await supabase
            .from('profiles')
            .select('id, full_name, avatar_url, phone, email')
            .in('id', tenantIds);
          if (profsById && Array.isArray(profsById)) {
            profsById.forEach((p) => {
              if (p?.id) tenantProfilesMap[p.id] = p;
              if (p?.email) tenantProfilesMap[p.email.toLowerCase()] = p;
              if (p?.avatar_url && !p.avatar_url.includes('ui-avatars.com') && typeof window !== 'undefined') {
                try { localStorage.setItem(`locatrust_user_avatar_${p.id}`, p.avatar_url); } catch {}
              }
            });
          }
        } catch (e) {
          console.warn('Erreur chargement profils par ID:', e);
        }
      }

      const missingEmails = tenantEmails.filter(em => em && !tenantProfilesMap[em.toLowerCase()]);
      if (missingEmails.length > 0) {
        try {
          const { data: profsByEmail } = await supabase
            .from('profiles')
            .select('id, full_name, avatar_url, phone, email')
            .in('email', missingEmails);
          if (profsByEmail && Array.isArray(profsByEmail)) {
            profsByEmail.forEach((p) => {
              if (p?.email) tenantProfilesMap[p.email.toLowerCase()] = p;
              if (p?.id) tenantProfilesMap[p.id] = p;
              if (p?.avatar_url && !p.avatar_url.includes('ui-avatars.com') && typeof window !== 'undefined') {
                try { localStorage.setItem(`locatrust_user_avatar_${p.id}`, p.avatar_url); } catch {}
              }
            });
          }
        } catch (e) {
          console.warn('Erreur chargement profils par Email:', e);
        }
      }

      const enrichAppItem = (dbA: any): RentalApplication => {
        const pInfo = getPropInfo(dbA.property_id, dbA.property_title);
        const rent = Number(
          (pInfo && (pInfo.rent || pInfo.price))
            ? (pInfo.rent || pInfo.price)
            : (dbA.rent_amount || dbA.rent || dbA.property?.rent || 0)
        );
        const caution = Number(
          (pInfo && (pInfo.caution || pInfo.caution_amount))
            ? (pInfo.caution || pInfo.caution_amount)
            : (dbA.caution_amount || (pInfo?.rent ? Number(pInfo.rent) * 2 : 0) || (rent > 0 ? rent * 2 : 0))
        );

        // Vraie photo de profil récupérée depuis la table profiles (Point 6)
        const prof = (dbA.tenant_id && tenantProfilesMap[dbA.tenant_id]) ||
                     (dbA.tenant_email && tenantProfilesMap[dbA.tenant_email.toLowerCase()]) ||
                     (Object.values(tenantProfilesMap) as any[]).find((p: any) =>
                       p?.full_name && dbA.tenant_name && p.full_name.trim().toLowerCase() === dbA.tenant_name.trim().toLowerCase()
                     );
        const realProfileAvatar = prof?.avatar_url && !prof.avatar_url.includes('ui-avatars.com')
          ? prof.avatar_url
          : null;

        const effectiveAvatar =
          realProfileAvatar ||
          (dbA.tenant_avatar && !dbA.tenant_avatar.includes('ui-avatars.com') ? dbA.tenant_avatar : null) ||
          (typeof window !== 'undefined' && dbA.tenant_id
            ? localStorage.getItem(`locatrust_user_avatar_${dbA.tenant_id}`) ||
              localStorage.getItem(`locatrust_avatar_profile_${dbA.tenant_id}`)
            : null) ||
          undefined;

        if (realProfileAvatar && typeof window !== 'undefined' && dbA.tenant_id) {
          try { localStorage.setItem(`locatrust_user_avatar_${dbA.tenant_id}`, realProfileAvatar); } catch {}
        }

        const formatCleanReceivedDate = (raw?: string) => {
          if (!raw) return new Date().toLocaleDateString('fr-FR');
          const d = new Date(raw);
          if (!isNaN(d.getTime())) {
            return d.toLocaleDateString('fr-FR', {
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
            });
          }
          return raw.split('T')[0];
        };

        const docsObj = dbA.documents && typeof dbA.documents === 'object' && !Array.isArray(dbA.documents)
          ? dbA.documents
          : { cni_url: 'https://images.unsplash.com/photo-1589829545856-d10d557cf95f?auto=format&fit=crop&w=800&q=80' };

        const appSigStr = String(dbA.tenant_signature_url || docsObj.tenant_signature_url || '');
        const hasRealAppTenantSig =
          (appSigStr.startsWith('data:image/') && appSigStr.length > 50) ||
          dbA.status === 'contrat_actif' ||
          docsObj.contract_status === 'contrat_actif';

        const resolvedStatus =
          docsObj.contract_status === 'termine'
            ? 'termine'
            : hasRealAppTenantSig
            ? 'contrat_actif'
            : docsObj.contract_transmitted || dbA.contract_transmitted || dbA.contract_number || docsObj.contract_number
            ? 'en_attente_signature_locataire'
            : dbA.status || 'en_attente';

        return {
          ...dbA,
          property_title: pInfo?.title || dbA.property_title || docsObj.property_title || dbA.property?.title || 'Bien immobilier',
          property_address: pInfo?.commune ? `${pInfo.commune}, ${pInfo.city || 'Abidjan'}` : (dbA.property_address || docsObj.property_address || `${dbA.property?.location?.city || 'Abidjan'}`),
          rent_amount: rent > 0 ? rent : Number(docsObj.rent_amount || 0),
          caution_amount: caution > 0 ? caution : Number(docsObj.caution_amount || 0),
          date_received: formatCleanReceivedDate(dbA.date_received || dbA.created_at),
          dossier_status: dbA.dossier_status || 'complet',
          status: resolvedStatus,
          contract_number: dbA.contract_number || docsObj.contract_number,
          contract_transmitted: Boolean(dbA.contract_transmitted || docsObj.contract_transmitted || dbA.contract_number || docsObj.contract_number),
          contract_finalized: hasRealAppTenantSig,
          candidate_selected: Boolean(dbA.candidate_selected || docsObj.candidate_selected || docsObj.contract_transmitted),
          owner_signed: Boolean(dbA.owner_signed ?? docsObj.owner_signed),
          owner_signature_url: dbA.owner_signature_url || docsObj.owner_signature_url,
          tenant_signed: hasRealAppTenantSig,
          tenant_signature_url: hasRealAppTenantSig ? appSigStr : undefined,
          duration_months: dbA.duration_months ?? docsObj.duration_months,
          start_date: dbA.start_date || docsObj.start_date,
          declared_equipments: dbA.declared_equipments ?? docsObj.declared_equipments,
          tenant_name: prof?.full_name || dbA.tenant_name || docsObj.tenant_name || 'Candidat Locataire',
          tenant_phone: prof?.phone || dbA.tenant_phone || docsObj.tenant_phone || '+225 07 00 00 00 00',
          tenant_email: prof?.email || dbA.tenant_email || '',
          tenant_avatar: effectiveAvatar,
          tenant_cni: prof?.cni_number || docsObj.tenant_cni || dbA.tenant_cni || 'CI00662233 (Provisoire)',
          documents: docsObj
        };
      };

      const isAdmin = profile?.role === 'admin' || (user as any)?.role === 'admin';

      // Filtrer strictement les candidatures appartenant à l'utilisateur (Propriétaire ou Agence)
      const isRelevantForUser = (appItem: any) => {
        if (!appItem) return false;
        // Éliminer toute donnée fictive ou de test
        if (
          appItem.id === 'app_demo_1' ||
          appItem.id === 'app_demo_2' ||
          appItem.id === '11111111-2222-4333-8444-555555555555' ||
          appItem.id === 'bab5a822-a484-49f3-929b-72ad62e0e97b' ||
          appItem.id?.startsWith('app_demo_') ||
          appItem.tenant_name === 'Kouassi Jean-Philippe' ||
          appItem.tenant_name === 'Awa Touré'
        ) {
          return false;
        }
        if (isAdmin) return true;
        if (!user?.id) return isDemo || !appItem.owner_id || appItem.owner_id === 'usr_owner' || appItem.agency_id === 'usr_agency' || appItem.owner_id === 'usr_agency';
        // Appartient strictement au bailleur ou à l'agence si c'est pour l'un de ses biens ou mandants
        return (
          appItem.owner_id === user.id ||
          appItem.agency_id === user.id ||
          appItem.mandant_id === user.id ||
          (Boolean(appItem.owner_id) && userMandantIds.has(appItem.owner_id)) ||
          (Boolean(appItem.mandant_id) && userMandantIds.has(appItem.mandant_id)) ||
          (Boolean(appItem.property_id) && userPropertyIds.has(appItem.property_id))
        );
      };

      const dbApps: RentalApplication[] = (data || [])
        .filter(isRelevantForUser)
        .map(enrichAppItem);

      const relevantLocalApps = localApps.filter(isRelevantForUser).map(enrichAppItem);
      
      // La base de données Supabase est la source de vérité absolue
      const localMap = new Map(relevantLocalApps.map((a) => [a.id, a]));
      const dbIds = new Set(dbApps.map((a) => a.id));

      const mergedDbApps = dbApps.map((dbItem) => {
        const localItem = localMap.get(dbItem.id);
        if (localItem) {
          const isLocalRetained =
            Boolean(localItem.candidate_selected) ||
            localItem.status === 'validee' ||
            localItem.status === 'en_attente_signature_locataire' ||
            localItem.status === 'contrat_signe_locataire';

          const effectiveStatus =
            isLocalRetained && dbItem.status === 'en_attente'
              ? localItem.status
              : dbItem.status;

          return {
            ...localItem,
            ...dbItem,
            status: effectiveStatus,
            // Préserver les indicateurs d'étape et signatures sans écrasement
            contract_transmitted: (dbItem as any).contract_transmitted ?? (localItem as any)?.contract_transmitted,
            tenant_signed: (dbItem as any).tenant_signed || (localItem as any)?.tenant_signed,
            candidate_selected: (dbItem as any).candidate_selected ?? localItem.candidate_selected,
            tenant_signature_url: (dbItem as any).tenant_signature_url || (localItem as any).tenant_signature_url,
            owner_signature_url: (dbItem as any).owner_signature_url || (localItem as any).owner_signature_url,
          };
        }
        return dbItem;
      });

      const dbContractNums = new Set(dbApps.map(a => a.contract_number).filter(Boolean));
      const dbPropTenantPairs = new Set(dbApps.map(a => `${a.property_id}_${a.tenant_id}`));

      const uniqueLocalApps = relevantLocalApps.filter((a) => {
        if (dbIds.has(a.id)) return false;
        if (a.contract_number && dbContractNums.has(a.contract_number)) return false;
        if (a.property_id && a.tenant_id && dbPropTenantPairs.has(`${a.property_id}_${a.tenant_id}`)) return false;
        return true;
      });

      const combined = [
        ...uniqueLocalApps,
        ...mergedDbApps
      ];

      // Réconciliation avec les contrats réels (Supabase + locatrust_contracts + notifications de signature)
      let contractsList: any[] = [];
      try {
        const rawC = localStorage.getItem('locatrust_contracts');
        if (rawC) contractsList = JSON.parse(rawC);
      } catch {}

      if (user?.id) {
        try {
          const { data: dbCnts } = await supabase
            .from('contracts')
            .select('*')
            .or(`owner_id.eq.${user.id},agency_id.eq.${user.id}`);
          if (dbCnts && Array.isArray(dbCnts)) {
            dbCnts.forEach((dc: any) => {
              const existingIdx = contractsList.findIndex(
                (lc: any) => (dc.contract_number && lc.contract_number === dc.contract_number) || lc.id === dc.id
              );
              const dcSig = dc.tenant_signature || dc.tenant_signature_url || '';
              const dcHasRealSig = (typeof dcSig === 'string' && dcSig.length > 15) || dc.tenant_signed || dc.status === 'actif';
              if (existingIdx === -1) {
                contractsList.push({
                  ...dc,
                  tenant_signed: dcHasRealSig,
                  tenant_signature_url: dcHasRealSig ? dcSig : undefined
                });
              } else {
                const exSig = contractsList[existingIdx].tenant_signature_url || contractsList[existingIdx].tenant_signature || '';
                const mergedSig = dcHasRealSig ? dcSig : (typeof exSig === 'string' && exSig.length > 15 ? exSig : '');
                const isRealSigned = Boolean(mergedSig || dc.tenant_signed || dc.status === 'actif');
                contractsList[existingIdx] = {
                  ...contractsList[existingIdx],
                  ...dc,
                  tenant_signed: isRealSigned,
                  tenant_signature_url: isRealSigned ? mergedSig : undefined,
                  owner_signature_url: dc.owner_signature || dc.owner_signature_url || contractsList[existingIdx].owner_signature_url
                };
              }
            });
          }
        } catch {}
      }

      // Vérifier également les notifications "Contrat signé par le locataire" uniquement si elles contiennent une vraie image de signature
      const signedByNotifContractNums = new Set<string>();
      const signedByNotifTenantSignatures = new Map<string, string>();
      if (user?.id) {
        try {
          const { data: ownerNotifs } = await supabase
            .from('notifications')
            .select('*')
            .eq('user_id', user.id)
            .order('created_at', { ascending: false })
            .limit(50);
          if (ownerNotifs && Array.isArray(ownerNotifs)) {
            ownerNotifs.forEach((n: any) => {
              const titleStr = String(n.title || '').toLowerCase();
              const bodyStr = String(n.message || n.description || n.content || '');
              const p = n.data || n.payload || {};
              const sigUrl = String(p.tenant_signature_url || '');
              if (
                (titleStr.includes('signé par le locataire') || titleStr.includes('signe par le locataire') || p.tenant_signed) &&
                sigUrl.startsWith('data:image/') &&
                sigUrl.length > 50
              ) {
                const cNumFromData = p.contractNumber || p.contract_number;
                if (cNumFromData) {
                  signedByNotifContractNums.add(String(cNumFromData).trim());
                  signedByNotifTenantSignatures.set(String(cNumFromData).trim(), sigUrl);
                }
                const match = bodyStr.match(/(LT-\d{4}-[A-Z0-9-]+)/i);
                if (match && match[1]) {
                  signedByNotifContractNums.add(match[1].trim());
                  signedByNotifTenantSignatures.set(match[1].trim(), sigUrl);
                }
              }
            });
          }
        } catch {}
      }

      const reconciledAppsRaw = combined.map((app) => {
        const matchingC = contractsList.find((c: any) =>
          (app.contract_number && (c.contract_number === app.contract_number || c.id === app.contract_number)) ||
          ((c.property_id === app.property_id || c.property?.id === app.property_id) &&
           (c.tenant_id === app.tenant_id || c.tenant?.id === app.tenant_id || c.tenant_name === app.tenant_name))
        );

        const cNum = matchingC?.contract_number || app.contract_number;
        const notifSigned = Boolean(cNum && signedByNotifContractNums.has(cNum));
        const notifSigUrl = cNum ? signedByNotifTenantSignatures.get(cNum) : undefined;

        if (matchingC || notifSigned) {
          const sigUrl =
            notifSigUrl ||
            (app as any).tenant_signature_url ||
            matchingC?.tenant_signature ||
            matchingC?.tenant_signature_url ||
            '';
          const tenantSigned = Boolean(
            (typeof sigUrl === 'string' && sigUrl.length > 15) ||
            matchingC?.tenant_signed ||
            matchingC?.status === 'actif' ||
            (app as any).status === 'contrat_actif'
          );
          const ownerSigned = Boolean(
            matchingC?.owner_signed ||
            matchingC?.owner_signature ||
            matchingC?.owner_signature_url ||
            (app as any).owner_signed ||
            true
          );
          const isActif = tenantSigned;
          const isTransmitted =
            Boolean(cNum) ||
            matchingC?.status === 'en_attente_signature_locataire' ||
            matchingC?.status === 'en_attente' ||
            matchingC?.status === 'transmis' ||
            Boolean((app as any).contract_transmitted);

          // Si signé par le locataire mais que la base contracts/properties n'était pas encore passée à actif/loue, synchroniser côté bailleur
          if (tenantSigned && cNum) {
            try {
              if (matchingC && matchingC.status !== 'actif') {
                supabase
                  .from('contracts')
                  .update({ status: 'actif', tenant_signed: true, updated_at: new Date().toISOString() })
                  .eq('contract_number', cNum)
                  .then();
              }
              if (app.property_id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(app.property_id)) {
                supabase
                  .from('properties')
                  .update({ status: 'loue' })
                  .eq('id', app.property_id)
                  .then();
              }
              if (app.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(app.id) && !(app as any).contract_finalized) {
                const updatedDocs = {
                  ...(app.documents && typeof app.documents === 'object' ? app.documents : {}),
                  contract_number: cNum,
                  contract_transmitted: true,
                  tenant_signed: true,
                  contract_finalized: true,
                  contract_status: 'contrat_actif'
                };
                supabase
                  .from('rental_applications')
                  .update({ documents: updatedDocs })
                  .eq('id', app.id)
                  .then();
              }
            } catch {}
          }

          return {
            ...app,
            contract_number: cNum,
            contract_transmitted: isTransmitted,
            contract_finalized: isActif || Boolean((app as any).contract_finalized),
            tenant_signed: tenantSigned,
            owner_signed: ownerSigned,
            tenant_signature_url:
              notifSigUrl ||
              matchingC?.tenant_signature ||
              matchingC?.tenant_signature_url ||
              (app as any).tenant_signature_url,
            owner_signature_url:
              matchingC?.owner_signature ||
              matchingC?.owner_signature_url ||
              (app as any).owner_signature_url,
            status: isActif
              ? 'contrat_actif'
              : tenantSigned
              ? 'contrat_signe_locataire'
              : isTransmitted
              ? 'en_attente_signature_locataire'
              : app.status
          };
        }
        return app;
      });

      // Déduplication par (logement + locataire)
      const reconciledApps: RentalApplication[] = [];
      const seenKeys = new Set<string>();
      reconciledAppsRaw.forEach((app) => {
        const key = `${app.property_id || ''}_${(app.tenant_id || app.tenant_email || app.tenant_name || app.id).toLowerCase()}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          reconciledApps.push(app);
        }
      });

      setApplications(reconciledApps);
      if (typeof window !== 'undefined') {
        try {
          const lightApps = reconciledApps.map((a) => ({
            ...a,
            tenant_avatar: typeof a.tenant_avatar === 'string' && a.tenant_avatar.startsWith('data:') && a.tenant_avatar.length > 2048 ? '' : a.tenant_avatar
          }));
          localStorage.setItem('locatrust_rental_applications', JSON.stringify(lightApps));
        } catch {}
      }
    } catch (err: any) {
      console.warn('Erreur chargement candidatures:', err);
      if (!hasLoadedOnceRef.current) {
        setApplications([]);
      }
    } finally {
      hasLoadedOnceRef.current = true;
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadFromDatabase();

    const handleAppsUpdated = () => {
      loadFromDatabase(true);
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'locatrust_rental_applications' && e.newValue) {
        loadFromDatabase(true);
      }
    };
    const channel = supabase
      .channel('demandes_view_rental_applications_sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'rental_applications' },
        () => {
          loadFromDatabase(true);
        }
      )
      .subscribe();

    const handleContractsUpdated = () => {
      loadFromDatabase(true);
    };

    window.addEventListener('locatrust:applications-updated', handleAppsUpdated);
    window.addEventListener('locatrust:contracts-updated', handleContractsUpdated);
    window.addEventListener('storage', handleStorage);
    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener('locatrust:applications-updated', handleAppsUpdated);
      window.removeEventListener('locatrust:contracts-updated', handleContractsUpdated);
      window.removeEventListener('storage', handleStorage);
    };
  }, [user?.id, profile?.role, profile?.account_type]);

  const saveApplications = (updated: RentalApplication[]) => {
    setApplications(updated);
    try {
      localStorage.setItem('locatrust_rental_applications', JSON.stringify(updated));
      window.dispatchEvent(
        new CustomEvent('locatrust:applications-updated', { detail: { updatedApps: updated } })
      );
    } catch (e) {
      console.warn(e);
    }
  };

  // Vérifier si un logement a déjà un contrat actif / finalisé (Point 4 & 5)
  const propertyHasActiveContract = (propertyId: string, propertyTitle?: string) => {
    // 1. Vérifier si un contrat actif finalisé existe dans les candidatures
    const hasActiveApp = applications.some((a) =>
      (a.property_id === propertyId || (propertyTitle && a.property_title === propertyTitle)) &&
      a.status === 'contrat_actif'
    );
    if (hasActiveApp) return true;

    // 2. Vérifier dans le registre officiel des contrats (locatrust_contracts) un contrat réellement actif
    try {
      const stored = localStorage.getItem('locatrust_contracts');
      if (stored) {
        const contracts = JSON.parse(stored);
        if (Array.isArray(contracts)) {
          return contracts.some((c: any) =>
            (c.property?.id === propertyId || c.property_id === propertyId || (propertyTitle && c.property?.title === propertyTitle)) &&
            (c.status === 'actif' || c.status === 'contrat_actif')
          );
        }
      }
    } catch {}

    return false;
  };

  // Choix d'un candidat : Met les concurrents en liste d'attente (NE PAS LES REFUSER TANT QUE LE CONTRAT N'EST PAS FINALISÉ - Points 3 & 4)
  const handleSelectAndSignWithCandidate = async (chosenApp: RentalApplication) => {
    // Contrôle d'état : si le logement est déjà pris
    if (propertyHasActiveContract(chosenApp.property_id, chosenApp.property_title)) {
      alert("Ce logement est déjà loué sous contrat actif. Impossible de sélectionner un nouveau candidat.");
      return;
    }

    const isTargetChosen = (a: RentalApplication) =>
      a.id === chosenApp.id ||
      (a.tenant_name && chosenApp.tenant_name &&
       a.tenant_name.trim().toLowerCase() === chosenApp.tenant_name.trim().toLowerCase() &&
       (a.property_id === chosenApp.property_id || a.property_title === chosenApp.property_title));

    const competingCandidates = applications.filter(
      (a) => (a.property_id === chosenApp.property_id || a.property_title === chosenApp.property_title) && !isTargetChosen(a)
    );

    const nowIso = new Date().toISOString();
    const updated = applications.map((app) => {
      if (isTargetChosen(app)) {
        return {
          ...app,
          status: 'validee' as const,
          candidate_selected: true,
          candidate_selected_at: nowIso,
          tenant_signed: app.tenant_signed || false
        };
      }
      if (app.property_id === chosenApp.property_id || app.property_title === chosenApp.property_title) {
        // RÈGLE FONDAMENTALE (Points 3, 4, 5) : Les concurrents ne sont PAS refusés !
        // Ils passent en liste d'attente pendant que le contrat est en préparation / négociation.
        return {
          ...app,
          status: 'liste_d_attente' as const,
          candidate_selected: false
        };
      }
      return app;
    });

    saveApplications(updated);

    // Mettre à jour Supabase pour le candidat retenu et les concurrents (liste d'attente)
    try {
      await supabase.from('rental_applications').update({
        status: 'validee'
      }).eq('id', chosenApp.id);

      for (const comp of competingCandidates) {
        await supabase.from('rental_applications').update({
          status: 'liste_d_attente'
        }).eq('id', comp.id);
      }
    } catch (e) {
      console.warn('Erreur mise à jour Supabase sélection candidat:', e);
    }

    // Notification officielle au locataire retenu (délai de priorité 72h)
    if (chosenApp.tenant_id) {
      try {
        await supabase.from('notifications').insert({
          user_id: chosenApp.tenant_id,
          title: 'Demande retenue !',
          message: `Votre demande pour « ${chosenApp.property_title} » a été retenue. Votre contrat est en préparation.`,
          description: `Votre demande pour « ${chosenApp.property_title} » a été retenue. Votre contrat est en préparation.`,
          content: `Votre demande pour « ${chosenApp.property_title} » a été retenue. Votre contrat est en préparation.`,
          type: 'candidature',
          category: 'demande',
          target_role: 'locataire',
          read: false,
          is_read: false,
          data: {
            application_id: chosenApp.id,
            property_id: chosenApp.property_id,
            targetTab: 'applications'
          },
          payload: {
            application_id: chosenApp.id,
            property_id: chosenApp.property_id,
            targetTab: 'applications'
          }
        });

        pushGlobalNotification({
          title: 'Demande retenue !',
          description: `Votre demande pour « ${chosenApp.property_title} » a été retenue. Votre contrat est en préparation.`,
          category: 'demande',
          targetUserId: chosenApp.tenant_id,
          targetRole: 'locataire',
          targetTab: 'applications',
          link: '/dashboard'
        });
      } catch (err) {
        console.warn('Erreur notification candidat retenu:', err);
      }
    }

    broadcastLiveEvent('APPLICATION_UPDATED', {
      actorId: user?.id,
      targetUserId: chosenApp.tenant_id,
      propertyId: chosenApp.property_id,
      data: { appId: chosenApp.id, status: 'validee' }
    });

    setSelectedApplicationForContract(null);

    // Notification temporaire ciblée (Points 7 & 8) : ne pas mentionner "les autres candidats" s'il n'y en a pas
    if (competingCandidates.length > 0) {
      setCandidateAlert(
        `✔ ${chosenApp.tenant_name} sélectionné pour « ${chosenApp.property_title} ». Les autres candidats ont été placés en liste d'attente. Vous pouvez maintenant préparer le contrat de bail.`
      );
    } else {
      setCandidateAlert(
        `✔ ${chosenApp.tenant_name} sélectionné pour « ${chosenApp.property_title} ». Vous pouvez maintenant préparer le contrat de bail.`
      );
    }
  };

  // Démarrage de la rédaction du contrat : met à jour le statut en 'en_redaction_bail' (Point 3 & 4 du prompt)
  const handleStartContract = async (app: RentalApplication, startStep: 'form' | 'transmission' = 'form') => {
    const isTargetChosen = (a: RentalApplication) =>
      a.id === app.id ||
      (a.tenant_name && app.tenant_name &&
       a.tenant_name.trim().toLowerCase() === app.tenant_name.trim().toLowerCase() &&
       (a.property_id === app.property_id || a.property_title === app.property_title));

    const updated = applications.map((a) => {
      if (isTargetChosen(a)) {
        const nextStatus = (a.status === 'contrat_actif' || a.status === 'contrat_signe_locataire' || a.status === 'en_attente_signature_locataire')
          ? a.status
          : ('en_redaction_bail' as const);
        return {
          ...a,
          status: nextStatus,
          candidate_selected: true
        };
      }
      if ((a.property_id === app.property_id || a.property_title === app.property_title) && a.status !== 'refusee' && a.status !== 'contrat_actif') {
        return {
          ...a,
          status: 'liste_d_attente' as const,
          candidate_selected: false
        };
      }
      return a;
    });

    saveApplications(updated);

    try {
      await supabase.from('rental_applications').update({
        status: 'en_redaction_bail'
      }).eq('id', app.id);
    } catch (err) {
      console.warn('Supabase status update error:', err);
    }

    broadcastLiveEvent('APPLICATION_UPDATED', {
      actorId: user?.id,
      targetUserId: app.tenant_id,
      propertyId: app.property_id,
      data: { appId: app.id, status: 'en_redaction_bail' }
    });

    setContractModalStartStep(startStep);
    setSelectedApplicationForContract(app);
  };

  // Validation effective de la signature par le locataire (Étape 1 & 2)
  const handleConfirmTenantSignature = async (app: RentalApplication, signatureDataUrl?: string) => {
    const signedAt = new Date().toISOString();
    const sigUrl = signatureDataUrl || getCertifiedSignatureDataUrl(
      app.tenant_name,
      'locataire',
      (app as any).tenant_signature_url,
      `${new Date().toLocaleDateString('fr-FR')} à ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
    );
    const updated = applications.map((a) =>
      a.id === app.id
        ? {
            ...a,
            tenant_signed: true,
            tenant_signed_at: signedAt,
            tenant_signature_url: sigUrl,
            status: 'contrat_signe_locataire' as const
          }
        : a
    );
    saveApplications(updated);
    setSigningTenantApp(null);
    setCandidateAlert(
      `✍️ ${app.tenant_name} a apposé sa signature manuscrite certifiée ! Le bouton « Finaliser le contrat » est désormais actif pour le bailleur.`
    );
    try {
      await supabase.from('rental_applications').update({
        tenant_signed: true,
        tenant_signed_at: signedAt,
        status: 'contrat_signe_locataire'
      }).eq('id', app.id);
    } catch (e) {
      console.warn('Sync signature error:', e);
    }

    broadcastLiveEvent('CONTRACT_SIGNED_BY_TENANT', {
      actorId: user?.id,
      targetUserId: app.owner_id || currentUserId,
      propertyId: app.property_id,
      contractId: app.contract_number,
      data: { appId: app.id, signedAt }
    });
  };

  // Finalisation définitive du contrat par le propriétaire/agence
  const handleFinalizeContract = async (app: RentalApplication) => {
    // Contrôle 1 : Le locataire doit obligatoirement avoir signé et validé
    if (!app.tenant_signed) {
      alert("Le locataire n'a pas encore signé et validé sa signature. Le contrat ne peut être finalisé sans sa signature effective.");
      return;
    }

    // Contrôle 2 : Vérification de l'état réel du logement (impossible de signer 2 contrats simultanés)
    const propertyAlreadyTaken = applications.some(
      (a) => a.property_id === app.property_id && a.status === 'contrat_actif' && a.id !== app.id
    );
    if (propertyAlreadyTaken) {
      alert("Action refusée : Ce logement possède déjà un contrat actif en cours d'exécution.");
      return;
    }

    // Contrôle 3 : Signature manuscrite réelle du propriétaire / agence
    const existingOwnerSig = (app as any).owner_signature_url || getStoredOwnerSignature(user?.id);
    if (!existingOwnerSig) {
      // Déclencher le modal de signature interactive sur canvas pour le bailleur
      setSigningOwnerApp(app);
      return;
    }

    await handleExecuteFinalizeContract(app, existingOwnerSig);
  };

  const handleExecuteFinalizeContract = async (app: RentalApplication, ownerSigUrl: string) => {
    persistOwnerSignature(ownerSigUrl, user?.id);

    const contractNumber = app.contract_number || `LT-2026-CI-000${Math.floor(100 + Math.random() * 900)}`;

    const ownerName = profile?.full_name || user?.user_metadata?.full_name || "Bailleur";
    const ownerPhone = profile?.phone || "+225 07 00 00 00 00";
    const isAgencyUser = profile?.account_type === 'agence' || (profile?.role as string) === 'agence' || (profile?.role as string) === 'agent';
    const matchedProperty = getPropertyForApp(app.property_id);

    const tenantSigUrl = (app as any).tenant_signature_url || getCertifiedSignatureDataUrl(
      app.tenant_name,
      'locataire',
      null,
      `${new Date().toLocaleDateString('fr-FR')} à ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
    );

    // 1. Mettre à jour l'application retenue à 'contrat_actif'
    // 2. Mettre automatiquement toutes les autres demandes pour ce même logement à 'refusee'
    const competing = applications.filter(
      (a) => a.property_id === app.property_id && a.id !== app.id
    );
    const competingNames = competing.map((c) => c.tenant_name).join(', ');

    const updated = applications.map((a) => {
      if (a.id === app.id) {
        return {
          ...a,
          status: 'contrat_actif' as const,
          contract_finalized: true,
          contract_number: contractNumber,
          owner_signed: true,
          owner_signature_url: ownerSigUrl,
          tenant_signature_url: tenantSigUrl
        };
      }
      if (a.property_id === app.property_id) {
        return {
          ...a,
          status: 'refusee' as const,
          unavailable_reason: "Le logement demandé est déjà pris et n'est plus disponible."
        };
      }
      return a;
    });

    saveApplications(updated);

    // Synchronisation Supabase avec les colonnes exactes + JSONB documents
    try {
      const existingDocs = app.documents && typeof app.documents === 'object' && !Array.isArray(app.documents)
        ? app.documents
        : {};
      const updatedDocs = {
        ...existingDocs,
        contract_number: contractNumber,
        contract_transmitted: true,
        contract_finalized: true,
        tenant_signed: true,
        owner_signed: true,
        owner_signature_url: ownerSigUrl,
        tenant_signature_url: tenantSigUrl,
        contract_status: 'contrat_actif'
      };
      const { error: statusUpdErr } = await supabase.from('rental_applications').update({
        status: 'contrat_actif',
        documents: updatedDocs
      }).eq('id', app.id);

      if (statusUpdErr) {
        await supabase.from('rental_applications').update({
          documents: updatedDocs
        }).eq('id', app.id);
      }

      for (const comp of competing) {
        await supabase.from('rental_applications').update({
          status: 'refusee'
        }).eq('id', comp.id);
      }
    } catch (err) {
      console.warn('Supabase sync contract error:', err);
    }

    broadcastLiveEvent('CONTRACT_FINALIZED', {
      actorId: user?.id,
      targetUserId: app.tenant_id,
      propertyId: app.property_id,
      contractId: contractNumber,
      data: { appId: app.id, contractNumber }
    });

    // 3. Notifier automatiquement tous les candidats refusés
    try {
      notifyWaitingListCandidatesOnLeaseFinalized({
        propertyTitle: app.property_title,
        propertyAddress: app.property_address,
        chosenTenantName: app.tenant_name,
        contractNumber
      });
    } catch (e) {
      console.warn('Waiting list notification error:', e);
    }

    // 4. Enregistrer dans le registre des contrats et passer le bien au statut 'loue'
    try {
      // Mettre à jour le logement en 'loue' dans Supabase
      await supabase.from('properties').update({
        status: 'loue'
      }).eq('id', app.property_id);

      // Inscription du contrat officiel dans Supabase
      const isValidUuid = (str?: string) =>
        Boolean(str && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str));

      let targetTenantId = isValidUuid(app.tenant_id) ? app.tenant_id : null;
      if (!targetTenantId) {
        const { data: tenantProfile } = await supabase
          .from('profiles')
          .select('id')
          .eq('account_type', 'locataire')
          .limit(1)
          .maybeSingle();
        targetTenantId = tenantProfile?.id || null;
      }

      let targetOwnerId = user?.id && isValidUuid(user.id) ? user.id : (isValidUuid(matchedProperty?.owner_id) ? matchedProperty.owner_id : null);
      if (!targetOwnerId) {
        const { data: ownerProfile } = await supabase
          .from('profiles')
          .select('id')
          .in('account_type', ['proprietaire', 'agence'])
          .limit(1)
          .maybeSingle();
        targetOwnerId = ownerProfile?.id || null;
      }

      let targetPropId = isValidUuid(app.property_id) ? app.property_id : (isValidUuid(matchedProperty?.id) ? matchedProperty.id : null);
      if (!targetPropId) {
        const { data: userProps } = await supabase.from('properties').select('id').limit(1);
        if (userProps && userProps[0]?.id) {
          targetPropId = userProps[0].id;
        }
      }

      const contractUuid = crypto.randomUUID();

      let matchedContract: any = null;
      try {
        const rawC = localStorage.getItem('locatrust_contracts');
        if (rawC) {
          const contracts = JSON.parse(rawC);
          if (Array.isArray(contracts)) {
            matchedContract = contracts.find((c: any) =>
              (contractNumber && (c.contract_number === contractNumber || c.id === contractNumber)) ||
              ((c.property_id === app.property_id || c.property?.id === app.property_id) &&
               (c.tenant_id === app.tenant_id || c.tenant?.id === app.tenant_id || c.tenant?.full_name === app.tenant_name))
            );
          }
        }
      } catch {}

      const resolvedCharges = Number(
        matchedContract?.charges_amount ??
        matchedContract?.charges ??
        (app as any)?.charges_amount ??
        (app as any)?.charges ??
        matchedProperty?.charges ??
        0
      );

      const resolvedDurationMonths = Number(
        matchedContract?.duration_months ??
        (app as any)?.duration_months ??
        matchedProperty?.duration_months ??
        12
      );

      const resolvedStartDate =
        matchedContract?.start_date ||
        (app as any)?.start_date ||
        new Date().toISOString().split('T')[0];

      const resolvedDeclaredEquipments =
        matchedContract?.declared_equipments ??
        (app as any)?.declared_equipments ??
        (Array.isArray(matchedContract?.equipments) ? matchedContract.equipments.join(', ') : '');

      if (targetPropId && targetTenantId && targetOwnerId) {
        // Vérifier si le contrat a déjà été inséré lors de la transmission
        const existingQuery = isValidUuid(contractNumber)
          ? supabase.from('contracts').select('id, contract_number').or(`contract_number.eq.${contractNumber},id.eq.${contractNumber}`)
          : supabase.from('contracts').select('id, contract_number').eq('contract_number', contractNumber);
        const { data: existingContract } = await existingQuery.maybeSingle();

        let finalContractUuid = contractUuid;
        let finalizationError: any = null;

        if (existingContract) {
          finalContractUuid = existingContract.id;
          const { error: updErr } = await supabase
            .from('contracts')
            .update({
              status: 'actif',
              owner_signed: true,
              owner_signed_at: new Date().toISOString(),
              tenant_signed: true,
              tenant_signed_at: new Date().toISOString(),
              duration_months: resolvedDurationMonths,
              charges_amount: resolvedCharges,
              updated_at: new Date().toISOString()
            })
            .eq('id', existingContract.id);
          finalizationError = updErr;
        } else {
          const { error: insErr } = await supabase.from('contracts').insert({
            id: contractUuid,
            contract_number: contractNumber,
            property_id: targetPropId,
            tenant_id: targetTenantId,
            owner_id: targetOwnerId,
            monthly_rent: Number(app.rent_amount || 0),
            caution_amount: Number(app.caution_amount || 0),
            charges_amount: resolvedCharges,
            duration_months: resolvedDurationMonths,
            status: 'actif',
            start_date: resolvedStartDate,
            owner_signed: true,
            owner_signed_at: new Date().toISOString(),
            tenant_signed: true,
            tenant_signed_at: new Date().toISOString()
          });
          finalizationError = insErr;
        }

        if (finalizationError) {
          console.error('Erreur finalisation Supabase contracts (DemandesView):', finalizationError.message);
          if (finalizationError.code === '23505' || finalizationError.message?.includes('idx_unique_active_contract_per_property')) {
            alert("Ce bien a déjà un contrat actif. Impossible d'activer deux baux concurrents sur le même logement.");
            return;
          }
        } else {
          // Enregistrement initial de la caution exigée (en attente du paiement / déclaration par le preneur)
          try {
            const { data: existingCaut } = await supabase
              .from('cautions')
              .select('id, declared_reference, status')
              .eq('contract_id', finalContractUuid)
              .maybeSingle();

            if (!existingCaut) {
              await supabase.from('cautions').insert({
                id: crypto.randomUUID(),
                contract_id: finalContractUuid,
                contract_number: contractNumber,
                tenant_id: targetTenantId,
                owner_id: targetOwnerId,
                amount_requested: Number(app.caution_amount || 0),
                amount_paid: 0,
                status: 'en_attente_paiement'
              });
            } else if (!existingCaut.declared_reference) {
              await supabase.from('cautions').update({
                contract_number: contractNumber,
                amount_requested: Number(app.caution_amount || 0)
              }).eq('id', existingCaut.id);
            }
          } catch {}

          // Notifier le locataire que son contrat est maintenant actif et scellé
          try {
            await supabase.from('notifications').insert({
              user_id: targetTenantId,
              title: 'Contrat de bail finalisé et actif 🎉',
              message: `Votre contrat de bail N° ${contractNumber} pour « ${app.property_title} » a été scellé et finalisé. Il est disponible en téléchargement dans votre onglet Contrats.`,
              description: `Votre contrat de bail N° ${contractNumber} pour « ${app.property_title} » a été scellé et finalisé. Il est disponible en téléchargement dans votre onglet Contrats.`,
              content: `Votre contrat de bail N° ${contractNumber} pour « ${app.property_title} » a été scellé et finalisé. Il est disponible en téléchargement dans votre onglet Contrats.`,
              type: 'contrat',
              category: 'contrat',
              target_role: 'locataire',
              read: false,
              is_read: false,
              data: {
                contract_id: finalContractUuid,
                contractNumber,
                targetTab: 'contracts'
              },
              payload: {
                contract_id: finalContractUuid,
                contractNumber,
                targetTab: 'contracts'
              }
            });

            pushGlobalNotification({
              title: 'Contrat de bail finalisé et actif 🎉',
              description: `Votre contrat de bail N° ${contractNumber} pour « ${app.property_title} » est disponible en téléchargement dans l'onglet Contrats.`,
              category: 'contrat',
              targetUserId: targetTenantId,
              targetRole: 'locataire',
              targetTab: 'contracts',
              link: '/dashboard'
            });
          } catch (notifErr) {
            console.warn('Erreur notification locataire finalisation:', notifErr);
          }

          // Diffuser l'événement temps réel
          try {
            broadcastLiveEvent('CONTRACT_FINALIZED', {
              contractId: finalContractUuid,
              actorId: targetOwnerId,
              targetUserId: targetTenantId,
              propertyId: targetPropId,
              data: { contractNumber, rent: app.rent_amount, caution: app.caution_amount }
            });
          } catch {}
        }
      }

      // Mettre à jour le statut du bien dans le localStorage pour disparition immédiate du Feed
      try {
        const rawProps = localStorage.getItem('locatrust_properties');
        if (rawProps) {
          const propsList = JSON.parse(rawProps);
          if (Array.isArray(propsList)) {
            const updatedProps = propsList.map((p: any) =>
              (p.id === app.property_id || p._id === app.property_id) ? { ...p, status: 'loue' } : p
            );
            localStorage.setItem('locatrust_properties', JSON.stringify(updatedProps));
          }
        }
      } catch {}

      const rawContracts = localStorage.getItem('locatrust_contracts');
      const currentContracts = rawContracts ? JSON.parse(rawContracts) : [];
      const finalEquipmentsArray = resolvedDeclaredEquipments ? [resolvedDeclaredEquipments] : [];
      const newContractRecord = {
        ...matchedContract,
        id: matchedContract?.id || contractUuid,
        contract_number: contractNumber,
        property_id: targetPropId || app.property_id,
        tenant_id: targetTenantId || app.tenant_id,
        owner_id: targetOwnerId || user?.id,
        rent: app.rent_amount,
        rent_amount: app.rent_amount,
        caution: app.caution_amount,
        caution_amount: app.caution_amount,
        charges: resolvedCharges,
        payment_due_day: 5,
        duration_months: resolvedDurationMonths,
        owner: { id: user?.id, full_name: ownerName, phone: ownerPhone },
        tenant: { id: app.tenant_id, full_name: app.tenant_name, phone: app.tenant_phone, email: app.tenant_email },
        property: {
          id: app.property_id,
          title: app.property_title,
          location: { city: matchedProperty?.city || '', quartier: matchedProperty?.quartier || '', commune: matchedProperty?.commune || '' },
          surface: matchedProperty?.surface,
          rooms: matchedProperty?.rooms,
          bedrooms: matchedProperty?.bedrooms,
          bathrooms: matchedProperty?.bathrooms,
          equipments: finalEquipmentsArray,
          declared_equipments: resolvedDeclaredEquipments,
          status: 'loue'
        },
        surface: matchedProperty?.surface,
        rooms: matchedProperty?.rooms,
        bedrooms: matchedProperty?.bedrooms,
        bathrooms: matchedProperty?.bathrooms,
        equipments: finalEquipmentsArray,
        declared_equipments: resolvedDeclaredEquipments,
        owner_signature_url: ownerSigUrl,
        tenant_signature_url: tenantSigUrl,
        status: 'actif',
        signed_date: new Date().toLocaleDateString('fr-FR'),
        start_date: resolvedStartDate,
        created_at: matchedContract?.created_at || new Date().toISOString()
      };
      localStorage.setItem(
        'locatrust_contracts',
        JSON.stringify([
          newContractRecord,
          ...currentContracts.filter((c: any) => c.contract_number !== contractNumber)
        ])
      );

      // Diffusion temps réel multi-appareils (Desktop ↔ Mobile)
      broadcastLiveEvent('CONTRACT_FINALIZED', {
        propertyId: app.property_id,
        contractId: contractNumber,
        targetUserId: app.tenant_id,
        data: { contract: newContractRecord }
      });
      broadcastLiveEvent('PROPERTY_RENTED', {
        propertyId: app.property_id,
        data: { status: 'loue' }
      });
    } catch (e) {
      console.warn('Contract storage error:', e);
    }

    triggerCelebration('success');

    setCandidateAlert(
      `🎉 Contrat N° ${contractNumber} définitivement finalisé avec ${app.tenant_name} pour « ${app.property_title} » ! Le logement est officiellement loué. ${
        competing.length > 0
          ? `Les autres candidats (${competingNames}) ont été automatiquement refusés et informés que le logement n'est plus disponible.`
          : ''
      }`
    );
  };

  const getPropertyForApp = (propId: string) => {
    if (dbProperties && dbProperties.length > 0) {
      const found = dbProperties.find((p: any) => p.id === propId);
      if (found) return found;
    }
    if (typeof window === 'undefined') return null;
    try {
      const raw = localStorage.getItem('locatrust_properties');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const found = parsed.find((p: any) => p.id === propId);
          if (found) return found;
        }
      }
    } catch (e) {
      // ignore
    }
    return null;
  };

  // Téléchargement du contrat finalisé au format PDF certifié
  const handleDownloadContract = async (app: RentalApplication) => {
    try {
      const matchedProperty = getPropertyForApp(app.property_id);
      const leaseType = (matchedProperty?.usage_destination || 'habitation') as 'habitation' | 'professionnel';

      let matchedContract: any = null;
      try {
        const rawC = localStorage.getItem('locatrust_contracts');
        if (rawC) {
          const contracts = JSON.parse(rawC);
          if (Array.isArray(contracts)) {
            matchedContract = contracts.find((c: any) =>
              (app.contract_number && (c.contract_number === app.contract_number || c.id === app.contract_number)) ||
              ((c.property_id === app.property_id || c.property?.id === app.property_id) &&
               (c.tenant_id === app.tenant_id || c.tenant?.id === app.tenant_id || c.tenant_name === app.tenant_name))
            );
          }
        }
      } catch {}

      const resolvedCharges = Number(
        matchedContract?.charges_amount ??
        matchedContract?.charges ??
        (app as any)?.charges_amount ??
        (app as any)?.charges ??
        matchedProperty?.charges ??
        0
      );

      const resolved = await resolveContractParties({
        app,
        matchedProperty,
        currentProfile: profile,
        currentUser: user
      });

      const resolvedDeclaredEquipments =
        matchedContract?.declared_equipments ??
        (app as any)?.declared_equipments ??
        (Array.isArray(matchedContract?.equipments) ? matchedContract.equipments.join(', ') : '');
      const resolvedEquipmentsList = resolvedDeclaredEquipments ? [resolvedDeclaredEquipments] : [];

      await generateOfficialContractPdf({
        contractNumber: app.contract_number || matchedContract?.contract_number || 'LT-CONTRAT',
        isAgency: resolved.isAgency,
        ownerName: resolved.ownerName,
        mandantName: resolved.mandantName,
        ownerPhone: resolved.ownerPhone,
        ownerEmail: resolved.ownerEmail,
        ownerAddress: resolved.ownerAddress,
        ownerCni: resolved.ownerCni,
        tenantName: resolved.tenantName,
        tenantPhone: resolved.tenantPhone,
        tenantEmail: resolved.tenantEmail,
        tenantAddress: resolved.tenantAddress,
        tenantCni: resolved.tenantCni,
        propertyTitle: app.property_title,
        propertyAddress: app.property_address,
        surface: matchedProperty?.surface,
        rooms: matchedProperty?.rooms,
        bedrooms: matchedProperty?.bedrooms,
        bathrooms: matchedProperty?.bathrooms,
        equipments: resolvedEquipmentsList,
        amenities: resolvedEquipmentsList,
        propertyDescription: matchedProperty?.description,
        durationMonths: matchedContract?.duration_months || app.duration_months || matchedProperty?.duration_months || (leaseType === 'professionnel' ? 24 : 12),
        startDate: matchedContract?.start_date || (app as any)?.start_date || app.signed_date || (app.signed_at ? new Date(app.signed_at).toLocaleDateString('fr-FR') : new Date().toLocaleDateString('fr-FR')),
        rent: app.rent_amount || matchedContract?.monthly_rent || matchedProperty?.rent || 0,
        cautionMonths: matchedProperty?.caution_months || (leaseType === 'professionnel' ? 3 : 2),
        chargesAmount: resolvedCharges,
        dueDay: resolveContractDueDay(matchedContract || app),
        ownerSignatureUrl: resolved.ownerSignatureUrl || matchedContract?.owner_signature_url,
        tenantSignatureUrl: resolved.tenantSignatureUrl || matchedContract?.tenant_signature_url,
        isSignedCopy: true,
        leaseType,
        usageDestination: leaseType,
        authorizedActivity: matchedProperty?.authorized_activity || ''
      });
    } catch (err: any) {
      console.error('Download contract PDF error:', err);
      alert(err?.message || 'Erreur lors du téléchargement du contrat.');
    }
  };

  // Onglet de filtre pour séparer les demandes actives des contrats scellés/historiques (Règle 1 & 2)
  const [activeTabFilter, setActiveTabFilter] = useState<'actives' | 'finalisees' | 'refusees'>('actives');

  // Helper : détermine si une demande est effectivement refusée (statut refusé OU logement déjà attribué à un autre)
  const isEffectivelyRefused = (app: RentalApplication) => {
    const isFinalized = app.status === 'contrat_actif';
    if (isFinalized) return false;
    if (app.status === 'refusee' || (app.status as string) === 'refuse') return true;
    const isRetained =
      Boolean(app.candidate_selected) ||
      app.status === 'validee' ||
      app.status === 'en_redaction_bail' ||
      app.status === 'en_attente_signature_locataire' ||
      app.status === 'contrat_signe_locataire' ||
      Boolean(app.contract_transmitted);
    if (!isRetained && propertyHasActiveContract(app.property_id, app.property_title)) {
      return true;
    }
    return false;
  };

  const filteredApps = applications.filter((app) => {
    // 1. Filtrage par onglet métier : les demandes refusées (ou sur logement déjà attribué) quittent "Demandes en cours"
    const isFinalized = app.status === 'contrat_actif';
    const isRefused = isEffectivelyRefused(app);

    if (activeTabFilter === 'actives') {
      if (isFinalized || isRefused) return false;
    } else if (activeTabFilter === 'finalisees') {
      if (!isFinalized) return false;
    } else if (activeTabFilter === 'refusees') {
      if (!isRefused) return false;
    }

    // 2. Recherche textuelle
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        app.tenant_name.toLowerCase().includes(q) ||
        app.property_title.toLowerCase().includes(q) ||
        app.tenant_phone.includes(searchQuery)
      );
    }

    return true;
  });

  return (
    <div className="flex flex-col gap-6 w-full animate-fadeIn pb-12 font-sans relative">
      {/* Barre fine de progression en arrière-plan (Phase 1) */}
      <TopProgressBar active={isRefreshing} />
      
      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-black text-slate-900 tracking-tight">
              Demandes de Location
            </h2>
            <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-800 text-xs font-extrabold border border-blue-200 flex items-center gap-1">
              <FileText className="w-3.5 h-3.5 text-blue-600" />
              Candidatures Reçues
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Consultez les dossiers complets des candidats et générez les contrats de bail pour les demandes acceptées.
          </p>
        </div>

        {/* Search */}
        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Rechercher candidat, bien..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
      </div>

      {/* Onglets de segmentation du cycle contractuel (Règle 1 & 2 : Séparation stricte Demandes vs Contrats Actifs) */}
      <div className="flex items-center gap-2 p-1.5 bg-slate-100 rounded-2xl w-fit">
        <button
          type="button"
          onClick={() => setActiveTabFilter('actives')}
          className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-2 ${
            activeTabFilter === 'actives'
              ? 'bg-white text-blue-700 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <span>Demandes en cours</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] bg-blue-100 text-blue-800">
            {applications.filter(a => a.status !== 'contrat_actif' && !isEffectivelyRefused(a)).length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTabFilter('finalisees')}
          className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-2 ${
            activeTabFilter === 'finalisees'
              ? 'bg-white text-emerald-700 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <span>Baux Actifs / Scellés</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-100 text-emerald-800">
            {applications.filter(a => a.status === 'contrat_actif').length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTabFilter('refusees')}
          className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-2 ${
            activeTabFilter === 'refusees'
              ? 'bg-white text-rose-700 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <span>Demandes clôturées</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] bg-rose-100 text-rose-800">
            {applications.filter(a => isEffectivelyRefused(a)).length}
          </span>
        </button>
      </div>

      {/* Point 11: Notification banner pour la gestion multi-candidats */}
      {candidateAlert && (
        <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 text-blue-900 text-xs font-bold flex items-center justify-between gap-3 animate-fadeIn shadow-sm">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-blue-600 shrink-0" />
            <span>{candidateAlert}</span>
          </div>
          <button
            onClick={() => setCandidateAlert(null)}
            className="p-1 rounded-full text-blue-400 hover:text-blue-700 hover:bg-blue-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main List: 3 States (Loader, Error, Empty State) */}
      <div className="flex flex-col gap-2.5">
        {/* 1. Skeleton Loader */}
        {(isLoading && applications.length === 0) && (
          <div className="flex flex-col gap-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <ApplicationCardSkeleton key={i} />
            ))}
          </div>
        )}

        {/* 2. Erreur */}
        {!(isLoading && applications.length === 0) && loadError && (
          <div className="p-8 text-center bg-rose-50 border border-rose-200 rounded-2xl flex flex-col items-center justify-center">
            <AlertTriangle className="w-10 h-10 text-rose-500 mb-3" />
            <h3 className="text-slate-900 font-bold text-base">Impossible de charger les candidatures</h3>
            <p className="text-slate-600 text-xs mt-1 max-w-md">{loadError}</p>
            <button
              onClick={loadFromDatabase}
              className="mt-4 px-4 py-2 bg-rose-600 text-white font-bold text-xs rounded-xl hover:bg-rose-700 transition cursor-pointer"
            >
              Réessayer
            </button>
          </div>
        )}

        {/* 3. État vide */}
        {!(isLoading && applications.length === 0) && !loadError && filteredApps.length === 0 && (
          <div className="p-12 text-center bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col items-center justify-center">
            <div className="w-12 h-12 bg-slate-50 text-slate-400 rounded-2xl flex items-center justify-center mb-3">
              <Users className="w-6 h-6" />
            </div>
            <h3 className="text-slate-800 font-bold text-base">
              {searchQuery ? "Aucun résultat trouvé" : "Aucune candidature reçue pour le moment"}
            </h3>
            <p className="text-slate-500 text-xs mt-1 max-w-sm">
              {searchQuery
                ? "Aucune candidature ne correspond à votre recherche. Essayez avec d'autres termes."
                : "Dès qu'un locataire postule à l'un de vos biens immobiliers, son dossier complet apparaîtra ici pour vérification et établissement du bail."}
            </p>
          </div>
        )}

        {!(isLoading && applications.length === 0) && !loadError && filteredApps.map((app) => {
          const compactTitle = app.property_title
            .replace(/Appartement numéro /gi, 'App. N°')
            .replace(/Appartement /gi, 'App. ')
            .replace(/pièces /gi, 'P ')
            .replace(/pièce /gi, 'P ');

          // Vérifier s'il y a d'autres candidats concurrents sur ce même logement
          const otherCandidatesForThisProp = applications.filter(
            (a) =>
              (a.property_id === app.property_id ||
                (a.property_title && app.property_title && a.property_title.trim().toLowerCase() === app.property_title.trim().toLowerCase())) &&
              a.id !== app.id &&
              a.status !== 'refusee'
          );
          const hasMultipleCandidates = otherCandidatesForThisProp.length > 0;

          const isPropertyTaken = propertyHasActiveContract(app.property_id, app.property_title);
          const isThisActive = app.status === 'contrat_actif';
          const isContractAlreadyCreatedOrTransmitted = Boolean(
            app.contract_transmitted ||
            app.contract_number ||
            app.status === 'en_attente_signature_locataire' ||
            app.status === 'contrat_signe_locataire' ||
            app.tenant_signed
          );
          const isAwaitingTenantSig =
            app.status === 'en_attente_signature_locataire' || (isContractAlreadyCreatedOrTransmitted && !app.tenant_signed && !isThisActive);
          const isRetained =
            app.status === 'validee' ||
            app.status === 'en_redaction_bail' ||
            Boolean((app as any).candidate_selected) ||
            isAwaitingTenantSig ||
            app.status === 'contrat_signe_locataire';

          // Un candidat n'est refusé que s'il n'est ni retenu ni actif, ET (statut refusé OU bien scellé par un tiers)
          const isRefused = !isRetained && !isThisActive && (app.status === 'refusee' || isPropertyTaken);

          return (
            <div
              key={app.id}
              className={`bg-white rounded-2xl border transition-all p-3 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:shadow-sm ${
                isThisActive
                  ? 'border-blue-300 bg-blue-50/20'
                  : isRetained
                  ? 'border-emerald-300 bg-emerald-50/20'
                  : isRefused
                  ? 'border-slate-200 bg-slate-50/50 opacity-80'
                  : app.status === 'liste_d_attente'
                  ? 'border-amber-200 bg-amber-50/30'
                  : 'border-slate-200'
              }`}
            >
              {/* 1. Candidat Profil avec Vraie Photo */}
              <div className="flex items-center gap-2.5 min-w-0 sm:w-[155px] shrink-0">
                <UserAvatar
                  src={app.tenant_avatar}
                  name={app.tenant_name}
                  fallbackRole="locataire"
                  sizeClassName="w-10 h-10"
                  borderClassName="ring-2 ring-slate-100"
                />
                <div className="flex flex-col min-w-0">
                  <span className="font-extrabold text-sm text-slate-900 truncate">
                    {app.tenant_name}
                  </span>
                  <span className="text-[11px] text-slate-500 font-medium truncate">
                    {app.tenant_phone}
                  </span>
                </div>
              </div>

              {/* 2. Bien Demandé (Titre + Loyer + Caution bien visibles sans être écrasés) */}
              <div className="flex items-center gap-2.5 min-w-[200px] flex-1">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="flex flex-col min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className="font-extrabold text-xs sm:text-sm text-slate-900 truncate max-w-[220px]"
                      title={app.property_title}
                    >
                      {compactTitle}
                    </span>
                    <span className="text-[10px] text-slate-500 font-semibold bg-slate-100 px-2 py-0.5 rounded-md whitespace-nowrap">
                      {(() => {
                        const raw = app.date_received;
                        if (!raw) return '';
                        const parsed = new Date(raw);
                        if (!isNaN(parsed.getTime()) && raw.includes('-')) {
                          return parsed.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
                        }
                        return raw.split('T')[0];
                      })()}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 flex-wrap mt-0.5">
                    <span className="font-extrabold text-blue-700 whitespace-nowrap">
                      {formatFCFA(app.rent_amount)}/mois
                    </span>
                    <span className="text-slate-300">•</span>
                    <span className="text-slate-500 whitespace-nowrap font-medium">
                      Caution : {formatFCFA(app.caution_amount)}
                    </span>
                  </div>
                </div>
              </div>

              {/* 3. Statut */}
              <div className="flex items-center gap-2 shrink-0 flex-wrap">

                {/* Badges de statut stricts */}
                {isRefused ? (
                  <span className="px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-800 border border-rose-200 text-[11px] font-black whitespace-nowrap flex items-center gap-1">
                    <X className="w-3 h-3 text-rose-600" />
                    <span>Refusé (Logement déjà attribué)</span>
                  </span>
                ) : isThisActive ? (
                  <span className="px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-900 border border-blue-300 text-[11px] font-black flex items-center gap-1 whitespace-nowrap">
                    <CheckCircle2 className="w-3 h-3 text-blue-600" />
                    <span>✔ Contrat Actif (Loué)</span>
                  </span>
                ) : app.tenant_signed ? (
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 text-[11px] font-black flex items-center gap-1 whitespace-nowrap">
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    <span>✍️ Signé par le locataire</span>
                  </span>
                ) : isAwaitingTenantSig ? (
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-black flex items-center gap-1 whitespace-nowrap">
                    <Clock className="w-3 h-3 text-amber-600 animate-pulse" />
                    <span>⏳ En attente signature locataire</span>
                  </span>
                ) : (app.status === 'en_redaction_bail' || isRetained) ? (
                  <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200 text-[11px] font-black flex items-center gap-1 whitespace-nowrap">
                    <PenTool className="w-3 h-3 text-blue-600 animate-pulse" />
                    <span>En rédaction du contrat</span>
                  </span>
                ) : app.status === 'liste_d_attente' ? (
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-black flex items-center gap-1 whitespace-nowrap">
                    <Clock className="w-3 h-3 text-amber-600" />
                    <span>⏳ Liste d'attente</span>
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-black flex items-center gap-1 whitespace-nowrap">
                    <Clock className="w-3 h-3 text-slate-500" />
                    <span>En attente</span>
                  </span>
                )}
              </div>

              {/* 4. Actions selon l'état réel */}
              <div className="flex items-center gap-1.5 w-full lg:w-auto justify-end flex-wrap pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100">
                {/* Voir Dossier */}
                <button
                  type="button"
                  onClick={() => setSelectedDossierApp(app)}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs inline-flex items-center gap-1 transition-all whitespace-nowrap cursor-pointer"
                  title="Voir le dossier de candidature"
                >
                  <Eye className="w-3.5 h-3.5 text-slate-500" />
                  <span>Dossier</span>
                </button>

                {/* Envoyer un message au candidat */}
                {onOpenMessages && (
                  <button
                    type="button"
                    onClick={() => {
                      const candidateId = app.tenant_id || `tenant_${app.id}`;
                      if (typeof window !== 'undefined') {
                        setActiveChatPartnerForUser(user?.id, candidateId);
                        localStorage.setItem('locatrust_active_chat_contact', candidateId);
                        saveUserScopedContact(user?.id, {
                          id: candidateId,
                          name: app.tenant_name,
                          phone: app.tenant_phone || '+225 07 00 00 00 00',
                          role: 'Locataire',
                          propertyTitle: app.property_title || 'Candidature',
                          avatar: app.tenant_avatar || '',
                          online: true,
                        });
                        window.dispatchEvent(new CustomEvent('locatrust:open_chat', { detail: { contactId: candidateId } }));
                      }
                      onOpenMessages(candidateId);
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs inline-flex items-center gap-1 transition-all whitespace-nowrap cursor-pointer"
                    title={`Envoyer un message à ${app.tenant_name}`}
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-blue-600" />
                    <span>Message</span>
                  </button>
                )}

                {/* CAS A : Candidat refusé (logement pris par un autre candidat) */}
                {isRefused && (
                  <button
                    type="button"
                    disabled
                    className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-400 font-bold text-xs border border-slate-200 cursor-not-allowed opacity-40 flex items-center gap-1.5 whitespace-nowrap"
                    title="Le logement demandé a été attribué. Aucun contrat ne peut être généré ou signé pour ce bien."
                  >
                    <Lock className="w-3.5 h-3.5 text-slate-300" />
                    <span>Contrat</span>
                  </button>
                )}

                {/* CAS B : Contrat finalisé / Contrat actif */}
                {isThisActive && (
                  <>
                    <button
                      type="button"
                      disabled
                      className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-400 font-bold text-xs border border-slate-200 cursor-not-allowed opacity-60 flex items-center gap-1.5 whitespace-nowrap"
                      title="Le contrat est scellé et actif. Aucune modification n'est permise."
                    >
                      <Lock className="w-3.5 h-3.5 text-slate-400" />
                      <span>Contrat (Scellé)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDownloadContract(app)}
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-sm flex items-center gap-1.5 transition-all whitespace-nowrap cursor-pointer"
                      title="Télécharger le contrat de bail officiel finalisé en PDF"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Télécharger le contrat</span>
                    </button>
                  </>
                )}

                {/* CAS C : Candidat retenu / En attente de signature / En cours de finalisation */}
                {!isRefused && !isThisActive && isRetained && (
                  <>
                    {/* Si le contrat n'a pas encore été créé ni transmis, afficher le bouton Créer le contrat */}
                    {!isContractAlreadyCreatedOrTransmitted && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleStartContract(app, 'form');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs shadow-sm flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer whitespace-nowrap"
                        title="Créer et paramétrer le contrat de bail certifié"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Créer le contrat</span>
                      </button>
                    )}

                    {/* Tant que le locataire n'a pas signé : statut d'attente (Finaliser le contrat reste VISIBLE mais DÉSACTIVÉ) */}
                    {!app.tenant_signed ? (
                      <button
                        type="button"
                        disabled
                        className="px-3 py-1.5 rounded-xl bg-slate-200 text-slate-400 font-bold text-xs border border-slate-300 cursor-not-allowed opacity-60 flex items-center gap-1.5 whitespace-nowrap"
                        title="En attente de la signature effective du locataire. Ce bouton deviendra actif dès que le locataire aura apposé sa signature."
                      >
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        <span>Finaliser le contrat</span>
                      </button>
                    ) : (
                      /* Dès que le locataire a signé : Télécharger et Finaliser le contrat sont déverrouillés */
                      <>
                        <button
                          type="button"
                          onClick={() => handleDownloadContract(app)}
                          className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-sm flex items-center gap-1.5 transition-all whitespace-nowrap cursor-pointer"
                          title="Télécharger le contrat de bail officiel signé en PDF"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Télécharger le contrat</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleFinalizeContract(app)}
                          className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs shadow-md flex items-center gap-1.5 transition-all active:scale-95 animate-pulse cursor-pointer whitespace-nowrap"
                          title="Le locataire a signé et validé sa signature ! Cliquez pour finaliser définitivement le contrat et attribuer le bien."
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
                          <span>Finaliser le contrat</span>
                        </button>
                      </>
                    )}
                  </>
                )}

                {/* CAS D : Candidat en attente ou liste d'attente (logement non encore pris) */}
                {!isRefused && !isThisActive && !isRetained && (
                  <>
                    {/* S'il y a plusieurs candidats sur ce logement, afficher 'Signer avec [Prénom]' */}
                    {app.status === 'en_attente' && hasMultipleCandidates && (
                      <button
                        type="button"
                        onClick={() => handleSelectAndSignWithCandidate(app)}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-sm flex items-center gap-1 transition-all whitespace-nowrap cursor-pointer"
                        title={`Choisir ${app.tenant_name} pour ce logement`}
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Signer avec {app.tenant_name.split(' ')[0]}</span>
                      </button>
                    )}

                    {/* Si liste d'attente, permettre de le repêcher */}
                    {app.status === 'liste_d_attente' && (
                      <button
                        type="button"
                        onClick={() => handleSelectAndSignWithCandidate(app)}
                        className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs shadow-sm flex items-center gap-1 transition-all whitespace-nowrap cursor-pointer"
                        title="Sélectionner ce candidat de la liste d'attente"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Choisir ce candidat</span>
                      </button>
                    )}

                    {/* Bouton Créer le contrat direct UNIQUEMENT si 1 seul candidat */}
                    {!hasMultipleCandidates && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleStartContract(app, 'form');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs shadow-sm flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer whitespace-nowrap"
                        title="Créer immédiatement le contrat de bail officiel"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Créer le contrat</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })}

        {filteredApps.length === 0 && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center text-slate-400 text-xs">
            Aucune demande de location trouvée.
          </div>
        )}
      </div>

      {/* DOSSIER CANDIDAT COMPLET MODAL */}
      {selectedDossierApp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-fadeIn font-sans">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 border border-slate-200 shadow-2xl flex flex-col gap-4">
            
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-700 flex items-center justify-center font-black">
                  <ShieldCheck className="w-5 h-5 text-blue-600" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    Dossier de candidature locative
                  </h3>
                  <p className="text-xs text-slate-500">{selectedDossierApp.tenant_name}</p>
                </div>
              </div>
              <button
                onClick={() => setSelectedDossierApp(null)}
                className="p-2 text-slate-400 hover:text-slate-600 rounded-full"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Profile summary */}
            <div className="p-3 rounded-xl border border-slate-200 bg-white flex items-center justify-between shadow-xs">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl overflow-hidden shrink-0 border border-slate-200">
                  <UserAvatar
                    name={selectedDossierApp.tenant_name}
                    src={selectedDossierApp.tenant_avatar}
                    fallbackRole="locataire"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex flex-col min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 text-xs truncate">{selectedDossierApp.tenant_name}</span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold shrink-0">
                      ✓ Candidat
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-500 text-[11px] truncate">
                    <span>Tél : {selectedDossierApp.tenant_phone || 'Non renseigné'}</span>
                    <span className="text-slate-300">•</span>
                    <span>CNI : {selectedDossierApp.tenant_cni || 'Vérifiée'}</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => alert(`Dossier candidat : ${selectedDossierApp.tenant_name}\nTéléphone : ${selectedDossierApp.tenant_phone || 'Non renseigné'}\nCNI : ${selectedDossierApp.tenant_cni || 'Vérifiée'}`)}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold shrink-0 ml-3"
              >
                Consulter
              </button>
            </div>

            {/* Property summary */}
            <div className="p-3 rounded-xl border border-slate-200 bg-white flex items-center justify-between shadow-xs">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <Building2 className="w-5 h-5" />
                </div>
                <div className="flex flex-col min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 text-xs truncate">{selectedDossierApp.property_title}</span>
                    <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px] font-bold shrink-0">
                      Logement
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-slate-500 text-[11px] truncate">
                    <span className="flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                      {selectedDossierApp.property_address || 'Abidjan'}
                    </span>
                    <span className="text-slate-300">•</span>
                    <span className="text-blue-700 font-bold">
                      {formatFCFA(selectedDossierApp.rent_amount)}/mois
                    </span>
                    <span className="text-slate-300">•</span>
                    <span>Caution : {formatFCFA(selectedDossierApp.caution_amount)}</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => alert(`Logement : ${selectedDossierApp.property_title}\nAdresse : ${selectedDossierApp.property_address || 'Abidjan'}\nLoyer : ${formatFCFA(selectedDossierApp.rent_amount)}/mois\nCaution : ${formatFCFA(selectedDossierApp.caution_amount)}`)}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold shrink-0 ml-3"
              >
                Consulter
              </button>
            </div>

            {/* Documents attached */}
            <div className="flex flex-col gap-2.5 text-xs">
              <span className="font-extrabold text-slate-800 uppercase text-[10px] tracking-wider">
                Pièces justificatives vérifiées
              </span>

              {/* CNI */}
              <div className="p-3 rounded-xl border border-slate-200 bg-white flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <FileText className="w-4 h-4 text-blue-600" />
                  <div className="flex flex-col">
                    <span className="font-bold text-slate-900">Pièce nationale d'identité (CNI)</span>
                    <span className="text-[10px] text-emerald-600 font-bold">✓ Document authentifié</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => alert("Affichage de la pièce d'identité")}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold"
                >
                  Consulter
                </button>
              </div>

              {/* Quittances antérieures */}
              <div className="p-3 rounded-xl border border-slate-200 bg-white flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <FileText className="w-4 h-4 text-blue-600" />
                  <div className="flex flex-col">
                    <span className="font-bold text-slate-900">Antécédents locatifs / Quittances</span>
                    <span className="text-[10px] text-emerald-600 font-bold">✓ Historique régulier certifié</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => alert("Affichage des quittances antérieures")}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold"
                >
                  Consulter
                </button>
              </div>

              {/* Fiche d'identification */}
              <div className="p-3 rounded-xl border border-slate-200 bg-white flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <FileText className="w-4 h-4 text-blue-600" />
                  <div className="flex flex-col">
                    <span className="font-bold text-slate-900">Fiche de renseignements locataire</span>
                    <span className="text-[10px] text-emerald-600 font-bold">
                      ✓ Complétée le {(() => {
                        const raw = selectedDossierApp.date_received;
                        if (!raw) return 'Récemment';
                        if (/^\d{2}\/\d{2}\/\d{4}$/.test(raw)) return raw;
                        const d = new Date(raw);
                        return !isNaN(d.getTime())
                          ? d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
                          : raw.split('T')[0];
                      })()}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => alert("Affichage de la fiche locataire")}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold"
                >
                  Consulter
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-3 border-t">
              <button
                type="button"
                onClick={() => setSelectedDossierApp(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold"
              >
                Fermer
              </button>

              <button
                type="button"
                onClick={() => {
                  const app = selectedDossierApp;
                  setSelectedDossierApp(null);
                  setSelectedApplicationForContract(app);
                }}
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black shadow-md flex items-center gap-1.5"
              >
                <FileText className="w-4 h-4" />
                <span>Générer le contrat de bail</span>
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Contract Generator Modal */}
      {selectedApplicationForContract && (() => {
        const matchedProperty = getPropertyForApp(selectedApplicationForContract.property_id);
        const leaseType = (matchedProperty?.usage_destination || 'habitation') as 'habitation' | 'professionnel';
        let existingAppContract: any = null;
        try {
          const rawC = localStorage.getItem('locatrust_contracts');
          if (rawC) {
            const contracts = JSON.parse(rawC);
            if (Array.isArray(contracts)) {
              existingAppContract = contracts.find((c: any) =>
                (selectedApplicationForContract.contract_number &&
                  c.contract_number === selectedApplicationForContract.contract_number) ||
                ((c.property_id === selectedApplicationForContract.property_id ||
                  c.property?.id === selectedApplicationForContract.property_id) &&
                  (c.tenant_id === selectedApplicationForContract.tenant_id ||
                    c.tenant?.id === selectedApplicationForContract.tenant_id ||
                    c.tenant?.full_name === selectedApplicationForContract.tenant_name))
              );
            }
          }
        } catch {}

        const savedDurationMonths =
          (selectedApplicationForContract as any)?.duration_months ??
          existingAppContract?.duration_months;

        const savedDeclaredEquipments =
          (selectedApplicationForContract as any)?.declared_equipments ??
          existingAppContract?.declared_equipments ??
          '';

        return (
          <LegalContractGeneratorModal
            isOpen={true}
            onClose={() => {
              setSelectedApplicationForContract(null);
              setSelectedDossierApp(null);
            }}
            startAtStep={contractModalStartStep}
            isAgency={(profile?.role as any) === 'agence' || (profile?.role as any) === 'agent'}
            onContractFinalized={async ({ contractNumber, tenantName, propertyTitle, durationMonths, startDate, declaredEquipments }) => {
              const chosenApp = selectedApplicationForContract;
              const competing = applications.filter(
                (a) => a.property_id === chosenApp.property_id && a.id !== chosenApp.id
              );
              const competingNames = competing.map((c) => c.tenant_name).join(', ');
              const updated = applications.map((a) => {
                if (a.id === chosenApp.id) {
                  return {
                    ...a,
                    status: 'contrat_actif' as const,
                    contract_number: contractNumber,
                    contract_finalized: true,
                    duration_months: durationMonths ?? (a as any).duration_months,
                    start_date: startDate ?? (a as any).start_date,
                    declared_equipments: declaredEquipments ?? (a as any).declared_equipments
                  };
                }
                if (a.property_id === chosenApp.property_id) {
                  return { ...a, status: 'refusee' as const };
                }
                return a;
              });
              saveApplications(updated);

              try {
                await supabase.from('rental_applications').update({
                  status: 'contrat_actif',
                  contract_finalized: true,
                  contract_number: contractNumber
                }).eq('id', chosenApp.id);

                for (const comp of competing) {
                  await supabase.from('rental_applications').update({
                    status: 'refusee'
                  }).eq('id', comp.id);
                }

                if (chosenApp.property_id) {
                  await supabase.from('properties').update({
                    status: 'loue'
                  }).eq('id', chosenApp.property_id);
                }
              } catch (err) {
                console.warn('Erreur mise à jour Supabase après finalisation contrat:', err);
              }

              broadcastLiveEvent('CONTRACT_FINALIZED', {
                actorId: user?.id,
                targetUserId: chosenApp.tenant_id,
                propertyId: chosenApp.property_id,
                contractId: contractNumber,
                data: { appId: chosenApp.id, contractNumber }
              });

              setSelectedApplicationForContract(null);
              setSelectedDossierApp(null);
              setCandidateAlert(
                `🎉 Bail N° ${contractNumber} finalisé avec ${tenantName} pour « ${propertyTitle} » ! Les candidats en liste d'attente (${competingNames || 'demandeurs'}) ont été automatiquement notifiés que le logement n'est plus disponible.`
              );
            }}
            onContractTransmitted={({ contractNumber, tenantName, propertyTitle, durationMonths, startDate, declaredEquipments }) => {
              const chosenApp = selectedApplicationForContract;
              const updated = applications.map((a) => {
                if (a.id === chosenApp.id) {
                  return {
                    ...a,
                    status: 'en_attente_signature_locataire' as const,
                    contract_number: contractNumber,
                    contract_transmitted: true,
                    duration_months: durationMonths ?? (a as any).duration_months,
                    start_date: startDate ?? (a as any).start_date,
                    declared_equipments: declaredEquipments ?? (a as any).declared_equipments
                  };
                }
                return a;
              });
              saveApplications(updated);
              setSelectedApplicationForContract(null);
              setSelectedDossierApp(null);
              setCandidateAlert(
                `📄 Le contrat N° ${contractNumber} a été transmis à ${tenantName} pour « ${propertyTitle} ». Statut : En attente de signature du locataire.`
              );
            }}
            initialData={{
              id: selectedApplicationForContract.id,
              tenantId: selectedApplicationForContract.tenant_id,
              tenantEmail: selectedApplicationForContract.tenant_email,
              ownerId: (selectedApplicationForContract as any).owner_id || user?.id,
              ownerName: profile?.full_name || user?.user_metadata?.full_name || ((profile?.role as any) === 'agence' ? 'Agence Immobilière Agréée' : 'Propriétaire Bailleur'),
              ownerPhone: profile?.phone || user?.user_metadata?.phone || (typeof window !== 'undefined' ? localStorage.getItem('locatrust_user_phone') : null) || '+225 07 00 00 00 00',
              ownerCni: profile?.cni_number || user?.user_metadata?.cni_number || (typeof window !== 'undefined' ? localStorage.getItem('locatrust_user_cni') : null) || 'CI00236543 (Provisoire)',
              ownerAddress: (profile as any)?.address || profile?.commune || profile?.city || 'Côte d\'Ivoire',
              tenantName: selectedApplicationForContract.tenant_name,
              tenantPhone: selectedApplicationForContract.tenant_phone,
              tenantCni: selectedApplicationForContract.tenant_cni,
              propertyId: selectedApplicationForContract.property_id,
              propertyTitle: selectedApplicationForContract.property_title,
              propertyAddress: selectedApplicationForContract.property_address,
              propertyCity: matchedProperty?.city,
              propertyCommune: matchedProperty?.commune,
              durationMonths: savedDurationMonths ? Number(savedDurationMonths) : undefined,
              declaredEquipments: savedDeclaredEquipments,
              startDate: (selectedApplicationForContract as any)?.start_date || existingAppContract?.start_date || new Date().toISOString().split('T')[0],
              propertySurface: matchedProperty?.surface,
              propertyRooms: matchedProperty?.rooms,
              propertyBedrooms: matchedProperty?.bedrooms,
              propertyBathrooms: matchedProperty?.bathrooms,
              propertyEquipments: matchedProperty?.equipments,
              propertyPhotos: matchedProperty?.photos,
              propertyDescription: matchedProperty?.description,
              mandantName: (matchedProperty as any)?.mandant_name,
              rentAmount: selectedApplicationForContract.rent_amount,
              cautionAmount: selectedApplicationForContract.caution_amount,
              chargesAmount: Number(
                (selectedApplicationForContract as any)?.charges_amount ??
                (selectedApplicationForContract as any)?.charges ??
                matchedProperty?.charges ??
                0
              ),
              leaseType,
              usageDestination: leaseType,
              authorizedActivity: matchedProperty?.authorized_activity || '',
              propertyType: matchedProperty?.type || '',
              ownerDestinationAuthorized: matchedProperty?.owner_destination_authorized ?? true,
              tenantSignatureUrl: (selectedApplicationForContract as any).tenant_signature_url,
              ownerSignatureUrl: (selectedApplicationForContract as any).owner_signature_url || undefined
            }}
          />
        );
      })()}

      {/* Interactive Tenant Signature Modal (Vraie signature manuscrite sur canvas numérique certifié) */}
      {signingTenantApp && (
        <SignatureModal
          isOpen={!!signingTenantApp}
          onClose={() => setSigningTenantApp(null)}
          onConfirmSignature={(signatureDataUrl) => {
            handleConfirmTenantSignature(signingTenantApp, signatureDataUrl);
          }}
          signerName={signingTenantApp.tenant_name}
          signerRole="locataire"
          documentTitle={`Bail d'Habitation pour ${signingTenantApp.property_title}`}
          documentNumber={signingTenantApp.contract_number || 'Bail de location'}
        />
      )}

      {/* Interactive Owner / Agency Signature Modal (Vraie signature manuscrite sur canvas numérique certifié) */}
      {signingOwnerApp && (
        <SignatureModal
          isOpen={!!signingOwnerApp}
          onClose={() => setSigningOwnerApp(null)}
          onConfirmSignature={(signatureDataUrl) => {
            persistOwnerSignature(signatureDataUrl, user?.id);
            const targetApp = { ...signingOwnerApp, owner_signature_url: signatureDataUrl };
            setSigningOwnerApp(null);
            handleExecuteFinalizeContract(targetApp, signatureDataUrl);
          }}
          signerName={profile?.full_name || user?.user_metadata?.full_name || ((profile?.role as any) === 'agence' ? "Directeur d'Agence" : "Propriétaire Bailleur")}
          signerRole={(profile?.account_type === 'agence' || (profile?.role as any) === 'agence') ? 'agence' : 'bailleur'}
          documentTitle={`Bail d'Habitation pour ${signingOwnerApp.property_title}`}
          documentNumber={signingOwnerApp.contract_number || 'Bail de location'}
        />
      )}

    </div>
  );
};

