import React, { useState, useEffect, useRef, useMemo } from 'react';
import { supabase } from '@/src/lib/supabase';
import { KpiGridSkeleton, PriorityNotificationSkeleton } from '@/components/common/SkeletonLoader';
import { TopProgressBar } from '@/components/common/TopProgressBar';
import {
  Building2,
  Users,
  Wallet,
  AlertTriangle,
  Plus,
  ArrowRight,
  TrendingUp,
  FileText,
  CreditCard,
  Send,
  BarChart3,
  CheckCircle2,
  Clock,
  Wrench,
  ShieldCheck,
  Calendar,
  Layers,
  Sparkles,
  ArrowUpRight,
  ChevronRight,
  Info,
  ShieldAlert
} from 'lucide-react';
import { formatFCFA } from '@/lib/utils';
import { useAuth } from '@/src/context/AuthContext';
import { Link } from 'react-router-dom';
import {
  getActiveReferenceYear,
  getAvailableYears,
  getCurrentAccountingYear,
  setSelectedViewingYear,
  generateSyntheticYearRecords
} from '@/lib/reports/accountingHistoryStore';
import { computePortfolioRentMetrics, checkAndNotifyExhaustedAdvances, FRENCH_MONTHS } from '@/lib/payments/rentScheduleEngine';
import { fetchRealAccountingData, RealAccountingDataset, purgeAllFictitiousData, isFictitiousOrTestReference } from '@/lib/reports/accountingRealDataStore';
import { calculateQuotaFromDataset, getQuotaPrice } from '@/lib/quotaEngine';
import { getUnifiedReceipts } from '@/lib/receiptsStore';

interface ProprietaireDashboardViewProps {
  onNavigateTab: (tabId: string) => void;
  onOpenAddProperty: () => void;
  onOpenCreateContract?: () => void;
  onOpenConfirmPayment: () => void;
  onOpenSendReminder: () => void;
  onOpenAddPaymentAccount: () => void;
  onSelectContract: (id: string) => void;
  userRole?: 'proprietaire' | 'agence';
  userName?: string;
  isDemo?: boolean;
}

export const ProprietaireDashboardView: React.FC<ProprietaireDashboardViewProps> = ({
  onNavigateTab,
  onOpenAddProperty,
  onOpenCreateContract,
  onOpenConfirmPayment,
  onOpenSendReminder,
  onOpenAddPaymentAccount,
  onSelectContract,
  userRole = 'proprietaire',
  userName,
  isDemo = false
}) => {
  const { user, profile } = useAuth();
  const [selectedYear, setSelectedYear] = useState(() => getActiveReferenceYear());

  const [isLoading, setIsLoading] = useState<boolean>(!isDemo);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const hasLoadedOnceRef = useRef<boolean>(false);
  const [realProps, setRealProps] = useState<any[]>([]);
  const [realContracts, setRealContracts] = useState<any[]>([]);
  const [realPayments, setRealPayments] = useState<any[]>([]);
  const [realApplications, setRealApplications] = useState<any[]>([]);
  const [realAccountingDataset, setRealAccountingDataset] = useState<RealAccountingDataset | null>(null);
  const [dbReceiptRefs, setDbReceiptRefs] = useState<string[]>([]);
  const isFetchingRef = React.useRef(false);

  const knownReceiptRefs = useMemo(() => {
    const refs = new Set<string>();
    dbReceiptRefs.forEach(r => {
      if (r) refs.add(String(r).trim().toLowerCase());
    });
    if (typeof window !== 'undefined') {
      try {
        const unifiedRcps = getUnifiedReceipts(user?.id);
        unifiedRcps.forEach((r: any) => {
          if (r.receipt_number) refs.add(String(r.receipt_number).trim().toLowerCase());
          if (r.receiptNumber) refs.add(String(r.receiptNumber).trim().toLowerCase());
          if (r.payment_id) refs.add(String(r.payment_id).trim().toLowerCase());
          if (r.id) refs.add(String(r.id).trim().toLowerCase());
          if (r.reference) refs.add(String(r.reference).trim().toLowerCase());
          if (r.token) refs.add(String(r.token).trim().toLowerCase());
          const cKey = String(r.contract_id || r.contract_number || '').trim().toLowerCase();
          const pKey = String(r.period_covered || r.target_month || '').trim().toLowerCase();
          if (cKey && pKey) refs.add(`${cKey}_${pKey}`);
        });
      } catch { }
    }
    return refs;
  }, [dbReceiptRefs, user?.id]);

  const showSkeleton = isLoading && !hasLoadedOnceRef.current;

  const fetchDashboardData = async (isBackground = false) => {
    if (isDemo || isFetchingRef.current) return;
    purgeAllFictitiousData();
    isFetchingRef.current = true;
    if (hasLoadedOnceRef.current || isBackground) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    try {
      let loadedPayments: any[] = [];
      let loadedApps: any[] = [];
      const currentUserId = user?.id;
      const isMine = (x: any) =>
        Boolean(currentUserId && x && (x.owner_id === currentUserId || x.agency_id === currentUserId));

      // 1. Biens immobiliers
      let finalProps: any[] = [];
      if (currentUserId) {
        try {
          const { data: propsData } = await supabase
            .from('properties')
            .select('*')
            .or(`owner_id.eq.${currentUserId},agency_id.eq.${currentUserId}`)
            .is('deleted_at', null);
          if (propsData) finalProps = propsData;
        } catch { }

        if (finalProps.length === 0 && typeof window !== 'undefined') {
          try {
            const raw = localStorage.getItem('locatrust_properties');
            if (raw) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed)) {
                finalProps = parsed.filter(isMine);
              }
            }
          } catch { }
        }
      }
      setRealProps(finalProps);

      // 2. Contrats actifs (Supabase + localStorage + notifications de signature locataire)
      let finalContracts: any[] = [];
      const signedByNotifNums = new Set<string>();
      const signedByNotifSigs = new Map<string, string>();
      if (currentUserId) {
        try {
          const { data: ownerNotifs } = await supabase
            .from('notifications')
            .select('title, message, description, content, data, payload')
            .eq('user_id', currentUserId)
            .order('created_at', { ascending: false })
            .limit(40);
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
                const cNumData = p.contractNumber || p.contract_number;
                if (cNumData) {
                  signedByNotifNums.add(String(cNumData).trim());
                  signedByNotifSigs.set(String(cNumData).trim(), sigUrl);
                }
                const m = bodyStr.match(/(LT-\d{4}-[A-Z0-9-]+)/i);
                if (m && m[1]) {
                  signedByNotifNums.add(m[1].trim());
                  signedByNotifSigs.set(m[1].trim(), sigUrl);
                }
              }
            });
          }
        } catch { }

        try {
          const { data: contractsData } = await supabase
            .from('contracts')
            .select('*')
            .or(`owner_id.eq.${currentUserId},agency_id.eq.${currentUserId}`);
          if (contractsData) {
            finalContracts = contractsData.map((c: any) => {
              const cNum = c.contract_number || c.id;
              const sigStr = c.tenant_signature || c.tenant_signature_url || (cNum ? signedByNotifSigs.get(cNum) : '') || '';
              const isSigned = Boolean((typeof sigStr === 'string' && sigStr.length > 15) || c.status === 'actif' || c.tenant_signed);
              const isTerm = c.status === 'termine' || c.status === 'resilie' || c.status === 'cloture';
              return {
                ...c,
                status: isTerm ? 'termine' : (isSigned ? 'actif' : 'en_attente'),
                tenant_signed: isSigned,
                tenant_signature: isSigned ? sigStr : null
              };
            });
          }
        } catch { }

        if (typeof window !== 'undefined') {
          try {
            const rawContracts = localStorage.getItem('locatrust_contracts');
            if (rawContracts) {
              const parsed = JSON.parse(rawContracts);
              if (Array.isArray(parsed)) {
                parsed.filter(isMine).forEach((c: any) => {
                  const cNum = c.contract_number || c.id;
                  const sigStr = c.tenant_signature || c.tenant_signature_url || (cNum ? signedByNotifSigs.get(cNum) : '') || '';
                  const isSigned = Boolean((typeof sigStr === 'string' && sigStr.length > 15) || c.status === 'actif' || c.tenant_signed);
                  const isTerm = c.status === 'termine' || c.status === 'resilie' || c.status === 'cloture';
                  const normalizedC = {
                    ...c,
                    status: isTerm ? 'termine' : (isSigned ? 'actif' : 'en_attente'),
                    tenant_signed: isSigned
                  };
                  const existingIdx = finalContracts.findIndex(fc => fc.id === c.id || fc.contract_number === c.contract_number);
                  if (existingIdx === -1) {
                    finalContracts.push(normalizedC);
                  } else if (isSigned && finalContracts[existingIdx].status !== 'termine') {
                    finalContracts[existingIdx] = { ...finalContracts[existingIdx], status: 'actif', tenant_signed: true };
                  }
                });
              }
            }
            // Vérification des candidatures avec une vraie signature locataire
            const rawApps = localStorage.getItem('locatrust_rental_applications');
            if (rawApps) {
              const apps = JSON.parse(rawApps);
              if (Array.isArray(apps)) {
                apps.filter((a: any) => {
                  const sig = a.tenant_signature_url || a.documents?.tenant_signature_url || (a.contract_number ? signedByNotifSigs.get(a.contract_number) : '');
                  return Boolean((typeof sig === 'string' && sig.length > 15) || a.status === 'contrat_actif' || a.documents?.contract_status === 'contrat_actif') && isMine(a);
                }).forEach((a: any) => {
                  if (a.contract_number && !finalContracts.some(fc => fc.contract_number === a.contract_number || fc.id === a.id)) {
                    finalContracts.push({
                      id: a.id,
                      contract_number: a.contract_number,
                      property_id: a.property_id,
                      tenant_id: a.tenant_id,
                      monthly_rent: Number(a.monthly_rent || a.rent_amount || a.rent || 0),
                      caution_amount: Number(a.caution_amount || 0),
                      status: 'actif',
                      tenant_signed: true
                    });
                  }
                });
              }
            }
          } catch { }
        }
      }
      setRealContracts(finalContracts);

      // 3. Règlements de loyers (Supabase + /api/sync + registre unifié des reçus)
      if (currentUserId) {
        const currentReceiptRefs = new Set<string>();
        const serverRefs: string[] = [];
        try {
          const { data: recData } = await supabase
            .from('receipts')
            .select('*')
            .or(`owner_id.eq.${currentUserId},agency_id.eq.${currentUserId}`);
          if (recData && Array.isArray(recData)) {
            recData.forEach((r: any) => {
              if (r.receipt_number) { currentReceiptRefs.add(r.receipt_number); serverRefs.push(r.receipt_number); }
              if (r.receiptNumber) { currentReceiptRefs.add(r.receiptNumber); serverRefs.push(r.receiptNumber); }
              if (r.payment_id) { currentReceiptRefs.add(r.payment_id); serverRefs.push(r.payment_id); }
              if (r.id) { currentReceiptRefs.add(r.id); serverRefs.push(r.id); }
            });
          }
        } catch { }

        if (serverRefs.length > 0) {
          setDbReceiptRefs(serverRefs);
        }

        if (typeof window !== 'undefined') {
          try {
            const unifiedRcps = getUnifiedReceipts(currentUserId);
            unifiedRcps.forEach((r: any) => {
              if (r.receipt_number) currentReceiptRefs.add(r.receipt_number);
              if (r.receiptNumber) currentReceiptRefs.add(r.receiptNumber);
              if (r.payment_id) currentReceiptRefs.add(r.payment_id);
              if (r.id) currentReceiptRefs.add(r.id);
              if (r.reference) currentReceiptRefs.add(r.reference);
              if (r.token) currentReceiptRefs.add(r.token);
              const cKey = String(r.contract_id || r.contract_number || '').trim();
              const pKey = String(r.period_covered || r.target_month || '').trim();
              if (cKey && pKey) currentReceiptRefs.add(`${cKey}_${pKey}`);
            });
          } catch { }
        }

        try {
          const { data: paymentsData } = await supabase
            .from('rent_payments')
            .select('*')
            .or(`owner_id.eq.${currentUserId},agency_id.eq.${currentUserId}`);
          if (paymentsData && paymentsData.length > 0) {
            paymentsData.forEach(sp => {
              const idx = loadedPayments.findIndex(p => p.id === sp.id || (sp.reference && p.reference === sp.reference));
              if (idx === -1) loadedPayments.push(sp);
              else loadedPayments[idx] = { ...loadedPayments[idx], ...sp };
            });
          }
        } catch { }

        // Synchronisation avec /api/sync (Source de vérité centrale multi-appareils)
        try {
          const syncRes = await fetch(`/api/sync?userId=${encodeURIComponent(currentUserId)}`);
          if (syncRes.ok) {
            const syncJson = await syncRes.json();
            const sData = syncJson?.data || syncJson;
            if (Array.isArray(sData?.payments)) {
              sData.payments.forEach((sp: any) => {
                const isMinePmt = sp.owner_id === currentUserId || sp.agency_id === currentUserId || (!sp.owner_id && isMine(sp));
                if (isMinePmt) {
                  const idx = loadedPayments.findIndex(p => p.id === sp.id || (sp.reference && p.reference === sp.reference));
                  if (idx === -1) {
                    loadedPayments.push(sp);
                  } else {
                    const existing = loadedPayments[idx];
                    const spIsAdvanced =
                      (sp.status === 'confirme' || sp.status === 'en_attente_signature_locataire') ||
                      Boolean(sp.owner_signature_url || sp.tenant_signature_url);
                    loadedPayments[idx] = {
                      ...existing,
                      ...sp,
                      status: spIsAdvanced ? (sp.status || existing.status) : existing.status,
                      owner_signature_url: sp.owner_signature_url || existing.owner_signature_url,
                      tenant_signature_url: sp.tenant_signature_url || existing.tenant_signature_url
                    };
                  }
                }
              });
            }
            if (Array.isArray(sData?.receipts)) {
              sData.receipts.forEach((sr: any) => {
                const rNum = sr.receipt_number || sr.receiptNumber;
                if (rNum) {
                  currentReceiptRefs.add(rNum);
                  serverRefs.push(rNum);
                }
              });
            }
          }
        } catch { }

        if (serverRefs.length > 0) {
          setDbReceiptRefs(Array.from(new Set(serverRefs)));
        }

        if (typeof window !== 'undefined') {
          try {
            const rawPmts = localStorage.getItem('locatrust_rent_payments');
            if (rawPmts) {
              const parsedPmts = JSON.parse(rawPmts);
              if (Array.isArray(parsedPmts)) {
                parsedPmts.filter(isMine).forEach(lp => {
                  const idx = loadedPayments.findIndex(p => p.id === lp.id || (lp.reference && p.reference === lp.reference));
                  if (idx === -1) {
                    loadedPayments.push(lp);
                  } else {
                    const existing = loadedPayments[idx];
                    // Règle 6 : Ne jamais rétrograder un statut avancé
                    const shouldPreserveStatus =
                      (existing.status === 'confirme' || existing.status === 'en_attente_signature_locataire') &&
                      lp.status === 'declare';
                    loadedPayments[idx] = {
                      ...existing,
                      ...lp,
                      status: shouldPreserveStatus ? existing.status : (lp.status || existing.status),
                      owner_signature_url: existing.owner_signature_url || lp.owner_signature_url,
                      tenant_signature_url: existing.tenant_signature_url || lp.tenant_signature_url
                    };
                  }
                });
              }
            }
          } catch { }
        }

        // Normalisation stricte : filtrer les paiements annulés, montants fictifs et sceller les paiements confirmés
        loadedPayments = loadedPayments
          .filter(p => {
            if (!p || p.status === 'annule' || p.status === 'supprime') return false;
            const amt = Number(String(p.amount || 0).replace(/[\s\u00A0,]/g, ''));
            if (amt <= 0 || amt > 200000 || isNaN(amt)) return false;
            return true;
          })
          .map((p: any) => {
          const refLower = String(p.reference || p.receipt_number || p.id || '').trim().toLowerCase();
          const hasRec =
            currentReceiptRefs.has(p.reference) ||
            currentReceiptRefs.has(p.receipt_number) ||
            currentReceiptRefs.has(p.id) ||
            (refLower && knownReceiptRefs.has(refLower));
          const isBothSigned = Boolean(
            (p.owner_signature_url || p.ownerSignatureUrl) &&
            (p.tenant_signature_url || p.tenantSignatureUrl)
          );
          const isConfirmedStatus = p.status === 'confirme' || p.status === 'valide' || p.status === 'certifie';
          if (hasRec || isBothSigned || isConfirmedStatus) {
            return { ...p, status: 'confirme', is_confirmed: true };
          }
          if (p.owner_signature_url || p.ownerSignatureUrl) {
            return { ...p, status: 'en_attente_signature_locataire' };
          }
          return p;
        });

        // Dédoublonnage canonique absolu de loadedPayments
        const dedupPaymentsMap = new Map<string, any>();
        const pmtRefToKey = new Map<string, string>();
        loadedPayments.forEach(p => {
          const pRef = String(p.receipt_number || p.reference || '').trim();
          const pId = String(p.id || '').trim();
          const primaryKey = pRef || pId;
          if (!primaryKey) return;

          const existingKey = (pRef && pmtRefToKey.get(pRef)) || (pId && pmtRefToKey.get(pId));
          if (!existingKey || !dedupPaymentsMap.has(existingKey)) {
            dedupPaymentsMap.set(primaryKey, p);
            if (pRef) pmtRefToKey.set(pRef, primaryKey);
            if (pId) pmtRefToKey.set(pId, primaryKey);
          } else {
            const existing = dedupPaymentsMap.get(existingKey);
            const isConfirmed = existing.status === 'confirme' || p.status === 'confirme';
            dedupPaymentsMap.set(existingKey, {
              ...existing,
              ...p,
              status: isConfirmed ? 'confirme' : (p.status || existing.status),
              owner_signature_url: p.owner_signature_url || existing.owner_signature_url,
              tenant_signature_url: p.tenant_signature_url || existing.tenant_signature_url
            });
            if (pRef) pmtRefToKey.set(pRef, existingKey);
            if (pId) pmtRefToKey.set(pId, existingKey);
          }
        });
        loadedPayments = Array.from(dedupPaymentsMap.values());
      }
      setRealPayments(loadedPayments);

      // Règle fondamentale : vérifier l'épuisement des avances et notifier les locataires si nécessaire
      try {
        checkAndNotifyExhaustedAdvances(finalContracts, loadedPayments, new Date());
      } catch (advErr) {
        console.warn('Vérification avances épuisées:', advErr);
      }

      // 4. Candidatures de location (Supabase + /api/sync + localStorage)
      let finalApps: any[] = [...loadedApps];
      if (currentUserId) {
        const myPropIds = new Set(finalProps.map((p: any) => p.id));
        const isMyApp = (a: any) =>
          Boolean(
            a &&
            (a.owner_id === currentUserId ||
              a.agency_id === currentUserId ||
              (a.property_id && myPropIds.has(a.property_id)))
          );

        try {
          const { data: appsData } = await supabase
            .from('rental_applications')
            .select('*')
            .or(`owner_id.eq.${currentUserId},agency_id.eq.${currentUserId}`);
          if (appsData && appsData.length > 0) {
            appsData.forEach((sa: any) => {
              if (!finalApps.some((fa: any) => fa.id === sa.id)) {
                finalApps.push(sa);
              }
            });
          }
        } catch { }

        if (typeof window !== 'undefined') {
          try {
            const rawApps = localStorage.getItem('locatrust_rental_applications');
            if (rawApps) {
              const parsedApps = JSON.parse(rawApps);
              if (Array.isArray(parsedApps)) {
                parsedApps.filter(isMyApp).forEach((la: any) => {
                  if (!finalApps.some((fa: any) => fa.id === la.id)) {
                    finalApps.push(la);
                  }
                });
              }
            }
          } catch { }
        }
      }
      setRealApplications(finalApps);

      // 5. Synthèse comptable unifiée (Supabase)
      try {
        const dataset = await fetchRealAccountingData(user?.id, selectedYear);
        setRealAccountingDataset(dataset);
      } catch (accErr) {
        console.warn('Dashboard accounting dataset notice:', accErr);
      }
    } catch (err) {
      console.warn('Dashboard live fetch notice:', err);
    } finally {
      isFetchingRef.current = false;
      hasLoadedOnceRef.current = true;
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();

    // Écouteurs d'événements debouncés pour mise à jour instantanée sans avalanche de requêtes
    let updateDebounceTimer: any = null;
    const handleLiveUpdate = () => {
      if (updateDebounceTimer) clearTimeout(updateDebounceTimer);
      updateDebounceTimer = setTimeout(() => {
        fetchDashboardData(true);
      }, 300);
    };

    const handleYearChanged = (e: any) => {
      setSelectedYear(e.detail?.year || getActiveReferenceYear());
    };

    window.addEventListener('locatrust:properties-updated', handleLiveUpdate);
    window.addEventListener('locatrust:applications-updated', handleLiveUpdate);
    window.addEventListener('locatrust:contracts-updated', handleLiveUpdate);
    window.addEventListener('locatrust:payments-updated', handleLiveUpdate);
    window.addEventListener('locatrust:receipts_updated', handleLiveUpdate);
    window.addEventListener('locatrust:cautions_updated', handleLiveUpdate);
    window.addEventListener('locatrust:year_changed', handleYearChanged);

    return () => {
      if (updateDebounceTimer) clearTimeout(updateDebounceTimer);
      window.removeEventListener('locatrust:properties-updated', handleLiveUpdate);
      window.removeEventListener('locatrust:applications-updated', handleLiveUpdate);
      window.removeEventListener('locatrust:contracts-updated', handleLiveUpdate);
      window.removeEventListener('locatrust:payments-updated', handleLiveUpdate);
      window.removeEventListener('locatrust:receipts_updated', handleLiveUpdate);
      window.removeEventListener('locatrust:cautions_updated', handleLiveUpdate);
      window.removeEventListener('locatrust:year_changed', handleYearChanged);
    };
  }, [user?.id, isDemo]);

  // Synchronisation avec l'année du profil Supabase
  useEffect(() => {
    if (profile?.accounting_year) {
      setSelectedYear(profile.accounting_year);
    }
  }, [profile?.accounting_year]);

  // Re-synchronisation réactive immédiate de la comptabilité dès que l'exercice change
  useEffect(() => {
    if (!user?.id || isDemo) return;
    let isCancelled = false;
    fetchRealAccountingData(user.id, selectedYear)
      .then((dataset) => {
        if (!isCancelled && dataset) {
          setRealAccountingDataset(dataset);
        }
      })
      .catch((err) => {
        console.warn('Error fetching accounting dataset for year:', selectedYear, err);
      });
    return () => {
      isCancelled = true;
    };
  }, [user?.id, selectedYear, isDemo]);

  const handleYearChange = async (newYear: string) => {
    if (!newYear || Number(newYear) < 2026) return;
    setSelectedYear(newYear);
    setSelectedViewingYear(newYear);
    if (!isDemo && user?.id) {
      try {
        const dataset = await fetchRealAccountingData(user.id, newYear);
        if (dataset) {
          setRealAccountingDataset(dataset);
        }
      } catch (err) {
        console.warn('Failed to load accounting data for year:', newYear, err);
      }
    }
  };

  // Calculs dynamiques unifiés basés sur computePortfolioRentMetrics (Règles 1 à 10)
  const portfolioMetrics = computePortfolioRentMetrics(realProps, realContracts, realPayments, new Date());

  // Calcul officiel du quota basé uniquement sur les biens distincts possédant un contrat actif
  const quotaSummary = calculateQuotaFromDataset({
    properties: realProps,
    contracts: realContracts,
    applications: realApplications,
    ownerId: userRole === 'proprietaire' ? user?.id : undefined,
    agencyId: userRole === 'agence' ? user?.id : undefined
  });

  const totalProps = isDemo ? 12 : quotaSummary.managedPropertiesCount;
  const activeProps = isDemo ? 7 : quotaSummary.billablePropertiesCount;
  const inactiveProps = isDemo ? 5 : quotaSummary.vacantPropertiesCount;
  const activeContractsCount = isDemo ? 7 : quotaSummary.activeContractsCount;
  const currentQuotaPrice = isDemo ? getQuotaPrice(7).price : quotaSummary.quotaPrice;

  const activeContracts = realContracts.filter(c => c.status === 'actif' || c.status === 'contrat_actif' || c.status === 'signe');
  const totalTenants = isDemo ? 7 : portfolioMetrics.totalTenantsCount;

  const rentMetrics = isDemo ? {
    expected: 2800000,
    collected: 2450000,
    advance: 0,
    late: 350000
  } : {
    expected: portfolioMetrics.totalExpectedRentCurrentMonth,
    collected: portfolioMetrics.totalCollectedRentCurrentMonth,
    advance: portfolioMetrics.totalAdvanceRent,
    late: portfolioMetrics.totalLateRent
  };

  const cautionMetrics = isDemo ? {
    expected: 5600000,
    held: 4900000
  } : {
    expected: activeContracts.length > 0
      ? activeContracts.reduce((sum, c) => sum + (Number(c.caution_amount || c.caution) || 0), 0)
      : 0,
    held: activeContracts.length > 0
      ? activeContracts.reduce((sum, c) => sum + (Number(c.caution_amount || c.caution) || 0), 0)
      : 0
  };

  const maintenanceMetrics = isDemo ? {
    month: 45000,
    year: 285000
  } : {
    month: realAccountingDataset?.synthesis?.depensesMaintenance || 0,
    year: realAccountingDataset?.synthesis?.depensesMaintenance || 0
  };

  // DONNÉES ANNUELLES DE L'EXERCICE (Tableau comptable mensuel unifié réactif - Données 100% réelles)
  const annualData2026 = useMemo(() => {
    return (
      realAccountingDataset?.monthlyBreakdown?.map((m) => ({
        month: m.monthName,
        expected: m.expectedRent,
        collected: m.collectedRent,
        late: m.lateRent,
        maintenance: m.maintenanceExpense,
        cautionRefunded: m.cautionRefunded,
        otherExpenses: m.otherExpenses
      })) || []
    );
  }, [realAccountingDataset]);

  // Calculs totaux annuels
  const annualTotals = useMemo(() => {
    return annualData2026.reduce(
      (acc, m) => {
        const totalIn = m.collected;
        const totalOut = m.maintenance + m.cautionRefunded + m.otherExpenses;
        const net = totalIn - totalOut;
        return {
          expected: acc.expected + m.expected,
          collected: acc.collected + m.collected,
          late: acc.late + m.late,
          maintenance: acc.maintenance + m.maintenance,
          cautionRefunded: acc.cautionRefunded + m.cautionRefunded,
          totalIn: acc.totalIn + totalIn,
          totalOut: acc.totalOut + totalOut,
          net: acc.net + net,
        };
      },
      { expected: 0, collected: 0, late: 0, maintenance: 0, cautionRefunded: 0, totalIn: 0, totalOut: 0, net: 0 }
    );
  }, [annualData2026]);

  const netMetrics = isDemo ? {
    month: 2405000,
    year: annualTotals.net
  } : {
    month: rentMetrics.collected - maintenanceMetrics.month,
    year: annualTotals.net
  };

  const isVerified = profile?.verification_status === 'verifie';

  const displayName =
    userName ||
    profile?.full_name ||
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.email?.split('@')[0] ||
    (userRole === 'agence' ? "Mon Agence" : "Bailleur");

  return (
    <div className="flex flex-col gap-6 w-full animate-fadeIn pb-12 font-sans relative">
      {/* Barre fine de progression en arrière-plan (Phase 1) */}
      <TopProgressBar active={isRefreshing} />

      {/* 1. TOP BANNER GREETING AVEC ACTIONS RAPIDES ÉPURÉES */}
      <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-black text-slate-900 tracking-tight">
              Bonjour, {displayName}
            </h1>
            <span className="text-xl">👋</span>
            {isVerified && (
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-black flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>{userRole === 'agence' ? "Agence Agréée par l'Admin" : "Bailleur Certifié par l'Admin"}</span>
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 font-medium">
            Tableau de bord de gestion locative certifiée LocaTrust • Données temps réel
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={onOpenAddProperty}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-md shadow-blue-600/20 transition-all active:scale-95 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Ajouter un bien</span>
          </button>
        </div>
      </div>


      {/* 1.B. NOTIFICATIONS PRIORITAIRES DASHBOARD DYNAMIQUES */}
      {showSkeleton ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <PriorityNotificationSkeleton />
          <PriorityNotificationSkeleton />
        </div>
      ) : (() => {
        // Demandes réelles en attente (exclure toute demande refusée ou dont le logement est déjà loué/attribué)
        const activeContractPropIds = new Set(
          (realContracts || [])
            .filter((c: any) => c.status === 'actif' || c.status === 'contrat_actif')
            .map((c: any) => String(c.property_id || c.property?.id || '').trim())
            .filter(Boolean)
        );
        const activeContractPropTitles = new Set(
          (realContracts || [])
            .filter((c: any) => c.status === 'actif' || c.status === 'contrat_actif')
            .map((c: any) => String(c.property_title || c.property?.title || '').trim().toLowerCase())
            .filter(Boolean)
        );
        const rentedPropIds = new Set(
          (realProps || [])
            .filter((pr: any) => pr.status === 'loue' || pr.status === 'desactive' || Boolean(pr.deleted_at))
            .map((pr: any) => String(pr.id || '').trim())
            .filter(Boolean)
        );
        const pendingApps = realApplications.filter((a: any) => {
          if (a.status !== 'en_attente') return false;
          const pId = String(a.property_id || '').trim();
          const pTitle = String(a.property_title || '').trim().toLowerCase();
          if (pId && (activeContractPropIds.has(pId) || rentedPropIds.has(pId))) return false;
          if (!pId && pTitle && activeContractPropTitles.has(pTitle)) return false;
          return true;
        });
        // Paiements réels en attente (exclure formellement les règlements validés, scellés, de test ou ayant déjà une quittance générée)
        const pendingPayments = realPayments.filter((p: any) => {
          if (p.status === 'annule' || p.status === 'supprime' || p.status === 'refuse' || p.status === 'rejete') return false;
          const ref = String(p.reference || p.receipt_number || p.receiptNumber || p.id || '').trim();
          if (isFictitiousOrTestReference(ref) || isFictitiousOrTestReference(p.id)) return false;
          const amt = Number(String(p.amount || 0).replace(/[\s\u00A0,]/g, ''));
          if (amt <= 0 || amt > 200000 || isNaN(amt)) return false;
          if (p.receipt_number || p.receiptNumber || p.owner_signature_url || p.ownerSignatureUrl) return false;
          if (p.status === 'confirme' || p.status === 'valide' || p.status === 'certifie' || p.status === 'paye') return false;
          if (p.status === 'en_attente_signature_locataire') return false;
          if (ref && (knownReceiptRefs.has(ref) || knownReceiptRefs.has(ref.toLowerCase()) || knownReceiptRefs.has(ref.toUpperCase()))) return false;
          const contractKey = String(p.contract_id || p.contract?.id || p.contract_number || '').trim().toLowerCase();
          const periodKey = String(p.target_month || p.period_covered || '').trim().toLowerCase();
          if (contractKey && periodKey && knownReceiptRefs.has(`${contractKey}_${periodKey}`)) return false;
          // Si le contrat a déjà un paiement confirmé ou en attente locataire, ne pas afficher de notification de déclaration
          const hasConfirmedForContract = realPayments.some((other: any) => {
            if (other.id === p.id || (p.reference && other.reference === p.reference)) return false;
            const otherCKey = String(other.contract_id || other.contract?.id || other.contract_number || '').trim().toLowerCase();
            return (otherCKey === contractKey || other.property_id === p.property_id) &&
                   (other.status === 'confirme' || other.status === 'en_attente_signature_locataire' || Boolean(other.receipt_number));
          });
          if (hasConfirmedForContract) return false;
          return p.status === 'declare';
        });

        if (pendingApps.length === 0 && pendingPayments.length === 0) return null;

        return (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {pendingApps.length > 0 && (
              <div className="bg-gradient-to-r from-blue-50 to-indigo-50/60 p-3.5 rounded-2xl border border-blue-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                    <Users className="w-4.5 h-4.5" />
                  </div>
                  <div className="flex flex-col min-w-0 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-black text-slate-900 truncate">Nouvelle demande de location</span>
                      <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[9px] font-black uppercase">Nouveau</span>
                    </div>
                    <span className="text-[11px] text-slate-600 truncate">
                      <strong>{pendingApps[0].tenant_name || 'Candidat'}</strong> • {pendingApps[0].property_title || 'Bien immobilier'}
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => onNavigateTab('applications')}
                  className="w-full sm:w-auto px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shadow-sm transition-all shrink-0 active:scale-95 flex items-center justify-center gap-1"
                >
                  <span>Consulter la demande</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {pendingPayments.length > 0 && (
              <div className="bg-gradient-to-r from-emerald-50 to-teal-50/60 p-3.5 rounded-2xl border border-emerald-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                    <CreditCard className="w-4.5 h-4.5" />
                  </div>
                  <div className="flex flex-col min-w-0 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-black text-slate-900 truncate">Paiement déclaré en attente</span>
                      <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-black uppercase">À valider</span>
                    </div>
                    <span className="text-[11px] text-slate-600 truncate">
                      <strong>{pendingPayments[0].tenant?.full_name || 'Locataire'}</strong> • {formatFCFA(pendingPayments[0].amount || 0)}
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => onNavigateTab('payments')}
                  className="w-full sm:w-auto px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm transition-all shrink-0 active:scale-95 flex items-center justify-center gap-1"
                >
                  <span>Vérifier dans Paiements</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        );
      })()}

      {/* ALERTE SOMME TOTALE IMPAYÉE EN CAS DE RETARD DE PAIEMENT */}
      {!showSkeleton && rentMetrics.late > 0 && (
        <div
          onClick={() => onNavigateTab('payments')}
          className="bg-gradient-to-r from-rose-50 via-red-50/70 to-amber-50/40 p-4 rounded-2xl border-2 border-rose-200 shadow-sm hover:border-rose-400 hover:shadow-md transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-sm">
              <AlertTriangle className="w-5 h-5" />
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
                  {formatFCFA(rentMetrics.late)}
                </span>
              </div>
              {!isDemo && (portfolioMetrics.totalLateContractsCount > 0 || portfolioMetrics.totalLateMonthsCount > 0) && (
                <span className="text-[11px] font-semibold text-rose-700/90 mt-0.5">
                  {portfolioMetrics.totalLateContractsCount} locataire{portfolioMetrics.totalLateContractsCount > 1 ? 's' : ''} en retard
                  {portfolioMetrics.totalLateMonthsCount > 0
                    ? ` • ${portfolioMetrics.totalLateMonthsCount} échéance${portfolioMetrics.totalLateMonthsCount > 1 ? 's' : ''} impayée${portfolioMetrics.totalLateMonthsCount > 1 ? 's' : ''}`
                    : ''}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onNavigateTab('payments');
            }}
            className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-sm transition-all shrink-0 active:scale-95 flex items-center justify-center gap-1.5"
          >
            <span>Voir les impayés</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 2. GRILLE DE CARTES KPI SIMPLIFIÉES, COMPACTES, DENSES ET CLIQUABLES (Points 1 à 7, 22) */}
      {showSkeleton ? (
        <KpiGridSkeleton count={6} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">

          {/* CARTE 1 : BIENS IMMOBILIERS (Point 2 - Vision rapide : 12 / Actifs 10, Inactifs 2) */}
          <div
            onClick={() => onNavigateTab('properties')}
            className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm hover:border-blue-500 hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 cursor-pointer group flex flex-col justify-between gap-3 active:scale-[0.99]"
            title="Cliquez pour ouvrir le menu Biens immobiliers"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <Building2 className="w-4.5 h-4.5" />
                </div>
                <span className="text-[11px] font-black text-slate-600 uppercase tracking-wider">BIENS IMMOBILIERS</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-xl font-black text-slate-900">{totalProps}</span>
                <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
              </div>
            </div>

            <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-100 text-xs">
              <div className="flex items-center justify-between bg-slate-50 px-2.5 py-1.5 rounded-lg">
                <span className="text-slate-600 font-medium">Actifs :</span>
                <strong className="text-emerald-700 font-black">{activeProps}</strong>
              </div>
              <div className="flex items-center justify-between bg-slate-50 px-2.5 py-1.5 rounded-lg">
                <span className="text-slate-600 font-medium">Inactifs :</span>
                <strong className="text-slate-600 font-black">{inactiveProps}</strong>
              </div>
            </div>
          </div>

          {/* CARTE 2 : LOCATAIRES (Point 3 - Uniquement locataires actifs) */}
          <div
            onClick={() => onNavigateTab('tenants')}
            className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm hover:border-emerald-500 hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 cursor-pointer group flex flex-col justify-between gap-3 active:scale-[0.99]"
            title="Cliquez pour ouvrir le menu Locataires"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <Users className="w-4.5 h-4.5" />
                </div>
                <span className="text-[11px] font-black text-slate-600 uppercase tracking-wider">LOCATAIRES</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-xl font-black text-slate-900">{totalTenants}</span>
                <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-600 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
              </div>
            </div>

            <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-100 text-xs">
              <div className="flex items-center justify-between bg-emerald-50 px-2.5 py-1.5 rounded-lg border border-emerald-100">
                <span className="text-emerald-900 font-bold">Locataires actifs :</span>
                <strong className="text-emerald-700 font-black">{totalTenants}</strong>
              </div>
              <div className="flex items-center justify-between bg-slate-50 px-2.5 py-1.5 rounded-lg text-slate-500">
                <span>Anciens locataires :</span>
                <span className="font-semibold text-slate-700">Archivés dans Historique</span>
              </div>
            </div>
          </div>

          {/* CARTE 3 : LOYERS (Point 4 - Attendu, Encaissé, Restant, En retard) */}
          <div
            onClick={() => onNavigateTab('payments')}
            className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm hover:border-amber-500 hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 cursor-pointer group flex flex-col justify-between gap-3 active:scale-[0.99]"
            title="Cliquez pour ouvrir Paiements et loyers"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <Wallet className="w-4.5 h-4.5" />
                </div>
                <span className="text-[11px] font-black text-slate-600 uppercase tracking-wider">LOYERS CE MOIS</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-black text-blue-700">{formatFCFA(rentMetrics.collected)}</span>
                <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-amber-600 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
              </div>
            </div>

            <div className="flex flex-col gap-1 pt-2 border-t border-slate-100 text-xs">
              <div className="flex items-center justify-between bg-slate-50 px-2.5 py-1 rounded-md">
                <span className="text-slate-500">Montant attendu :</span>
                <strong className="text-slate-900">{formatFCFA(rentMetrics.expected)}</strong>
              </div>
              <div className="flex items-center justify-between bg-emerald-50 px-2.5 py-1 rounded-md">
                <span className="text-emerald-900 font-bold">Montant encaissé :</span>
                <strong className="text-emerald-700 font-black">{formatFCFA(rentMetrics.collected)}</strong>
              </div>
              <div className="flex items-center justify-between bg-indigo-50/80 px-2.5 py-1 rounded-md border border-indigo-100">
                <span className="text-indigo-900 font-bold">Montant en avance (avance loyer) :</span>
                <strong className="text-indigo-700 font-black">{formatFCFA(rentMetrics.advance)}</strong>
              </div>
              <div
                className={`flex items-center justify-between px-2.5 py-1.5 rounded-md ${
                  rentMetrics.late > 0
                    ? 'bg-rose-100/90 border border-rose-300'
                    : 'bg-rose-50'
                }`}
              >
                <span className="text-rose-900 font-bold">
                  {rentMetrics.late > 0 ? 'Somme totale impayée (retard) :' : 'Montant restant (retard) :'}
                </span>
                <strong className="text-rose-700 font-black">{formatFCFA(rentMetrics.late)}</strong>
              </div>
            </div>
          </div>

          {/* CARTE 4 : CAUTIONS (Point 5 - Caution attendue, Caution détenue) */}
          <div
            onClick={() => onNavigateTab('guarantees')}
            className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm hover:border-cyan-500 hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 cursor-pointer group flex flex-col justify-between gap-3 active:scale-[0.99]"
            title="Cliquez pour ouvrir Cautions"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-cyan-100 text-cyan-700 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <ShieldCheck className="w-4.5 h-4.5" />
                </div>
                <span className="text-[11px] font-black text-slate-600 uppercase tracking-wider">CAUTIONS</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-black text-cyan-800">{formatFCFA(cautionMetrics.held)}</span>
                <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-cyan-600 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
              </div>
            </div>

            <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-100 text-xs">
              <div className="flex items-center justify-between bg-slate-50 px-2.5 py-1.5 rounded-lg">
                <span className="text-slate-500">Caution attendue :</span>
                <strong className="text-slate-900">{formatFCFA(cautionMetrics.expected)}</strong>
              </div>
              <div className="flex items-center justify-between bg-cyan-50 px-2.5 py-1.5 rounded-lg border border-cyan-100">
                <span className="text-cyan-900 font-bold">Caution détenue :</span>
                <strong className="text-cyan-700 font-black">{formatFCFA(cautionMetrics.held)}</strong>
              </div>
            </div>
          </div>

          {/* CARTE 5 : MAINTENANCE (Point 6 - Dépensé ce mois / Dépensé cette année) */}
          <div
            onClick={() => onNavigateTab('maintenance')}
            className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm hover:border-orange-500 hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 cursor-pointer group flex flex-col justify-between gap-3 active:scale-[0.99]"
            title="Cliquez pour ouvrir Maintenance"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-orange-100 text-orange-700 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <Wrench className="w-4.5 h-4.5" />
                </div>
                <span className="text-[11px] font-black text-slate-600 uppercase tracking-wider">MAINTENANCE</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-black text-orange-700">{formatFCFA(maintenanceMetrics.month)}</span>
                <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-orange-600 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
              </div>
            </div>

            <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-100 text-xs">
              <div className="flex items-center justify-between bg-slate-50 px-2.5 py-1.5 rounded-lg">
                <span className="text-slate-500">Montant dépensé ce mois :</span>
                <strong className="text-slate-900 font-black">{formatFCFA(maintenanceMetrics.month)}</strong>
              </div>
              <div className="flex items-center justify-between bg-slate-50 px-2.5 py-1.5 rounded-lg">
                <span className="text-slate-500">Montant dépensé cette année :</span>
                <strong className="text-slate-900 font-black">{formatFCFA(maintenanceMetrics.year)}</strong>
              </div>
            </div>
          </div>

          {/* CARTE 6 : RÉSULTAT NET (Point 7 - Résultat net du mois / Résultat net de l'année) */}
          <div
            onClick={() => onNavigateTab('stats')}
            className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm hover:border-indigo-500 hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 cursor-pointer group flex flex-col justify-between gap-3 active:scale-[0.99]"
            title="Cliquez pour ouvrir Rapport et statistiques"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <TrendingUp className="w-4.5 h-4.5" />
                </div>
                <span className="text-[11px] font-black text-slate-600 uppercase tracking-wider">RÉSULTAT NET</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-black text-emerald-700">+{formatFCFA(netMetrics.month)}</span>
                <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
              </div>
            </div>

            <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-100 text-xs">
              <div className="flex items-center justify-between bg-emerald-50 px-2.5 py-1.5 rounded-lg border border-emerald-100">
                <span className="text-emerald-900 font-bold">Résultat net du mois :</span>
                <strong className="text-emerald-700 font-black">+{formatFCFA(netMetrics.month)}</strong>
              </div>
              <div className="flex items-center justify-between bg-blue-50 px-2.5 py-1.5 rounded-lg border border-blue-100">
                <span className="text-blue-900 font-bold">Résultat net de l'année :</span>
                <strong className="text-blue-800 font-black">+{formatFCFA(netMetrics.year)}</strong>
              </div>
            </div>
          </div>
        </div>
      )}



      {/* 3. VUE ANNUELLE MOIS PAR MOIS (Point 16 - Janvier à Décembre avec calculs réels) */}
      <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-700 flex items-center justify-center border border-blue-100">
              <Calendar className="w-5 h-5" />
            </div>
            <div className="flex flex-col">
              <div className="flex items-center gap-2">
                <h3 className="text-base font-black text-slate-900">Statistiques Annuelles — Vue Mois par Mois</h3>
                <span className="px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 font-extrabold text-[10px]">
                  Année {selectedYear}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Calculs automatiques à partir des encaissements réels, retards et dépenses enregistrés
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-500">Exercice :</span>
            <select
              value={selectedYear}
              onChange={(e) => handleYearChange(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 focus:outline-none cursor-pointer"
            >
              {getAvailableYears().map((y) => (
                <option key={y} value={y}>
                  {y} {y === getCurrentAccountingYear() ? '(En cours)' : Number(y) > Number(getCurrentAccountingYear()) ? '(Futur / Prévisionnel)' : '(Archivé)'}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Tableau Annuel Complet */}
        <div className="overflow-x-auto rounded-2xl border border-slate-200">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-extrabold uppercase text-[10px] tracking-wider">
                <th className="py-3 px-3.5">Mois</th>
                <th className="py-3 px-3.5">Loyers attendus</th>
                <th className="py-3 px-3.5">Loyers encaissés</th>
                <th className="py-3 px-3.5">Loyers en retard</th>
                <th className="py-3 px-3.5">Maintenance</th>
                <th className="py-3 px-3.5">Cautions remboursées</th>
                <th className="py-3 px-3.5">Total encaissé</th>
                <th className="py-3 px-3.5">Total dépensé</th>
                <th className="py-3 px-3.5 text-right font-black">Résultat net</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {annualData2026.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    <div className="flex flex-col items-center justify-center gap-1.5">
                      <Calendar className="w-8 h-8 text-slate-300" />
                      <span className="font-bold text-slate-600 text-xs">Aucune transaction enregistrée pour 2026</span>
                      <span className="text-[11px] text-slate-400">Vos encaissements de loyers et quittances validées généreront automatiquement ce tableau comptable.</span>
                    </div>
                  </td>
                </tr>
              ) : (
                annualData2026.map((row, idx) => {
                  const totalIn = row.collected;
                  const totalOut = row.maintenance + row.cautionRefunded + row.otherExpenses;
                  const net = totalIn - totalOut;
                  const currentMonthName = FRENCH_MONTHS[new Date().getMonth()];
                  const isCurrentMonth = row.month === currentMonthName && String(selectedYear) === String(new Date().getFullYear());

                  return (
                    <tr
                      key={idx}
                      className={`hover:bg-slate-50/80 transition-colors ${isCurrentMonth ? 'bg-blue-50/40 font-semibold' : ''
                        }`}
                    >
                      <td className="py-3 px-3.5 font-bold text-slate-900 flex items-center gap-1.5">
                        {isCurrentMonth && <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse" />}
                        <span>{row.month}</span>
                      </td>
                      <td className="py-3 px-3.5 text-slate-600">{formatFCFA(row.expected)}</td>
                      <td className="py-3 px-3.5 font-bold text-emerald-700">
                        {row.collected > 0 ? formatFCFA(row.collected) : '—'}
                      </td>
                      <td className="py-3 px-3.5 text-rose-600 font-bold">
                        {row.late > 0 ? formatFCFA(row.late) : '—'}
                      </td>
                      <td className="py-3 px-3.5 text-slate-600">
                        {row.maintenance > 0 ? formatFCFA(row.maintenance) : '—'}
                      </td>
                      <td className="py-3 px-3.5 text-slate-600">
                        {row.cautionRefunded > 0 ? formatFCFA(row.cautionRefunded) : '—'}
                      </td>
                      <td className="py-3 px-3.5 font-extrabold text-blue-700">
                        {totalIn > 0 ? formatFCFA(totalIn) : '—'}
                      </td>
                      <td className="py-3 px-3.5 font-bold text-slate-700">
                        {totalOut > 0 ? formatFCFA(totalOut) : '0 FCFA'}
                      </td>
                      <td className={`py-3 px-3.5 text-right font-black ${net > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                        {totalIn > 0 ? `+${formatFCFA(net)}` : '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            <tfoot>
              <tr className="bg-slate-100/90 border-t-2 border-slate-300 font-black text-xs text-slate-900">
                <td className="py-3.5 px-3.5 uppercase tracking-wider text-blue-900 font-black">
                  TOTAL ANNUEL
                </td>
                <td className="py-3.5 px-3.5 text-slate-700">{formatFCFA(annualTotals.expected)}</td>
                <td className="py-3.5 px-3.5 text-emerald-800">{formatFCFA(annualTotals.collected)}</td>
                <td className="py-3.5 px-3.5 text-rose-700">{formatFCFA(annualTotals.late)}</td>
                <td className="py-3.5 px-3.5 text-slate-700">{formatFCFA(annualTotals.maintenance)}</td>
                <td className="py-3.5 px-3.5 text-slate-700">{formatFCFA(annualTotals.cautionRefunded)}</td>
                <td className="py-3.5 px-3.5 text-blue-900">{formatFCFA(annualTotals.totalIn)}</td>
                <td className="py-3.5 px-3.5 text-slate-900">{formatFCFA(annualTotals.totalOut)}</td>
                <td className="py-3.5 px-3.5 text-right text-emerald-800 text-sm font-black">
                  +{formatFCFA(annualTotals.net)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* 4. ACTIONS RAPIDES & DERNIÈRES NOTIFICATIONS LOCATIVES */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">

        {/* Contrats récents réels */}
        {(() => {
          const realContracts = (() => {
            if (typeof window !== 'undefined') {
              try {
                const raw = localStorage.getItem('locatrust_contracts');
                if (raw) {
                  const list = JSON.parse(raw);
                  if (Array.isArray(list)) return list;
                }
              } catch (e) { }
            }
            return [];
          })();

          return (
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm flex flex-col gap-3">
              <div className="flex items-center justify-between border-b pb-3">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-blue-600" />
                  <h4 className="text-sm font-black text-slate-900">Contrats récents & Signatures</h4>
                </div>
                <button
                  onClick={() => onNavigateTab('contracts')}
                  className="text-xs font-bold text-blue-600 hover:underline flex items-center gap-1"
                >
                  <span>Tous les contrats</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex flex-col gap-2.5">
                {realContracts.length === 0 ? (
                  <div className="p-8 text-center flex flex-col items-center justify-center gap-1.5 bg-slate-50 rounded-2xl border border-slate-100">
                    <FileText className="w-8 h-8 text-slate-300" />
                    <span className="text-xs font-bold text-slate-700">Aucun contrat enregistré</span>
                    <span className="text-[11px] text-slate-400">Vos baux certifiés conformes Loi 2019-576 apparaîtront ici.</span>
                  </div>
                ) : (
                  realContracts.slice(0, 3).map((ct: any, idx: number) => (
                    <div
                      key={ct.id || idx}
                      onClick={() => onSelectContract(ct.id || ct.contract_number)}
                      className="p-3 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-slate-100 cursor-pointer transition-all flex items-center justify-between"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-black text-xs shrink-0">
                          <CheckCircle2 className="w-4 h-4" />
                        </div>
                        <div className="flex flex-col text-xs">
                          <span className="font-extrabold text-slate-900">{ct.tenant_name || 'Locataire'} • {ct.property_title || 'Bien'}</span>
                          <span className="text-[10px] text-emerald-700 font-bold">{ct.contract_number || 'Bail certifié'} • {ct.status || 'Actif'}</span>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400" />
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })()}

        {/* Demandes réelles de location */}
        {(() => {
          const realApps = realApplications;

          return (
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm flex flex-col gap-3">
              <div className="flex items-center justify-between border-b pb-3">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-emerald-600" />
                  <h4 className="text-sm font-black text-slate-900">Demandes de location reçues</h4>
                </div>
                <button
                  onClick={() => onNavigateTab('applications')}
                  className="text-xs font-bold text-blue-600 hover:underline flex items-center gap-1"
                >
                  <span>Voir les candidatures ({realApps.length})</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex flex-col gap-2">
                {realApps.length === 0 ? (
                  <div className="p-8 text-center flex flex-col items-center justify-center gap-1.5 bg-slate-50 rounded-2xl border border-slate-100">
                    <Users className="w-8 h-8 text-slate-300" />
                    <span className="text-xs font-bold text-slate-700">Aucune candidature reçue</span>
                    <span className="text-[11px] text-slate-400">Les candidatures envoyées par les locataires apparaîtront ici.</span>
                  </div>
                ) : (
                  realApps.slice(0, 3).map((dem: any, idx: number) => (
                    <div
                      key={dem.id || idx}
                      onClick={() => onNavigateTab('applications')}
                      className="p-3 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-slate-100 cursor-pointer transition-colors flex items-center justify-between text-xs"
                    >
                      <div className="flex flex-col">
                        <span className="font-extrabold text-slate-900">{dem.tenant_name || 'Candidat'}</span>
                        <span className="text-[11px] text-slate-500">{dem.property_title || 'Logement'}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 text-[10px] font-bold">
                          {dem.status === 'en_attente' ? 'En attente' : dem.status}
                        </span>
                        <ChevronRight className="w-4 h-4 text-slate-400" />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })()}

      </div>

    </div>
  );
};
