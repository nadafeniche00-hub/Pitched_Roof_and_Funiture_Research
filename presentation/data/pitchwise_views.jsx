// The drawings of the deck: the app's own three views (client/src/components/SimpleViews.jsx) of the saved run, as static SVG. Bundled and run by build-pitchwise.mjs.
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FloorPlan, Axo } from '../../client/src/components/SimpleViews.jsx';
import { furnishPlan } from '../../shared/furnish.js';
import run from './pitchwise_run.json';

export function views() {
  const i = (run.chosen || 1) - 1, plan = run.plans[i], facts = run.layouts[i];
  const items = furnishPlan(run.room, plan, { seed: run.seed }).items;
  const left = [...(facts.furniture?.problems || [])];
  const bad = new Set(items.filter((it) => { const k = left.findIndex((p) => p.room === it.spec.room && it.id.startsWith(`${p.room}-${p.type}-`)); if (k < 0) return false; left.splice(k, 1); return true; }).map((it) => it.id));
  const p = { room: run.room, plan, items, bad, angle: 35, onAngle: () => {} };
  return { PLAN: renderToStaticMarkup(<FloorPlan {...p} />), AXO: renderToStaticMarkup(<Axo {...p} />), EXPLODED: renderToStaticMarkup(<Axo {...p} exploded />), run, facts };
}
