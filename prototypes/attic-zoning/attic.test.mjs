import test from 'node:test';
import assert from 'node:assert/strict';
import './attic.js';

const { ridge, widthAt, bands, mezzanine } = globalThis.Attic;
const base = { width: 10, length: 8, pitch: 45, knee: 0.5, under: 2.2, slab: 0.25, cover: 0.4 };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test('ridge and headroom widths', () => {
  near(ridge(base), 5.5);
  near(widthAt(base, 0.3), 10);
  near(widthAt(base, 2.0), 7);
  near(widthAt(base, 9), 0);
});

test('bands add up to the whole floor', () => {
  near(bands(base).reduce((s, b) => s + b.area, 0), 80);
});

test('tall roof passes both height pre-checks', () => {
  const m = mezzanine(base);
  near(m.peak, 3.05);
  near(m.deckWidth, 4.1);
  near(m.upper.share, 1.7 / 3.1);
  assert.equal(m.option, 'gallery');
});

test('options step down as the roof gets lower', () => {
  assert.equal(mezzanine({ ...base, width: 8.4 }).option, 'loft');    // peak 2.25, upper share below half
  assert.equal(mezzanine({ ...base, width: 7 }).option, 'loft');      // peak 1.55
  assert.equal(mezzanine({ ...base, width: 6.5 }).option, 'storage'); // peak 1.30
  assert.equal(mezzanine({ ...base, width: 5 }).option, 'none');      // peak 0.55
});

test('a low space under the deck fails the lower level', () => {
  const m = mezzanine({ ...base, under: 1.9, cover: 0.8 });
  assert.equal(m.lower.pass, false);
  assert.notEqual(m.option, 'gallery');
});

test('zero coverage means no mezzanine', () => {
  assert.equal(mezzanine({ ...base, cover: 0 }).option, 'none');
});
