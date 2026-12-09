-- =============================================================================
-- LOCATRUST — CORRECTIF URGENT RÉCURSION RLS (ADMIN & UTILISATEURS CONNECTÉS)
-- Date : 2026-12-09
-- Cause : Les sous-requêtes croisées entre policies RLS de profiles, properties
--         et contracts déclenchaient l'erreur PostgreSQL 42P17 (infinite recursion).
-- Solution : Encapsuler les vérifications croisées dans des fonctions SECURITY DEFINER
--            pour garantir ZÉRO récursion tout en gardant 0 ligne exposée à anon.
-- =============================================================================

-- 1. Fonctions helper SECURITY DEFINER (aucune récursion RLS possible)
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

CREATE OR REPLACE FUNCTION public.is_tenant_of_property(p_property_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.contracts c
    WHERE c.property_id = p_property_id
      AND c.tenant_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.can_view_profile(p_target_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p_target_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.profiles me
      WHERE me.id = auth.uid() AND me.role = 'admin'
    )
    OR EXISTS (
      SELECT 1 FROM public.contracts c
      WHERE (c.owner_id = auth.uid() OR c.agency_id = auth.uid() OR c.tenant_id = auth.uid())
        AND (c.owner_id = p_target_id OR c.agency_id = p_target_id OR c.tenant_id = p_target_id)
    )
    OR EXISTS (
      SELECT 1 FROM public.rental_applications ra
      WHERE (ra.owner_id = auth.uid() OR ra.agency_id = auth.uid() OR ra.tenant_id = auth.uid())
        AND (ra.owner_id = p_target_id OR ra.agency_id = p_target_id OR ra.tenant_id = p_target_id)
    )
    OR EXISTS (
      SELECT 1 FROM public.properties p
      WHERE (p.owner_id = p_target_id OR p.agency_id = p_target_id)
        AND p.status = 'disponible'
        AND p.deleted_at IS NULL
    );
$$;

GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_tenant_of_property(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_profile(UUID) TO authenticated;

-- 2. Recréer la policy SELECT sur public.profiles (0 ligne pour anon, 0 récursion pour admin/users)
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
    OR public.can_view_profile(id)
  );

-- 3. Recréer la policy SELECT sur public.properties (seuls biens dispo pour anon, 0 récursion)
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
    OR public.is_tenant_of_property(id)
  );
