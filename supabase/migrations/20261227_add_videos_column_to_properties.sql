-- Ajout de la colonne videos sur public.properties (idempotent)
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS videos TEXT[] DEFAULT '{}';
