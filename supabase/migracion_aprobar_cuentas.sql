-- =====================================================================
-- CRM IAESTE · Aprobación de cuentas nuevas y protección de roles
-- Ejecutar en Supabase > SQL Editor. Se puede repetir sin romper nada.
--
-- · Las cuentas que ya existen siguen entrando igual (quedan aprobadas).
-- · Las cuentas nuevas no ven ni tocan nada hasta que un admin las apruebe en Equipo.
-- · Nadie puede subirse el rol ni aprobarse, aunque lo intente sin pasar por la web.
-- No borra ni cambia empresas, historial ni puntos.
-- =====================================================================
begin;

-- 1. Columna «aprobado»: verdadero para las cuentas actuales, falso para las que se creen desde ahora
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'profiles' and column_name = 'aprobado') then
    alter table public.profiles add column aprobado boolean not null default true;
  end if;
end $$;
alter table public.profiles alter column aprobado set default false;

-- 2. ¿La cuenta que hace la consulta está aprobada?
create or replace function public.crm_aprobado()
returns boolean
language sql stable security definer
set search_path to 'public'
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and aprobado);
$$;
revoke execute on function public.crm_aprobado() from public, anon;
grant  execute on function public.crm_aprobado() to authenticated;

-- 3. Condición extra en TODAS las tablas. Es «restrictive»: se suma a los permisos que ya hay,
--    nunca da acceso a nada nuevo. En profiles, una cuenta pendiente solo ve su propia fila.
do $$
declare t record;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p') loop
    execute format('drop policy if exists crm_solo_aprobados on public.%I', t.relname);
    if t.relname <> 'profiles' then
      execute format('create policy crm_solo_aprobados on public.%I as restrictive for all to authenticated
                      using ((select public.crm_aprobado())) with check ((select public.crm_aprobado()))', t.relname);
    end if;
  end loop;
end $$;

drop policy if exists crm_aprobados_ver    on public.profiles;
drop policy if exists crm_aprobados_crear  on public.profiles;
drop policy if exists crm_aprobados_editar on public.profiles;
drop policy if exists crm_aprobados_borrar on public.profiles;
create policy crm_aprobados_ver    on public.profiles as restrictive for select to authenticated
  using (id = (select auth.uid()) or (select public.crm_aprobado()));
create policy crm_aprobados_crear  on public.profiles as restrictive for insert to authenticated
  with check ((select public.crm_aprobado()));
create policy crm_aprobados_editar on public.profiles as restrictive for update to authenticated
  using ((select public.crm_aprobado())) with check ((select public.crm_aprobado()));
create policy crm_aprobados_borrar on public.profiles as restrictive for delete to authenticated
  using ((select public.crm_aprobado()));

-- 4. Estas funciones de lectura solo pedían tener sesión: ahora piden cuenta aprobada
do $$
declare f record; antes text; despues text;
begin
  for f in select p.oid from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           join pg_language l on l.oid = p.prolang
           where n.nspname = 'public' and l.lanname = 'sql'
             and p.proname in ('ranking_datos', 'crm_becas_empresas', 'patrocinios_firmados', 'crm_cambios_responsable') loop
    antes := pg_get_functiondef(f.oid);
    despues := regexp_replace(antes, 'auth\.uid\(\)\s+is\s+not\s+null', 'public.crm_aprobado()', 'gi');
    if despues <> antes then execute despues; end if;
  end loop;
end $$;

-- 5. Solo un admin cambia rol, centro, secretaría, aprobación… (cualquier cosa que no sea el nombre),
--    y solo un admin general nombra o modifica a otro admin general
create or replace function public.crm_profiles_guard()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_quien text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '');
  v_rol   text;
begin
  if v_quien not in ('anon', 'authenticated') then return new; end if;  -- SQL Editor
  if (to_jsonb(new) - 'nombre') is not distinct from (to_jsonb(old) - 'nombre') then return new; end if;
  select rol into v_rol from public.profiles where id = auth.uid() and aprobado;
  if coalesce(v_rol, '') not in ('admin', 'superadmin') then
    raise exception 'Solo un admin puede cambiar el rol, el centro o la aprobación de una cuenta';
  end if;
  if v_rol <> 'superadmin' and (new.rol = 'superadmin' or old.rol = 'superadmin') then
    raise exception 'Solo un admin general puede nombrar o modificar a otro admin general';
  end if;
  return new;
end;
$$;
drop trigger if exists crm_profiles_guard on public.profiles;
create trigger crm_profiles_guard before update on public.profiles
  for each row execute function public.crm_profiles_guard();

commit;

-- 6. Comprobación: pásale a Claude lo que salga aquí
select * from (
  select 1 as orden, 'Cuentas' as control,
         count(*) filter (where aprobado) || ' aprobadas, ' || count(*) filter (where not aprobado) || ' pendientes' as detalle
  from public.profiles
  union all
  select 2, 'GRAVE: tabla sin RLS', c.relname::text
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
  union all
  select 3, 'REVISAR: función que no comprueba permisos', p.proname::text
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef and p.prorettype <> 'trigger'::regtype
    and has_function_privilege('authenticated', p.oid, 'execute')
    and p.proname not in ('is_admin', 'is_superadmin', 'mi_centro', 'crm_mi_rol', 'crm_mi_centro', 'crm_aprobado')
    and p.prosrc !~* '(crm_aprobado|is_admin|is_superadmin|gestiona_|pat_puede|crm_mi_rol)'
  union all
  select 4, 'Regla de ' || tablename || ' (' || cmd || ')', 'si: ' || coalesce(qual, '—') || ' | al guardar: ' || coalesce(with_check, '—')
  from pg_policies
  where schemaname = 'public' and permissive = 'PERMISSIVE' and cmd <> 'SELECT'
    and tablename in ('profiles', 'grupos_miembros', 'empresas', 'historial')
) r order by orden, control, detalle limit 500;
