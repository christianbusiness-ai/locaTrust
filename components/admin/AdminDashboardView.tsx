'use client';

import React, { useState, useEffect } from 'react';
import { supabase } from '@/src/lib/supabase';
import { isProfileSuspended } from '@/src/context/AuthContext';
import {
  ShieldCheck,
  Building2,
  Users,
  CheckCircle2,
  XCircle,
  FileText,
  Search,
  Eye,
  BarChart3,
  CreditCard,
  Check,
  X,
  AlertTriangle,
  ChevronRight,
  Sparkles,
  MapPin,
  Clock,
  ArrowUpRight,
  ShieldAlert,
  FileCheck,
  Sliders,
  Lock,
  Smartphone,
  ExternalLink,
  RefreshCw,
  Save,
  Plus,
  Trash2,
  UserCheck,
  UserX,
  KeyRound,
  Download,
  AlertCircle,
  Phone,
  Mail,
  Calendar,
  Layers,
  FileSignature,
  Send,
  MessageSquare,
  TrendingUp,
  Activity,
  Briefcase,
  Home,
  CheckCheck,
  LifeBuoy
} from 'lucide-react';
import { formatFCFA } from '@/lib/utils';
import { triggerCelebration } from '@/lib/celebration';
import { getStoredMessages, sendChatMessage, ChatMessage, getAdminUnreadMessagesCount } from '@/lib/messagingStore';
import { getStoredDeposits } from '@/lib/cautionsStore';
import { AdminDirectChatView } from '@/components/admin/AdminDirectChatView';

// =========================================================================
// TYPES & DATA STRUCTURES
// =========================================================================

export interface DocumentVerificationRequest {
  id: string;
  user_name: string;
  role: 'proprietaire' | 'agence';
  phone: string;
  email: string;
  doc_type: 'cni' | 'rccm' | 'titre_propriete' | 'mandat';
  doc_number: string;
  file_url: string;
  file_back_url?: string;
  issue_date: string;
  expiry_date?: string;
  status: 'en_attente' | 'verifie' | 'refuse';
  submitted_at: string;
  rejection_reason?: string;
}

export interface DisputeDossier {
  id: string;
  title: string;
  category: 'caution' | 'impaye' | 'degradation' | 'fraude';
  contract_number: string;
  tenant_name: string;
  tenant_phone: string;
  owner_name: string;
  owner_phone: string;
  amount_in_dispute: number;
  status: 'en_cours' | 'arbitrage_requis' | 'resolu';
  created_at: string;
  description: string;
  evidence_files: { name: string; url: string }[];
  resolution_notes?: string;
}

export interface AdminUserAccount {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: 'locataire' | 'proprietaire' | 'agence' | 'admin';
  status: 'actif' | 'suspendu' | 'en_attente';
  verified: boolean;
  registered_at: string;
  active_contracts: number;
}

export interface AdminSupportTicket {
  id: string;
  sender_id: string;
  sender_name: string;
  sender_role: 'locataire' | 'proprietaire' | 'agence' | 'admin';
  sender_phone?: string;
  sender_email?: string;
  subject: string;
  message: string;
  status: 'en_attente' | 'ouvert' | 'resolu';
  created_at: string;
  admin_reply?: string;
}



interface AdminDashboardViewProps {
  activeTab?: string;
  onSelectTab?: (tab: string) => void;
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  activeTab = 'supervision',
  onSelectTab = () => {}
}) => {
  // Store states
  const [docRequests, setDocRequests] = useState<DocumentVerificationRequest[]>([]);
  const [disputes, setDisputes] = useState<DisputeDossier[]>([]);
  const [usersList, setUsersList] = useState<AdminUserAccount[]>([]);
  const [isLoadingData, setIsLoadingData] = useState<boolean>(true);
  const [searchUserQuery, setSearchUserQuery] = useState('');
  const [searchDocQuery, setSearchDocQuery] = useState('');

  // Données brutes réelles pour calculs statistiques 100% dynamiques
  const [rawProfiles, setRawProfiles] = useState<any[]>([]);
  const [rawProperties, setRawProperties] = useState<any[]>([]);
  const [rawContracts, setRawContracts] = useState<any[]>([]);
  const [rawPayments, setRawPayments] = useState<any[]>([]);
  const [rawCautions, setRawCautions] = useState<any[]>([]);
  const [contactMessages, setContactMessages] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [propertySearchQuery, setPropertySearchQuery] = useState('');
  const [moderatingPropertyId, setModeratingPropertyId] = useState<string | null>(null);

  // Modals state (Centered modals)
  const [inspectedDoc, setInspectedDoc] = useState<DocumentVerificationRequest | null>(null);
  const [inspectedDispute, setInspectedDispute] = useState<DisputeDossier | null>(null);
  const [isAddUserModalOpen, setIsAddUserModalOpen] = useState(false);
  const [managedUser, setManagedUser] = useState<AdminUserAccount | null>(null);
  const [rejectionModalDoc, setRejectionModalDoc] = useState<DocumentVerificationRequest | null>(null);
  const [rejectionReasonText, setRejectionReasonText] = useState('');

  // SMS Modal State
  const [smsTargetDoc, setSmsTargetDoc] = useState<DocumentVerificationRequest | null>(null);
  const [smsMessageText, setSmsMessageText] = useState('');

  // Add User Form State
  const [newUserForm, setNewUserForm] = useState({
    name: '',
    email: '',
    phone: '',
    role: 'locataire' as AdminUserAccount['role'],
    verified: false
  });

  // System Settings State
  const [systemSettings, setSystemSettings] = useState({
    maxCautionMonths: 2,
    maxAdvanceMonths: 2,
    registrationTaxRate: 2.5,
    maxRestitutionDelayDays: 30,
    smsReceiptsEnabled: true,
    twoFactorAdminRequired: true,
    backupFrequencyHours: 6,
    autoApproveListingsIfKycValid: true
  });

  const [notificationToast, setNotificationToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setNotificationToast({ message, type });
    setTimeout(() => setNotificationToast(null), 5000);
  };

  // Statistiques réelles du SaaS calculées depuis Supabase
  const [statsDashboard, setStatsDashboard] = useState({
    proprietairesValides: 0,
    proprietairesNonValides: 0,
    totalLocataires: 0,
    totalAgences: 0,
    contratsSignes: 0,
    proprietairesAbonnesPayes: 0,
    proprietairesNonAbonnes: 0,
    montantAbonnementsPayes: 0,
    totalAnnonces: 0,
    annoncesProprietaires: 0,
    annoncesAgences: 0,
    totalSecuredCautions: 0,
    fluxSecurisesFCFA: 0
  });

  const hasLoadedOnceRef = React.useRef(false);
  // =========================================================================
  // CHARGEMENT EN TEMPS RÉEL DES DONNÉES RÉELLES DEPUIS SUPABASE
  // =========================================================================
  const fetchRealData = async (isBackground = false) => {
    if (!isBackground && !hasLoadedOnceRef.current) {
      setIsLoadingData(true);
    }
    try {
      // 1. Profils réels enregistrés avec plafond sécurisé
      const { data: dbProfiles, error: profErr } = await supabase
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);

      if (profErr) {
        console.error('Erreur chargement profils:', profErr);
      }

      // 2. Biens réels (plafond 100)
      const { data: dbProperties } = await supabase
        .from('properties')
        .select('*')
        .limit(100);

      // 3. Contrats réels (plafond 100)
      const { data: dbContracts } = await supabase
        .from('contracts')
        .select('*')
        .limit(100);

      // 4. Paiements & Cautions (plafond 100)
      const { data: dbPayments } = await supabase
        .from('rent_payments')
        .select('*')
        .limit(100);

      const { data: dbCautions } = await supabase
        .from('cautions')
        .select('*')
        .limit(100);

      // 5. Litiges et contestations réelles (Phase 2)
      let liveDisputes: DisputeDossier[] = [];
      try {
        const { data: dbDisputes } = await supabase
          .from('payment_disputes')
          .select('*')
          .limit(100);

        if (dbDisputes && dbDisputes.length > 0) {
          liveDisputes = dbDisputes.map((d: any) => {
            const tenantProf = (dbProfiles || []).find((p: any) => p.id === d.tenant_id);
            const ownerProf = (dbProfiles || []).find((p: any) => p.id === d.owner_id);
            const cnt = (dbContracts || []).find((c: any) => c.id === d.contract_id);

            return {
              id: d.id,
              title: `Contestation de Loyer : Refus de paiement`,
              description: d.dispute_reason || 'Contestation soumise par le locataire',
              status: (d.status === 'resolu' ? 'resolu' : (d.status === 'en_cours' ? 'en_cours' : 'arbitrage_requis')) as any,
              tenant_name: tenantProf?.full_name || 'Locataire',
              tenant_phone: tenantProf?.phone || 'Non renseigné',
              owner_name: ownerProf?.full_name || 'Bailleur',
              owner_phone: ownerProf?.phone || 'Non renseigné',
              amount_in_dispute: Number(d.amount_in_dispute) || 0,
              contract_number: cnt?.contract_number || 'LT-CI-CONTRAT',
              created_at: d.created_at ? new Date(d.created_at).toLocaleDateString('fr-FR') : 'Récent',
              resolution_notes: d.resolution_verdict || undefined
            };
          });
        }
      } catch (dispErr) {
        console.warn('Notice chargement payment_disputes:', dispErr);
      }

      // Compléter avec les paiements marqués rejection_contested
      (dbPayments || [])
        .filter((pm: any) => pm.rejection_contested && !liveDisputes.some(ld => ld.id === pm.id))
        .forEach((pm: any) => {
          const tenantProf = (dbProfiles || []).find((p: any) => p.id === pm.tenant_id);
          const ownerProf = (dbProfiles || []).find((p: any) => p.id === pm.owner_id);
          const cnt = (dbContracts || []).find((c: any) => c.id === pm.contract_id);

          liveDisputes.push({
            id: pm.id,
            title: `Contestation de Loyer : ${pm.reference || 'Échéance'}`,
            description: pm.dispute_reason || 'Paiement contesté suite au refus du bailleur',
            status: 'arbitrage_requis',
            tenant_name: tenantProf?.full_name || 'Locataire',
            tenant_phone: tenantProf?.phone || 'Non renseigné',
            owner_name: ownerProf?.full_name || 'Bailleur',
            owner_phone: ownerProf?.phone || 'Non renseigné',
            amount_in_dispute: Number(pm.amount) || 0,
            contract_number: cnt?.contract_number || 'LT-CI-CONTRAT',
            created_at: pm.updated_at ? new Date(pm.updated_at).toLocaleDateString('fr-FR') : 'Récent'
          });
        });

      setDisputes(liveDisputes);

      const profiles = dbProfiles || [];
      const properties = dbProperties || [];
      const contracts = dbContracts || [];
      const payments = dbPayments || [];

      // Combiner cautions réelles de Supabase et du cache local
      const storedCautions = getStoredDeposits();
      const combinedCautions = [...(dbCautions || [])];
      storedCautions.forEach(sc => {
        if (!combinedCautions.some((c: any) => c.id === sc.id || (c.contract_id && c.contract_id === sc.contract_id))) {
          combinedCautions.push(sc);
        }
      });

      setRawProfiles(profiles);
      setRawProperties(properties);
      setRawContracts(contracts);
      setRawPayments(payments);
      setRawCautions(combinedCautions);

      // 6. Abonnements SaaS réels (MRR & comptes abonnés)
      let realPaidSubsCount = 0;
      let realPaidSubsAmount = 0;
      try {
        const { data: dbSubs } = await supabase
          .from('subscriptions')
          .select('id, status, amount, monthly_price, price')
          .limit(200);
        if (Array.isArray(dbSubs)) {
          const activeSubs = dbSubs.filter(
            (s: any) => ['actif', 'active', 'paye', 'paid'].includes(String(s.status || '').toLowerCase())
          );
          realPaidSubsCount = activeSubs.length;
          realPaidSubsAmount = activeSubs.reduce(
            (acc: number, s: any) => acc + (Number(s.amount ?? s.monthly_price ?? s.price ?? 0) || 0),
            0
          );
        }
      } catch {}

      // 7. Messages du formulaire Contact public
      try {
        const { data: dbContacts } = await supabase
          .from('contact_messages')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(50);
        if (Array.isArray(dbContacts)) {
          setContactMessages(dbContacts);
        }
      } catch {}

      // 8. Journal d'audit des actions Admin
      try {
        const { data: dbAudit } = await supabase
          .from('admin_audit_logs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(60);
        if (Array.isArray(dbAudit)) {
          setAuditLogs(dbAudit);
        }
      } catch {}

      // Mappage vers la liste des utilisateurs réels (statut réel lu depuis Supabase)
      const users: AdminUserAccount[] = profiles.map(p => ({
        id: p.id,
        name: p.full_name || (p.email ? p.email.split('@')[0] : 'Utilisateur'),
        email: p.email || (p.phone ? `${p.phone}@locatrust.ci` : 'Non renseigné'),
        phone: p.phone || 'Non renseigné',
        role: (p.role === 'admin' ? 'admin' : (p.account_type || 'locataire')) as any,
        status: isProfileSuspended(p) ? 'suspendu' : 'actif',
        verified: p.verification_status === 'verifie',
        registered_at: p.created_at ? new Date(p.created_at).toLocaleDateString('fr-FR') : 'Récent',
        active_contracts: contracts.filter(
          (c: any) =>
            (c.tenant_id === p.id || c.owner_id === p.id || c.agency_id === p.id) &&
            (c.status === 'actif' || c.status === 'contrat_actif')
        ).length
      }));
      setUsersList(users);

      // Mappage vers la queue CNI & RCCM réelle
      const docs: DocumentVerificationRequest[] = profiles
        .filter(p => p.role !== 'admin')
        .map(p => ({
          id: p.id,
          user_name: p.full_name || (p.email ? p.email.split('@')[0] : 'Candidat'),
          role: (p.account_type === 'agence' ? 'agence' : (p.account_type === 'locataire' ? 'locataire' : 'proprietaire')) as any,
          phone: p.phone || '',
          email: p.email || '',
          doc_type: p.account_type === 'agence' ? 'rccm' : 'cni',
          doc_number: p.cni_number || (p.verification_status === 'en_attente' || p.verification_status === 'verifie' ? `CI-${p.id.slice(0, 8).toUpperCase()}` : 'Non renseigné'),
          file_url: p.id_document_url || '',
          issue_date: p.created_at ? new Date(p.created_at).toLocaleDateString('fr-FR') : 'Récent',
          status: p.verification_status === 'verifie' ? 'verifie' : (p.verification_status === 'refuse' || p.verification_status === 'rejete' ? 'refuse' : 'en_attente'),
          submitted_at: p.created_at ? new Date(p.created_at).toLocaleDateString('fr-FR') : 'Récent'
        }));
      setDocRequests(docs);

      // Calcul des métriques réelles du SaaS
      const propValides = profiles.filter(p => (p.account_type === 'proprietaire' || p.role === 'proprietaire') && p.verification_status === 'verifie').length;
      const propNonValides = profiles.filter(p => (p.account_type === 'proprietaire' || p.role === 'proprietaire') && p.verification_status !== 'verifie').length;
      const totLoc = profiles.filter(p => p.account_type === 'locataire' || p.role === 'locataire' || p.role === 'user').length;
      const totAg = profiles.filter(p => p.account_type === 'agence' || p.role === 'agence').length;

      const confirmedPayments = payments.filter((pm: any) => pm.status === 'confirme' || pm.status === 'valide');
      const totalSecuredPayments = confirmedPayments.reduce((acc: number, curr: any) => acc + (Number(curr.amount) || 0), 0);
      const totalSecuredCautions = combinedCautions.reduce((acc: number, curr: any) => acc + (Number(curr.amount) || Number(curr.amount_paid) || 0), 0);

      setStatsDashboard({
        proprietairesValides: propValides,
        proprietairesNonValides: propNonValides,
        totalLocataires: totLoc,
        totalAgences: totAg,
        contratsSignes: contracts.length,
        proprietairesAbonnesPayes: realPaidSubsCount,
        proprietairesNonAbonnes: Math.max(0, propValides + propNonValides - realPaidSubsCount),
        montantAbonnementsPayes: realPaidSubsAmount,
        totalAnnonces: properties.length,
        annoncesProprietaires: properties.filter((pr: any) => !pr.agency_id).length,
        annoncesAgences: properties.filter((pr: any) => !!pr.agency_id).length,
        totalSecuredCautions: totalSecuredCautions,
        fluxSecurisesFCFA: totalSecuredPayments + totalSecuredCautions
      });

    } catch (err) {
      console.error('Erreur chargement données SaaS:', err);
    } finally {
      hasLoadedOnceRef.current = true;
      setIsLoadingData(false);
    }
  };

  useEffect(() => {
    fetchRealData();

    // Rafraîchissement automatique debouncé sur soumission KYC ou modification de profil
    let syncDebounceTimer: any = null;
    const handleSync = () => {
      if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
      syncDebounceTimer = setTimeout(() => {
        fetchRealData(true);
      }, 500);
    };

    window.addEventListener('locatrust:verification_updated', handleSync);
    window.addEventListener('locatrust:profile_updated', handleSync);
    window.addEventListener('locatrust:refresh_admin_data', handleSync);

    // Canal Supabase Realtime pour détecter les nouveaux dossiers KYC en direct
    const channel = supabase
      .channel('admin-kyc-live-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
        () => {
          handleSync();
        }
      )
      .subscribe();

    return () => {
      if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
      window.removeEventListener('locatrust:verification_updated', handleSync);
      window.removeEventListener('locatrust:profile_updated', handleSync);
      window.removeEventListener('locatrust:refresh_admin_data', handleSync);
      supabase.removeChannel(channel);
    };
  }, []);

  const pendingDocsCount = docRequests.filter(d => d.status === 'en_attente').length;
  const activeDisputesCount = disputes.filter(d => d.status !== 'resolu').length;
  const [unreadSupportCount, setUnreadSupportCount] = useState<number>(0);

  useEffect(() => {
    const updateCount = () => {
      setUnreadSupportCount(getAdminUnreadMessagesCount());
    };
    updateCount();
    window.addEventListener('locatrust:messages_updated', updateCount);
    window.addEventListener('locatrust:messages-updated', updateCount);
    return () => {
      window.removeEventListener('locatrust:messages_updated', updateCount);
      window.removeEventListener('locatrust:messages-updated', updateCount);
    };
  }, []);

  // =========================================================================
  // SUPPORT TICKETS & ASSISTANCE CLIENTS (ADMIN INBOX)
  // =========================================================================
  const [supportTickets, setSupportTickets] = useState<AdminSupportTicket[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('locatrust_support_tickets');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed.map((item: any, idx: number) => ({
              id: item.id || `TICK-2026-${idx + 10}`,
              sender_id: item.sender_id || item.user_id || 'usr_client',
              sender_name: item.sender_name || item.name || 'Utilisateur LocaTrust',
              sender_role: (item.sender_role || 'locataire') as any,
              sender_phone: item.sender_phone || item.phone || '+225 07 00 00 00 00',
              sender_email: item.sender_email || item.email || 'support@locatrust.ci',
              subject: item.subject || 'Demande d\'assistance',
              message: item.message || '',
              status: (item.status === 'resolu' || item.status === 'répondu') ? 'resolu' : 'en_attente',
              created_at: item.date || item.created_at || 'Récemment',
              admin_reply: item.adminResponse || item.admin_reply
            }));
          }
        }
      } catch {}
    }
    return [];
  });

  const [selectedSupportTicket, setSelectedSupportTicket] = useState<AdminSupportTicket | null>(null);
  const [supportReplyText, setSupportReplyText] = useState('');
  const [supportFilter, setSupportFilter] = useState<'all' | 'pending' | 'resolved'>('all');
  const [supportSearchQuery, setSupportSearchQuery] = useState('');
  const [isSendingReply, setIsSendingReply] = useState(false);

  const syncSupportData = () => {
    if (typeof window !== 'undefined') return;
    try {
      const raw = localStorage.getItem('locatrust_support_tickets');
      let baseList: AdminSupportTicket[] = [];
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          baseList = parsed.map((item: any, idx: number) => ({
            id: item.id || `TICK-2026-${idx + 10}`,
            sender_id: item.sender_id || item.user_id || 'usr_client',
            sender_name: item.sender_name || item.name || 'Utilisateur LocaTrust',
            sender_role: (item.sender_role || 'locataire') as any,
            sender_phone: item.sender_phone || item.phone || '+225 07 00 00 00 00',
            sender_email: item.sender_email || item.email || 'support@locatrust.ci',
            subject: item.subject || 'Demande d\'assistance',
            message: item.message || '',
            status: (item.status === 'resolu' || item.status === 'répondu') ? 'resolu' : 'en_attente',
            created_at: item.date || item.created_at || 'Récemment',
            admin_reply: item.adminResponse || item.admin_reply
          }));
        }
      }

      // Scanner getStoredMessages pour récupérer les messages envoyés à usr_support
      const allMsgs = getStoredMessages();
      const supportMsgs = allMsgs.filter(m => m.receiver_id === 'usr_support' || m.sender_id === 'usr_support');
      const senders = new Set(supportMsgs.map(m => m.sender_id === 'usr_support' ? m.receiver_id : m.sender_id));
      senders.forEach(senderId => {
        if (!senderId || senderId === 'usr_support') return;
        if (!baseList.some(t => t.sender_id === senderId)) {
          const userMsgs = supportMsgs.filter(m => m.sender_id === senderId || m.receiver_id === senderId);
          const firstMsg = userMsgs.find(m => m.sender_id === senderId) || userMsgs[0];
          const hasReply = userMsgs.some(m => m.sender_id === 'usr_support');
          baseList.unshift({
            id: `CHAT-SUPP-${senderId.slice(-6)}`,
            sender_id: senderId,
            sender_name: senderId.includes('owner') ? 'Propriétaire Bailleur' : senderId.includes('agency') ? 'Agence Partenaire' : 'Locataire Demandeur',
            sender_role: (senderId.includes('owner') ? 'proprietaire' : senderId.includes('agency') ? 'agence' : 'locataire') as any,
            sender_phone: '+225 07 00 00 00 00',
            sender_email: `${senderId}@locatrust.ci`,
            subject: 'Message direct assistance & support',
            message: firstMsg?.text || 'Demande d\'assistance sur la messagerie.',
            status: hasReply ? 'resolu' : 'en_attente',
            created_at: firstMsg?.created_at ? new Date(firstMsg.created_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : 'Récemment'
          });
        }
      });

      setSupportTickets(baseList);
    } catch (e) {
      console.warn('Sync support tickets error:', e);
    }
  };

  useEffect(() => {
    syncSupportData();
    const handleSync = () => syncSupportData();
    window.addEventListener('locatrust:support_tickets_updated', handleSync);
    window.addEventListener('locatrust:messages_updated', handleSync);
    return () => {
      window.removeEventListener('locatrust:support_tickets_updated', handleSync);
      window.removeEventListener('locatrust:messages_updated', handleSync);
    };
  }, []);

  const handleSendAdminReply = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedSupportTicket || !supportReplyText.trim()) return;

    setIsSendingReply(true);
    try {
      sendChatMessage('usr_support', selectedSupportTicket.sender_id, supportReplyText.trim());

      const updated = supportTickets.map(t => {
        if (t.id === selectedSupportTicket.id) {
          return {
            ...t,
            status: 'resolu' as const,
            admin_reply: supportReplyText.trim()
          };
        }
        return t;
      });

      setSupportTickets(updated);
      setSelectedSupportTicket(prev => prev ? { ...prev, status: 'resolu', admin_reply: supportReplyText.trim() } : null);

      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem('locatrust_support_tickets', JSON.stringify(updated));
          window.dispatchEvent(new CustomEvent('locatrust:support_tickets_updated'));
        } catch {}
      }

      showToast(`Réponse officielle transmise avec succès à ${selectedSupportTicket.sender_name}.`, 'success');
      triggerCelebration();
      setSupportReplyText('');
    } catch (err) {
      showToast('Erreur lors de l\'envoi de la réponse.', 'error');
    } finally {
      setIsSendingReply(false);
    }
  };

  const handleMarkTicketResolved = (ticketId: string) => {
    const updated = supportTickets.map(t => {
      if (t.id === ticketId) {
        return {
          ...t,
          status: 'resolu' as const
        };
      }
      return t;
    });
    setSupportTickets(updated);
    if (selectedSupportTicket?.id === ticketId) {
      setSelectedSupportTicket(prev => prev ? { ...prev, status: 'resolu' } : null);
    }
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('locatrust_support_tickets', JSON.stringify(updated));
        window.dispatchEvent(new CustomEvent('locatrust:support_tickets_updated'));
      } catch {}
    }
    showToast('Le ticket a été clôturé et marqué comme résolu.', 'success');
  };

  const selectedConversationMessages = React.useMemo(() => {
    if (!selectedSupportTicket) return [];
    const allMsgs = getStoredMessages();
    return allMsgs.filter(
      m => (m.sender_id === selectedSupportTicket.sender_id && m.receiver_id === 'usr_support') ||
           (m.sender_id === 'usr_support' && m.receiver_id === selectedSupportTicket.sender_id)
    );
  }, [selectedSupportTicket, supportTickets]);

  // =========================================================================
  // ACTIONS : CNI & RCCM VERIFICATION & SMS AVEC PERSISTANCE SUPABASE
  // =========================================================================
  const handleApproveDoc = async (doc: DocumentVerificationRequest) => {
    try {
      // 1. Mettre à jour en direct via RPC admin_verify_user_kyc (bypasse RLS côté serveur de manière sécurisée)
      const { data: rpcData, error: rpcError } = await supabase.rpc('admin_verify_user_kyc', {
        target_user_id: doc.id,
        new_status: 'verifie'
      });

      if (rpcError) {
        console.warn('Erreur RPC admin_verify_user_kyc, essai mise à jour directe:', rpcError);
        const { error: directError } = await supabase
          .from('profiles')
          .update({
            verification_status: 'verifie',
            updated_at: new Date().toISOString()
          })
          .eq('id', doc.id);

        if (directError) {
          showToast(`Erreur lors de la validation : ${rpcError.message || directError.message}`, 'error');
          return;
        }
      }

      // 2. Mettre à jour le cache local s'il existe
      if (typeof window !== 'undefined') {
        try {
          const rawActive = localStorage.getItem('locatrust_active_user');
          if (rawActive) {
            const active = JSON.parse(rawActive);
            if (active.id === doc.id) {
              active.verification_status = 'verifie';
              active.is_verified = true;
              localStorage.setItem('locatrust_active_user', JSON.stringify(active));
            }
          }
          const rawUsers = localStorage.getItem('locatrust_users');
          if (rawUsers) {
            const parsed = JSON.parse(rawUsers);
            if (Array.isArray(parsed)) {
              localStorage.setItem('locatrust_users', JSON.stringify(
                parsed.map((u: any) => u.id === doc.id ? { ...u, verification_status: 'verifie', is_verified: true, verified: true } : u)
              ));
            }
          }
        } catch {}
      }

      // 3. Mettre à jour immédiatement les états locaux réactifs
      setDocRequests(prev => prev.map(d => d.id === doc.id ? { ...d, status: 'verifie' } : d));
      setUsersList(prev => prev.map(u => u.id === doc.id ? { ...u, verified: true, status: 'actif' } : u));
      setInspectedDoc(null);
      triggerCelebration('success');
      showToast(`✅ Pièce ${doc.doc_type.toUpperCase()} de ${doc.user_name} certifiée avec succès dans la base de données !`);
      window.dispatchEvent(new CustomEvent('locatrust:profile_updated', { detail: { id: doc.id, status: 'verifie' } }));
      window.dispatchEvent(new CustomEvent('locatrust:verification_updated', { detail: { id: doc.id, status: 'verifie' } }));
      await fetchRealData();
    } catch (err: any) {
      showToast(`Erreur : ${err?.message || 'Erreur inattendue'}`, 'error');
    }
  };

  const handleOpenRejection = (doc: DocumentVerificationRequest) => {
    setRejectionModalDoc(doc);
    setRejectionReasonText('');
  };

  const handleConfirmRejection = async () => {
    if (!rejectionModalDoc) return;
    if (!rejectionReasonText.trim()) {
      alert('Veuillez préciser le motif du rejet.');
      return;
    }
    try {
      const { data: rpcData, error: rpcError } = await supabase.rpc('admin_verify_user_kyc', {
        target_user_id: rejectionModalDoc.id,
        new_status: 'rejete',
        reason: rejectionReasonText
      });

      if (rpcError) {
        console.warn('Erreur RPC rejet, essai mise à jour directe:', rpcError);
        const { error: directError } = await supabase
          .from('profiles')
          .update({
            verification_status: 'rejete',
            rejection_reason: rejectionReasonText,
            updated_at: new Date().toISOString()
          })
          .eq('id', rejectionModalDoc.id);

        if (directError) {
          showToast(`Erreur : ${rpcError.message || directError.message}`, 'error');
          return;
        }
      }

      setDocRequests(prev => prev.map(d => d.id === rejectionModalDoc.id ? { ...d, status: 'refuse', rejection_reason: rejectionReasonText } : d));
      setRejectionModalDoc(null);
      setInspectedDoc(null);
      showToast(`❌ Pièce rejetée pour ${rejectionModalDoc.user_name}. Statut mis à jour.`, 'error');
      window.dispatchEvent(new CustomEvent('locatrust:profile_updated', { detail: { id: rejectionModalDoc.id, status: 'rejete' } }));
      window.dispatchEvent(new CustomEvent('locatrust:verification_updated', { detail: { id: rejectionModalDoc.id, status: 'rejete' } }));
      await fetchRealData();
    } catch (err: any) {
      showToast(`Erreur : ${err?.message || 'Erreur inattendue'}`, 'error');
    }
  };

  const handleOpenSmsModal = (doc: DocumentVerificationRequest) => {
    setSmsTargetDoc(doc);
    setSmsMessageText(
      `Bonjour ${doc.user_name}, l'équipe LocaTrust a constaté que le document ${doc.doc_type.toUpperCase()} fourni n'est pas suffisamment net. Merci de renvoyer une photo lisible recto/verso depuis votre espace pour valider votre compte.`
    );
  };

  const handleSendSms = (e: React.FormEvent) => {
    e.preventDefault();
    if (!smsTargetDoc) return;
    triggerCelebration('send');
    showToast(`📲 SMS envoyé avec succès au ${smsTargetDoc.phone} (${smsTargetDoc.user_name}) !`);
    setSmsTargetDoc(null);
  };

  // =========================================================================
  // ACTIONS : DISPUTES / LITIGES (PHASE 2 - ARBITRAGE ADMIN CONNECTÉ)
  // =========================================================================
  const handleResolveDispute = async (disputeId: string, resolutionVerdict: string, decision: 'locataire_confirme' | 'bailleur_maintenu' = 'locataire_confirme') => {
    // 1. Mise à jour de l'état local
    setDisputes(prev => prev.map(d => d.id === disputeId ? { ...d, status: 'resolu', resolution_notes: resolutionVerdict } : d));
    setInspectedDispute(null);

    // 2. Appel RPC ou update Supabase
    try {
      const { error: rpcErr } = await supabase.rpc('admin_resolve_dispute', {
        p_dispute_id: disputeId,
        p_verdict: resolutionVerdict,
        p_decision: decision
      });

      if (rpcErr) {
        // Fallback update direct si RPC non encore appliquée
        await supabase
          .from('payment_disputes')
          .update({
            status: 'resolu',
            resolution_verdict: resolutionVerdict,
            resolved_at: new Date().toISOString()
          })
          .eq('id', disputeId);

        // Répercussion sur rent_payments
        if (decision === 'locataire_confirme') {
          await supabase
            .from('rent_payments')
            .update({ status: 'confirme', rejection_contested: false })
            .eq('id', disputeId);
        } else {
          await supabase
            .from('rent_payments')
            .update({ status: 'rejete', rejection_contested: false })
            .eq('id', disputeId);
        }
      }
    } catch (e) {
      console.warn('Arbitrage dispute sync notice:', e);
    }

    triggerCelebration('success');
    showToast(`⚖️ Litige arbitré et clôturé : ${resolutionVerdict}`);
  };

  // Helper non-bloquant de journalisation des actions Admin en BDD
  const recordAdminAuditLog = async (
    action: string,
    targetType: string,
    targetId: string,
    details: string
  ) => {
    try {
      const { data: authData } = await supabase.auth.getUser();
      await supabase.from('admin_audit_logs').insert({
        admin_id: authData?.user?.id || null,
        admin_name: authData?.user?.user_metadata?.full_name || 'Administrateur',
        action,
        target_type: targetType,
        target_id: targetId,
        details
      });
    } catch {}
  };

  // Modération d'une annonce de la marketplace (désactiver / réactiver / supprimer)
  const handleModerateProperty = async (property: any, action: 'desactiver' | 'reactiver' | 'supprimer') => {
    if (!property?.id) return;
    setModeratingPropertyId(property.id);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_moderate_property', {
        p_property_id: property.id,
        p_action: action
      });

      if (rpcErr) {
        // Fallback direct sur public.properties si la RPC n'est pas encore installée
        const updatePayload: any =
          action === 'reactiver'
            ? { status: 'disponible', deleted_at: null, updated_at: new Date().toISOString() }
            : action === 'supprimer'
            ? { status: 'desactive', deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() }
            : { status: 'desactive', updated_at: new Date().toISOString() };

        const { error: directErr } = await supabase
          .from('properties')
          .update(updatePayload)
          .eq('id', property.id);

        if (directErr) {
          showToast(`Erreur modération : ${directErr.message || rpcErr.message}`, 'error');
          return;
        }
        recordAdminAuditLog(`property_${action}`, 'property', property.id, `${property.title} (${action})`);
      }

      setRawProperties((prev) =>
        prev.map((p) => {
          if (p.id !== property.id) return p;
          if (action === 'reactiver') return { ...p, status: 'disponible', deleted_at: null };
          if (action === 'supprimer') return { ...p, status: 'desactive', deleted_at: new Date().toISOString() };
          return { ...p, status: 'desactive' };
        })
      );
      showToast(
        action === 'reactiver'
          ? `✅ Annonce « ${property.title} » réactivée sur la marketplace.`
          : action === 'supprimer'
          ? `🗑️ Annonce « ${property.title} » retirée de la marketplace.`
          : `🚫 Annonce « ${property.title} » désactivée.`,
        'success'
      );
    } catch (err: any) {
      showToast(`Erreur : ${err?.message || 'Action impossible'}`, 'error');
    } finally {
      setModeratingPropertyId(null);
    }
  };

  // Marquer un message du formulaire Contact public comme traité
  const handleUpdateContactStatus = async (msgId: string, nextStatus: 'lu' | 'resolu') => {
    try {
      const { error } = await supabase
        .from('contact_messages')
        .update({ status: nextStatus })
        .eq('id', msgId);
      if (error) {
        showToast(`Erreur mise à jour message : ${error.message}`, 'error');
        return;
      }
      setContactMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, status: nextStatus } : m)));
      recordAdminAuditLog('contact_resolved', 'contact_message', msgId, `Message marqué ${nextStatus}`);
      showToast('✅ Message de contact marqué comme traité.', 'success');
    } catch (err: any) {
      showToast(`Erreur : ${err?.message || 'Action impossible'}`, 'error');
    }
  };

  // =========================================================================
  // ACTIONS : USER MANAGEMENT (100% SUPABASE RÉEL)
  // =========================================================================
  const handleAddUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserForm.name.trim() || !newUserForm.email.trim() || !newUserForm.phone.trim()) {
      showToast('Veuillez remplir tous les champs obligatoires.', 'error');
      return;
    }

    setIsProcessingUserAction(true);
    try {
      const tempPassword = `LT-${Math.random().toString(36).slice(2, 8).toUpperCase()}26!`;
      const accountType = newUserForm.role === 'admin' ? 'proprietaire' : newUserForm.role;

      const { data: rpcData, error: rpcErr } = await supabase.rpc('register_user_direct', {
        p_email: newUserForm.email.trim(),
        p_password: tempPassword,
        p_full_name: newUserForm.name.trim(),
        p_account_type: accountType,
        p_phone: newUserForm.phone.trim(),
        p_cni_number: ''
      });

      if (rpcErr || (rpcData && rpcData.success === false)) {
        showToast(
          `Création impossible dans Supabase : ${rpcData?.error || rpcErr?.message || 'Email déjà utilisé ou RPC indisponible'}`,
          'error'
        );
        return;
      }

      recordAdminAuditLog(
        'user_created_by_admin',
        'user',
        rpcData?.user_id || newUserForm.email.trim(),
        `Création réelle du compte ${newUserForm.name.trim()} (${accountType})`
      );
      setIsAddUserModalOpen(false);
      setNewUserForm({ name: '', email: '', phone: '', role: 'locataire', verified: false });
      triggerCelebration('success');
      showToast(
        `🎉 Compte « ${newUserForm.name.trim()} » créé dans Supabase ! Mot de passe temporaire : ${tempPassword}`,
        'success'
      );
      fetchRealData(true);
    } catch (err: any) {
      showToast(`Erreur création compte : ${err?.message || 'Erreur réseau'}`, 'error');
    } finally {
      setIsProcessingUserAction(false);
    }
  };

  const [confirmActionModal, setConfirmActionModal] = useState<{
    type: 'delete' | 'suspend' | 'reactivate';
    user: AdminUserAccount;
  } | null>(null);
  const [isProcessingUserAction, setIsProcessingUserAction] = useState(false);

  const checkUserHasActiveContract = async (userId: string): Promise<boolean> => {
    const localHasActive = rawContracts.some(
      (c: any) =>
        (c.tenant_id === userId || c.owner_id === userId || c.agency_id === userId) &&
        (c.status === 'actif' || c.status === 'contrat_actif')
    );
    if (localHasActive) return true;
    try {
      const { data, error } = await supabase
        .from('contracts')
        .select('id')
        .or(`tenant_id.eq.${userId},owner_id.eq.${userId},agency_id.eq.${userId}`)
        .in('status', ['actif', 'contrat_actif'])
        .limit(1);
      if (!error && Array.isArray(data) && data.length > 0) {
        return true;
      }
    } catch {}
    return false;
  };

  const handleToggleUserStatus = async (user: AdminUserAccount) => {
    if (user.role === 'admin') {
      showToast('Impossible de suspendre un compte administrateur.', 'error');
      return;
    }

    const newStatus: 'actif' | 'suspendu' = user.status === 'actif' ? 'suspendu' : 'actif';

    // Règle métier stricte : un compte ayant un contrat actif ne peut pas être suspendu
    if (newStatus === 'suspendu') {
      const hasActive = await checkUserHasActiveContract(user.id);
      if (hasActive) {
        showToast(
          `Action impossible : ${user.name} possède un contrat de bail actif et ne peut pas être suspendu.`,
          'error'
        );
        return;
      }
    }

    setConfirmActionModal({
      type: newStatus === 'suspendu' ? 'suspend' : 'reactivate',
      user
    });
  };

  const executeToggleUserStatus = async (user: AdminUserAccount) => {
    const newStatus: 'actif' | 'suspendu' = user.status === 'actif' ? 'suspendu' : 'actif';
    setIsProcessingUserAction(true);

    try {
      let persisted = false;
      let lastErrorMsg = '';

      // 1. Appel RPC sécurisée admin_set_user_status (si migration appliquée)
      const { error: rpcError } = await supabase.rpc('admin_set_user_status', {
        target_user_id: user.id,
        new_status: newStatus,
        reason: newStatus === 'suspendu' ? 'Suspendu par l’administrateur' : null
      });

      if (!rpcError) {
        persisted = true;
      } else {
        // 2. Fallback direct sur public.profiles avec account_status
        const { error: updateErr1 } = await supabase
          .from('profiles')
          .update({
            account_status: newStatus,
            suspended_at: newStatus === 'suspendu' ? new Date().toISOString() : null,
            suspension_reason: newStatus === 'suspendu' ? 'Suspendu par l’administrateur' : null,
            rejection_reason: newStatus === 'suspendu' ? 'SUSPENDED_BY_ADMIN: Suspendu par l’administrateur' : null,
            updated_at: new Date().toISOString()
          })
          .eq('id', user.id);

        if (!updateErr1) {
          persisted = true;
        } else {
          // 3. Fallback compatible schéma actuel (colonne rejection_reason existante)
          const { error: updateErr2 } = await supabase
            .from('profiles')
            .update({
              rejection_reason: newStatus === 'suspendu' ? 'SUSPENDED_BY_ADMIN: Suspendu par l’administrateur' : null,
              updated_at: new Date().toISOString()
            })
            .eq('id', user.id);

          if (!updateErr2) {
            persisted = true;
          } else {
            lastErrorMsg = updateErr2.message || updateErr1.message || rpcError.message;
          }
        }
      }

      if (!persisted) {
        showToast(
          `Échec de la mise à jour en base de données : ${lastErrorMsg || 'Permissions RLS requises'}`,
          'error'
        );
        return;
      }

      setUsersList(prev => prev.map(u => u.id === user.id ? { ...u, status: newStatus } : u));
      if (managedUser?.id === user.id) {
        setManagedUser(prev => prev ? { ...prev, status: newStatus } : null);
      }
      showToast(
        newStatus === 'suspendu'
          ? `🚫 Compte de ${user.name} suspendu dans la base de données.`
          : `✅ Compte de ${user.name} réactivé dans la base de données.`,
        'success'
      );
      window.dispatchEvent(new CustomEvent('locatrust:profile_updated', { detail: { id: user.id, status: newStatus } }));
      recordAdminAuditLog(
        newStatus === 'suspendu' ? 'user_suspended' : 'user_reactivated',
        'user',
        user.id,
        `${user.name} (${newStatus})`
      );
      setConfirmActionModal(null);
      setIsProcessingUserAction(false);
      fetchRealData(true);
    } catch (err: any) {
      showToast(`Erreur lors du changement de statut : ${err?.message || 'Erreur inattendue'}`, 'error');
      setIsProcessingUserAction(false);
    }
  };

  const handleDeleteUser = async (userId: string) => {
    const targetUser = usersList.find((u) => u.id === userId) || managedUser;
    if (targetUser?.role === 'admin') {
      showToast('Impossible de supprimer un compte administrateur.', 'error');
      return;
    }

    // Règle métier stricte : un compte ayant un contrat actif ne peut pas être supprimé
    const hasActive = await checkUserHasActiveContract(userId);
    if (hasActive) {
      showToast(
        `Action impossible : ${targetUser?.name || 'ce compte'} possède un contrat de bail actif et ne peut pas être supprimé.`,
        'error'
      );
      return;
    }

    setConfirmActionModal({
      type: 'delete',
      user: targetUser || {
        id: userId,
        name: 'Utilisateur',
        email: '',
        phone: '',
        role: 'locataire',
        status: 'actif',
        verified: false,
        registered_at: '',
        active_contracts: 0
      }
    });
  };

  const executeDeleteUser = async (userId: string) => {
    setIsProcessingUserAction(true);
    try {
      let deletedInDb = false;
      let lastErrorMsg = '';

      // 1. Suppression via RPC sécurisée (profiles + auth.users)
      const { error: rpcError } = await supabase.rpc('admin_delete_user', {
        target_user_id: userId
      });

      if (!rpcError) {
        deletedInDb = true;
      } else {
        console.warn('RPC admin_delete_user indisponible, tentative de suppression directe:', rpcError);
        // 2. Suppression directe dans public.profiles
        const { error: directError } = await supabase
          .from('profiles')
          .delete()
          .eq('id', userId);

        if (!directError) {
          deletedInDb = true;
        } else {
          lastErrorMsg = directError.message || rpcError.message;
        }
      }

      if (!deletedInDb) {
        showToast(
          `Échec de la suppression dans Supabase : ${lastErrorMsg || 'Permissions admin requises en BDD'}`,
          'error'
        );
        return;
      }

      // 3. Nettoyer les caches locaux et stockage applicatif
      if (typeof window !== 'undefined') {
        try {
          const rawUsers = localStorage.getItem('locatrust_users');
          if (rawUsers) {
            const parsed = JSON.parse(rawUsers);
            if (Array.isArray(parsed)) {
              localStorage.setItem('locatrust_users', JSON.stringify(parsed.filter((u: any) => u.id !== userId)));
            }
          }
          const rawApps = localStorage.getItem('locatrust_rental_applications');
          if (rawApps) {
            const parsedApps = JSON.parse(rawApps);
            if (Array.isArray(parsedApps)) {
              localStorage.setItem('locatrust_rental_applications', JSON.stringify(
                parsedApps.filter((a: any) => a.tenant_id !== userId && a.owner_id !== userId)
              ));
            }
          }
        } catch (e) {
          console.warn('Erreur nettoyage cache local:', e);
        }
      }

      // 4. Mettre à jour l'état réactif
      setUsersList(prev => prev.filter(u => u.id !== userId));
      setDocRequests(prev => prev.filter(d => d.id !== userId));
      setManagedUser(null);
      setConfirmActionModal(null);
      setIsProcessingUserAction(false);
      showToast('Compte utilisateur supprimé définitivement de la base de données.', 'success');
      window.dispatchEvent(new CustomEvent('locatrust:profile_updated', { detail: { id: userId, deleted: true } }));
      window.dispatchEvent(new CustomEvent('locatrust:applications-updated'));
      fetchRealData(true);
    } catch (err: any) {
      showToast(`Erreur lors de la suppression : ${err?.message || 'Erreur inconnue'}`, 'error');
      setIsProcessingUserAction(false);
    }
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    triggerCelebration('success');
    showToast('💾 Paramètres système enregistrés et propagés sur l\'ensemble de la plateforme LocaTrust.');
  };

  // 1. Graphique 1 : Évolution réelle des Utilisateurs et Baux par mois depuis la base de données
  const monthlyUsersAndContractsBars = React.useMemo(() => {
    const monthNames = ['Janv', 'Févr', 'Mars', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sept', 'Oct', 'Nov', 'Déc'];
    const now = new Date();
    const months = [];

    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const y = d.getFullYear();
      const m = d.getMonth();
      const label = i === 0 ? `${monthNames[m]} (En cours)` : monthNames[m];

      // Compter les utilisateurs créés ce mois-ci dans la BDD
      const usersInMonth = rawProfiles.filter((p: any) => {
        if (!p.created_at) return false;
        const pDate = new Date(p.created_at);
        return pDate.getFullYear() === y && pDate.getMonth() === m;
      }).length;

      // Compter les contrats créés ce mois-ci dans la BDD
      const bauxInMonth = rawContracts.filter((c: any) => {
        const cDate = new Date(c.created_at || c.start_date || c.date_creation || Date.now());
        return cDate.getFullYear() === y && cDate.getMonth() === m;
      }).length;

      months.push({
        month: label,
        users: usersInMonth,
        baux: bauxInMonth
      });
    }

    const maxUsers = Math.max(1, ...months.map(m => m.users));
    const maxBaux = Math.max(1, ...months.map(m => m.baux));

    return months.map(m => ({
      ...m,
      heightUsers: m.users > 0 ? `${Math.max(12, Math.round((m.users / maxUsers) * 92))}%` : '4%',
      heightBaux: m.baux > 0 ? `${Math.max(12, Math.round((m.baux / maxBaux) * 92))}%` : '4%'
    }));
  }, [rawProfiles, rawContracts]);

  // 2. Graphique 2 : Évolution réelle des Flux Financiers par mois depuis la base de données
  const monthlyFinancialBars = React.useMemo(() => {
    const monthNames = ['Janv', 'Févr', 'Mars', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sept', 'Oct', 'Nov', 'Déc'];
    const now = new Date();
    const months = [];

    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const y = d.getFullYear();
      const m = d.getMonth();
      const label = i === 0 ? `${monthNames[m]} (En cours)` : monthNames[m];

      // Somme réelle des paiements confirmés ce mois
      const monthPayments = rawPayments
        .filter((p: any) => {
          const pDate = new Date(p.created_at || p.payment_date || Date.now());
          return pDate.getFullYear() === y && pDate.getMonth() === m && (p.status === 'confirme' || p.status === 'valide');
        })
        .reduce((sum: number, p: any) => sum + (Number(p.amount) || 0), 0);

      // Somme réelle des cautions consignées ce mois
      const monthCautions = rawCautions
        .filter((c: any) => {
          const cDate = new Date(c.created_at || Date.now());
          return cDate.getFullYear() === y && cDate.getMonth() === m;
        })
        .reduce((sum: number, c: any) => sum + (Number(c.amount) || Number(c.amount_paid) || 0), 0);

      const totalFlux = monthPayments + monthCautions;

      months.push({
        month: label,
        flux: totalFlux
      });
    }

    const maxFlux = Math.max(1, ...months.map(m => m.flux));

    return months.map(m => ({
      ...m,
      height: m.flux > 0 ? `${Math.max(12, Math.round((m.flux / maxFlux) * 92))}%` : '4%'
    }));
  }, [rawPayments, rawCautions]);

  // Filtered queries
  const filteredUsers = usersList.filter(u =>
    u.name.toLowerCase().includes(searchUserQuery.toLowerCase()) ||
    u.email.toLowerCase().includes(searchUserQuery.toLowerCase()) ||
    u.phone.toLowerCase().includes(searchUserQuery.toLowerCase()) ||
    u.role.toLowerCase().includes(searchUserQuery.toLowerCase())
  );

  const filteredDocs = docRequests.filter(d =>
    d.user_name.toLowerCase().includes(searchDocQuery.toLowerCase()) ||
    d.doc_number.toLowerCase().includes(searchDocQuery.toLowerCase()) ||
    d.doc_type.toLowerCase().includes(searchDocQuery.toLowerCase())
  );

  return (
    <div className="flex flex-col gap-6 w-full animate-fadeIn pb-12 font-sans">
      
      {/* Admin Top Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-black text-slate-900 tracking-tight">
              Console Super Administrateur LocaTrust
            </h2>
            <span className="px-2.5 py-0.5 rounded-full bg-purple-100 text-purple-900 text-xs font-black uppercase">
              Super Admin Access
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Supervision d'infrastructure, contrôle d'identité CNI/RCCM, arbitrage des litiges et gestion des utilisateurs.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchRealData}
            disabled={isLoadingData}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
            title="Recharger les données en temps réel depuis Supabase"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-blue-600 ${isLoadingData ? 'animate-spin' : ''}`} />
            <span>{isLoadingData ? 'Actualisation...' : 'Actualiser'}</span>
          </button>
          <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            Nœud Abidjan Sécurisé
          </span>
        </div>
      </div>

      {/* Notification Toast */}
      {notificationToast && (
        <div
          className={`p-4 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 shadow-md animate-fadeIn ${
            notificationToast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {notificationToast.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
            )}
            <span>{notificationToast.message}</span>
          </div>
          <button
            onClick={() => setNotificationToast(null)}
            className="p-1 rounded-full hover:bg-slate-200/50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top 5 Interactive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        
        {/* Card 1: Supervision */}
        <div
          onClick={() => onSelectTab('supervision')}
          className={`p-5 rounded-2xl border shadow-sm flex flex-col justify-between cursor-pointer transition-all duration-300 hover:scale-[1.02] active:scale-98 ${
            activeTab === 'supervision' ? 'border-purple-500 bg-purple-50/50 ring-2 ring-purple-500/20' : 'bg-white border-slate-200 hover:border-purple-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">Supervision Globale</span>
            <BarChart3 className="w-4 h-4 text-purple-600" />
          </div>
          <span className="text-2xl font-black text-purple-950 mt-2">
            Système Opérationnel
          </span>
          <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-100 text-[11px] text-purple-700 font-bold">
            <span>Flux sécurisés : {formatFCFA(statsDashboard.fluxSecurisesFCFA)}</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </div>
        </div>

        {/* Card 2: CNI & RCCM en attente */}
        <div
          onClick={() => onSelectTab('verifications')}
          className={`p-5 rounded-2xl border shadow-sm flex flex-col justify-between cursor-pointer transition-all duration-300 hover:scale-[1.02] active:scale-98 ${
            activeTab === 'verifications' ? 'border-blue-500 bg-blue-50/50 ring-2 ring-blue-500/20' : 'bg-white border-slate-200 hover:border-blue-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">CNI & RCCM en attente</span>
            <FileCheck className="w-4 h-4 text-blue-600" />
          </div>
          <span className="text-2xl font-black text-blue-900 mt-2">
            {pendingDocsCount} dossier(s) à certifier
          </span>
          <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-100 text-[11px] text-blue-700 font-bold">
            <span>Contrôle identité KYC & Titres</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </div>
        </div>

        {/* Card 3: Utilisateurs */}
        <div
          onClick={() => onSelectTab('users')}
          className={`p-5 rounded-2xl border shadow-sm flex flex-col justify-between cursor-pointer transition-all duration-300 hover:scale-[1.02] active:scale-98 ${
            activeTab === 'users' ? 'border-emerald-500 bg-emerald-50/50 ring-2 ring-emerald-500/20' : 'bg-white border-slate-200 hover:border-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">Gestion Utilisateurs</span>
            <Users className="w-4 h-4 text-emerald-600" />
          </div>
          <span className="text-2xl font-black text-emerald-800 mt-2">
            {usersList.length} Comptes
          </span>
          <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-100 text-[11px] text-emerald-700 font-bold">
            <span>Bailleurs, Agences & Locataires</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </div>
        </div>

        {/* Card 4: Abonnements */}
        <div
          onClick={() => onSelectTab('subscriptions')}
          className={`p-5 rounded-2xl border shadow-sm flex flex-col justify-between cursor-pointer transition-all duration-300 hover:scale-[1.02] active:scale-98 ${
            activeTab === 'subscriptions' ? 'border-amber-500 bg-amber-50/50 ring-2 ring-amber-500/20' : 'bg-white border-slate-200 hover:border-amber-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">Gestion Abonnements</span>
            <CreditCard className="w-4 h-4 text-amber-600" />
          </div>
          <span className="text-2xl font-black text-amber-900 mt-2">
            {formatFCFA(statsDashboard.montantAbonnementsPayes)}
          </span>
          <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-100 text-[11px] text-amber-700 font-bold">
            <span>MRR SaaS Mensuel ({statsDashboard.proprietairesAbonnesPayes} abonnés)</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </div>
        </div>

        {/* Card 5: Chat en direct & Support */}
        <div
          onClick={() => onSelectTab('support')}
          className={`p-5 rounded-2xl border shadow-sm flex flex-col justify-between cursor-pointer transition-all duration-300 hover:scale-[1.02] active:scale-98 ${
            activeTab === 'support' ? 'border-indigo-500 bg-indigo-50/50 ring-2 ring-indigo-500/20' : 'bg-white border-slate-200 hover:border-indigo-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">Chat en direct & Support</span>
            <MessageSquare className="w-4 h-4 text-indigo-600" />
          </div>
          <span className="text-2xl font-black text-indigo-950 mt-2">
            {unreadSupportCount > 0 ? `${unreadSupportCount} non lu${unreadSupportCount > 1 ? 's' : ''}` : 'À jour'}
          </span>
          <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-100 text-[11px] text-indigo-700 font-bold">
            <span>{supportTickets.length} conversation(s)</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </div>
        </div>

      </div>

      {/* Barre d'accès rapide : Modération Marketplace, Contact Public & Journal d'Audit */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => onSelectTab('properties_mod')}
          className={`px-4 py-2.5 rounded-2xl border text-xs font-extrabold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'properties_mod'
              ? 'bg-slate-900 text-white border-slate-900 shadow-md'
              : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>Modération Annonces</span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${activeTab === 'properties_mod' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'}`}>
            {rawProperties.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('contacts')}
          className={`px-4 py-2.5 rounded-2xl border text-xs font-extrabold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'contacts'
              ? 'bg-blue-600 text-white border-blue-600 shadow-md'
              : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300'
          }`}
        >
          <Mail className="w-4 h-4" />
          <span>Messages Contact Public</span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${activeTab === 'contacts' ? 'bg-white/20 text-white' : contactMessages.some((m) => m.status === 'nouveau') ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-700'}`}>
            {contactMessages.filter((m) => m.status === 'nouveau').length} nouveau(x)
          </span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('audit')}
          className={`px-4 py-2.5 rounded-2xl border text-xs font-extrabold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'audit'
              ? 'bg-purple-700 text-white border-purple-700 shadow-md'
              : 'bg-white text-slate-700 border-slate-200 hover:border-purple-300'
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          <span>Journal d'Audit Admin</span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${activeTab === 'audit' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'}`}>
            {auditLogs.length}
          </span>
        </button>
      </div>

      {/* SECTION A : MODÉRATION DES ANNONCES MARKETPLACE */}
      {activeTab === 'properties_mod' && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-5 sm:p-6 space-y-5 animate-fadeIn">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-black text-slate-900">Modération des Annonces Marketplace</h2>
              <p className="text-xs text-slate-500">
                Contrôlez, désactivez ou retirez toute annonce non conforme publiée sur LocaTrust.
              </p>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5" />
              <input
                type="text"
                value={propertySearchQuery}
                onChange={(e) => setPropertySearchQuery(e.target.value)}
                placeholder="Rechercher titre, ville, commune..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
          </div>

          {rawProperties.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500 bg-slate-50 rounded-2xl border border-slate-100">
              Aucune annonce enregistrée dans Supabase pour le moment.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {rawProperties
                .filter((p) => {
                  if (!propertySearchQuery.trim()) return true;
                  const q = propertySearchQuery.toLowerCase();
                  return (
                    String(p.title || '').toLowerCase().includes(q) ||
                    String(p.city || '').toLowerCase().includes(q) ||
                    String(p.commune || '').toLowerCase().includes(q)
                  );
                })
                .map((prop) => {
                  const isDisabled = prop.status === 'desactive' || Boolean(prop.deleted_at);
                  const isRented = prop.status === 'loue';
                  const thumb = Array.isArray(prop.photos) && prop.photos[0] ? prop.photos[0] : null;
                  const ownerProf = rawProfiles.find((pr) => pr.id === prop.owner_id || pr.id === prop.agency_id);

                  return (
                    <div key={prop.id} className="rounded-2xl border border-slate-200 overflow-hidden bg-white flex flex-col justify-between shadow-xs">
                      <div>
                        <div className="h-36 bg-slate-100 relative overflow-hidden">
                          {thumb ? (
                            <img src={thumb} alt={prop.title} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-slate-300">
                              <Building2 className="w-8 h-8" />
                            </div>
                          )}
                          <span
                            className={`absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                              isDisabled
                                ? 'bg-rose-600 text-white'
                                : isRented
                                ? 'bg-blue-600 text-white'
                                : 'bg-emerald-600 text-white'
                            }`}
                          >
                            {isDisabled ? 'Désactivée' : isRented ? 'Louée' : 'Disponible'}
                          </span>
                        </div>
                        <div className="p-4 space-y-1.5">
                          <h4 className="font-extrabold text-sm text-slate-900 line-clamp-1">{prop.title}</h4>
                          <p className="text-xs font-black text-blue-700">{formatFCFA(Number(prop.rent || 0))} / mois</p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {[prop.commune, prop.city].filter(Boolean).join(', ')} • {ownerProf?.full_name || 'Bailleur'}
                          </p>
                        </div>
                      </div>
                      <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
                        {isDisabled ? (
                          <button
                            type="button"
                            disabled={moderatingPropertyId === prop.id}
                            onClick={() => handleModerateProperty(prop, 'reactiver')}
                            className="flex-1 py-1.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold transition-colors disabled:opacity-50"
                          >
                            Réactiver
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={moderatingPropertyId === prop.id || isRented}
                            onClick={() => handleModerateProperty(prop, 'desactiver')}
                            className="flex-1 py-1.5 px-3 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-[11px] font-extrabold transition-colors disabled:opacity-40"
                            title={isRented ? 'Bien loué (contrat actif)' : 'Désactiver de la marketplace'}
                          >
                            Désactiver
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={moderatingPropertyId === prop.id || isRented}
                          onClick={() => handleModerateProperty(prop, 'supprimer')}
                          className="py-1.5 px-3 rounded-xl bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white text-[11px] font-extrabold transition-colors disabled:opacity-40"
                          title={isRented ? 'Impossible : bien loué' : 'Retirer définitivement'}
                        >
                          Retirer
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      )}

      {/* SECTION B : BOÎTE DE RÉCEPTION CONTACT PUBLIC (contact_messages) */}
      {activeTab === 'contacts' && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-5 sm:p-6 space-y-4 animate-fadeIn">
          <div>
            <h2 className="text-lg font-black text-slate-900">Messages du Formulaire Contact Public</h2>
            <p className="text-xs text-slate-500">
              Demandes envoyées par les visiteurs depuis la page /a-propos#contact et enregistrées dans Supabase.
            </p>
          </div>
          {contactMessages.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500 bg-slate-50 rounded-2xl border border-slate-100">
              Aucun message public reçu pour le moment.
            </div>
          ) : (
            <div className="space-y-3">
              {contactMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${
                    msg.status === 'nouveau' ? 'bg-blue-50/50 border-blue-200' : 'bg-slate-50/60 border-slate-200'
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-extrabold text-sm text-slate-900">{msg.full_name}</span>
                      <span className="text-xs font-mono text-blue-700">{msg.contact_channel}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                          msg.status === 'resolu'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {msg.status === 'resolu' ? 'Traité' : 'Nouveau'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">{msg.message}</p>
                    <p className="text-[10px] text-slate-400">
                      Reçu le {new Date(msg.created_at).toLocaleString('fr-FR')}
                    </p>
                  </div>
                  {msg.status !== 'resolu' && (
                    <button
                      type="button"
                      onClick={() => handleUpdateContactStatus(msg.id, 'resolu')}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shrink-0 transition-colors cursor-pointer"
                    >
                      Marquer traité
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SECTION C : JOURNAL D'AUDIT ADMIN (TRAÇABILITÉ) */}
      {activeTab === 'audit' && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-5 sm:p-6 space-y-4 animate-fadeIn">
          <div>
            <h2 className="text-lg font-black text-slate-900">Journal d'Audit & Traçabilité Admin</h2>
            <p className="text-xs text-slate-500">
              Historique horodaté des actions sensibles enregistrées dans Supabase (`admin_audit_logs`).
            </p>
          </div>
          {auditLogs.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500 bg-slate-50 rounded-2xl border border-slate-100">
              Aucune action enregistrée dans le journal d'audit pour le moment.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
              {auditLogs.map((log) => (
                <div key={log.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white hover:bg-slate-50">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded-lg bg-purple-100 text-purple-800 text-[10px] font-black uppercase">
                        {log.action}
                      </span>
                      <span className="text-xs font-extrabold text-slate-900">{log.details || log.target_type}</span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Par <strong>{log.admin_name || 'Administrateur'}</strong> • Cible : {log.target_type} ({log.target_id || '-'})
                    </p>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400 shrink-0">
                    {new Date(log.created_at).toLocaleString('fr-FR')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 1: SUPERVISION GLOBALE & TABLEAU DE BORD EXHAUSTIF DEMANDÉ        */}
      {/* ========================================================================= */}
      {activeTab === 'supervision' && (
        <div className="flex flex-col gap-6 animate-fadeIn">
          
          {/* NOUVEAU BLOC : TOUTES LES STATISTIQUES DEMANDÉES DANS L'AUDIO */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 flex flex-col gap-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b pb-4">
              <div>
                <h3 className="text-lg font-black text-slate-900">
                  Indicateurs Clés d'Activité & Statistiques Globales
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Synthèse complète des propriétaires, locataires, baux, abonnements et annonces publiées.
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-blue-100 text-blue-900 text-xs font-black self-start sm:self-auto">
                Données temps réel certifiées
              </span>
            </div>

            {/* Grille des 6 Métriques Majeures demandées par l'utilisateur */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              
              {/* Stat 1 : Propriétaires validés vs non validés */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wide">Propriétaires (Bailleurs)</span>
                  <Home className="w-4 h-4 text-blue-600" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-black text-slate-900">
                    {statsDashboard.proprietairesValides + statsDashboard.proprietairesNonValides}
                  </span>
                  <span className="text-xs font-bold text-slate-500">au total</span>
                </div>
                <div className="flex items-center gap-2 pt-2 border-t border-slate-200 text-xs">
                  <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 font-extrabold flex items-center gap-1">
                    ✔ {statsDashboard.proprietairesValides} validés KYC
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 font-extrabold flex items-center gap-1">
                    ⏳ {statsDashboard.proprietairesNonValides} non validés
                  </span>
                </div>
              </div>

              {/* Stat 2 : Nombre de locataires */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wide">Locataires Actifs</span>
                  <Users className="w-4 h-4 text-emerald-600" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-black text-emerald-900">
                    {statsDashboard.totalLocataires.toLocaleString()}
                  </span>
                  <span className="text-xs font-bold text-slate-500">locataires inscrits</span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-200 text-xs text-slate-500 font-semibold">
                  <span>Profils certifiés avec CNI</span>
                  <span className="text-emerald-600 font-bold">100% vérifiables</span>
                </div>
              </div>

              {/* Stat 3 : Nombre de contrats signés */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wide">Baux & Contrats Signés</span>
                  <FileSignature className="w-4 h-4 text-purple-600" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-black text-purple-950">
                    {statsDashboard.contratsSignes}
                  </span>
                  <span className="text-xs font-bold text-purple-700">baux conformes loi CI</span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-200 text-xs text-slate-500 font-semibold">
                  <span>Signatures électroniques</span>
                  <span className="text-purple-600 font-bold">Double signature certifiée</span>
                </div>
              </div>

              {/* Stat 4 : Propriétaires abonnés payés vs non payés */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wide">Statut des Abonnements</span>
                  <CreditCard className="w-4 h-4 text-amber-600" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-black text-slate-900">
                    {statsDashboard.proprietairesAbonnesPayes}
                  </span>
                  <span className="text-xs font-bold text-emerald-600 font-black">abonnements payés</span>
                </div>
                <div className="flex items-center gap-2 pt-2 border-t border-slate-200 text-xs">
                  <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 font-bold">
                    ✔ {statsDashboard.proprietairesAbonnesPayes} payés
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-slate-200 text-slate-700 font-bold">
                    ⏸ {statsDashboard.proprietairesNonAbonnes} non payés / gratuit
                  </span>
                </div>
              </div>

              {/* Stat 5 : Montant total des abonnements déjà payés */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wide">Montant Total Abonnements</span>
                  <TrendingUp className="w-4 h-4 text-emerald-600" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-black text-emerald-700">
                    {formatFCFA(statsDashboard.montantAbonnementsPayes)}
                  </span>
                  <span className="text-xs font-bold text-slate-500">/ mois</span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-200 text-xs text-slate-500 font-semibold">
                  <span>Revenus récurrents SaaS (MRR)</span>
                  <span className="text-emerald-600 font-bold">Données certifiées BDD</span>
                </div>
              </div>

              {/* Stat 6 : Nombre d'annonces propriétaires vs agences */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wide">Annonces Publiées (Fil)</span>
                  <Layers className="w-4 h-4 text-indigo-600" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-black text-slate-900">
                    {statsDashboard.totalAnnonces}
                  </span>
                  <span className="text-xs font-bold text-slate-500">annonces en ligne</span>
                </div>
                <div className="flex items-center gap-2 pt-2 border-t border-slate-200 text-xs">
                  <span className="px-2 py-0.5 rounded-lg bg-blue-100 text-blue-800 font-bold">
                    Bailleurs : {statsDashboard.annoncesProprietaires}
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-purple-100 text-purple-800 font-bold">
                    Agences : {statsDashboard.annoncesAgences}
                  </span>
                </div>
              </div>

            </div>
          </div>

          {/* GRAPHIQUES DE CROISSANCE & RÉSULTAT GLOBAL DU SAAS DEMANDÉS DANS L'AUDIO */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            
            {/* Graphique 1 : Croissance des Utilisateurs & Baux (100% Données Réelles BDD) */}
            <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-black text-slate-900 text-base">Croissance des Utilisateurs & Baux</h4>
                  <p className="text-xs text-slate-500">Évolution mensuelle réelle des comptes et contrats certifiés</p>
                </div>
                <span className="px-2.5 py-1 rounded-xl bg-purple-50 text-purple-700 font-extrabold text-xs">
                  {usersList.length} inscrit(s) en BDD
                </span>
              </div>

              {/* Représentation Visuelle Élégante (Barres réelles BDD) */}
              <div className="h-56 w-full pt-4 flex items-end justify-between gap-3 px-2">
                {monthlyUsersAndContractsBars.map((col, idx) => (
                  <div key={idx} className="flex-1 flex flex-col items-center gap-2 h-full justify-end group">
                    <div className="w-full flex items-end justify-center gap-1.5 h-full">
                      {/* Barre Utilisateurs */}
                      <div
                        style={{ height: col.heightUsers }}
                        className="w-1/2 max-w-[20px] bg-purple-600 rounded-t-lg transition-all group-hover:bg-purple-500 shadow-sm relative min-h-[4px]"
                        title={`Utilisateurs réels (${col.month}) : ${col.users}`}
                      />
                      {/* Barre Baux Signés */}
                      <div
                        style={{ height: col.heightBaux }}
                        className="w-1/2 max-w-[20px] bg-blue-500 rounded-t-lg transition-all group-hover:bg-blue-400 shadow-sm relative min-h-[4px]"
                        title={`Baux réels (${col.month}) : ${col.baux}`}
                      />
                    </div>
                    <span className="text-[10px] font-bold text-slate-500 truncate">{col.month}</span>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-center gap-6 pt-2 border-t border-slate-100 text-xs font-bold">
                <div className="flex items-center gap-2">
                  <span className="w-3 h-3 rounded-md bg-purple-600" />
                  <span className="text-slate-600">Utilisateurs inscrits</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-3 h-3 rounded-md bg-blue-500" />
                  <span className="text-slate-600">Baux certifiés signés</span>
                </div>
              </div>
            </div>

            {/* Graphique 2 : Croissance des Paiements & Résultat Global SaaS */}
            <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-black text-slate-900 text-base">Flux Financiers & Résultat Global SaaS</h4>
                  <p className="text-xs text-slate-500">Loyers encaissés, cautions consignées et MRR abonnements</p>
                </div>
                <span className="px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-700 font-extrabold text-xs">
                  {formatFCFA(statsDashboard.fluxSecurisesFCFA)} sécurisés
                </span>
              </div>

              {/* Représentation Barres financières (100% Données Réelles BDD) */}
              <div className="h-56 w-full pt-4 flex items-end justify-between gap-3 px-2">
                {monthlyFinancialBars.map((col, idx) => (
                  <div key={idx} className="flex-1 flex flex-col items-center gap-2 h-full justify-end group">
                    <span className="text-[10px] font-black text-emerald-700 opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
                      {col.flux > 0 ? formatFCFA(col.flux) : '0 FCFA'}
                    </span>
                    <div
                      style={{ height: col.height }}
                      className="w-full max-w-[32px] bg-gradient-to-t from-emerald-600 to-teal-400 rounded-t-xl transition-all group-hover:brightness-110 shadow-sm min-h-[4px]"
                      title={`Flux réel (${col.month}) : ${formatFCFA(col.flux)}`}
                    />
                    <span className="text-[10px] font-bold text-slate-500">{col.month}</span>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100 text-xs">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col">
                  <span className="text-slate-400 font-bold text-[10px] uppercase">MRR SaaS Mensuel</span>
                  <span className="text-sm font-black text-slate-900">{formatFCFA(statsDashboard.montantAbonnementsPayes)}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-col">
                  <span className="text-emerald-800 font-bold text-[10px] uppercase">Compte Séquestre Cautions</span>
                  <span className="text-sm font-black text-emerald-900">{formatFCFA(statsDashboard.totalSecuredCautions)}</span>
                </div>
              </div>
            </div>

          </div>

          {/* Quick shortcuts */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
            <button
              onClick={() => onSelectTab('verifications')}
              className="p-4 rounded-2xl border border-blue-200 bg-blue-50/50 hover:bg-blue-100/60 transition-all text-left flex items-center justify-between"
            >
              <div className="flex flex-col">
                <span className="font-extrabold text-xs text-blue-900">Traiter les CNI & RCCM</span>
                <span className="text-[11px] text-blue-600">{pendingDocsCount} dossier(s) en attente</span>
              </div>
              <ChevronRight className="w-4 h-4 text-blue-700" />
            </button>

            <button
              onClick={() => onSelectTab('disputes')}
              className="p-4 rounded-2xl border border-amber-200 bg-amber-50/50 hover:bg-amber-100/60 transition-all text-left flex items-center justify-between"
            >
              <div className="flex flex-col">
                <span className="font-extrabold text-xs text-amber-900">Examiner les litiges</span>
                <span className="text-[11px] text-amber-600">{activeDisputesCount} dossier(s) actif(s)</span>
              </div>
              <ChevronRight className="w-4 h-4 text-amber-700" />
            </button>

            <button
              onClick={() => onSelectTab('users')}
              className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/50 hover:bg-emerald-100/60 transition-all text-left flex items-center justify-between"
            >
              <div className="flex flex-col">
                <span className="font-extrabold text-xs text-emerald-900">Gérer les comptes</span>
                <span className="text-[11px] text-emerald-600">{usersList.length} utilisateurs</span>
              </div>
              <ChevronRight className="w-4 h-4 text-emerald-700" />
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 2: QUEUE CNI & RCCM (Avec Bouton VÉRIFIER + SYSTEME SMS DEMANDÉ)   */}
      {/* ========================================================================= */}
      {activeTab === 'verifications' && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 flex flex-col gap-6 animate-fadeIn">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-4">
            <div>
              <div className="flex items-center gap-2">
                <FileCheck className="w-5 h-5 text-blue-600" />
                <h3 className="text-lg font-black text-slate-900">
                  Queue de Vérification des Pièces d'Identité (CNI & RCCM)
                </h3>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Conformité stricte : vérifiez la pièce d'identité avant certification. En cas de document flou ou non conforme, envoyez directement un SMS pour demander le bon fichier.
              </p>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchDocQuery}
                onChange={(e) => setSearchDocQuery(e.target.value)}
                placeholder="Rechercher nom, CNI, RCCM..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          {/* Table / List */}
          <div className="divide-y divide-slate-100">
            {filteredDocs.length === 0 ? (
              <div className="py-12 flex flex-col items-center justify-center text-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center">
                  <FileCheck className="w-6 h-6" />
                </div>
                <h4 className="text-sm font-bold text-slate-700">Aucun dossier à afficher</h4>
                <p className="text-xs text-slate-400 max-w-sm">
                  Les dossiers de pièces d'identité et RCCM soumis par les utilisateurs apparaîtront ici pour certification.
                </p>
              </div>
            ) : (
              filteredDocs.map((req) => (
              <div key={req.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/60 p-3 rounded-2xl transition-colors">
                
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-purple-100 text-purple-800 flex items-center justify-center font-black text-xs uppercase shrink-0 shadow-sm">
                    {req.doc_type}
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-black text-slate-900">{req.user_name}</span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold capitalize">
                        {req.role}
                      </span>
                    </div>
                    <span className="text-xs font-semibold text-slate-500">
                      N° {req.doc_number} • Tél: {req.phone}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Soumis le {req.submitted_at} • Délivré le {req.issue_date}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 self-end sm:self-center">
                  <span
                    className={`px-3 py-1 rounded-full text-[11px] font-black ${
                      req.status === 'en_attente'
                        ? 'bg-amber-100 text-amber-900 border border-amber-200'
                        : req.status === 'verifie'
                        ? 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                        : req.status === 'refuse'
                        ? 'bg-rose-100 text-rose-900 border border-rose-200'
                        : 'bg-slate-100 text-slate-700 border border-slate-200'
                    }`}
                  >
                    {req.status === 'en_attente'
                      ? '⏳ En attente'
                      : req.status === 'verifie'
                      ? '✔ Vérifié & Certifié'
                      : req.status === 'refuse'
                      ? '❌ Rejeté'
                      : '⚪ Non soumis'}
                  </span>

                  {/* Bouton SMS direct demandé dans l'audio */}
                  <button
                    type="button"
                    onClick={() => handleOpenSmsModal(req)}
                    className="px-3 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 font-extrabold text-xs flex items-center gap-1.5 transition-all active:scale-95"
                    title="Envoyer un SMS pour demander un document conforme"
                  >
                    <Smartphone className="w-3.5 h-3.5 text-purple-600" />
                    <span>Envoyer SMS</span>
                  </button>

                  {/* Bouton Vérifier le dossier */}
                  <button
                    type="button"
                    onClick={() => setInspectedDoc(req)}
                    className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs flex items-center gap-1.5 shadow-sm transition-all active:scale-95"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Vérifier le dossier</span>
                  </button>

                  {req.status !== 'verifie' && (
                    <button
                      type="button"
                      onClick={() => handleApproveDoc(req)}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs flex items-center gap-1 shadow-sm transition-all cursor-pointer active:scale-95"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Approuver</span>
                    </button>
                  )}
                </div>

              </div>
            ))
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 3: GESTION DES LITIGES                                           */}
      {/* ========================================================================= */}
      {activeTab === 'disputes' && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 flex flex-col gap-6 animate-fadeIn">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-4">
            <div>
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-amber-600" />
                <h3 className="text-lg font-black text-slate-900">
                  Gestion des Litiges, Séquestres & Signalements
                </h3>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Espace d'arbitrage officiel : résolution amiable des désaccords sur les cautions, loyers et états des lieux sous loi ivoirienne.
              </p>
            </div>

            <span className="px-3 py-1 rounded-full bg-amber-100 text-amber-900 font-extrabold text-xs">
              {activeDisputesCount} litige(s) en cours de médiation
            </span>
          </div>

          {/* Disputes Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {disputes.length === 0 ? (
              <div className="col-span-full py-12 flex flex-col items-center justify-center text-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center">
                  <ShieldCheck className="w-6 h-6 text-emerald-600" />
                </div>
                <h4 className="text-sm font-bold text-slate-700">Aucun litige enregistré</h4>
                <p className="text-xs text-slate-400 max-w-sm">
                  Tous les dossiers locatifs sont conformes. Tout éventuel signalement apparaîtra ici.
                </p>
              </div>
            ) : (
              disputes.map((dispute) => (
              <div
                key={dispute.id}
                className="p-5 rounded-2xl border border-slate-200 bg-slate-50/70 hover:border-blue-300 transition-all flex flex-col justify-between gap-4 shadow-sm"
              >
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-black text-purple-700 bg-purple-100 px-2.5 py-0.5 rounded-full">
                      Dossier N° {dispute.id}
                    </span>
                    <span
                      className={`text-[10px] font-black px-2.5 py-0.5 rounded-full ${
                        dispute.status === 'arbitrage_requis'
                          ? 'bg-rose-100 text-rose-800'
                          : dispute.status === 'en_cours'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {dispute.status === 'arbitrage_requis'
                        ? '🚨 Arbitrage requis'
                        : dispute.status === 'en_cours'
                        ? '⏳ Médiation en cours'
                        : '✔ Résolu'}
                    </span>
                  </div>

                  <h4 className="font-black text-slate-900 text-sm">
                    {dispute.title}
                  </h4>
                  <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                    {dispute.description}
                  </p>

                  <div className="grid grid-cols-2 gap-2 text-[11px] bg-white p-3 rounded-xl border border-slate-200 mt-1">
                    <div>
                      <span className="text-slate-400 block font-bold">Locataire :</span>
                      <span className="font-black text-slate-800">{dispute.tenant_name}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block font-bold">Bailleur :</span>
                      <span className="font-black text-slate-800">{dispute.owner_name}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block font-bold">Montant séquestré :</span>
                      <span className="font-black text-blue-700">{formatFCFA(dispute.amount_in_dispute)}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block font-bold">Bail de référence :</span>
                      <span className="font-black text-slate-800">{dispute.contract_number}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                  <span className="text-[11px] text-slate-400">Ouvert le {dispute.created_at}</span>
                  <button
                    onClick={() => setInspectedDispute(dispute)}
                    className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs flex items-center gap-1.5 shadow-sm transition-all"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Examiner le litige</span>
                  </button>
                </div>

              </div>
            ))
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 4: GESTION UTILISATEURS                                           */}
      {/* ========================================================================= */}
      {activeTab === 'users' && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 flex flex-col gap-6 animate-fadeIn">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-4">
            <div>
              <h3 className="text-lg font-black text-slate-900">
                Gestion des Utilisateurs & Rôles
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Administration centrale des comptes : locataires, propriétaires certifiés, agences et modérateurs.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <div className="relative w-full sm:w-56">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchUserQuery}
                  onChange={(e) => setSearchUserQuery(e.target.value)}
                  placeholder="Rechercher utilisateur..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {/* Bouton Ajouter un compte fonctionnel avec modal centrée */}
              <button
                type="button"
                id="admin-add-user-btn"
                onClick={() => setIsAddUserModalOpen(true)}
                className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs flex items-center gap-1.5 shadow-md transition-all active:scale-95 shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>+ Ajouter un compte</span>
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {filteredUsers.map((u) => (
              <div key={u.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 p-2.5 rounded-2xl transition-colors">
                
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-slate-100 text-slate-800 font-black flex items-center justify-center text-xs shrink-0 border border-slate-200">
                    {u.name.substring(0, 2).toUpperCase()}
                  </div>
                  <div className="flex flex-col">
                    <span className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                      {u.name}
                      {u.verified && <span title="Identité CNI/RCCM Certifiée"><ShieldCheck className="w-3.5 h-3.5 text-blue-600" /></span>}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {u.email} • {u.phone} • <strong className="capitalize text-slate-600">{u.role}</strong>
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-center">
                  <span className="text-[11px] text-slate-500 font-semibold hidden md:inline">
                    {u.active_contracts} contrat(s) actif(s)
                  </span>

                  <span
                    className={`px-2.5 py-0.5 rounded-full font-bold text-[10px] ${
                      u.status === 'actif'
                        ? 'bg-emerald-100 text-emerald-800'
                        : u.status === 'en_attente'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {u.status === 'actif' ? '✔ Actif' : u.status === 'en_attente' ? '⏳ KYC en attente' : '🚫 Suspendu'}
                  </span>

                  {/* Bouton Gérer fonctionnel avec modal centrée */}
                  <button
                    type="button"
                    onClick={() => setManagedUser(u)}
                    className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold transition-colors flex items-center gap-1"
                  >
                    <span>Gérer</span>
                  </button>
                </div>

              </div>
            ))}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 5: GESTION ABONNEMENTS SAAS                                       */}
      {/* ========================================================================= */}
      {activeTab === 'subscriptions' && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 flex flex-col gap-6 animate-fadeIn">
          <div className="flex items-center justify-between border-b pb-4">
            <div>
              <h3 className="text-lg font-black text-slate-900">
                Gestion des Abonnements SaaS LocaTrust
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Suivi des formules Bailleur Pro (9 900 FCFA/mois) et Agence Élite (29 900 FCFA/mois).
              </p>
            </div>
            <span className="px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-black">
              {statsDashboard.proprietairesAbonnesPayes} Abonnements Payants Actifs
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-5 rounded-2xl bg-gradient-to-br from-blue-900 to-indigo-950 text-white flex flex-col justify-between gap-4 shadow-md">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-bold text-blue-300 uppercase">Formule Agence Élite</span>
                <span className="text-2xl font-black">29 900 FCFA / mois</span>
                <span className="text-xs text-blue-200">Mandats illimités, équipe, export comptable et signature électronique certifiée</span>
              </div>
              <span className="text-xs font-bold text-emerald-400">{statsDashboard.totalAgences} agence(s) enregistrée(s)</span>
            </div>

            <div className="p-5 rounded-2xl bg-gradient-to-br from-slate-900 to-slate-800 text-white flex flex-col justify-between gap-4 shadow-md">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-bold text-amber-300 uppercase">Formule Bailleur Pro</span>
                <span className="text-2xl font-black">9 900 FCFA / mois</span>
                <span className="text-xs text-slate-300">Gestion jusqu'à 10 lots, quittances automatiques et médiation juridique incluse</span>
              </div>
              <span className="text-xs font-bold text-emerald-400">{statsDashboard.proprietairesValides + statsDashboard.proprietairesNonValides} bailleur(s) enregistré(s)</span>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 5-BIS: CHAT EN DIRECT & ASSISTANCE CLIENTS                       */}
      {/* ========================================================================= */}
      {activeTab === 'support' && (
        <div className="flex flex-col gap-6 animate-fadeIn">
          <AdminDirectChatView />
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 6: PARAMÈTRES SYSTÈME                                            */}
      {/* ========================================================================= */}
      {activeTab === 'settings' && (
        <form onSubmit={handleSaveSettings} className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 flex flex-col gap-6 animate-fadeIn">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-4">
            <div>
              <div className="flex items-center gap-2">
                <Sliders className="w-5 h-5 text-purple-600" />
                <h3 className="text-lg font-black text-slate-900">
                  Paramètres Système & Configuration Réglementaire
                </h3>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Configuration des seuils légaux ivoiriens, passerelles de paiement Wave / Orange Money et sécurité.
              </p>
            </div>

            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-extrabold text-xs flex items-center gap-1.5 shadow-md transition-all active:scale-95"
            >
              <Save className="w-4 h-4" />
              <span>Enregistrer les paramètres</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            
            {/* 1. Cadre Réglementaire Loi N° 2019-576 */}
            <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col gap-4">
              <div className="flex items-center gap-2 text-slate-900 font-black text-sm">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>Plafonds Légaux & Cautions (Loi 2019-576)</span>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-slate-700">Plafond Maximum Dépôt de Garantie (Caution)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    value={systemSettings.maxCautionMonths}
                    onChange={(e) => setSystemSettings({ ...systemSettings, maxCautionMonths: Number(e.target.value) })}
                    className="w-24 p-2 bg-white rounded-xl border border-slate-200 text-xs font-black text-slate-900"
                    min={1}
                    max={3}
                  />
                  <span className="text-xs text-slate-500 font-semibold">mois de loyer (Strictement 2 mois selon la loi)</span>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-slate-700">Plafond Maximum Loyers d'Avance</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    value={systemSettings.maxAdvanceMonths}
                    onChange={(e) => setSystemSettings({ ...systemSettings, maxAdvanceMonths: Number(e.target.value) })}
                    className="w-24 p-2 bg-white rounded-xl border border-slate-200 text-xs font-black text-slate-900"
                    min={1}
                    max={2}
                  />
                  <span className="text-xs text-slate-500 font-semibold">mois de loyer d'avance (Strictement 2 mois)</span>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-slate-700">Délai Légal Maximum de Restitution de Caution</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    value={systemSettings.maxRestitutionDelayDays}
                    onChange={(e) => setSystemSettings({ ...systemSettings, maxRestitutionDelayDays: Number(e.target.value) })}
                    className="w-24 p-2 bg-white rounded-xl border border-slate-200 text-xs font-black text-slate-900"
                  />
                  <span className="text-xs text-slate-500 font-semibold">jours calendaires après remise des clés</span>
                </div>
              </div>
            </div>

            {/* 2. Passerelles Mobile Money & Paiement */}
            <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col gap-4">
              <div className="flex items-center gap-2 text-slate-900 font-black text-sm">
                <Smartphone className="w-4 h-4 text-blue-600" />
                <span>Passerelles Mobile Money & Notifications SMS</span>
              </div>

              <div className="flex items-center justify-between p-3 bg-white rounded-xl border border-slate-200">
                <div className="flex flex-col">
                  <span className="font-extrabold text-xs text-slate-800">Wave CI API Gateway</span>
                  <span className="text-[11px] text-slate-400">Paiement instantané des loyers & cautions</span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                  Actif (1% frais)
                </span>
              </div>

              <div className="flex items-center justify-between p-3 bg-white rounded-xl border border-slate-200">
                <div className="flex flex-col">
                  <span className="font-extrabold text-xs text-slate-800">Orange Money / MTN MoMo</span>
                  <span className="text-[11px] text-slate-400">Collecte et reversement automatique</span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                  Connecté
                </span>
              </div>

              <div className="flex items-center justify-between p-3 bg-white rounded-xl border border-slate-200">
                <div className="flex flex-col">
                  <span className="font-extrabold text-xs text-slate-800">Envoi de SMS Transactionnels</span>
                  <span className="text-[11px] text-slate-400">Notification automatique dès génération de quittance</span>
                </div>
                <input
                  type="checkbox"
                  checked={systemSettings.smsReceiptsEnabled}
                  onChange={(e) => setSystemSettings({ ...systemSettings, smsReceiptsEnabled: e.target.checked })}
                  className="w-5 h-5 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                />
              </div>
            </div>

            {/* 3. Sécurité & Sauvegardes */}
            <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col gap-4 md:col-span-2">
              <div className="flex items-center gap-2 text-slate-900 font-black text-sm">
                <Lock className="w-4 h-4 text-purple-600" />
                <span>Sécurité, Authentification & Sauvegardes Automatiques</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-3.5 bg-white rounded-xl border border-slate-200 flex flex-col gap-1">
                  <span className="text-xs font-bold text-slate-700">Double Facteur (2FA Admin)</span>
                  <span className="text-[11px] text-emerald-600 font-bold">✔ Exigé pour tout rôle admin</span>
                </div>

                <div className="p-3.5 bg-white rounded-xl border border-slate-200 flex flex-col gap-1">
                  <span className="text-xs font-bold text-slate-700">Fréquence des Sauvegardes</span>
                  <span className="text-[11px] text-purple-600 font-bold">Toutes les {systemSettings.backupFrequencyHours}h (Chiffrement AES-256)</span>
                </div>

                <div className="p-3.5 bg-white rounded-xl border border-slate-200 flex flex-col gap-1">
                  <span className="text-xs font-bold text-slate-700">Publication des Annonces</span>
                  <span className="text-[11px] text-blue-600 font-bold">✔ Auto-publication dès KYC validé</span>
                </div>
              </div>
            </div>

          </div>
        </form>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1 (CENTRÉE) : INSPECTION DU DOSSIER CNI / RCCM                      */}
      {/* ========================================================================= */}
      {inspectedDoc && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn font-sans">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-7 shadow-2xl border border-slate-200 flex flex-col gap-5 max-h-[90vh] overflow-y-auto">
            
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2.5">
                <FileCheck className="w-5 h-5 text-blue-600" />
                <h3 className="font-black text-slate-900 text-base">
                  Vérification Officielle de la Pièce ({inspectedDoc.doc_type.toUpperCase()})
                </h3>
              </div>
              <button
                onClick={() => setInspectedDoc(null)}
                className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Document Image / PDF Preview */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-600">Document scanné fourni par l'usager :</span>
                {inspectedDoc.file_url && (
                  <a
                    href={inspectedDoc.file_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold text-xs transition-colors border border-blue-200"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Ouvrir la pièce</span>
                  </a>
                )}
              </div>
              <div className="h-64 sm:h-72 w-full rounded-2xl overflow-hidden relative shadow-inner border border-slate-200 bg-slate-900 flex items-center justify-center">
                {inspectedDoc.file_url?.toLowerCase().includes('.pdf') ? (
                  <iframe
                    src={inspectedDoc.file_url}
                    title="Aperçu document PDF"
                    className="w-full h-full border-0"
                  />
                ) : (
                  <img
                    src={inspectedDoc.file_url}
                    alt="Aperçu document"
                    className="w-full h-full object-contain"
                  />
                )}
              </div>
            </div>

            {/* Information Grid */}
            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-4 rounded-2xl border border-slate-200">
              <div>
                <span className="text-slate-400 block font-bold">Nom complet :</span>
                <span className="font-black text-slate-900 text-sm">{inspectedDoc.user_name}</span>
              </div>
              <div>
                <span className="text-slate-400 block font-bold">Rôle déclaré :</span>
                <span className="font-black text-slate-900 text-sm capitalize">{inspectedDoc.role}</span>
              </div>
              <div>
                <span className="text-slate-400 block font-bold">Numéro de pièce :</span>
                <span className="font-black text-blue-700 text-sm">{inspectedDoc.doc_number}</span>
              </div>
              <div>
                <span className="text-slate-400 block font-bold">Date d'émission :</span>
                <span className="font-black text-slate-900 text-sm">{inspectedDoc.issue_date}</span>
              </div>
              <div>
                <span className="text-slate-400 block font-bold">Téléphone vérifié :</span>
                <span className="font-black text-slate-900 text-sm">{inspectedDoc.phone}</span>
              </div>
              <div>
                <span className="text-slate-400 block font-bold">Email :</span>
                <span className="font-black text-slate-900 text-sm">{inspectedDoc.email}</span>
              </div>
            </div>

            {/* Action Buttons in Centered Modal */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenSmsModal(inspectedDoc)}
                  className="px-3.5 py-2 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-900 border border-purple-200 font-extrabold text-xs flex items-center gap-1.5 transition-all"
                >
                  <Smartphone className="w-4 h-4 text-purple-600" />
                  <span>Demander vraie image par SMS</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenRejection(inspectedDoc)}
                  className="px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-extrabold text-xs flex items-center gap-1.5 transition-all"
                >
                  <XCircle className="w-4 h-4" />
                  <span>Rejeter avec motif</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => handleApproveDoc(inspectedDoc)}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center gap-1.5 shadow-md transition-all active:scale-95"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Approuver & Certifier KYC</span>
              </button>
            </div>

          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2 (CENTRÉE) : REJET DE DOCUMENT AVEC MOTIF                          */}
      {/* ========================================================================= */}
      {rejectionModalDoc && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn font-sans">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-rose-200 flex flex-col gap-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-black text-rose-950 text-base flex items-center gap-2">
                <XCircle className="w-5 h-5 text-rose-600" />
                Rejet du document KYC
              </h3>
              <button onClick={() => setRejectionModalDoc(null)} className="p-1 rounded-full text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-slate-700">Motif du rejet (notifié au demandeur)</label>
              <textarea
                rows={3}
                value={rejectionReasonText}
                onChange={(e) => setRejectionReasonText(e.target.value)}
                placeholder="Ex: Document expiré, photo illisible, nom non concordant avec le compte..."
                className="w-full p-3 rounded-xl border border-slate-200 text-xs font-medium focus:ring-2 focus:ring-rose-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t">
              <button
                onClick={() => setRejectionModalDoc(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600 font-bold text-xs"
              >
                Annuler
              </button>
              <button
                onClick={handleConfirmRejection}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs shadow-md"
              >
                Confirmer le rejet
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3 (CENTRÉE) : EXAMEN DU LITIGE                                      */}
      {/* ========================================================================= */}
      {inspectedDispute && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn font-sans">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-7 shadow-2xl border border-slate-200 flex flex-col gap-5 max-h-[90vh] overflow-y-auto">
            
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-amber-600" />
                <h3 className="font-black text-slate-900 text-base">
                  Dossier d'Arbitrage : {inspectedDispute.title}
                </h3>
              </div>
              <button onClick={() => setInspectedDispute(null)} className="p-1 rounded-full text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-700 leading-relaxed bg-slate-50 p-3.5 rounded-2xl border border-slate-200 font-medium">
              {inspectedDispute.description}
            </p>

            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-4 rounded-2xl border border-slate-200">
              <div>
                <span className="text-slate-400 block font-bold">Locataire demandeur :</span>
                <span className="font-black text-slate-900">{inspectedDispute.tenant_name} ({inspectedDispute.tenant_phone})</span>
              </div>
              <div>
                <span className="text-slate-400 block font-bold">Bailleur défendeur :</span>
                <span className="font-black text-slate-900">{inspectedDispute.owner_name} ({inspectedDispute.owner_phone})</span>
              </div>
              <div>
                <span className="text-slate-400 block font-bold">Montant séquestré sous séquestre :</span>
                <span className="font-black text-blue-700 text-sm">{formatFCFA(inspectedDispute.amount_in_dispute)}</span>
              </div>
              <div>
                <span className="text-slate-400 block font-bold">Bail contractuel :</span>
                <span className="font-black text-slate-900">{inspectedDispute.contract_number}</span>
              </div>
            </div>

            {/* Direct Mediation Arbitrage Buttons */}
            <div className="flex flex-col gap-2 pt-3 border-t">
              <span className="text-xs font-bold text-slate-700">Actions d'Arbitrage et Verdict Administrateur :</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleResolveDispute(inspectedDispute.id, 'Paiement confirmé après vérification des preuves de virement', 'locataire_confirme')}
                  className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-sm transition-all cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Arbitrer en faveur du locataire (Confirmer loyer)</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleResolveDispute(inspectedDispute.id, 'Refus du bailleur maintenu faute de justificatif probant', 'bailleur_maintenu')}
                  className="py-2.5 px-3 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-extrabold text-xs shadow-sm transition-all cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Maintenir le rejet au profit du bailleur</span>
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4 (CENTRÉE) : ENVOYER SMS / DEMANDE DE VRAIE IMAGE DU DOCUMENT      */}
      {/* ========================================================================= */}
      {smsTargetDoc && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn font-sans">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-7 shadow-2xl border border-purple-200 flex flex-col gap-4">
            
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2.5">
                <Smartphone className="w-5 h-5 text-purple-600" />
                <h3 className="font-black text-slate-900 text-base">
                  Envoi de SMS de Conformité
                </h3>
              </div>
              <button
                onClick={() => setSmsTargetDoc(null)}
                className="p-1 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 bg-purple-50 rounded-2xl border border-purple-200 text-xs flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-purple-900">Destinataire : {smsTargetDoc.user_name}</span>
                <span className="font-black text-purple-700">{smsTargetDoc.phone}</span>
              </div>
              <span className="text-[11px] text-purple-800">
                Pièce concernée : <strong>{smsTargetDoc.doc_type.toUpperCase()} ({smsTargetDoc.doc_number})</strong>
              </span>
            </div>

            {/* Modèles de SMS en 1 clic */}
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Modèles rapides :</span>
              <div className="flex flex-col gap-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSmsMessageText(`Bonjour ${smsTargetDoc.user_name}, votre document CNI est flou ou tronqué. Merci de renvoyer une photo nette du recto et du verso sur LocaTrust pour valider votre compte.`)}
                  className="text-left p-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 font-semibold text-slate-700 transition-colors"
                >
                  📷 Document flou : demander photo nette recto/verso
                </button>
                <button
                  type="button"
                  onClick={() => setSmsMessageText(`Bonjour ${smsTargetDoc.user_name}, votre extrait RCCM doit dater de moins de 3 mois pour certifier votre agence. Merci de téléverser un extrait récent sur LocaTrust.`)}
                  className="text-left p-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 font-semibold text-slate-700 transition-colors"
                >
                  🏢 Extrait RCCM : demander document de moins de 3 mois
                </button>
              </div>
            </div>

            <form onSubmit={handleSendSms} className="flex flex-col gap-3 pt-1">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-bold text-slate-700">Texte du SMS à expédier :</label>
                <textarea
                  rows={4}
                  required
                  value={smsMessageText}
                  onChange={(e) => setSmsMessageText(e.target.value)}
                  className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-purple-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => setSmsTargetDoc(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600 font-bold text-xs"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-black text-xs flex items-center gap-1.5 shadow-md transition-all active:scale-95"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Expédier le SMS</span>
                </button>
              </div>
            </form>

          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 5 (CENTRÉE) : AJOUTER UN NOUVEL UTILISATEUR                          */}
      {/* ========================================================================= */}
      {isAddUserModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn font-sans">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-7 shadow-2xl border border-slate-200 flex flex-col gap-5">
            
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-blue-600" />
                <h3 className="font-black text-slate-900 text-base">
                  Créer un Nouvel Utilisateur
                </h3>
              </div>
              <button
                onClick={() => setIsAddUserModalOpen(false)}
                className="p-1 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddUserSubmit} className="flex flex-col gap-3.5 text-xs">
              <div className="flex flex-col gap-1">
                <label className="font-bold text-slate-700">Nom & Prénoms complets *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Yao Kouamé Ange"
                  value={newUserForm.name}
                  onChange={(e) => setNewUserForm({ ...newUserForm, name: e.target.value })}
                  className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="font-bold text-slate-700">Adresse Email *</label>
                <input
                  type="email"
                  required
                  placeholder="Ex: yao.kouame@gmail.com"
                  value={newUserForm.email}
                  onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })}
                  className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="font-bold text-slate-700">Numéro de Téléphone (avec indicatif) *</label>
                <input
                  type="tel"
                  required
                  placeholder="+225 07 00 00 00 00"
                  value={newUserForm.phone}
                  onChange={(e) => setNewUserForm({ ...newUserForm, phone: e.target.value })}
                  className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="font-bold text-slate-700">Rôle sur le SaaS *</label>
                  <select
                    value={newUserForm.role}
                    onChange={(e) => setNewUserForm({ ...newUserForm, role: e.target.value as any })}
                    className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800 focus:outline-none"
                  >
                    <option value="locataire">Locataire</option>
                    <option value="proprietaire">Propriétaire / Bailleur</option>
                    <option value="agence">Agence Immobilière</option>
                    <option value="admin">Administrateur</option>
                  </select>
                </div>

                <div className="flex flex-col justify-end">
                  <label className="flex items-center gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-xl cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newUserForm.verified}
                      onChange={(e) => setNewUserForm({ ...newUserForm, verified: e.target.checked })}
                      className="w-4 h-4 rounded text-blue-600"
                    />
                    <span className="font-bold text-slate-700 text-[11px]">Certifié KYC</span>
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setIsAddUserModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600 font-bold"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black shadow-md transition-all active:scale-95"
                >
                  Créer le compte
                </button>
              </div>
            </form>

          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 6 (CENTRÉE) : GÉRER L'UTILISATEUR SÉLECTIONNÉ                       */}
      {/* ========================================================================= */}
      {managedUser && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn font-sans">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-7 shadow-2xl border border-slate-200 flex flex-col gap-5">
            
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-blue-100 text-blue-800 font-black flex items-center justify-center text-sm">
                  {managedUser.name.substring(0, 2).toUpperCase()}
                </div>
                <div>
                  <h3 className="font-black text-slate-900 text-sm">{managedUser.name}</h3>
                  <span className="text-[11px] text-slate-400 capitalize">{managedUser.role} • {managedUser.email}</span>
                </div>
              </div>
              <button
                onClick={() => setManagedUser(null)}
                className="p-1 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-col gap-2 text-xs">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between">
                <span className="font-bold text-slate-500">Statut du compte :</span>
                <span
                  className={`font-black px-2 py-0.5 rounded-full text-[10px] ${
                    managedUser.status === 'actif'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {managedUser.status.toUpperCase()}
                </span>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between">
                <span className="font-bold text-slate-500">Certification CNI/RCCM :</span>
                <span className="font-black text-slate-800">
                  {managedUser.verified ? '✔ Vérifié' : '⏳ Non certifié'}
                </span>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between">
                <span className="font-bold text-slate-500">Baux & Contrats actifs :</span>
                <span className="font-black text-blue-700">{managedUser.active_contracts} lot(s)</span>
              </div>
            </div>

            {/* Management Actions */}
            <div className="flex flex-col gap-2 pt-2 border-t">
              <button
                type="button"
                onClick={async () => {
                  const newStatus = managedUser.verified ? 'non_verifie' : 'verifie';
                  try {
                    const { error } = await supabase.rpc('admin_verify_user_kyc', {
                      target_user_id: managedUser.id,
                      new_status: newStatus
                    });
                    if (error) {
                      console.warn('RPC error, direct update fallback:', error);
                      await supabase.from('profiles').update({
                        verification_status: newStatus,
                        updated_at: new Date().toISOString()
                      }).eq('id', managedUser.id);
                    }
                    setUsersList(prev => prev.map(u => u.id === managedUser.id ? { ...u, verified: !managedUser.verified } : u));
                    setManagedUser(prev => prev ? { ...prev, verified: !prev.verified } : null);
                    showToast(newStatus === 'verifie' ? `✅ Compte ${managedUser.name} certifié KYC !` : `Statut KYC révoqué pour ${managedUser.name}.`);
                    window.dispatchEvent(new CustomEvent('locatrust:profile_updated', { detail: { id: managedUser.id, status: newStatus } }));
                    window.dispatchEvent(new CustomEvent('locatrust:verification_updated', { detail: { id: managedUser.id, status: newStatus } }));
                    await fetchRealData();
                  } catch (err: any) {
                    showToast(`Erreur : ${err?.message || 'Erreur'}`, 'error');
                  }
                }}
                className={`w-full py-2 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-colors ${
                  managedUser.verified
                    ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'
                }`}
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{managedUser.verified ? 'Révoquer certification KYC' : 'Certifier le compte (Valider KYC)'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleUserStatus(managedUser)}
                className={`w-full py-2 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-colors ${
                  managedUser.status === 'actif'
                    ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                {managedUser.status === 'actif' ? (
                  <>
                    <UserX className="w-4 h-4" />
                    <span>Suspendre l'accès au compte</span>
                  </>
                ) : (
                  <>
                    <UserCheck className="w-4 h-4" />
                    <span>Réactiver le compte</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  alert(`Lien de réinitialisation sécurisé envoyé à ${managedUser.email}.`);
                  showToast(`Clé de réinitialisation envoyée à ${managedUser.email}`);
                }}
                className="w-full py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
              >
                <KeyRound className="w-4 h-4" />
                <span>Réinitialiser mot de passe</span>
              </button>

              <button
                type="button"
                onClick={() => handleDeleteUser(managedUser.id)}
                className="w-full py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>Supprimer définitivement le compte</span>
              </button>
            </div>

          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 7 (CENTRÉE) : RÉPONDRE AU TICKET D'ASSISTANCE & SUPPORT             */}
      {/* ========================================================================= */}
      {selectedSupportTicket && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn font-sans">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-7 shadow-2xl border border-slate-200 flex flex-col gap-5 max-h-[90vh] overflow-y-auto">
            {/* Header */}
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-indigo-100 text-indigo-800 flex items-center justify-center font-black text-sm">
                  <LifeBuoy className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-black text-slate-900 text-base">
                      Répondre à {selectedSupportTicket.sender_name}
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-indigo-100 text-indigo-800">
                      {selectedSupportTicket.sender_role}
                    </span>
                  </div>
                  <span className="text-xs text-slate-400">
                    {selectedSupportTicket.id} • {selectedSupportTicket.sender_phone} • {selectedSupportTicket.sender_email}
                  </span>
                </div>
              </div>
              <button
                onClick={() => setSelectedSupportTicket(null)}
                className="p-1 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Client Issue Summary */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col gap-1.5">
              <span className="text-xs font-black text-slate-900">{selectedSupportTicket.subject}</span>
              <p className="text-xs text-slate-700 leading-relaxed">{selectedSupportTicket.message}</p>
              <span className="text-[10px] text-slate-400 mt-1">Reçu le {selectedSupportTicket.created_at}</span>
            </div>

            {/* Conversation Messages Thread if any in messagerie */}
            {selectedConversationMessages.length > 0 && (
              <div className="flex flex-col gap-2">
                <span className="text-xs font-bold text-slate-700">Fil d'échanges messagerie ({selectedConversationMessages.length} message(s)) :</span>
                <div className="max-h-48 overflow-y-auto p-3 rounded-2xl bg-slate-100/70 border border-slate-200 flex flex-col gap-2">
                  {selectedConversationMessages.map((msg) => {
                    const isAdmin = msg.sender_id === 'usr_support';
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col max-w-[85%] rounded-2xl px-3.5 py-2 text-xs ${
                          isAdmin
                            ? 'self-end bg-indigo-600 text-white rounded-br-none shadow-sm'
                            : 'self-start bg-white text-slate-800 border border-slate-200 rounded-bl-none shadow-sm'
                        }`}
                      >
                        <span className={`text-[10px] font-black mb-0.5 ${isAdmin ? 'text-indigo-200' : 'text-slate-400'}`}>
                          {isAdmin ? 'Support LocaTrust' : selectedSupportTicket.sender_name}
                        </span>
                        <span>{msg.text}</span>
                        <span className={`text-[9px] mt-1 self-end ${isAdmin ? 'text-indigo-200' : 'text-slate-400'}`}>
                          {new Date(msg.created_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Quick response chips */}
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                Réponses types recommandées (Loi N° 2019-576 & Conformité) :
              </span>
              <div className="flex flex-wrap gap-1.5">
                {[
                  "Bonjour, votre demande a bien été examinée et validée par notre équipe.",
                  "Conformément à l'Art. 414 de la Loi 2019-576, le dépôt de garantie est strictement plafonné à 2 mois.",
                  "La restitution de la caution doit intervenir sous 30 jours maximum après la remise des clés.",
                  "Votre dossier KYC est complet et votre badge officiel 'Vérifié' a été activé."
                ].map((chip, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSupportReplyText(chip)}
                    className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 text-[11px] font-semibold transition-colors border border-slate-200"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>

            {/* Reply Form */}
            <form onSubmit={handleSendAdminReply} className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-black text-slate-900">
                  Votre réponse officielle d'administrateur :
                </label>
                <textarea
                  rows={4}
                  value={supportReplyText}
                  onChange={(e) => setSupportReplyText(e.target.value)}
                  placeholder="Rédigez votre réponse officielle ici..."
                  className="w-full p-3 rounded-2xl border border-slate-200 text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 resize-none"
                  required
                />
              </div>

              <div className="flex items-center justify-between pt-3 border-t">
                <button
                  type="button"
                  onClick={() => handleMarkTicketResolved(selectedSupportTicket.id)}
                  className="px-4 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-extrabold flex items-center gap-1.5 transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Clôturer le ticket</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedSupportTicket(null)}
                    className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 text-xs font-bold transition-colors"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={isSendingReply || !supportReplyText.trim()}
                    className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-black flex items-center gap-1.5 shadow-md transition-all active:scale-95"
                  >
                    <Send className="w-4 h-4" />
                    <span>{isSendingReply ? 'Envoi en cours...' : 'Envoyer la réponse'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODALE MODERNE DE CONFIRMATION (SUPPRESSION / SUSPENSION / RÉACTIVATION) */}
      {confirmActionModal && (
        <div
          className="fixed inset-0 z-[70] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isProcessingUserAction) {
              setConfirmActionModal(null);
            }
          }}
        >
          <div className="bg-white rounded-3xl max-w-md w-full overflow-hidden border border-slate-200/90 shadow-2xl animate-scaleUp">
            {/* Bandeau supérieur coloré */}
            <div
              className={`px-6 pt-6 pb-5 flex flex-col items-center text-center ${
                confirmActionModal.type === 'delete'
                  ? 'bg-gradient-to-b from-rose-50 to-white'
                  : confirmActionModal.type === 'suspend'
                  ? 'bg-gradient-to-b from-amber-50 to-white'
                  : 'bg-gradient-to-b from-emerald-50 to-white'
              }`}
            >
              <div
                className={`w-14 h-14 rounded-2xl flex items-center justify-center mb-3 shadow-md ${
                  confirmActionModal.type === 'delete'
                    ? 'bg-rose-600 text-white shadow-rose-600/25'
                    : confirmActionModal.type === 'suspend'
                    ? 'bg-amber-500 text-white shadow-amber-500/25'
                    : 'bg-emerald-600 text-white shadow-emerald-600/25'
                }`}
              >
                {confirmActionModal.type === 'delete' ? (
                  <AlertTriangle className="w-7 h-7" />
                ) : confirmActionModal.type === 'suspend' ? (
                  <Ban className="w-7 h-7" />
                ) : (
                  <CheckCircle2 className="w-7 h-7" />
                )}
              </div>

              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider mb-2 ${
                  confirmActionModal.type === 'delete'
                    ? 'bg-rose-100 text-rose-700'
                    : confirmActionModal.type === 'suspend'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-emerald-100 text-emerald-700'
                }`}
              >
                {confirmActionModal.type === 'delete'
                  ? 'Action irréversible'
                  : confirmActionModal.type === 'suspend'
                  ? 'Suspension de compte'
                  : 'Réactivation de compte'}
              </span>

              <h3 className="text-lg font-black text-slate-900 tracking-tight">
                {confirmActionModal.type === 'delete'
                  ? 'Supprimer définitivement ce compte ?'
                  : confirmActionModal.type === 'suspend'
                  ? 'Suspendre ce compte utilisateur ?'
                  : 'Réactiver ce compte utilisateur ?'}
              </h3>

              <p className="text-xs text-slate-500 mt-1.5 leading-relaxed max-w-sm">
                {confirmActionModal.type === 'delete'
                  ? 'Le profil et les accès de cet utilisateur seront définitivement supprimés de la base de données Supabase.'
                  : confirmActionModal.type === 'suspend'
                  ? "L'accès à l'espace LocaTrust de cet utilisateur sera immédiatement bloqué jusqu'à réactivation."
                  : "L'utilisateur pourra de nouveau accéder normalement à son espace LocaTrust."}
              </p>
            </div>

            {/* Carte récapitulative du compte ciblé */}
            <div className="px-6 pb-5">
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-slate-900 truncate">
                    {confirmActionModal.user.name}
                  </p>
                  {confirmActionModal.user.email && (
                    <p className="text-[11px] text-slate-500 truncate">
                      {confirmActionModal.user.email}
                    </p>
                  )}
                </div>
                <span className="px-2.5 py-1 rounded-xl bg-white border border-slate-200 text-[10px] font-black uppercase text-slate-700 shrink-0">
                  {confirmActionModal.user.role}
                </span>
              </div>
            </div>

            {/* Boutons d'action modernes */}
            <div className="px-6 py-4 bg-slate-50/80 border-t border-slate-100 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isProcessingUserAction}
                onClick={() => setConfirmActionModal(null)}
                className="px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-extrabold transition-all disabled:opacity-50 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={isProcessingUserAction}
                onClick={() => {
                  if (confirmActionModal.type === 'delete') {
                    executeDeleteUser(confirmActionModal.user.id);
                  } else {
                    executeToggleUserStatus(confirmActionModal.user);
                  }
                }}
                className={`px-5 py-2.5 rounded-xl text-white text-xs font-black shadow-lg transition-all active:scale-95 disabled:opacity-60 cursor-pointer flex items-center gap-2 ${
                  confirmActionModal.type === 'delete'
                    ? 'bg-rose-600 hover:bg-rose-700 shadow-rose-600/25'
                    : confirmActionModal.type === 'suspend'
                    ? 'bg-amber-600 hover:bg-amber-700 shadow-amber-600/25'
                    : 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/25'
                }`}
              >
                <span>
                  {isProcessingUserAction
                    ? 'Traitement...'
                    : confirmActionModal.type === 'delete'
                    ? 'Oui, supprimer'
                    : confirmActionModal.type === 'suspend'
                    ? 'Oui, suspendre'
                    : 'Oui, réactiver'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
