#!/usr/bin/env node
/**
 * Joins every file in supabase/migrations/ into supabase/setup.sql, so a new
 * Supabase project can be set up with one paste into the SQL Editor.
 * Run `npm run db:bundle` after adding or changing a migration. A test fails
 * if setup.sql is out of date.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'supabase', 'migrations');

export function bundle() {
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const header =
    '-- Crate: the whole database in one file, for a NEW Supabase project.\n' +
    '-- Paste all of it into the SQL Editor and run it once.\n' +
    '-- Generated from supabase/migrations/ by `npm run db:bundle`. Do not edit by hand.\n' +
    '-- Do not run this on a project that already has Crate tables: apply only the new\n' +
    '-- numbered files from supabase/migrations/ instead.\n';
  return header + files.map((f) => `\n-- ===== ${f} =====\n\n${readFileSync(join(dir, f), 'utf8').trimEnd()}\n`).join('');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(join(root, 'supabase', 'setup.sql'), bundle());
  console.log('Wrote supabase/setup.sql');
}
