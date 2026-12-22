alter table public.app_download_links
  drop constraint if exists app_download_links_platform_check;

alter table public.app_download_links
  add constraint app_download_links_platform_check
  check (platform in ('android', 'ios', 'android_tv_box'));
