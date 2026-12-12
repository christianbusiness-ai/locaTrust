'use client';

import { generateOfficialReceiptPDF, OfficialReceiptData } from '@/lib/payments/officialReceiptPdfGenerator';
import { triggerCelebration } from '@/lib/celebration';
import { supabase } from '@/src/lib/supabase';
import { triggerOneSignalPush } from '@/lib/oneSignalService';
import { broadcastLiveEvent } from '@/lib/supabaseRealtime';
import { getDefaultRealisticAvatar } from '@/lib/avatarHelper';
import { formatFCFA } from '@/lib/utils';

export interface ChatQuittanceAttachment {
  receiptNumber: string;
  contractNumber: string;
  propertyTitle: string;
  propertyAddress: string;
  amount: number;
  periodCovered: string;
  paymentDate: string;
  paymentMethod: string;
  transactionReference: string;
  ownerName: string;
  tenantName: string;
  ownerSignatureUrl?: string | null;
  tenantSignatureUrl?: string | null;
  receiptType?: 'loyer' | 'caution';
  depositId?: string;
  durationMonths?: number;
  leaseStartDate?: string;
  leaseEndDate?: string;
  propertyReference?: string;
  propertyType?: string;
  ownerCni?: string;
  ownerPhone?: string;
  tenantCni?: string;
  tenantPhone?: string;
  deductionAmount?: number;
  deductionReason?: string;
  contractMonthlyRent?: number;
}

export interface ChatContractAttachment {
  contractNumber: string;
  propertyTitle: string;
  propertyAddress: string;
  rentAmount: number;
  cautionAmount: number;
  durationMonths: number;
  startDate: string;
  ownerName: string;
  tenantName: string;
  ownerSigned: boolean;
  tenantSigned: boolean;
  ownerSignatureUrl?: string | null;
  tenantSignatureUrl?: string | null;
  surface?: number;
  rooms?: number;
  bedrooms?: number;
  bathrooms?: number;
  equipments?: string[];
  amenities?: string[];
  propertyDescription?: string;
  leaseType?: 'habitation' | 'professionnel';
  usageDestination?: 'habitation' | 'professionnel';
  authorizedActivity?: string;
}

export interface ChatAttachment {
  type: 'image' | 'document' | 'audio';
  url: string;
  name?: string;
  size?: string;
  duration?: number;
}

export interface ChatRestitutionAttachment {
  receiptNumber: string;
  contractNumber: string;
  propertyTitle: string;
  propertyAddress: string;
  initialCautionAmount: number;
  amountRestituted: number;
  deductionAmount: number;
  deductionReason?: string;
  restitutionDate: string;
  restitutionMethod: string;
  ownerName: string;
  tenantName: string;
  operationType: 'RESTITUTION_CAUTION' | 'IMPUTATION_LOYERS';
}

export interface ChatDeclarationAttachment {
  type: 'caution' | 'loyer';
  declarationId: string;
  contractNumber: string;
  propertyTitle: string;
  amount: number;
  paymentMethod: string;
  reference: string;
  date: string;
  tenantName: string;
  tenantId: string;
  ownerId: string;
  proofUrl?: string;
  status: 'en_attente' | 'valide' | 'rejete';
  month?: string;
}

export interface ChatMessage {
  id: string;
  sender_id: string;
  receiver_id: string;
  text: string;
  media_url?: string;
  created_at: string;
  quittance?: ChatQuittanceAttachment;
  contract?: ChatContractAttachment;
  restitution?: ChatRestitutionAttachment;
  declaration?: ChatDeclarationAttachment;
  reminderContractNumber?: string;
  attachment?: ChatAttachment;
  status?: 'sent' | 'delivered' | 'read';
  is_read?: boolean;
  read?: boolean;
  read_at?: string | null;
}

export interface ChatContact {
  id: string;
  name: string;
  phone: string;
  role: string;
  propertyTitle: string;
  avatar: string;
  online: boolean;
  lastSeen?: string;
  unreadCount?: number;
}

export const OWNER_CHAT_CONTACTS: ChatContact[] = [];

export const TENANT_CHAT_CONTACTS: ChatContact[] = [];

export const AGENCY_CHAT_CONTACTS: ChatContact[] = [];

export const CHAT_CONTACTS: ChatContact[] = [];

export const DEFAULT_MESSAGES: ChatMessage[] = [];

const STORAGE_KEY = 'locatrust_chat_messages_v4';
const CONTACTS_MAP_PREFIX = 'locatrust_contacts_v4_';
const ACTIVE_CHAT_CONTACT_PREFIX = 'locatrust_active_chat_contact_';
const ACTIVE_USER_ID_KEY = 'locatrust_active_user_id';
const RECEIPTS_STORAGE_KEY = 'locatrust_tenant_receipts_v2';
const READ_MSG_IDS_KEY = 'locatrust_read_msg_ids_v2';
const READ_NOTIF_IDS_KEY = 'locatrust_read_notif_ids_v2';
const CONV_READ_AT_PREFIX = 'locatrust_conv_read_at_v2_';
const COUNTER_V2_MIGRATION_PREFIX = 'locatrust_counter_v2_clean_';

let currentActiveMessagingUserId: string | null = null;

export function setActiveMessagingUser(userId?: string | null) {
  currentActiveMessagingUserId = userId ? String(userId).trim() : null;
  if (typeof window === 'undefined') return;
  try {
    if (currentActiveMessagingUserId) {
      localStorage.setItem(ACTIVE_USER_ID_KEY, currentActiveMessagingUserId);
      // Nettoyer les anciennes clés globales locatrust_contact_* non scopées pour éviter toute fuite inter-comptes
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('locatrust_contact_')) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => {
        try { localStorage.removeItem(k); } catch {}
      });
    } else {
      localStorage.removeItem(ACTIVE_USER_ID_KEY);
    }
  } catch {}
}

export function getActiveMessagingUser(): string | null {
  if (currentActiveMessagingUserId) return currentActiveMessagingUserId;
  if (typeof window === 'undefined') return null;
  try {
    const stored = localStorage.getItem(ACTIVE_USER_ID_KEY);
    if (stored && stored !== 'null' && stored !== 'undefined') {
      currentActiveMessagingUserId = stored;
      return stored;
    }
    const uRaw = localStorage.getItem('locatrust_user');
    if (uRaw) {
      const pu = JSON.parse(uRaw);
      if (pu?.id) {
        currentActiveMessagingUserId = String(pu.id).trim();
        return currentActiveMessagingUserId;
      }
    }
    const lastAuth = localStorage.getItem('locatrust_last_auth_user_id');
    if (lastAuth && lastAuth !== 'null' && lastAuth !== 'undefined') {
      currentActiveMessagingUserId = lastAuth.trim();
      return currentActiveMessagingUserId;
    }
  } catch {}
  return null;
}

export function getUserScopedContactsMap(userId?: string): Record<string, ChatContact> {
  if (typeof window === 'undefined') return {};
  const uid = userId || getActiveMessagingUser();
  if (!uid) return {};
  try {
    const raw = localStorage.getItem(`${CONTACTS_MAP_PREFIX}${uid}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveUserScopedContact(userId: string | undefined, contact: Partial<ChatContact> & { id: string }) {
  if (typeof window === 'undefined' || !contact?.id) return;
  const uid = userId || getActiveMessagingUser();
  if (!uid || contact.id === uid) return;
  try {
    const map = getUserScopedContactsMap(uid);
    const existing = map[contact.id] || ({} as ChatContact);
    map[contact.id] = {
      id: contact.id,
      name: contact.name || existing.name || 'Utilisateur Certifié',
      phone: contact.phone || existing.phone || '+225 07 00 00 00 00',
      role: contact.role || existing.role || 'Correspondant',
      propertyTitle: contact.propertyTitle || existing.propertyTitle || 'Échange direct',
      avatar: contact.avatar || existing.avatar || '',
      online: contact.online ?? existing.online ?? true
    };
    localStorage.setItem(`${CONTACTS_MAP_PREFIX}${uid}`, JSON.stringify(map));
  } catch {}
}

export function getActiveChatPartnerForUser(userId?: string): string | null {
  if (typeof window === 'undefined') return null;
  const uid = userId || getActiveMessagingUser();
  if (!uid) return null;
  try {
    return localStorage.getItem(`${ACTIVE_CHAT_CONTACT_PREFIX}${uid}`);
  } catch {
    return null;
  }
}

export function setActiveChatPartnerForUser(userId: string | undefined, contactId: string | null) {
  if (typeof window === 'undefined') return;
  const uid = userId || getActiveMessagingUser();
  if (!uid) return;
  try {
    if (contactId && contactId !== uid) {
      localStorage.setItem(`${ACTIVE_CHAT_CONTACT_PREFIX}${uid}`, contactId);
    } else {
      localStorage.removeItem(`${ACTIVE_CHAT_CONTACT_PREFIX}${uid}`);
    }
    localStorage.removeItem('locatrust_active_chat_contact');
  } catch {}
}

export function getReadMessageIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(READ_MSG_IDS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

export function addReadMessageIds(ids: string[]) {
  if (typeof window === 'undefined' || !Array.isArray(ids) || ids.length === 0) return;
  try {
    const set = getReadMessageIds();
    let added = false;
    for (const id of ids) {
      if (id && !set.has(String(id))) {
        set.add(String(id));
        added = true;
      }
    }
    if (added) {
      const list = Array.from(set).slice(-2000);
      localStorage.setItem(READ_MSG_IDS_KEY, JSON.stringify(list));
    }
  } catch {}
}

export function getReadNotificationIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(READ_NOTIF_IDS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

export function getNotificationFingerprint(n: any): string {
  if (!n) return '';
  const target = String(n.targetUserId || n.user_id || '').trim().toLowerCase();
  const title = String(n.title || '').trim().toLowerCase();
  const desc = String(n.description || n.content || n.message || '').trim().toLowerCase().slice(0, 80);
  return `fp:${target}::${title}::${desc}`;
}

export function addReadNotificationIds(idsOrNotifs: Array<string | any>) {
  if (typeof window === 'undefined' || !Array.isArray(idsOrNotifs) || idsOrNotifs.length === 0) return;
  try {
    const set = getReadNotificationIds();
    let added = false;
    for (const item of idsOrNotifs) {
      if (!item) continue;
      if (typeof item === 'string') {
        if (!set.has(item)) {
          set.add(item);
          added = true;
        }
      } else if (typeof item === 'object') {
        if (item.id && !set.has(String(item.id))) {
          set.add(String(item.id));
          added = true;
        }
        const fp = getNotificationFingerprint(item);
        if (fp && !set.has(fp)) {
          set.add(fp);
          added = true;
        }
      }
    }
    if (added) {
      const list = Array.from(set).slice(-2000);
      localStorage.setItem(READ_NOTIF_IDS_KEY, JSON.stringify(list));
    }
  } catch {}
}

export function getConvLastReadMap(userId?: string): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const key = `${CONV_READ_AT_PREFIX}${userId || 'global'}`;
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function setConvLastReadAt(userId: string | undefined, contactId: string, timestampMs?: number) {
  if (typeof window === 'undefined' || !contactId) return;
  try {
    const ts = timestampMs || Date.now();
    const keysToUpdate = [userId || 'global', 'global'];
    for (const uid of Set.prototype ? Array.from(new Set(keysToUpdate)) : keysToUpdate) {
      const key = `${CONV_READ_AT_PREFIX}${uid}`;
      const map = getConvLastReadMap(uid);
      map[contactId] = Math.max(map[contactId] || 0, ts);
      map[contactId.toLowerCase()] = Math.max(map[contactId.toLowerCase()] || 0, ts);
      localStorage.setItem(key, JSON.stringify(map));
    }
  } catch {}
}

export function mergeServerReadState(
  userId: string,
  readState?: { readMessageIds?: string[]; readNotifIds?: string[]; convLastReadAt?: Record<string, number> }
) {
  if (typeof window === 'undefined' || !readState) return;
  try {
    if (Array.isArray(readState.readMessageIds) && readState.readMessageIds.length > 0) {
      addReadMessageIds(readState.readMessageIds);
    }
    if (Array.isArray(readState.readNotifIds) && readState.readNotifIds.length > 0) {
      addReadNotificationIds(readState.readNotifIds);
    }
    if (readState.convLastReadAt && typeof readState.convLastReadAt === 'object') {
      Object.entries(readState.convLastReadAt).forEach(([cid, ts]) => {
        if (cid && typeof ts === 'number' && ts > 0) {
          setConvLastReadAt(userId, cid, ts);
        }
      });
    }
  } catch {}
}

/**
 * Migration initiale unique v2 : nettoie les anciens compteurs fantômes bloqués
 * avant l'introduction du registre de lecture persistant (messages/notifications historiques > 30s).
 */
export function ensureCounterV2Migration(userId?: string) {
  if (typeof window === 'undefined') return;
  try {
    const migKey = `${COUNTER_V2_MIGRATION_PREFIX}${userId || 'global'}`;
    if (localStorage.getItem(migKey) === 'done') return;

    const cutoffMs = Date.now() - 30000;
    setConvLastReadAt(userId, '__all__', cutoffMs);
    setConvLastReadAt(userId, '__notifs_all__', cutoffMs);

    // Marquer les messages locaux existants antérieurs au cutoff comme lus
    try {
      const rawMsgs = localStorage.getItem(STORAGE_KEY);
      if (rawMsgs) {
        const parsed = JSON.parse(rawMsgs);
        if (Array.isArray(parsed)) {
          const readIds: string[] = [];
          const updated = parsed.map((m: any) => {
            if (!m) return m;
            const ts = m.created_at ? new Date(m.created_at).getTime() : 0;
            if (!ts || ts <= cutoffMs) {
              if (m.id) readIds.push(m.id);
              return { ...m, status: 'read', is_read: true, read: true };
            }
            return m;
          });
          addReadMessageIds(readIds);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
        }
      }
    } catch {}

    // Marquer les notifications locales existantes antérieures au cutoff comme lues
    try {
      const rawNotifs = localStorage.getItem('locatrust_notifications');
      if (rawNotifs) {
        const parsed = JSON.parse(rawNotifs);
        if (Array.isArray(parsed)) {
          const readItems: any[] = [];
          const updated = parsed.map((n: any) => {
            if (!n) return n;
            const ts = n.created_at || n.timestamp ? new Date(n.created_at || n.timestamp).getTime() : 0;
            if (!ts || isNaN(ts) || ts <= cutoffMs) {
              readItems.push(n);
              return { ...n, read: true, is_read: true, unread: false };
            }
            return n;
          });
          addReadNotificationIds(readItems);
          localStorage.setItem('locatrust_notifications', JSON.stringify(updated));
        }
      }
    } catch {}

    localStorage.setItem(migKey, 'done');
  } catch {}
}

export function isMessageRead(msg: ChatMessage, currentUserId?: string, allMessages?: ChatMessage[]): boolean {
  if (!msg) return true;
  if (msg.status === 'read' || msg.is_read === true || msg.read === true || Boolean(msg.read_at)) {
    return true;
  }
  const readIds = getReadMessageIds();
  if (msg.id && readIds.has(msg.id)) {
    return true;
  }

  // Règle temps réel : si l'utilisateur est actuellement dans la conversation ouverte avec cet expéditeur, le message est déjà vu et lu
  if (currentUserId) {
    const activePartner = getActiveChatPartnerForUser(currentUserId);
    if (activePartner && (msg.sender_id === activePartner || activePartner.includes(msg.sender_id) || msg.sender_id.includes(activePartner))) {
      return true;
    }
  }

  ensureCounterV2Migration(currentUserId);

  const map = {
    ...getConvLastReadMap('global'),
    ...(currentUserId ? getConvLastReadMap(currentUserId) : {})
  };

  const msgTs = msg.created_at ? new Date(msg.created_at).getTime() : 0;
  const senderKey = (msg.sender_id || '').toLowerCase();
  const contactReadAt = Math.max(map[msg.sender_id] || 0, map[senderKey] || 0, map.__all__ || 0);

  if (msgTs > 0 && contactReadAt > 0 && msgTs <= contactReadAt) {
    return true;
  }

  // Si l'utilisateur connecté a déjà répondu dans cette conversation après ce message, ce message a forcément été vu
  if (currentUserId && msgTs > 0 && Array.isArray(allMessages)) {
    const hasRepliedAfter = allMessages.some(
      (other) =>
        other &&
        other.sender_id === currentUserId &&
        other.receiver_id === msg.sender_id &&
        other.created_at &&
        new Date(other.created_at).getTime() >= msgTs
    );
    if (hasRepliedAfter) return true;
  }

  return false;
}

export function isNotificationRead(n: any, currentUserId?: string): boolean {
  if (!n) return true;
  if (n.read === true || n.is_read === true || n.unread === false || n.processed === true || Boolean(n.read_at)) {
    return true;
  }
  ensureCounterV2Migration(currentUserId);
  const readNotifs = getReadNotificationIds();
  if (n.id && readNotifs.has(String(n.id))) return true;
  const fp = getNotificationFingerprint(n);
  if (fp && readNotifs.has(fp)) return true;

  const map = {
    ...getConvLastReadMap('global'),
    ...(currentUserId ? getConvLastReadMap(currentUserId) : {})
  };

  const rawDate = n.created_at || (n.timestamp && n.timestamp !== "À l'instant" ? n.timestamp : null);
  const notifTs = rawDate ? new Date(rawDate).getTime() : 0;
  if (notifTs > 0 && !isNaN(notifTs)) {
    if (map.__notifs_all__ && notifTs <= map.__notifs_all__) {
      return true;
    }
    const senderId =
      n.senderUserId ||
      n.payload?.contactId ||
      n.payload?.sender_id ||
      n.data?.contactId ||
      n.data?.sender_id;
    const isMsgNotif = n.targetTab === 'messages' || String(n.title || '').toLowerCase().includes('message');
    if (isMsgNotif) {
      const contactWatermark = senderId
        ? Math.max(map[senderId] || 0, map[String(senderId).toLowerCase()] || 0, map.__all__ || 0)
        : (map.__all__ || 0);
      if (contactWatermark > 0 && notifTs <= contactWatermark) {
        return true;
      }
    }
  }

  return false;
}

export function safeUpdateSupabaseNotificationRead(userId?: string, notifId?: string) {
  try {
    if (notifId && isValidUuid(notifId)) {
      supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('id', notifId)
        .then(({ error }) => {
          if (error) {
            supabase.from('notifications').update({ read: true }).eq('id', notifId).then();
          }
        });
    } else if (userId && isValidUuid(userId)) {
      supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', userId)
        .then(({ error }) => {
          if (error) {
            supabase.from('notifications').update({ read: true }).eq('user_id', userId).then();
          }
        });
    }
  } catch {}
}

export function deduplicateMessageList(list: ChatMessage[]): ChatMessage[] {
  if (!Array.isArray(list)) return [];
  const byId = new Map<string, ChatMessage>();
  const byFp = new Map<string, ChatMessage>();
  const clean: ChatMessage[] = [];
  const readSet = getReadMessageIds();

  for (const rawMsg of list) {
    if (!rawMsg) continue;
    const alreadyRead =
      rawMsg.status === 'read' ||
      rawMsg.is_read === true ||
      rawMsg.read === true ||
      Boolean(rawMsg.read_at) ||
      (rawMsg.id && readSet.has(rawMsg.id));

    const m: ChatMessage = alreadyRead
      ? { ...rawMsg, status: 'read', is_read: true, read: true }
      : rawMsg;

    if (m.id && byId.has(m.id)) {
      const existing = byId.get(m.id)!;
      if (m.status === 'read' && existing.status !== 'read') {
        existing.status = 'read';
        existing.is_read = true;
        existing.read = true;
        existing.read_at = existing.read_at || m.read_at || new Date().toISOString();
      }
      if (m.contract && !existing.contract) existing.contract = m.contract;
      if (m.quittance && !existing.quittance) existing.quittance = m.quittance;
      if (m.restitution && !existing.restitution) existing.restitution = m.restitution;
      if (m.declaration && !existing.declaration) existing.declaration = m.declaration;
      if (m.attachment && !existing.attachment) existing.attachment = m.attachment;
      continue;
    }

    const timeMinute = m.created_at ? m.created_at.slice(0, 16) : '';
    const textTrimmed = (m.text || '').trim();
    const fp = `${m.sender_id}::${textTrimmed}::${timeMinute}`;

    if (textTrimmed && byFp.has(fp)) {
      const existing = byFp.get(fp)!;
      if (m.status === 'read' && existing.status !== 'read') {
        existing.status = 'read';
        existing.is_read = true;
        existing.read = true;
        existing.read_at = existing.read_at || m.read_at || new Date().toISOString();
      }
      if (isValidUuid(m.id) && !isValidUuid(existing.id)) {
        existing.id = m.id;
        byId.set(m.id, existing);
      }
      if (m.contract && !existing.contract) existing.contract = m.contract;
      if (m.quittance && !existing.quittance) existing.quittance = m.quittance;
      if (m.restitution && !existing.restitution) existing.restitution = m.restitution;
      if (m.declaration && !existing.declaration) existing.declaration = m.declaration;
      if (m.attachment && !existing.attachment) existing.attachment = m.attachment;
      continue;
    }

    if (m.id) byId.set(m.id, m);
    if (textTrimmed) byFp.set(fp, m);
    clean.push(m);
  }

  // Toujours trier chronologiquement du plus ancien au plus récent pour ne jamais renvoyer d'anciens messages en bas de discussion
  clean.sort((a, b) => {
    const ta = a.created_at ? new Date(a.created_at).getTime() : 0;
    const tb = b.created_at ? new Date(b.created_at).getTime() : 0;
    return (isNaN(ta) ? 0 : ta) - (isNaN(tb) ? 0 : tb);
  });

  return clean;
}

const GENERIC_DEMO_IDS = new Set([
  'usr_tenant_1',
  'usr_owner_1',
  'usr_tenant',
  'usr_owner',
  'usr_agency',
  'usr_candidate',
  'usr_support',
  'usr_contact'
]);

export function getStoredMessages(explicitUserId?: string): ChatMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const uid = (explicitUserId || getActiveMessagingUser() || '').trim();
    if (!uid) {
      return [];
    }

    const userStorageKey = `${STORAGE_KEY}_${uid}`;
    let data = localStorage.getItem(userStorageKey);

    // Migration unique depuis l'ancienne clé globale en filtrant STRICTEMENT pour uid
    if (!data || data === 'null' || data === 'undefined') {
      const legacyData = localStorage.getItem(STORAGE_KEY);
      if (legacyData && legacyData !== 'null' && legacyData !== 'undefined') {
        try {
          const legacyParsed = JSON.parse(legacyData);
          if (Array.isArray(legacyParsed)) {
            const strictlyMine = legacyParsed.filter(
              (m: any) =>
                m &&
                m.sender_id &&
                m.receiver_id &&
                m.sender_id !== m.receiver_id &&
                (m.sender_id === uid || m.receiver_id === uid) &&
                !GENERIC_DEMO_IDS.has(m.sender_id) &&
                !GENERIC_DEMO_IDS.has(m.receiver_id)
            );
            localStorage.setItem(userStorageKey, JSON.stringify(strictlyMine));
            data = JSON.stringify(strictlyMine);
          }
        } catch {}
      }
    }

    if (!data || data === 'null' || data === 'undefined') {
      return [];
    }
    const parsed = JSON.parse(data);
    if (!Array.isArray(parsed)) {
      return [];
    }

    // Filtrage strict par utilisateur connecté + suppression de toute donnée fictive ou générique
    const cleaned = parsed
      .filter((m: any) => {
        if (!m || !m.sender_id || !m.receiver_id) return false;
        if (m.sender_id === m.receiver_id) return false;
        if (GENERIC_DEMO_IDS.has(m.sender_id) || GENERIC_DEMO_IDS.has(m.receiver_id)) return false;
        if (String(m.sender_id).startsWith('candidate_') || String(m.receiver_id).startsWith('candidate_')) return false;
        if (m.text && (m.text.includes('Kouassi Jean-Philippe') || m.text.includes('Awa Touré'))) return false;
        // L'utilisateur connecté DOIT être expéditeur ou destinataire réel
        if (m.sender_id !== uid && m.receiver_id !== uid) return false;
        // Règle formelle absolue : aucun contrat, quittance, reçu de caution ou de restitution de caution dans la messagerie
        if (
          m.declaration ||
          m.quittance ||
          m.restitution ||
          m.contract ||
          String(m.id || '').startsWith('msg_quittance_') ||
          String(m.id || '').startsWith('msg_contract_') ||
          String(m.id || '').startsWith('msg_restitution_')
        ) return false;
        return true;
      })
      .map((m: any) => {
        if (!m) return m;
        let textStr = m.text;
        if (typeof textStr === 'string' && (textStr.trim().startsWith('{') || textStr.trim().startsWith('[')) && textStr.includes('"type":')) {
          try {
            const rawParsed = JSON.parse(textStr.trim());
            const item = Array.isArray(rawParsed) ? rawParsed[0] : rawParsed;
            if (item && typeof item === 'object') {
              return {
                ...m,
                text: item.text || m.text,
                contract: m.contract || item.contract,
                quittance: m.quittance || item.quittance,
                restitution: m.restitution || item.restitution,
                declaration: m.declaration || item.declaration,
                attachment: m.attachment || item.attachment
              };
            }
          } catch {}
        }
        return m;
      });

    const deduplicated = deduplicateMessageList(cleaned);
    if (deduplicated.length !== parsed.length) {
      localStorage.setItem(userStorageKey, JSON.stringify(deduplicated));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(deduplicated));
    }
    return deduplicated;
  } catch (e) {
    return [];
  }
}

export function saveStoredMessages(
  messages: ChatMessage[],
  explicitUserId?: string,
  options?: { silent?: boolean }
) {
  if (typeof window === 'undefined') return;
  try {
    const uid = (explicitUserId || getActiveMessagingUser() || '').trim();
    const filtered = (Array.isArray(messages) ? messages : []).filter((m: any) => {
      if (!m || !m.sender_id || !m.receiver_id) return false;
      if (m.sender_id === m.receiver_id) return false;
      if (GENERIC_DEMO_IDS.has(m.sender_id) || GENERIC_DEMO_IDS.has(m.receiver_id)) return false;
      if (uid && m.sender_id !== uid && m.receiver_id !== uid) return false;
      // Interdiction absolue : aucun contrat, quittance, reçu de caution ou de restitution dans les messages
      if (
        m.declaration ||
        m.quittance ||
        m.restitution ||
        m.contract ||
        String(m.id || '').startsWith('msg_quittance_') ||
        String(m.id || '').startsWith('msg_contract_') ||
        String(m.id || '').startsWith('msg_restitution_')
      ) return false;
      return true;
    });
    const deduplicated = deduplicateMessageList(filtered);
    if (uid) {
      localStorage.setItem(`${STORAGE_KEY}_${uid}`, JSON.stringify(deduplicated));
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(deduplicated));
    if (!options?.silent) {
      window.dispatchEvent(
        new CustomEvent('locatrust:messages_updated', {
          detail: { fromLocalSave: true, messages: deduplicated }
        })
      );
    }
  } catch (e) {
    console.error('Failed to save stored messages:', e);
  }
}

export const isValidUuid = (str?: string) =>
  Boolean(str && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str));

/**
 * Trouve ou crée une conversation Supabase compatible avec tous les schémas
 * (participant_a / participant_b ET tenant_id / owner_id).
 */
export async function findOrCreateSupabaseConversation(
  senderId: string,
  receiverId: string,
  senderRole?: string,
  propertyId?: string
): Promise<string | null> {
  if (!isValidUuid(senderId) || !isValidUuid(receiverId) || senderId === receiverId) {
    return null;
  }

  const isSenderTenant =
    !senderRole ||
    senderRole.toLowerCase().includes('locataire') ||
    senderRole.toLowerCase().includes('preneur');

  const tenantId = isSenderTenant ? senderId : receiverId;
  const ownerId = isSenderTenant ? receiverId : senderId;
  const validPropId = isValidUuid(propertyId) ? propertyId : undefined;

  let foundConvId: string | null = null;

  // 1. Recherche via tenant_id / owner_id (sans .maybeSingle() pour gérer plusieurs conversations sans erreur PGRST116)
  try {
    const { data: cByRole } = await supabase
      .from('conversations')
      .select('id, tenant_id, owner_id')
      .or(`and(tenant_id.eq.${senderId},owner_id.eq.${receiverId}),and(tenant_id.eq.${receiverId},owner_id.eq.${senderId})`)
      .order('created_at', { ascending: false })
      .limit(5);

    if (Array.isArray(cByRole) && cByRole.length > 0 && cByRole[0]?.id) {
      foundConvId = cByRole[0].id;
    }
  } catch {}

  // 2. Recherche via participant_a / participant_b
  if (!foundConvId) {
    try {
      const { data: cByPart } = await supabase
        .from('conversations')
        .select('id, participant_a, participant_b')
        .or(`and(participant_a.eq.${senderId},participant_b.eq.${receiverId}),and(participant_a.eq.${receiverId},participant_b.eq.${senderId})`)
        .order('created_at', { ascending: false })
        .limit(5);

      if (Array.isArray(cByPart) && cByPart.length > 0 && cByPart[0]?.id) {
        foundConvId = cByPart[0].id;
        // Compléter tenant_id / owner_id si la ligne existante ne les avait pas
        try {
          supabase
            .from('conversations')
            .update({ tenant_id: tenantId, owner_id: ownerId })
            .eq('id', foundConvId)
            .then();
        } catch {}
      }
    } catch {}
  } else {
    // Compléter participant_a / participant_b si la ligne existante ne les avait pas
    try {
      supabase
        .from('conversations')
        .update({ participant_a: tenantId, participant_b: ownerId })
        .eq('id', foundConvId)
        .then();
    } catch {}
  }

  if (foundConvId) {
    return foundConvId;
  }

  // 3. Création résiliente avec fallbacks progressifs selon les colonnes existantes en BDD
  const candidatePayloads: Record<string, any>[] = [
    {
      tenant_id: tenantId,
      owner_id: ownerId,
      participant_a: senderId,
      participant_b: receiverId,
      ...(validPropId ? { property_id: validPropId } : {})
    },
    {
      tenant_id: tenantId,
      owner_id: ownerId,
      participant_a: senderId,
      participant_b: receiverId
    },
    {
      tenant_id: tenantId,
      owner_id: ownerId,
      ...(validPropId ? { property_id: validPropId } : {})
    },
    {
      tenant_id: tenantId,
      owner_id: ownerId
    },
    {
      participant_a: senderId,
      participant_b: receiverId
    }
  ];

  for (const payload of candidatePayloads) {
    try {
      const { data: createdRows, error: createErr } = await supabase
        .from('conversations')
        .insert(payload)
        .select('id')
        .limit(1);

      if (!createErr && Array.isArray(createdRows) && createdRows[0]?.id) {
        return createdRows[0].id;
      }
    } catch {}
  }

  return null;
}

/**
 * Insère un message dans la table Supabase 'messages' avec fallback automatique
 * selon les colonnes présentes sur la base de données active.
 */
export async function insertMessageRowResilient(params: {
  id?: string;
  conversationId: string;
  senderId: string;
  receiverId: string;
  content: string;
  messageType?: string;
  createdAt?: string;
  read?: boolean;
}): Promise<{ id?: string; created_at?: string; error?: string }> {
  const validId = isValidUuid(params.id) ? params.id : undefined;
  const isRead = Boolean(params.read);

  // Ordre des tentatives : d'abord le schéma universel (id, conversation_id, sender_id, content, read)
  // qui fonctionne sur 100% des déploiements Supabase sans erreur 400 PostgREST
  const attempts: Record<string, any>[] = [
    {
      ...(validId ? { id: validId } : {}),
      conversation_id: params.conversationId,
      sender_id: params.senderId,
      content: params.content,
      read: isRead,
      ...(params.createdAt ? { created_at: params.createdAt } : {})
    },
    {
      ...(validId ? { id: validId } : {}),
      conversation_id: params.conversationId,
      sender_id: params.senderId,
      receiver_id: params.receiverId,
      content: params.content,
      message_type: params.messageType || 'text',
      status: isRead ? 'read' : 'sent',
      is_read: isRead
    },
    {
      conversation_id: params.conversationId,
      sender_id: params.senderId,
      content: params.content
    }
  ];

  let lastErr = '';
  for (const payload of attempts) {
    try {
      const { data, error } = await supabase
        .from('messages')
        .insert(payload)
        .select('id, created_at')
        .limit(1);

      if (!error && Array.isArray(data) && data[0]?.id) {
        return { id: data[0].id, created_at: data[0].created_at };
      }
      if (!error) {
        return { id: validId, created_at: params.createdAt };
      }
      lastErr = error.message || '';
      // Si le message existe déjà en BDD (duplicate key), considérer comme réussi
      if (lastErr.toLowerCase().includes('duplicate key') || error.code === '23505') {
        return { id: validId, created_at: params.createdAt };
      }
    } catch (e: any) {
      lastErr = e?.message || '';
    }
  }

  return { error: lastErr || 'Insertion message échouée' };
}

// Synchronisation asynchrone sécurisée avec Supabase Realtime & DB
export async function syncMessageToSupabase(
  newMsg: ChatMessage,
  senderId: string,
  receiverId: string,
  text: string,
  propertyId?: string
): Promise<{ success: boolean; error?: any }> {
  try {
    // 1. Résolution des informations du profil de l'expéditeur
    let senderName = '';
    let senderAvatar = '';
    let senderRole = '';
    let propTitle = '';
    if (typeof window !== 'undefined') {
      try {
        const u = localStorage.getItem('locatrust_user');
        if (u) {
          const pu = JSON.parse(u);
          senderName = pu.full_name || pu.name || '';
          senderRole = pu.account_type || pu.role || '';
          senderAvatar = pu.avatar_url || localStorage.getItem('locatrust_user_avatar') || '';
        }
        const receiverScopedContacts = getUserScopedContactsMap(receiverId);
        const senderCardForReceiver = receiverScopedContacts[senderId];
        if (senderCardForReceiver) {
          if (!senderName) senderName = senderCardForReceiver.name || '';
          if (!senderAvatar) senderAvatar = senderCardForReceiver.avatar || '';
          if (!senderRole) senderRole = senderCardForReceiver.role || '';
          if (!propTitle) propTitle = senderCardForReceiver.propertyTitle || '';
        }
        const senderScopedContacts = getUserScopedContactsMap(senderId);
        const receiverCardForSender = senderScopedContacts[receiverId];
        if (receiverCardForSender && !propTitle) {
          propTitle = receiverCardForSender.propertyTitle || '';
        }
      } catch {}
    }

    const notifDeterministicId = (newMsg as any).notificationId || `notif_msg_${newMsg.id}`;
    const enrichedMessage = {
      ...newMsg,
      notificationId: notifDeterministicId,
      senderId,
      receiverId,
      sender_name: senderName,
      sender_avatar: senderAvatar,
      sender_role: senderRole,
      property_title: propTitle
    };

    // Diffusion Realtime immédiate via le canal Supabase actif
    try {
      broadcastLiveEvent('NEW_MESSAGE', {
        actorId: senderId,
        targetUserId: receiverId,
        data: enrichedMessage
      });
    } catch {}

    // 2. Persistance BDD : utiliser exclusivement les UUID réels des participants
    const finalSenderId = senderId;
    const finalReceiverId = receiverId;

    if (isValidUuid(finalSenderId) && isValidUuid(finalReceiverId) && finalSenderId !== finalReceiverId) {
      const convId = await findOrCreateSupabaseConversation(
        finalSenderId,
        finalReceiverId,
        senderRole,
        propertyId
      );

      if (convId) {
        // Encodage structuré pour conserver les pièces jointes / contrats / quittances / déclarations
        let contentToStore = text;
        if (newMsg.declaration) {
          contentToStore = JSON.stringify({
            type: 'declaration',
            text: text,
            declaration: newMsg.declaration
          });
        } else if (newMsg.contract) {
          contentToStore = JSON.stringify({
            type: 'contract',
            text: text,
            contract: newMsg.contract
          });
        } else if (newMsg.quittance) {
          contentToStore = JSON.stringify({
            type: 'quittance',
            text: text,
            quittance: newMsg.quittance
          });
        } else if (newMsg.restitution) {
          contentToStore = JSON.stringify({
            type: 'restitution',
            text: text,
            restitution: newMsg.restitution
          });
        } else if (newMsg.attachment) {
          contentToStore = JSON.stringify({
            type: 'attachment',
            text: text,
            attachment: newMsg.attachment
          });
        }

        const msgType = newMsg.declaration
          ? 'declaration'
          : newMsg.contract
          ? 'contract'
          : newMsg.quittance
          ? 'quittance'
          : newMsg.restitution
          ? 'restitution'
          : 'text';

        const insertedMsg = await insertMessageRowResilient({
          id: newMsg.id,
          conversationId: convId,
          senderId: finalSenderId,
          receiverId: finalReceiverId,
          content: contentToStore,
          messageType: msgType,
          createdAt: newMsg.created_at,
          read: false
        });

        // Mettre à jour l'ID local avec le vrai UUID Supabase pour éliminer tout doublon futur
        if (insertedMsg.id && insertedMsg.id !== newMsg.id) {
          if (getReadMessageIds().has(newMsg.id)) {
            addReadMessageIds([insertedMsg.id]);
          }
          const current = getStoredMessages(finalSenderId);
          const reconciled = current.map((m) => (m.id === newMsg.id ? { ...m, id: insertedMsg.id! } : m));
          saveStoredMessages(reconciled, finalSenderId, { silent: true });
        }

        // Persistance de la notification en BDD (uniquement pour le destinataire, jamais pour soi-même)
        if (finalReceiverId !== finalSenderId) {
          const notifTitle = newMsg.declaration
            ? (newMsg.declaration.type === 'caution' ? '💰 Paiement de caution déclaré' : '💳 Paiement de loyer déclaré')
            : newMsg.contract
            ? `Bail officiel reçu (N° ${newMsg.contract.contractNumber})`
            : newMsg.quittance
            ? `Quittance émise (N° ${newMsg.quittance.receiptNumber})`
            : `Nouveau message de ${senderName || 'Correspondant'}`;

          const notifContent = text.length > 100 ? `${text.slice(0, 97)}...` : text;
          const notifType = newMsg.declaration ? 'caution' : newMsg.contract ? 'contrat' : newMsg.quittance ? 'quittance' : 'info';

          try {
            const { error: nErr } = await supabase.from('notifications').insert({
              id: isValidUuid(notifDeterministicId) ? notifDeterministicId : undefined,
              user_id: finalReceiverId,
              title: notifTitle,
              message: notifContent,
              type: notifType,
              is_read: false
            });
            if (nErr) {
              await supabase.from('notifications').insert({
                user_id: finalReceiverId,
                title: notifTitle,
                content: notifContent,
                type: notifType,
                read: false
              });
            }
          } catch {}
        }

        return { success: true };
      }
    }
    return { success: true };
  } catch (err: any) {
    console.warn('Notice sync Supabase chat:', err);
    return { success: true };
  }
}

export function sendChatMessage(
  senderId: string,
  receiverId: string,
  text: string,
  options?: {
    propertyId?: string;
    propertyTitle?: string;
    attachment?: any;
    contract?: any;
    quittance?: any;
    restitution?: any;
    skipSync?: boolean;
  }
): ChatMessage {
  const targetStoreUserId = isValidUuid(senderId) ? senderId : undefined;
  const current = getStoredMessages(targetStoreUserId);
  const msgId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `00000000-0000-4000-8003-${Date.now().toString(16).padStart(12, '0')}`;
  const notifId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `00000000-0000-4000-8004-${Date.now().toString(16).padStart(12, '0')}`;
  const nowIso = new Date().toISOString();
  const newMsg: ChatMessage & { notificationId?: string } = {
    id: msgId,
    notificationId: notifId,
    sender_id: senderId,
    receiver_id: receiverId,
    text,
    created_at: nowIso,
    status: 'delivered',
    is_read: false,
    read: false,
    read_at: null,
    attachment: options?.attachment,
    contract: options?.contract,
    quittance: options?.quittance,
    restitution: options?.restitution
  };
  const updated = [...current, newMsg];
  saveStoredMessages(updated, targetStoreUserId);

  // Quand j'envoie un message dans cette conversation, tous les messages précédents reçus de ce correspondant ont été vus
  if (senderId && receiverId && senderId !== receiverId) {
    setConvLastReadAt(senderId, receiverId, Date.now());
  }

  // Synchronisation BDD & Realtime (sauf si gérée par sendRealChatMessage pour éviter tout double appel)
  if (!options?.skipSync) {
    syncMessageToSupabase(newMsg, senderId, receiverId, text, options?.propertyId);
  }

  // Notification Push OneSignal vers le destinataire (jamais l'expéditeur, supprimée si le destinataire lit déjà cette conversation)
  if (isValidUuid(senderId) && isValidUuid(receiverId) && senderId !== receiverId) {
    const convKey = [senderId, receiverId].sort().join('_');
    const preview =
      text && text.trim()
        ? text.trim().slice(0, 140)
        : options?.attachment
        ? 'Pièce jointe reçue dans la messagerie LocaTrust.'
        : 'Nouveau message reçu sur LocaTrust.';
    triggerOneSignalPush({
      idempotencyKey: `msg:${msgId}`,
      eventType: 'NEW_CHAT_MESSAGE',
      category: 'message',
      recipientUserId: receiverId,
      actorUserId: senderId,
      title: 'Nouveau message sur LocaTrust',
      body: preview,
      targetTab: 'messages',
      conversationKey: convKey,
      propertyId: options?.propertyId,
      metadata: { messageId: msgId, conversationKey: convKey },
    }).catch(() => {});
  }

  // Émission d'une notification push in-app EXCLUSIVEMENT pour le destinataire (jamais pour l'expéditeur)
  if (typeof window !== 'undefined' && senderId !== receiverId) {
    try {
      const notifsRaw = localStorage.getItem('locatrust_notifications');
      const currentNotifs = notifsRaw ? JSON.parse(notifsRaw) : [];
      let senderName = 'Correspondant';
      const uRaw = localStorage.getItem('locatrust_user');
      if (uRaw) {
        try {
          const pu = JSON.parse(uRaw);
          if (pu?.id === senderId && (pu.full_name || pu.name)) {
            senderName = pu.full_name || pu.name;
          }
        } catch {}
      }
      if (senderName === 'Correspondant') {
        const contactRaw = localStorage.getItem(`locatrust_contact_${senderId}`);
        if (contactRaw) {
          try { senderName = JSON.parse(contactRaw).name || senderName; } catch {}
        }
      }
      const descText = text.length > 70 ? `${text.slice(0, 70)}...` : text;
      const notifItem = {
        id: notifId,
        title: `Nouveau message de ${senderName}`,
        description: descText,
        timestamp: "À l'instant",
        created_at: nowIso,
        category: 'demande' as const,
        read: false,
        is_read: false,
        unread: true,
        targetTab: 'messages',
        targetUserId: receiverId,
        senderUserId: senderId,
        payload: {
          contactId: senderId,
          messageId: msgId,
          propertyId: options?.propertyId
        }
      };
      const filteredExisting = (Array.isArray(currentNotifs) ? currentNotifs : []).filter(
        (n: any) =>
          n &&
          n.id !== notifId &&
          !(n.targetUserId === receiverId && n.senderUserId === senderId && n.description === descText && n.created_at && n.created_at.slice(0, 16) === nowIso.slice(0, 16))
      );
      const combinedNotifs = [notifItem, ...filteredExisting.slice(0, 49)];
      localStorage.setItem('locatrust_notifications', JSON.stringify(combinedNotifs));
      window.dispatchEvent(
        new CustomEvent('locatrust:notifications-updated', {
          detail: { notifications: combinedNotifs }
        })
      );
    } catch (e) {
      // Ignore notification write error
    }
  }

  return newMsg;
}

export async function sendRealChatMessage(
  senderId: string,
  receiverId: string,
  text: string,
  options?: { propertyId?: string; propertyTitle?: string; attachment?: any; contract?: any; quittance?: any; restitution?: any }
): Promise<ChatMessage> {
  // Crée le message localement SANS lancer syncMessageToSupabase une première fois
  const msg = sendChatMessage(senderId, receiverId, text, { ...options, skipSync: true });
  // Synchronisation unique et résiliente avec Supabase + Realtime
  try {
    await syncMessageToSupabase(msg, senderId, receiverId, text, options?.propertyId);
  } catch (err) {
    console.warn('Notice synchronisation arrière-plan message:', err);
  }
  return msg;
}

let isMarkingMessagesRead = false;
let isMarkingAllMessagesRead = false;

export function markMessagesAsRead(
  contactId: string,
  currentUserId?: string,
  extraMessageIds?: string[]
): boolean {
  if (typeof window === 'undefined' || !contactId) return false;
  if (isMarkingMessagesRead) return false;
  isMarkingMessagesRead = true;
  try {
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();

  // Toujours enregistrer le watermark de lecture de cette conversation
  setConvLastReadAt(currentUserId, contactId, nowMs);

  const current = getStoredMessages();
  let changed = false;

  const contactAliases = new Set([
    contactId,
    contactId.toLowerCase(),
    `tenant_${contactId}`,
    `owner_${contactId}`
  ]);
  const extraIdSet = new Set(Array.isArray(extraMessageIds) ? extraMessageIds : []);
  const newlyReadIds: string[] = [];

  const updated = current.map((m) => {
    const isFromContact =
      contactAliases.has(m.sender_id) ||
      m.sender_id === contactId ||
      (extraIdSet.has(m.id) && m.sender_id !== currentUserId);

    if (isFromContact) {
      if (m.status !== 'read' || !m.is_read || !m.read) {
        newlyReadIds.push(m.id);
        changed = true;
        return { ...m, status: 'read' as const, is_read: true, read: true, read_at: m.read_at || nowIso };
      }
    }
    return m;
  });

  if (newlyReadIds.length > 0) {
    addReadMessageIds(newlyReadIds);
  }

  // Marquer également les notifications de messages provenant de ce contact comme lues
  let notifsChanged = false;
  const readNotifIds: string[] = [];
  try {
    const notifsRaw = localStorage.getItem('locatrust_notifications');
    if (notifsRaw) {
      const notifs = JSON.parse(notifsRaw);
      if (Array.isArray(notifs)) {
        const updatedNotifs = notifs.map((n: any) => {
          if (!n) return n;
          const isMsgNotifFromContact =
            (n.senderUserId === contactId || n.payload?.contactId === contactId) &&
            (!currentUserId || !n.targetUserId || n.targetUserId === currentUserId) &&
            (n.targetTab === 'messages' || String(n.title || '').toLowerCase().includes('message'));
          if (isMsgNotifFromContact) {
            if (n.id) readNotifIds.push(String(n.id));
            addReadNotificationIds([n]);
            if (!n.read || !n.is_read || n.unread !== false) {
              notifsChanged = true;
              return { ...n, read: true, is_read: true, unread: false, read_at: n.read_at || nowIso };
            }
          }
          return n;
        });
        if (notifsChanged) {
          localStorage.setItem('locatrust_notifications', JSON.stringify(updatedNotifs));
        }
      }
    }
  } catch {}

  if (changed) {
    saveStoredMessages(updated);
  }

  if (changed || notifsChanged) {
    if (currentUserId) {
      // Mise à jour directe de la table messages dans Supabase (colonne 'read' boolean)
      const uuidMsgIds = newlyReadIds.filter(isValidUuid);
      if (uuidMsgIds.length > 0) {
        try {
          supabase
            .from('messages')
            .update({ read: true })
            .in('id', uuidMsgIds)
            .then();
        } catch {}
      } else if (isValidUuid(contactId)) {
        try {
          supabase
            .from('messages')
            .update({ read: true })
            .eq('sender_id', contactId)
            .eq('read', false)
            .then();
        } catch {}
      }

      // Mise à jour des notifications correspondantes dans Supabase
      readNotifIds.filter(isValidUuid).forEach((nid) => {
        safeUpdateSupabaseNotificationRead(currentUserId, nid);
      });

      // Diffusion Realtime multi-appareils (PC ↔ Mobile)
      try {
        broadcastLiveEvent('MESSAGES_READ' as any, {
          actorId: currentUserId,
          targetUserId: contactId,
          data: {
            contactId,
            readerId: currentUserId,
            messageIds: newlyReadIds,
            readAt: nowIso
          }
        });
      } catch {}
    }

    window.dispatchEvent(new CustomEvent('locatrust:messages_updated'));
    window.dispatchEvent(new CustomEvent('locatrust:messages-updated'));
    window.dispatchEvent(new CustomEvent('locatrust:notifications-updated'));
    return true;
  }
  return false;
  } finally {
    isMarkingMessagesRead = false;
  }
}

export function markAllMessagesAsReadForUser(currentUserId?: string): boolean {
  if (typeof window === 'undefined') return false;
  if (isMarkingAllMessagesRead) return false;
  isMarkingAllMessagesRead = true;
  try {
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();

  setConvLastReadAt(currentUserId, '__all__', nowMs);

  const current = getStoredMessages(currentUserId);
  let changed = false;
  const newlyReadIds: string[] = [];

  const updated = current.map((m) => {
    const isFromMe = Boolean(currentUserId && m.sender_id === currentUserId);
    if (!isFromMe) {
      if (m.sender_id) setConvLastReadAt(currentUserId, m.sender_id, nowMs);
      if (m.status !== 'read' || !m.is_read || !m.read) {
        if (m.id) newlyReadIds.push(m.id);
        changed = true;
        return { ...m, status: 'read' as const, is_read: true, read: true, read_at: m.read_at || nowIso };
      }
    }
    return m;
  });

  if (newlyReadIds.length > 0) {
    addReadMessageIds(newlyReadIds);
  }

  // Marquer également les notifications de messagerie comme lues
  let notifsChanged = false;
  const readNotifIds: string[] = [];
  try {
    const notifsRaw = localStorage.getItem('locatrust_notifications');
    if (notifsRaw) {
      const notifs = JSON.parse(notifsRaw);
      if (Array.isArray(notifs)) {
        const updatedNotifs = notifs.map((n: any) => {
          if (!n) return n;
          const isMsgNotif =
            (!currentUserId || !n.targetUserId || n.targetUserId === currentUserId) &&
            (n.targetTab === 'messages' || String(n.title || '').toLowerCase().includes('message'));
          if (isMsgNotif) {
            if (n.id) readNotifIds.push(String(n.id));
            addReadNotificationIds([n]);
            if (!n.read || !n.is_read || n.unread !== false) {
              notifsChanged = true;
              return { ...n, read: true, is_read: true, unread: false, read_at: n.read_at || nowIso };
            }
          }
          return n;
        });
        if (notifsChanged) {
          localStorage.setItem('locatrust_notifications', JSON.stringify(updatedNotifs));
        }
      }
    }
  } catch {}

  if (changed) {
    saveStoredMessages(updated, currentUserId);
  }

  if (currentUserId && (changed || notifsChanged || readNotifIds.length > 0)) {
    const uuidMsgIds = newlyReadIds.filter(isValidUuid);
    if (uuidMsgIds.length > 0) {
      try {
        supabase
          .from('messages')
          .update({ read: true })
          .in('id', uuidMsgIds)
          .then();
      } catch {}
    }

    readNotifIds.filter(isValidUuid).forEach((nid) => {
      safeUpdateSupabaseNotificationRead(currentUserId, nid);
    });

    try {
      broadcastLiveEvent('MESSAGES_READ' as any, {
        actorId: currentUserId,
        targetUserId: currentUserId,
        data: {
          contactId: '__all__',
          readerId: currentUserId,
          messageIds: newlyReadIds,
          readAt: nowIso
        }
      });
    } catch {}
  }

  window.dispatchEvent(new CustomEvent('locatrust:messages_updated', { detail: { fromLocalSave: true } }));
  window.dispatchEvent(new CustomEvent('locatrust:messages-updated', { detail: { fromLocalSave: true } }));
  window.dispatchEvent(new CustomEvent('locatrust:notifications-updated'));
  return true;
  } finally {
    isMarkingAllMessagesRead = false;
  }
}

const FICTIONAL_OR_GENERIC_IDS = new Set([
  'usr_owner_1',
  'usr_tenant_1',
  'usr_candidate',
  'usr_support',
  'usr_contact'
]);

export function getUnreadCountForConversation(
  messages: ChatMessage[],
  currentUserId: string,
  myAliases: Set<string>,
  contactId: string,
  contactAliases: Set<string>
): number {
  if (!Array.isArray(messages) || !contactId) return 0;
  ensureCounterV2Migration(currentUserId);

  let count = 0;
  for (const m of messages) {
    if (!m || !m.sender_id) continue;
    if (FICTIONAL_OR_GENERIC_IDS.has(m.sender_id) || m.sender_id.startsWith('candidate_')) continue;
    if (myAliases.has(m.sender_id) || m.sender_id === currentUserId) continue;

    const isFromThisContact = contactAliases.has(m.sender_id) || m.sender_id === contactId;
    const isForMe = myAliases.has(m.receiver_id) || m.receiver_id === currentUserId;

    if (isFromThisContact && isForMe && !isMessageRead(m, currentUserId, messages)) {
      count++;
    }
  }
  return count;
}

export function getAdminStoredMessages(): ChatMessage[] {
  if (typeof window === 'undefined') return [];
  const adminKeys = ['usr_support', 'admin_user', 'admin'];
  try {
    const lastAuthId = localStorage.getItem('locatrust_last_auth_user_id');
    if (lastAuthId) adminKeys.push(lastAuthId);
  } catch {}

  const adminTargetIds = new Set(adminKeys);
  const messageMap = new Map<string, ChatMessage>();

  const loadFromKey = (k: string) => {
    try {
      const raw = localStorage.getItem(k);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((m: any) => {
            if (m && m.id && (adminTargetIds.has(m.sender_id) || adminTargetIds.has(m.receiver_id))) {
              messageMap.set(m.id, m);
            }
          });
        }
      }
    } catch {}
  };

  loadFromKey(STORAGE_KEY);
  adminKeys.forEach((key) => loadFromKey(`${STORAGE_KEY}_${key}`));

  // Scanner également toutes les clés utilisateur pour repérer les messages envoyés au support
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(`${STORAGE_KEY}_`)) {
        loadFromKey(key);
      }
    }
  } catch {}

  return Array.from(messageMap.values()).sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );
}

export function getAdminUnreadMessagesCount(): number {
  if (typeof window === 'undefined') return 0;
  const allMsgs = getAdminStoredMessages();
  if (!Array.isArray(allMsgs) || allMsgs.length === 0) return 0;

  const adminTargetIds = new Set(['usr_support', 'admin_user', 'admin']);
  try {
    const lastAuthId = localStorage.getItem('locatrust_last_auth_user_id');
    if (lastAuthId) adminTargetIds.add(lastAuthId);
  } catch {}

  let unreadCount = 0;
  for (const m of allMsgs) {
    if (!m || !m.sender_id || !m.receiver_id) continue;
    if (adminTargetIds.has(m.sender_id)) continue;
    if (!adminTargetIds.has(m.receiver_id)) continue;
    if (m.read || m.is_read || m.status === 'read' || isMessageRead(m, 'usr_support', allMsgs)) continue;
    unreadCount++;
  }
  return unreadCount;
}

export function getAdminUnreadCountForClient(clientId: string): number {
  if (typeof window === 'undefined' || !clientId) return 0;
  const allMsgs = getAdminStoredMessages();
  if (!Array.isArray(allMsgs) || allMsgs.length === 0) return 0;

  const adminTargetIds = new Set(['usr_support', 'admin_user', 'admin']);
  try {
    const lastAuthId = localStorage.getItem('locatrust_last_auth_user_id');
    if (lastAuthId) adminTargetIds.add(lastAuthId);
  } catch {}

  let unreadCount = 0;
  for (const m of allMsgs) {
    if (!m || m.sender_id !== clientId) continue;
    if (!adminTargetIds.has(m.receiver_id)) continue;
    if (m.read || m.is_read || m.status === 'read' || isMessageRead(m, 'usr_support', allMsgs)) continue;
    unreadCount++;
  }
  return unreadCount;
}

export function markAdminClientMessagesAsRead(clientId: string) {
  if (typeof window === 'undefined' || !clientId) return;
  const allMsgs = getAdminStoredMessages();
  if (!Array.isArray(allMsgs) || allMsgs.length === 0) return;

  const adminTargetIds = new Set(['usr_support', 'admin_user', 'admin']);
  try {
    const lastAuthId = localStorage.getItem('locatrust_last_auth_user_id');
    if (lastAuthId) adminTargetIds.add(lastAuthId);
  } catch {}

  const unreadFromClient = allMsgs.filter(
    (m) =>
      m &&
      m.sender_id === clientId &&
      adminTargetIds.has(m.receiver_id) &&
      !m.read &&
      !m.is_read &&
      m.status !== 'read' &&
      !isMessageRead(m, 'usr_support', allMsgs)
  );

  if (unreadFromClient.length === 0) return;

  const msgIds = unreadFromClient.map((m) => m.id);
  markMessagesAsRead(clientId, 'usr_support', msgIds);
  markMessagesAsRead(clientId, 'admin_user', msgIds);

  const uuidIds = msgIds.filter(isValidUuid);
  if (uuidIds.length > 0) {
    supabase.from('messages').update({ read: true }).in('id', uuidIds).then();
  }

  // Mettre à jour également dans le stockage local pour affichage immédiat
  try {
    const updateStorage = (k: string) => {
      const raw = localStorage.getItem(k);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const updated = parsed.map((m: any) =>
            m && msgIds.includes(m.id) ? { ...m, read: true, is_read: true, status: 'read' } : m
          );
          localStorage.setItem(k, JSON.stringify(updated));
        }
      }
    };
    updateStorage(STORAGE_KEY);
    updateStorage(`${STORAGE_KEY}_usr_support`);
    updateStorage(`${STORAGE_KEY}_admin_user`);
    updateStorage(`${STORAGE_KEY}_${clientId}`);
  } catch {}

  window.dispatchEvent(new CustomEvent('locatrust:messages_updated'));
  window.dispatchEvent(new CustomEvent('locatrust:messages-updated'));
}

export function getUnreadMessagesCountForUser(user?: { id?: string; email?: string; role?: string } | null): number {
  if (typeof window === 'undefined') return 0;
  if (user?.role === 'admin') {
    return getAdminUnreadMessagesCount();
  }
  const userId = user?.id || '';
  if (!userId) return 0;

  ensureCounterV2Migration(userId);

  const messages = getStoredMessages(userId);
  if (!Array.isArray(messages) || messages.length === 0) return 0;

  // Identifiants appartenant strictement à l'utilisateur connecté
  const myIds = new Set<string>();
  myIds.add(userId);

  if (myIds.size === 0) return 0;

  const hasRealUuid = isValidUuid(userId);
  let unreadMessagesCount = 0;

  for (const m of messages) {
    if (!m || !m.sender_id || !m.receiver_id) continue;

    // Ignorer tout identifiant fictif ou générique obsolète
    if (FICTIONAL_OR_GENERIC_IDS.has(m.sender_id) || m.sender_id.startsWith('candidate_')) continue;
    if (hasRealUuid && (m.sender_id === 'usr_owner' || m.sender_id === 'usr_agency' || m.sender_id === 'usr_tenant')) continue;

    // Ne JAMAIS compter ses propres messages envoyés
    if (myIds.has(m.sender_id)) continue;

    // Le message doit être adressé à l'utilisateur connecté
    if (!myIds.has(m.receiver_id)) continue;

    // Vérifier le statut lu/non lu via le registre persistant multi-couches
    if (isMessageRead(m, userId, messages)) continue;

    unreadMessagesCount++;
  }

  return unreadMessagesCount;
}

export function sendQuittanceToTenant(quittance: ChatQuittanceAttachment, senderId?: string, receiverId?: string): ChatMessage {
  // Résolution stricte : une quittance est émise par le Bailleur/Agence et reçue par le Locataire
  let finalSender = senderId || '';
  let finalReceiver = receiverId || '';

  const isCaution = quittance.receiptType === 'caution' || quittance.receiptNumber.includes('CAUT');
  const messageText = isCaution
    ? `🛡️ Reçu Officiel de Caution Émis (N° ${quittance.receiptNumber})\nVotre dépôt de garantie de ${formatFCFA(quittance.amount)} a été certifié par votre bailleur.`
    : `📄 Quittance de Loyer Officielle Émise (N° ${quittance.receiptNumber})\nVotre bailleur a validé votre règlement (${formatFCFA(quittance.amount)} pour ${quittance.periodCovered || 'la période'}).`;

  const newMsg: ChatMessage = {
    id: `msg_quittance_${Date.now()}`,
    sender_id: finalSender,
    receiver_id: finalReceiver,
    text: messageText,
    created_at: new Date().toISOString(),
    quittance,
    status: 'delivered'
  };

  // Conformité stricte : aucun reçu/quittance dans la messagerie de chat
  // Le reçu est accessible et signé dans Paiements & Loyers ou Cautions

  // Persistance dans tenant receipts store pour affichage immédiat dans dossier locataire
  try {
    if (typeof window !== 'undefined') {
      const existingReceipts = getStoredTenantReceipts();
      const filtered = existingReceipts.filter((r) => r.receiptNumber !== quittance.receiptNumber);
      const updatedReceipts = [quittance, ...filtered];
      localStorage.setItem(RECEIPTS_STORAGE_KEY, JSON.stringify(updatedReceipts));
      window.dispatchEvent(new CustomEvent('locatrust:receipts_updated'));
    }
  } catch (e) {
    console.error('Error saving tenant receipt:', e);
  }

  // Notifier immédiatement le locataire dans locatrust_notifications (redirige vers Cautions ou Paiements)
  try {
    if (typeof window !== 'undefined') {
      const notifsRaw = localStorage.getItem('locatrust_notifications');
      const existingNotifs = notifsRaw ? JSON.parse(notifsRaw) : [];
      const tenantNotif = {
        id: `notif_rcpt_${Date.now()}`,
        title: isCaution ? '🛡️ Reçu de caution transmis pour signature' : '📄 Quittance de loyer officielle transmise',
        description: `Votre bailleur vous a transmis le reçu officiel N° ${quittance.receiptNumber} (${formatFCFA(quittance.amount)}). Signature requise pour finaliser le document.`,
        time: "À l'instant",
        unread: true,
        type: isCaution ? 'caution' : 'quittance',
        targetTab: isCaution ? 'guarantees' : 'payments',
        targetRole: 'locataire',
        targetUserId: finalReceiver,
        senderUserId: finalSender
      };
      const filteredNotifs = (Array.isArray(existingNotifs) ? existingNotifs : []).filter(
        (n: any) =>
          n?.payload?.receiptNumber !== quittance.receiptNumber &&
          n?.payload?.reference !== quittance.receiptNumber &&
          !n?.description?.includes(quittance.receiptNumber)
      );
      localStorage.setItem('locatrust_notifications', JSON.stringify([tenantNotif, ...filteredNotifs]));
      window.dispatchEvent(new CustomEvent('locatrust:notifications-updated'));
    }
  } catch {}

  return newMsg;
}

export function getStoredTenantReceipts(): ChatQuittanceAttachment[] {
  if (typeof window === 'undefined') return [];
  try {
    const data = localStorage.getItem(RECEIPTS_STORAGE_KEY);
    if (!data) return [];
    return JSON.parse(data);
  } catch (e) {
    console.error('Failed to parse stored tenant receipts:', e);
    return [];
  }
}

export function sendDeclarationMessageToOwner(declaration: ChatDeclarationAttachment): ChatMessage {
  let targetOwnerId = declaration.ownerId;
  let targetAgencyId: string | undefined = undefined;
  if (!targetOwnerId || targetOwnerId === 'usr_owner' || targetOwnerId === 'usr_agency') {
    try {
      const appsRaw = localStorage.getItem('locatrust_rental_applications');
      if (appsRaw) {
        const apps = JSON.parse(appsRaw);
        if (Array.isArray(apps)) {
          const matched = apps.find((a: any) =>
            (declaration.contractNumber && (a.contract_number === declaration.contractNumber || a.id === declaration.contractNumber || a.contract_id === declaration.contractNumber)) ||
            (declaration.propertyTitle && a.property_title === declaration.propertyTitle)
          );
          if (matched && (matched.agency_id || matched.owner_id)) {
            targetOwnerId = matched.agency_id || matched.owner_id;
            targetAgencyId = matched.agency_id;
          }
        }
      }
      if (!targetOwnerId || targetOwnerId === 'usr_owner' || targetOwnerId === 'usr_agency') {
        const cntRaw = localStorage.getItem('locatrust_contracts');
        if (cntRaw) {
          const cnts = JSON.parse(cntRaw);
          if (Array.isArray(cnts)) {
            const matched = cnts.find((c: any) =>
              (declaration.contractNumber && (c.contract_number === declaration.contractNumber || c.id === declaration.contractNumber || c.contract_id === declaration.contractNumber)) ||
              (declaration.propertyTitle && (c.property?.title === declaration.propertyTitle || c.property_title === declaration.propertyTitle))
            );
            if (matched && (matched.owner_id || matched.owner?.id || matched.agency_id)) {
              targetOwnerId = matched.owner_id || matched.owner?.id || matched.agency_id;
              targetAgencyId = matched.agency_id || matched.property?.agency_id;
            }
          }
        }
      }
    } catch {}
  }
  if (!targetOwnerId) targetOwnerId = 'usr_owner';

  const isCaution = declaration.type === 'caution';
  const text = isCaution
    ? `💰 Déclaration de versement de Caution (${formatFCFA(declaration.amount)})\nLe locataire ${declaration.tenantName} a déclaré le règlement de sa caution (${declaration.paymentMethod} • Réf: ${declaration.reference}) pour le logement ${declaration.propertyTitle}.`
    : `💳 Déclaration de paiement de Loyer (${formatFCFA(declaration.amount)})\nLe locataire ${declaration.tenantName} a déclaré le règlement de son loyer de ${declaration.month || 'la période'} (${declaration.paymentMethod} • Réf: ${declaration.reference}) pour le logement ${declaration.propertyTitle}.`;

  const newMsg: ChatMessage = {
    id: `msg_decl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    sender_id: declaration.tenantId,
    receiver_id: targetOwnerId,
    text,
    created_at: new Date().toISOString(),
    declaration: {
      ...declaration,
      ownerId: targetOwnerId
    },
    status: 'delivered'
  };

  // Conformité stricte : aucun message de déclaration dans la messagerie de chat
  // La déclaration se traite dans le menu Caution ou Paiements & Loyers du bailleur/agence

  // Send real notification strictly to owner/agency in locatrust_notifications
  try {
    const notifsRaw = localStorage.getItem('locatrust_notifications');
    const existing = notifsRaw ? JSON.parse(notifsRaw) : [];
    const notifItem = {
      id: `notif_decl_${Date.now()}`,
      title: isCaution ? '💰 Nouvelle déclaration de caution' : '💳 Nouveau paiement de loyer déclaré',
      description: `${declaration.tenantName} a déclaré un versement de ${formatFCFA(declaration.amount)} pour ${declaration.propertyTitle}.`,
      time: 'À l\'instant',
      unread: true,
      type: isCaution ? 'caution' : 'payment',
      targetTab: isCaution ? 'guarantees' : 'payments',
      targetRole: 'proprietaire',
      targetUserId: targetOwnerId,
      senderUserId: declaration.tenantId
    };
    const agencyNotifItem = {
      ...notifItem,
      id: `notif_decl_agency_${Date.now()}`,
      targetRole: 'agence',
      targetUserId: targetAgencyId || 'usr_agency'
    };
    localStorage.setItem('locatrust_notifications', JSON.stringify([notifItem, agencyNotifItem, ...(Array.isArray(existing) ? existing : [])]));
    window.dispatchEvent(new CustomEvent('locatrust:notifications-updated'));
  } catch {}

  return newMsg;
}

export function updateDeclarationMessageStatus(declarationId: string, newStatus: 'valide' | 'rejete') {
  const current = getStoredMessages();
  let changed = false;
  const updated = current.map((m) => {
    if (m.declaration && (m.declaration.declarationId === declarationId || m.id === declarationId)) {
      changed = true;
      return {
        ...m,
        declaration: {
          ...m.declaration,
          status: newStatus
        }
      };
    }
    return m;
  });
  if (changed) {
    saveStoredMessages(updated);
  }
}

export function sendContractToTenant(tenantId: string, contract: ChatContractAttachment, senderId?: string): ChatMessage {
  const current = getStoredMessages();
  let finalSenderId = senderId;
  if (!finalSenderId || finalSenderId === 'usr_owner' || finalSenderId === 'usr_agency') {
    try {
      const appsRaw = localStorage.getItem('locatrust_rental_applications');
      if (appsRaw) {
        const apps = JSON.parse(appsRaw);
        if (Array.isArray(apps)) {
          const matched = apps.find((a: any) =>
            (contract.contractNumber && a.contract_number === contract.contractNumber) ||
            (contract.propertyTitle && a.property_title === contract.propertyTitle) ||
            (contract.ownerName && (a.owner_name === contract.ownerName || a.agency_name === contract.ownerName))
          );
          if (matched && (matched.agency_id || matched.owner_id)) {
            finalSenderId = matched.agency_id || matched.owner_id;
          }
        }
      }
    } catch {}
  }
  if (!finalSenderId) finalSenderId = 'usr_owner';

  const newMsg: ChatMessage = {
    id: `msg_contract_${Date.now()}`,
    sender_id: finalSenderId,
    receiver_id: tenantId,
    text: `📑 Contrat de Bail Officiel Disponible (N° ${contract.contractNumber})\nVotre bailleur a mis à disposition votre bail d'habitation pour le logement : ${contract.propertyTitle} dans votre espace Contrats.`,
    created_at: new Date().toISOString(),
    status: 'delivered'
  };

  // RÈGLE FORMELE : Aucun contrat ne doit être transmis dans la messagerie
  // Le contrat est accessible, consultable et signé exclusivement dans l'espace Contrats (LocataireContratsView)

  // Sauvegarder immédiatement les contacts dans le stockage scopé par utilisateur
  if (typeof window !== 'undefined') {
    try {
      const storedUserAvatar = localStorage.getItem('locatrust_user_avatar');
      const ownerScopedMap = getUserScopedContactsMap(tenantId);
      const parsedOwner = ownerScopedMap[finalSenderId] || null;
      const tenantScopedMap = getUserScopedContactsMap(finalSenderId);
      const parsedTenant = tenantScopedMap[tenantId] || null;

      const ownerAvatar =
        parsedOwner?.avatar && !parsedOwner.avatar.includes('ui-avatars.com')
          ? parsedOwner.avatar
          : storedUserAvatar && !storedUserAvatar.includes('ui-avatars.com')
          ? storedUserAvatar
          : getDefaultRealisticAvatar(contract.ownerName, contract.ownerName.toLowerCase().includes('agence') ? 'Agence Immobilière Agréée' : 'Propriétaire Bailleur');

      saveUserScopedContact(tenantId, {
        id: finalSenderId,
        name: contract.ownerName,
        phone: '+225 07 00 00 00 00',
        role: contract.ownerName.toLowerCase().includes('agence') ? 'Agence Immobilière Agréée' : 'Propriétaire Bailleur',
        propertyTitle: contract.propertyTitle,
        avatar: ownerAvatar,
        online: true
      });

      saveUserScopedContact(finalSenderId, {
        id: tenantId,
        name: contract.tenantName,
        phone: '+225 05 00 00 00 00',
        role: 'Locataire Preneur',
        propertyTitle: contract.propertyTitle,
        avatar: parsedTenant?.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(contract.tenantName)}&background=059669&color=fff`,
        online: true
      });

      // Notification push in-app ciblée EXCLUSIVEMENT pour l'espace Contrats (JAMAIS la messagerie)
      const notifsRaw = localStorage.getItem('locatrust_notifications');
      const currentNotifs = notifsRaw ? JSON.parse(notifsRaw) : [];
      const notifItem = {
        id: `notif_cnt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: `Bail officiel disponible pour signature (N° ${contract.contractNumber})`,
        description: `${contract.ownerName} a mis à disposition votre bail pour « ${contract.propertyTitle} ». Veuillez vous rendre dans l'onglet Contrats pour apposer votre signature certifiée.`,
        timestamp: "À l'instant",
        category: 'contrat' as const,
        read: false,
        targetTab: 'contracts',
        targetUserId: tenantId,
        senderUserId: finalSenderId
      };
      const combinedNotifs = [notifItem, ...currentNotifs.slice(0, 49)];
      localStorage.setItem('locatrust_notifications', JSON.stringify(combinedNotifs));
      window.dispatchEvent(
        new CustomEvent('locatrust:notifications-updated', {
          detail: { notifications: combinedNotifs }
        })
      );
    } catch (e) {
      console.warn('Error saving contacts/notification on contract send:', e);
    }
  }

  return newMsg;
}

export function sendContractReminderToTenant(
  tenantId: string,
  contractNumber: string,
  tenantName: string,
  propertyTitle: string,
  senderId?: string
): ChatMessage {
  const current = getStoredMessages();
  const newMsg: ChatMessage = {
    id: `msg_reminder_${Date.now()}`,
    sender_id: senderId || 'usr_owner',
    receiver_id: tenantId,
    text: `⚠️ RAPPEL DE SIGNATURE : Contrat N° ${contractNumber}\nBonjour ${tenantName}, votre bailleur a déjà signé et validé le bail pour « ${propertyTitle} ». Votre signature électronique est attendue pour finaliser officiellement l'entrée dans les lieux.`,
    created_at: new Date().toISOString(),
    reminderContractNumber: contractNumber,
    status: 'delivered'
  };

  const updated = [...current, newMsg];
  saveStoredMessages(updated);
  return newMsg;
}

export async function downloadQuittancePdfFromAttachment(q: ChatQuittanceAttachment) {
  const isCaution = q.receiptType === 'caution' || q.receiptNumber.includes('CAUT');
  let ownerName = q.ownerName || 'Bailleur';
  let ownerPhone = q.ownerPhone || '';
  let propAddr = q.propertyAddress || "Côte d'Ivoire";
  let propRef = q.propertyReference || 'BIEN-LOCATRUST';

  const pdfData: OfficialReceiptData = {
    receiptNumber: q.receiptNumber,
    receiptType: isCaution ? 'caution' : 'loyer',
    contractNumber: q.contractNumber,
    contractToken: `tok_cnt_${q.contractNumber.replace(/[^a-zA-Z0-9]/g, '')}`,
    propertyTitle: q.propertyTitle,
    propertyAddress: propAddr,
    propertyReference: propRef,
    propertyType: q.propertyType || (isCaution ? 'Logement' : 'Appartement 3 pièces'),
    durationMonths: q.durationMonths || 12,
    leaseStartDate: q.leaseStartDate,
    leaseEndDate: q.leaseEndDate,
    ownerName: ownerName,
    ownerCni: q.ownerCni || 'CI987654321',
    ownerPhone: ownerPhone,
    tenantName: q.tenantName || 'Locataire',
    tenantCni: q.tenantCni || '',
    tenantPhone: q.tenantPhone || '',
    amount: q.amount,
    periodCovered: q.periodCovered,
    paymentDate: q.paymentDate,
    paymentMethod: q.paymentMethod,
    transactionReference: q.transactionReference,
    ownerSignatureUrl: q.ownerSignatureUrl,
    tenantSignatureUrl: q.tenantSignatureUrl,
    deductionAmount: q.deductionAmount,
    deductionReason: q.deductionReason,
    contractMonthlyRent: q.contractMonthlyRent
  };

  await generateOfficialReceiptPDF(pdfData);
}

export async function fetchSupabaseMessages(userId: string): Promise<ChatMessage[]> {
  if (!isValidUuid(userId) || typeof window === 'undefined') return [];
  try {
    const convMapById = new Map<string, { id: string; participant_a: string; participant_b: string }>();

    // Essai 1 : participant_a / participant_b
    try {
      const { data: c1 } = await supabase
        .from('conversations')
        .select('id, participant_a, participant_b')
        .or(`participant_a.eq.${userId},participant_b.eq.${userId}`);
      if (Array.isArray(c1)) {
        c1.forEach((c: any) => {
          if (c?.id && (c.participant_a === userId || c.participant_b === userId) && c.participant_a !== c.participant_b) {
            convMapById.set(c.id, {
              id: c.id,
              participant_a: c.participant_a,
              participant_b: c.participant_b
            });
          }
        });
      }
    } catch {}

    // Essai 2 : tenant_id / owner_id
    try {
      const { data: c2 } = await supabase
        .from('conversations')
        .select('id, tenant_id, owner_id')
        .or(`tenant_id.eq.${userId},owner_id.eq.${userId}`);
      if (Array.isArray(c2)) {
        c2.forEach((c: any) => {
          if (c?.id && (c.tenant_id === userId || c.owner_id === userId) && c.tenant_id !== c.owner_id && !convMapById.has(c.id)) {
            convMapById.set(c.id, {
              id: c.id,
              participant_a: c.tenant_id,
              participant_b: c.owner_id
            });
          }
        });
      }
    } catch {}

    const currentLocal = getStoredMessages(userId);
    const convs = Array.from(convMapById.values());
    if (convs.length === 0) {
      saveStoredMessages(currentLocal, userId, { silent: true });
      return currentLocal;
    }

    const convIds = convs.map((c) => c.id);
    const { data: msgs, error: msgErr } = await supabase
      .from('messages')
      .select('*')
      .in('conversation_id', convIds)
      .order('created_at', { ascending: true });

    if (msgErr || !msgs) return currentLocal;

    const convMap = new Map<string, { participant_a: string; participant_b: string }>();
    convs.forEach((c) => convMap.set(c.id, c));

    const localById = new Map<string, ChatMessage>();
    currentLocal.forEach((lm) => {
      if (lm?.id) localById.set(lm.id, lm);
    });

    let localReconciled = false;
    const reconciledLocal = currentLocal.map((local) => {
      const matchingDbMsg = msgs.find(
        (m: any) =>
          m.id === local.id ||
          (m.sender_id === local.sender_id &&
            (m.content === local.text || (typeof m.content === 'string' && m.content.includes(local.text))) &&
            Math.abs(new Date(local.created_at).getTime() - new Date(m.created_at).getTime()) < 120000)
      );
      if (matchingDbMsg && matchingDbMsg.id !== local.id) {
        localReconciled = true;
        if (isMessageRead(local, userId, currentLocal)) {
          addReadMessageIds([matchingDbMsg.id]);
        }
        return { ...local, id: matchingDbMsg.id };
      }
      return local;
    });

    const activeIds = new Set(reconciledLocal.map((m) => m.id));
    const rawFromDb: ChatMessage[] = [];

    msgs.forEach((m: any) => {
      const conv = convMap.get(m.conversation_id);
      if (!conv) return;
      const isSender = m.sender_id === userId;
      const otherId = conv.participant_a === userId ? conv.participant_b : conv.participant_a;
      if (!otherId || otherId === userId || !isValidUuid(otherId)) return;
      const receiverId = isSender ? otherId : userId;
      if (m.sender_id !== userId && m.sender_id !== otherId) return;

      let parsedContract: any = undefined;
      let parsedQuittance: any = undefined;
      let parsedRestitution: any = undefined;
      let parsedDeclaration: any = undefined;
      let parsedAttachment: any = undefined;

      let displayText = m.content || '';
      try {
        if (m.content && (m.content.trim().startsWith('{') || m.content.trim().startsWith('[')) && m.content.includes('"type":')) {
          const rawParsed = JSON.parse(m.content.trim());
          const parsed = Array.isArray(rawParsed) ? rawParsed[0] : rawParsed;
          if (parsed && typeof parsed === 'object') {
            if (parsed.text) displayText = parsed.text;
            if (parsed.contract) parsedContract = parsed.contract;
            if (parsed.quittance) parsedQuittance = parsed.quittance;
            if (parsed.restitution) parsedRestitution = parsed.restitution;
            if (parsed.declaration) parsedDeclaration = parsed.declaration;
            if (parsed.attachment) parsedAttachment = parsed.attachment;
          }
        }
      } catch {}

      const dbReadFlag = Boolean(m.read === true || m.is_read === true || m.status === 'read');
      rawFromDb.push({
        id: m.id,
        sender_id: m.sender_id,
        receiver_id: receiverId,
        text: displayText,
        created_at: m.created_at,
        status: dbReadFlag ? 'read' : (m.status || 'delivered'),
        is_read: dbReadFlag,
        read: dbReadFlag,
        contract: parsedContract,
        quittance: parsedQuittance,
        restitution: parsedRestitution,
        declaration: parsedDeclaration,
        attachment: parsedAttachment || (m.attachment_url ? { type: 'document', url: m.attachment_url } : undefined)
      });
    });

    const allContextMsgs = [...reconciledLocal, ...rawFromDb];
    const newFromDb: ChatMessage[] = [];

    rawFromDb.forEach((candidate) => {
      const existingLocal = localById.get(candidate.id);
      const alreadyRead =
        candidate.read === true ||
        candidate.is_read === true ||
        (existingLocal && isMessageRead(existingLocal, userId, allContextMsgs)) ||
        isMessageRead(candidate, userId, allContextMsgs);

      const formatted: ChatMessage = {
        ...candidate,
        status: alreadyRead ? 'read' : (candidate.status || 'delivered'),
        is_read: alreadyRead,
        read: alreadyRead
      };

      const isAlreadyInLocal = reconciledLocal.some(
        (local) =>
          local.id === candidate.id ||
          (local.sender_id === candidate.sender_id &&
            local.text === candidate.text &&
            Math.abs(new Date(local.created_at).getTime() - new Date(candidate.created_at).getTime()) < 120000)
      );

      if (candidate.quittance && typeof window !== 'undefined') {
        try {
          const curReceipts = getStoredTenantReceipts();
          if (!curReceipts.some((r) => r.receiptNumber === candidate.quittance!.receiptNumber)) {
            localStorage.setItem(RECEIPTS_STORAGE_KEY, JSON.stringify([candidate.quittance, ...curReceipts]));
            window.dispatchEvent(new CustomEvent('locatrust:receipts_updated'));
          }
        } catch {}
      }

      if (!isAlreadyInLocal && !activeIds.has(candidate.id)) {
        newFromDb.push(formatted);
      }
    });

    const merged = deduplicateMessageList([...reconciledLocal, ...newFromDb]);
    if (newFromDb.length > 0 || localReconciled || merged.length !== currentLocal.length) {
      saveStoredMessages(merged, userId, { silent: true });
    }
    return merged;
  } catch (err) {
    console.warn('Erreur synchronisation messages Supabase:', err);
  }
  return getStoredMessages(userId);
}

/**
 * Récupère les vraies conversations et profils associés depuis Supabase
 * et les retourne sous forme de ChatContact avec noms et photos réels.
 * Seules les conversations appartenant réellement à userId ET ayant au moins un message réel sont retournées.
 */
export async function fetchSupabaseConversationsWithProfiles(userId: string): Promise<ChatContact[]> {
  if (!isValidUuid(userId) || typeof window === 'undefined') return [];
  try {
    const convMapById = new Map<string, { id: string; participant_a: string; participant_b: string; property_id?: string; properties?: any }>();

    // Essai 1 : participant_a / participant_b
    try {
      const { data: c1 } = await supabase
        .from('conversations')
        .select('id, participant_a, participant_b, property_id, properties:properties(id, title, city, commune)')
        .or(`participant_a.eq.${userId},participant_b.eq.${userId}`)
        .order('created_at', { ascending: false });
      if (Array.isArray(c1)) {
        c1.forEach((c: any) => {
          if (c?.id && (c.participant_a === userId || c.participant_b === userId) && c.participant_a !== c.participant_b) {
            convMapById.set(c.id, {
              id: c.id,
              participant_a: c.participant_a,
              participant_b: c.participant_b,
              property_id: c.property_id,
              properties: c.properties
            });
          }
        });
      }
    } catch {}

    // Essai 2 : tenant_id / owner_id
    try {
      const { data: c2 } = await supabase
        .from('conversations')
        .select('id, tenant_id, owner_id, property_id, properties:properties(id, title, city, commune)')
        .or(`tenant_id.eq.${userId},owner_id.eq.${userId}`)
        .order('created_at', { ascending: false });
      if (Array.isArray(c2)) {
        c2.forEach((c: any) => {
          if (c?.id && (c.tenant_id === userId || c.owner_id === userId) && c.tenant_id !== c.owner_id && !convMapById.has(c.id)) {
            convMapById.set(c.id, {
              id: c.id,
              participant_a: c.tenant_id,
              participant_b: c.owner_id,
              property_id: c.property_id,
              properties: c.properties
            });
          }
        });
      }
    } catch {}

    const allConvs = Array.from(convMapById.values());
    if (allConvs.length === 0) return [];

    // Conserver toutes les conversations valides de l'utilisateur, y compris celles avec 0 message ("Aucun message pour le moment")
    const convs = allConvs;
    if (convs.length === 0) return [];

    const otherUserIds = Array.from(
      new Set(
        convs
          .map((c) => (c.participant_a === userId ? c.participant_b : c.participant_a))
          .filter((id) => isValidUuid(id) && id !== userId)
      )
    );

    if (otherUserIds.length === 0) return [];

    const { data: profiles, error: profErr } = await supabase
      .from('profiles')
      .select('id, full_name, phone, account_type, avatar_url, city, commune')
      .in('id', otherUserIds);

    if (profErr || !profiles) return [];

    const profMap = new Map<string, any>();
    profiles.forEach((p) => profMap.set(p.id, p));

    const realContacts: ChatContact[] = [];

    convs.forEach((c) => {
      const otherId = c.participant_a === userId ? c.participant_b : c.participant_a;
      if (!otherId || otherId === userId) return;
      const prof = profMap.get(otherId);
      if (!prof) return;

      const isAgency = prof.account_type === 'agence';
      const roleLabel = isAgency
        ? 'Agence Immobilière Agréée'
        : prof.account_type === 'proprietaire'
        ? 'Propriétaire Bailleur'
        : 'Locataire Preneur';

      const propTitle = c.properties?.title || (c as any).property_title || 'Échange direct';

      const myStoredAvatar = typeof window !== 'undefined' ? localStorage.getItem('locatrust_user_avatar') : null;
      let avatarUrl =
        prof.avatar_url && prof.avatar_url.trim().length > 5 && !prof.avatar_url.includes('ui-avatars.com') && prof.avatar_url !== myStoredAvatar
          ? prof.avatar_url
          : (typeof window !== 'undefined' ? localStorage.getItem(`locatrust_user_avatar_${prof.id}`) : null);

      if (!realContacts.some((rc) => rc.id === prof.id)) {
        const contactObj: ChatContact = {
          id: prof.id,
          name: prof.full_name || 'Utilisateur Certifié',
          phone: prof.phone || '+225 07 00 00 00 00',
          role: roleLabel,
          propertyTitle: propTitle,
          avatar: avatarUrl || '',
          online: true
        };
        realContacts.push(contactObj);
        saveUserScopedContact(userId, contactObj);
      }
    });

    return realContacts;
  } catch (e) {
    console.warn('Erreur chargement contacts réels Supabase:', e);
    return [];
  }
}

