-- Crate migration 0009: pressing details from Discogs.
--
-- MusicBrainz still defines the album. Discogs describes the physical
-- record: a copy can now say which pressing it is (label, catalogue number,
-- year, country, format) and point at its Discogs release. An album can
-- remember its Discogs "master", so the next person skips the lookup.

-- ------------------------------------------------------------------ albums
alter table public.albums add column discogs_master_id bigint check (discogs_master_id > 0);
grant select (discogs_master_id) on public.albums to authenticated;

-- Records the album's Discogs master once. It cannot be changed afterwards,
-- so nobody can repoint an album other people rely on.
create function public.set_album_discogs_master(p_album uuid, p_master bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if p_master is null or p_master <= 0 then raise exception 'invalid_discogs_id'; end if;
  update public.albums set discogs_master_id = p_master
  where id = p_album and discogs_master_id is null;
end;
$$;
revoke execute on function public.set_album_discogs_master(uuid, bigint) from public, anon;
grant execute on function public.set_album_discogs_master(uuid, bigint) to authenticated;

-- ------------------------------------------------------------------ copies
alter table public.copies
  add column discogs_release_id bigint check (discogs_release_id > 0),
  add column label text check (char_length(label) <= 200),
  add column catalog_number text check (char_length(catalog_number) <= 100),
  add column pressing_year int check (pressing_year between 1860 and 2200),
  add column pressing_country text check (char_length(pressing_country) <= 60),
  add column format_details text check (char_length(format_details) <= 300);

-- Writes pressing details onto a copy from
--   { release_id, label, catalog_number, year, country, format }
-- A null or empty object clears them. Internal: callers check ownership.
create function public.apply_pressing(p_copy uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v jsonb := coalesce(p, '{}'::jsonb);
begin
  if jsonb_typeof(v) <> 'object' then raise exception 'invalid_pressing'; end if;
  update public.copies set
    discogs_release_id = case when (v ->> 'release_id') ~ '^[0-9]{1,15}$' and (v ->> 'release_id')::bigint > 0 then (v ->> 'release_id')::bigint end,
    label = left(nullif(trim(v ->> 'label'), ''), 200),
    catalog_number = left(nullif(trim(v ->> 'catalog_number'), ''), 100),
    pressing_year = case when (v ->> 'year') ~ '^[0-9]{4}$' and (v ->> 'year')::int between 1860 and 2200 then (v ->> 'year')::int end,
    pressing_country = left(nullif(trim(v ->> 'country'), ''), 60),
    format_details = left(nullif(trim(v ->> 'format'), ''), 300)
  where id = p_copy;
end;
$$;
revoke execute on function public.apply_pressing(uuid, jsonb) from public, anon, authenticated;

-- add_copy gains an optional pressing. Picking a pressing also satisfies the
-- "say which pressing" rule for another copy of an album you already have:
-- the note is filled in from the pressing when none was typed.
drop function public.add_copy(uuid, text);
create function public.add_copy(p_album uuid, p_note text default null, p_pressing jsonb default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.albums where id = p_album) then
    raise exception 'album_not_found';
  end if;
  if v_note is null and p_pressing is not null and jsonb_typeof(p_pressing) = 'object' then
    v_note := left(nullif(concat_ws(', ',
      nullif(trim(p_pressing ->> 'label'), ''),
      nullif(trim(p_pressing ->> 'catalog_number'), ''),
      nullif(trim(p_pressing ->> 'year'), ''),
      nullif(trim(p_pressing ->> 'country'), '')), ''), 120);
  end if;
  if v_note is null and exists (
    select 1 from public.copies
    where owner_id = auth.uid() and album_id = p_album and removed_at is null
  ) then
    raise exception 'pressing_note_required' using hint = 'You already have this album. Say which pressing the new copy is.';
  end if;
  insert into public.copies (owner_id, album_id, pressing_note)
  values (auth.uid(), p_album, v_note)
  returning id into v_id;
  if p_pressing is not null then perform public.apply_pressing(v_id, p_pressing); end if;
  return v_id;
end;
$$;
revoke execute on function public.add_copy(uuid, text, jsonb) from public, anon;
grant execute on function public.add_copy(uuid, text, jsonb) to authenticated;

-- Sets, changes or clears (null) the pressing of a copy you own.
create function public.set_copy_pressing(p_copy uuid, p_pressing jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.copies
    where id = p_copy and owner_id = auth.uid() and removed_at is null
  ) then
    raise exception 'record_not_found';
  end if;
  perform public.apply_pressing(p_copy, p_pressing);
end;
$$;
revoke execute on function public.set_copy_pressing(uuid, jsonb) from public, anon;
grant execute on function public.set_copy_pressing(uuid, jsonb) to authenticated;

-- Collection rows now carry the pressing details.
create or replace view public.collection_items with (security_invoker = true) as
select
  c.id as copy_id,
  c.owner_id,
  p.display_name as owner_name,
  c.album_id,
  a.title,
  a.artist,
  a.year,
  a.cover_url,
  c.pressing_note,
  c.added_at,
  l.id as loan_id,
  l.borrower_id as lent_to,
  case when l.id is not null then coalesce(b.display_name, 'a former member') end as lent_to_name,
  l.decided_at as lent_at,
  c.discogs_release_id,
  c.label,
  c.catalog_number,
  c.pressing_year,
  c.pressing_country,
  c.format_details
from public.copies c
join public.albums a on a.id = c.album_id
join public.profiles p on p.id = c.owner_id
left join public.loans l on l.copy_id = c.id and l.status = 'approved'
left join public.profiles b on b.id = l.borrower_id
where c.removed_at is null;
