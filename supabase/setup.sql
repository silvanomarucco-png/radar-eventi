-- Radar Eventi · sito pubblico + admin
-- Solo aggiunte: non modifica tabelle, viste o policy già usate da altre app (es. events_app).
-- Eseguibile più volte senza effetti collaterali.

-- 1) Flag "richiede prenotazione" sugli eventi
alter table public.events add column if not exists booking_required boolean not null default false;

-- 2) Chi è admin (le email qui dentro possono modificare impostazioni e prenotazioni)
create table if not exists public.admins (
  email text primary key
);
alter table public.admins enable row level security;
-- Nessuna policy: la tabella non è leggibile dal browser. Si gestisce dal SQL Editor:
--   insert into public.admins (email) values ('tua@email.it');

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.admins a where lower(a.email) = lower(auth.email()));
$$;
grant execute on function public.is_admin() to anon, authenticated;

-- 2b) Sito protetto: password di accesso e link di accesso diretto (magic link)
--     Finché l'admin non attiva la protezione il sito resta pubblico.
--     Il browser manda il codice nell'header x-site-token; senza un codice valido la vista
--     events_site e le funzioni dei "mi piace" non restituiscono nulla.
create table if not exists public.site_access (
  id            boolean primary key default true check (id),   -- una sola riga
  enabled       boolean not null default false,
  password_hash text,                                         -- bcrypt (pgcrypto)
  updated_at    timestamptz not null default now()
);
insert into public.site_access (id) values (true) on conflict (id) do nothing;

create table if not exists public.access_links (
  id           uuid primary key default gen_random_uuid(),
  token        text not null unique,
  kind         text not null default 'link' check (kind in ('link', 'password')),
  label        text,
  created_at   timestamptz not null default now(),
  revoked_at   timestamptz,
  last_used_at timestamptz,
  uses         integer not null default 0
);
alter table public.site_access enable row level security;
alter table public.access_links enable row level security;
-- Nessuna policy: si passa solo dalle funzioni qui sotto.
revoke all on public.site_access, public.access_links from anon, authenticated;

create or replace function public.site_token()
returns text language sql stable set search_path = public
as $$
  select nullif(nullif(current_setting('request.headers', true), '')::json ->> 'x-site-token', '');
$$;

-- true se il visitatore può vedere il sito
create or replace function public.site_access_ok()
returns boolean language sql stable security definer set search_path = public
as $$
  select not coalesce((select enabled from public.site_access), false)
      or public.is_admin()
      or exists (select 1 from public.access_links l
                 where l.token = public.site_token() and l.revoked_at is null);
$$;

-- Chiamata all'apertura di ogni pagina: dice se serve la password e conta l'uso del link
create or replace function public.site_access_status()
returns json language plpgsql security definer set search_path = public
as $$
declare
  prot boolean := coalesce((select enabled from public.site_access), false);
  tok  text := public.site_token();
  link public.access_links;
begin
  if tok is not null then
    update public.access_links set last_used_at = now(), uses = uses + 1
     where token = tok and revoked_at is null
    returning * into link;
  end if;
  return json_build_object(
    'protected', prot,
    'ok', not prot or link.id is not null or public.is_admin(),
    'token_invalid', tok is not null and link.id is null);
end;
$$;

-- Password giusta: restituisce un codice da salvare nel browser. Sbagliata: null.
create or replace function public.site_login(p_password text)
returns text language plpgsql volatile security definer set search_path = public, extensions
as $$
declare
  cfg public.site_access := (select s from public.site_access s);
  tok text;
begin
  if cfg.password_hash is null or p_password is null
     or extensions.crypt(p_password, cfg.password_hash) <> cfg.password_hash then
    perform pg_sleep(1);   -- rallenta i tentativi a caso
    return null;
  end if;
  tok := translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/', '-_');
  insert into public.access_links (token, kind, label, last_used_at, uses)
  values (tok, 'password', 'Accesso con password', now(), 1);
  return tok;
end;
$$;

-- Funzioni admin
create or replace function public.admin_site_access()
returns json language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'solo admin'; end if;
  return json_build_object(
    'enabled', (select enabled from public.site_access),
    'has_password', (select password_hash is not null from public.site_access),
    'password_devices', (select count(*) from public.access_links where kind = 'password' and revoked_at is null),
    'links', coalesce((select json_agg(l order by l.revoked_at is not null, l.created_at desc)
                         from (select id, token, label, created_at, revoked_at, last_used_at, uses
                                 from public.access_links where kind = 'link') l), '[]'::json));
end;
$$;

-- p_password null = la password non cambia. Cambiandola, chi era entrato con la vecchia deve reinserirla.
create or replace function public.admin_set_site_access(p_enabled boolean, p_password text default null)
returns void language plpgsql security definer set search_path = public, extensions
as $$
begin
  if not public.is_admin() then raise exception 'solo admin'; end if;
  if p_password is not null then
    if length(p_password) < 4 then raise exception 'La password deve avere almeno 4 caratteri'; end if;
    update public.site_access set password_hash = extensions.crypt(p_password, extensions.gen_salt('bf')) where id;
    update public.access_links set revoked_at = now() where kind = 'password' and revoked_at is null;
  end if;
  update public.site_access set enabled = coalesce(p_enabled, enabled), updated_at = now() where id;  -- Supabase rifiuta UPDATE senza WHERE
end;
$$;

create or replace function public.admin_create_access_link(p_label text)
returns json language plpgsql security definer set search_path = public, extensions
as $$
declare
  l public.access_links;
begin
  if not public.is_admin() then raise exception 'solo admin'; end if;
  insert into public.access_links (token, label)
  values (translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/', '-_'),
          nullif(trim(p_label), ''))
  returning * into l;
  return json_build_object('id', l.id, 'token', l.token, 'label', l.label, 'created_at', l.created_at,
                           'revoked_at', null, 'last_used_at', null, 'uses', 0);
end;
$$;

-- p_revoke true = disattiva, false = riattiva, null = elimina (solo se già disattivato)
create or replace function public.admin_update_access_link(p_id uuid, p_revoke boolean)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'solo admin'; end if;
  if p_revoke is null then
    delete from public.access_links where id = p_id and kind = 'link' and revoked_at is not null;
  else
    update public.access_links set revoked_at = case when p_revoke then now() end
     where id = p_id and kind = 'link';
  end if;
end;
$$;

revoke execute on function public.site_token(), public.site_access_ok(), public.site_access_status(),
  public.site_login(text), public.admin_site_access(), public.admin_set_site_access(boolean, text),
  public.admin_create_access_link(text), public.admin_update_access_link(uuid, boolean) from public, anon, authenticated;
grant execute on function public.site_token(), public.site_access_ok(), public.site_access_status(),
  public.site_login(text) to anon, authenticated;
grant execute on function public.admin_site_access(), public.admin_set_site_access(boolean, text),
  public.admin_create_access_link(text), public.admin_update_access_link(uuid, boolean) to authenticated;

-- 3) Impostazioni del sito
--    visible_weeks  : ["2026-10-26", ...]  lunedì delle settimane visibili
--    booking_alerts : {"month": true, "fortnight": true}
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
insert into public.app_settings (key, value) values
  ('visible_weeks', '[]'::jsonb),
  ('booking_alerts', '{"month": true, "fortnight": true}'::jsonb)
on conflict (key) do nothing;

alter table public.app_settings enable row level security;
drop policy if exists "impostazioni: lettura pubblica" on public.app_settings;
create policy "impostazioni: lettura pubblica" on public.app_settings
  for select to anon, authenticated using (true);
drop policy if exists "impostazioni: scrittura admin" on public.app_settings;
create policy "impostazioni: scrittura admin" on public.app_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select on public.app_settings to anon, authenticated;
grant insert, update on public.app_settings to authenticated;

-- 4) L'admin può aggiornare gli eventi (es. booking_required). La lettura resta pubblica.
drop policy if exists "eventi: modifica admin" on public.events;
create policy "eventi: modifica admin" on public.events
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
grant update (booking_required) on public.events to authenticated;

-- 5) Vista dedicata al nuovo sito (events_app resta invariata per l'app esistente)
create or replace view public.events_site as
select e.id, e.title, e.date, e."time", e.venue, e.comune, e.zone, e.cat, e.link, e.source,
       e.description, e.full_description, e.booking_required, e.first_seen_at,
       (e.first_seen_at > m.prev_scan) as is_new,
       m.last_scan
from public.events e
cross join public.scan_meta m
where coalesce(e.hidden, false) = false
  and (select public.site_access_ok());   -- sito protetto: niente eventi senza accesso
grant select on public.events_site to anon, authenticated;

-- 6) FACOLTATIVO (consigliato): scan_meta e scan_log oggi hanno RLS disattivato,
--    quindi chiunque abbia la chiave pubblica può modificarle. Prima di attivarlo verifica
--    che lo scanner scriva con la service role key o via SQL (che ignorano RLS).
-- alter table public.scan_meta enable row level security;
-- create policy "scan_meta: lettura pubblica" on public.scan_meta for select to anon, authenticated using (true);
-- alter table public.scan_log enable row level security;
