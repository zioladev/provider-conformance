// providerDefHash and toolSurfaceHash are fingerprints of the declared tools. They must not depend on the key
// order of the objects describing them: Postgres jsonb, for one, stores objects with their keys reordered,
// so a hosted worker that re-reads captured cases sees the same tools in a different order than the browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assembleReport } from '../src/index.ts';

const sample = JSON.parse(readFileSync(new URL('./fixtures/provider-cases.sample.json', import.meta.url), 'utf8'));

const GENERATED_AT = '2026-01-01T00:00:00.000Z';
const report = (input: any) =>
  assembleReport({
    providerName: input.providerName,
    declaredTools: input.declaredTools,
    runtimeId: input.runtimeId,
    browserVersion: input.browserVersion,
    cases: input.cases,
    generatedAt: GENERATED_AT,
  });

/** Postgres jsonb key order: shorter keys first, then bytewise. Arrays keep their order. */
function jsonbRoundTrip(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(jsonbRoundTrip);
  if (v === null || typeof v !== 'object') return v;
  const keys = Object.keys(v).sort((a, b) => Buffer.byteLength(a) - Buffer.byteLength(b) || Buffer.compare(Buffer.from(a), Buffer.from(b)));
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = jsonbRoundTrip((v as Record<string, unknown>)[k]);
  return out;
}

/** Same meaning, every object's keys reversed, nested schemas included. */
function reverseKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(reverseKeys);
  if (v === null || typeof v !== 'object') return v;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v).reverse()) out[k] = reverseKeys((v as Record<string, unknown>)[k]);
  return out;
}

/** Key-order-independent text of a whole report, to compare reports as data. */
function sorted(v: unknown): string {
  const walk = (x: unknown): unknown =>
    Array.isArray(x) ? x.map(walk)
      : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, walk((x as any)[k])]))
      : x;
  return JSON.stringify(walk(v));
}

test('equivalent nested tool schemas in a different key order hash the same', () => {
  const a = report(sample);
  const b = report({ ...sample, declaredTools: reverseKeys(sample.declaredTools) });
  assert.equal(b.provider.providerDefHash, a.provider.providerDefHash);
  assert.equal(b.lane.toolSurfaceHash, a.lane.toolSurfaceHash);
});

test('a jsonb round trip of the captured cases leaves the whole report unchanged', () => {
  const browser = report(sample);
  const worker = report(jsonbRoundTrip(JSON.parse(JSON.stringify(sample))));
  assert.equal(worker.provider.providerDefHash, browser.provider.providerDefHash);
  assert.equal(worker.lane.toolSurfaceHash, browser.lane.toolSurfaceHash);
  assert.equal(sorted(worker), sorted(browser));
});

test('the tools themselves still matter: a different schema or tool order changes the hash', () => {
  const base = report(sample);
  const tools = JSON.parse(JSON.stringify(sample.declaredTools));
  tools[1].inputSchema.required = ['item', 'size'];
  assert.notEqual(report({ ...sample, declaredTools: tools }).provider.providerDefHash, base.provider.providerDefHash);
  const reordered = [...sample.declaredTools].reverse();
  assert.notEqual(report({ ...sample, declaredTools: reordered }).provider.providerDefHash, base.provider.providerDefHash);
});

test('one schema object shared by two tools hashes like two separate copies', () => {
  const shared = { type: 'object', required: ['item'], properties: { item: { type: 'string' } } };
  const viaShared = [{ name: 'a', effect: 'write', inputSchema: shared }, { name: 'b', effect: 'write', inputSchema: shared }];
  const viaCopies = JSON.parse(JSON.stringify(viaShared));
  const r = (tools: any) => report({ ...sample, declaredTools: tools, cases: [] });
  assert.equal(r(viaShared).provider.providerDefHash, r(viaCopies).provider.providerDefHash);
});

test('an own "__proto__" key in a schema is part of the hash', () => {
  // JSON.parse makes "__proto__" an ordinary own key; sorting must not drop it.
  const tools = (value: string) =>
    JSON.parse(`[{"name":"a","effect":"write","inputSchema":{"type":"object","properties":{"__proto__":{"type":"${value}"}}}}]`);
  const r = (t: any) => report({ ...sample, declaredTools: t, cases: [] });
  assert.notEqual(r(tools('string')).provider.providerDefHash, r(tools('number')).provider.providerDefHash);
  assert.notEqual(r(tools('string')).lane.toolSurfaceHash, r(tools('number')).lane.toolSurfaceHash);
});
