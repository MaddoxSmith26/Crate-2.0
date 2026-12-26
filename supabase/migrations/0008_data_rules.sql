-- Crate migration 0008: rules that were only checked in the app.
--
-- * Ratings off the 0.1 step are refused instead of rounded.
-- * A second copy of an album you already have needs a pressing note.
-- * Tapping Play twice does not count two listens.
-- * A gift claim can be marked "bought", which stops it expiring.

-- ------------------------------------------------------- ratings on 0.1
-- numeric(3,1) silently rounded 7.25 to 7.3. A wider type plus a check
-- refuses it. The two views that read the column are rebuilt around the change.
drop view public.album_scores;
drop view public.album_marks;

alter table public.track_marks alter column rating type numeric(4, 2);
alter table public.track_marks
  add constraint rating_on_tenth_step check (rating is null or rating * 10 = round(rating * 10));

create view public.album_scores with (security_invoker = true) as
with marked as (
  select distinct m.user_id, t.album_id
  from public.track_marks m
  join public.tracks t on t.id = m.track_id
),
totals as (
  select
    mk.user_id,
    mk.album_id,
    count(*) filter (where not coalesce(m.is_interlude, false)) as countable_tracks,
    count(m.rating) filter (where not coalesce(m.is_interlude, false)) as rated_tracks,
    count(*) filter (where coalesce(m.is_interlude, false)) as interlude_tracks,
    avg(m.rating) filter (where not coalesce(m.is_interlude, false)) as rating
  from marked mk
  join public.tracks t on t.album_id = mk.album_id
  left join public.track_marks m on m.track_id = t.id and m.user_id = mk.user_id
  group by mk.user_id, mk.album_id
)
select
  s.user_id,
  s.album_id,
  a.title,
  a.artist,
  a.year,
  a.cover_url,
  s.countable_tracks::int,
  s.rated_tracks::int,
  s.interlude_tracks::int,
  s.rating::float8 as rating,
  case
    when s.rated_tracks = 0 then 'not_started'
    when s.rated_tracks = s.countable_tracks then 'complete'
    else 'in_progress'
  end as status
from totals s
join public.albums a on a.id = s.album_id;

create view public.album_marks with (security_invoker = true) as
select m.user_id, t.album_id, m.track_id, m.rating::float8 as rating, m.is_interlude
from public.track_marks m
join public.tracks t on t.id = m.track_id;

grant select on public.album_scores, public.album_marks to authenticated;

-- ---------------------------------------------------------- adding a copy
-- Copies are now added only through this function. A first copy needs
-- nothing extra. Another copy of an album you already have must say which
-- pressing it is, so a duplicate is never created by accident.
create function public.add_copy(p_album uuid, p_note text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.albums where id = p_album) then
    raise exception 'album_not_found';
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
  return v_id;
end;
$$;
revoke execute on function public.add_copy(uuid, text) from public, anon;
grant execute on function public.add_copy(uuid, text) to authenticated;
revoke insert on public.copies from authenticated;

-- ------------------------------------------------------------- play twice
-- If the same album was started in the last 20 minutes and is still
-- playing, Play returns that session instead of counting another listen.
create or replace function public.start_listening(p_album uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select id into v_id from public.listens
  where user_id = auth.uid() and album_id = p_album and source = 'now_playing'
    and ended_at is null and listened_at > now() - interval '20 minutes'
  order by listened_at desc limit 1;
  if v_id is not null then return v_id; end if;

  update public.listens set ended_at = now()
  where user_id = auth.uid() and source = 'now_playing' and ended_at is null;
  insert into public.listens (user_id, album_id, source) values (auth.uid(), p_album, 'now_playing')
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------- gift claims: bought
-- "I'm getting this" expires after a month if nothing happens. Buying it is
-- something happening: a bought claim stays until the wisher adds the
-- record or the claimer cancels. Still hidden from the wisher.
alter table public.wishlist_claims add column bought_at timestamptz;

create function public.mark_claim_bought(p_claim uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.wishlist_claims
     set bought_at = now(), expires_at = 'infinity'
   where id = p_claim and claimer_id = auth.uid() and expires_at > now();
  if not found then raise exception 'wishlist_item_not_found'; end if;
end;
$$;
revoke execute on function public.mark_claim_bought(uuid) from public, anon;
grant execute on function public.mark_claim_bought(uuid) to authenticated;

create or replace view public.wishlist_view with (security_invoker = true) as
select
  w.id as item_id,
  w.user_id,
  p.display_name as user_name,
  w.album_id,
  a.title, a.artist, a.year, a.cover_url,
  w.note,
  w.added_at,
  cl.id as claim_id,
  cl.claimer_id,
  cp.display_name as claimer_name,
  cl.expires_at as claim_expires_at,
  cl.bought_at as claim_bought_at
from public.wishlist_items w
join public.albums a on a.id = w.album_id
join public.profiles p on p.id = w.user_id
left join public.wishlist_claims cl on cl.item_id = w.id
left join public.profiles cp on cp.id = cl.claimer_id;
