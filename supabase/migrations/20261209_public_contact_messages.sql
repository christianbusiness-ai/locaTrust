-- =============================================================================
-- LOCATRUST — TABLE CONTACT PUBLIC (GUICHET NUMÉRIQUE / A-PROPOS)
-- Date : 2026-12-09
-- Permet aux visiteurs d'envoyer une demande de contact enregistrée en BDD
-- et consultable exclusivement par l'administrateur.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.contact_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  contact_channel TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'nouveau' CHECK (status IN ('nouveau', 'lu', 'resolu')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "contact_messages_public_insert" ON public.contact_messages;
CREATE POLICY "contact_messages_public_insert" ON public.contact_messages
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    char_length(trim(full_name)) >= 2
    AND char_length(trim(contact_channel)) >= 3
    AND char_length(trim(message)) >= 5
  );

DROP POLICY IF EXISTS "contact_messages_admin_select" ON public.contact_messages;
CREATE POLICY "contact_messages_admin_select" ON public.contact_messages
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "contact_messages_admin_update" ON public.contact_messages;
CREATE POLICY "contact_messages_admin_update" ON public.contact_messages
  FOR UPDATE
  TO authenticated
  USING (public.is_admin());
