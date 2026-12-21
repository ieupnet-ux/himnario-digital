-- Varias categorías por canción.
-- songs.category_id sigue existiendo como categoría PRINCIPAL (compatibilidad con
-- importadores y consultas existentes); song_categories guarda TODAS las categorías.

create table if not exists song_categories (
  song_id uuid not null references songs(id) on delete cascade,
  category_id uuid not null references categories(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (song_id, category_id)
);
create index if not exists song_categories_category_idx on song_categories (category_id);

alter table song_categories enable row level security;
drop policy if exists "lectura publica song_categories" on song_categories;
drop policy if exists "staff escribe song_categories" on song_categories;
create policy "lectura publica song_categories" on song_categories for select using (true);
create policy "staff escribe song_categories" on song_categories for all
  using (public.is_staff()) with check (public.is_staff());

-- Copia la categoría actual de cada canción a la nueva tabla
insert into song_categories (song_id, category_id)
select id, category_id from songs where category_id is not null
on conflict do nothing;

-- Mantiene sincronizada la categoría principal: cualquier alta o cambio de
-- songs.category_id (formulario, Excel, JSON, API) queda registrado también aquí.
create or replace function public.sync_primary_category()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.category_id is not null then
    insert into song_categories (song_id, category_id)
    values (new.id, new.category_id)
    on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_primary_category on songs;
create trigger sync_primary_category
  after insert or update of category_id on songs
  for each row execute function public.sync_primary_category();
