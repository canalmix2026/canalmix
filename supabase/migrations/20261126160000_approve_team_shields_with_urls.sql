create or replace function private.approve_team_shield_url_status()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if nullif(pg_catalog.btrim(new.shield_url), '') is not null then
    new.shield_status := 'approved';
  end if;

  return new;
end;
$function$;

drop trigger if exists teams_approve_shield_status_from_url on public.teams;

create trigger teams_approve_shield_status_from_url
before insert or update of shield_url, shield_status
on public.teams
for each row
execute function private.approve_team_shield_url_status();

update public.teams
set shield_status = 'approved'
where nullif(pg_catalog.btrim(shield_url), '') is not null
  and shield_status is distinct from 'approved';
