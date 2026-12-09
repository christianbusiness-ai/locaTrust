'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  Moon,
  Sun,
  MessageSquare,
  Bell,
  ChevronDown,
  ChevronRight,
  Menu,
  CheckCircle2,
  Calendar,
  CreditCard,
  FileText,
  ShieldCheck,
  Wrench,
  AlertTriangle,
  User,
  Settings,
  LifeBuoy,
  LogOut,
  X,
  LayoutDashboard,
  Building2,
  Users,
  Receipt,
  Eye,
  BarChart3,
  Download,
  Folder,
  Wallet,
  History,
  Briefcase,
  UserPlus,
  Heart,
  HelpCircle,
  Clock,
  Trash2
} from 'lucide-react';
import { User as UserType } from '@/types/database.types';
import { Logo } from '@/components/common/Logo';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/context/AuthContext';
import { isLoggingOutInProgress } from '@/src/lib/sessionSecurity';
import { useNavigate } from 'react-router-dom';
import {
  getUnreadMessagesCountForUser,
  markAllMessagesAsReadForUser,
  markMessagesAsRead,
  isValidUuid,
  isNotificationRead,
  mergeServerReadState,
  ensureCounterV2Migration,
  safeUpdateSupabaseNotificationRead,
  setActiveChatPartnerForUser
} from '@/lib/messagingStore';
import {
  deduplicateAndNormalizeNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead
} from '@/lib/waitingListNotifications';
import { runBackgroundRentScheduleAudit } from '@/lib/dateSystem';

interface NotificationItem {
  id: string;
  title: string;
  description: string;
  timestamp: string;
  category: 'demande' | 'visite' | 'paiement' | 'contrat' | 'caution' | 'maintenance' | 'abonnement';
  read: boolean;
  targetTab: string;
}



interface HeaderProps {
  currentUser: UserType;
  activeTab?: string;
  onSearch?: (term: string) => void;
  onOpenMessages?: () => void;
  onOpenNotifications?: () => void;
  onToggleSidebar?: () => void;
  onNavigateTab?: (tabId: string) => void;
  onOpenRegisterModal?: () => void;
  onExitToLanding?: () => void;
  showCreateAccountBtn?: boolean;
}

export function normalizeTab(rawTab?: string | null): string {
  if (!rawTab) return 'overview';
  const t = rawTab.trim().toLowerCase();
  if (['paiements', 'paiement', 'loyer', 'loyers', 'reglement', 'reglements'].includes(t)) return 'payments';
  if (['contrats', 'contrat', 'baux', 'bail'].includes(t)) return 'contracts';
  if (['candidatures', 'candidature', 'demandes', 'demande', 'requests', 'candidats'].includes(t)) return 'applications';
  if (['cautions', 'caution', 'garanties', 'garantie', 'sequestre'].includes(t)) return 'guarantees';
  if (['visites', 'visite'].includes(t)) return 'visits';
  if (['depenses', 'depense'].includes(t)) return 'expenses';
  if (['quittances', 'quittance', 'recus', 'recu'].includes(t)) return 'receipts';
  if (['profil', 'profile', 'compte', 'account'].includes(t)) return 'profile';
  if (['parametres', 'settings', 'config'].includes(t)) return 'settings';
  if (['messagerie', 'messages', 'chat', 'discussion', 'discussions'].includes(t)) return 'messages';
  if (['notifications', 'notifs', 'alertes'].includes(t)) return 'notifications';
  if (['maintenance', 'pannes', 'tickets', 'incidents'].includes(t)) return 'maintenance';
  if (['biens', 'properties', 'logements'].includes(t)) return 'properties';
  if (['locataires', 'tenants'].includes(t)) return 'tenants';
  if (['proprietaires', 'owners'].includes(t)) return 'owners';
  if (['abonnement', 'subscription'].includes(t)) return 'subscription';
  if (['support', 'aide', 'assistance'].includes(t)) return 'support';
  if (['feed', 'overview', 'dashboard', 'accueil'].includes(t)) return 'feed';
  return t;
}

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  activeTab,
  onSearch,
  onOpenMessages,
  onOpenNotifications,
  onToggleSidebar,
  onNavigateTab,
  onOpenRegisterModal,
  onExitToLanding,
  showCreateAccountBtn = false,
}) => {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  // Dark mode state
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);

  const isTenantDocumentToSignNotification = (n: any, role?: string) => {
    if (role !== 'locataire' || !n) return false;
    const type = String(n.type || n.category || '').toLowerCase();
    const title = String(n.title || '').toLowerCase();
    const desc = String(n.description || n.content || n.message || '').toLowerCase();
    const action = String(n.payload?.action || n.data?.action || '').toLowerCase();

    if (
      type === 'contrat' ||
      type === 'quittance' ||
      type === 'quittance_signature_requise' ||
      action === 'sign_contract' ||
      action === 'sign_receipt' ||
      title.includes('contrat de bail à signer') ||
      title.includes('reçu de paiement vous a été transmis') ||
      title.includes('quittance de loyer') ||
      ((title.includes('contrat') || title.includes('bail') || title.includes('reçu') || title.includes('quittance')) &&
        (title.includes('signer') || title.includes('signature') || desc.includes('signer') || desc.includes('signature')))
    ) {
      return true;
    }
    return false;
  };

  const [notifications, setNotifications] = useState<NotificationItem[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('locatrust_notifications');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            return parsed.filter((n: any) => !isTenantDocumentToSignNotification(n, currentUser?.role));
          }
        }
      } catch (e) {}
    }
    return [];
  });
  const [selectedNotification, setSelectedNotification] = useState<NotificationItem | null>(null);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState<number>(0);
  const [appCount, setAppCount] = useState<number>(0);
  const [contractCount, setContractCount] = useState<number>(0);

  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  // Close mobile drawer on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const [avatarUrl, setAvatarUrl] = useState(() => {
    const curr = currentUser.avatar_url;
    if (curr) return curr;
    if (typeof window !== 'undefined') {
      const stored = (currentUser.id && localStorage.getItem(`locatrust_user_avatar_${currentUser.id}`)) || localStorage.getItem('locatrust_user_avatar');
      if (stored) return stored;
    }
    return '';
  });

  useEffect(() => {
    if (currentUser?.avatar_url) {
      setAvatarUrl(currentUser.avatar_url);
    }
  }, [currentUser?.avatar_url]);

  useEffect(() => {
    const handleAvatarUpdated = (e: any) => {
      if (e.detail?.avatarUrl) {
        setAvatarUrl(e.detail.avatarUrl);
      }
    };
    window.addEventListener('locatrust:avatar_updated', handleAvatarUpdated);
    return () => window.removeEventListener('locatrust:avatar_updated', handleAvatarUpdated);
  }, []);

  const getInitials = (name?: string, email?: string): string => {
    if (name && name.trim()) {
      const parts = name.trim().split(/\s+/).filter(Boolean);
      if (parts.length >= 2) {
        return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
      }
      return parts[0].slice(0, 2).toUpperCase();
    }
    if (email && email.trim()) {
      return email.trim().slice(0, 2).toUpperCase();
    }
    return 'LT';
  };

  // Listen for unread messages dynamically
  useEffect(() => {
    const updateUnread = () => {
      try {
        const count = getUnreadMessagesCountForUser(currentUser);
        setUnreadMessagesCount(count);
      } catch (e) {
        setUnreadMessagesCount(0);
      }
    };

    updateUnread();
    window.addEventListener('locatrust:messages_updated', updateUnread);
    window.addEventListener('locatrust:messages-updated', updateUnread);
    return () => {
      window.removeEventListener('locatrust:messages_updated', updateUnread);
      window.removeEventListener('locatrust:messages-updated', updateUnread);
    };
  }, [currentUser?.id]);

  // Audit complet et silencieux du calendrier des loyers en arrière-plan (connecté à la base de données)
  useEffect(() => {
    let intervalId: any;
    try {
      runBackgroundRentScheduleAudit(currentUser?.id);
      intervalId = setInterval(() => {
        if (document.visibilityState === 'visible') {
          runBackgroundRentScheduleAudit(currentUser?.id);
        }
      }, 15 * 60 * 1000);
    } catch (e) {
      console.warn('Erreur audit calendrier arrière-plan:', e);
    }
    return () => {
      if (intervalId) clearInterval(intervalId);
    };
  }, [currentUser?.id]);

  // Synchronisation dynamique des compteurs de candidatures et de contrats
  useEffect(() => {
    const updateDynamicBadges = () => {
      try {
        const appsRaw = localStorage.getItem('locatrust_rental_applications');
        let countApps = 0;
        if (appsRaw) {
          const apps = JSON.parse(appsRaw);
          if (Array.isArray(apps)) {
            const validApps = apps.filter((a: any) => a.id !== 'app_kwame' && a.id !== 'app_moussa' && a.id !== 'app_awa' && a.id !== 'app_bamba');
            if (currentUser.role === 'locataire') {
              const myApps = validApps.filter((a: any) =>
                ((currentUser.email && a.tenant_email?.toLowerCase() === currentUser.email.toLowerCase()) ||
                 (currentUser.id && a.tenant_id === currentUser.id)) &&
                a.status !== 'refusee' &&
                a.status !== 'contrat_actif' &&
                a.status !== 'actif' &&
                a.status !== 'contrat_signe_locataire' &&
                a.status !== 'termine' &&
                a.status !== 'resilie' &&
                !Boolean(a.tenant_signed) &&
                !Boolean(a.contract_finalized) &&
                !Boolean(a.documents?.tenant_signed) &&
                !Boolean(a.documents?.contract_finalized)
              );
              // Deduplicate by property_id to guarantee one count per real property demanded (Points 14, 15, 16)
              const uniqueProperties = new Set(myApps.map((a: any) => a.property_id || a.id));
              countApps = uniqueProperties.size;
            } else {
              countApps = validApps.filter((a: any) =>
                a.status === 'en_attente' &&
                (!currentUser.id || a.owner_id === currentUser.id || a.agency_id === currentUser.id || a.property_owner_id === currentUser.id)
              ).length;
            }
          }
        }
        setAppCount(countApps);

        const contractsRaw = localStorage.getItem('locatrust_contracts');
        let countContracts = 0;
        if (contractsRaw) {
          const cnts = JSON.parse(contractsRaw);
          if (Array.isArray(cnts)) {
            if (currentUser.role === 'locataire') {
              countContracts = cnts.filter((c: any) =>
                (currentUser.email && (c.tenant?.email?.toLowerCase() === currentUser.email.toLowerCase() || c.tenant_email?.toLowerCase() === currentUser.email.toLowerCase())) ||
                (currentUser.id && (c.tenant_id === currentUser.id || c.tenant?.id === currentUser.id))
              ).length;
            } else {
              countContracts = cnts.filter((c: any) =>
                c.status === 'actif' &&
                (!currentUser.id || c.owner_id === currentUser.id || c.agency_id === currentUser.id || c.owner?.id === currentUser.id)
              ).length;
            }
          }
        }
        setContractCount(countContracts);
      } catch (e) {}
    };

    updateDynamicBadges();
    window.addEventListener('locatrust:applications-updated', updateDynamicBadges);
    window.addEventListener('locatrust:contracts-updated', updateDynamicBadges);
    return () => {
      window.removeEventListener('locatrust:applications-updated', updateDynamicBadges);
      window.removeEventListener('locatrust:contracts-updated', updateDynamicBadges);
    };
  }, [currentUser?.id, currentUser?.role, currentUser?.email]);

  // Initialize theme and avatar listener from localStorage
  useEffect(() => {
    const handleAvatarUpdated = (e: any) => {
      if (e.detail?.avatarUrl && !e.detail.avatarUrl.includes('images.unsplash.com')) {
        setAvatarUrl(e.detail.avatarUrl);
      }
    };
    window.addEventListener('locatrust:avatar_updated', handleAvatarUpdated);

    const savedTheme = localStorage.getItem('locatrust_theme');
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (savedTheme === 'dark' || (!savedTheme && prefersDark)) {
      setIsDarkMode(true);
      document.documentElement.classList.add('dark');
    } else {
      setIsDarkMode(false);
      document.documentElement.classList.remove('dark');
    }

    let isFetchingNotifs = false;
    let notifsDebounceTimer: any = null;

    const loadStoredNotifs = async () => {
      if (isLoggingOutInProgress() || isFetchingNotifs) return;
      isFetchingNotifs = true;
      try {
        const userId = currentUser.id || '';
        const userRole = currentUser.role || 'proprietaire';
        if (!userId || userId === 'guest') return;
        ensureCounterV2Migration(userId);

        let parsed: any[] = [];
        const raw = localStorage.getItem('locatrust_notifications');
        if (raw) {
          try {
            const arr = JSON.parse(raw);
            if (Array.isArray(arr)) parsed = arr;
          } catch {}
        }

        // Récupérer les notifications persistantes en base Supabase (Source unique de vérité)
        if (userId && isValidUuid(userId)) {
          try {
            const { data: dbNotifs } = await supabase
              .from('notifications')
              .select('*')
              .eq('user_id', userId)
              .order('created_at', { ascending: false })
              .limit(40);

            if (dbNotifs && Array.isArray(dbNotifs)) {
              const existingIds = new Set(parsed.map((n) => n.id));
              dbNotifs.forEach((dbN: any) => {
                const dbRead = Boolean(dbN.read || dbN.is_read);
                if (!existingIds.has(dbN.id)) {
                  const notifData = dbN.data || dbN.payload || {};
                  parsed.unshift({
                    id: dbN.id,
                    title: dbN.title,
                    description: dbN.description || dbN.content || dbN.message || dbN.title,
                    created_at: dbN.created_at,
                    timestamp: dbN.created_at ? new Date(dbN.created_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : 'Récent',
                    read: dbRead,
                    is_read: dbRead,
                    unread: !dbRead,
                    type: dbN.type,
                    category: dbN.category || dbN.type || notifData.category || 'general',
                    targetTab: dbN.target_tab || notifData.targetTab,
                    targetUserId: dbN.user_id,
                    data: notifData,
                    payload: notifData
                  });
                }
              });
            }
          } catch (dbErr) {
            console.warn('Erreur chargement notifications Supabase:', dbErr);
          }
        }

        if (parsed.length > 0) {
          // Filtrer les fausses notifications mock générées ou résiduelles + filtrage strict destinataire vs expéditeur
          const userEmail = (currentUser.email || '').toLowerCase();

          const isNotificationForMe = (n: any) => {
            if (!n) return false;
            if (isTenantDocumentToSignNotification(n, userRole)) return false;
            const id = String(n.id || '');
            if (id.startsWith('notif_1') || id.startsWith('notif_2') || id.startsWith('notif_3') || id.startsWith('notif_4') || id.startsWith('notif_5') || id.startsWith('notif_6') || id.startsWith('notif_t')) return false;
            if (id.includes('app_kwame') || id.includes('app_moussa') || id.includes('app_awa') || id.includes('app_bamba')) return false;
            if (n.description && (n.description.includes('Kwame Koffi') || n.description.includes('Moussa Touré'))) return false;

            // Règle absolue : L'expéditeur ne reçoit JAMAIS sa propre notification de message !
            if (n.senderUserId) {
              if (n.senderUserId === userId) return false;
              if (userRole === 'locataire' && n.senderUserId === 'usr_tenant') return false;
              if (userRole === 'proprietaire' && n.senderUserId === 'usr_owner') return false;
              if (userRole === 'agence' && n.senderUserId === 'usr_agency') return false;
            }

            // Si un destinataire ciblé est défini, vérifier la correspondance
            if (n.targetUserId) {
              const matchesMe =
                n.targetUserId === userId ||
                n.payload?.agencyId === userId ||
                n.payload?.ownerId === userId ||
                (userEmail && n.targetUserId.toLowerCase() === userEmail) ||
                (!userId && userRole === 'locataire' && n.targetUserId === 'usr_tenant') ||
                (!userId && userRole === 'proprietaire' && n.targetUserId === 'usr_owner') ||
                (!userId && userRole === 'agence' && (n.targetUserId === 'usr_agency' || n.targetUserId === 'usr_owner'));
              if (!matchesMe) return false;
            } else if (n.targetRole) {
              const matchesRole =
                n.targetRole === userRole ||
                (userRole === 'agence' && n.targetRole === 'proprietaire') ||
                (userRole === 'proprietaire' && n.targetRole === 'agence');
              if (!matchesRole) return false;
            }

            // Exclure les notifications techniques de synchronisation d'annulation
            if (n.content && String(n.content).startsWith('ANNULATION_PAIEMENT:')) return false;
            if (n.type === 'paiement_annule') return false;

            // Exclure les notifications relatives à des paiements supprimés
            try {
              const delList = JSON.parse(localStorage.getItem('locatrust_deleted_payments') || '[]');
              if (Array.isArray(delList) && delList.length > 0) {
                const desc = String(n.description || n.content || n.message || '');
                const title = String(n.title || '');
                const pId = n.payload?.payment_id || n.payload?.paymentId || n.data?.payment_id;
                for (const d of delList) {
                  if (d && (desc.includes(d) || title.includes(d) || pId === d)) return false;
                }
              }
            } catch {}

            return true;
          };

          const cleanedRaw = parsed.filter(isNotificationForMe).map((n: any) => {
            const title = n.title || '';
            const description = n.description || n.content || n.message || '';
            const read = isNotificationRead(n, userId);

            return {
              ...n,
              title,
              description,
              read,
              is_read: read,
              unread: !read
            };
          });
          const cleaned = deduplicateAndNormalizeNotifications(cleanedRaw, userId);
          setNotifications(cleaned);
          return;
        }
      } catch (e) {
        console.warn('Error reading notifications:', e);
      } finally {
        isFetchingNotifs = false;
      }
      setNotifications([]);
    };
    loadStoredNotifs();

    const handleNotifsUpdated = (e: any) => {
      if (e.detail?.notifications && Array.isArray(e.detail.notifications)) {
        const userRole = currentUser.role || 'proprietaire';
        const userId = currentUser.id || '';
        const userEmail = (currentUser.email || '').toLowerCase();

        const cleanedRaw = e.detail.notifications.filter((n: any) => {
          if (!n) return false;
          if (isTenantDocumentToSignNotification(n, userRole)) return false;
          const id = String(n.id || '');
          if (id.startsWith('notif_1') || id.startsWith('notif_2') || id.startsWith('notif_3') || id.startsWith('notif_4') || id.startsWith('notif_5') || id.startsWith('notif_6') || id.startsWith('notif_t')) return false;
          if (id.includes('app_kwame') || id.includes('app_moussa') || id.includes('app_awa') || id.includes('app_bamba')) return false;
          if (n.description && (n.description.includes('Kwame Koffi') || n.description.includes('Moussa Touré'))) return false;

          // Règle absolue : L'expéditeur ne reçoit JAMAIS sa propre notification
          if (n.senderUserId) {
            if (n.senderUserId === userId) return false;
            if (userRole === 'locataire' && n.senderUserId === 'usr_tenant') return false;
            if (userRole === 'proprietaire' && n.senderUserId === 'usr_owner') return false;
            if (userRole === 'agence' && n.senderUserId === 'usr_agency') return false;
          }

          // Si un destinataire ciblé est défini
          if (n.targetUserId) {
            const matchesMe =
              n.targetUserId === userId ||
              n.payload?.agencyId === userId ||
              n.payload?.ownerId === userId ||
              (userEmail && n.targetUserId.toLowerCase() === userEmail) ||
              (!userId && userRole === 'locataire' && n.targetUserId === 'usr_tenant') ||
              (!userId && userRole === 'proprietaire' && n.targetUserId === 'usr_owner') ||
              (!userId && userRole === 'agence' && (n.targetUserId === 'usr_agency' || n.targetUserId === 'usr_owner'));
            if (!matchesMe) return false;
          } else if (n.targetRole) {
            const matchesRole =
              n.targetRole === userRole ||
              (userRole === 'agence' && n.targetRole === 'proprietaire') ||
              (userRole === 'proprietaire' && n.targetRole === 'agence');
            if (!matchesRole) return false;
          }

          return true;
        }).map((n: any) => {
          const title = n.title || '';
          const description = n.description || n.content || n.message || '';
          const read = isNotificationRead(n, userId);

          return {
            ...n,
            title,
            description,
            read,
            is_read: read,
            unread: !read
          };
        });
        const cleaned = deduplicateAndNormalizeNotifications(cleanedRaw, userId);
        setNotifications(cleaned);
      } else {
        if (notifsDebounceTimer) clearTimeout(notifsDebounceTimer);
        notifsDebounceTimer = setTimeout(() => {
          loadStoredNotifs();
        }, 400);
      }
    };
    window.addEventListener('locatrust:notifications-updated', handleNotifsUpdated);

    return () => {
      if (notifsDebounceTimer) clearTimeout(notifsDebounceTimer);
      window.removeEventListener('locatrust:avatar_updated', handleAvatarUpdated);
      window.removeEventListener('locatrust:notifications-updated', handleNotifsUpdated);
    };
  }, [currentUser.id, currentUser.role]);

  const toggleDarkMode = () => {
    const nextMode = !isDarkMode;
    setIsDarkMode(nextMode);
    if (nextMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('locatrust_theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('locatrust_theme', 'light');
    }
  };

  // Close menus on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setShowNotifications(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setShowProfileMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Section 14 : Ne jamais conserver les notifications déjà consultées/traitées dans la cloche ni dans le compteur
  const unreadNotifications = notifications.filter((n) => !isNotificationRead(n, currentUser?.id));
  const unreadCount = unreadNotifications.length;

  const markAllAsRead = () => {
    markAllNotificationsAsRead(currentUser?.id);
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true, is_read: true, unread: false })));
  };

  const clearAllNotifications = () => {
    markAllNotificationsAsRead(currentUser?.id);
    setNotifications([]);
    try {
      localStorage.setItem('locatrust_notifications', JSON.stringify([]));
      window.dispatchEvent(new CustomEvent('locatrust:notifications-updated', { detail: { notifications: [] } }));
    } catch (e) {
      console.warn(e);
    }
    if (currentUser?.id && isValidUuid(currentUser.id)) {
      supabase.from('notifications').delete().eq('user_id', currentUser.id).then();
    }
  };

  const handleNotificationClick = (item: any) => {
    if (!item) return;
    try {
      setShowNotifications(false);
      markNotificationAsRead(item, currentUser?.id);
      setNotifications((prev) => prev.map((n) => (n.id === item.id ? { ...n, read: true, is_read: true, unread: false } : n)));

      const titleLower = String(item.title || '').toLowerCase();
      const catLower = String(item.category || '').toLowerCase();
      const typeLower = String(item.type || '').toLowerCase();
      const rawTargetTab = String(item.targetTab || item.data?.targetTab || item.payload?.targetTab || '').toLowerCase();

      // 0. Notification invitant à finaliser un contrat après signature locataire
      if (
        titleLower.includes('finaliser') ||
        titleLower.includes('a signé le contrat de bail') ||
        titleLower.includes('signature certifiée sur le contrat')
      ) {
        const targetAppId =
          item.payload?.applicationId ||
          item.data?.applicationId ||
          item.payload?.rental_request_id ||
          item.data?.rental_request_id ||
          item.payload?.id;

        if (targetAppId && typeof window !== 'undefined') {
          localStorage.setItem('locatrust_selected_application_id', String(targetAppId));
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent('locatrust:open_application', { detail: { applicationId: targetAppId } }));
          }, 100);
        }

        if (onNavigateTab) {
          onNavigateTab('applications');
        }
        return;
      }

      // 1. Signature de quittance requise
      if (item.type === 'quittance_signature_requise' || item.payload?.action === 'sign_receipt') {
        if (onNavigateTab) {
          onNavigateTab('payments');
        }
        setTimeout(() => {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('locatrust:open_sign_receipt', { detail: item.payload }));
          }
        }, 150);
        return;
      }

      // 2. Contrat de bail
      if (
        catLower === 'contrat' ||
        typeLower === 'contrat' ||
        rawTargetTab === 'contracts' ||
        rawTargetTab === 'contrats' ||
        titleLower.includes('contrat') ||
        titleLower.includes('bail') ||
        item.payload?.contract_id ||
        item.data?.contract_id ||
        item.payload?.contractNumber ||
        item.data?.contractNumber
      ) {
        const targetContractNumber =
          item.payload?.contractNumber ||
          item.data?.contractNumber ||
          item.payload?.contract_id ||
          item.data?.contract_id;

        if (targetContractNumber && typeof window !== 'undefined') {
          localStorage.setItem('locatrust_selected_contract_number', String(targetContractNumber));
          setTimeout(() => {
            window.dispatchEvent(
              new CustomEvent('locatrust:open_contract', {
                detail: {
                  contractNumber: targetContractNumber,
                  contractId: item.payload?.contract_id || item.data?.contract_id
                }
              })
            );
          }, 150);
        }

        if (onNavigateTab) {
          onNavigateTab('contracts');
        }
        return;
      }

      // 3. Demandes de visite
      if (
        catLower === 'visite' ||
        typeLower === 'visite' ||
        rawTargetTab === 'visits' ||
        rawTargetTab === 'visites' ||
        titleLower.includes('visite')
      ) {
        if (onNavigateTab) {
          onNavigateTab('visits');
        }
        return;
      }

      // 4. Candidatures & Demandes de location
      if (
        rawTargetTab === 'applications' ||
        rawTargetTab === 'demandes' ||
        rawTargetTab === 'candidatures' ||
        catLower === 'candidature' ||
        catLower === 'demande' ||
        typeLower === 'demande' ||
        typeLower === 'candidature' ||
        titleLower.includes('demande de location') ||
        titleLower.includes('candidature')
      ) {
        const targetAppId =
          item.payload?.applicationId ||
          item.data?.applicationId ||
          item.payload?.rental_request_id ||
          item.data?.rental_request_id ||
          item.payload?.id ||
          item.data?.id ||
          (item.link && item.link.includes('appId=') ? new URLSearchParams(item.link.split('?')[1]).get('appId') : null);

        if (targetAppId && typeof window !== 'undefined') {
          localStorage.setItem('locatrust_selected_application_id', targetAppId);
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent('locatrust:open_application', { detail: { applicationId: targetAppId } }));
          }, 150);
        }

        if (onNavigateTab) {
          onNavigateTab('applications');
        }
        return;
      }

      // 5. Messagerie instantanée
      if (
        rawTargetTab === 'messages' ||
        rawTargetTab === 'messagerie' ||
        typeLower === 'message' ||
        titleLower.includes('message')
      ) {
        const contactId = item.senderUserId || item.payload?.contactId || item.payload?.sender_id;
        if (contactId && typeof window !== 'undefined') {
          setActiveChatPartnerForUser(currentUser?.id, contactId);
          window.dispatchEvent(new CustomEvent('locatrust:open_chat', { detail: { contactId } }));
          markMessagesAsRead(contactId, currentUser?.id);
        }
        if (onNavigateTab) {
          onNavigateTab('messages');
        }
        return;
      }

      // 6. Paiement / Loyer / Avance épuisée
      if (
        catLower === 'paiement' ||
        typeLower === 'paiement' ||
        rawTargetTab === 'payments' ||
        rawTargetTab === 'paiements' ||
        rawTargetTab === 'loyers' ||
        titleLower.includes('loyer') ||
        titleLower.includes('avance') ||
        titleLower.includes('paiement') ||
        titleLower.includes('quittance')
      ) {
        if (onNavigateTab) {
          onNavigateTab('payments');
        }
        return;
      }

      // 7. Maintenance & Incidents
      if (
        catLower === 'maintenance' ||
        typeLower === 'maintenance' ||
        rawTargetTab === 'maintenance' ||
        rawTargetTab === 'pannes' ||
        titleLower.includes('maintenance') ||
        titleLower.includes('panne') ||
        titleLower.includes('incident') ||
        titleLower.includes('fuite') ||
        titleLower.includes('réparation') ||
        titleLower.includes('reparation') ||
        titleLower.includes('déduction') ||
        titleLower.includes('deduction')
      ) {
        const ticketId =
          item.payload?.ticketId ||
          item.payload?.ticket_id ||
          item.payload?.ticketNumber ||
          item.data?.ticketId ||
          item.data?.ticket_id ||
          item.ticket_id ||
          (item.description || '').match(/TCK-[A-Z0-9-]+/i)?.[0] ||
          (item.title || '').match(/TCK-[A-Z0-9-]+/i)?.[0];

        if (ticketId && typeof window !== 'undefined') {
          localStorage.setItem('locatrust_selected_maintenance_ticket', String(ticketId));
          window.dispatchEvent(new CustomEvent('locatrust:open_maintenance_ticket', { detail: { ticketId: String(ticketId) } }));
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent('locatrust:open_maintenance_ticket', { detail: { ticketId: String(ticketId) } }));
          }, 250);
        }
        if (onNavigateTab) {
          onNavigateTab('maintenance');
        }
        return;
      }

      // 8. Cautions & Séquestre
      if (
        catLower === 'caution' ||
        typeLower === 'caution' ||
        rawTargetTab === 'guarantees' ||
        rawTargetTab === 'cautions' ||
        titleLower.includes('caution') ||
        titleLower.includes('séquestre')
      ) {
        if (onNavigateTab) {
          onNavigateTab('guarantees');
        }
        return;
      }

      // 9. Dépenses & Interventions
      if (
        catLower === 'depense' ||
        catLower === 'expense' ||
        rawTargetTab === 'expenses' ||
        rawTargetTab === 'depenses' ||
        titleLower.includes('dépense') ||
        titleLower.includes('reparation')
      ) {
        if (onNavigateTab) {
          onNavigateTab('expenses');
        }
        return;
      }

      // 10. Abonnement SaaS
      if (
        catLower === 'abonnement' ||
        typeLower === 'abonnement' ||
        rawTargetTab === 'subscription' ||
        titleLower.includes('abonnement')
      ) {
        if (onNavigateTab) {
          onNavigateTab('subscription');
        }
        return;
      }

      // 11. Cible spécifique normalisée
      if (rawTargetTab && onNavigateTab) {
        onNavigateTab(normalizeTab(rawTargetTab));
        return;
      }

      // 12. Fallback modal descriptif si non reconnu
      setSelectedNotification(item);
    } catch (clickErr) {
      console.warn('Erreur navigation notification sécurisée:', clickErr);
    }
  };

  return (
    <header className="sticky top-0 z-30 w-full bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shadow-sm px-3 sm:px-4 lg:px-8 py-2 sm:py-2.5 transition-colors">
      <div className="max-w-[1600px] mx-auto flex items-center justify-between gap-2 sm:gap-4">
        
        {/* Mobile Hamburger Menu Toggle */}
        <button
          type="button"
          onClick={() => {
            setIsMobileMenuOpen(true);
            onToggleSidebar?.();
          }}
          aria-label="Ouvrir le menu principal de navigation"
          className="lg:hidden min-w-[38px] min-h-[38px] sm:min-w-[44px] sm:min-h-[44px] p-2 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-all active:scale-95 border border-slate-200 dark:border-slate-700 shadow-sm shrink-0"
        >
          <Menu className="w-5 h-5 sm:w-6 sm:h-6" />
        </button>

        {/* Left Section: LocaTrust Logo */}
        <div className="flex items-center gap-2 sm:gap-4 flex-1 min-w-0">
          <div className="shrink-0 flex items-center">
            <Logo size="sm" variant={isDarkMode ? 'dark' : 'light'} showSubtitle={false} />
          </div>
        </div>

        {/* Right Section: Action Controls & User Profile Badge */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 lg:gap-3 shrink-0">

          {/* Bouton unique "Créer un compte" - affiché uniquement si demandé (ex: landing) */}
          {showCreateAccountBtn && (
            <button
              type="button"
              id="header-create-account-btn"
              onClick={() => {
                if (onOpenRegisterModal) {
                  onOpenRegisterModal();
                } else if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('locatrust_open_register'));
                }
              }}
              className="px-2 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-black text-[11px] sm:text-xs flex items-center gap-1 sm:gap-1.5 shadow-md shadow-blue-500/20 transition-all hover:scale-[1.02] active:scale-95 shrink-0"
              title="Créer un nouveau compte LocaTrust"
            >
              <UserPlus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="hidden sm:inline">Créer un compte</span>
              <span className="sm:hidden text-[10px]">+ Compte</span>
            </button>
          )}

          {/* PWA Install Button */}
          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('locatrust:open_pwa_install'));
              }
            }}
            title="Installer l'application LocaTrust sur votre appareil pour y accéder sans navigateur"
            className="hidden sm:flex h-8 sm:h-9 px-2.5 rounded-full items-center gap-1.5 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-xs font-bold border border-blue-200 dark:border-blue-800 transition-colors shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span className="hidden md:inline">Installer l'app</span>
          </button>

          {/* Dark Mode Toggle */}
          <button
            type="button"
            onClick={toggleDarkMode}
            title={isDarkMode ? 'Passer en mode clair' : 'Passer en mode sombre'}
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors shrink-0"
          >
            {isDarkMode ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-slate-600" />
            )}
          </button>

          {/* Messages Button (Compteur temps réel façon WhatsApp) */}
          <button
            type="button"
            onClick={() => {
              setShowNotifications(false);
              setSelectedNotification(null);
              if (onOpenMessages) onOpenMessages();
              if (onNavigateTab) onNavigateTab('messages');
            }}
            className="relative w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors shrink-0"
            title="Messagerie"
          >
            <MessageSquare className="w-4 h-4" />
            {unreadMessagesCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-emerald-500 text-white text-[9px] font-black flex items-center justify-center border-2 border-white dark:border-slate-900 shadow-sm">
                {unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}
              </span>
            )}
          </button>

          {/* Notifications Button with Dropdown Panel */}
          <div className="relative" ref={notifRef}>
            <button
              type="button"
              onClick={() => {
                setShowNotifications(!showNotifications);
              }}
              className="relative w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors shrink-0"
              title="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-600 text-white text-[9px] font-black flex items-center justify-center border-2 border-white dark:border-slate-900 shadow-sm animate-pulse">
                  {unreadCount}
                </span>
              )}
            </button>

            {/* Notifications Dropdown Panel */}
            {showNotifications && (
              <div className="absolute right-0 mt-3 w-[calc(100vw-2rem)] sm:w-96 max-w-sm bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden z-50 animate-fadeIn">
                <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/50">
                  <div className="flex items-center gap-2">
                    <Bell className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <h3 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
                      Notifications LocaTrust
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    {unreadCount > 0 && (
                      <button
                        onClick={markAllAsRead}
                        className="text-[10px] font-extrabold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        Tout marquer comme lu
                      </button>
                    )}
                    {unreadNotifications.length > 0 && (
                      <button
                        onClick={clearAllNotifications}
                        className="text-[10px] font-extrabold text-rose-500 hover:text-rose-700 dark:hover:text-rose-400 hover:underline flex items-center gap-1 cursor-pointer"
                        title="Vider toutes les notifications"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Effacer tout</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {unreadNotifications.length === 0 ? (
                    <div className="p-8 text-center flex flex-col items-center justify-center gap-2">
                      <div className="w-10 h-10 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center">
                        <Bell className="w-5 h-5" />
                      </div>
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-300">Aucune notification non lue</p>
                      <span className="text-[11px] text-slate-400">Toutes vos alertes de baux, loyers et messages ont été consultées.</span>
                    </div>
                  ) : (
                    unreadNotifications.map((item: any) => (
                    <div
                      key={item.id}
                      onClick={() => handleNotificationClick(item)}
                      className="p-3.5 flex items-start gap-3 cursor-pointer transition-colors bg-blue-50/50 dark:bg-blue-950/20 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                    >
                      {item.senderAvatar ? (
                        <img
                          src={item.senderAvatar}
                          alt=""
                          className="w-8 h-8 rounded-full object-cover shrink-0 mt-0.5 ring-2 ring-blue-500/30"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-xl bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
                          {item.category === 'demande' && <FileText className="w-4 h-4" />}
                          {item.category === 'visite' && <Calendar className="w-4 h-4" />}
                          {item.category === 'paiement' && <CreditCard className="w-4 h-4" />}
                          {item.category === 'contrat' && <CheckCircle2 className="w-4 h-4" />}
                          {item.category === 'caution' && <ShieldCheck className="w-4 h-4" />}
                          {item.category === 'maintenance' && <Wrench className="w-4 h-4" />}
                          {item.category === 'abonnement' && <AlertTriangle className="w-4 h-4" />}
                          {!['demande', 'visite', 'paiement', 'contrat', 'caution', 'maintenance', 'abonnement'].includes(item.category) && <Bell className="w-4 h-4" />}
                        </div>
                      )}

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-black text-blue-900 dark:text-blue-300">
                            {item.title || ''}
                          </span>
                          <span className="text-[9px] text-slate-400 shrink-0 ml-2">{item.timestamp || item.time || 'Récent'}</span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                          {item.description || ''}
                        </p>
                      </div>
                    </div>
                  )))}
                </div>

                <div className="p-2.5 bg-slate-50 dark:bg-slate-800/50 border-t border-slate-100 dark:border-slate-800 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setShowNotifications(false);
                      onNavigateTab?.('notifications');
                    }}
                    className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Voir toutes les notifications &raquo;
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* User Profile Pill Header with Dropdown */}
          <div className="relative" ref={profileRef}>
            <div
              onClick={() => setShowProfileMenu(!showProfileMenu)}
              className="flex items-center gap-1.5 sm:gap-2.5 pl-2 sm:pl-3 border-l border-slate-200 dark:border-slate-800 cursor-pointer group shrink-0"
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={currentUser.full_name}
                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-full object-cover ring-2 ring-blue-600/30 group-hover:ring-blue-600 transition-all shrink-0"
                />
              ) : (
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-gradient-to-tr from-blue-600 to-indigo-600 text-white font-black text-xs flex items-center justify-center ring-2 ring-blue-600/30 group-hover:ring-blue-600 transition-all shrink-0 select-none shadow-sm">
                  {getInitials(currentUser.full_name, currentUser.email)}
                </div>
              )}
              <div className="hidden md:flex flex-col text-left">
                <span className="text-xs font-bold text-slate-900 dark:text-white leading-tight truncate max-w-[120px]">
                  {currentUser.full_name}
                </span>
                {currentUser.verification_status === 'verifie' ? (
                  <span className="text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400 capitalize truncate max-w-[140px] flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3 text-emerald-500 shrink-0" />
                    <span>
                      {currentUser.role === 'proprietaire'
                        ? 'Propriétaire Certifié'
                        : currentUser.role === 'agence'
                        ? 'Agence Agréée'
                        : currentUser.role === 'admin'
                        ? 'Administrateur'
                        : 'Locataire Certifié'}
                    </span>
                  </span>
                ) : (
                  <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 capitalize truncate max-w-[140px]">
                    {currentUser.role === 'proprietaire'
                      ? 'Propriétaire'
                      : currentUser.role === 'agence'
                      ? 'Agence Immobilière'
                      : currentUser.role === 'admin'
                      ? 'Administrateur'
                      : 'Locataire'}
                  </span>
                )}
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-600 transition-colors hidden md:block shrink-0" />
            </div>

            {/* Profile Dropdown Menu */}
            {showProfileMenu && (
              <div className="absolute right-0 mt-3 w-56 max-w-[calc(100vw-2rem)] bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 py-2 z-50 animate-fadeIn text-xs">
                <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800">
                  <span className="font-extrabold text-slate-900 dark:text-white block">{currentUser.full_name}</span>
                  <span className="text-[10px] text-slate-400">{currentUser.email || ''}</span>
                </div>

                {currentUser.role === 'locataire' ? (
                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => {
                        setShowProfileMenu(false);
                        if (onNavigateTab) {
                          onNavigateTab('profile');
                        } else {
                          window.location.href = '/profile';
                        }
                      }}
                      className="w-full px-4 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold flex items-center gap-2.5 text-blue-600 dark:text-blue-400"
                    >
                      <User className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <span>Mon Profil & Dossier KYC</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowProfileMenu(false);
                        onNavigateTab?.('notifications');
                      }}
                      className="w-full px-4 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium flex items-center gap-2.5"
                    >
                      <Bell className="w-4 h-4 text-slate-500" />
                      <span>Mes Notifications</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowProfileMenu(false);
                        onNavigateTab?.('settings');
                      }}
                      className="w-full px-4 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium flex items-center gap-2.5"
                    >
                      <Settings className="w-4 h-4 text-slate-500" />
                      <span>Paramètres</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowProfileMenu(false);
                        onNavigateTab?.('support');
                      }}
                      className="w-full px-4 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium flex items-center gap-2.5"
                    >
                      <HelpCircle className="w-4 h-4 text-emerald-600" />
                      <span>Aide & Support</span>
                    </button>
                  </div>
                ) : currentUser.role === 'admin' ? (
                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => {
                        setShowProfileMenu(false);
                        onNavigateTab?.('supervision');
                      }}
                      className="w-full px-4 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold flex items-center gap-2.5 text-blue-600 dark:text-blue-400"
                    >
                      <LayoutDashboard className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <span>Console d'Administration</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowProfileMenu(false);
                        onNavigateTab?.('verifications');
                      }}
                      className="w-full px-4 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium flex items-center gap-2.5"
                    >
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      <span>Queue CNI & RCCM</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowProfileMenu(false);
                        onNavigateTab?.('users');
                      }}
                      className="w-full px-4 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium flex items-center gap-2.5"
                    >
                      <Users className="w-4 h-4 text-slate-500" />
                      <span>Gestion Utilisateurs</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowProfileMenu(false);
                        onNavigateTab?.('subscriptions');
                      }}
                      className="w-full px-4 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium flex items-center gap-2.5"
                    >
                      <CreditCard className="w-4 h-4 text-amber-600" />
                      <span>Gestion Abonnements</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowProfileMenu(false);
                        onNavigateTab?.('support');
                      }}
                      className="w-full px-4 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium flex items-center gap-2.5"
                    >
                      <LifeBuoy className="w-4 h-4 text-purple-600" />
                      <span>Support & Assistance Clients</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowProfileMenu(false);
                        onNavigateTab?.('settings');
                      }}
                      className="w-full px-4 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium flex items-center gap-2.5"
                    >
                      <Settings className="w-4 h-4 text-slate-500" />
                      <span>Paramètres Système</span>
                    </button>
                  </div>
                ) : (
                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => {
                        setShowProfileMenu(false);
                        if (onNavigateTab) {
                          onNavigateTab('profile');
                        } else {
                          window.location.href = '/profile';
                        }
                      }}
                      className="w-full px-4 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold flex items-center gap-2.5 text-blue-600 dark:text-blue-400"
                    >
                      <User className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <span>Mon Profil & Pièces d'identité</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowProfileMenu(false);
                        onNavigateTab?.('settings');
                      }}
                      className="w-full px-4 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium flex items-center gap-2.5"
                    >
                      <Settings className="w-4 h-4 text-slate-500" />
                      <span>Paramètres du compte</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowProfileMenu(false);
                        onNavigateTab?.('subscription');
                      }}
                      className="w-full px-4 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium flex items-center gap-2.5"
                    >
                      <CreditCard className="w-4 h-4 text-slate-500" />
                      <span>Mon Abonnement SaaS</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowProfileMenu(false);
                        onNavigateTab?.('bank_accounts');
                      }}
                      className="w-full px-4 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium flex items-center gap-2.5"
                    >
                      <ShieldCheck className="w-4 h-4 text-slate-500" />
                      <span>Compte de paiement</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowProfileMenu(false);
                        onNavigateTab?.('support');
                      }}
                      className="w-full px-4 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium flex items-center gap-2.5"
                    >
                      <HelpCircle className="w-4 h-4 text-emerald-600" />
                      <span>Aide & Support</span>
                    </button>
                  </div>
                )}

                <div className="border-t border-slate-100 dark:border-slate-800 pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      setShowProfileMenu(false);
                      if (onExitToLanding) {
                        await onExitToLanding();
                      } else {
                        try {
                          await signOut();
                        } catch (e) {
                          console.warn('SignOut error:', e);
                        }
                        navigate('/login', { replace: true });
                      }
                    }}
                    className="w-full px-4 py-2 text-left text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-bold flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 text-rose-600" />
                    <span>Déconnexion</span>
                  </button>
                </div>
              </div>
            )}
          </div>

        </div>

      </div>

      {/* Expandable Mobile Search Bar (shows when toggled on mobile) */}
      {isMobileSearchOpen && (
        <div className="max-w-[1600px] mx-auto mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 md:hidden animate-fadeIn">
          <div className="relative w-full">
            <input
              type="text"
              autoFocus
              placeholder="Rechercher locataire, bien, contrat, référence..."
              onChange={(e) => onSearch?.(e.target.value)}
              className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 pl-9 pr-9 text-xs font-semibold text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
            />
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <button
              type="button"
              onClick={() => setIsMobileSearchOpen(false)}
              className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Modal Détail de la notification */}
      {selectedNotification && (
        <div 
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setSelectedNotification(null)}
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800 animate-scaleUp text-slate-900 dark:text-white"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-400 flex items-center justify-center font-bold">
                  {selectedNotification.category === 'demande' && <FileText className="w-5 h-5" />}
                  {selectedNotification.category === 'visite' && <Calendar className="w-5 h-5" />}
                  {selectedNotification.category === 'paiement' && <CreditCard className="w-5 h-5" />}
                  {selectedNotification.category === 'contrat' && <CheckCircle2 className="w-5 h-5" />}
                  {selectedNotification.category === 'caution' && <ShieldCheck className="w-5 h-5" />}
                  {selectedNotification.category === 'maintenance' && <Wrench className="w-5 h-5" />}
                  {selectedNotification.category === 'abonnement' && <AlertTriangle className="w-5 h-5" />}
                  {!['demande', 'visite', 'paiement', 'contrat', 'caution', 'maintenance', 'abonnement'].includes(selectedNotification.category) && <Bell className="w-5 h-5" />}
                </div>
                <div>
                  <h3 className="text-sm font-black tracking-tight">{selectedNotification.title}</h3>
                  <span className="text-[11px] text-slate-400">{selectedNotification.timestamp}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNotification(null)}
                className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="py-4 flex flex-col gap-2">
              <span className="text-[11px] font-black uppercase text-slate-400 tracking-wider">
                Message intégral
              </span>
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm leading-relaxed font-semibold text-slate-800 dark:text-slate-100">
                {selectedNotification.description}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setSelectedNotification(null)}
                className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold hover:bg-slate-200 dark:hover:bg-slate-700 transition-all cursor-pointer"
              >
                Fermer
              </button>
              <button
                type="button"
                onClick={() => {
                  const isTenant = currentUser?.role === 'locataire';
                  let target = selectedNotification.targetTab;
                  if (!target) {
                    if (selectedNotification.category === 'caution') target = 'guarantees';
                    else if (selectedNotification.category === 'paiement') target = 'payments';
                    else if (selectedNotification.category === 'contrat') target = 'contracts';
                    else if (selectedNotification.category === 'maintenance') target = 'maintenance';
                    else if (selectedNotification.category === 'depense') target = 'expenses';
                    else if (selectedNotification.category === 'demande') target = 'applications';
                    else if (selectedNotification.category === 'visite') target = 'visits';
                    else target = isTenant ? 'feed' : 'overview';
                  }
                  const finalTarget = normalizeTab(target);
                  setSelectedNotification(null);
                  if (onNavigateTab) onNavigateTab(finalTarget);
                }}
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-md flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <span>
                  {selectedNotification.category === 'demande' && 'Consulter le dossier candidat'}
                  {selectedNotification.category === 'visite' && 'Voir la demande de visite'}
                  {selectedNotification.category === 'paiement' && (currentUser?.role === 'locataire' ? 'Accéder à mes loyers' : 'Vérifier le paiement')}
                  {selectedNotification.category === 'contrat' && 'Consulter le contrat'}
                  {selectedNotification.category === 'caution' && (currentUser?.role === 'locataire' ? 'Consulter ma caution' : 'Consulter les cautions')}
                  {selectedNotification.category === 'maintenance' && 'Ouvrir le ticket'}
                  {selectedNotification.category === 'abonnement' && 'Voir mon abonnement'}
                  {!['demande', 'visite', 'paiement', 'contrat', 'caution', 'maintenance', 'abonnement'].includes(selectedNotification.category) && 'Accéder à la section'}
                </span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
      {/* MOBILE DRAWER NAVIGATION */}
      {isMobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden animate-fadeIn" role="dialog" aria-modal="true">
          {/* Backdrop with click to close */}
          <div
            className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm transition-opacity"
            onClick={() => setIsMobileMenuOpen(false)}
          />

          {/* Slide-out drawer panel */}
          <div className="relative w-[85vw] max-w-sm bg-[#0B192C] text-slate-200 h-full flex flex-col shadow-2xl z-10 border-r border-slate-800">
            {/* Drawer Header */}
            <div className="p-4 border-b border-slate-800/80 flex items-center justify-between">
              <Logo size="sm" variant="dark" showSubtitle={true} />
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen(false)}
                aria-label="Fermer le menu"
                className="min-w-[44px] min-h-[44px] p-2.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/80 flex items-center justify-center transition-colors"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            {/* User profile card */}
            <div className="p-3.5 mx-3 mt-3 rounded-xl bg-slate-900/90 border border-slate-800 flex items-center gap-3">
              <img
                src={avatarUrl}
                alt={currentUser.full_name || (currentUser as any).name || currentUser.email}
                className={`w-10 h-10 rounded-full object-cover border-2 shrink-0 ${
                  currentUser.verification_status === 'verifie' ? 'border-emerald-500' : 'border-amber-500'
                }`}
              />
              <div className="overflow-hidden">
                <span className="text-xs font-bold text-white block truncate">{currentUser.full_name || (currentUser as any).name || currentUser.email}</span>
                <span className={`text-[11px] font-semibold capitalize flex items-center gap-1 ${
                  currentUser.verification_status === 'verifie' ? 'text-emerald-400' : 'text-amber-400'
                }`}>
                  {currentUser.verification_status === 'verifie' ? (
                    <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                  ) : (
                    <Clock className="w-3 h-3 text-amber-400 shrink-0" />
                  )}
                  <span className="truncate">
                    {currentUser.role === 'agence'
                      ? (currentUser.verification_status === 'verifie' ? 'Agence Agréée' : 'Agence (En attente)')
                      : currentUser.role === 'proprietaire'
                      ? (currentUser.verification_status === 'verifie' ? 'Propriétaire Certifié' : 'Propriétaire (En attente)')
                      : currentUser.role === 'admin'
                      ? 'Administrateur'
                      : (currentUser.verification_status === 'verifie' ? 'Locataire Certifié' : 'Locataire (En attente)')}
                  </span>
                </span>
              </div>
            </div>

            {/* Navigation links */}
            <div className="flex-1 overflow-y-auto px-3 py-4 space-y-4">
              
              {/* CAS 1: LOCATAIRE (Fidèle à 100% au mobile - AUCUN rapport, AUCUN export, AUCUN bien immo, AUCUN dashboard) */}
              {currentUser.role === 'locataire' ? (
                <div className="flex flex-col gap-1">
                  <span className="px-3 text-[10px] font-black uppercase tracking-wider text-blue-400">
                    Espace Locataire
                  </span>

                  {[
                    { id: 'feed', name: "Fil d'actualité", icon: LayoutDashboard },
                    { id: 'search', name: 'Rechercher un logement', icon: Search },
                    { id: 'favorites', name: 'Mes Favoris', icon: Heart },
                    { id: 'applications', name: 'Mes Demandes', icon: Eye, badge: appCount > 0 ? appCount : undefined },
                    { id: 'messages', name: 'Messagerie', icon: MessageSquare, badge: unreadMessagesCount > 0 ? unreadMessagesCount : undefined },
                    { id: 'visits', name: 'Mes Visites', icon: Calendar },
                    { id: 'contracts', name: 'Mon Contrat de bail', icon: FileText, badge: contractCount > 0 ? contractCount : undefined },
                    { id: 'payments', name: 'Paiements & Loyers', icon: CreditCard },
                    { id: 'receipts', name: 'Mes Quittances & Reçus', icon: Receipt },
                    { id: 'guarantees', name: 'Séquestre Caution', icon: ShieldCheck },
                    { id: 'maintenance', name: 'Maintenance & Pannes', icon: Wrench },
                    { id: 'notifications', name: 'Notifications', icon: Bell },
                    { id: 'profile', name: 'Mon Compte & Profil', icon: User },
                    { id: 'settings', name: 'Paramètres', icon: Settings },
                    { id: 'support', name: 'Aide & Support', icon: HelpCircle },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setIsMobileMenuOpen(false);
                          onNavigateTab?.(item.id);
                        }}
                        className="w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center justify-between text-slate-300 hover:bg-blue-600/20 hover:text-white active:bg-blue-600 transition-all"
                      >
                        <div className="flex items-center gap-3">
                          <Icon className="w-4 h-4 text-blue-400 shrink-0" />
                          <span>{item.name}</span>
                        </div>
                        {item.badge && (
                          <span className="px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 text-[10px] font-black">
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : currentUser.role === 'admin' ? (
                /* CAS 2: ADMIN */
                <div className="flex flex-col gap-1">
                  <span className="px-3 text-[10px] font-black uppercase tracking-wider text-purple-400">
                    Administration Système
                  </span>
                  {[
                    { id: 'supervision', name: 'Supervision globale', icon: BarChart3 },
                    { id: 'users', name: 'Gestion utilisateurs', icon: Users },
                    { id: 'subscriptions', name: 'Gestion abonnements', icon: CreditCard },
                    { id: 'verifications', name: 'Queue CNI & RCCM', icon: FileText },
                    { id: 'disputes', name: 'Litiges & Fraude', icon: ShieldCheck },
                    { id: 'settings', name: 'Paramètres système', icon: Settings },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setIsMobileMenuOpen(false);
                          onNavigateTab?.(item.id);
                        }}
                        className="w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center justify-between text-slate-300 hover:bg-purple-600/20 hover:text-white active:bg-purple-600 transition-all"
                      >
                        <div className="flex items-center gap-3">
                          <Icon className="w-4 h-4 text-purple-400 shrink-0" />
                          <span>{item.name}</span>
                        </div>
                        {(item as any).badge && (
                          <span className="px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 text-[10px] font-black">
                            {(item as any).badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                /* CAS 3: PROPRIETAIRE & AGENCE */
                <>
                  <div className="flex flex-col gap-1">
                    <span className="px-3 text-[10px] font-black uppercase tracking-wider text-slate-400">
                      {currentUser.role === 'agence' ? 'Gestion Agence' : 'Tableau de bord'}
                    </span>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        onNavigateTab?.('overview');
                      }}
                      className="w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center gap-3 text-slate-300 hover:bg-blue-600/20 hover:text-white active:bg-blue-600 transition-all"
                    >
                      <LayoutDashboard className="w-4 h-4 text-blue-400 shrink-0" />
                      <span>Tableau de bord</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        onNavigateTab?.('properties');
                      }}
                      className="w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center gap-3 text-slate-300 hover:bg-blue-600/20 hover:text-white active:bg-blue-600 transition-all"
                    >
                      <Building2 className="w-4 h-4 text-blue-400 shrink-0" />
                      <span>{currentUser.role === 'agence' ? 'Parc Immobilier' : 'Biens immobiliers'}</span>
                    </button>

                    {currentUser.role === 'agence' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setIsMobileMenuOpen(false);
                            onNavigateTab?.('owners');
                          }}
                          className="w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center gap-3 text-slate-300 hover:bg-blue-600/20 hover:text-white active:bg-blue-600 transition-all"
                        >
                          <UserPlus className="w-4 h-4 text-blue-400 shrink-0" />
                          <span>Bailleurs Mandants</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsMobileMenuOpen(false);
                            onNavigateTab?.('team');
                          }}
                          className="w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center gap-3 text-slate-300 hover:bg-blue-600/20 hover:text-white active:bg-blue-600 transition-all"
                        >
                          <Briefcase className="w-4 h-4 text-blue-400 shrink-0" />
                          <span>Équipe Agence</span>
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        onNavigateTab?.('tenants');
                      }}
                      className="w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center gap-3 text-slate-300 hover:bg-blue-600/20 hover:text-white active:bg-blue-600 transition-all"
                    >
                      <Users className="w-4 h-4 text-blue-400 shrink-0" />
                      <span>Locataires</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        onNavigateTab?.('applications');
                      }}
                      className="w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center justify-between text-slate-300 hover:bg-blue-600/20 hover:text-white active:bg-blue-600 transition-all"
                    >
                      <div className="flex items-center gap-3">
                        <Eye className="w-4 h-4 text-blue-400 shrink-0" />
                        <span>Demandes de location</span>
                      </div>
                      {appCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 text-[10px] font-black">
                          {appCount}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        onNavigateTab?.('contracts');
                      }}
                      className="w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center justify-between text-slate-300 hover:bg-blue-600/20 hover:text-white active:bg-blue-600 transition-all"
                    >
                      <div className="flex items-center gap-3">
                        <FileText className="w-4 h-4 text-blue-400 shrink-0" />
                        <span>Contrats de bail</span>
                      </div>
                      {contractCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 text-[10px] font-black">
                          {contractCount}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        onNavigateTab?.('payments');
                      }}
                      className="w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center gap-3 text-slate-300 hover:bg-blue-600/20 hover:text-white active:bg-blue-600 transition-all"
                    >
                      <CreditCard className="w-4 h-4 text-blue-400 shrink-0" />
                      <span>Paiements & Loyers</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        onNavigateTab?.('guarantees');
                      }}
                      className="w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center gap-3 text-slate-300 hover:bg-blue-600/20 hover:text-white active:bg-blue-600 transition-all"
                    >
                      <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" />
                      <span>Gestion des Cautions</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        onNavigateTab?.('messages');
                      }}
                      className="w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center justify-between text-slate-300 hover:bg-blue-600/20 hover:text-white active:bg-blue-600 transition-all"
                    >
                      <div className="flex items-center gap-3">
                        <MessageSquare className="w-4 h-4 text-blue-400 shrink-0" />
                        <span>Messagerie & Appels</span>
                      </div>
                      {unreadMessagesCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-black">
                          {unreadMessagesCount}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        onNavigateTab?.('receipts');
                      }}
                      className="w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center gap-3 text-slate-300 hover:bg-blue-600/20 hover:text-white active:bg-blue-600 transition-all"
                    >
                      <Receipt className="w-4 h-4 text-blue-400 shrink-0" />
                      <span>Reçus & Quittances</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        onNavigateTab?.('documents');
                      }}
                      className="w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center gap-3 text-slate-300 hover:bg-blue-600/20 hover:text-white active:bg-blue-600 transition-all"
                    >
                      <Folder className="w-4 h-4 text-blue-400 shrink-0" />
                      <span>Documents & Pièces</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        onNavigateTab?.('maintenance');
                      }}
                      className="w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center gap-3 text-slate-300 hover:bg-blue-600/20 hover:text-white active:bg-blue-600 transition-all"
                    >
                      <Wrench className="w-4 h-4 text-blue-400 shrink-0" />
                      <span>Maintenance</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        onNavigateTab?.('bank_accounts');
                      }}
                      className="w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center gap-3 text-slate-300 hover:bg-blue-600/20 hover:text-white active:bg-blue-600 transition-all"
                    >
                      <Wallet className="w-4 h-4 text-blue-400 shrink-0" />
                      <span>Comptes de paiement</span>
                    </button>
                  </div>

                  {/* Section 2: Rapports & Exports */}
                  <div className="flex flex-col gap-1 pt-2 border-t border-slate-800">
                    <span className="px-3 text-[10px] font-black uppercase tracking-wider text-slate-400">
                      Rapports & Comptabilité
                    </span>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        onNavigateTab?.('stats');
                      }}
                      className="w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center gap-3 text-slate-300 hover:bg-blue-600/20 hover:text-white active:bg-blue-600 transition-all"
                    >
                      <BarChart3 className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>Rapports & Statistiques</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        onNavigateTab?.('exports');
                      }}
                      className="w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center gap-3 text-slate-300 hover:bg-blue-600/20 hover:text-white active:bg-blue-600 transition-all"
                    >
                      <Download className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>Exports comptables</span>
                    </button>
                  </div>

                  {/* Section 3: Configuration */}
                  <div className="flex flex-col gap-1 pt-2 border-t border-slate-800">
                    <span className="px-3 text-[10px] font-black uppercase tracking-wider text-slate-400">
                      Configuration
                    </span>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        onNavigateTab?.('subscription');
                      }}
                      className="w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center gap-3 text-slate-300 hover:bg-blue-600/20 hover:text-white active:bg-blue-600 transition-all"
                    >
                      <CreditCard className="w-4 h-4 text-purple-400 shrink-0" />
                      <span>Abonnement SaaS</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        onNavigateTab?.('settings');
                      }}
                      className="w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left text-xs font-bold flex items-center gap-3 text-slate-300 hover:bg-blue-600/20 hover:text-white active:bg-blue-600 transition-all"
                    >
                      <Settings className="w-4 h-4 text-slate-400 shrink-0" />
                      <span>Paramètres</span>
                    </button>
                  </div>
                </>
              )}

            </div>

            {/* Drawer Footer */}
            <div className="p-3 border-t border-slate-800/80 bg-slate-950/60 flex items-center justify-between text-[11px] text-slate-400">
              <span className="font-semibold">LocaTrust v2.4</span>
              <span>Plateforme certifiée</span>
            </div>
          </div>
        </div>
      )}
    </header>
  );
};
