-- Crate: the whole database in one file, for a NEW Supabase project.
-- Paste all of it into the SQL Editor and run it once.
-- Generated from supabase/migrations/ by `npm run db:bundle`. Do not edit by hand.
-- Do not run this on a project that already has Crate tables: apply only the new
-- numbered files from supabase/migrations/ instead.

-- ===== 0001_accounts_and_groups.sql =====

-- Crate migration 0001: accounts and family groups.
--
-- Every table has Row Level Security on. The helper functions below are
-- SECURITY DEFINER so policies can ask "do these two people share a group?"
-- without recursing into the group tables' own policies.

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

-- Creates a profile whenever someone signs up.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), split_part(new.email, '@', 1), 'Someone'), 40)
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ------------------------------------------------------------------ groups
create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  join_code text not null unique,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.groups enable row level security;

create table public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
alter table public.group_members enable row level security;

-- First version: one family group per person. Drop this index to allow more
-- (for example when friends groups arrive).
create unique index group_members_one_group_per_user on public.group_members (user_id);

-- ----------------------------------------------------------------- helpers
create function public.is_group_member(p_group uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.group_members
    where group_id = p_group and user_id = auth.uid()
  );
$$;

-- True for yourself and for anyone in a group with you.
create function public.shares_group_with(p_other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    p_other = auth.uid()
    or exists (
      select 1
      from public.group_members me
      join public.group_members them on them.group_id = me.group_id
      where me.user_id = auth.uid() and them.user_id = p_other
    )
  );
$$;

-- ---------------------------------------------------------------- policies
create policy "profiles: read yourself and your group" on public.profiles
  for select to authenticated using (public.shares_group_with(id));
create policy "profiles: update yourself" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "groups: members read" on public.groups
  for select to authenticated using (public.is_group_member(id));

create policy "group_members: members read" on public.group_members
  for select to authenticated using (public.is_group_member(group_id));

-- Groups are created, joined and left only through the functions below.

-- ------------------------------------------------------------------- RPCs
create function public.generate_join_code() returns text
language plpgsql volatile set search_path = public as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- no 0/O or 1/I
  code text;
begin
  loop
    select string_agg(substr(alphabet, 1 + floor(random() * 32)::int, 1), '')
      into code from generate_series(1, 6);
    exit when not exists (select 1 from public.groups where join_code = code);
  end loop;
  return code;
end;
$$;

create function public.create_group(p_name text) returns public.groups
language plpgsql security definer set search_path = public as $$
declare
  v_group public.groups;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if exists (select 1 from public.group_members where user_id = auth.uid()) then
    raise exception 'already_in_group' using hint = 'Leave your current group first.';
  end if;
  insert into public.groups (name, join_code, created_by)
  values (trim(p_name), public.generate_join_code(), auth.uid())
  returning * into v_group;
  insert into public.group_members (group_id, user_id) values (v_group.id, auth.uid());
  return v_group;
end;
$$;

create function public.join_group(p_code text) returns public.groups
language plpgsql security definer set search_path = public as $$
declare
  v_group public.groups;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if exists (select 1 from public.group_members where user_id = auth.uid()) then
    raise exception 'already_in_group' using hint = 'Leave your current group first.';
  end if;
  select * into v_group from public.groups
  where join_code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if not found then raise exception 'invalid_join_code'; end if;
  insert into public.group_members (group_id, user_id) values (v_group.id, auth.uid());
  return v_group;
end;
$$;

-- Leaving removes the membership and deletes the group once it is empty.
create function public.leave_group() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_group uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  delete from public.group_members where user_id = auth.uid() returning group_id into v_group;
  if v_group is not null and not exists (select 1 from public.group_members where group_id = v_group) then
    delete from public.groups where id = v_group;
  end if;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.generate_join_code() from public, anon, authenticated;
revoke execute on function public.is_group_member(uuid) from public, anon;
revoke execute on function public.shares_group_with(uuid) from public, anon;
revoke execute on function public.create_group(text) from public, anon;
revoke execute on function public.join_group(text) from public, anon;
revoke execute on function public.leave_group() from public, anon;
grant execute on function public.is_group_member(uuid) to authenticated;
grant execute on function public.shares_group_with(uuid) to authenticated;
grant execute on function public.create_group(text) to authenticated;
grant execute on function public.join_group(text) to authenticated;
grant execute on function public.leave_group() to authenticated;

-- ===== 0002_catalog_collection_ratings.sql =====

-- Crate migration 0002: album catalog, copies (the collection), ratings.
--
-- album = the musical work (a MusicBrainz release group), shared by everyone.
-- copy  = one physical record one person owns.
-- track_marks = one person's rating or interlude flag on one track.

-- ------------------------------------------------------------------ albums
create table public.albums (
  id uuid primary key default gen_random_uuid(),
  mbid text unique,                       -- MusicBrainz release group ID; null for manual entries
  title text not null check (char_length(title) between 1 and 300),
  artist text not null check (char_length(artist) between 1 and 300),
  year int check (year between 1860 and 2200),
  cover_url text check (cover_url is null or cover_url like 'https://coverartarchive.org/%'),
  album_key text not null,                -- normalized artist::title, see src/domain/normalize.ts
  genres text[] not null default '{}',
  is_manual boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index albums_album_key on public.albums (album_key);
alter table public.albums enable row level security;

create table public.tracks (
  id uuid primary key default gen_random_uuid(),
  album_id uuid not null references public.albums (id) on delete cascade,
  disc int not null default 1 check (disc >= 1),
  position int not null check (position >= 1),
  title text not null check (char_length(title) between 1 and 300),
  length_ms int check (length_ms > 0),
  recording_mbid text,
  unique (album_id, disc, position)
);
alter table public.tracks enable row level security;

-- The catalog is readable by any signed-in person and written only through
-- upsert_album below, so nobody can edit an album other people rely on.
create policy "albums: signed-in read" on public.albums for select to authenticated using (true);
create policy "tracks: signed-in read" on public.tracks for select to authenticated using (true);

-- Adds an album and its tracks in one step, or returns the existing album.
-- p_album:  { mbid, title, artist, year, cover_url, album_key, genres: [] }
-- p_tracks: [ { disc, position, title, length_ms, recording_mbid } ]
create function public.upsert_album(p_album jsonb, p_tracks jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_mbid text := nullif(trim(p_album ->> 'mbid'), '');
  v_key text := nullif(trim(p_album ->> 'album_key'), '');
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if v_key is null then raise exception 'album_key_required'; end if;

  if v_mbid is not null then
    select id into v_id from public.albums where mbid = v_mbid;
  else
    -- Manual entry: reuse an album with the same normalized name if the
    -- catalog already has one, preferring one that came from MusicBrainz.
    select id into v_id from public.albums
    where album_key = v_key order by is_manual, created_at limit 1;
  end if;
  if v_id is not null then return v_id; end if;

  if jsonb_typeof(p_tracks) is distinct from 'array'
     or jsonb_array_length(p_tracks) < 1 or jsonb_array_length(p_tracks) > 300 then
    raise exception 'tracks_required' using hint = 'An album needs between 1 and 300 tracks.';
  end if;

  insert into public.albums (mbid, title, artist, year, cover_url, album_key, genres, is_manual, created_by)
  values (
    v_mbid,
    trim(p_album ->> 'title'),
    trim(p_album ->> 'artist'),
    nullif(p_album ->> 'year', '')::int,
    nullif(p_album ->> 'cover_url', ''),
    v_key,
    coalesce((select array_agg(g) from jsonb_array_elements_text(coalesce(p_album -> 'genres', '[]'::jsonb)) g), '{}'),
    v_mbid is null,
    auth.uid()
  )
  on conflict (mbid) do nothing
  returning id into v_id;

  if v_id is null then -- someone added the same album a moment ago
    select id into v_id from public.albums where mbid = v_mbid;
    return v_id;
  end if;

  insert into public.tracks (album_id, disc, position, title, length_ms, recording_mbid)
  select v_id,
         coalesce((t ->> 'disc')::int, 1),
         coalesce((t ->> 'position')::int, ord::int),
         trim(t ->> 'title'),
         nullif(t ->> 'length_ms', '')::int,
         nullif(t ->> 'recording_mbid', '')
  from jsonb_array_elements(p_tracks) with ordinality as x (t, ord);

  return v_id;
end;
$$;
revoke execute on function public.upsert_album(jsonb, jsonb) from public, anon;
grant execute on function public.upsert_album(jsonb, jsonb) to authenticated;

-- ------------------------------------------------------------------ copies
create table public.copies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  album_id uuid not null references public.albums (id),
  pressing_note text check (char_length(pressing_note) <= 120),
  added_at timestamptz not null default now(),
  removed_at timestamptz                  -- soft delete: ratings and listens are kept
);
create index copies_owner_active on public.copies (owner_id) where removed_at is null;
create index copies_album on public.copies (album_id);
alter table public.copies enable row level security;

create policy "copies: read your own and your group's" on public.copies
  for select to authenticated using (public.shares_group_with(owner_id));
create policy "copies: add your own" on public.copies
  for insert to authenticated with check (owner_id = auth.uid());
create policy "copies: change your own" on public.copies
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
-- No delete policy: records are removed by setting removed_at.

-- Only the note and the removed flag may change after a copy is created
-- (column grants are in migration 0006).

-- ------------------------------------------------------------- track marks
create table public.track_marks (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  track_id uuid not null references public.tracks (id) on delete cascade,
  rating numeric(3, 1) check (rating between 1.0 and 10.0),   -- 0.1 steps
  is_interlude boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, track_id),
  constraint interlude_has_no_rating check (not (is_interlude and rating is not null))
);
create index track_marks_track on public.track_marks (track_id);
alter table public.track_marks enable row level security;

-- You may rate an album while you have it. Migration 0003 extends this to
-- records you are borrowing.
create function public.can_rate_album(p_album uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.copies
    where owner_id = auth.uid() and album_id = p_album and removed_at is null
  );
$$;

create function public.can_rate_track(p_track uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_rate_album((select album_id from public.tracks where id = p_track));
$$;
revoke execute on function public.can_rate_album(uuid) from public, anon;
revoke execute on function public.can_rate_track(uuid) from public, anon;
grant execute on function public.can_rate_album(uuid) to authenticated;
grant execute on function public.can_rate_track(uuid) to authenticated;

create policy "track_marks: read your own and your group's" on public.track_marks
  for select to authenticated using (public.shares_group_with(user_id));
create policy "track_marks: rate records you have" on public.track_marks
  for insert to authenticated with check (user_id = auth.uid() and public.can_rate_track(track_id));
create policy "track_marks: change marks on records you have" on public.track_marks
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.can_rate_track(track_id));
create policy "track_marks: clear your own" on public.track_marks
  for delete to authenticated using (user_id = auth.uid() and public.can_rate_track(track_id));

-- ------------------------------------------------------------ album scores
-- One row per person per album they have marked. Mirrors albumProgress() in
-- src/domain/ratings.ts; a database test checks the two agree.
-- security_invoker makes the view obey the caller's row level security.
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

-- ------------------------------------------------------- collection (view)
-- One row per record currently in someone's collection. Migration 0003
-- replaces this view to add who a record is lent to.
create view public.collection_items with (security_invoker = true) as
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
  c.added_at
from public.copies c
join public.albums a on a.id = c.album_id
join public.profiles p on p.id = c.owner_id
where c.removed_at is null;

-- Albums a person owns or has owned, with copy counts. Used for duplicate
-- detection when adding a record.
create view public.owned_albums with (security_invoker = true) as
select
  c.owner_id,
  c.album_id,
  a.mbid,
  a.title,
  a.artist,
  count(*) filter (where c.removed_at is null)::int as active_copies,
  count(*) filter (where c.removed_at is not null)::int as removed_copies
from public.copies c
join public.albums a on a.id = c.album_id
group by c.owner_id, c.album_id, a.mbid, a.title, a.artist;

-- Marks with their album, so one album's marks can be fetched in one query.
create view public.album_marks with (security_invoker = true) as
select m.user_id, t.album_id, m.track_id, m.rating::float8 as rating, m.is_interlude
from public.track_marks m
join public.tracks t on t.id = m.track_id;

-- ===== 0003_borrowing_and_notifications.sql =====

-- Crate migration 0003: borrowing between family members, in-app notifications.

-- ----------------------------------------------------------- notifications
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null default '',
  data jsonb not null default '{}',
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index notifications_user on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;

create policy "notifications: read your own" on public.notifications
  for select to authenticated using (user_id = auth.uid());
create policy "notifications: mark your own read" on public.notifications
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "notifications: clear your own" on public.notifications
  for delete to authenticated using (user_id = auth.uid());
-- Notifications are created only by the database functions in these migrations.

create function public.notify(p_user uuid, p_kind text, p_title text, p_body text, p_data jsonb default '{}')
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, kind, title, body, data)
  values (p_user, p_kind, p_title, coalesce(p_body, ''), coalesce(p_data, '{}'));
$$;
revoke execute on function public.notify(uuid, text, text, text, jsonb) from public, anon, authenticated;

-- ------------------------------------------------------------------- loans
create table public.loans (
  id uuid primary key default gen_random_uuid(),
  copy_id uuid not null references public.copies (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  borrower_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'requested'
    check (status in ('requested', 'approved', 'declined', 'returned', 'canceled')),
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  returned_at timestamptz,
  last_reminded_at timestamptz,
  check (owner_id <> borrower_id)
);
-- A record can be out with one person at a time, and one open ask per person.
create unique index loans_one_approved_per_copy on public.loans (copy_id) where status = 'approved';
create unique index loans_one_request_per_borrower on public.loans (copy_id, borrower_id) where status = 'requested';
create index loans_borrower on public.loans (borrower_id);
create index loans_owner on public.loans (owner_id);
alter table public.loans enable row level security;

-- The two people involved see everything about a loan. The rest of the
-- owner's group can see approved loans, so the shared collection can show
-- who has a record.
create policy "loans: read your own, and your group's active loans" on public.loans
  for select to authenticated using (
    owner_id = auth.uid()
    or borrower_id = auth.uid()
    or (status = 'approved' and public.shares_group_with(owner_id))
  );
-- Loans change only through the functions below.

create function public.loan_album_title(p_copy uuid) returns text
language sql stable security definer set search_path = public as $$
  select a.title from public.copies c join public.albums a on a.id = c.album_id where c.id = p_copy;
$$;
revoke execute on function public.loan_album_title(uuid) from public, anon, authenticated;

create function public.my_name() returns text
language sql stable security definer set search_path = public as $$
  select display_name from public.profiles where id = auth.uid();
$$;
revoke execute on function public.my_name() from public, anon, authenticated;

create function public.request_loan(p_copy uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_copy public.copies;
  v_loan uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into v_copy from public.copies where id = p_copy and removed_at is null;
  if not found then raise exception 'record_not_found'; end if;
  if v_copy.owner_id = auth.uid() then raise exception 'cannot_borrow_your_own_record'; end if;
  if not public.shares_group_with(v_copy.owner_id) then raise exception 'not_in_same_group'; end if;
  if exists (select 1 from public.loans where copy_id = p_copy and status = 'approved') then
    raise exception 'record_already_lent_out';
  end if;
  if exists (select 1 from public.loans where copy_id = p_copy and borrower_id = auth.uid() and status = 'requested') then
    raise exception 'already_requested';
  end if;

  insert into public.loans (copy_id, owner_id, borrower_id)
  values (p_copy, v_copy.owner_id, auth.uid()) returning id into v_loan;

  perform public.notify(v_copy.owner_id, 'loan_requested',
    public.my_name() || ' wants to borrow ' || public.loan_album_title(p_copy),
    'Approve or decline in the Family tab.',
    jsonb_build_object('loan_id', v_loan, 'album_id', v_copy.album_id));
  return v_loan;
end;
$$;

create function public.decide_loan(p_loan uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_loan public.loans;
  v_title text;
  v_album uuid;
begin
  select * into v_loan from public.loans where id = p_loan;
  if not found or v_loan.owner_id is distinct from auth.uid() then raise exception 'loan_not_found'; end if;
  if v_loan.status <> 'requested' then raise exception 'loan_already_decided'; end if;
  v_title := public.loan_album_title(v_loan.copy_id);
  select album_id into v_album from public.copies where id = v_loan.copy_id;

  if p_approve then
    if exists (select 1 from public.loans where copy_id = v_loan.copy_id and status = 'approved') then
      raise exception 'record_already_lent_out';
    end if;
    update public.loans set status = 'approved', decided_at = now() where id = p_loan;
    perform public.notify(v_loan.borrower_id, 'loan_approved',
      public.my_name() || ' said yes: ' || v_title,
      'It is yours to play and rate until you give it back.',
      jsonb_build_object('loan_id', p_loan, 'album_id', v_album));
  else
    update public.loans set status = 'declined', decided_at = now() where id = p_loan;
    perform public.notify(v_loan.borrower_id, 'loan_declined',
      public.my_name() || ' declined: ' || v_title, '',
      jsonb_build_object('loan_id', p_loan, 'album_id', v_album));
  end if;
end;
$$;

-- Either person can mark a record as returned.
create function public.return_loan(p_loan uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_loan public.loans;
  v_other uuid;
  v_album uuid;
begin
  select * into v_loan from public.loans where id = p_loan;
  if not found or auth.uid() is null or auth.uid() not in (v_loan.owner_id, v_loan.borrower_id) then
    raise exception 'loan_not_found';
  end if;
  if v_loan.status <> 'approved' then raise exception 'loan_not_active'; end if;
  update public.loans set status = 'returned', returned_at = now() where id = p_loan;
  v_other := case when auth.uid() = v_loan.owner_id then v_loan.borrower_id else v_loan.owner_id end;
  select album_id into v_album from public.copies where id = v_loan.copy_id;
  perform public.notify(v_other, 'loan_returned',
    public.loan_album_title(v_loan.copy_id) || ' is back with its owner',
    public.my_name() || ' marked it as returned.',
    jsonb_build_object('loan_id', p_loan, 'album_id', v_album));
end;
$$;

create function public.cancel_loan_request(p_loan uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.loans set status = 'canceled', decided_at = now()
  where id = p_loan and borrower_id = auth.uid() and status = 'requested';
  if not found then raise exception 'loan_not_found'; end if;
end;
$$;

-- Reminders, in-app only. There is no background scheduler in version one, so
-- the app calls this when it opens. A loan out for 14 days or more gets a
-- reminder for both people, at most once every 7 days.
create function public.refresh_loan_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare
  v_loan record;
  v_count int := 0;
  v_days int;
begin
  if auth.uid() is null then return 0; end if;
  for v_loan in
    select l.*, a.title, c.album_id, o.display_name as owner_name, b.display_name as borrower_name
    from public.loans l
    join public.copies c on c.id = l.copy_id
    join public.albums a on a.id = c.album_id
    join public.profiles o on o.id = l.owner_id
    join public.profiles b on b.id = l.borrower_id
    where l.status = 'approved'
      and auth.uid() in (l.owner_id, l.borrower_id)
      and l.decided_at < now() - interval '14 days'
      and (l.last_reminded_at is null or l.last_reminded_at < now() - interval '7 days')
    for update of l
  loop
    v_days := floor(extract(epoch from now() - v_loan.decided_at) / 86400);
    perform public.notify(v_loan.borrower_id, 'loan_reminder',
      'You still have ' || v_loan.title,
      'Borrowed from ' || v_loan.owner_name || ' ' || v_days || ' days ago.',
      jsonb_build_object('loan_id', v_loan.id, 'album_id', v_loan.album_id));
    perform public.notify(v_loan.owner_id, 'loan_reminder',
      v_loan.borrower_name || ' still has ' || v_loan.title,
      'Lent out ' || v_days || ' days ago.',
      jsonb_build_object('loan_id', v_loan.id, 'album_id', v_loan.album_id));
    update public.loans set last_reminded_at = now() where id = v_loan.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke execute on function public.request_loan(uuid) from public, anon;
revoke execute on function public.decide_loan(uuid, boolean) from public, anon;
revoke execute on function public.return_loan(uuid) from public, anon;
revoke execute on function public.cancel_loan_request(uuid) from public, anon;
revoke execute on function public.refresh_loan_reminders() from public, anon;
grant execute on function public.request_loan(uuid) to authenticated;
grant execute on function public.decide_loan(uuid, boolean) to authenticated;
grant execute on function public.return_loan(uuid) to authenticated;
grant execute on function public.cancel_loan_request(uuid) to authenticated;
grant execute on function public.refresh_loan_reminders() to authenticated;

-- A record cannot be removed from a collection while it is lent out.
-- Removing it also closes any open requests for it.
create function public.guard_copy_removal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.removed_at is not null and old.removed_at is null then
    if exists (select 1 from public.loans where copy_id = new.id and status = 'approved') then
      raise exception 'record_is_lent_out' using hint = 'Mark it as returned first.';
    end if;
    update public.loans set status = 'declined', decided_at = now()
    where copy_id = new.id and status = 'requested';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_copy_removal() from public, anon, authenticated;
create trigger copies_guard_removal before update on public.copies
  for each row execute function public.guard_copy_removal();

-- The borrower can rate the record while they have it.
create or replace function public.can_rate_album(p_album uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.copies
    where owner_id = auth.uid() and album_id = p_album and removed_at is null
  ) or exists (
    select 1 from public.loans l
    join public.copies c on c.id = l.copy_id
    where l.borrower_id = auth.uid() and l.status = 'approved' and c.album_id = p_album
  );
$$;

-- Collection rows now say who a record is lent to.
drop view public.collection_items;
create view public.collection_items with (security_invoker = true) as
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
  b.display_name as lent_to_name,
  l.decided_at as lent_at
from public.copies c
join public.albums a on a.id = c.album_id
join public.profiles p on p.id = c.owner_id
left join public.loans l on l.copy_id = c.id and l.status = 'approved'
left join public.profiles b on b.id = l.borrower_id
where c.removed_at is null;

-- Loans with names and album details, for the Family tab.
create view public.loan_details with (security_invoker = true) as
select
  l.id as loan_id,
  l.copy_id,
  l.status,
  l.owner_id,
  o.display_name as owner_name,
  l.borrower_id,
  b.display_name as borrower_name,
  c.album_id,
  a.title,
  a.artist,
  a.cover_url,
  l.requested_at,
  l.decided_at,
  l.returned_at
from public.loans l
join public.copies c on c.id = l.copy_id
join public.albums a on a.id = c.album_id
join public.profiles o on o.id = l.owner_id
join public.profiles b on b.id = l.borrower_id;

-- The shelf: records a person has on hand right now. Owned and not lent out,
-- plus records they are borrowing. "What to play next" reads only this.
create view public.shelf_items with (security_invoker = true) as
select
  c.owner_id as holder_id,
  c.id as copy_id,
  c.album_id,
  a.title, a.artist, a.year, a.cover_url, a.genres,
  false as borrowed,
  c.owner_id,
  p.display_name as owner_name
from public.copies c
join public.albums a on a.id = c.album_id
join public.profiles p on p.id = c.owner_id
where c.removed_at is null
  and not exists (select 1 from public.loans l where l.copy_id = c.id and l.status = 'approved')
union all
select
  l.borrower_id as holder_id,
  c.id as copy_id,
  c.album_id,
  a.title, a.artist, a.year, a.cover_url, a.genres,
  true as borrowed,
  c.owner_id,
  p.display_name as owner_name
from public.loans l
join public.copies c on c.id = l.copy_id
join public.albums a on a.id = c.album_id
join public.profiles p on p.id = c.owner_id
where l.status = 'approved' and c.removed_at is null;

-- ===== 0004_wishlist_and_gift_claims.sql =====

-- Crate migration 0004: wishlists and hidden gift claims.
--
-- THE rule: a gift claim must never be visible to the person it is for.
-- Claims live in their own table. Its only read policy excludes the wishlist
-- owner, and there is no insert or update policy at all: claims are created
-- through claim_wishlist_item(), which refuses the owner.

create table public.wishlist_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  album_id uuid not null references public.albums (id),
  note text check (char_length(note) <= 200),
  added_at timestamptz not null default now(),
  unique (user_id, album_id)
);
alter table public.wishlist_items enable row level security;

create policy "wishlist: read your own and your group's" on public.wishlist_items
  for select to authenticated using (public.shares_group_with(user_id));
create policy "wishlist: add to your own" on public.wishlist_items
  for insert to authenticated with check (user_id = auth.uid());
create policy "wishlist: edit your own" on public.wishlist_items
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "wishlist: remove from your own" on public.wishlist_items
  for delete to authenticated using (user_id = auth.uid());

create table public.wishlist_claims (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null unique references public.wishlist_items (id) on delete cascade,
  claimer_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '1 month')
);
alter table public.wishlist_claims enable row level security;

-- True only for people in the wisher's group who are NOT the wisher.
create function public.can_see_claims_on(p_item uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.wishlist_items w
    where w.id = p_item
      and w.user_id <> auth.uid()
      and public.shares_group_with(w.user_id)
  );
$$;
revoke execute on function public.can_see_claims_on(uuid) from public, anon;
grant execute on function public.can_see_claims_on(uuid) to authenticated;

create policy "claims: visible to the group, never to the wisher" on public.wishlist_claims
  for select to authenticated using (public.can_see_claims_on(item_id) and expires_at > now());
create policy "claims: cancel your own" on public.wishlist_claims
  for delete to authenticated using (claimer_id = auth.uid() and public.can_see_claims_on(item_id));

create function public.claim_wishlist_item(p_item uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid;
  v_claim uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select user_id into v_owner from public.wishlist_items where id = p_item;
  -- The same error for "not found" and "it is your own item", so the wisher
  -- learns nothing by probing.
  if v_owner is null or v_owner = auth.uid() or not public.shares_group_with(v_owner) then
    raise exception 'wishlist_item_not_found';
  end if;
  delete from public.wishlist_claims where item_id = p_item and expires_at <= now();
  begin
    insert into public.wishlist_claims (item_id, claimer_id) values (p_item, auth.uid())
    returning id into v_claim;
  exception when unique_violation then
    raise exception 'already_claimed';
  end;
  return v_claim;
end;
$$;
revoke execute on function public.claim_wishlist_item(uuid) from public, anon;
grant execute on function public.claim_wishlist_item(uuid) to authenticated;

-- Wishlist rows with album details and, for everyone except the wisher, the
-- claim. security_invoker applies the claims policy above, so on your own
-- wishlist the claim columns are always null.
create view public.wishlist_view with (security_invoker = true) as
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
  cl.expires_at as claim_expires_at
from public.wishlist_items w
join public.albums a on a.id = w.album_id
join public.profiles p on p.id = w.user_id
left join public.wishlist_claims cl on cl.item_id = w.id
left join public.profiles cp on cp.id = cl.claimer_id;

-- When a claimed item leaves a wishlist, the person who claimed it is told.
-- The wisher is never told anything about claims.
create function public.notify_claimer_on_wish_removed() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_claimer uuid;
  v_title text;
  v_name text;
  v_has_it boolean;
begin
  select claimer_id into v_claimer from public.wishlist_claims
  where item_id = old.id and expires_at > now();
  if v_claimer is not null then
    select title into v_title from public.albums where id = old.album_id;
    select display_name into v_name from public.profiles where id = old.user_id;
    v_has_it := exists (
      select 1 from public.copies
      where owner_id = old.user_id and album_id = old.album_id and removed_at is null
    );
    perform public.notify(v_claimer, 'claim_cleared',
      case when v_has_it then v_name || ' now has ' || v_title
           else v_name || ' took ' || v_title || ' off their wishlist' end,
      'Your gift claim was cleared.',
      jsonb_build_object('album_id', old.album_id));
  end if;
  return old;
end;
$$;
revoke execute on function public.notify_claimer_on_wish_removed() from public, anon, authenticated;
create trigger wishlist_items_notify_claimer before delete on public.wishlist_items
  for each row execute function public.notify_claimer_on_wish_removed();

-- Adding a copy of an album takes it off that person's wishlist.
create function public.clear_wishlist_on_copy() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.wishlist_items where user_id = new.owner_id and album_id = new.album_id;
  return new;
end;
$$;
revoke execute on function public.clear_wishlist_on_copy() from public, anon, authenticated;
create trigger copies_clear_wishlist after insert on public.copies
  for each row execute function public.clear_wishlist_on_copy();

-- ===== 0005_listening.sql =====

-- Crate migration 0005: now playing and listening history.
--
-- A listen is one play of one album by one person. It counts once per album,
-- not per side, and it belongs only to the listener: playing someone else's
-- record never changes the owner's counts.

create table public.listens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  album_id uuid not null references public.albums (id),
  listened_at timestamptz not null default now(),
  source text not null default 'manual' check (source in ('now_playing', 'manual')),
  ended_at timestamptz,                   -- set when a now-playing session is stopped
  created_at timestamptz not null default now(),
  check (listened_at <= created_at + interval '1 day')   -- no listens in the future
);
create index listens_user on public.listens (user_id, listened_at desc);
alter table public.listens enable row level security;

create policy "listens: read your own and your group's" on public.listens
  for select to authenticated using (public.shares_group_with(user_id));
create policy "listens: log your own" on public.listens
  for insert to authenticated with check (user_id = auth.uid());
create policy "listens: change your own" on public.listens
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "listens: delete your own" on public.listens
  for delete to authenticated using (user_id = auth.uid());

-- Starts a now-playing session: closes any session still open, then logs one
-- listen for the album.
create function public.start_listening(p_album uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  update public.listens set ended_at = now()
  where user_id = auth.uid() and source = 'now_playing' and ended_at is null;
  insert into public.listens (user_id, album_id, source) values (auth.uid(), p_album, 'now_playing')
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.start_listening(uuid) from public, anon;
grant execute on function public.start_listening(uuid) to authenticated;

create view public.listen_log with (security_invoker = true) as
select
  l.id as listen_id,
  l.user_id,
  l.album_id,
  a.title, a.artist, a.year, a.cover_url,
  l.listened_at,
  l.source,
  l.ended_at
from public.listens l
join public.albums a on a.id = l.album_id;

-- ===== 0006_grants.sql =====

-- Crate migration 0006: exactly what the app may touch.
--
-- Row Level Security decides WHICH rows a person can see or change. These
-- grants decide which tables, columns and actions exist for the app at all.
-- Everything is revoked first and then granted narrowly, so the result is the
-- same whether or not the Supabase project grants broad access by default.
-- Nothing is granted to "anon": a person must be signed in to use Crate.

revoke all on all tables in schema public from anon, authenticated;

-- Tables
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;

grant select on public.groups, public.group_members to authenticated;   -- changed only via functions
grant select on public.albums, public.tracks to authenticated;           -- changed only via upsert_album

grant select, insert on public.copies to authenticated;
grant update (pressing_note, removed_at) on public.copies to authenticated;   -- no delete: removal is soft

grant select, insert, update, delete on public.track_marks to authenticated;

grant select on public.loans to authenticated;                           -- changed only via functions

grant select, delete on public.notifications to authenticated;           -- created only by the database
grant update (read_at) on public.notifications to authenticated;

grant select, insert, delete on public.wishlist_items to authenticated;
grant update (note) on public.wishlist_items to authenticated;

grant select, delete on public.wishlist_claims to authenticated;         -- created only via claim_wishlist_item

grant select, insert, delete on public.listens to authenticated;
grant update (ended_at, listened_at) on public.listens to authenticated;

-- Views (each one runs with the caller's row level security)
grant select on
  public.album_scores, public.album_marks, public.collection_items, public.owned_albums,
  public.loan_details, public.shelf_items, public.wishlist_view, public.listen_log
to authenticated;

-- ===== 0007_group_safety.sql =====

-- Crate migration 0007: family group safety.
--
-- * Leaving (or being removed from) a group cleans up after the person, and
--   is refused while a record is still out on loan either way.
-- * The group admin can change the join code and remove a member.
-- * Wrong join codes are counted, and too many in a row are refused.
-- * Who added an album to the shared catalog is no longer readable.

-- ------------------------------------------------------------ group admin
-- The admin is the person who created the group. If they have left, it is
-- the member who has been in the group longest.
create function public.group_admin(p_group uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select g.created_by from public.groups g
       join public.group_members m on m.group_id = g.id and m.user_id = g.created_by
      where g.id = p_group),
    (select user_id from public.group_members where group_id = p_group order by joined_at, user_id limit 1)
  );
$$;
revoke execute on function public.group_admin(uuid) from public, anon, authenticated;

-- The admin of the caller's own group, or null when they are not in one.
create function public.my_group_admin() returns uuid
language sql stable security definer set search_path = public as $$
  select public.group_admin((select group_id from public.group_members where user_id = auth.uid()));
$$;
revoke execute on function public.my_group_admin() from public, anon;
grant execute on function public.my_group_admin() to authenticated;

-- ------------------------------------------------- leaving and removing
-- Takes one person out of their group and tidies up:
--   open borrow requests in either direction are closed,
--   gift claims they made are dropped,
--   gift claims on their wishlist are dropped and those claimers are told.
-- Refused while they have a record out on loan in either direction, because
-- a physical record would be stranded outside the family.
create function public.detach_member(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_group uuid;
  v_name text;
  v_claim record;
begin
  if exists (
    select 1 from public.loans
    where status = 'approved' and p_user in (owner_id, borrower_id)
  ) then
    raise exception 'loans_still_out' using hint = 'Mark borrowed and lent records as returned first.';
  end if;

  update public.loans set status = 'canceled', decided_at = now()
  where borrower_id = p_user and status = 'requested';
  update public.loans set status = 'declined', decided_at = now()
  where owner_id = p_user and status = 'requested';

  delete from public.wishlist_claims where claimer_id = p_user;

  select display_name into v_name from public.profiles where id = p_user;
  for v_claim in
    select cl.id, cl.claimer_id, a.title, w.album_id
    from public.wishlist_claims cl
    join public.wishlist_items w on w.id = cl.item_id
    join public.albums a on a.id = w.album_id
    where w.user_id = p_user
  loop
    if v_claim.claimer_id is not null then
      perform public.notify(v_claim.claimer_id, 'claim_cleared',
        v_name || ' is no longer in the family group',
        'Your gift claim on ' || v_claim.title || ' was cleared.',
        jsonb_build_object('album_id', v_claim.album_id));
    end if;
    delete from public.wishlist_claims where id = v_claim.id;
  end loop;

  delete from public.group_members where user_id = p_user returning group_id into v_group;
  if v_group is not null and not exists (select 1 from public.group_members where group_id = v_group) then
    delete from public.groups where id = v_group;
  end if;
end;
$$;
revoke execute on function public.detach_member(uuid) from public, anon, authenticated;

create or replace function public.leave_group() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  perform public.detach_member(auth.uid());
end;
$$;

create function public.remove_member(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_group public.groups;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select g.* into v_group from public.groups g
    join public.group_members m on m.group_id = g.id
   where m.user_id = auth.uid();
  if not found or public.group_admin(v_group.id) is distinct from auth.uid() then
    raise exception 'not_group_admin';
  end if;
  if p_user = auth.uid() then raise exception 'cannot_remove_yourself'; end if;
  if not exists (select 1 from public.group_members where group_id = v_group.id and user_id = p_user) then
    raise exception 'member_not_found';
  end if;
  perform public.detach_member(p_user);
  perform public.notify(p_user, 'removed_from_group',
    'You were removed from ' || v_group.name,
    'You can join again with a new join code.', '{}');
end;
$$;
revoke execute on function public.remove_member(uuid) from public, anon;
grant execute on function public.remove_member(uuid) to authenticated;

-- A new code. The old one stops working at once.
create function public.rotate_join_code() returns public.groups
language plpgsql security definer set search_path = public as $$
declare
  v_group public.groups;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select g.* into v_group from public.groups g
    join public.group_members m on m.group_id = g.id
   where m.user_id = auth.uid();
  if not found or public.group_admin(v_group.id) is distinct from auth.uid() then
    raise exception 'not_group_admin';
  end if;
  update public.groups set join_code = public.generate_join_code() where id = v_group.id
  returning * into v_group;
  return v_group;
end;
$$;
revoke execute on function public.rotate_join_code() from public, anon;
grant execute on function public.rotate_join_code() to authenticated;

-- ----------------------------------------------------- join code guessing
-- Wrong codes are recorded. After 5 wrong codes in 15 minutes an account
-- has to wait. No policies and no grants: only join_group touches this.
create table public.join_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  attempted_at timestamptz not null default now()
);
create index join_attempts_user on public.join_attempts (user_id, attempted_at desc);
alter table public.join_attempts enable row level security;
revoke all on public.join_attempts from anon, authenticated;

-- A wrong code now returns null instead of raising an error. An error would
-- roll back the record of the attempt, and the limit could never trigger.
create or replace function public.join_group(p_code text) returns public.groups
language plpgsql security definer set search_path = public as $$
declare
  v_group public.groups;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if exists (select 1 from public.group_members where user_id = auth.uid()) then
    raise exception 'already_in_group' using hint = 'Leave your current group first.';
  end if;
  if (select count(*) from public.join_attempts
      where user_id = auth.uid() and attempted_at > now() - interval '15 minutes') >= 5 then
    raise exception 'too_many_attempts' using hint = 'Wait 15 minutes and try again.';
  end if;
  select * into v_group from public.groups
  where join_code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if not found then
    insert into public.join_attempts (user_id) values (auth.uid());
    return null;
  end if;
  delete from public.join_attempts where user_id = auth.uid();
  insert into public.group_members (group_id, user_id) values (v_group.id, auth.uid());
  return v_group;
end;
$$;

-- ------------------------------------------------ catalog: hide who added
-- Albums are shared by every account. Which account added one is nobody
-- else's business, so that column is no longer readable by the app.
revoke select on public.albums from authenticated;
grant select (id, mbid, title, artist, year, cover_url, album_key, genres, is_manual, created_at)
  on public.albums to authenticated;

-- ------------------------------------------- views: never show empty names
-- A profile outside your group is not readable, so these views used to drop
-- the row or return an empty name for someone who has left.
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
  l.decided_at as lent_at
from public.copies c
join public.albums a on a.id = c.album_id
join public.profiles p on p.id = c.owner_id
left join public.loans l on l.copy_id = c.id and l.status = 'approved'
left join public.profiles b on b.id = l.borrower_id
where c.removed_at is null;

create or replace view public.loan_details with (security_invoker = true) as
select
  l.id as loan_id,
  l.copy_id,
  l.status,
  l.owner_id,
  coalesce(o.display_name, 'a former member') as owner_name,
  l.borrower_id,
  coalesce(b.display_name, 'a former member') as borrower_name,
  c.album_id,
  a.title,
  a.artist,
  a.cover_url,
  l.requested_at,
  l.decided_at,
  l.returned_at
from public.loans l
join public.copies c on c.id = l.copy_id
join public.albums a on a.id = c.album_id
left join public.profiles o on o.id = l.owner_id
left join public.profiles b on b.id = l.borrower_id;

-- ===== 0008_data_rules.sql =====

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

-- ===== 0009_pressings.sql =====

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
