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
