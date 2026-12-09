/**
 * LocaTrust Session Security & Expiration Management
 * Règle métier :
 * - Les comptes restent connectés entre les ouvertures d'onglets / mises en veille
 *   afin d'éviter toute déconnexion inutile.
 * - Déconnexion automatique si le compte reste totalement inactif pendant 2 MOIS (60 jours).
 */

// Durée maximale d'inactivité autorisée : 60 jours (2 mois)
export const MAX_VEILLE_INACTIVITY_MS = 60 * 24 * 60 * 60 * 1000;

export const SESSION_KEYS = {
  BROWSER_SESSION: 'locatrust_browser_session_active',
  SESSION_START: 'locatrust_session_start_time',
  LAST_ACTIVITY: 'locatrust_last_activity_time',
  LAST_ACTIVITY_PERSIST: 'locatrust_last_activity_at',
  DEVICE_REMEMBER: 'locatrust_remember_device',
};

let lastThrottledRecord = 0;
let loggingOutFlag = false;

/**
 * Indique si une déconnexion volontaire est en cours d'exécution.
 * Empêche toute requête protégée, écriture de cache ou erreur transitoire pendant la transition.
 */
export function setLoggingOutFlag(active: boolean): void {
  loggingOutFlag = active;
  if (typeof window !== 'undefined') {
    (window as any).__LOCATRUST_LOGGING_OUT__ = active;
  }
}

export function isLoggingOutInProgress(): boolean {
  if (loggingOutFlag) return true;
  if (typeof window !== 'undefined' && (window as any).__LOCATRUST_LOGGING_OUT__) {
    return true;
  }
  return false;
}

/**
 * Enregistre / active la session de navigation en cours (sessionStorage).
 * Throttlé à 5 secondes pour les événements fréquents (scroll, clic, touch).
 */
export function recordUserActivity(force = false): void {
  if (typeof window === 'undefined' || isLoggingOutInProgress()) return;
  const now = Date.now();
  if (!force && now - lastThrottledRecord < 5000) return;
  lastThrottledRecord = now;

  try {
    sessionStorage.setItem(SESSION_KEYS.BROWSER_SESSION, 'true');
    sessionStorage.setItem(SESSION_KEYS.LAST_ACTIVITY, now.toString());
    localStorage.setItem(SESSION_KEYS.LAST_ACTIVITY_PERSIST, now.toString());
    if (!sessionStorage.getItem(SESSION_KEYS.SESSION_START)) {
      sessionStorage.setItem(SESSION_KEYS.SESSION_START, now.toString());
    }
  } catch {}
}

/**
 * Marque explicitement la session comme active lors d'une connexion réussie
 */
export function markSessionActive(): void {
  if (typeof window === 'undefined') return;
  try {
    const now = Date.now().toString();
    sessionStorage.setItem(SESSION_KEYS.BROWSER_SESSION, 'true');
    sessionStorage.setItem(SESSION_KEYS.LAST_ACTIVITY, now);
    localStorage.setItem(SESSION_KEYS.LAST_ACTIVITY_PERSIST, now);
  } catch {}
}

/**
 * Vérifie si la session est expirée :
 * - Ne déconnecte PAS à la fermeture d'onglet ni après une courte veille.
 * - Déconnecte automatiquement si le compte n'a eu aucune activité pendant plus de 2 mois (60 jours).
 */
export function isSessionExpired(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const lastActivityStr = localStorage.getItem(SESSION_KEYS.LAST_ACTIVITY_PERSIST);
    if (!lastActivityStr) return false;
    const lastActivity = Number(lastActivityStr);
    if (isNaN(lastActivity) || lastActivity <= 0) return false;
    return Date.now() - lastActivity > MAX_VEILLE_INACTIVITY_MS;
  } catch {
    return false;
  }
}

/**
 * Nettoie toutes les données de session sécurisée lors de la déconnexion volontaire
 */
export function clearSecuritySession(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(SESSION_KEYS.BROWSER_SESSION);
    sessionStorage.removeItem(SESSION_KEYS.LAST_ACTIVITY);
    sessionStorage.removeItem(SESSION_KEYS.SESSION_START);
    localStorage.removeItem(SESSION_KEYS.LAST_ACTIVITY_PERSIST);
    localStorage.removeItem('locatrust_active_user');
    localStorage.removeItem('locatrust_active_role');
  } catch {}
}
