#!/usr/bin/env node
/**
 * Builds the web app and publishes it to the gh-pages branch, which GitHub
 * Pages serves at https://maddoxsmith26.github.io/Crate-2.0/.
 *
 *   npm run deploy:pages              build and publish
 *   npm run deploy:pages -- --build   build into dist/ only
 *
 * The Supabase URL and publishable key come from .env and end up in the
 * public site. Both are meant to be public: Row Level Security protects the
 * data. The build stops if it finds a secret key.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const run = (cmd, args, cwd = root, env = {}) => execFileSync(cmd, args, { cwd, stdio: 'inherit', env: { ...process.env, ...env } });

rmSync(dist, { recursive: true, force: true });
run('npx', ['expo', 'export', '--platform', 'web', '--clear'], root, { CRATE_BASE_URL: '/Crate-2.0' });

const bundles = readdirSync(dist, { recursive: true }).filter((f) => String(f).endsWith('.js')).map((f) => readFileSync(join(dist, String(f)), 'utf8'));
if (!bundles.some((b) => /https:\/\/[a-z0-9]+\.supabase\.co/.test(b))) throw new Error('No Supabase project URL in the build. Fill in .env first.');
if (bundles.some((b) => /sb_secret_[A-Za-z0-9]/.test(b))) throw new Error('A secret Supabase key is in the build. Use the publishable key in .env.');

// Pages has no single-page-app mode: serve the app for every unknown path.
copyFileSync(join(dist, 'index.html'), join(dist, '404.html'));
writeFileSync(join(dist, '.nojekyll'), ''); // keep folders that start with "_"

if (!process.argv.includes('--build')) {
  const remote = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: root }).toString().trim();
  run('git', ['init', '-q', '-b', 'gh-pages'], dist);
  run('git', ['add', '-A'], dist);
  run('git', ['-c', 'user.name=Crate deploy', '-c', 'user.email=noreply@anthropic.com', 'commit', '-q', '-m', 'Publish Crate'], dist);
  run('git', ['push', '-q', '--force', remote, 'gh-pages'], dist);
  rmSync(join(dist, '.git'), { recursive: true, force: true });
  console.log('Published. It can take a minute to appear at https://maddoxsmith26.github.io/Crate-2.0/');
}
