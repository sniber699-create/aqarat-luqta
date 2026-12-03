begin;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'sponsored_ads_active_requires_final_creative'
      and conrelid = 'public.sponsored_ads'::regclass
  ) then
    alter table public.sponsored_ads
      add constraint sponsored_ads_active_requires_final_creative
      check (
        status <> 'active'
        or (
          (creative_type = 'text'
            and content_text is not null
            and char_length(btrim(content_text)) >= 3)
          or
          (creative_type in ('image', 'video')
            and (creative_storage_path is not null or creative_url is not null))
        )
      );
  end if;
end
$$;

commit;
