-- Siti letti dalle scansioni Radar Concerti (già applicata al database il 2026-12-21).
-- Ordine = priority crescente, calcolata dal ranking (in fondo al file).
create table if not exists public.scan_sources (
  id bigint generated always as identity primary key,
  priority integer not null default 1000,
  name text not null,
  url text not null unique,
  region text not null default 'alto-adige' check (region in ('alto-adige','trento')),
  kind text not null default 'eventi',
  enabled boolean not null default true,
  status text not null default 'non testato',
  note text,
  pages integer not null default 0,
  added_by text not null default 'admin' check (added_by in ('admin','claude')),
  error_count integer not null default 0,
  last_error text,
  last_checked date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.scan_sources enable row level security;
create policy "fonti: lettura pubblica" on public.scan_sources for select to anon, authenticated using (true);
create policy "fonti: scrittura admin" on public.scan_sources for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Priorità dei siti = posizione nel ranking (stessa formula di src/lib/ranking.js):
-- eventi trovati × (2 × (novità degli ultimi 7 giorni + 1)). A parità: più eventi, poi l'ordine precedente.
-- Le scansioni la richiamano prima di leggere l'elenco; il trigger la richiama a fine scansione.
create or replace function public.recompute_scan_priority()
returns void language sql volatile security definer set search_path = public
as $$
  with src as (
    select id, priority,
      lower(regexp_replace(substring(url from '^https?://([^/:?#]+)'), '^www\.', '', 'i')) as host
    from scan_sources
  ), hosts as (
    select host, regexp_replace(regexp_replace(host, '\.[^.]+$', ''), '[^a-z0-9]', '', 'g') as plain,
      row_number() over (order by min(priority), min(id)) as ord
    from src where host is not null group by host
  ), ev as (
    select lower(coalesce(source, '')) as s, first_seen_at,
      lower(regexp_replace(substring(link from '^https?://([^/:?#]+)'), '^www\.', '', 'i')) as link
    from events where coalesce(hidden, false) = false
  ), counts as (
    select m.host, count(*) as found,
      count(*) filter (where ev.first_seen_at >= now() - interval '7 days') as fresh
    from ev cross join lateral (
      select h.host from hosts h
      where strpos(ev.s, h.host) > 0
         or regexp_replace(ev.s, '[^a-z0-9]', '', 'g') = h.plain
         or ev.link = h.host or ev.link like '%.' || h.host
      order by case when strpos(ev.s, h.host) > 0 then 1
                    when regexp_replace(ev.s, '[^a-z0-9]', '', 'g') = h.plain then 2 else 3 end,
        strpos(ev.s, h.host), h.ord
      limit 1
    ) m group by m.host
  ), ranked as (
    select src.id, 10 * row_number() over (
      order by coalesce(c.found * 2 * (c.fresh + 1), 0) desc, coalesce(c.found, 0) desc, src.priority, src.id) as p
    from src left join counts c using (host)
  )
  update scan_sources t set priority = r.p from ranked r where r.id = t.id and t.priority <> r.p;
$$;
revoke execute on function public.recompute_scan_priority() from public, anon, authenticated;

create or replace function public.scan_priority_after_scan()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  perform public.recompute_scan_priority();
  return null;
exception when others then   -- un errore qui non deve bloccare la scansione
  raise warning 'priorità non ricalcolata: %', sqlerrm;
  return null;
end;
$$;
revoke execute on function public.scan_priority_after_scan() from public, anon, authenticated;

create or replace trigger scan_priority_after_scan
  after update of last_scan on public.scan_meta
  for each statement execute function public.scan_priority_after_scan();
