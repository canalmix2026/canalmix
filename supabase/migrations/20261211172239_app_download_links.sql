create table public.app_download_links (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('android', 'ios')),
  name text not null check (length(name) between 1 and 80),
  button_text text not null check (length(button_text) between 1 and 80),
  url text not null check (length(url) <= 2048 and url ~* '^https://'),
  description text check (description is null or length(description) <= 240),
  sort_order bigint not null default 0 check (sort_order >= 0),
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index app_download_links_public_order_idx
  on public.app_download_links (platform, sort_order, created_at, id);

create trigger app_download_links_touch_updated_at
before update on public.app_download_links
for each row execute function private.touch_updated_at();

alter table public.app_download_links enable row level security;

create policy "Visitors can read active app download links"
  on public.app_download_links for select
  to anon, authenticated
  using (is_active);

create policy "Admins can read every app download link"
  on public.app_download_links for select
  to authenticated
  using (
    exists (
      select 1
      from public.catalog_admins
      where catalog_admins.user_id = (select auth.uid())
    )
  );

create policy "Admins can add app download links"
  on public.app_download_links for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.catalog_admins
      where catalog_admins.user_id = (select auth.uid())
    )
  );

create policy "Admins can update app download links"
  on public.app_download_links for update
  to authenticated
  using (
    exists (
      select 1
      from public.catalog_admins
      where catalog_admins.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1
      from public.catalog_admins
      where catalog_admins.user_id = (select auth.uid())
    )
  );

create policy "Admins can delete app download links"
  on public.app_download_links for delete
  to authenticated
  using (
    exists (
      select 1
      from public.catalog_admins
      where catalog_admins.user_id = (select auth.uid())
    )
  );

revoke all on public.app_download_links from public, anon, authenticated;
grant select on public.app_download_links to anon, authenticated;
grant insert, update, delete on public.app_download_links to authenticated;
grant all on public.app_download_links to service_role;
