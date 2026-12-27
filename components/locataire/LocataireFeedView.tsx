'use client';

import React, { useState, useEffect } from 'react';
import {
  Search,
  MapPin,
  Heart,
  MessageSquare,
  Send,
  ShieldCheck,
  Video,
  Camera,
  Compass,
  MoreHorizontal,
  Bed,
  Sofa,
  Bath,
  Maximize2,
  Building,
  Building2,
  RotateCcw,
  Clock,
  Key,
  CheckCircle2,
  X,
  Calendar,
  Layers,
  Sparkles,
  AlertCircle,
  ShieldAlert,
  ArrowRight,
  Loader2,
  FileText,
  PenTool
} from 'lucide-react';
import { formatFCFA } from '@/lib/utils';
import { getAvailableProperties, getContracts, getRentPayments } from '@/src/lib/db';
import { computePortfolioRentMetrics } from '@/lib/payments/rentScheduleEngine';
import { Property } from '@/types/database.types';
import { triggerCelebration } from '@/lib/celebration';
import { pushGlobalNotification } from '@/lib/waitingListNotifications';
import { useAuth } from '@/src/context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { PropertyGridSkeleton } from '@/components/common/SkeletonLoader';
import { TopProgressBar } from '@/components/common/TopProgressBar';
import { createRentalApplication } from '@/lib/supabase/services';
import { supabase } from '@/src/lib/supabase';
import { sendChatMessage, sendRealChatMessage, saveUserScopedContact, setActiveChatPartnerForUser } from '@/lib/messagingStore';
import { broadcastLiveEvent } from '@/lib/supabaseRealtime';
import { getUnifiedReceipts } from '@/lib/receiptsStore';

const isValidUuid = (str?: string | null): boolean =>
  Boolean(str && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str));

interface LocataireFeedViewProps {
  onOpenMessages?: (landlordName?: string) => void;
  onNavigateTab?: (tab: string) => void;
}

export const LocataireFeedView: React.FC<LocataireFeedViewProps> = ({
  onOpenMessages,
  onNavigateTab
}) => {
  // Feed search & filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [cityFilter, setCityFilter] = useState('');
  const [districtFilter, setDistrictFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [budgetFilter, setBudgetFilter] = useState('');
  const [roomsFilter, setRoomsFilter] = useState('Toutes');
  const [visibleCount, setVisibleCount] = useState<number>(10);

  const [likedPosts, setLikedPosts] = useState<Record<string, boolean>>({});
  const [likeCounts, setLikeCounts] = useState<Record<string, number>>({});
  const [tenantLateInfo, setTenantLateInfo] = useState<{ lateAmount: number; lateMonthsCount: number }>({
    lateAmount: 0,
    lateMonthsCount: 0
  });

  // Gallery Modal State
  const [galleryModal, setGalleryModal] = useState<{
    item: any;
    activeIndex: number;
  } | null>(null);

  const openGallery = (item: any, index: number = 0) => {
    setGalleryModal({ item, activeIndex: index });
  };

  const closeGallery = () => setGalleryModal(null);

  const galleryImages = (item: any): string[] => {
    if (Array.isArray(item.images?.all) && item.images.all.length > 0) {
      return item.images.all;
    }
    return [item.images?.main, item.images?.thumb1, item.images?.thumb2].filter(Boolean);
  };

  // Modals state
  const { user, profile } = useAuth();
  const navigate = useNavigate();

  // Calcul réel des retards de loyer du locataire depuis Supabase
  useEffect(() => {
    const uid = user?.id;
    if (!uid) {
      setTenantLateInfo({ lateAmount: 0, lateMonthsCount: 0 });
      return;
    }

    let active = true;
    const loadTenantLateMetrics = async () => {
      try {
        const [contractsRes, paymentsRes] = await Promise.all([
          getContracts(uid, 'locataire'),
          getRentPayments(uid, 'locataire')
        ]);
        if (!active) return;
        const contracts = Array.isArray(contractsRes?.data) ? contractsRes.data : [];
        const payments = Array.isArray(paymentsRes?.data) ? paymentsRes.data : [];
        const metrics = computePortfolioRentMetrics(contracts, payments, []);
        setTenantLateInfo({
          lateAmount: Number(metrics.totalLateRent || 0),
          lateMonthsCount: Number(metrics.totalLateMonthsCount || 0)
        });
      } catch {
        // Non bloquant
      }
    };

    loadTenantLateMetrics();
    const onRefresh = () => loadTenantLateMetrics();
    window.addEventListener('locatrust:payments-updated', onRefresh);
    window.addEventListener('locatrust:contracts-updated', onRefresh);
    return () => {
      active = false;
      window.removeEventListener('locatrust:payments-updated', onRefresh);
      window.removeEventListener('locatrust:contracts-updated', onRefresh);
    };
  }, [user?.id]);
  const isVerified = profile?.verification_status === 'verifie';
  const [showKycBlockModal, setShowKycBlockModal] = useState<boolean>(false);
  const [kycBlockAction, setKycBlockAction] = useState<string>('candidater pour un logement');

  const [selectedRental, setSelectedRental] = useState<any | null>(null);
  const [isApplyModalOpen, setIsApplyModalOpen] = useState(false);
  const [isMessageModalOpen, setIsMessageModalOpen] = useState(false);
  const [desiredDate, setDesiredDate] = useState('2026-10-01');
  const [applyComment, setApplyComment] = useState('Bonjour, je souhaite visiter et candidater pour ce logement. Mon dossier est complet.');
  const [directMessageText, setDirectMessageText] = useState('Bonjour, ce logement est-il toujours disponible ? Je souhaiterais planifier une visite.');
  const [applySuccessModal, setApplySuccessModal] = useState(false);
  const [duplicateAppModal, setDuplicateAppModal] = useState(false);
  const [noticeModal, setNoticeModal] = useState<{ title: string; message: string } | null>(null);
  const [isSubmittingApp, setIsSubmittingApp] = useState(false);
  const [isSendingDirectMessage, setIsSendingDirectMessage] = useState(false);

  // States pour les vidéos et demandes de visite réelles
  const [activeVideoModal, setActiveVideoModal] = useState<string | null>(null);
  const [isVisitModalOpen, setIsVisitModalOpen] = useState(false);
  const [selectedVisitRental, setSelectedVisitRental] = useState<any>(null);
  const [visitDate, setVisitDate] = useState(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return tomorrow.toISOString().split('T')[0];
  });
  const [visitTime, setVisitTime] = useState('10:00');
  const [visitComment, setVisitComment] = useState('Bonjour, je souhaite visiter ce logement. Merci.');
  const [isSubmittingVisit, setIsSubmittingVisit] = useState(false);
  const [visitSuccessModal, setVisitSuccessModal] = useState<{ propertyTitle: string; date: string; time: string } | null>(null);

  const toggleLike = (id: string) => {
    setLikedPosts(prev => {
      const isLiked = !prev[id];
      setLikeCounts(cPrev => ({
        ...cPrev,
        [id]: isLiked ? (cPrev[id] || 0) + 1 : Math.max(0, (cPrev[id] || 1) - 1)
      }));
      return { ...prev, [id]: isLiked };
    });
  };

  const handleApply = (rental: any) => {
    if (!isVerified) {
      setKycBlockAction('candidater pour un logement');
      setShowKycBlockModal(true);
      return;
    }
    setSelectedRental(rental);
    setIsApplyModalOpen(true);
  };

  const handleMessage = (rental: any) => {
    if (!isVerified) {
      setKycBlockAction('contacter le bailleur et échanger par message');
      setShowKycBlockModal(true);
      return;
    }
    setSelectedRental(rental);
    setIsMessageModalOpen(true);
  };

  const handleOpenVisitModal = (rental: any) => {
    if (!isVerified) {
      setKycBlockAction('planifier une visite');
      setShowKycBlockModal(true);
      return;
    }
    setSelectedVisitRental(rental);
    setIsVisitModalOpen(true);
  };

  const submitVisitRequest = async (e?: React.FormEvent) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    if (!selectedVisitRental || isSubmittingVisit || !visitDate) return;

    setIsSubmittingVisit(true);
    try {
      const applicantId = user?.id || profile?.id || 'usr_tenant';
      const applicantName = profile?.full_name || user?.user_metadata?.full_name || (user?.email ? user.email.split('@')[0] : 'Candidat Locataire');
      const applicantPhone = profile?.phone || user?.user_metadata?.phone || '+225 07 00 00 00 00';
      const applicantEmail = user?.email || (profile as any)?.email || '';
      const applicantAvatar = profile?.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(applicantName)}&background=0284c7&color=fff`;

      const isAgencyProp = Boolean(
        selectedVisitRental.agencyId ||
        selectedVisitRental.agency_id ||
        selectedVisitRental.is_agency ||
        selectedVisitRental.roleBadge?.toLowerCase().includes('agence')
      );
      const targetAgencyId = selectedVisitRental.agencyId || selectedVisitRental.agency_id || (isAgencyProp ? (selectedVisitRental.ownerId || selectedVisitRental.owner?.id) : undefined);
      const targetOwnerId = selectedVisitRental.ownerId || selectedVisitRental.owner?.id || targetAgencyId || selectedVisitRental.mandant_id || 'usr_owner';
      const primaryRecipientId = targetAgencyId || targetOwnerId;

      const visitPayload = {
        id: crypto.randomUUID(),
        property_id: selectedVisitRental.id,
        property_title: selectedVisitRental.title,
        property_address: selectedVisitRental.location,
        tenant_id: applicantId,
        tenant_name: applicantName,
        tenant_phone: applicantPhone,
        tenant_email: applicantEmail,
        tenant_avatar: applicantAvatar,
        owner_id: targetOwnerId,
        agency_id: targetAgencyId,
        request_date: new Date().toISOString().split('T')[0],
        preferred_date: visitDate,
        preferred_time: visitTime,
        comment: visitComment.trim(),
        status: 'en_attente'
      };

      // 1. Sauvegarde dans Supabase visit_requests
      try {
        await supabase.from('visit_requests').insert([visitPayload]);
      } catch (sbErr) {
        console.warn('Notice Supabase visit_requests insert:', sbErr);
      }

      // 2. Persistance locale
      if (typeof window !== 'undefined') {
        const raw = localStorage.getItem('locatrust_visit_requests');
        let currentVisits: any[] = [];
        if (raw) {
          try { currentVisits = JSON.parse(raw); } catch {}
        }
        const updated = [visitPayload, ...currentVisits.filter((v: any) => v.id !== visitPayload.id)];
        localStorage.setItem('locatrust_visit_requests', JSON.stringify(updated));
        window.dispatchEvent(new CustomEvent('locatrust:visits-updated', { detail: { visits: updated } }));
      }

      // 3. Notification pour le propriétaire ou l'agence
      pushGlobalNotification({
        title: 'Nouvelle demande de visite reçue',
        description: `${applicantName} souhaite visiter « ${selectedVisitRental.title} » le ${visitDate} à ${visitTime}.`,
        category: 'visite',
        targetTab: 'visits',
        targetRole: isAgencyProp ? 'agence' : 'proprietaire',
        targetUserId: primaryRecipientId,
        senderUserId: applicantId,
        payload: {
          visitId: visitPayload.id,
          propertyId: selectedVisitRental.id,
          tenantId: applicantId
        }
      });

      broadcastLiveEvent('APPLICATION_SUBMITTED' as any, {
        actorId: applicantId,
        targetUserId: primaryRecipientId,
        propertyId: selectedVisitRental.id,
        data: visitPayload,
        timestamp: new Date().toISOString()
      });

      triggerCelebration();
      setIsVisitModalOpen(false);
      setVisitSuccessModal({
        propertyTitle: selectedVisitRental.title,
        date: visitDate,
        time: visitTime
      });
    } catch (err: any) {
      console.warn('Erreur demande de visite:', err);
      alert('Une erreur est survenue lors de l\'envoi de votre demande de visite.');
    } finally {
      setIsSubmittingVisit(false);
    }
  };

  const submitApplication = async (e?: React.FormEvent) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    if (!selectedRental || isSubmittingApp) return;

    setIsSubmittingApp(true);

    try {
      // 0. Récupération robuste de l'utilisateur et de la session Supabase
      const sessionRes = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
      const activeUser = sessionRes?.data?.session?.user || user;
      const applicantId = activeUser?.id || profile?.id || user?.id || 'usr_tenant';
      const applicantName = profile?.full_name || activeUser?.user_metadata?.full_name || (activeUser?.email ? activeUser.email.split('@')[0] : 'Candidat Locataire');
      const applicantPhone = profile?.phone || activeUser?.user_metadata?.phone || '+225 07 00 00 00 00';
      const applicantEmail = activeUser?.email || (profile as any)?.email || 'locataire@locatrust.ci';
      const rawApplicantAvatar = profile?.avatar_url || '';
      const applicantAvatar = rawApplicantAvatar.startsWith('data:') && rawApplicantAvatar.length > 2048
        ? ''
        : (rawApplicantAvatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(applicantName)}&background=0284c7&color=fff`);
      const rawOwnerAvatar = typeof selectedRental.authorAvatar === 'string' ? selectedRental.authorAvatar : '';
      const safeOwnerAvatar = rawOwnerAvatar.startsWith('data:') && rawOwnerAvatar.length > 2048 ? '' : rawOwnerAvatar;

      let targetAgencyId = selectedRental.agencyId || selectedRental.agency_id;
      let targetOwnerId = selectedRental.ownerId || selectedRental.owner_id || selectedRental.owner?.id || selectedRental.mandant_id;
      let realRent = Number(selectedRental.price || selectedRental.rent || 0);
      let realCaution = Number(
        (selectedRental as any).caution ||
        (selectedRental as any).caution_amount ||
        (realRent > 0 ? realRent * 2 : 0)
      );
      let realTitle = selectedRental.title || 'Logement';
      let realAddress = selectedRental.location || (selectedRental as any).property_address || (selectedRental as any).address || 'Côte d\'Ivoire';
      let realOwnerName = selectedRental.authorName || selectedRental.ownerName || (selectedRental as any).owner_name;

      // Résolution certifiée directe depuis la table Supabase properties
      if (isValidUuid(selectedRental.id)) {
        try {
          const { data: propRow } = await supabase
            .from('properties')
            .select('owner_id, agency_id, rent, caution, title, city, commune, owner_name')
            .eq('id', selectedRental.id)
            .maybeSingle();
          if (propRow) {
            if (propRow.owner_id && isValidUuid(propRow.owner_id)) targetOwnerId = propRow.owner_id;
            if (propRow.agency_id && isValidUuid(propRow.agency_id)) targetAgencyId = propRow.agency_id;
            if (Number(propRow.rent) > 0) realRent = Number(propRow.rent);
            if (Number(propRow.caution) > 0) realCaution = Number(propRow.caution);
            if (propRow.title) realTitle = propRow.title;
            if (propRow.commune || propRow.city) realAddress = `${propRow.commune ? propRow.commune + ', ' : ''}${propRow.city || 'Abidjan'}`;
            if (propRow.owner_name && !realOwnerName) realOwnerName = propRow.owner_name;
          }
        } catch (fetchErr) {
          console.warn('Erreur résolution détails propriété pour candidature:', fetchErr);
        }
      }

      const isAgencyProp = Boolean(
        targetAgencyId ||
        selectedRental.is_agency ||
        selectedRental.roleBadge?.toLowerCase().includes('agence')
      );
      const primaryRecipientId = targetAgencyId || targetOwnerId;

      const generatedAppId = typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `app_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

      const newApp = {
        id: generatedAppId,
        property_id: selectedRental.id,
        property_title: realTitle,
        property_address: realAddress,
        rent_amount: realRent,
        caution_amount: realCaution,
        date_received: desiredDate || new Date().toISOString().split('T')[0],
        status: 'en_attente' as const,
        dossier_status: 'complet' as const,
        tenant_id: applicantId,
        tenant_name: applicantName,
        tenant_avatar: applicantAvatar,
        tenant_phone: applicantPhone,
        tenant_email: applicantEmail,
        tenant_cni: (profile as any)?.cni_number || 'CI-ABJ-2024-B-89412',
        owner_id: targetOwnerId,
        agency_id: targetAgencyId,
        agency_name: isAgencyProp ? realOwnerName : undefined,
        is_agency: isAgencyProp,
        mandant_id: selectedRental.mandant_id,
        owner_name: realOwnerName || 'Propriétaire Bailleur',
        owner_phone: selectedRental.ownerPhone || '+225 07 00 00 00 00',
        owner_avatar: safeOwnerAvatar,
        tenant_signed: false,
        comment: applyComment,
        documents: {
          cni_url: 'https://images.unsplash.com/photo-1589829545856-d10d557cf95f?auto=format&fit=crop&w=800&q=80',
          quittances_url: 'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?auto=format&fit=crop&w=800&q=80',
          attestation_url: 'https://images.unsplash.com/photo-1450133064473-71024230f91b?auto=format&fit=crop&w=800&q=80'
        }
      };

      const existingRaw = typeof window !== 'undefined' ? localStorage.getItem('locatrust_rental_applications') : null;
      let currentApps: any[] = [];
      if (existingRaw) {
        try { currentApps = JSON.parse(existingRaw); } catch {}
      }

      // 1. Sauvegarde certifiée et prioritaire dans Supabase (Source Unique de Vérité)
      let persistedAppId = generatedAppId;
      let alreadyExistsOnServer = false;
      try {
        const createRes = await createRentalApplication({
          id: generatedAppId,
          property_id: selectedRental.id,
          owner_id: targetOwnerId,
          agency_id: targetAgencyId,
          tenant_id: isValidUuid(applicantId) ? applicantId : undefined,
          tenant_name: applicantName,
          tenant_email: applicantEmail,
          tenant_phone: applicantPhone,
          tenant_cni: (profile as any)?.cni_number || '',
          tenant_avatar: applicantAvatar,
          property_title: realTitle,
          property_address: realAddress,
          rent_amount: realRent,
          caution_amount: realCaution,
          status: 'en_attente',
          dossier_status: 'complet',
          monthly_income: realRent * 3,
          profession: 'Locataire vérifié',
          message: applyComment,
          comment: applyComment,
          documents: newApp.documents as any
        });
        if (createRes?.alreadyExists) {
          alreadyExistsOnServer = true;
        }
        if (createRes?.data?.id) {
          persistedAppId = createRes.data.id;
        }
      } catch (dbErr) {
        console.warn('Notice insertion Supabase createRentalApplication:', dbErr);
      }

      if (alreadyExistsOnServer) {
        setIsApplyModalOpen(false);
        setIsSubmittingApp(false);
        setDuplicateAppModal(true);
        return;
      }

      newApp.id = persistedAppId;

      // 2. Mise à jour de l'état local et événement de synchronisation (protégée contre QuotaExceededError)
      const updatedApps = [newApp, ...currentApps.filter((a: any) => a.id !== newApp.id && a.id !== generatedAppId)];
      try {
        localStorage.setItem('locatrust_rental_applications', JSON.stringify(updatedApps));
      } catch {
        try {
          localStorage.removeItem('locatrust_properties');
          localStorage.setItem('locatrust_rental_applications', JSON.stringify(updatedApps));
        } catch {}
      }
      window.dispatchEvent(new CustomEvent('locatrust:applications-updated', { detail: { updatedApps } }));

      // 3. Synchronisation temps réel immédiate multi-appareils (Bailleur + Agence)
      broadcastLiveEvent('APPLICATION_SUBMITTED', {
        actorId: applicantId,
        targetUserId: primaryRecipientId,
        propertyId: selectedRental.id,
        data: newApp,
        timestamp: new Date().toISOString()
      });

      // 4. Notification persistante dans Supabase notifications
      if (isValidUuid(primaryRecipientId)) {
        try {
          await supabase.from('notifications').insert({
            id: crypto.randomUUID(),
            user_id: primaryRecipientId,
            title: 'Nouvelle demande de location',
            message: `${applicantName} souhaite louer « ${realTitle} ».`,
            description: `${applicantName} souhaite louer « ${realTitle} ». Loyer : ${realRent.toLocaleString('fr-FR')} FCFA/mois.`,
            type: 'demande',
            category: 'demande',
            target_role: isAgencyProp ? 'agence' : 'proprietaire',
            read: false,
            is_read: false,
            data: {
              applicationId: newApp.id,
              rental_request_id: newApp.id,
              propertyId: selectedRental.id,
              tenantId: applicantId,
              targetTab: 'applications'
            },
            payload: {
              applicationId: newApp.id,
              rental_request_id: newApp.id,
              propertyId: selectedRental.id,
              tenantId: applicantId,
              targetTab: 'applications'
            }
          });
        } catch (nErr) {
          console.warn('Erreur Supabase notification bailleur:', nErr);
        }
      }

      // Notification officielle globale avec redirection vers la demande
      pushGlobalNotification({
        title: 'Nouvelle demande de location',
        description: `${applicantName} souhaite louer « ${realTitle} ».`,
        category: 'demande',
        targetTab: 'applications',
        targetRole: isAgencyProp ? 'agence' : 'proprietaire',
        targetUserId: primaryRecipientId,
        senderUserId: applicantId,
        senderAvatar: applicantAvatar,
        payload: {
          applicationId: newApp.id,
          rental_request_id: newApp.id,
          propertyId: selectedRental.id,
          tenantId: applicantId,
          agencyId: targetAgencyId,
          ownerId: targetOwnerId
        }
      });

      if (targetAgencyId && targetOwnerId && targetAgencyId !== targetOwnerId) {
        if (isValidUuid(targetOwnerId)) {
          try {
            await supabase.from('notifications').insert({
              id: crypto.randomUUID(),
              user_id: targetOwnerId,
              title: 'Nouvelle demande de location',
              message: `${applicantName} souhaite louer « ${realTitle} ».`,
              description: `${applicantName} souhaite louer « ${realTitle} ». Loyer : ${realRent.toLocaleString('fr-FR')} FCFA/mois.`,
              type: 'demande',
              category: 'demande',
              target_role: 'proprietaire',
              read: false,
              is_read: false,
              data: {
                applicationId: newApp.id,
                rental_request_id: newApp.id,
                propertyId: selectedRental.id,
                tenantId: applicantId,
                targetTab: 'applications'
              },
              payload: {
                applicationId: newApp.id,
                rental_request_id: newApp.id,
                propertyId: selectedRental.id,
                tenantId: applicantId,
                targetTab: 'applications'
              }
            });
          } catch {}
        }

        pushGlobalNotification({
          title: 'Nouvelle demande de location',
          description: `${applicantName} souhaite louer « ${realTitle} ».`,
          category: 'demande',
          targetTab: 'applications',
          targetRole: 'proprietaire',
          targetUserId: targetOwnerId,
          senderUserId: applicantId,
          senderAvatar: applicantAvatar,
          payload: {
            applicationId: newApp.id,
            rental_request_id: newApp.id,
            propertyId: selectedRental.id,
            tenantId: applicantId,
            agencyId: targetAgencyId,
            ownerId: targetOwnerId
          }
        });
      }

      // Stocker les coordonnées du propriétaire ou de l'agence uniquement pour le locataire courant
      if (typeof window !== 'undefined') {
        setActiveChatPartnerForUser(applicantId, primaryRecipientId);
        saveUserScopedContact(applicantId, {
          id: primaryRecipientId,
          name: selectedRental.authorName || selectedRental.ownerName || 'Bailleur',
          phone: selectedRental.ownerPhone || '+225 07 00 00 00 00',
          role: selectedRental.roleBadge || (isAgencyProp ? 'Agence Immobilière Agréée' : 'Propriétaire Bailleur'),
          propertyTitle: selectedRental.title,
          avatar: selectedRental.authorAvatar || '',
          online: true,
        });
      }

      // 5. Envoi message automatique dans la messagerie du propriétaire / agence
      try {
        const introMsg = `Bonjour, je viens de déposer ma candidature certifiée pour le bien « ${selectedRental.title} ». ${applyComment ? `Message : "${applyComment}"` : ''}`;
        sendRealChatMessage(applicantId, primaryRecipientId, introMsg, {
          propertyId: selectedRental.id,
          propertyTitle: selectedRental.title
        }).catch(() => {});
      } catch (msgErr) {
        console.warn('Chat message warning:', msgErr);
      }

      // Fermeture immédiate du modal et déclenchement de la célébration
      setIsApplyModalOpen(false);
      setApplySuccessModal(true);
      triggerCelebration('send');
    } catch (error) {
      console.error('Error submitting rental application:', error);
      setIsApplyModalOpen(false);
      setApplySuccessModal(true);
    } finally {
      setIsSubmittingApp(false);
    }
  };

  const submitMessage = async (e?: React.FormEvent) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    if (!selectedRental || isSendingDirectMessage) return;

    setIsSendingDirectMessage(true);

    try {
      const applicantId = user?.id || profile?.id;
      if (!applicantId) {
        setIsMessageModalOpen(false);
        setNoticeModal({
          title: 'Connexion requise',
          message: 'Veuillez vous connecter pour contacter directement le bailleur.'
        });
        setIsSendingDirectMessage(false);
        return;
      }
      const targetOwnerId = selectedRental.ownerId || selectedRental.agencyId || selectedRental.mandant_id;
      if (!targetOwnerId) {
        setIsMessageModalOpen(false);
        setNoticeModal({
          title: 'Coordonnées indisponibles',
          message: 'Les coordonnées du bailleur sont temporairement indisponibles pour ce bien.'
        });
        setIsSendingDirectMessage(false);
        return;
      }
      const textToSend = directMessageText.trim() || 'Bonjour, ce logement est-il toujours disponible ? Je souhaiterais planifier une visite.';

      // 1. Mémoriser le contact actif AVANT l'envoi pour que la diffusion Realtime contienne toutes les métadonnées
      if (typeof window !== 'undefined') {
        const myName = profile?.full_name || user?.name || (user as any)?.full_name || 'Locataire';
        const myPhone = profile?.phone || (user as any)?.phone || '';
        const myAvatar = profile?.avatar_url || (user as any)?.avatar_url || localStorage.getItem('locatrust_user_avatar') || '';
        saveUserScopedContact(targetOwnerId, {
          id: applicantId,
          name: myName,
          phone: myPhone,
          role: 'Locataire Preneur',
          propertyTitle: selectedRental.title || 'Bien immobilier',
          avatar: myAvatar,
          online: true
        });

        setActiveChatPartnerForUser(applicantId, targetOwnerId);
        const contactInfo = {
          id: targetOwnerId,
          name: selectedRental.authorName || selectedRental.ownerName || 'Bailleur',
          phone: selectedRental.ownerPhone || '+225 07 00 00 00 00',
          role: selectedRental.roleBadge || 'Propriétaire Bailleur',
          propertyTitle: selectedRental.title || 'Bien immobilier',
          avatar: selectedRental.authorAvatar || '',
          online: true
        };
        saveUserScopedContact(applicantId, contactInfo);
      }

      // 2. Envoi réel dans Supabase + Cache Local + Diffusion Realtime
      await sendRealChatMessage(applicantId, targetOwnerId, textToSend, {
        propertyId: selectedRental.id,
        propertyTitle: selectedRental.title
      });

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('locatrust:open_chat', { detail: { contactId: targetOwnerId } }));
      }

      triggerCelebration('send');
      setIsMessageModalOpen(false);
      setDirectMessageText('Bonjour, ce logement est-il toujours disponible ? Je souhaiterais planifier une visite.');

      if (onOpenMessages) {
        onOpenMessages(targetOwnerId);
      } else if (onNavigateTab) {
        onNavigateTab('messages');
      }
    } catch (error) {
      console.error('Error sending direct message:', error);
      setIsMessageModalOpen(false);
      setNoticeModal({
        title: 'Envoi interrompu',
        message: "Impossible d'envoyer le message pour le moment. Vérifiez votre connexion et réessayez."
      });
    } finally {
      setIsSendingDirectMessage(false);
    }
  };

  // State pour données réelles Supabase
  const [properties, setProperties] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const hasLoadedOnceRef = React.useRef(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const fetchProperties = async (isBackground = false) => {
    if (hasLoadedOnceRef.current || isBackground || properties.length > 0) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    setLoadError(null);
    try {
      // 1. Biens créés localement (localStorage immédiat)
      let localProps: any[] = [];
      if (typeof window !== 'undefined') {
        try {
          const raw = localStorage.getItem('locatrust_properties');
          if (raw) localProps = JSON.parse(raw);
        } catch {}
      }

      // 2. Biens certifiés Supabase
      const { data, error } = await getAvailableProperties();
      const dbProps = data || [];

      // Identifiants des biens déjà loués / avec contrat actif (localStorage + Supabase contracts & rental_applications)
      const rentedPropertyIds = new Set<string>();
      const terminatedPropertyIds = new Set<string>();

      try {
        const contractsRaw = localStorage.getItem('locatrust_contracts');
        if (contractsRaw) {
          const contractsList = JSON.parse(contractsRaw);
          if (Array.isArray(contractsList)) {
            contractsList.forEach((c: any) => {
              const pId = c.property_id || c.property?.id;
              if (!pId) return;
              if (c.status === 'termine' || c.status === 'resilie' || c.status === 'cloture') {
                terminatedPropertyIds.add(pId);
              } else if (c.status === 'actif' || c.status === 'contrat_actif' || Boolean(c.tenant_signed)) {
                rentedPropertyIds.add(pId);
              }
            });
          }
        }
      } catch {}

      try {
        const { data: sbContracts } = await supabase
          .from('contracts')
          .select('property_id, status, owner_signed, tenant_signed');
        if (sbContracts && Array.isArray(sbContracts)) {
          sbContracts.forEach((c: any) => {
            if (!c.property_id) return;
            if (c.status === 'termine' || c.status === 'resilie' || c.status === 'cloture') {
              terminatedPropertyIds.add(c.property_id);
            } else if (c.status === 'actif' || c.status === 'contrat_actif' || Boolean(c.tenant_signed)) {
              rentedPropertyIds.add(c.property_id);
            }
          });
        }
      } catch {}

      try {
        const { data: sbApps } = await supabase
          .from('rental_applications')
          .select('property_id, status, documents');
        if (sbApps && Array.isArray(sbApps)) {
          sbApps.forEach((a: any) => {
            if (!a.property_id) return;
            const docs = a.documents && typeof a.documents === 'object' ? a.documents : {};
            const isTerminated =
              a.status === 'termine' ||
              a.status === 'resilie' ||
              docs.contract_status === 'termine' ||
              docs.contract_status === 'resilie' ||
              terminatedPropertyIds.has(a.property_id);
            if (!isTerminated && (a.status === 'contrat_actif' || a.status === 'contrat_signe_locataire' || Boolean(docs.tenant_signed) || Boolean(docs.contract_finalized))) {
              rentedPropertyIds.add(a.property_id);
            }
          });
        }
      } catch {}

      // Si un logement a été explicitement remis 'disponible' après la fin d'un contrat, il n'est plus considéré comme loué
      dbProps.forEach((p: any) => {
        if (p && p.id && p.status === 'disponible' && terminatedPropertyIds.has(p.id)) {
          rentedPropertyIds.delete(p.id);
        }
      });
      localProps.forEach((p: any) => {
        if (p && p.id && p.status === 'disponible' && terminatedPropertyIds.has(p.id)) {
          rentedPropertyIds.delete(p.id);
        }
      });

      // 3. Fusion unifiée sans doublons : SEULS les logements disponibles (non loués, non archivés)
      const map = new Map<string, any>();
      localProps.forEach((p) => {
        const isRented = p.status === 'loue' || rentedPropertyIds.has(p.id);
        const isUnavailable = p.deleted_at || p.status === 'desactive' || p.status === 'archive' || p.status === 'corbeille';
        if (p && p.id && !isRented && !isUnavailable) {
          map.set(p.id, p);
        }
      });
      dbProps.forEach((p) => {
        const isRented = p.status === 'loue' || rentedPropertyIds.has(p.id);
        const isUnavailable = p.deleted_at || p.status === 'desactive' || p.status === 'archive' || p.status === 'corbeille';
        if (p && p.id && !isRented && !isUnavailable) {
          const localItem = localProps.find((lp) => lp.id === p.id);
          if (localItem && (localItem.deleted_at || localItem.status === 'loue' || rentedPropertyIds.has(localItem.id))) return;
          map.set(p.id, { ...(map.get(p.id) || {}), ...p });
        }
      });

      setProperties(Array.from(map.values()));
    } catch (err: any) {
      setLoadError("Erreur réseau lors de la récupération des annonces.");
    } finally {
      hasLoadedOnceRef.current = true;
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  // Notifications de contrats et reçus à signer affichées sous la barre de recherche du fil d'actualité
  const [signBanners, setSignBanners] = useState<Array<{
    id: string;
    dedupKey: string;
    docKind: 'contrat' | 'quittance';
    title: string;
    description: string;
    contractNumber?: string;
    receiptNumber?: string;
    targetTab: string;
  }>>([]);

  const loadSignDocumentBanners = async () => {
    if (!user?.id) {
      setSignBanners([]);
      return;
    }

    const clickedStorageKey = `locatrust_clicked_sign_notifs_${user.id}`;
    let clickedSet = new Set<string>();
    try {
      const rawClicked = localStorage.getItem(clickedStorageKey);
      if (rawClicked) {
        const parsedClicked = JSON.parse(rawClicked);
        if (Array.isArray(parsedClicked)) {
          parsedClicked.forEach((k) => {
            if (k) clickedSet.add(String(k));
          });
        }
      }
    } catch {}

    const bannersMap = new Map<string, {
      id: string;
      dedupKey: string;
      docKind: 'contrat' | 'quittance';
      title: string;
      description: string;
      contractNumber?: string;
      receiptNumber?: string;
      targetTab: string;
    }>();

    // Contrats déjà signés par le locataire (pour ne jamais afficher une bannière sur un contrat déjà signé)
    const signedContractNumbers = new Set<string>();
    try {
      const rawCnts = localStorage.getItem('locatrust_contracts');
      if (rawCnts) {
        const parsedCnts = JSON.parse(rawCnts);
        if (Array.isArray(parsedCnts)) {
          parsedCnts.forEach((c: any) => {
            if (c?.contract_number && (c.tenant_signed || c.status === 'actif' || c.status === 'contrat_actif' || c.status === 'termine' || c.status === 'resilie')) {
              signedContractNumbers.add(String(c.contract_number));
            }
          });
        }
      }
    } catch {}

    // Quittances déjà signées ou confirmées par le locataire
    const signedReceiptNumbers = new Set<string>();
    try {
      const rawPmts = localStorage.getItem('locatrust_rent_payments');
      if (rawPmts) {
        const parsedPmts = JSON.parse(rawPmts);
        if (Array.isArray(parsedPmts)) {
          parsedPmts.forEach((p: any) => {
            const isSigned = p.status === 'confirme' || Boolean(p.tenant_signature_url);
            if (isSigned) {
              if (p.reference) signedReceiptNumbers.add(String(p.reference));
              if (p.receipt_number) signedReceiptNumbers.add(String(p.receipt_number));
              if (p.id) signedReceiptNumbers.add(String(p.id));
            }
          });
        }
      }
      const unifiedRcps = getUnifiedReceipts(user?.id);
      unifiedRcps.forEach((r: any) => {
        const isSigned = r.status === 'confirme' || r.status === 'certifie' || r.tenant_signed === true || Boolean(r.tenant_signature_url);
        if (isSigned) {
          if (r.receipt_number) signedReceiptNumbers.add(String(r.receipt_number));
          if (r.receiptNumber) signedReceiptNumbers.add(String(r.receiptNumber));
          if (r.reference) signedReceiptNumbers.add(String(r.reference));
        }
      });
    } catch {}

    const tryAddNotifBanner = (n: any) => {
      if (!n) return;
      const isRead = Boolean(n.read || n.is_read);
      if (isRead) return;

      const type = String(n.type || n.category || '').toLowerCase();
      const title = String(n.title || '');
      const titleLower = title.toLowerCase();
      const desc = String(n.description || n.content || n.message || '');
      const descLower = desc.toLowerCase();

      let dataObj: any = {};
      if (typeof n.data === 'string') {
        try { dataObj = JSON.parse(n.data); } catch {}
      } else if (n.data && typeof n.data === 'object') {
        dataObj = n.data;
      } else if (typeof n.payload === 'string') {
        try { dataObj = JSON.parse(n.payload); } catch {}
      } else if (n.payload && typeof n.payload === 'object') {
        dataObj = n.payload;
      }

      const action = String(dataObj.action || '').toLowerCase();

      const isContractSign =
        type === 'contrat' ||
        action === 'sign_contract' ||
        titleLower.includes('contrat de bail à signer') ||
        ((titleLower.includes('contrat') || titleLower.includes('bail')) &&
          (titleLower.includes('signer') || titleLower.includes('signature') || descLower.includes('signer') || descLower.includes('signature')));

      const isReceiptSign =
        type === 'quittance' ||
        type === 'quittance_signature_requise' ||
        action === 'sign_receipt' ||
        titleLower.includes('reçu de paiement vous a été transmis') ||
        titleLower.includes('quittance de loyer') ||
        ((titleLower.includes('reçu') || titleLower.includes('quittance')) &&
          (titleLower.includes('signer') || titleLower.includes('signature') || descLower.includes('signer') || descLower.includes('signature')));

      if (!isContractSign && !isReceiptSign) return;

      const contractNum = dataObj.contractNumber || dataObj.contract_number || desc.match(/(LT-\d{4}-[A-Z0-9-]+)/i)?.[1] || undefined;
      const receiptNum = dataObj.receiptNumber || dataObj.receipt_number || dataObj.reference || desc.match(/(ESP-\d+|REC-[A-Z0-9-]+|WAV-[A-Z0-9-]+)/i)?.[1] || undefined;

      if (contractNum && signedContractNumbers.has(String(contractNum))) return;
      if (receiptNum && signedReceiptNumbers.has(String(receiptNum))) return;

      let dedupKey = '';
      if (isContractSign) {
        dedupKey = contractNum ? `cnt_${contractNum}` : `cnt_${titleLower.replace(/[^a-z0-9]/g, '_')}`;
      } else {
        // Déduplication absolue pour les quittances : Unicité stricte par contrat & période
        const periodMatch = (desc.match(/(Novembre|Décembre|Janvier|Février|Mars|Avril|Mai|Juin|Juillet|Août|Septembre|Octobre)[^).]+/i)?.[0] || 'periode_courante').toLowerCase().trim();
        const amtMatch = desc.match(/(\d[\d\s]*)\s*FCFA/i)?.[1]?.replace(/\s/g, '') || '';
        const normContract = contractNum ? String(contractNum).trim() : 'c_current';

        // Clé unique par contrat + période ou référence
        dedupKey = receiptNum ? `rcp_${normContract}_${receiptNum}` : `rcp_${normContract}_${periodMatch}_${amtMatch}`;

        // Si la quittance est déjà signée ou confirmée, ne jamais afficher de bannière
        if (receiptNum && signedReceiptNumbers.has(String(receiptNum))) return;

        // Règle 7 : Unicité absolue des bannières à l'écran (zéro doublon de carte)
        for (const existing of bannersMap.values()) {
          if (existing.docKind === 'quittance') {
            if (receiptNum && existing.receiptNumber === receiptNum) return;
            if (amtMatch && existing.description.includes(`${amtMatch} FCFA`)) return;
          }
        }
      }

      if (
        clickedSet.has(dedupKey) ||
        (n.id && clickedSet.has(String(n.id))) ||
        (contractNum && clickedSet.has(String(contractNum))) ||
        (receiptNum && clickedSet.has(String(receiptNum)))
      ) {
        return;
      }

      if (!bannersMap.has(dedupKey)) {
        bannersMap.set(dedupKey, {
          id: String(n.id || dedupKey),
          dedupKey,
          docKind: isContractSign ? 'contrat' : 'quittance',
          title: title || (isContractSign ? 'Nouveau contrat de bail à signer' : 'Nouveau reçu à signer'),
          description:
            desc ||
            (isContractSign
              ? "Votre contrat de bail vous a été transmis. Cliquez ici pour rejoindre le menu Contrats et apposer votre signature."
              : "Un reçu de paiement vous a été transmis. Cliquez ici pour rejoindre le menu Paiements et signer le document."),
          contractNumber: contractNum,
          receiptNumber: receiptNum,
          targetTab: isContractSign ? 'contracts' : 'payments'
        });
      }
    };

    // 1. Notifications Supabase
    if (isValidUuid(user.id)) {
      try {
        const { data: sbNotifs } = await supabase
          .from('notifications')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(30);
        if (sbNotifs && Array.isArray(sbNotifs)) {
          sbNotifs.forEach(tryAddNotifBanner);
        }
      } catch {}

      // 2. Candidatures / contrats en attente de signature du locataire dans Supabase
      try {
        const { data: sbApps } = await supabase
          .from('rental_applications')
          .select('*')
          .eq('tenant_id', user.id)
          .order('created_at', { ascending: false });
        if (sbApps && Array.isArray(sbApps)) {
          sbApps.forEach((a: any) => {
            const docs = a.documents && typeof a.documents === 'object' ? a.documents : {};
            const isTransmitted = a.status === 'en_attente_signature_locataire' || Boolean(docs.contract_transmitted);
            const isSigned =
              Boolean(a.tenant_signed) ||
              Boolean(docs.tenant_signed) ||
              a.status === 'contrat_signe_locataire' ||
              a.status === 'contrat_actif' ||
              docs.contract_status === 'contrat_signe_locataire' ||
              docs.contract_status === 'contrat_actif';
            const cNum = a.contract_number || docs.contract_number;
            if (cNum && isSigned) {
              signedContractNumbers.add(String(cNum));
              bannersMap.delete(`cnt_${cNum}`);
              return;
            }
            if (isTransmitted && !isSigned) {
              const propTitle = a.property_title || docs.property_title || 'votre logement';
              const dedupKey = cNum ? `cnt_${cNum}` : `cnt_app_${a.id}`;
              if (clickedSet.has(dedupKey) || (cNum && clickedSet.has(String(cNum)))) return;
              if (!bannersMap.has(dedupKey)) {
                bannersMap.set(dedupKey, {
                  id: `app_sign_${a.id}`,
                  dedupKey,
                  docKind: 'contrat',
                  title: 'Nouveau contrat de bail à signer',
                  description: `Votre contrat de bail pour « ${propTitle} » vous a été transmis. Cliquez ici pour rejoindre le menu Contrats et apposer votre signature certifiée.`,
                  contractNumber: cNum,
                  targetTab: 'contracts'
                });
              }
            }
          });
        }
      } catch {}
    }

    // 3. Notifications locales
    try {
      const rawNotifs = localStorage.getItem('locatrust_notifications');
      if (rawNotifs) {
        const parsedNotifs = JSON.parse(rawNotifs);
        if (Array.isArray(parsedNotifs)) {
          parsedNotifs.forEach((n: any) => {
            const forMe =
              n?.targetUserId === user.id ||
              (!n?.targetUserId && n?.targetRole === 'locataire');
            if (forMe) tryAddNotifBanner(n);
          });
        }
      }
    } catch {}

    setSignBanners(Array.from(bannersMap.values()));
  };

  const handleClickSignBanner = async (banner: {
    id: string;
    dedupKey: string;
    docKind: 'contrat' | 'quittance';
    contractNumber?: string;
    receiptNumber?: string;
    targetTab: string;
  }) => {
    // 1. Retirer immédiatement la notification de l'affichage
    setSignBanners((prev) => prev.filter((b) => b.dedupKey !== banner.dedupKey && b.id !== banner.id));

    // 2. Mémoriser le clic pour que cette notification ne réapparaisse plus
    if (user?.id) {
      const clickedStorageKey = `locatrust_clicked_sign_notifs_${user.id}`;
      try {
        const rawClicked = localStorage.getItem(clickedStorageKey);
        const list: string[] = rawClicked ? JSON.parse(rawClicked) : [];
        const updatedSet = new Set<string>(Array.isArray(list) ? list : []);
        updatedSet.add(banner.dedupKey);
        updatedSet.add(banner.id);
        if (banner.contractNumber) updatedSet.add(banner.contractNumber);
        if (banner.receiptNumber) updatedSet.add(banner.receiptNumber);
        localStorage.setItem(clickedStorageKey, JSON.stringify(Array.from(updatedSet)));
      } catch {}
    }

    // 3. Marquer comme lu dans localStorage et Supabase notifications
    try {
      const rawNotifs = localStorage.getItem('locatrust_notifications');
      if (rawNotifs) {
        const parsed = JSON.parse(rawNotifs);
        if (Array.isArray(parsed)) {
          const updated = parsed.map((n: any) => {
            const dataObj = n?.data || n?.payload || {};
            const matchId = n?.id === banner.id;
            const matchCnt = banner.contractNumber && (dataObj.contractNumber === banner.contractNumber || dataObj.contract_number === banner.contractNumber);
            const matchRcp = banner.receiptNumber && (dataObj.receiptNumber === banner.receiptNumber || dataObj.receipt_number === banner.receiptNumber || dataObj.reference === banner.receiptNumber);
            if (matchId || matchCnt || matchRcp) {
              return { ...n, read: true, is_read: true, unread: false };
            }
            return n;
          });
          localStorage.setItem('locatrust_notifications', JSON.stringify(updated));
          window.dispatchEvent(new CustomEvent('locatrust:notifications-updated', { detail: { notifications: updated } }));
        }
      }
    } catch {}

    if (user?.id && isValidUuid(user.id)) {
      try {
        if (isValidUuid(banner.id)) {
          await supabase.from('notifications').update({ read: true }).eq('id', banner.id);
        } else {
          await supabase
            .from('notifications')
            .update({ read: true })
            .eq('user_id', user.id)
            .in('type', banner.docKind === 'contrat' ? ['contrat'] : ['quittance', 'quittance_signature_requise']);
        }
      } catch {}
    }

    // 4. Rediriger directement vers le menu où le locataire doit signer le document
    if (banner.docKind === 'contrat') {
      if (banner.contractNumber) {
        try {
          localStorage.setItem('locatrust_selected_contract_number', banner.contractNumber);
        } catch {}
      }
      if (onNavigateTab) onNavigateTab('contracts');
    } else {
      if (banner.receiptNumber) {
        try {
          localStorage.setItem('locatrust_selected_receipt_to_sign', banner.receiptNumber);
        } catch {}
      }
      if (onNavigateTab) onNavigateTab('payments');
    }
  };

  useEffect(() => {
    fetchProperties();
    loadSignDocumentBanners();
    const handleUpdate = () => {
      fetchProperties(true);
      loadSignDocumentBanners();
    };
    window.addEventListener('locatrust:properties-updated', handleUpdate);
    window.addEventListener('locatrust:contracts-updated', handleUpdate);
    window.addEventListener('locatrust:applications-updated', handleUpdate);
    window.addEventListener('locatrust:notifications-updated', handleUpdate);
    window.addEventListener('locatrust:receipts_updated', handleUpdate);
    return () => {
      window.removeEventListener('locatrust:properties-updated', handleUpdate);
      window.removeEventListener('locatrust:contracts-updated', handleUpdate);
      window.removeEventListener('locatrust:applications-updated', handleUpdate);
      window.removeEventListener('locatrust:notifications-updated', handleUpdate);
      window.removeEventListener('locatrust:receipts_updated', handleUpdate);
    };
  }, [user?.id]);

  // Transformation des biens réels Supabase en items de fil certifiés (Stricte fidélité)
  const ALL_FEED_ITEMS = properties.map((p) => {
    const photos: string[] = Array.isArray(p.photos) && p.photos.length > 0 
      ? p.photos 
      : [];
    const typeLower = (p.type || '').toLowerCase();
    const isCommercial = ['magasin', 'boutique', 'commerce'].some(t => typeLower.includes(t));
    const isParking = typeLower.includes('parking') || typeLower.includes('box');
    const isBureau = typeLower.includes('bureau');
    const isEntrepot = typeLower.includes('entrepot') || typeLower.includes('hangar');
    const isTerrain = typeLower.includes('terrain');

    let dynamicAmenities: { label: string; icon: any }[] = [];

    if (isCommercial) {
      dynamicAmenities = [
        p.surface && Number(p.surface) > 0 ? { label: `${p.surface} m²`, icon: Maximize2 } : null,
        p.vitrine_length ? { label: `Vitrine ${p.vitrine_length}m`, icon: Building } : null,
        p.has_rideau ? { label: 'Rideau métallique', icon: ShieldCheck } : null,
        p.has_reserve ? { label: 'Arrière-boutique / Réserve', icon: Layers } : null,
        p.bathrooms && Number(p.bathrooms) > 0 ? { label: `Sanitaires`, icon: Bath } : null,
      ].filter(Boolean) as any[];
    } else if (isParking) {
      dynamicAmenities = [
        p.parking_places ? { label: `${p.parking_places} Place${Number(p.parking_places) > 1 ? 's' : ''}`, icon: Key } : { label: 'Place sécurisée', icon: Key },
        p.parking_type ? { label: p.parking_type, icon: ShieldCheck } : null,
        { label: 'Badge / Accès sécurisé', icon: ShieldCheck },
      ].filter(Boolean) as any[];
    } else if (isBureau) {
      dynamicAmenities = [
        p.surface && Number(p.surface) > 0 ? { label: `${p.surface} m²`, icon: Maximize2 } : null,
        p.rooms && Number(p.rooms) > 0 ? { label: `${p.rooms} Bureau${Number(p.rooms) > 1 ? 'x' : ''}`, icon: Building2 } : null,
        p.bathrooms && Number(p.bathrooms) > 0 ? { label: `${p.bathrooms} Sanitaire${Number(p.bathrooms) > 1 ? 's' : ''}`, icon: Bath } : null,
        { label: 'Fibre & Climatisation', icon: Sparkles },
      ].filter(Boolean) as any[];
    } else if (isEntrepot) {
      dynamicAmenities = [
        p.surface && Number(p.surface) > 0 ? { label: `${p.surface} m² stockage`, icon: Maximize2 } : null,
        p.ceiling_height ? { label: `HSP ${p.ceiling_height}m`, icon: Building } : null,
        { label: 'Accès Poids Lourds', icon: Building2 },
      ].filter(Boolean) as any[];
    } else if (isTerrain) {
      dynamicAmenities = [
        p.surface && Number(p.surface) > 0 ? { label: `${p.surface} m²`, icon: Maximize2 } : null,
        { label: 'Viabilisé & Titré', icon: ShieldCheck },
      ].filter(Boolean) as any[];
    } else {
      dynamicAmenities = [
        p.rooms && Number(p.rooms) > 0 ? { label: `${p.rooms} Pièce${Number(p.rooms) > 1 ? 's' : ''}`, icon: Sofa } : null,
        p.bedrooms && Number(p.bedrooms) > 0 ? { label: `${p.bedrooms} Chambre${Number(p.bedrooms) > 1 ? 's' : ''}`, icon: Bed } : null,
        p.bathrooms && Number(p.bathrooms) > 0 ? { label: `${p.bathrooms} Salle${Number(p.bathrooms) > 1 ? 's' : ''} d'eau`, icon: Bath } : null,
        p.surface && Number(p.surface) > 0 ? { label: `${p.surface} m²`, icon: Maximize2 } : null,
      ].filter(Boolean) as any[];
    }

    const isAgencyProp = Boolean(p.is_agency || p.agency_id || (p as any).agency_name || p.owner?.account_type === 'agence' || (p.owner?.role as string) === 'agence');

    return {
      id: p.id,
      ownerId: p.owner_id || p.owner?.id || p.agency_id || p.mandant_id || (p as any).ownerId || '',
      agencyId: p.agency_id || (isAgencyProp ? (p.owner_id || p.owner?.id) : undefined),
      is_agency: isAgencyProp,
      mandant_id: p.mandant_id || undefined,
      ownerName: (() => {
        const name = (p as any).agency_name || p.owner?.full_name || (p as any).owner_name || p.mandant_name;
        return name || (Boolean(p.is_agency || p.owner?.account_type === 'agence') ? 'Agence Immobilière' : 'Bailleur certifié');
      })(),
      ownerPhone: p.owner?.phone || p.mandant_phone || (p as any).owner_phone || '+225 07 00 00 00 00',
      ownerAvatar: p.owner?.avatar_url || (p as any).owner_avatar || '',
      ownerEmail: p.owner?.email || (p as any).owner_email || 'bailleur@locatrust.ci',
      authorName: (() => {
        const name = (p as any).agency_name || p.owner?.full_name || (p as any).owner_name || p.mandant_name;
        return name || (Boolean(p.is_agency || p.owner?.account_type === 'agence') ? 'Agence Immobilière' : 'Bailleur certifié');
      })(),
      authorAvatar: (() => {
        const real = p.owner?.avatar_url || (p as any).owner_avatar;
        if (real) return real;
        const name = (p as any).agency_name || p.owner?.full_name || (p as any).owner_name || p.mandant_name;
        return `https://ui-avatars.com/api/?name=${encodeURIComponent(name || 'Bailleur')}&background=1E40AF&color=fff`;
      })(),
      isVerified: true,
      roleBadge: Boolean(p.is_agency || (p as any).agency_name || p.owner?.account_type === 'agence' || (p.owner?.role as string) === 'agence') ? 'Agence Immobilière Agréée' : 'Propriétaire vérifié',
      locationPublished: `${p.city || 'Abidjan'}, ${p.commune || p.quartier || ''} • Publication certifiée`,
      badge: 'À LOUER',
      title: p.title || `${p.type || 'Logement'} à ${p.commune || p.city}`,
      description: p.description || 'Logement certifié conforme au Code de la Construction et de l\'Habitat (Loi 2019-576).',
      city: p.city || 'Abidjan',
      district: p.commune || p.quartier || 'Abidjan',
      type: p.type || 'Appartement',
      price: Number(p.rent || 0),
      caution: Number(p.caution || (p as any).caution_amount || (Number(p.rent || 0) * 2)),
      location: `${p.commune ? p.commune + ', ' : ''}${p.city || 'Abidjan'}`,
      amenities: dynamicAmenities,
      videos: Array.from(
        new Set([
          ...(Array.isArray(p.videos) ? p.videos.filter(Boolean) : ((p as any).video_url ? [(p as any).video_url] : [])),
          ...photos.filter((u: string) => /\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i.test(u) || u.startsWith('data:video/') || u.includes('/videos/'))
        ])
      ),
      images: {
        all: photos.filter((u: string) => !(/\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i.test(u) || u.startsWith('data:video/') || u.includes('/videos/'))),
        main: photos.find((u: string) => !(/\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i.test(u) || u.startsWith('data:video/') || u.includes('/videos/'))) || '',
        thumb1: photos.filter((u: string) => !(/\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i.test(u) || u.startsWith('data:video/') || u.includes('/videos/')))[1] || '',
        thumb2: photos.filter((u: string) => !(/\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i.test(u) || u.startsWith('data:video/') || u.includes('/videos/')))[2] || '',
        extraCount: photos.length > 3 ? `+${photos.length - 3}` : ''
      }
    };
  });

  useEffect(() => {
    setVisibleCount(10);
  }, [activeSearch, cityFilter, districtFilter, typeFilter, budgetFilter, roomsFilter]);

  // Options dynamiques calculées en direct depuis les données réelles de la base Supabase
  const availableCities = React.useMemo(() => {
    const set = new Set<string>();
    properties.forEach((p) => {
      const c = p.city || p.location?.city;
      if (c && typeof c === 'string' && c.trim()) set.add(c.trim());
    });
    return Array.from(set).sort();
  }, [properties]);

  const availableDistricts = React.useMemo(() => {
    const set = new Set<string>();
    properties.forEach((p) => {
      const d = p.commune || p.quartier || p.location?.commune || p.location?.quartier;
      if (d && typeof d === 'string' && d.trim()) set.add(d.trim());
    });
    return Array.from(set).sort();
  }, [properties]);

  const availableTypes = React.useMemo(() => {
    const set = new Set<string>();
    properties.forEach((p) => {
      if (p.type && typeof p.type === 'string' && p.type.trim()) {
        const cap = p.type.charAt(0).toUpperCase() + p.type.slice(1);
        set.add(cap);
      }
    });
    return Array.from(set).sort();
  }, [properties]);

  const realBudgets = React.useMemo(() => {
    const rents = properties
      .map((p) => Number(p.rent || p.pricing?.monthly_rent || 0))
      .filter((r) => r > 0);
    return Array.from(new Set(rents)).sort((a, b) => a - b);
  }, [properties]);

  const handleExecuteSearch = () => {
    setActiveSearch(searchQuery.trim());
  };

  const handleResetAll = () => {
    setSearchQuery('');
    setActiveSearch('');
    setCityFilter('');
    setDistrictFilter('');
    setTypeFilter('');
    setBudgetFilter('');
    setRoomsFilter('Toutes');
  };

  // Filtrage précis selon la saisie manuelle ou la sélection
  const filteredFeedItems = ALL_FEED_ITEMS.filter((item) => {
    // 1. Recherche textuelle libre
    if (activeSearch) {
      const q = activeSearch.toLowerCase().trim();
      const matchText =
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.location.toLowerCase().includes(q) ||
        item.city.toLowerCase().includes(q) ||
        item.district.toLowerCase().includes(q) ||
        item.type.toLowerCase().includes(q);
      if (!matchText) return false;
    }

    // 2. Filtre Ville (saisie manuelle ou sélection)
    if (cityFilter && cityFilter !== 'Toutes les villes') {
      const q = cityFilter.toLowerCase().trim();
      if (!item.city.toLowerCase().includes(q)) return false;
    }

    // 3. Filtre Quartier (saisie manuelle ou sélection)
    if (districtFilter && districtFilter !== 'Tous les quartiers') {
      const q = districtFilter.toLowerCase().trim();
      const matchDistrict =
        item.district.toLowerCase().includes(q) ||
        item.location.toLowerCase().includes(q);
      if (!matchDistrict) return false;
    }

    // 4. Filtre Type de bien (saisie manuelle ou sélection)
    if (typeFilter && typeFilter !== 'Tous les types') {
      const q = typeFilter.toLowerCase().trim();
      if (!item.type.toLowerCase().includes(q)) return false;
    }

    // 5. Filtre Budget (saisie manuelle du montant max ou sélection)
    if (budgetFilter && budgetFilter !== 'Tous les budgets') {
      const cleanNum = Number(budgetFilter.replace(/\D/g, ''));
      if (cleanNum > 0 && item.price > cleanNum) {
        return false;
      }
    }

    return true;
  });

  // Propositions similaires lorsqu'aucun résultat exact n'est trouvé
  const similarPropositions = ALL_FEED_ITEMS.filter((item) => {
    if (cityFilter && item.city.toLowerCase().includes(cityFilter.toLowerCase().trim())) {
      return true;
    }
    return true;
  }).slice(0, 4);

  // Annonces favorites réelles basées sur les likes de l'utilisateur
  const favoriteAnnouncements = ALL_FEED_ITEMS.filter((item) => likedPosts[item.id]).map((fav) => ({
    id: fav.id,
    title: fav.title,
    neighborhood: fav.district,
    price: fav.price,
    image: fav.images.main
  }));

  // Render individual feed post card with optional "Proposition similaire" badge
  const renderFeedCard = (item: any, isSimilar: boolean = false) => (
    <div
      key={item.id + (isSimilar ? '_sim' : '')}
      className={`bg-white rounded-2xl border ${
        isSimilar ? 'border-amber-200/90 ring-1 ring-amber-100' : 'border-slate-200/90'
      } shadow-sm overflow-hidden flex flex-col gap-3.5 p-5 sm:p-6 transition-all hover:shadow-md`}
    >
      {/* Proposition similaire header if applicable */}
      {isSimilar && (
        <div className="flex items-center justify-between pb-2 border-b border-amber-100 text-amber-800 text-xs font-extrabold">
          <span className="flex items-center gap-1.5 bg-amber-100/90 px-3 py-1 rounded-full text-[11px]">
            <Sparkles className="w-3.5 h-3.5 text-amber-600" />
            Proposition similaire recommandée
          </span>
          <span className="text-[11px] text-slate-500 font-medium">Alternative disponible dans la même région</span>
        </div>
      )}

      {/* Post Header: Author info & badge */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <img
            src={item.authorAvatar}
            alt={item.authorName}
            loading="lazy"
            decoding="async"
            className="w-11 h-11 rounded-full object-cover ring-2 ring-slate-100"
          />
          <div className="flex flex-col">
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-sm text-slate-900">{item.authorName}</span>
              <ShieldCheck className="w-4 h-4 text-blue-600 fill-blue-50" />
            </div>
            <span className="text-[11px] font-bold text-amber-600 flex items-center gap-1">
              🛡️ {item.roleBadge}
            </span>
            <span className="text-[11px] text-slate-400 font-medium">
              {item.locationPublished}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {item.videos && item.videos.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveVideoModal(item.videos[0])}
              className="px-2.5 py-1 rounded-full bg-violet-600 hover:bg-violet-700 text-white font-extrabold text-[11px] tracking-wide flex items-center gap-1 shadow-sm transition-all active:scale-95 cursor-pointer"
              title="Regarder la vidéo de visite réelle"
            >
              <Video className="w-3.5 h-3.5" />
              <span>Vidéo</span>
            </button>
          )}
          <span className="px-3 py-1 rounded-full bg-blue-600 text-white font-extrabold text-[11px] tracking-wide uppercase shadow-sm">
            {item.badge}
          </span>
          <button className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100">
            <MoreHorizontal className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Galerie photo adaptée fidèlement aux photos réellement ajoutées */}
      {item.images.all.length === 0 ? (
        <div className="rounded-2xl bg-slate-100 border border-slate-200 h-44 sm:h-56 flex flex-col items-center justify-center gap-2 text-slate-400 my-2">
          <Building2 className="w-9 h-9 text-slate-300" />
          <span className="text-xs font-bold text-slate-500">Logement certifié • Aucune photo importée</span>
        </div>
      ) : item.images.all.length === 1 ? (
        <div
          className="rounded-2xl overflow-hidden h-64 sm:h-80 lg:h-96 my-2 shadow-sm relative group cursor-pointer bg-slate-900"
          onClick={() => openGallery(item, 0)}
          title="Agrandir la photo"
        >
          <img
            src={item.images.main}
            alt={item.title}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
          />
          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
            <span className="opacity-0 group-hover:opacity-100 transition-opacity text-white text-xs font-black bg-black/60 px-3.5 py-1.5 rounded-full backdrop-blur-sm">
              Voir la photo réelle
            </span>
          </div>
        </div>
      ) : item.images.all.length === 2 ? (
        <div className="grid grid-cols-2 gap-2 rounded-2xl overflow-hidden h-64 sm:h-80 lg:h-96 my-2 shadow-sm">
          <div
            className="h-full relative group cursor-pointer overflow-hidden bg-slate-900"
            onClick={() => openGallery(item, 0)}
          >
            <img
              src={item.images.main}
              alt={item.title}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
            />
          </div>
          <div
            className="h-full relative group cursor-pointer overflow-hidden bg-slate-900"
            onClick={() => openGallery(item, 1)}
          >
            <img
              src={item.images.thumb1}
              alt="Photo 2"
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
            />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2 sm:gap-2.5 rounded-2xl overflow-hidden h-64 sm:h-80 lg:h-96 my-2 shadow-sm">
          <div
            className="col-span-2 h-full relative group cursor-pointer overflow-hidden bg-slate-900"
            onClick={() => openGallery(item, 0)}
            title="Voir la galerie complète"
          >
            <img
              src={item.images.main}
              alt={item.title}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
            />
            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
              <span className="opacity-0 group-hover:opacity-100 transition-opacity text-white text-xs font-black bg-black/50 px-3 py-1.5 rounded-full backdrop-blur-sm">
                Voir la galerie
              </span>
            </div>
          </div>
          <div className="col-span-1 grid grid-rows-2 gap-2 h-full">
            <div
              className="relative group cursor-pointer overflow-hidden rounded-r-none bg-slate-900"
              onClick={() => openGallery(item, 1)}
            >
              <img
                src={item.images.thumb1}
                alt="Vue pièce"
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              />
              <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors" />
            </div>
            <div
              className="relative group cursor-pointer overflow-hidden bg-slate-900"
              onClick={() => openGallery(item, 2)}
            >
              <img
                src={item.images.thumb2}
                alt="Vue intérieure"
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              />
              {item.images.extraCount ? (
                <div className="absolute inset-0 bg-black/45 flex items-center justify-center backdrop-blur-[1px] hover:bg-black/35 transition-colors">
                  <span className="text-white font-extrabold text-base sm:text-lg">
                    {item.images.extraCount}
                  </span>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Post Title & Description */}
      <div className="flex flex-col gap-1">
        <h3 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
          {item.title}
        </h3>
        <p className="text-xs sm:text-sm text-slate-600 font-medium line-clamp-2">
          {item.description}
        </p>
      </div>

      {/* Amenities Row */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {item.amenities.map((amenity: any, idx: number) => {
          const Icon = amenity.icon;
          return (
            <div
              key={idx}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-semibold"
            >
              <Icon className="w-3.5 h-3.5 text-slate-500" />
              <span>{amenity.label}</span>
            </div>
          );
        })}
      </div>

      {/* Price & Location Row */}
      <div className="flex items-center justify-between pt-2 border-t border-slate-100">
        <div className="flex items-baseline gap-1">
          <span className="text-lg sm:text-xl font-black text-blue-700">
            {formatFCFA(item.price)}
          </span>
          <span className="text-xs font-semibold text-slate-500">/ mois</span>
        </div>
        <div className="flex items-center gap-1 text-xs text-slate-500 font-medium">
          <MapPin className="w-3.5 h-3.5 text-slate-400" />
          <span>{item.location}</span>
        </div>
      </div>

      {/* Bottom Actions: Demander, Demander une visite, Favoris & Message */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2">
        <div className="flex items-center gap-2 flex-1">
          {/* Bouton raccourci Demander */}
          <button
            onClick={() => handleApply(item)}
            className="flex-1 py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-sm transition-all active:scale-95 text-center min-w-0 cursor-pointer"
            title="Candidater pour ce logement"
          >
            <Key className="w-4 h-4 shrink-0" />
            <span className="truncate">Demander</span>
          </button>

          {/* Bouton Demander une visite */}
          <button
            onClick={() => handleOpenVisitModal(item)}
            className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-sm transition-all active:scale-95 text-center min-w-0 cursor-pointer"
            title="Demander une visite pour ce logement"
          >
            <Calendar className="w-4 h-4 shrink-0" />
            <span className="truncate">Demander une visite</span>
          </button>

          {/* Bouton Ajouter aux favoris */}
          <button
            onClick={() => toggleLike(item.id)}
            className={`py-2.5 px-3 rounded-xl border transition-all flex items-center justify-center gap-1.5 shrink-0 ${
              likedPosts[item.id]
                ? 'border-rose-200 bg-rose-50 text-rose-600 font-bold'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 font-bold'
            }`}
            title="Ajouter aux favoris"
            aria-label="Ajouter aux favoris"
          >
            <Heart
              className={`w-4 h-4 shrink-0 ${likedPosts[item.id] ? 'fill-rose-500 text-rose-500' : 'text-slate-500'}`}
            />
            <span className="text-xs font-black">{likeCounts[item.id] || 0}</span>
          </button>
        </div>

        <button
          onClick={() => handleMessage(item)}
          className="w-full sm:w-auto py-2.5 px-3.5 rounded-xl border border-blue-200 text-blue-700 bg-blue-50/50 hover:bg-blue-100/70 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all active:scale-95 text-center shrink-0 cursor-pointer"
        >
          <MessageSquare className="w-4 h-4 text-blue-600 shrink-0" />
          <span>Message</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col lg:flex-row gap-6 w-full animate-fadeIn font-sans pb-12 relative">
      {/* Barre de progression ultra-fine en arrière-plan (Phase 1) */}
      <TopProgressBar active={isRefreshing} />
      
      {/* ======================================================== */}
      {/* CENTER COLUMN: MAIN FEED (Fidèle à l'image du locataire) */}
      {/* ======================================================== */}
      <div className="flex-1 flex flex-col gap-6 min-w-0">

        {/* ALERTE RETARD DE PAIEMENT — DESTINÉE UNIQUEMENT AU LOCATAIRE */}
        {tenantLateInfo.lateAmount > 0 && (
          <div
            onClick={() => onNavigateTab?.('payments')}
            className="bg-gradient-to-r from-rose-50 via-red-50/70 to-amber-50/40 p-4 rounded-2xl border-2 border-rose-200 shadow-sm hover:border-rose-400 hover:shadow-md transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="flex flex-col min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-black text-rose-950 uppercase tracking-wide">
                    Retard de paiement détecté
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black uppercase">
                    Impayé
                  </span>
                </div>
                <div className="flex items-baseline gap-2 flex-wrap mt-0.5">
                  <span className="text-xs font-bold text-rose-800">Somme totale impayée :</span>
                  <span className="text-lg sm:text-xl font-black text-rose-700 tracking-tight">
                    {formatFCFA(tenantLateInfo.lateAmount)}
                  </span>
                </div>
                {tenantLateInfo.lateMonthsCount > 0 && (
                  <span className="text-[11px] font-semibold text-rose-700/90 mt-0.5">
                    {tenantLateInfo.lateMonthsCount} échéance{tenantLateInfo.lateMonthsCount > 1 ? 's' : ''} impayée{tenantLateInfo.lateMonthsCount > 1 ? 's' : ''}
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onNavigateTab?.('payments');
              }}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-sm transition-all shrink-0 active:scale-95 flex items-center justify-center gap-1.5"
            >
              <span>Régulariser mon loyer</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* BARRE DE RECHERCHE & FILTRES INTÉGRÉS POUR LE LOCATAIRE */}
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 sm:p-5 flex flex-col gap-3.5">
          <div className="relative w-full flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 sm:w-5 sm:h-5 absolute left-3 sm:left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                id="locataire-feed-search-input"
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setActiveSearch(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleExecuteSearch();
                  }
                }}
                placeholder="Rechercher par commune, quartier, type (ex: 3 pièces Cocody)..."
                className="w-full bg-slate-50 border border-slate-200 rounded-xl sm:rounded-2xl pl-9 sm:pl-11 pr-8 sm:pr-10 py-2.5 sm:py-3 text-xs sm:text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white transition-all shadow-inner"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveSearch('');
                  }}
                  className="absolute right-2.5 sm:right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 rounded-full transition-colors"
                  title="Effacer le texte"
                >
                  <X className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </button>
              )}
            </div>

            {/* Bouton pour lancer la recherche */}
            <button
              id="locataire-feed-search-btn"
              type="button"
              onClick={handleExecuteSearch}
              className="px-3.5 sm:px-5 py-2.5 sm:py-3 rounded-xl sm:rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 sm:gap-2 shadow-sm transition-all active:scale-95 shrink-0"
              title="Lancer la recherche"
            >
              <Search className="w-4 h-4" />
              <span className="hidden xs:inline sm:inline">Rechercher</span>
            </button>
          </div>

          {/* Filtres intégrés sur la même barre : Saisie manuelle OU Choix déroulant */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
            {/* Ville : Saisie manuelle OU Flèche déroulante */}
            <div className="flex items-center gap-1.5 bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:border-slate-300 transition-colors flex-1 min-w-[130px]">
              <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <input
                list="feed-cities-datalist"
                type="text"
                value={cityFilter}
                onChange={(e) => setCityFilter(e.target.value)}
                placeholder="Toutes les villes"
                className="bg-transparent text-xs font-semibold text-slate-800 placeholder-slate-400 focus:outline-none w-full cursor-pointer"
              />
              <datalist id="feed-cities-datalist">
                <option value="Toutes les villes" />
                {availableCities.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>

            {/* Quartier / Commune : Saisie manuelle OU Flèche déroulante */}
            <div className="flex items-center gap-1.5 bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:border-slate-300 transition-colors flex-1 min-w-[150px]">
              <Building className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <input
                list="feed-districts-datalist"
                type="text"
                value={districtFilter}
                onChange={(e) => setDistrictFilter(e.target.value)}
                placeholder="Tous les quartiers"
                className="bg-transparent text-xs font-semibold text-slate-800 placeholder-slate-400 focus:outline-none w-full cursor-pointer"
              />
              <datalist id="feed-districts-datalist">
                <option value="Tous les quartiers" />
                {availableDistricts.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </div>

            {/* Type : Saisie manuelle OU Flèche déroulante */}
            <div className="flex items-center gap-1.5 bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:border-slate-300 transition-colors flex-1 min-w-[130px]">
              <Sofa className="w-3.5 h-3.5 text-purple-600 shrink-0" />
              <input
                list="feed-types-datalist"
                type="text"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                placeholder="Tous les types"
                className="bg-transparent text-xs font-semibold text-slate-800 placeholder-slate-400 focus:outline-none w-full cursor-pointer"
              />
              <datalist id="feed-types-datalist">
                <option value="Tous les types" />
                {availableTypes.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>

            {/* Budget : Saisie manuelle directe du montant OU Choix des loyers réels */}
            <div className="flex items-center gap-1.5 bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:border-slate-300 transition-colors flex-1 min-w-[150px]">
              <span className="text-amber-600 font-extrabold text-xs shrink-0">CFA</span>
              <input
                list="feed-budgets-datalist"
                type="text"
                value={budgetFilter}
                onChange={(e) => setBudgetFilter(e.target.value)}
                placeholder="Budget max (FCFA)"
                className="bg-transparent text-xs font-semibold text-slate-800 placeholder-slate-400 focus:outline-none w-full cursor-pointer"
              />
              <datalist id="feed-budgets-datalist">
                <option value="Tous les budgets" />
                {realBudgets.map((b) => (
                  <option key={b} value={String(b)}>
                    {`Loyer réel : ${formatFCFA(b)}`}
                  </option>
                ))}
              </datalist>
            </div>

            {/* Bouton Réinitialiser */}
            {(searchQuery || activeSearch || cityFilter || districtFilter || typeFilter || budgetFilter) && (
              <button
                type="button"
                onClick={handleResetAll}
                className="flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:text-rose-700 px-2 py-1 rounded-lg hover:bg-rose-50 transition-colors ml-auto"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Réinitialiser</span>
              </button>
            )}
          </div>
        </div>

        {/* NOTIFICATIONS DE CONTRATS ET REÇUS À SIGNER (Affichées directement sous les filtres, disparaissent au clic) */}
        {signBanners.length > 0 && (
          <div className="flex flex-col gap-3 animate-fadeIn">
            {signBanners.map((banner) => (
              <div
                key={banner.dedupKey}
                onClick={() => handleClickSignBanner(banner)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleClickSignBanner(banner);
                  }
                }}
                className="bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 hover:from-blue-700 hover:to-indigo-800 text-white rounded-2xl p-4 sm:p-5 shadow-lg border border-blue-400/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3.5 cursor-pointer transition-all active:scale-[0.99]"
              >
                <div className="flex items-start gap-3.5">
                  <div className="w-11 h-11 rounded-2xl bg-amber-400/20 border border-amber-300/40 text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
                    <PenTool className="w-5 h-5 text-amber-300 animate-pulse" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black uppercase tracking-wider">
                        {banner.docKind === 'contrat' ? 'Contrat à signer' : 'Reçu à signer'}
                      </span>
                      <h4 className="text-sm sm:text-base font-black text-white">
                        {banner.title}
                      </h4>
                    </div>
                    <p className="text-xs text-blue-100 leading-relaxed font-medium">
                      {banner.description}
                    </p>
                  </div>
                </div>

                <div className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs shadow-md flex items-center justify-center gap-1.5 shrink-0">
                  <PenTool className="w-3.5 h-3.5" />
                  <span>{banner.docKind === 'contrat' ? 'Aller signer mon contrat' : 'Aller signer mon reçu'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ÉTATS : LOADER, ERREUR, OU VIDE */}
        {(isLoading && properties.length === 0) ? (
          <div className="w-full py-2">
            <PropertyGridSkeleton count={6} />
          </div>
        ) : loadError ? (
          <div className="p-6 bg-rose-50 border border-rose-200 rounded-2xl text-center shadow-sm">
            <AlertCircle className="w-8 h-8 text-rose-600 mx-auto mb-2" />
            <h4 className="text-sm font-black text-rose-900">Échec du chargement des annonces</h4>
            <p className="text-xs text-rose-700 mt-1">{loadError}</p>
            <button
              type="button"
              onClick={fetchProperties}
              className="mt-4 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl transition"
            >
              Réessayer
            </button>
          </div>
        ) : ALL_FEED_ITEMS.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 bg-white rounded-2xl border border-slate-200/90 shadow-sm text-center">
            <div className="w-14 h-14 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mb-3">
              <Building className="w-8 h-8 text-blue-600" />
            </div>
            <h3 className="text-base font-black text-slate-800">Aucun logement disponible pour le moment</h3>
            <p className="text-xs text-slate-500 max-w-md mt-1 leading-relaxed">
              Aucune annonce certifiée n'est actuellement publiée dans la base de données. Dès qu'un bailleur ou une agence publiera un nouveau bien conforme, il apparaîtra ici en temps réel.
            </p>
          </div>
        ) : filteredFeedItems.length === 0 ? (
          <div className="flex flex-col gap-6 animate-fadeIn">
            {/* Message d'information lorsqu'aucun résultat direct ne correspond */}
            <div className="bg-amber-50/90 border border-amber-200/90 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row items-start sm:items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div className="flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-200 text-amber-900 font-black text-[11px] tracking-wide uppercase">
                    Information recherche
                  </span>
                  <h4 className="text-sm font-black text-slate-900">
                    Aucun résultat exact pour {activeSearch ? `« ${activeSearch} »` : 'vos critères'}
                  </h4>
                </div>
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed font-medium">
                  Nous n'avons trouvé aucun logement correspondant strictement à tous vos filtres actuels. Découvrez ci-dessous nos <strong>propositions similaires vérifiées</strong> sélectionnées pour vous dans des zones ou gammes de budget proches :
                </p>
              </div>
              <button
                type="button"
                onClick={handleResetAll}
                className="px-4 py-2 rounded-xl bg-white border border-amber-300 text-amber-800 text-xs font-bold hover:bg-amber-100/60 transition-colors shadow-sm shrink-0 flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Voir tout le fil</span>
              </button>
            </div>

            {/* En-tête des propositions similaires */}
            <div className="flex items-center justify-between pt-1">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-600" />
                <h3 className="text-xs font-black text-slate-700 uppercase tracking-wider">
                  Propositions similaires recommandées ({similarPropositions.length})
                </h3>
              </div>
              <span className="text-[11px] text-slate-400 font-medium">Logements certifiés avec garantie</span>
            </div>

            {/* Affichage des propositions similaires */}
            {similarPropositions.map((item) => renderFeedCard(item, true))}
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            {/* Résumé du nombre de résultats si recherche active */}
            {(activeSearch || cityFilter || districtFilter || typeFilter || budgetFilter) && (
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 px-1">
                <span>{filteredFeedItems.length} logement(s) trouvé(s)</span>
                <button
                  type="button"
                  onClick={handleResetAll}
                  className="text-blue-600 hover:text-blue-800 hover:underline flex items-center gap-1 text-[11px]"
                >
                  <RotateCcw className="w-3 h-3" />
                  Effacer la recherche
                </button>
              </div>
            )}
            {filteredFeedItems.slice(0, visibleCount).map((item) => renderFeedCard(item, false))}
            
            {visibleCount < filteredFeedItems.length && (
              <div className="flex justify-center mt-6">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + 10)}
                  className="px-6 py-3 rounded-2xl bg-white border border-slate-200 text-blue-600 hover:bg-blue-50 font-black text-xs shadow-sm flex items-center gap-2 transition-all cursor-pointer active:scale-95"
                >
                  <span>Afficher plus d'annonces ({filteredFeedItems.length - visibleCount} restantes)</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}

      </div>

      {/* ======================================================== */}
      {/* RIGHT COLUMN: WIDGETS (Masqué sur mobile, visible sur desktop) */}
      {/* ======================================================== */}
      <div className="hidden lg:flex lg:w-72 flex-col gap-5 shrink-0">
        
        {/* BANNIÈRE DE CONFIANCE LOCATRUST */}
        <div className="bg-gradient-to-br from-blue-900 to-indigo-950 text-white rounded-2xl p-4.5 shadow-sm flex flex-col gap-2.5 relative overflow-hidden">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-500/20 text-blue-300 flex items-center justify-center border border-blue-400/30">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h4 className="font-black text-xs uppercase tracking-wider text-blue-200">Garantie LocaTrust</h4>
              <p className="text-[11px] text-blue-300/80">Logements 100% vérifiés</p>
            </div>
          </div>
          <p className="text-xs text-slate-200 leading-relaxed font-medium">
            Toutes les annonces publiées sur ce fil proviennent de bailleurs ou agences certifiés. Vos cautions sont protégées avec reçu officiel et QR code scannable.
          </p>
        </div>

        {/* WIDGET: Annonces favorites */}
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4.5 flex flex-col gap-3.5">
          <div className="flex items-center justify-between">
            <h4 className="font-black text-sm text-slate-900 tracking-tight">Annonces favorites</h4>
            <button
              onClick={() => onNavigateTab && onNavigateTab('favorites')}
              className="text-xs font-bold text-blue-600 hover:text-blue-700 hover:underline"
            >
              Voir tout
            </button>
          </div>

          <div className="flex flex-col gap-3">
            {favoriteAnnouncements.length === 0 ? (
              <p className="text-xs text-slate-400 italic py-2">
                Aucune annonce en favoris. Cliquez sur le cœur d'une annonce pour la sauvegarder ici.
              </p>
            ) : (
              favoriteAnnouncements.map((fav) => (
                <div
                  key={fav.id}
                  onClick={() => {
                    setSearchQuery(fav.neighborhood);
                    setActiveSearch(fav.neighborhood);
                  }}
                  className="flex items-center justify-between gap-3 p-2 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer group"
                  title="Cliquer pour afficher ce secteur"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={fav.image}
                      alt={fav.title}
                      className="w-12 h-12 rounded-xl object-cover ring-1 ring-slate-200 shrink-0"
                    />
                    <div className="flex flex-col min-w-0">
                      <span className="text-xs font-black text-slate-900 truncate group-hover:text-blue-600 transition-colors">
                        {fav.title}
                      </span>
                      <span className="text-[11px] text-slate-400 font-medium truncate">
                        {fav.neighborhood}
                      </span>
                      <span className="text-xs font-black text-blue-700">
                        {formatFCFA(fav.price)} / mois
                      </span>
                    </div>
                  </div>
                  <Heart className="w-4 h-4 fill-rose-500 text-rose-500 shrink-0" />
                </div>
              ))
            )}
          </div>
        </div>

      </div>

      {/* ======================================================== */}
      {/* MODAL: Demander cette location (Fidèle à l'image mobile) */}
      {/* ======================================================== */}
      {isApplyModalOpen && selectedRental && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl flex flex-col gap-4 sm:gap-5 border border-slate-100 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <Key className="w-5 h-5 text-blue-600 shrink-0" />
                <h3 className="font-black text-slate-900 text-base">Demander cette location</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsApplyModalOpen(false)}
                className="p-1 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 bg-slate-50 rounded-xl flex items-center gap-3">
              <img
                src={selectedRental.images.main}
                alt=""
                className="w-12 h-12 rounded-lg object-cover shrink-0"
              />
              <div className="flex flex-col min-w-0">
                <span className="text-xs font-black text-slate-900 truncate">{selectedRental.title}</span>
                <span className="text-xs font-bold text-blue-700">{formatFCFA(selectedRental.price)} / mois</span>
              </div>
            </div>

            <form onSubmit={submitApplication} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-slate-700">Date souhaitée d'emménagement</label>
                <input
                  type="date"
                  value={desiredDate}
                  onChange={(e) => setDesiredDate(e.target.value)}
                  className="w-full bg-blue-50/40 border border-blue-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 [color-scheme:light]"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-slate-700">Message (facultatif)</label>
                <textarea
                  rows={3}
                  value={applyComment}
                  onChange={(e) => setApplyComment(e.target.value)}
                  placeholder="Bonjour, je souhaite visiter cet appartement. Merci."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none"
                />
              </div>

              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-100 text-[11px] text-blue-800 font-medium leading-relaxed">
                🛡️ Votre dossier certifié (CNI, quittances) sera automatiquement transmis au propriétaire <strong>{selectedRental.authorName}</strong>.
              </div>

              <button
                type="submit"
                id="btn-envoyer-demande"
                disabled={isSubmittingApp}
                className="w-full py-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-95 text-white font-extrabold text-xs sm:text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer touch-manipulation disabled:opacity-50"
              >
                {isSubmittingApp ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Envoi de la demande...</span>
                  </>
                ) : (
                  <>
                    <Key className="w-4 h-4 shrink-0" />
                    <span>Envoyer la demande</span>
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL: Contacter le propriétaire                        */}
      {/* ======================================================== */}
      {isMessageModalOpen && selectedRental && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl flex flex-col gap-4 sm:gap-5 border border-slate-100 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-blue-600 shrink-0" />
                <h3 className="font-black text-slate-900 text-base">Contacter le propriétaire</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsMessageModalOpen(false)}
                className="p-1 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-3 p-3 bg-slate-50 rounded-xl">
              <img
                src={selectedRental.authorAvatar}
                alt=""
                className="w-10 h-10 rounded-full object-cover shrink-0"
              />
              <div className="flex flex-col min-w-0">
                <span className="text-xs font-black text-slate-900 truncate">{selectedRental.authorName}</span>
                <span className="text-[11px] text-emerald-600 font-bold">● Propriétaire vérifié en ligne</span>
              </div>
            </div>

            <form onSubmit={submitMessage} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-slate-700">Votre message</label>
                <textarea
                  rows={4}
                  value={directMessageText}
                  onChange={(e) => setDirectMessageText(e.target.value)}
                  placeholder="Bonjour, ce logement est-il toujours disponible ?"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none"
                  required
                />
              </div>

              <button
                type="submit"
                id="btn-envoyer-message-modal"
                disabled={isSendingDirectMessage}
                className="w-full py-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-95 text-white font-extrabold text-xs sm:text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer touch-manipulation disabled:opacity-50"
              >
                {isSendingDirectMessage ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Envoi en cours...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4 shrink-0" />
                    <span>Envoyer le message</span>
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL: Demande envoyée avec succès (Vue mobile screenshot) */}
      {/* ======================================================== */}
      {applySuccessModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-sm w-full p-8 shadow-2xl flex flex-col items-center text-center gap-4 border border-slate-100">
            <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-10 h-10" />
            </div>

            <div className="flex flex-col gap-1">
              <h3 className="text-xl font-black text-slate-900">Demande envoyée !</h3>
              <p className="text-xs text-slate-500 font-medium leading-relaxed">
                Votre demande a été envoyée au propriétaire. Vous serez notifié dès qu'il répondra.
              </p>
            </div>

            <button
              onClick={() => {
                setApplySuccessModal(false);
                if (onNavigateTab) onNavigateTab('applications');
              }}
              className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs shadow-md transition-all mt-2 cursor-pointer"
            >
              Voir mes demandes
            </button>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL MODERNE: Demande déjà active (Anti-doublon)        */}
      {/* ======================================================== */}
      {duplicateAppModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-7 shadow-2xl flex flex-col items-center text-center gap-4 border border-slate-100 relative overflow-hidden">
            <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-blue-600 via-indigo-500 to-amber-500" />

            <button
              type="button"
              onClick={() => setDuplicateAppModal(false)}
              className="absolute top-4 right-4 p-1.5 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="relative mt-1">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-100 border border-blue-200/80 text-blue-600 flex items-center justify-center shadow-inner">
                <Clock className="w-8 h-8 text-blue-600 animate-pulse" />
              </div>
              <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center ring-2 ring-white shadow">
                <ShieldCheck className="w-3.5 h-3.5" />
              </div>
            </div>

            <span className="px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-[11px] font-black uppercase tracking-wider">
              Dossier déjà transmis
            </span>

            <div className="flex flex-col gap-1.5">
              <h3 className="text-lg sm:text-xl font-black text-slate-900">
                Demande déjà en cours d&apos;examen
              </h3>
              <p className="text-xs text-slate-600 font-medium leading-relaxed">
                Vous avez déjà envoyé une demande active pour ce logement. Votre candidature certifiée est actuellement en cours d&apos;examen par le bailleur.
              </p>
            </div>

            {selectedRental && (
              <div className="w-full p-3.5 bg-slate-50 rounded-2xl border border-slate-200/80 flex items-center gap-3 text-left">
                <img
                  src={selectedRental.images?.main}
                  alt={selectedRental.title}
                  className="w-12 h-12 rounded-xl object-cover shrink-0 ring-1 ring-slate-200"
                />
                <div className="flex flex-col min-w-0 flex-1">
                  <span className="text-xs font-black text-slate-900 truncate">
                    {selectedRental.title}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500 truncate">
                    Bailleur : {selectedRental.authorName || 'Bailleur certifié'}
                  </span>
                  <span className="text-xs font-black text-blue-700 mt-0.5">
                    {formatFCFA(selectedRental.price)} / mois
                  </span>
                </div>
              </div>
            )}

            <div className="w-full flex flex-col sm:flex-row items-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setDuplicateAppModal(false);
                  if (onNavigateTab) onNavigateTab('applications');
                }}
                className="w-full sm:flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-extrabold text-xs shadow-md shadow-blue-600/20 transition-all active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>Voir mes demandes</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setDuplicateAppModal(false)}
                className="w-full sm:w-auto py-3 px-5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL MODERNE: Information / Notification                */}
      {/* ======================================================== */}
      {noticeModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl flex flex-col items-center text-center gap-4 border border-slate-100">
            <div className="w-14 h-14 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <AlertCircle className="w-8 h-8" />
            </div>
            <div className="flex flex-col gap-1">
              <h3 className="text-base font-black text-slate-900">{noticeModal.title}</h3>
              <p className="text-xs text-slate-600 font-medium leading-relaxed">{noticeModal.message}</p>
            </div>
            <button
              type="button"
              onClick={() => setNoticeModal(null)}
              className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs shadow-md transition-all cursor-pointer"
            >
              Compris
            </button>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL: GALERIE COMPLÈTE INTERACTIVE                      */}
      {/* ======================================================== */}
      {galleryModal && (
        <div
          className="fixed inset-0 z-[100] bg-black/95 backdrop-blur-md flex flex-col items-center justify-center p-4 animate-fadeIn"
          onClick={closeGallery}
        >
          {/* Header */}
          <div
            className="absolute top-0 left-0 right-0 flex items-center justify-between px-5 py-4 bg-gradient-to-b from-black/70 to-transparent z-10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-col">
              <span className="text-white font-black text-sm">{galleryModal.item.title}</span>
              <span className="text-white/60 text-xs font-medium">{galleryModal.item.location}</span>
            </div>
            <button
              onClick={closeGallery}
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Main Image */}
          <div
            className="relative flex items-center justify-center w-full max-w-3xl max-h-[60vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Prev Arrow */}
            {galleryModal.activeIndex > 0 && (
              <button
                onClick={() => setGalleryModal(prev => prev ? { ...prev, activeIndex: prev.activeIndex - 1 } : null)}
                className="absolute left-2 z-10 w-10 h-10 rounded-full bg-white/10 hover:bg-white/25 text-white flex items-center justify-center transition-colors backdrop-blur-sm"
              >
                <span className="text-lg font-bold">&lsaquo;</span>
              </button>
            )}

            <img
              src={galleryImages(galleryModal.item)[galleryModal.activeIndex]}
              alt={`Photo ${galleryModal.activeIndex + 1}`}
              className="max-h-[60vh] max-w-full object-contain rounded-2xl shadow-2xl"
            />

            {/* Next Arrow */}
            {galleryModal.activeIndex < galleryImages(galleryModal.item).length - 1 && (
              <button
                onClick={() => setGalleryModal(prev => prev ? { ...prev, activeIndex: prev.activeIndex + 1 } : null)}
                className="absolute right-2 z-10 w-10 h-10 rounded-full bg-white/10 hover:bg-white/25 text-white flex items-center justify-center transition-colors backdrop-blur-sm"
              >
                <span className="text-lg font-bold">&rsaquo;</span>
              </button>
            )}
          </div>

          {/* Dots Indicator */}
          <div className="flex items-center gap-2 mt-4" onClick={(e) => e.stopPropagation()}>
            {galleryImages(galleryModal.item).map((_, idx) => (
              <button
                key={idx}
                onClick={() => setGalleryModal(prev => prev ? { ...prev, activeIndex: idx } : null)}
                className={`w-2 h-2 rounded-full transition-all ${
                  idx === galleryModal.activeIndex
                    ? 'bg-white w-6'
                    : 'bg-white/40 hover:bg-white/70'
                }`}
              />
            ))}
          </div>

          {/* Thumbnails Strip */}
          <div
            className="flex items-center gap-3 mt-5 px-4 overflow-x-auto pb-2"
            onClick={(e) => e.stopPropagation()}
          >
            {galleryImages(galleryModal.item).map((img, idx) => (
              <button
                key={idx}
                onClick={() => setGalleryModal(prev => prev ? { ...prev, activeIndex: idx } : null)}
                className={`shrink-0 w-20 h-14 rounded-xl overflow-hidden border-2 transition-all ${
                  idx === galleryModal.activeIndex
                    ? 'border-white scale-105 shadow-lg'
                    : 'border-white/20 hover:border-white/60 opacity-60 hover:opacity-90'
                }`}
              >
                <img src={img} alt={`Miniature ${idx + 1}`} className="w-full h-full object-cover" />
              </button>
            ))}
          </div>

          {/* Property info bar at bottom */}
          <div
            className="absolute bottom-0 left-0 right-0 flex items-center justify-between px-5 py-4 bg-gradient-to-t from-black/70 to-transparent"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2">
              <img
                src={galleryModal.item.authorAvatar}
                alt={galleryModal.item.authorName}
                className="w-8 h-8 rounded-full object-cover ring-2 ring-white/30"
              />
              <span className="text-white font-bold text-xs">{galleryModal.item.authorName}</span>
              <ShieldCheck className="w-4 h-4 text-blue-400" />
            </div>
            <span className="text-white font-black text-sm">
              {formatFCFA(galleryModal.item.price)}<span className="text-white/60 font-normal text-xs"> / mois</span>
            </span>
          </div>
        </div>
      )}

      {/* Modal Blocage KYC pour Locataire (Audio utilisateur) */}
      {showKycBlockModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 border border-slate-200 shadow-2xl flex flex-col gap-4 text-center">
            <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center mx-auto shadow-inner">
              <ShieldAlert className="w-8 h-8" />
            </div>

            <div className="flex flex-col gap-1">
              <h3 className="text-base font-black text-slate-900">
                Certification d'Identité Requise (KYC)
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed mt-1">
                Conformément aux règles de sécurité LocaTrust, vous devez obligatoirement faire valider votre profil avec votre pièce d'identité officielle (CNI ou Passeport) par l'administrateur avant de pouvoir {kycBlockAction}.
              </p>
            </div>

            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-900 text-left">
              Statut de votre compte : {profile?.verification_status === 'en_attente' ? '⏳ Dossier en cours d\'examen par l\'administrateur' : profile?.verification_status === 'rejete' ? `❌ Dossier rejeté (${profile.rejection_reason || 'Document illisible'})` : '⚠️ Non vérifié (Aucune CNI enregistrée)'}
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowKycBlockModal(false);
                  navigate('/profile');
                }}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs shadow-md transition-all active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>Faire vérifier mon compte</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowKycBlockModal(false)}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL LECTURE VIDÉO DE VISITE RÉELLE */}
      {activeVideoModal && (
        <div
          className="fixed inset-0 z-[120] bg-black/95 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setActiveVideoModal(null)}
        >
          <div
            className="relative w-full max-w-3xl bg-slate-900 rounded-3xl overflow-hidden border border-slate-800 shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-4 border-b border-slate-800 bg-slate-950/80">
              <div className="flex items-center gap-2">
                <Video className="w-5 h-5 text-emerald-400" />
                <span className="text-white font-extrabold text-sm">Vidéo de visite réelle du logement</span>
              </div>
              <button
                type="button"
                onClick={() => setActiveVideoModal(null)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="relative aspect-video w-full bg-black flex items-center justify-center">
              <video
                src={activeVideoModal}
                controls
                preload="none"
                playsInline
                className="w-full h-full max-h-[75vh] object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* MODAL PLANIFICATION D'UNE VISITE */}
      {isVisitModalOpen && selectedVisitRental && (
        <div className="fixed inset-0 z-[110] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 border border-slate-200 shadow-2xl flex flex-col gap-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                  <Calendar className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">Demander une visite</h3>
                  <p className="text-[11px] text-slate-500 font-medium truncate max-w-[240px]">{selectedVisitRental.title}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsVisitModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={submitVisitRequest} className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-bold text-slate-700">Date souhaitée</label>
                <input
                  type="date"
                  required
                  min={new Date().toISOString().split('T')[0]}
                  value={visitDate}
                  onChange={(e) => setVisitDate(e.target.value)}
                  className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-bold text-slate-700">Créneau horaire</label>
                <select
                  value={visitTime}
                  onChange={(e) => setVisitTime(e.target.value)}
                  className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="09:00">09:00 - Matin</option>
                  <option value="10:00">10:00 - Matin</option>
                  <option value="11:30">11:30 - Matin</option>
                  <option value="14:00">14:00 - Après-midi</option>
                  <option value="15:30">15:30 - Après-midi</option>
                  <option value="17:00">17:00 - Fin d'après-midi</option>
                  <option value="18:00">18:00 - Soirée</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-bold text-slate-700">Message / Précision pour le bailleur (optionnel)</label>
                <textarea
                  rows={2}
                  value={visitComment}
                  onChange={(e) => setVisitComment(e.target.value)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  placeholder="Ex : Je suis disponible à partir de 10h, merci."
                />
              </div>

              <div className="p-3 rounded-xl bg-blue-50 border border-blue-100 flex items-start gap-2 text-[11px] text-blue-900 font-medium">
                <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <span>Le bailleur sera notifié instantanément et pourra soit confirmer ce créneau, soit vous en proposer un nouveau.</span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => setIsVisitModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingVisit}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-md transition-all active:scale-95 disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                >
                  {isSubmittingVisit ? <Loader2 className="w-4 h-4 animate-spin" /> : <Calendar className="w-4 h-4" />}
                  <span>Confirmer la demande</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL SUCCÈS DEMANDE DE VISITE */}
      {visitSuccessModal && (
        <div className="fixed inset-0 z-[115] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 border border-slate-200 shadow-2xl flex flex-col items-center text-center gap-3">
            <div className="w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center font-bold">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h3 className="text-base font-extrabold text-slate-900">Demande de visite envoyée !</h3>
            <p className="text-xs text-slate-600 max-w-sm leading-relaxed">
              Votre demande de visite pour <strong>« {visitSuccessModal.propertyTitle} »</strong> le <strong>{visitSuccessModal.date}</strong> à <strong>{visitSuccessModal.time}</strong> a été transmise avec succès au bailleur certifié.
            </p>
            <p className="text-[11px] text-slate-500">
              Vous recevrez une notification dès que le bailleur aura validé ou reprogrammé le rendez-vous.
            </p>
            <button
              type="button"
              onClick={() => setVisitSuccessModal(null)}
              className="mt-2 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-md transition-all cursor-pointer"
            >
              Parfait, merci
            </button>
          </div>
        </div>
      )}

    </div>
  );
};
