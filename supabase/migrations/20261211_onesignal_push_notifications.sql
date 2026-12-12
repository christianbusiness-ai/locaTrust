-- =============================================================================
-- LOCATRUST — MIGRATION ONESIGNAL WEB PUSH NOTIFICATIONS
-- Tables : user_notification_preferences, push_delivery_logs
-- Idempotence, préférences par catégorie, présence chat actif, retry fiable.
-- Strictement sécurisé par RLS (Server is Source of Truth).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. S'assurer que public.notifications possède les colonnes attendues
-- -----------------------------------------------------------------------------
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'info',
  ADD COLUMN IF NOT EXISTS read BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS data JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS link TEXT;

-- -----------------------------------------------------------------------------
-- 2. TABLE DES PRÉFÉRENCES DE NOTIFICATIONS UTILISATEUR
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_notification_preferences (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  push_enabled BOOLEAN NOT NULL DEFAULT true,
  demandes_enabled BOOLEAN NOT NULL DEFAULT true,
  paiements_enabled BOOLEAN NOT NULL DEFAULT true,
  contrats_enabled BOOLEAN NOT NULL DEFAULT true,
  maintenance_enabled BOOLEAN NOT NULL DEFAULT true,
  messages_enabled BOOLEAN NOT NULL DEFAULT true,
  rappels_enabled BOOLEAN NOT NULL DEFAULT true,
  abonnements_enabled BOOLEAN NOT NULL DEFAULT true,
  active_conversation_id TEXT NULL,
  active_conversation_at TIMESTAMPTZ NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.user_notification_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notif_prefs_select_own" ON public.user_notification_preferences;
CREATE POLICY "notif_prefs_select_own"
  ON public.user_notification_preferences
  FOR SELECT
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "notif_prefs_insert_own" ON public.user_notification_preferences;
CREATE POLICY "notif_prefs_insert_own"
  ON public.user_notification_preferences
  FOR INSERT
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "notif_prefs_update_own" ON public.user_notification_preferences;
CREATE POLICY "notif_prefs_update_own"
  ON public.user_notification_preferences
  FOR UPDATE
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

-- -----------------------------------------------------------------------------
-- 3. TABLE DE JOURNALISATION & IDEMPOTENCE DES LIVRAISONS PUSH ONESIGNAL
--    (Séparée du statut is_read des notifications internes LocaTrust)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.push_delivery_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  category TEXT NOT NULL,
  recipient_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  actor_user_id UUID NULL,
  internal_notification_id UUID NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  target_url TEXT NOT NULL DEFAULT 'https://locatrust.site/dashboard',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'sent', 'skipped_pref', 'skipped_active_chat', 'skipped_self', 'failed')
  ),
  onesignal_notification_id TEXT NULL,
  error_message TEXT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_attempt_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_push_logs_recipient
  ON public.push_delivery_logs(recipient_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_push_logs_retry
  ON public.push_delivery_logs(status, last_attempt_at)
  WHERE status = 'failed';

ALTER TABLE public.push_delivery_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "push_logs_select_own_or_admin" ON public.push_delivery_logs;
CREATE POLICY "push_logs_select_own_or_admin"
  ON public.push_delivery_logs
  FOR SELECT
  USING (recipient_user_id = auth.uid() OR public.is_admin());

-- Les insertions et mises à jour sont réservées au serveur (service_role / Edge Functions)
-- Aucune policy INSERT/UPDATE/DELETE publique n'est créée pour éviter toute falsification client.

-- -----------------------------------------------------------------------------
-- 4. RPC SÉCURISÉE : PRÉSENCE DANS UNE CONVERSATION ACTIVE
--    Permet d'éviter les Push inutiles quand le destinataire lit déjà le chat.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_active_chat_presence(p_conversation_key TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO public.user_notification_preferences (
    user_id,
    active_conversation_id,
    active_conversation_at,
    updated_at
  )
  VALUES (
    v_uid,
    NULLIF(TRIM(COALESCE(p_conversation_key, '')), ''),
    CASE WHEN NULLIF(TRIM(COALESCE(p_conversation_key, '')), '') IS NULL THEN NULL ELSE timezone('utc'::text, now()) END,
    timezone('utc'::text, now())
  )
  ON CONFLICT (user_id) DO UPDATE
  SET
    active_conversation_id = EXCLUDED.active_conversation_id,
    active_conversation_at = EXCLUDED.active_conversation_at,
    updated_at = timezone('utc'::text, now());
END;
$$;

REVOKE ALL ON FUNCTION public.set_active_chat_presence(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_active_chat_presence(TEXT) TO authenticated;

COMMIT;
