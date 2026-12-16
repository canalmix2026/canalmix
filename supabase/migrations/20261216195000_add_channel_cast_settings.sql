alter table public.channels
  add column if not exists embed_cast_settings jsonb not null default '{}'::jsonb;

do $migration$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conrelid = 'public.channels'::regclass
      and conname = 'channels_embed_cast_settings_object'
  ) then
    alter table public.channels
      add constraint channels_embed_cast_settings_object
      check (pg_catalog.jsonb_typeof(embed_cast_settings) = 'object');
  end if;
end;
$migration$;

comment on column public.channels.embed_cast_settings is
  'Google Cast media configuration keyed by the player option UUID. Only administrator actions write this field.';
