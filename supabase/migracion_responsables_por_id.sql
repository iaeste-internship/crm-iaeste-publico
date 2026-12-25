-- =====================================================================
-- CRM IAESTE · Puntos por persona, no por nombre
-- Ejecutar en Supabase > SQL Editor. Se puede repetir sin romper nada.
--
-- Hasta ahora, al cambiar una empresa de responsable solo se guardaba el NOMBRE de quien la llevaba.
-- Si esa persona cambiaba de nombre, o había dos con el mismo, sus puntos se perdían o iban a otra.
-- Desde ahora se guarda también su identificador.
--
-- No borra ni cambia empresas, historial ni puntos: solo añade una tabla aparte.
-- =====================================================================
begin;

create table if not exists public.responsables_hist (
  id         bigint generated always as identity primary key,
  empresa_id text not null,
  de         uuid,            -- quién la llevaba antes (vacío = sin asignar)
  a          uuid,            -- quién la lleva después
  creado     timestamptz not null default now(),
  unique (empresa_id, creado)
);
-- Nadie la lee ni la escribe directamente desde la web: solo a través de la función de abajo
alter table public.responsables_hist enable row level security;
revoke all on public.responsables_hist from anon, authenticated;

-- 1. Cada cambio de responsable se apunta solo, con la misma hora que en el historial
create or replace function public.crm_guardar_responsable()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
begin
  if new.responsable is distinct from old.responsable then
    insert into public.responsables_hist (empresa_id, de, a, creado)
    values (new.id::text, old.responsable, new.responsable, now())
    on conflict (empresa_id, creado) do nothing;
  end if;
  return null;
end;
$$;
revoke execute on function public.crm_guardar_responsable() from public, anon, authenticated;
drop trigger if exists crm_guardar_responsable on public.empresas;
create trigger crm_guardar_responsable after update on public.empresas
  for each row execute function public.crm_guardar_responsable();

-- 2. Los cambios antiguos: se rellenan los que no dejan dudas (el nombre es de una sola persona)
with personas as (
  select lower(trim(nombre)) as n, (array_agg(id))[1] as id
  from public.profiles group by 1 having count(*) = 1
), cambios as (
  select h.empresa_id::text as empresa_id, h.creado,
         lower(trim(split_part(h.detalle, ' → ', 1))) as de,
         lower(trim(split_part(h.detalle, ' → ', 2))) as a
  from public.historial h
  where h.accion = 'responsable' and h.detalle like '% → %' and h.empresa_id is not null
)
insert into public.responsables_hist (empresa_id, de, a, creado)
select c.empresa_id, p.id, q.id, c.creado
from cambios c
left join personas p on p.n = c.de
left join personas q on q.n = c.a
where p.id is not null or c.de = 'sin asignar'
on conflict (empresa_id, creado) do nothing;

-- 3. Lo que usa la web para calcular los puntos (solo cuentas aprobadas)
create or replace function public.crm_responsables_ids()
returns table (empresa_id text, creado timestamptz, de uuid)
language sql stable security definer
set search_path to 'public'
as $$
  select r.empresa_id, r.creado, r.de
  from public.responsables_hist r
  where exists (select 1 from public.profiles p
                where p.id = auth.uid() and coalesce((to_jsonb(p) ->> 'aprobado')::boolean, true));
$$;
revoke execute on function public.crm_responsables_ids() from public, anon;
grant  execute on function public.crm_responsables_ids() to authenticated;

commit;
notify pgrst, 'reload schema';

-- 4. Comprobación: cambios guardados, y nombres antiguos que no se han podido emparejar
--    (gente que ya no está, que cambió de nombre o que comparte nombre). Esos siguen como hasta ahora.
select 'Cambios guardados por persona' as que, count(*)::text as cuantos from public.responsables_hist
union all
select 'Sin emparejar: ' || trim(split_part(h.detalle, ' → ', 1)), count(*)::text
from public.historial h
where h.accion = 'responsable' and h.detalle like '% → %'
  and not exists (select 1 from public.responsables_hist r where r.empresa_id = h.empresa_id::text and r.creado = h.creado)
group by 1 order by 1;
