#!/usr/bin/env node
// Builds the folder Netlify publishes: dist/, holding only website files.
//
//   node scripts/build.mjs        writes dist/
//
// A file is public only if it matches the lists below; docs, scripts, tests
// and function sources stay in the repo. Anything else in a public folder
// fails the build, so a new file type is a decision. A new top-level file that
// should be public has to be added here; tests/build.test.mjs fails on a
// tracked file that is in neither list. Zero dependencies: plain Node 18+.

import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const OUT = 'dist';

// Public, from the repo root. Netlify reads _redirects and never serves it.
const PUBLIC_ROOT = /^([a-z0-9-]+\.html|robots\.txt|sitemap\.xml)$/;
// Public folders, and the only kinds of file each may hold.
const PUBLIC_DIRS = {
  css: /\.css$/,
  font: /\.(eot|svg|ttf|woff2?)$/,
  images: /\.(png|jpe?g|webp|svg|gif|ico|avif)$/i,
  js: /\.js$/,
};

// In the repo, never on the website.
const INTERNAL = /^(\.github\/|netlify\/|scripts\/|tests\/|[^/]+\.md$|\.gitignore$|netlify\.toml$|package(-lock)?\.json$|site-rules\.json$|\.netlify\/)/;

/** 'public', 'internal', or 'unknown' for a repo-relative path. */
export function kind(file) {
  const [top, ...rest] = file.split('/');
  if (INTERNAL.test(file)) return 'internal';
  if (!rest.length) return PUBLIC_ROOT.test(file) ? 'public' : 'unknown';
  return Object.hasOwn(PUBLIC_DIRS, top) && PUBLIC_DIRS[top].test(file) && !rest.some((p) => p.startsWith('.')) ? 'public' : 'unknown';
}

/** Every file that belongs on the website, and the ones in a public folder that don't. */
export function siteFiles(root) {
  const files = [];
  const refused = [];
  const walk = (dir) => {
    for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
      const file = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(file);
      else if (e.isFile() && kind(file) === 'public') files.push(file);
      else if (kind(file) !== 'internal') refused.push(file);
    }
  };
  for (const e of readdirSync(root, { withFileTypes: true })) {
    if (e.isFile() && kind(e.name) === 'public') files.push(e.name);
    if (e.isDirectory() && Object.hasOwn(PUBLIC_DIRS, e.name)) walk(e.name);
  }
  return { files: files.sort(), refused: refused.sort() };
}

export function build(root, out = join(root, OUT)) {
  const { files, refused } = siteFiles(root);
  if (refused.length) {
    throw new Error(`These files are in a public folder but aren't a kind the website serves:\n  - ${refused.join('\n  - ')}\nMove them, or allow the kind in PUBLIC_DIRS in scripts/build.mjs.`);
  }
  rmSync(out, { recursive: true, force: true });
  for (const file of files) {
    mkdirSync(dirname(join(out, file)), { recursive: true });
    cpSync(join(root, file), join(out, file));
  }
  return files;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    console.log(`Built ${OUT}/ with ${build(fileURLToPath(new URL('..', import.meta.url))).length} website files.`);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
