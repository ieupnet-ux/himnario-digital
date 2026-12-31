-- Tonos alternativos por canción (ej.: un grupo la canta en Rem y otro en La).
-- Se guardan en cifrado americano ("Dm", "A", "F#m"). Ejecutar una vez en el SQL Editor de Supabase.
alter table public.songs
  add column if not exists alt_keys text[] not null default '{}';
