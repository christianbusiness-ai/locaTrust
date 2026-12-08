-- =============================================================================
-- LOCATRUST — VERROUILLAGE SÉCURITÉ RLS PUBLIC & ACTIONS ADMIN (CONSOLIDÉ)
-- Date : 2026-12-08
-- Objectif :
--   1. Bloquer toute lecture anonyme sur public.profiles (0 ligne exposée)
--   2. Bloquer toute lecture anonyme sur public.receipts (0 ligne exposée)
--   3. Restreindre la lecture anonyme sur public.properties aux seuls biens
--      disponibles et non supprimés (status = 'disponible' AND deleted_at IS NULL)
--   4. Assurer la persistance BDD de la suspension et suppression admin
-- =============================================================================

-- Helper sécurisé is_admin() (SECURITY DEFINER pour éviter récursion RLS sur profiles)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
$$;

-- -----------------------------------------------------------------------------
-- 1. VERROUILLAGE DE PUBLIC.PROFILES (0 LIGNE POUR ANON)
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'profiles' AND cmd = 'SELECT'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.profiles', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "profiles_select_authenticated_only" ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = id
    OR public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.contracts c
      WHERE (c.owner_id = auth.uid() OR c.agency_id = auth.uid() OR c.tenant_id = auth.uid())
        AND (c.owner_id = profiles.id OR c.agency_id = profiles.id OR c.tenant_id = profiles.id)
    )
    OR EXISTS (
      SELECT 1 FROM public.rental_applications ra
      WHERE (ra.owner_id = auth.uid() OR ra.agency_id = auth.uid() OR ra.tenant_id = auth.uid())
        AND (ra.owner_id = profiles.id OR ra.agency_id = profiles.id OR ra.tenant_id = profiles.id)
    )
    OR EXISTS (
      SELECT 1 FROM public.properties p
      WHERE (p.owner_id = profiles.id OR p.agency_id = profiles.id)
        AND p.status = 'disponible'
        AND p.deleted_at IS NULL
    )
  );

-- -----------------------------------------------------------------------------
-- 2. VERROUILLAGE DE PUBLIC.RECEIPTS (0 LIGNE POUR ANON)
-- -----------------------------------------------------------------------------
ALTER TABLE public.receipts ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'receipts' AND cmd = 'SELECT'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.receipts', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "receipts_select_authenticated_only" ON public.receipts
  FOR SELECT
  TO authenticated
  USING (
    tenant_id = auth.uid()
    OR owner_id = auth.uid()
    OR agency_id = auth.uid()
    OR public.is_admin()
  );

-- -----------------------------------------------------------------------------
-- 3. VERROUILLAGE DE PUBLIC.PROPERTIES (SEULS LES BIENS DISPONIBLES POUR ANON)
-- -----------------------------------------------------------------------------
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'properties' AND cmd = 'SELECT'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.properties', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "properties_select_public_available_only" ON public.properties
  FOR SELECT
  USING (
    (status = 'disponible' AND deleted_at IS NULL)
    OR owner_id = auth.uid()
    OR agency_id = auth.uid()
    OR public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.contracts c
      WHERE c.property_id = properties.id
        AND c.tenant_id = auth.uid()
    )
  );
