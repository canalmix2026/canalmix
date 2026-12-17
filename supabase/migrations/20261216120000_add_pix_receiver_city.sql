alter table public.pix_donation_settings
  add column receiver_city text not null default ''
    check (char_length(receiver_city) <= 15);

drop policy if exists "Visitors can read complete active Pix settings"
  on public.pix_donation_settings;

create policy "Visitors can read complete active Pix settings"
  on public.pix_donation_settings for select
  to anon, authenticated
  using (
    is_active
    and btrim(pix_key) <> ''
    and btrim(receiver_name) <> ''
    and btrim(receiver_city) <> ''
  );
