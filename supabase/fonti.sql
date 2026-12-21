-- Siti letti dalle scansioni Radar Concerti (già applicata al database il 2026-12-21).
-- Ordine = priority crescente. Gestiti da /fonti (admin) e dagli agenti di scansione via MCP.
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
