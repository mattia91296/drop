create table if not exists public.vacanze (
  id text primary key,
  place text not null,
  area text not null default '',
  start date not null,
  "end" date not null,
  text text not null default '',
  photos jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.puntine (
  id text primary key,
  place text not null default '',
  area text not null default '',
  album_id text not null default '',
  created_at timestamptz not null default now()
);

alter table public.vacanze enable row level security;
alter table public.puntine enable row level security;

drop policy if exists vacanze_auth on public.vacanze;
create policy vacanze_auth on public.vacanze
  for all to authenticated
  using (true)
  with check (true);

drop policy if exists puntine_auth on public.puntine;
create policy puntine_auth on public.puntine
  for all to authenticated
  using (true)
  with check (true);

insert into storage.buckets (id, name, public)
values ('foto', 'foto', false)
on conflict (id) do nothing;

drop policy if exists foto_lettura on storage.objects;
create policy foto_lettura on storage.objects
  for select to authenticated
  using (bucket_id = 'foto');

drop policy if exists foto_scrittura on storage.objects;
create policy foto_scrittura on storage.objects
  for insert to authenticated
  with check (bucket_id = 'foto');

drop policy if exists foto_aggiorna on storage.objects;
create policy foto_aggiorna on storage.objects
  for update to authenticated
  using (bucket_id = 'foto');

drop policy if exists foto_cancella on storage.objects;
create policy foto_cancella on storage.objects
  for delete to authenticated
  using (bucket_id = 'foto');
