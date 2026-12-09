// node presentation/build-pitchwise.mjs  ->  pitchwise.html (opens by double click) and pitchwise.fragment.html (for publishing).
// The look is the mid-term deck's: its <style> block is read from deck.src.html, so the two stay the same.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const here = path.dirname(fileURLToPath(import.meta.url)), client = path.join(here, '../client');
const require = createRequire(path.join(client, 'package.json'));
const esbuild = require('esbuild');
const out = path.join(here, 'data/.views.mjs');
await esbuild.build({
  entryPoints: [path.join(here, 'data/pitchwise_views.jsx')], bundle: true, platform: 'node', format: 'esm', outfile: out, jsx: 'automatic', logLevel: 'error',
  alias: { '@shared': path.join(here, '../shared') }, loader: { '.css': 'empty' }, nodePaths: [path.join(client, 'node_modules')],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
const { views } = await import(pathToFileURL(out).href + '?t=' + Date.now());
const v = views();
fs.unlinkSync(out);
const R = (f) => fs.readFileSync(path.join(here, f), 'utf8');
const base = R('deck.src.html').match(/<style>([\s\S]*?)<\/style>/)[1].replace(/\{\{\w+\}\}/g, '');
const f = v.facts.furniture;
const fill = { BASE_CSS: base, PLAN: v.PLAN, AXO: v.AXO, EXPLODED: v.EXPLODED, SECONDS: String(Math.round(v.run.ms / 1000)), STEPS: String(v.run.steps.length), SCORE: String(v.facts.score), PLACED: `${f.placed} of ${f.total}`, PASSED: `${f.passed} of ${f.total}`, REQUEST: v.run.request.replace(/m2/g, 'm²') };
let h = R('pitchwise-deck.src.html').replace(/\{\{(\w+)\}\}/g, (m, k) => { if (!(k in fill)) throw new Error('unknown placeholder ' + m); return fill[k]; });
const FONT = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@500;700;800;900&display=swap">';
fs.writeFileSync(path.join(here, 'pitchwise.fragment.html'), h.replace('</title>', () => '</title><meta name="claude:viewport-fit-sides" content="cover">' + FONT));
fs.writeFileSync(path.join(here, 'pitchwise.html'), '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' + FONT + h);
console.log('built', (h.length / 1e6).toFixed(2), 'MB', fill.SECONDS + ' s', fill.PASSED);
