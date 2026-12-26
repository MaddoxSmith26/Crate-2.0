/**
 * Rule tests for migrations 0007 and 0008: leaving and removing members,
 * join codes, and the data rules that used to live only in the app.
 */
import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

import { as, createTestDb, createUser, type Session } from '../support/db';

let db: PGlite;
let n = 0;

async function person(name: string): Promise<{ id: string; s: Session }> {
  const id = await createUser(db, `${name}${++n}`);
  return { id, s: as(db, id) };
}

/** A fresh family: an admin plus the named members, all joined. */
async function family(...names: string[]) {
  const admin = await person('Admin');
  const group = (await admin.s.q(`select * from public.create_group('Fam')`))[0]!;
  const members = [];
  for (const name of names) {
    const member = await person(name);
    await member.s.q(`select public.join_group($1)`, [group.join_code]);
    members.push(member);
  }
  return { admin, group, members };
}

async function album(who: Session, title: string, tracks = 2) {
  const rows = await who.q(`select public.upsert_album($1::jsonb, $2::jsonb) as id`, [
    JSON.stringify({ mbid: `mb-${title}-${++n}`, title, artist: 'Artist', album_key: `artist::${title.toLowerCase()}${n}` }),
    JSON.stringify(Array.from({ length: tracks }, (_, i) => ({ title: `t${i + 1}`, length_ms: 180000 }))),
  ]);
  const albumId = rows[0]!.id as string;
  const trackIds = (await who.q(`select id from public.tracks where album_id = $1 order by position`, [albumId])).map((r) => r.id as string);
  return { albumId, trackIds };
}
const copy = async (who: Session, albumId: string, note: string | null = null) =>
  (await who.q(`select public.add_copy($1, $2) as id`, [albumId, note]))[0]!.id as string;

beforeAll(async () => {
  db = await createTestDb();
});

describe('leaving a family group', () => {
  it('is refused while you are borrowing a record, and works once it is back', async () => {
    const { admin, members: [sam] } = await family('Sam');
    const { albumId, trackIds } = await album(admin.s, 'Lent');
    const copyId = await copy(admin.s, albumId);
    const loan = (await sam!.s.q(`select public.request_loan($1) as id`, [copyId]))[0]!.id;
    await admin.s.q(`select public.decide_loan($1, true)`, [loan]);

    expect(await sam!.s.fails(`select public.leave_group()`)).toContain('loans_still_out');
    expect(await admin.s.fails(`select public.leave_group()`)).toContain('loans_still_out');

    await sam!.s.q(`select public.return_loan($1)`, [loan]);
    await sam!.s.q(`select public.leave_group()`);
    // Gone from the family, and can no longer rate the record.
    expect(await sam!.s.q(`select * from public.collection_items`)).toEqual([]);
    expect(await sam!.s.fails(`insert into public.track_marks (track_id, rating) values ($1, 8)`, [trackIds[0]])).toContain('row-level security');
  });

  it('closes open borrow requests in both directions', async () => {
    const { admin, members: [sam] } = await family('Sam');
    const mine = await copy(admin.s, (await album(admin.s, 'AdminsRecord')).albumId);
    const theirs = await copy(sam!.s, (await album(sam!.s, 'SamsRecord')).albumId);
    const asked = (await sam!.s.q(`select public.request_loan($1) as id`, [mine]))[0]!.id;
    const askedOfSam = (await admin.s.q(`select public.request_loan($1) as id`, [theirs]))[0]!.id;

    await sam!.s.q(`select public.leave_group()`);
    const statuses = await db.query<{ id: string; status: string }>(`select id, status from public.loans where id in ($1, $2)`, [asked, askedOfSam]);
    expect(statuses.rows.find((r) => r.id === asked)!.status).toBe('canceled');
    expect(statuses.rows.find((r) => r.id === askedOfSam)!.status).toBe('declined');
  });

  it('drops the gift claims the leaver made, so someone else can claim', async () => {
    const { admin, members: [sam, alex] } = await family('Sam', 'Alex');
    const { albumId } = await album(admin.s, 'Wanted');
    const item = (await admin.s.q(`insert into public.wishlist_items (album_id) values ($1) returning id`, [albumId]))[0]!.id;
    await sam!.s.q(`select public.claim_wishlist_item($1)`, [item]);
    await sam!.s.q(`select public.leave_group()`);
    expect(await alex!.s.q(`select claim_id from public.wishlist_view where item_id = $1`, [item])).toEqual([{ claim_id: null }]);
    await alex!.s.q(`select public.claim_wishlist_item($1)`, [item]);
  });

  it('drops claims on the leaver\'s wishlist and tells only the claimers', async () => {
    const { admin, members: [sam] } = await family('Sam');
    const { albumId } = await album(sam!.s, 'SamWants');
    const item = (await sam!.s.q(`insert into public.wishlist_items (album_id) values ($1) returning id`, [albumId]))[0]!.id;
    await admin.s.q(`select public.claim_wishlist_item($1)`, [item]);
    await sam!.s.q(`select public.leave_group()`);
    const left = await db.query(`select 1 from public.wishlist_claims where item_id = $1`, [item]);
    expect(left.rows).toEqual([]);
    const told = await admin.s.q(`select body from public.notifications where kind = 'claim_cleared'`);
    expect(told).toEqual([{ body: 'Your gift claim on SamWants was cleared.' }]);
    expect(await sam!.s.q(`select * from public.notifications`)).toEqual([]);
  });

  it('never shows an empty name for a loan with someone who has left', async () => {
    const { admin, members: [sam] } = await family('Sam');
    const copyId = await copy(admin.s, (await album(admin.s, 'History')).albumId);
    const loan = (await sam!.s.q(`select public.request_loan($1) as id`, [copyId]))[0]!.id;
    await admin.s.q(`select public.decide_loan($1, true)`, [loan]);
    await admin.s.q(`select public.return_loan($1)`, [loan]);
    await sam!.s.q(`select public.leave_group()`);
    expect(await admin.s.q(`select borrower_name, status from public.loan_details where loan_id = $1`, [loan])).toEqual([
      { borrower_name: 'a former member', status: 'returned' },
    ]);
  });
});

describe('group admin', () => {
  it('is the creator, and passes to the longest-standing member when they leave', async () => {
    const { admin, members: [sam, alex] } = await family('Sam', 'Alex');
    expect((await sam!.s.q(`select public.my_group_admin() as id`))[0]!.id).toBe(admin.id);
    await admin.s.q(`select public.leave_group()`);
    expect((await alex!.s.q(`select public.my_group_admin() as id`))[0]!.id).toBe(sam!.id);
  });

  it('can change the join code, which stops the old one working', async () => {
    const { admin, group, members: [sam] } = await family('Sam');
    expect(await sam!.s.fails(`select public.rotate_join_code()`)).toContain('not_group_admin');
    const fresh = (await admin.s.q(`select * from public.rotate_join_code()`))[0]!;
    expect(fresh.join_code).not.toBe(group.join_code);
    const late = await person('Late');
    expect((await late.s.q(`select (public.join_group($1)).id as id`, [group.join_code]))[0]!.id).toBeNull();
    expect((await late.s.q(`select (public.join_group($1)).id as id`, [fresh.join_code]))[0]!.id).toBe(group.id);
  });

  it('can remove a member, who then sees nothing and is told', async () => {
    const { admin, members: [sam, alex] } = await family('Sam', 'Alex');
    await copy(admin.s, (await album(admin.s, 'Private')).albumId);
    expect(await sam!.s.fails(`select public.remove_member($1)`, [alex!.id])).toContain('not_group_admin');
    expect(await admin.s.fails(`select public.remove_member($1)`, [admin.id])).toContain('cannot_remove_yourself');
    const outsider = await person('Outsider');
    expect(await admin.s.fails(`select public.remove_member($1)`, [outsider.id])).toContain('member_not_found');

    await admin.s.q(`select public.remove_member($1)`, [sam!.id]);
    expect(await sam!.s.q(`select * from public.collection_items`)).toEqual([]);
    expect(await sam!.s.q(`select * from public.groups`)).toEqual([]);
    expect(await sam!.s.q(`select kind from public.notifications`)).toEqual([{ kind: 'removed_from_group' }]);
    expect((await alex!.s.q(`select count(*)::int as n from public.group_members`))[0]!.n).toBe(2);
  });

  it('cannot remove a member who still has a record out', async () => {
    const { admin, members: [sam] } = await family('Sam');
    const copyId = await copy(admin.s, (await album(admin.s, 'Out')).albumId);
    const loan = (await sam!.s.q(`select public.request_loan($1) as id`, [copyId]))[0]!.id;
    await admin.s.q(`select public.decide_loan($1, true)`, [loan]);
    expect(await admin.s.fails(`select public.remove_member($1)`, [sam!.id])).toContain('loans_still_out');
  });
});

describe('join codes', () => {
  it('refuses more guesses after 5 wrong codes, even the right code, then recovers', async () => {
    const { group } = await family();
    const guesser = await person('Guesser');
    for (let i = 0; i < 5; i += 1) {
      expect((await guesser.s.q(`select (public.join_group('WRONG' || $1)).id as id`, [String(i)]))[0]!.id).toBeNull();
    }
    expect(await guesser.s.fails(`select public.join_group('WRONG9')`)).toContain('too_many_attempts');
    expect(await guesser.s.fails(`select public.join_group($1)`, [group.join_code])).toContain('too_many_attempts');
    await db.query(`update public.join_attempts set attempted_at = now() - interval '16 minutes' where user_id = $1`, [guesser.id]);
    expect((await guesser.s.q(`select (public.join_group($1)).id as id`, [group.join_code]))[0]!.id).toBe(group.id);
  });

  it('keeps the attempt log out of reach', async () => {
    const someone = await person('Someone');
    expect(await someone.s.fails(`select * from public.join_attempts`)).toContain('permission denied');
    expect(await someone.s.fails(`delete from public.join_attempts`)).toContain('permission denied');
  });
});

describe('catalog privacy', () => {
  it('does not reveal which account added an album', async () => {
    const adder = await person('Adder');
    const { albumId } = await album(adder.s, 'Anonymous');
    const other = await person('Other');
    expect(await other.s.fails(`select created_by from public.albums where id = $1`, [albumId])).toContain('permission denied');
    expect(await other.s.fails(`select * from public.albums where id = $1`, [albumId])).toContain('permission denied');
    expect(await other.s.q(`select title from public.albums where id = $1`, [albumId])).toEqual([{ title: 'Anonymous' }]);
  });
});

describe('data rules in the database', () => {
  it('refuses ratings off the 0.1 step instead of rounding them', async () => {
    const me = await person('Rater');
    const { albumId, trackIds } = await album(me.s, 'Steps');
    await copy(me.s, albumId);
    for (const bad of [7.25, 7.249, 9.99, 1.05]) {
      expect(await me.s.fails(`insert into public.track_marks (track_id, rating) values ($1, $2)`, [trackIds[0], bad]), String(bad)).toContain('check constraint');
    }
    await me.s.q(`insert into public.track_marks (track_id, rating) values ($1, 7.3)`, [trackIds[0]]);
    await me.s.q(`insert into public.track_marks (track_id, rating) values ($1, 10)`, [trackIds[1]]);
    const score = await me.s.q(`select rating, status from public.album_scores where album_id = $1`, [albumId]);
    expect(score[0]!.status).toBe('complete');
    expect(score[0]!.rating).toBeCloseTo(8.65, 9);
  });

  it('needs a pressing note for another copy of an album you already have', async () => {
    const me = await person('Owner');
    const { albumId } = await album(me.s, 'Twice');
    const first = await copy(me.s, albumId);
    expect(await me.s.fails(`select public.add_copy($1)`, [albumId])).toContain('pressing_note_required');
    expect(await me.s.fails(`select public.add_copy($1, '   ')`, [albumId])).toContain('pressing_note_required');
    await copy(me.s, albumId, '2011 reissue');
    expect((await me.s.q(`select count(*)::int as n from public.copies where album_id = $1`, [albumId]))[0]!.n).toBe(2);
    // The table itself no longer accepts inserts from the app.
    expect(await me.s.fails(`insert into public.copies (album_id) values ($1)`, [albumId])).toContain('permission denied');
    // After removing both, adding again needs no note.
    await me.s.q(`update public.copies set removed_at = now() where album_id = $1`, [albumId]);
    expect(first).toBeTruthy();
    await copy(me.s, albumId);
  });

  it('counts one listen when Play is tapped twice, and a new one later', async () => {
    const me = await person('Listener');
    const { albumId } = await album(me.s, 'Spin');
    const a = (await me.s.q(`select public.start_listening($1) as id`, [albumId]))[0]!.id;
    const b = (await me.s.q(`select public.start_listening($1) as id`, [albumId]))[0]!.id;
    expect(b).toBe(a);
    expect((await me.s.q(`select count(*)::int as n from public.listens`))[0]!.n).toBe(1);
    await db.query(`update public.listens set listened_at = now() - interval '2 hours', created_at = now() - interval '2 hours' where id = $1`, [a]);
    const c = (await me.s.q(`select public.start_listening($1) as id`, [albumId]))[0]!.id;
    expect(c).not.toBe(a);
    expect((await me.s.q(`select count(*)::int as n from public.listens`))[0]!.n).toBe(2);
  });
});

describe('bought gift claims', () => {
  it('stop expiring, stay hidden from the wisher, and only the claimer can mark them', async () => {
    const { admin, members: [sam, alex] } = await family('Sam', 'Alex');
    const { albumId } = await album(admin.s, 'Gift');
    const item = (await admin.s.q(`insert into public.wishlist_items (album_id) values ($1) returning id`, [albumId]))[0]!.id;
    const claim = (await sam!.s.q(`select public.claim_wishlist_item($1) as id`, [item]))[0]!.id;

    expect(await alex!.s.fails(`select public.mark_claim_bought($1)`, [claim])).toContain('wishlist_item_not_found');
    expect(await admin.s.fails(`select public.mark_claim_bought($1)`, [claim])).toContain('wishlist_item_not_found');
    await sam!.s.q(`select public.mark_claim_bought($1)`, [claim]);

    // Two months on, the claim still stands for the family...
    await db.query(`update public.wishlist_claims set created_at = now() - interval '2 months' where id = $1`, [claim]);
    const seen = await alex!.s.q(`select claim_bought_at is not null as bought from public.wishlist_view where item_id = $1`, [item]);
    expect(seen).toEqual([{ bought: true }]);
    expect(await alex!.s.fails(`select public.claim_wishlist_item($1)`, [item])).toContain('already_claimed');
    // ...and the wisher still sees nothing.
    expect(await admin.s.q(`select claim_id, claimer_name, claim_bought_at from public.wishlist_view where item_id = $1`, [item])).toEqual([
      { claim_id: null, claimer_name: null, claim_bought_at: null },
    ]);
    expect(await admin.s.q(`select * from public.wishlist_claims`)).toEqual([]);
  });
});
