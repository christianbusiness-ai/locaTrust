import { useEffect, useRef } from 'react';

/**
 * Gère l'historique interne des onglets d'un espace connecté (Propriétaire, Agence, Locataire)
 * afin que le bouton Retour physique/tactile sur mobile revienne à l'onglet précédent
 * au lieu de quitter l'espace ou de renvoyer vers /login.
 */
export function useMobileTabBackNavigation(
  activeTab: string,
  setActiveTab: (tab: string) => void,
  defaultTab: string,
  onBackDetail?: () => boolean
) {
  const historyStackRef = useRef<string[]>([activeTab || defaultTab]);
  const isPoppingRef = useRef(false);
  const onBackDetailRef = useRef(onBackDetail);
  onBackDetailRef.current = onBackDetail;

  useEffect(() => {
    if (isPoppingRef.current) {
      isPoppingRef.current = false;
      return;
    }
    const stack = historyStackRef.current;
    if (stack[stack.length - 1] !== activeTab) {
      stack.push(activeTab);
      if (stack.length > 25) stack.shift();
      if (typeof window !== 'undefined') {
        try {
          window.history.pushState(
            { locatrustApp: true, locatrustTab: activeTab },
            '',
            window.location.href
          );
        } catch {}
      }
    }
  }, [activeTab]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleMobileBack = () => {
      // 1. Si une sous-vue (ex: détail d'un contrat) est ouverte, la fermer d'abord
      if (onBackDetailRef.current && onBackDetailRef.current()) {
        return;
      }

      // 2. Revenir à l'onglet précédent dans l'historique interne
      const stack = historyStackRef.current;
      if (stack.length > 1) {
        stack.pop();
        const prevTab = stack[stack.length - 1] || defaultTab;
        isPoppingRef.current = true;
        setActiveTab(prevTab);
        return;
      }

      // 3. Si on n'est pas encore sur l'onglet d'accueil, revenir à l'accueil de l'espace
      if (activeTab !== defaultTab) {
        isPoppingRef.current = true;
        historyStackRef.current = [defaultTab];
        setActiveTab(defaultTab);
      }
    };

    window.addEventListener('locatrust:mobile_back', handleMobileBack);
    return () => {
      window.removeEventListener('locatrust:mobile_back', handleMobileBack);
    };
  }, [activeTab, defaultTab, setActiveTab]);
}
