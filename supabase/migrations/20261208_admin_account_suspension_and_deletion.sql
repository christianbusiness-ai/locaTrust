-- =============================================================================
-- LOCATRUST — SUSPENSION & SUPPRESSION DE COMPTES PAR L'ADMINISTRATEUR (BDD)
-- Date : 2026-12-08
-- =============================================================================

-- 1. Colonnes de statut de compte sur public.profiles (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'account_status'
  ) THEN
    ALTER TABLE public.profiles
      ADD COLUMN account_status TEXT NOT NULL DEFAULT 'actif'
      CHECK (account_status IN ('actif', 'suspendu'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'suspended_at'
  ) THEN
    ALTER TABLE public.profiles ADD COLUMN suspended_at TIMESTAMPTZ;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'suspension_reason'
  ) THEN
    ALTER TABLE public.profiles ADD COLUMN suspension_reason TEXT;
  END IF;
END $$;

-- 2. RPC sécurisée : suspendre ou réactiver un compte utilisateur
CREATE OR REPLACE FUNCTION public.admin_set_user_status(
  target_user_id UUID,
  new_status TEXT,
  reason TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_is_admin BOOLEAN;
  v_target_role TEXT;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  ) INTO v_caller_is_admin;

  IF NOT v_caller_is_admin THEN
    RAISE EXCEPTION 'Accès refusé : action réservée à l''administrateur.';
  END IF;

  IF target_user_id = auth.uid() THEN
    RAISE EXCEPTION 'Impossible de suspendre votre propre compte administrateur.';
  END IF;

  IF new_status NOT IN ('actif', 'suspendu') THEN
    RAISE EXCEPTION 'Statut invalide : %', new_status;
  END IF;

  SELECT role INTO v_target_role FROM public.profiles WHERE id = target_user_id;
  IF v_target_role = 'admin' THEN
    RAISE EXCEPTION 'Impossible de suspendre un compte administrateur.';
  END IF;

  -- Règle métier stricte : un compte ayant un contrat actif ne peut pas être suspendu
  IF new_status = 'suspendu' AND EXISTS (
    SELECT 1 FROM public.contracts c
    WHERE (c.tenant_id = target_user_id OR c.owner_id = target_user_id OR c.agency_id = target_user_id)
      AND c.status IN ('actif', 'contrat_actif')
  ) THEN
    RAISE EXCEPTION 'Action impossible : ce compte possède au moins un contrat de bail actif et ne peut pas être suspendu.';
  END IF;

  UPDATE public.profiles
  SET
    account_status = new_status,
    suspended_at = CASE WHEN new_status = 'suspendu' THEN timezone('utc'::text, now()) ELSE NULL END,
    suspension_reason = CASE WHEN new_status = 'suspendu' THEN COALESCE(reason, 'Suspendu par l''administrateur') ELSE NULL END,
    rejection_reason = CASE
      WHEN new_status = 'suspendu' THEN 'SUSPENDED_BY_ADMIN: ' || COALESCE(reason, 'Suspendu par l''administrateur')
      WHEN rejection_reason LIKE 'SUSPENDED_BY_ADMIN%' THEN NULL
      ELSE rejection_reason
    END,
    updated_at = timezone('utc'::text, now())
  WHERE id = target_user_id;

  RETURN FOUND;
END;
$$;

-- 3. RPC sécurisée : supprimer définitivement un compte utilisateur (profiles + auth.users)
CREATE OR REPLACE FUNCTION public.admin_delete_user(
  target_user_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_is_admin BOOLEAN;
  v_target_role TEXT;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  ) INTO v_caller_is_admin;

  IF NOT v_caller_is_admin THEN
    RAISE EXCEPTION 'Accès refusé : action réservée à l''administrateur.';
  END IF;

  IF target_user_id = auth.uid() THEN
    RAISE EXCEPTION 'Impossible de supprimer votre propre compte administrateur.';
  END IF;

  SELECT role INTO v_target_role FROM public.profiles WHERE id = target_user_id;
  IF v_target_role = 'admin' THEN
    RAISE EXCEPTION 'Impossible de supprimer un compte administrateur.';
  END IF;

  -- Règle métier stricte : un compte ayant un contrat actif ne peut pas être supprimé
  IF EXISTS (
    SELECT 1 FROM public.contracts c
    WHERE (c.tenant_id = target_user_id OR c.owner_id = target_user_id OR c.agency_id = target_user_id)
      AND c.status IN ('actif', 'contrat_actif')
  ) THEN
    RAISE EXCEPTION 'Action impossible : ce compte possède au moins un contrat de bail actif et ne peut pas être supprimé.';
  END IF;

  DELETE FROM public.profiles WHERE id = target_user_id;

  BEGIN
    DELETE FROM auth.users WHERE id = target_user_id;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_set_user_status(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(UUID) TO authenticated;
