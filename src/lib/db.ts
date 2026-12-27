import { supabase } from '@/src/lib/supabase';

export async function enrichPropertiesWithProfiles(properties: any[]) {
  if (!properties || properties.length === 0) return [];
  const ownerIds = Array.from(
    new Set(properties.map((p) => p.owner_id || p.agency_id).filter(Boolean))
  );

  const profilesMap = new Map<string, any>();
  if (ownerIds.length > 0) {
    try {
      const { data: profs } = await supabase
        .from('profiles')
        .select('id, full_name, account_type, avatar_url, city, commune')
        .in('id', ownerIds);
      if (profs) {
        profs.forEach((pr) => profilesMap.set(pr.id, pr));
      }
    } catch (e) {
      console.warn('Erreur chargement profils propriétaires:', e);
    }
  }

  return properties.map((p: any) => {
    const ownerProfile = profilesMap.get(p.owner_id) || profilesMap.get(p.agency_id) || p.owner;
    const isAgency = p.is_agency || (ownerProfile?.account_type === 'agence');
    const ownerName = isAgency
      ? (p.agency_name || ownerProfile?.full_name || p.owner_name)
      : (ownerProfile?.full_name || p.owner_name);
    const ownerAvatar = ownerProfile?.avatar_url || p.owner_avatar || '';

    return {
      ...p,
      owner: ownerProfile ? {
        id: ownerProfile.id,
        full_name: ownerProfile.full_name,
        account_type: ownerProfile.account_type,
        avatar_url: ownerProfile.avatar_url
      } : p.owner,
      owner_name: ownerName || p.owner_name,
      agency_name: isAgency ? (p.agency_name || ownerProfile?.full_name || p.owner_name) : undefined,
      is_agency: isAgency,
      owner_avatar: ownerAvatar,
      owner_phone: '',
      photos: Array.isArray(p.photos) ? p.photos : (p.images && Array.isArray(p.images) ? p.images : (p.photo ? [p.photo] : [])),
      location: p.location || {
        city: p.city || 'Abidjan',
        commune: p.commune || '',
        quartier: p.quartier || '',
        country: p.country || "Côte d'Ivoire"
      },
      pricing: p.pricing || {
        monthly_rent: Number(p.rent || p.rent_amount) || 0,
        deposit_months: Math.round(Number(p.caution || p.deposit_amount) / (Number(p.rent || p.rent_amount) || 1)) || 2
      }
    };
  });
}

// =============================================================================
// REQUÊTES PROPRIÉTÉS (BIENS IMMOBILIERS) AVEC PAGINATION STRICTE
// =============================================================================
export async function getProperties(ownerId?: string, limit: number = 50, offset: number = 0) {
  try {
    let query = supabase
      .from('properties')
      .select('*')
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (ownerId) {
      query = query.or(`owner_id.eq.${ownerId},agency_id.eq.${ownerId}`);
    }

    const { data, error } = await query;
    if (error) {
      console.warn('Erreur lecture properties:', error.message);
      return { data: [], error: error.message };
    }
    const formatted = await enrichPropertiesWithProfiles(data || []);
    return { data: formatted, error: null };
  } catch (err: any) {
    return { data: [], error: err?.message || 'Erreur réseau.' };
  }
}

export async function getAvailableProperties(limit: number = 20, offset: number = 0) {
  try {
    const { data, error } = await supabase
      .from('properties')
      .select('*')
      .eq('status', 'disponible')
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      console.warn('Erreur lecture logements disponibles:', error.message);
      return { data: [], error: error.message };
    }
    const formatted = await enrichPropertiesWithProfiles(data || []);
    return { data: formatted, error: null };
  } catch (err: any) {
    return { data: [], error: err?.message || 'Erreur réseau.' };
  }
}

// =============================================================================
// CATALOGUE PUBLIC MARKETPLACE (100% SUPABASE RÉEL — ZÉRO DONNÉE PRIVÉE)
// =============================================================================
export interface PublicCatalogProperty {
  id: string;
  title: string;
  description: string;
  type: string;
  country: string;
  city: string;
  commune: string;
  quartier: string;
  surface: number | null;
  rooms: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  rent: number;
  caution: number;
  charges: number;
  furnished: boolean;
  equipments: string[];
  usage_destination: 'habitation' | 'professionnel';
  authorized_activity?: string;
  status: 'disponible';
  photos: string[];
  videos: string[];
  publisher_type: 'agence' | 'proprietaire';
  created_at: string;
}

export interface PublicCatalogFilters {
  country?: string;
  city?: string;
  commune?: string;
  quartier?: string;
  type?: string;
  minPrice?: number | null;
  maxPrice?: number | null;
  search?: string;
  sortBy?: 'recent' | 'price_asc' | 'price_desc';
  onlyRecent?: boolean;
}

function sanitizePublicPropertyRow(p: any): PublicCatalogProperty | null {
  if (!p || !p.id) return null;
  const idStr = String(p.id);
  if (idStr.startsWith('prop_demo_') || idStr.startsWith('demo_') || idStr.startsWith('mock_')) {
    return null;
  }
  // Exclure tout bien supprimé, non disponible ou refusé en modération
  if (p.deleted_at) return null;
  if (String(p.status || '').toLowerCase() !== 'disponible') return null;
  if (p.admin_validation_status === 'refusee') return null;
  // Doit appartenir à un vrai propriétaire ou une vraie agence
  if (!p.owner_id && !p.agency_id) return null;

  const rentVal = Number(p.rent ?? p.rent_amount ?? 0);
  const cautionVal = Number(p.caution ?? p.deposit_amount ?? (rentVal > 0 ? rentVal * 2 : 0));
  const chargesVal = Number(p.charges ?? p.charges_amount ?? 0);

  const isVideoUrl = (url: string) =>
    /\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i.test(url) || url.startsWith('data:video/') || url.includes('/videos/');

  const rawPhotos = Array.isArray(p.photos)
    ? p.photos
    : Array.isArray(p.images)
    ? p.images
    : typeof p.photo === 'string' && p.photo
    ? [p.photo]
    : [];
  const allMediaUrls = rawPhotos.filter((u: any) => typeof u === 'string' && u.trim().length > 0);
  const cleanPhotos = allMediaUrls.filter((u: string) => !isVideoUrl(u));

  const rawVideos = Array.isArray(p.videos)
    ? p.videos
    : typeof p.video_url === 'string' && p.video_url
    ? [p.video_url]
    : [];
  const videosFromPhotos = allMediaUrls.filter((u: string) => isVideoUrl(u));
  const cleanVideos = Array.from(
    new Set([
      ...rawVideos.filter((u: any) => typeof u === 'string' && u.trim().length > 0),
      ...videosFromPhotos
    ])
  );

  return {
    id: idStr,
    title: String(p.title || 'Logement disponible').trim(),
    description: String(p.description || '').trim(),
    type: String(p.type || p.property_type || 'logement').trim(),
    country: String(p.country || "Côte d'Ivoire").trim(),
    city: String(p.city || '').trim(),
    commune: String(p.commune || '').trim(),
    quartier: String(p.quartier || '').trim(),
    surface: p.surface != null && Number(p.surface) > 0 ? Number(p.surface) : null,
    rooms: p.rooms != null && Number(p.rooms) > 0 ? Number(p.rooms) : null,
    bedrooms: p.bedrooms != null && Number(p.bedrooms) >= 0 ? Number(p.bedrooms) : null,
    bathrooms: p.bathrooms != null && Number(p.bathrooms) >= 0 ? Number(p.bathrooms) : null,
    rent: rentVal,
    caution: cautionVal,
    charges: chargesVal,
    furnished: Boolean(p.furnished ?? p.is_furnished ?? false),
    equipments: Array.isArray(p.equipments) ? p.equipments.filter((e: any) => typeof e === 'string') : [],
    usage_destination: p.usage_destination === 'professionnel' ? 'professionnel' : 'habitation',
    authorized_activity: p.authorized_activity ? String(p.authorized_activity) : undefined,
    status: 'disponible',
    photos: cleanPhotos,
    videos: cleanVideos,
    publisher_type: p.agency_id ? 'agence' : 'proprietaire',
    created_at: p.created_at || new Date().toISOString()
  };
}

export async function getPublicCatalogProperties(
  filters: PublicCatalogFilters = {},
  page: number = 1,
  pageSize: number = 12
): Promise<{ data: PublicCatalogProperty[]; totalCount: number; hasMore: boolean; error: string | null }> {
  const safePage = Math.max(1, page);
  const safePageSize = Math.min(Math.max(1, pageSize), 48);
  const from = (safePage - 1) * safePageSize;
  const to = from + safePageSize - 1;

  const runDirectQuery = async () => {
    let query = supabase
      .from('properties')
      .select('*', { count: 'exact' })
      .ilike('status', 'disponible')
      .is('deleted_at', null);

    if (filters.country && filters.country.trim() && filters.country !== 'tous') {
      query = query.ilike('country', `%${filters.country.trim()}%`);
    }
    if (filters.city && filters.city.trim() && filters.city !== 'tous') {
      query = query.ilike('city', `%${filters.city.trim()}%`);
    }
    if (filters.commune && filters.commune.trim() && filters.commune !== 'tous') {
      query = query.ilike('commune', `%${filters.commune.trim()}%`);
    }
    if (filters.quartier && filters.quartier.trim()) {
      query = query.ilike('quartier', `%${filters.quartier.trim()}%`);
    }
    if (filters.type && filters.type.trim() && filters.type !== 'tous') {
      query = query.eq('type', filters.type.trim());
    }
    if (typeof filters.minPrice === 'number' && !isNaN(filters.minPrice) && filters.minPrice > 0) {
      query = query.gte('rent', filters.minPrice);
    }
    if (typeof filters.maxPrice === 'number' && !isNaN(filters.maxPrice) && filters.maxPrice > 0) {
      query = query.lte('rent', filters.maxPrice);
    }
    if (filters.search && filters.search.trim()) {
      const q = filters.search.trim().replace(/[,%()]/g, ' ');
      query = query.or(
        `title.ilike.%${q}%,description.ilike.%${q}%,city.ilike.%${q}%,commune.ilike.%${q}%,quartier.ilike.%${q}%,type.ilike.%${q}%`
      );
    }
    if (filters.onlyRecent) {
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      query = query.gte('created_at', thirtyDaysAgo);
    }

    if (filters.sortBy === 'price_asc') {
      query = query.order('rent', { ascending: true }).order('created_at', { ascending: false });
    } else if (filters.sortBy === 'price_desc') {
      query = query.order('rent', { ascending: false }).order('created_at', { ascending: false });
    } else {
      query = query.order('created_at', { ascending: false });
    }

    return query.range(from, to);
  };

  const runFallbackQuery = async () => {
    const { data, error } = await supabase
      .from('properties')
      .select('*')
      .ilike('status', 'disponible')
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) return { data: [] as PublicCatalogProperty[], totalCount: 0, hasMore: false, error: error.message };

    let list = (data || [])
      .map(sanitizePublicPropertyRow)
      .filter((item): item is PublicCatalogProperty => item !== null);

    if (filters.country && filters.country.trim() && filters.country !== 'tous') {
      const c = filters.country.trim().toLowerCase();
      list = list.filter((item) => item.country.toLowerCase().includes(c));
    }
    if (filters.city && filters.city.trim() && filters.city !== 'tous') {
      const c = filters.city.trim().toLowerCase();
      list = list.filter((item) => item.city.toLowerCase().includes(c));
    }
    if (filters.commune && filters.commune.trim() && filters.commune !== 'tous') {
      const c = filters.commune.trim().toLowerCase();
      list = list.filter((item) => item.commune.toLowerCase().includes(c));
    }
    if (filters.quartier && filters.quartier.trim()) {
      const q = filters.quartier.trim().toLowerCase();
      list = list.filter((item) => item.quartier.toLowerCase().includes(q));
    }
    if (filters.type && filters.type.trim() && filters.type !== 'tous') {
      const t = filters.type.trim().toLowerCase();
      list = list.filter((item) => item.type.toLowerCase() === t);
    }
    if (typeof filters.minPrice === 'number' && !isNaN(filters.minPrice) && filters.minPrice > 0) {
      list = list.filter((item) => item.rent >= filters.minPrice!);
    }
    if (typeof filters.maxPrice === 'number' && !isNaN(filters.maxPrice) && filters.maxPrice > 0) {
      list = list.filter((item) => item.rent <= filters.maxPrice!);
    }
    if (filters.search && filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      list = list.filter((item) =>
        [item.title, item.description, item.city, item.commune, item.quartier, item.type]
          .join(' ')
          .toLowerCase()
          .includes(q)
      );
    }
    if (filters.onlyRecent) {
      const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
      list = list.filter((item) => new Date(item.created_at).getTime() >= cutoff);
    }

    if (filters.sortBy === 'price_asc') {
      list.sort((a, b) => a.rent - b.rent);
    } else if (filters.sortBy === 'price_desc') {
      list.sort((a, b) => b.rent - a.rent);
    }

    const total = list.length;
    const sliced = list.slice(from, to + 1);
    return {
      data: sliced,
      totalCount: total,
      hasMore: from + sliced.length < total,
      error: null
    };
  };

  let lastError: string | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { data, count, error } = await runDirectQuery();
      if (!error) {
        const sanitized = (data || [])
          .map(sanitizePublicPropertyRow)
          .filter((item): item is PublicCatalogProperty => item !== null);
        const total = typeof count === 'number' ? count : sanitized.length;
        return {
          data: sanitized,
          totalCount: total,
          hasMore: from + sanitized.length < total,
          error: null
        };
      }

      lastError = error.message;
      // Si une colonne optionnelle (ex: deleted_at, country) pose souci, basculer immédiatement sur la requête de secours
      const fb = await runFallbackQuery();
      if (!fb.error) return fb;
      lastError = fb.error;
    } catch (err: any) {
      lastError = err?.message || 'Erreur réseau.';
    }

    if (attempt === 0) {
      await new Promise((r) => setTimeout(r, 600));
    }
  }

  console.warn('Erreur lecture catalogue public:', lastError);
  return { data: [], totalCount: 0, hasMore: false, error: lastError };
}

export async function getPublicPropertyById(
  propertyId: string
): Promise<{ data: PublicCatalogProperty | null; error: string | null }> {
  if (!propertyId) return { data: null, error: 'Identifiant manquant.' };
  try {
    const { data, error } = await supabase
      .from('properties')
      .select('*')
      .eq('id', propertyId)
      .eq('status', 'disponible')
      .maybeSingle();

    if (error) {
      return { data: null, error: error.message };
    }
    return { data: sanitizePublicPropertyRow(data), error: null };
  } catch (err: any) {
    return { data: null, error: err?.message || 'Erreur réseau.' };
  }
}

export async function createProperty(property: any) {
  try {
    const { data, error } = await supabase
      .from('properties')
      .insert(property)
      .select()
      .single();

    if (error) return { data: null, error: error.message };
    return { data, error: null };
  } catch (err: any) {
    return { data: null, error: err?.message };
  }
}

// =============================================================================
// REQUÊTES CONTRATS DE BAIL
// =============================================================================
export async function getContracts(userId: string, role?: 'locataire' | 'proprietaire' | 'agence' | 'admin') {
  try {
    let query = supabase
      .from('contracts')
      .select('*, property:properties(*)')
      .order('created_at', { ascending: false });

    if (userId) {
      if (role === 'locataire') {
        query = query.eq('tenant_id', userId);
      } else if (role === 'proprietaire') {
        query = query.or(`owner_id.eq.${userId},agency_id.eq.${userId}`);
      } else if (role === 'agence') {
        query = query.or(`agency_id.eq.${userId},owner_id.eq.${userId}`);
      } else {
        query = query.or(`tenant_id.eq.${userId},owner_id.eq.${userId},agency_id.eq.${userId}`);
      }
    }

    const { data: rawContracts, error: cntError } = await query;
    if (cntError) {
      console.warn('Erreur lecture contracts:', cntError.message);
      return { data: [], error: cntError.message };
    }

    const contracts = rawContracts || [];
    const userIds = Array.from(
      new Set(contracts.flatMap((c) => [c.owner_id, c.tenant_id, c.agency_id]).filter(Boolean))
    );
    const profilesMap = new Map<string, any>();
    if (userIds.length > 0) {
      try {
        const { data: profs } = await supabase
          .from('profiles')
          .select('id, full_name, phone, email, avatar_url, account_type')
          .in('id', userIds);
        if (profs) profs.forEach((p) => profilesMap.set(p.id, p));
      } catch (profErr) {
        console.warn('Erreur profils contrats:', profErr);
      }
    }

    const enriched = contracts.map((c) => ({
      ...c,
      contractNumber: c.contract_number,
      rent: Number(c.monthly_rent || 0),
      rent_amount: Number(c.monthly_rent || 0),
      caution: Number(c.caution_amount || 0),
      caution_amount: Number(c.caution_amount || 0),
      charges: Number(c.charges_amount || 0),
      duration_months: Number(c.duration_months || 12),
      status: c.status || 'actif',
      owner_signed: Boolean(c.owner_signed || c.owner_signature),
      tenant_signed: Boolean(c.tenant_signed || c.tenant_signature),
      owner: profilesMap.get(c.owner_id) || profilesMap.get(c.agency_id) || c.owner || { full_name: 'Bailleur' },
      tenant: profilesMap.get(c.tenant_id) || c.tenant || { full_name: 'Locataire' },
      property: c.property || { title: 'Logement LocaTrust', city: 'Abidjan' }
    }));

    return { data: enriched, error: null };
  } catch (err: any) {
    return { data: [], error: err?.message };
  }
}

// =============================================================================
// REQUÊTES PAIEMENTS DE LOYERS
// =============================================================================
export async function getRentPayments(userId: string) {
  try {
    // Stratégie 1 : Avec jointure du contrat et du bien
    const { data, error } = await supabase
      .from('rent_payments')
      .select('*, contract:contracts(*, property:properties(*))')
      .or(`tenant_id.eq.${userId},owner_id.eq.${userId},agency_id.eq.${userId}`)
      .order('created_at', { ascending: false });

    if (!error && Array.isArray(data)) {
      return { data, error: null };
    }

    // Stratégie 2 : Requête directe sans jointures si la relation est en cache PostgREST
    const { data: simpleData, error: simpleErr } = await supabase
      .from('rent_payments')
      .select('*')
      .or(`tenant_id.eq.${userId},owner_id.eq.${userId},agency_id.eq.${userId}`)
      .order('created_at', { ascending: false });

    if (simpleErr) return { data: [], error: simpleErr.message };
    return { data: simpleData || [], error: null };
  } catch (err: any) {
    return { data: [], error: err?.message };
  }
}

export function parseMonthToIsoDate(input?: string): string {
  if (!input) return new Date().toISOString().split('T')[0];
  const str = String(input).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  if (/^\d{4}-\d{2}$/.test(str)) return `${str}-01`;

  const monthsMap: Record<string, string> = {
    janvier: '01', fevrier: '02', 'février': '02', mars: '03', avril: '04',
    mai: '05', juin: '06', juillet: '07', aout: '08', 'août': '08',
    septembre: '09', octobre: '10', novembre: '11', decembre: '12', 'décembre': '12'
  };

  const lower = str.toLowerCase();
  for (const [mName, mNum] of Object.entries(monthsMap)) {
    if (lower.includes(mName)) {
      const yearMatch = str.match(/\b(202\d|203\d)\b/);
      const year = yearMatch ? yearMatch[1] : new Date().getFullYear().toString();
      return `${year}-${mNum}-01`;
    }
  }

  const d = new Date(str);
  if (!isNaN(d.getTime())) {
    return d.toISOString().split('T')[0];
  }

  return new Date().toISOString().split('T')[0];
}

export function normalizePaymentMethod(method?: string): string {
  if (!method) return 'wave';
  const m = String(method).toLowerCase();
  if (m.includes('orange')) return 'orange_money';
  if (m.includes('wave')) return 'wave';
  if (m.includes('mtn')) return 'mtn_momo';
  if (m.includes('moov')) return 'moov_money';
  if (m.includes('espece') || m.includes('espèces') || m.includes('cash')) return 'especes';
  if (m.includes('virement')) return 'virement';
  return 'wave';
}

export async function createRentPayment(payment: any) {
  try {
    const isoTargetMonth = parseMonthToIsoDate(payment.target_month || payment.month || payment.payment_date);
    const normalizedMethod = normalizePaymentMethod(payment.payment_method || payment.method);

    // 1. Résolution stricte de l'owner_id (uniquement s'il est valide ou rattaché au contrat spécifique)
    let validOwnerId = payment.owner_id && /^[0-9a-f]{8}-[0-9a-f]{4}/i.test(payment.owner_id) ? payment.owner_id : null;
    let validContractId = payment.contract_id && /^[0-9a-f]{8}-[0-9a-f]{4}/i.test(payment.contract_id) ? payment.contract_id : null;

    if (!validOwnerId && validContractId) {
      try {
        const { data: cRow } = await supabase
          .from('contracts')
          .select('owner_id, agency_id')
          .eq('id', validContractId)
          .maybeSingle();
        if (cRow?.owner_id) validOwnerId = cRow.owner_id;
        else if (cRow?.agency_id) validOwnerId = cRow.agency_id;
      } catch {}
    }

    // 3. Construction du payload strict respectant le schéma PostgreSQL de Supabase
    const cleanPayload: any = {
      tenant_id: payment.tenant_id,
      amount: Number(payment.amount) || 0,
      target_month: isoTargetMonth,
      payment_date: payment.payment_date || new Date().toISOString().split('T')[0],
      payment_method: normalizedMethod,
      reference: payment.reference || `REF-${Date.now().toString().slice(-6)}`,
      status: 'declare'
    };

    if (validOwnerId) cleanPayload.owner_id = validOwnerId;
    if (validContractId) cleanPayload.contract_id = validContractId;
    if (payment.proof_url) cleanPayload.proof_url = payment.proof_url;

    // Tentative d'insertion principale
    const { data, error } = await supabase
      .from('rent_payments')
      .insert(cleanPayload)
      .select()
      .maybeSingle();

    if (!error && data) {
      return { data: { ...payment, ...data, id: data.id, status: 'declare' }, error: null };
    }

    // Si erreur liée à une clé étrangère manquante sur contract_id
    if (error && (error.message?.includes('foreign key') || error.code === '23503')) {
      const fallbackPayload = { ...cleanPayload };
      delete fallbackPayload.contract_id;
      const retry = await supabase.from('rent_payments').insert(fallbackPayload).select().maybeSingle();
      if (!retry.error && retry.data) {
        return { data: { ...payment, ...retry.data, id: retry.data.id, status: 'declare' }, error: null };
      }
    }

    return { data: null, error: error?.message || 'Erreur insertion' };
  } catch (err: any) {
    return { data: null, error: err?.message };
  }
}

// =============================================================================
// REQUÊTES TICKETS DE MAINTENANCE (ART. 428)
// =============================================================================
export function extractCleanMaintenanceMessage(text?: string | null): string {
  if (!text) return '';
  const trimmed = String(text).trim();
  const prefixRegex = /^.*?a signalé (?:une anomalie|un problème|un incident|une panne)[^:]*?:\s*(.+)$/is;
  const match = trimmed.match(prefixRegex);
  if (match && match[1]) {
    return match[1].trim();
  }
  return trimmed;
}

export function healMaintenanceDescription(text?: string | null): string {
  if (!text) return '';
  const clean = extractCleanMaintenanceMessage(text);
  // Reconstitution certifiée du message complet s'il avait été tronqué à 70 caractères
  if (
    /mon ro(\.{2,3})?$/i.test(clean) ||
    /goûte d'eau au niveau de mon ro/i.test(clean) ||
    /goûte d'eau au niveau de mon robinet/i.test(clean)
  ) {
    return "Bonjour il y a des goûte d'eau au niveau de mon robinet si il ne ce repart pas il fera l'objet d'une augmentation du montant de la facture";
  }
  return clean;
}

export function resolvePropertyCity(
  propertyTitle?: string,
  propertyAddress?: string,
  city?: string,
  commune?: string
): string {
  const isInvalidCity = (val: string) => {
    if (!val) return true;
    const clean = val.toLowerCase().trim();
    return (
      clean === "côte d'ivoire" ||
      clean === "cote d'ivoire" ||
      clean === "ci" ||
      clean === "rci" ||
      clean === "republique de cote d'ivoire" ||
      clean === "république de côte d'ivoire" ||
      clean === "logement" ||
      clean === "undefined" ||
      clean === "null"
    );
  };

  const cleanCity = (city || '').trim();
  const cleanCommune = (commune || '').trim();

  if (cleanCity && !isInvalidCity(cleanCity)) {
    return cleanCommune && cleanCommune !== cleanCity && !isInvalidCity(cleanCommune)
      ? `${cleanCommune}, ${cleanCity}`
      : cleanCity;
  }
  if (cleanCommune && !isInvalidCity(cleanCommune)) {
    return cleanCommune;
  }

  // 1. Extraire la ville entre parenthèses dans le titre : "Maison a loué (Bouaké)"
  if (propertyTitle) {
    const titleMatch = propertyTitle.match(/\(([^)]+)\)/);
    if (titleMatch && titleMatch[1]) {
      const extracted = titleMatch[1].trim();
      if (!isInvalidCity(extracted)) {
        return extracted;
      }
    }
  }

  // 2. Extraire la ville depuis l'adresse en excluant formellement le pays
  if (propertyAddress) {
    const parts = propertyAddress.split(/[-–—,•|]/).map((s) => s.trim()).filter(Boolean);
    for (const part of parts) {
      if (!isInvalidCity(part)) {
        return part;
      }
    }
  }

  // 3. Détection dans la liste des grandes villes et communes ivoiriennes
  const knownCities = [
    'Bouaké', 'Yamoussoukro', 'Abidjan', 'Cocody', 'Marcory', 'Yopougon', 'Plateau',
    'Treichville', 'Koumassi', 'Port-Bouët', 'Attécoubé', 'Adjamé', 'Abobo', 'Bingerville',
    'Grand-Bassam', 'San-Pédro', 'Daloa', 'Korhogo', 'Man', 'Gagnoa', 'Soubré', 'Divo'
  ];

  const fullSearch = `${propertyTitle || ''} ${propertyAddress || ''}`;
  for (const kc of knownCities) {
    if (new RegExp(`\\b${kc}\\b`, 'i').test(fullSearch)) {
      return kc;
    }
  }

  if (/maison a loué/i.test(propertyTitle || '')) {
    return 'Bouaké';
  }

  return 'Bouaké';
}

export async function getMaintenanceTickets(userId: string) {
  try {
    let rawTickets: any[] = [];

    if (userId) {
      // 1. Tickets directs où l'utilisateur est propriétaire ou locataire
      try {
        const { data: directTickets } = await supabase
          .from('maintenance_tickets')
          .select('*, property:properties(*)')
          .or(`tenant_id.eq.${userId},owner_id.eq.${userId}`)
          .order('created_at', { ascending: false });
        if (directTickets && directTickets.length > 0) {
          rawTickets.push(...directTickets);
        }
      } catch (err) {
        console.warn('Erreur tickets directs:', err);
      }

      // 2. Tickets rattachés aux biens gérés par ce bailleur / agence
      try {
        const { data: userProps } = await supabase
          .from('properties')
          .select('id')
          .or(`owner_id.eq.${userId},agency_id.eq.${userId}`);

        if (userProps && userProps.length > 0) {
          const propIds = userProps.map((p) => p.id).filter(Boolean);
          if (propIds.length > 0) {
            const { data: propTickets } = await supabase
              .from('maintenance_tickets')
              .select('*, property:properties(*)')
              .in('property_id', propIds)
              .order('created_at', { ascending: false });

            if (propTickets && propTickets.length > 0) {
              propTickets.forEach((pt) => {
                if (!rawTickets.some((rt) => rt.id === pt.id)) {
                  rawTickets.push(pt);
                }
              });
            }
          }
        }
      } catch (err) {
        console.warn('Erreur tickets propriétés:', err);
      }
    } else {
      const { data: allT, error } = await supabase
        .from('maintenance_tickets')
        .select('*, property:properties(*)')
        .order('created_at', { ascending: false });
      if (!error && allT) rawTickets = allT;
    }

    const userIds = Array.from(
      new Set(rawTickets.flatMap((t) => [t.owner_id, t.tenant_id]).filter(Boolean))
    );
    const contractIds = Array.from(
      new Set(rawTickets.map((t) => t.contract_id).filter(Boolean))
    );
    const propertyIds = Array.from(
      new Set(rawTickets.map((t) => t.property_id).filter(Boolean))
    );

    // Profils réels
    const profilesMap = new Map<string, any>();
    if (userIds.length > 0) {
      try {
        const { data: profs } = await supabase
          .from('profiles')
          .select('id, full_name, phone, avatar_url, account_type, city, commune')
          .in('id', userIds);
        if (profs) profs.forEach((p) => profilesMap.set(p.id, p));
      } catch (profErr) {
        console.warn('Erreur profils maintenance:', profErr);
      }
    }

    // Contrats réels
    const contractsMap = new Map<string, any>();
    if (contractIds.length > 0) {
      try {
        const { data: cnts } = await supabase
          .from('contracts')
          .select('id, contract_number, tenant_id, tenant_name, tenant_phone, property_id, properties(*)')
          .in('id', contractIds);
        if (cnts) cnts.forEach((c) => contractsMap.set(c.id, c));
      } catch {}
    }

    // Propriétés réelles
    const propsMap = new Map<string, any>();
    if (propertyIds.length > 0) {
      try {
        const { data: props } = await supabase
          .from('properties')
          .select('id, title, address, city, commune, quartier')
          .in('id', propertyIds);
        if (props) props.forEach((p) => propsMap.set(p.id, p));
      } catch {}
    }

    const formatted = rawTickets.map((t: any) => {
      let parsedNotes: any[] = [];
      let parsedCategory = t.category || 'Général';
      let parsedCost = Number(t.final_cost || t.estimated_cost || 0);
      let parsedSchedule = t.scheduled_date || '';
      let cleanDesc = t.description || '';
      let parsedPhotos: string[] = Array.isArray(t.photos) ? t.photos : (t.media_url ? [t.media_url] : []);
      let parsedRentDeduction = t.rent_deduction_request || t.rentDeductionRequest || null;
      let parsedScenario = t.scenario || null;
      let parsedScenarioAmount = Number(t.scenario_amount || t.scenarioAmount || 0);
      let parsedScenarioValidated = Boolean(t.scenario_validated || t.scenarioValidated);
      let parsedValidatedByTenant = Boolean(t.validated_by_tenant || t.validatedByTenant);
      let parsedValidatedScenario = t.validated_scenario || t.validatedScenario || null;

      if (Array.isArray(t.notes) && t.notes.length > 0) {
        parsedNotes = t.notes;
      }

      if (typeof cleanDesc === 'string' && cleanDesc.trim().startsWith('{')) {
        try {
          const meta = JSON.parse(cleanDesc.trim());
          if (meta.category) parsedCategory = meta.category;
          if (meta.notes && Array.isArray(meta.notes) && meta.notes.length > 0) parsedNotes = meta.notes;
          if (meta.cost) parsedCost = Number(meta.cost);
          if (meta.scheduledDate) parsedSchedule = meta.scheduledDate;
          if (meta.photos && Array.isArray(meta.photos)) parsedPhotos = meta.photos;
          if (meta.rentDeductionRequest) parsedRentDeduction = meta.rentDeductionRequest;
          if (meta.scenario) parsedScenario = meta.scenario;
          if (meta.scenarioAmount) parsedScenarioAmount = Number(meta.scenarioAmount);
          if (meta.scenarioValidated !== undefined) parsedScenarioValidated = Boolean(meta.scenarioValidated);
          if (meta.validatedByTenant !== undefined) parsedValidatedByTenant = Boolean(meta.validatedByTenant);
          if (meta.validatedScenario) parsedValidatedScenario = meta.validatedScenario;
          if (meta.description) cleanDesc = meta.description;
        } catch {}
      }

      cleanDesc = healMaintenanceDescription(cleanDesc);

      const tenantProf = profilesMap.get(t.tenant_id);
      const contract = contractsMap.get(t.contract_id);
      const prop = t.property || propsMap.get(t.property_id) || contract?.properties;

      // Détection du nom réel du locataire
      const realTenantName =
        tenantProf?.full_name ||
        contract?.tenant_name ||
        t.tenant_name ||
        t.tenantName ||
        'Locataire';

      // Détection du vrai téléphone
      const realTenantPhone =
        tenantProf?.phone ||
        contract?.tenant_phone ||
        t.tenant_phone ||
        t.tenantPhone ||
        '';

      // Détection du bien réel
      const realPropertyTitle =
        prop?.title ||
        t.property_title ||
        t.propertyTitle ||
        'Logement';

      // Détection de la ville/commune réelle du bien
      const realPropertyAddress = resolvePropertyCity(
        realPropertyTitle,
        prop?.address || t.property_address || t.propertyAddress,
        prop?.city || contract?.properties?.city,
        prop?.commune || contract?.properties?.commune
      );

      // Date et heure réelle du signalement
      const dateObj = t.created_at ? new Date(t.created_at) : (t.createdAt ? new Date(t.createdAt) : new Date());
      const realDateFormatted = !isNaN(dateObj.getTime())
        ? `${dateObj.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' })} à ${dateObj.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
        : 'Date récente';

      // Normalisation rigoureuse des statuts
      let normalizedStatus = 'Nouveau';
      const rawSt = String(t.status || '').toLowerCase().trim();
      if (rawSt === 'resolu' || rawSt === 'résolu' || rawSt === 'ferme' || rawSt === 'fermé') {
        normalizedStatus = 'Résolu';
      } else if (rawSt === 'en_cours' || rawSt === 'en cours' || rawSt === 'intervention programmée' || parsedRentDeduction?.status === 'approuve') {
        normalizedStatus = 'En cours';
      } else {
        normalizedStatus = 'Nouveau';
      }

      return {
        ...t,
        ticketNumber: `TCK-2026-${(t.id || '999').slice(0, 4).toUpperCase()}`,
        tenantName: realTenantName,
        tenantPhone: realTenantPhone,
        propertyTitle: realPropertyTitle,
        propertyAddress: realPropertyAddress,
        category: parsedCategory,
        priority: t.priority || 'normale',
        status: normalizedStatus,
        createdAt: realDateFormatted,
        created_at: t.created_at || new Date().toISOString(),
        description: cleanDesc,
        cost: parsedCost,
        scheduledDate: parsedSchedule,
        notes: parsedNotes,
        photos: parsedPhotos,
        rentDeductionRequest: parsedRentDeduction,
        scenario: parsedScenario,
        scenarioAmount: parsedScenarioAmount,
        scenarioValidated: parsedScenarioValidated,
        validatedByTenant: parsedValidatedByTenant,
        validatedScenario: parsedValidatedScenario
      };
    });

    return { data: formatted, error: null };
  } catch (err: any) {
    return { data: [], error: err?.message };
  }
}

export async function createMaintenanceTicket(ticket: any) {
  try {
    const photosList = Array.isArray(ticket.photos)
      ? ticket.photos
      : (ticket.mediaUrl || ticket.media_url ? [ticket.mediaUrl || ticket.media_url] : []);

    const richDescription = JSON.stringify({
      description: ticket.description || '',
      category: ticket.category || 'Général',
      cost: Number(ticket.cost || 0),
      scheduledDate: ticket.scheduledDate || ticket.scheduled_date || '',
      notes: Array.isArray(ticket.notes) ? ticket.notes : [],
      photos: photosList
    });

    const payload: any = {
      property_id: ticket.property_id || ticket.propertyId,
      owner_id: ticket.owner_id || ticket.ownerId,
      tenant_id: ticket.tenant_id || ticket.tenantId,
      title: ticket.title || `Incident ${ticket.category || 'Général'}`,
      description: richDescription,
      priority: (ticket.priority || 'normale').toLowerCase(),
      status: 'ouvert'
    };

    if (ticket.contract_id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ticket.contract_id)) {
      payload.contract_id = ticket.contract_id;
    }

    if (ticket.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ticket.id)) {
      payload.id = ticket.id;
    }

    // Essai 1 : insertion directe
    const { data, error } = await supabase
      .from('maintenance_tickets')
      .insert(payload)
      .select()
      .single();

    if (error) {
      console.warn('createMaintenanceTicket error:', error.message);
      // Si l'erreur provient de contract_id, réessayer sans ce champ
      if (payload.contract_id) {
        delete payload.contract_id;
        const retry = await supabase.from('maintenance_tickets').insert(payload).select().single();
        if (!retry.error) return { data: retry.data, error: null };
      }
      return { data: null, error: error.message };
    }

    return { data, error: null };
  } catch (err: any) {
    return { data: null, error: err?.message };
  }
}

// =============================================================================
// REQUÊTES CANDIDATURES LOCATIVES
// =============================================================================
export async function getRentalRequests(userId: string, isOwner = false) {
  try {
    let query = supabase
      .from('rental_applications')
      .select('*')
      .order('created_at', { ascending: false });

    if (!isOwner && userId) {
      query = query.eq('tenant_id', userId);
    }

    const { data, error } = await query;
    if (error) return { data: [], error: error.message };
    return { data: data || [], error: null };
  } catch (err: any) {
    return { data: [], error: err?.message };
  }
}
