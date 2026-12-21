-- Permite que un ADMINISTRADOR cambie el rol de otros usuarios.
-- Antes solo existía "editar perfil propio" (cada uno solo podía modificarse a sí mismo),
-- por eso el cambio de rol se ignoraba en silencio. Además, esa política dejaba que
-- cualquier usuario se pusiera a sí mismo como admin; esto también lo cierra.

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from users where id = auth.uid() and role = 'admin');
$$;

drop policy if exists "editar perfil propio" on users;
drop policy if exists "admin gestiona usuarios" on users;

-- Cada usuario puede editar su propio perfil (nombre); el admin puede editar a todos.
create policy "editar perfil propio" on users for update
  using (auth.uid() = id) with check (auth.uid() = id);
create policy "admin gestiona usuarios" on users for update
  using (public.is_admin()) with check (public.is_admin());

-- Solo un admin puede cambiar el campo "role" (evita que alguien se autoascienda).
create or replace function public.protect_user_role()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role and not public.is_admin() then
    raise exception 'Solo un administrador puede cambiar roles';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_user_role on users;
create trigger protect_user_role before update on users
  for each row execute function public.protect_user_role();
