-- =============================================================================
-- LOCATRUST — CORRECTION DÉFINITIVE DU CATALOGUE PUBLIC & COLONNE VIDÉOS
-- 1. Ajoute la colonne videos (TEXT[]) sur public.properties si absente.
-- 2. Sépare les policies SELECT anon vs authenticated pour qu'aucune fonction
--    interne (is_tenant_of_property) ne puisse bloquer les visiteurs anonymes.
-- 3. Autorise 'disponible' insensible à la casse (LOWER(status) = 'disponible').
-- =============================================================================

BEGIN;

-- 1. Colonne dédiée pour les vidéos des logements
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS videos TEXT[] DEFAULT '{}';

-- 2. Assurer les droits de lecture de base
GRANT SELECT ON public.properties TO anon, authenticated;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'is_tenant_of_property'
  ) THEN
    GRANT EXECUTE ON FUNCTION public.is_tenant_of_property(UUID) TO anon, authenticated;
  END IF;
END $$;

-- 3. Remplacer la policy SELECT sur public.properties par 2 policies distinctes et sans erreur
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

-- Visiteurs non connectés : uniquement les logements disponibles et non supprimés (0 appel de fonction)
CREATE POLICY "properties_select_anon_available" ON public.properties
  FOR SELECT
  TO anon
  USING (
    LOWER(COALESCE(status, '')) = 'disponible'
    AND deleted_at IS NULL
  );

-- Utilisateurs connectés : logements disponibles + ses propres biens + biens loués + admin
CREATE POLICY "properties_select_authenticated" ON public.properties
  FOR SELECT
  TO authenticated
  USING (
    (LOWER(COALESCE(status, '')) = 'disponible' AND deleted_at IS NULL)
    OR owner_id = auth.uid()
    OR agency_id = auth.uid()
    OR public.is_admin()
    OR public.is_tenant_of_property(id)
  );

COMMIT;
