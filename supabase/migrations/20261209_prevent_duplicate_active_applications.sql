-- =============================================================================
-- LOCATRUST — ANTI-DOUBLON STRICT DES DEMANDES DE LOCATION EN COURS
-- Date : 2026-12-09
-- Empêche un même locataire d'envoyer une 2e demande pour le même bien
-- tant que sa première demande est encore en cours.
-- =============================================================================

-- 1. Marquer comme refusées les anciennes demandes en attente sur des biens déjà loués
UPDATE public.rental_applications ra
SET status = 'refusee'
FROM public.properties p
WHERE ra.property_id = p.id
  AND ra.status = 'en_attente'
  AND p.status = 'loue';

-- 2. Nettoyer d'éventuels doublons actifs existants (conserver uniquement la demande la plus récente)
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY tenant_id, property_id
      ORDER BY created_at DESC
    ) AS rn
  FROM public.rental_applications
  WHERE tenant_id IS NOT NULL
    AND property_id IS NOT NULL
    AND status IN (
      'en_attente',
      'validee',
      'en_redaction_bail',
      'en_attente_signature_locataire',
      'contrat_signe_locataire',
      'liste_d_attente',
      'contrat_actif'
    )
)
DELETE FROM public.rental_applications
WHERE id IN (SELECT id FROM ranked WHERE rn > 1);

-- 3. Index unique partiel empêchant tout doublon en base de données
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_rental_application_per_tenant_property
ON public.rental_applications (tenant_id, property_id)
WHERE tenant_id IS NOT NULL
  AND property_id IS NOT NULL
  AND status IN (
    'en_attente',
    'validee',
    'en_redaction_bail',
    'en_attente_signature_locataire',
    'contrat_signe_locataire',
    'liste_d_attente',
    'contrat_actif'
  );
