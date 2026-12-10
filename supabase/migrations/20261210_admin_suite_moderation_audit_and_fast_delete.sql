-- =============================================================================
-- LOCATRUST — SUITE ADMIN COMPLÈTE : AUDIT, MODÉRATION ANNONCES & SUPPRESSION RAPIDE
-- Date : 2026-12-10
-- =============================================================================

-- 1. Table de traçabilité / Journal d'audit des actions administrateur
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  admin_name TEXT NOT NULL DEFAULT 'Administrateur',
  action TEXT NOT NULL,
  target_type TEXT NOT NULL DEFAULT 'system',
  target_id TEXT,
  details TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at
  ON public.admin_audit_logs (created_at DESC);

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_audit_logs_select_admin" ON public.admin_audit_logs;
CREATE POLICY "admin_audit_logs_select_admin" ON public.admin_audit_logs
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "admin_audit_logs_insert_admin" ON public.admin_audit_logs;
CREATE POLICY "admin_audit_logs_insert_admin" ON public.admin_audit_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

-- 2. RPC Modération d'annonce marketplace par l'administrateur
CREATE OR REPLACE FUNCTION public.admin_moderate_property(
  p_property_id UUID,
  p_action TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_has_active_contract BOOLEAN;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Accès refusé : action réservée à l''administrateur.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.contracts c
    WHERE c.property_id = p_property_id
      AND c.status IN ('actif', 'contrat_actif')
  ) INTO v_has_active_contract;

  IF p_action = 'desactiver' THEN
    IF v_has_active_contract THEN
      RAISE EXCEPTION 'Impossible de désactiver un bien lié à un contrat actif.';
    END IF;
    UPDATE public.properties
    SET status = 'desactive', updated_at = timezone('utc'::text, now())
    WHERE id = p_property_id;
  ELSIF p_action = 'reactiver' THEN
    UPDATE public.properties
    SET status = 'disponible', deleted_at = NULL, updated_at = timezone('utc'::text, now())
    WHERE id = p_property_id;
  ELSIF p_action = 'supprimer' THEN
    IF v_has_active_contract THEN
      RAISE EXCEPTION 'Impossible de supprimer un bien lié à un contrat actif.';
    END IF;
    UPDATE public.properties
    SET status = 'desactive', deleted_at = timezone('utc'::text, now()), updated_at = timezone('utc'::text, now())
    WHERE id = p_property_id;
  ELSE
    RAISE EXCEPTION 'Action de modération inconnue : %', p_action;
  END IF;

  INSERT INTO public.admin_audit_logs (admin_id, action, target_type, target_id, details)
  VALUES (auth.uid(), 'property_' || p_action, 'property', p_property_id::text, 'Action admin sur annonce : ' || p_action);

  RETURN true;
END;
$$;

-- 3. RPC Suppression rapide & propre d'un compte (évite les blocages FK sur anciens contrats terminés)
CREATE OR REPLACE FUNCTION public.admin_delete_user(
  target_user_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target_role TEXT;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Accès refusé : action réservée à l''administrateur.';
  END IF;

  IF target_user_id = auth.uid() THEN
    RAISE EXCEPTION 'Impossible de supprimer votre propre compte administrateur.';
  END IF;

  SELECT role INTO v_target_role FROM public.profiles WHERE id = target_user_id;
  IF v_target_role = 'admin' THEN
    RAISE EXCEPTION 'Impossible de supprimer un compte administrateur.';
  END IF;

  -- Règle métier stricte : aucun contrat actif autorisé
  IF EXISTS (
    SELECT 1 FROM public.contracts c
    WHERE (c.tenant_id = target_user_id OR c.owner_id = target_user_id OR c.agency_id = target_user_id)
      AND c.status IN ('actif', 'contrat_actif')
  ) THEN
    RAISE EXCEPTION 'Action impossible : ce compte possède au moins un contrat de bail actif et ne peut pas être supprimé.';
  END IF;

  -- Nettoyage rapide des dépendances non actives pour éviter tout blocage ON DELETE RESTRICT
  DELETE FROM public.rental_applications WHERE tenant_id = target_user_id OR owner_id = target_user_id OR agency_id = target_user_id;
  DELETE FROM public.visit_requests WHERE tenant_id = target_user_id;
  DELETE FROM public.notifications WHERE user_id = target_user_id;
  DELETE FROM public.messages WHERE sender_id = target_user_id OR receiver_id = target_user_id;
  DELETE FROM public.contracts WHERE (tenant_id = target_user_id OR owner_id = target_user_id OR agency_id = target_user_id) AND status NOT IN ('actif', 'contrat_actif');
  DELETE FROM public.properties WHERE owner_id = target_user_id OR agency_id = target_user_id;

  -- Suppression du profil
  DELETE FROM public.profiles WHERE id = target_user_id;

  -- Suppression dans auth.users si autorisée
  BEGIN
    DELETE FROM auth.users WHERE id = target_user_id;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  -- Journaliser l'action admin
  INSERT INTO public.admin_audit_logs (admin_id, action, target_type, target_id, details)
  VALUES (auth.uid(), 'user_deleted', 'user', target_user_id::text, 'Suppression définitive du compte utilisateur');

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_moderate_property(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(UUID) TO authenticated;
