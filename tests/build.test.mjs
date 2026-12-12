// node --test tests/build.test.mjs   The website publishes only website files.
// Runs in the Netlify build command, so a failure keeps the last good deploy.
import test from 'node:test';
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, kind, OUT } from '../scripts/build.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: repo, encoding: 'utf8' }).split('\0').filter(Boolean);
const temp = () => mkdtempSync(join(tmpdir(), 'build-test-'));

test('Netlify publishes the built folder, never the repo root', () => {
  const toml = readFileSync(join(repo, 'netlify.toml'), 'utf8');
  assert.deepStrictEqual(toml.match(/^\s*publish\s*=.*$/gm).map((l) => l.trim()), [`publish = "${OUT}"`]);
  assert.match(toml, /^\s*command = ".*node scripts\/build\.mjs"$/m);
});

test('every tracked file is either on the website or internal, on purpose', () => {
  assert.deepStrictEqual(tracked.filter((f) => kind(f) === 'unknown'), [], 'add each to the public or the internal list in scripts/build.mjs');
});

test('no internal file can be opened on the built site, and every public one can', async () => {
  const out = temp();
  build(repo, out);
  const server = createServer((req, res) => {
    res.statusCode = existsSync(join(out, decodeURIComponent(req.url))) ? 200 : 404;
    res.end();
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  try {
    assert.ok(tracked.some((f) => f.startsWith('netlify/functions/')), 'there are function sources to keep private');
    for (const f of tracked) {
      const { status } = await fetch(`http://127.0.0.1:${server.address().port}/${f.split('/').map(encodeURIComponent).join('/')}`);
      const internal = /^(\.|netlify[./]|scripts\/|tests\/|package)|\.(md|toml|mjs|py|ts)$/.test(f);
      assert.strictEqual(status, kind(f) === 'public' ? 200 : 404, f);
      if (internal) assert.strictEqual(status, 404, f);
    }
  } finally {
    server.close();
  }
});

test('a stray file in a public folder fails the build; one at the root is left out', () => {
  const dir = temp();
  for (const d of ['js', 'images']) mkdirSync(join(dir, d));
  writeFileSync(join(dir, 'index.html'), '');
  writeFileSync(join(dir, 'js/app.js'), '');
  writeFileSync(join(dir, 'clients.csv'), '');
  assert.deepStrictEqual(build(dir), ['index.html', 'js/app.js']);
  assert.deepStrictEqual(readdirSync(join(dir, OUT)).sort(), ['index.html', 'js']);
  writeFileSync(join(dir, 'images/notes.md'), '');
  assert.throws(() => build(dir), /images\/notes\.md/);
});
