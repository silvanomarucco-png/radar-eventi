-- Modulo contatti e iscrizione agli avvisi via email (privacy by design)
-- Da eseguire una volta in Supabase › SQL Editor. Aggiunge solo oggetti nuovi.
--
-- Minimizzazione: si salvano solo email, testo del messaggio, la presa visione dell'informativa
-- (con versione e data) e, separato, l'eventuale consenso agli avvisi email. Niente nome, telefono o IP.
-- Il sito pubblico non può leggere queste tabelle: scrive solo tramite la funzione submit_contact.
-- Conservazione: i messaggi si cancellano da soli dopo 12 mesi (vedi Privacy policy).

create table if not exists public.contact_messages (
  id              bigint generated always as identity primary key,
  created_at      timestamptz not null default now(),
  email           text not null,
  message         text not null,
  privacy_version text not null,         -- versione dell'informativa mostrata
  newsletter      boolean not null default false
);

create table if not exists public.newsletter_subscribers (
  email           text primary key,
  consent_at      timestamptz not null default now(),
  privacy_version text not null,
  source          text not null default 'modulo contatti'
);

alter table public.contact_messages enable row level security;
alter table public.newsletter_subscribers enable row level security;
revoke all on public.contact_messages, public.newsletter_subscribers from anon, authenticated;
grant select, delete on public.contact_messages, public.newsletter_subscribers to authenticated;

-- Solo gli admin (vedi setup.sql) leggono e cancellano
drop policy if exists contact_admin on public.contact_messages;
create policy contact_admin on public.contact_messages for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists newsletter_admin on public.newsletter_subscribers;
create policy newsletter_admin on public.newsletter_subscribers for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create or replace function public.submit_contact(
  p_email text,
  p_message text,
  p_privacy_ack boolean,
  p_privacy_version text,
  p_newsletter boolean default false
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(trim(p_email));
begin
  if p_privacy_ack is not true then
    raise exception 'Serve la presa visione dell''informativa privacy' using errcode = '22023';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    raise exception 'Email non valida' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_message, ''))) = 0 or length(p_message) > 4000 then
    raise exception 'Messaggio vuoto o troppo lungo' using errcode = '22023';
  end if;
  -- Freno allo spam: al massimo 5 messaggi all'ora dalla stessa email
  if (select count(*) from contact_messages where email = v_email and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Troppi messaggi, riprova più tardi' using errcode = '22023';
  end if;

  insert into contact_messages (email, message, privacy_version, newsletter)
  values (v_email, trim(p_message), left(coalesce(p_privacy_version, '?'), 20), coalesce(p_newsletter, false));

  if p_newsletter is true then
    insert into newsletter_subscribers (email, privacy_version)
    values (v_email, left(coalesce(p_privacy_version, '?'), 20))
    on conflict (email) do update set consent_at = now(), privacy_version = excluded.privacy_version;
  end if;

  -- Conservazione limitata: via i messaggi più vecchi di 12 mesi
  delete from contact_messages where created_at < now() - interval '12 months';
end;
$$;

revoke all on function public.submit_contact(text, text, boolean, text, boolean) from public;
grant execute on function public.submit_contact(text, text, boolean, text, boolean) to anon, authenticated;
