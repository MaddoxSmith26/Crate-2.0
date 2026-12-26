import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { bundle } from '../../tools/bundle-migrations.mjs';

const root = join(__dirname, '..', '..');
const setupSql = readFileSync(join(root, 'supabase', 'setup.sql'), 'utf8');

describe('supabase/setup.sql', () => {
  it('is up to date with supabase/migrations (run `npm run db:bundle` if this fails)', () => {
    expect(setupSql).toBe(bundle());
  });

  it('runs cleanly in one go on an empty database', async () => {
    const db = new PGlite();
    await db.exec(readFileSync(join(root, 'tests', 'support', 'supabase-stub.sql'), 'utf8'));
    await db.exec(setupSql);
    const tables = await db.query<{ n: number }>(`select count(*)::int as n from pg_tables where schemaname = 'public'`);
    expect(tables.rows[0]!.n).toBe(13);
  });
});
