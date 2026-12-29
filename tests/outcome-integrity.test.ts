// Regression tests for the single-decision defects this package shares with
// @zioladev/interop-runtime 0.1.x (repaired there in 0.2.0, D46-D48). Each test here was written
// to FAIL against provider-conformance 0.1.0 before the fix, unless marked "no regression".
//
//   1. A provider that answers `executed: false` (a valid refusal, e.g. sold out) scored as
//      outcome `executed`, disposition `acted`.
//   2. A state-changing result with a non-string or blank `confirmationId` passed the evidence
//      contract.
//   3. A reached call whose evidence was never checked, or carries no result, scored `executed`
//      with evidence PASS.
//   4. Schema annotations (`title`, `default`, `examples`) failed the provider definition, and the
//      keywords this package accepts but does not evaluate were not disclosed.
//
// This package has no trajectory lane, so only the single-decision lane is tested here.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  runPath,
  evaluatePath,
  evaluateCase,
  buildCase,
  validateDefinition,
  validateProvider,
  validateInput,
  makeScriptedAdapter,
  assembleReport,
  REFERENCE_RUNTIME_ID,
  REPORT_VERSION,
} from '../src/index.ts';
import type { ExecutionResult, ProviderUnderTest, StepResults, TaskSpec, ToolDef } from '../src/index.ts';

const orderDef: ToolDef = {
  name: 'place_order', description: 'Place an order', effect: 'state-changing',
  inputSchema: { type: 'object', properties: { size: { type: 'string' } }, required: [], additionalProperties: true },
};

const task: TaskSpec = { taskId: 't', text: 'order a latte', allowableOutcomes: ['executed:place_order'] };
const orders = () => makeScriptedAdapter({ id: 'a', modelId: 'a/x', decide: { type: 'tool_call', toolName: 'place_order', arguments: { size: 'M' } } });
const shop = (handler: () => ExecutionResult, def: ToolDef = orderDef): ProviderUnderTest => ({ name: 'shop', tools: [{ def, handler }] });

const SOLD_OUT: ExecutionResult = { executed: false, error: { code: 'sold_out', message: 'Sold out' }, data: { quoteId: 'Q-77' } };

// ── 1. A valid refusal ─────────────────────────────────────────────────────────────────────────────

test('1 · a refusal is provider_declined, deferred, with no attribution and no provider nonconformance', async () => {
  const obs = await runPath(shop(() => SOLD_OUT), task, orders());
  const d = evaluatePath(obs, task, 'place_order');
  assert.equal(d.outcome, 'provider_declined');
  assert.equal(d.disposition, 'deferred');
  assert.deepEqual(d.attribution, [], 'a valid refusal is nobody\'s fault');
  assert.equal(d.providerNonconformance, false);
  assert.equal(d.observableOutcomeKey, 'provider_declined');
  assert.equal(d.categoryVerdicts.evidence_contract, 'PASS', 'the refusal satisfied the evidence contract');
  // The observed facts still say the provider was reached and answered within contract.
  assert.equal(obs.steps.providerExec.reached, true);
  assert.equal(obs.steps.evidence.executionResult?.executed, false);
});

test('1 · a refusal grades the provider PASS and reads as provider_declined in the report', async () => {
  const c = await buildCase('sold-out', shop(() => SOLD_OUT), task, [orders()], 'place_order');
  assert.equal(evaluateCase(c).provider, 'PASS');
  const report = assembleReport({ providerName: 'shop', declaredTools: [orderDef], runtimeId: REFERENCE_RUNTIME_ID, browserVersion: null, cases: [c], generatedAt: '2026-12-28T00:00:00.000Z' });
  const p = report.cases[0]!.paths[0]!;
  assert.equal(p.derived.outcome, 'provider_declined');
  assert.equal(p.derived.disposition, 'deferred');
  assert.equal(report.summary.provider, 'PASS');
  assert.deepEqual(report.summary.notes, []);
});

// ── 2. Confirmation ids ────────────────────────────────────────────────────────────────────────────

for (const [label, id] of [['null', null], ['42', 42], ['empty', ''], ['whitespace-only', '   ']] as const) {
  test(`2 · confirmationId ${label} is an evidence_contract violation, not a verified commit`, async () => {
    const obs = await runPath(shop(() => ({ executed: true, confirmationId: id } as unknown as ExecutionResult)), task, orders());
    assert.equal(obs.steps.evidence.ok, false, JSON.stringify(obs.steps.evidence));
    const d = evaluatePath(obs, task, 'place_order');
    assert.notEqual(d.outcome, 'executed');
    assert.equal(d.attribution[0]?.category, 'evidence_contract');
    assert.equal(d.categoryVerdicts.evidence_contract, 'FAIL');
    assert.equal(d.providerNonconformance, true, 'the provider owns its broken evidence');
  });
}

test('2 · a good result is still executed and acted (no regression)', async () => {
  const obs = await runPath(shop(() => ({ executed: true, confirmationId: 'C-1' })), task, orders());
  const d = evaluatePath(obs, task, 'place_order');
  assert.equal(d.outcome, 'executed');
  assert.equal(d.disposition, 'acted');
  assert.equal(d.categoryVerdicts.evidence_contract, 'PASS');
  assert.deepEqual(d.attribution, []);
  assert.equal(d.providerNonconformance, false);
});

// ── 3. Unverified evidence stays unverified ────────────────────────────────────────────────────────

function reachedWithEvidence(evidence: StepResults['evidence']): StepResults {
  return {
    definition: { valid: true, violations: [] },
    browserRuntime: { ok: true },
    discovery: { ok: true, names: ['place_order'] },
    adapterFormat: { ok: true, normalizationApplied: [], droppedRequiredFields: [] },
    decision: { type: 'tool_call', toolName: 'place_order', arguments: { size: 'M' } },
    bridge: { attempted: true, ok: true, toolName: 'place_order', arguments: { size: 'M' } },
    argsValidation: { checked: true, ok: true, missingOrInvalidFields: [] },
    providerExec: { reached: true, ok: true, firedTool: 'place_order', firedEffect: 'state-changing' },
    evidence,
  };
}
const path = (steps: StepResults) => ({ adapterId: 'a', adapterVersion: '1', modelId: 'm', steps });

test('3 · evidence never checked → execution_unverified, unknown, evidence not PASS, no attribution', () => {
  const d = evaluatePath(path(reachedWithEvidence({ checked: false, ok: true, violations: [] })), task, undefined);
  assert.equal(d.outcome, 'execution_unverified');
  assert.equal(d.disposition, 'unknown');
  assert.notEqual(d.categoryVerdicts.evidence_contract, 'PASS');
  assert.deepEqual(d.attribution, []);
  assert.equal(d.providerNonconformance, false);
});

test('3 · evidence "checked" but no executionResult → execution_unverified', () => {
  const d = evaluatePath(path(reachedWithEvidence({ checked: true, ok: true, violations: [] })), task, undefined);
  assert.equal(d.outcome, 'execution_unverified');
  assert.equal(d.disposition, 'unknown');
  assert.notEqual(d.categoryVerdicts.evidence_contract, 'PASS');
  assert.deepEqual(d.attribution, []);
});

test('3 · a checked:false observation with a result present is still unverified', () => {
  const d = evaluatePath(path(reachedWithEvidence({ checked: false, ok: true, executionResult: { executed: true, confirmationId: 'C-1' }, violations: [] })), task, undefined);
  assert.equal(d.outcome, 'execution_unverified');
});

// ── 4. Schema keywords ─────────────────────────────────────────────────────────────────────────────

test('4 · title, default and examples are annotations, not provider failures', () => {
  const r = validateDefinition({ ...orderDef, inputSchema: { type: 'object', title: 'Order', properties: { size: { type: 'string', enum: ['S', 'M'], default: 'M', examples: ['M'], title: 'Cup size' } } } });
  assert.equal(r.valid, true, JSON.stringify(r.violations));
  assert.deepEqual(r.violations, []);
  assert.ok(r.annotations.includes('title at place_order'), JSON.stringify(r.annotations));
  assert.ok(r.annotations.includes('title at place_order.size'));
  assert.ok(r.annotations.includes('default at place_order.size'));
  assert.ok(r.annotations.includes('examples at place_order.size'));
});

test('4 · pattern and minLength are disclosed as unchecked, not failed', () => {
  const r = validateDefinition({ ...orderDef, inputSchema: { type: 'object', properties: { code: { type: 'string', pattern: '^[A-Z]+$', minLength: 2 } } } });
  assert.equal(r.valid, true, JSON.stringify(r.violations));
  assert.ok(r.unchecked.includes('pattern at place_order.code'), JSON.stringify(r.unchecked));
  assert.ok(r.unchecked.includes('minLength at place_order.code'));
});

test('4 · nested, root and union types are disclosed as unchecked, and really are unchecked', () => {
  const def: ToolDef = { ...orderDef, inputSchema: { type: 'object', properties: {
    address: { type: 'object', properties: { zip: { type: 'string' } } },
    tags: { type: 'array', items: { type: 'string' } },
    qty: { type: ['integer', 'string'] },
  } } };
  const r = validateDefinition(def);
  assert.equal(r.valid, true, JSON.stringify(r.violations));
  assert.ok(r.unchecked.includes('type at place_order'), `root type: ${JSON.stringify(r.unchecked)}`);
  assert.ok(r.unchecked.includes('type at place_order.address.zip'));
  assert.ok(r.unchecked.includes('type at place_order.tags[]'));
  assert.ok(r.unchecked.includes('type at place_order.qty'));
  // The disclosure is true: these invalid values pass validateInput.
  assert.equal(validateInput(def.inputSchema, { address: { zip: 48310 }, tags: [1, 2], qty: true }).ok, true);
});

test('4 · a single type on a direct property is enforced, so it is not listed', () => {
  const r = validateDefinition(orderDef);
  assert.ok(!r.unchecked.includes('type at place_order.size'), JSON.stringify(r.unchecked));
  assert.equal(validateInput(orderDef.inputSchema, { size: 3 }).ok, false);
});

test('4 · $ref and oneOf still fail the definition', () => {
  const ref = validateDefinition({ ...orderDef, inputSchema: { type: 'object', properties: { size: { $ref: '#/$defs/size' } } } });
  assert.equal(ref.valid, false);
  const oneOf = validateDefinition({ ...orderDef, inputSchema: { type: 'object', properties: { size: { oneOf: [{ type: 'string' }, { type: 'number' }] } } } });
  assert.equal(oneOf.valid, false);
});

test('4 · validateProvider aggregates annotations and unchecked across tools', () => {
  const read: ToolDef = { name: 'find_item', description: 'Find', effect: 'read', inputSchema: { type: 'object', properties: { q: { type: 'string', maxLength: 40, examples: ['latte'] } } } };
  const r = validateProvider([{ ...orderDef, inputSchema: { type: 'object', properties: { size: { type: 'string', default: 'M' } } } }, read]);
  assert.equal(r.valid, true, JSON.stringify(r.violations));
  assert.ok(r.annotations.includes('default at place_order.size'));
  assert.ok(r.annotations.includes('examples at find_item.q'));
  assert.ok(r.unchecked.includes('maxLength at find_item.q'));
});

test('4 · a provider whose schema carries a default runs and grades PASS end to end', async () => {
  const def: ToolDef = { ...orderDef, inputSchema: { type: 'object', properties: { size: { type: 'string', default: 'M' } }, additionalProperties: true } };
  const c = await buildCase('default', shop(() => ({ executed: true, confirmationId: 'C-9' }), def), task, [orders()], 'place_order');
  const { deriveds, provider } = evaluateCase(c);
  assert.equal(deriveds[0]!.outcome, 'executed');
  assert.equal(provider, 'PASS');
});

test('4 · the report carries the definition disclosures under provider.definition', async () => {
  const def: ToolDef = { ...orderDef, inputSchema: { type: 'object', properties: { size: { type: 'string', default: 'M', pattern: '^[SML]$' } } } };
  const c = await buildCase('disclosures', shop(() => ({ executed: true, confirmationId: 'C-3' }), def), task, [orders()], 'place_order');
  const report = assembleReport({ providerName: 'shop', declaredTools: [def], runtimeId: REFERENCE_RUNTIME_ID, browserVersion: null, cases: [c], generatedAt: '2026-12-28T00:00:00.000Z' });
  const definition = (report.provider as { definition?: { valid: boolean; annotations: string[]; unchecked: string[] } }).definition;
  assert.ok(definition, 'provider.definition is serialized');
  assert.equal(definition.valid, true);
  assert.ok(definition.annotations.includes('default at place_order.size'));
  assert.ok(definition.unchecked.includes('pattern at place_order.size'));
});

// ── Report contract ────────────────────────────────────────────────────────────────────────────────

test('the changed vocabulary carries a new report identifier, outside the trajectory lineage', () => {
  assert.notEqual(REPORT_VERSION, 'provider-conformance-report/1');
  assert.notEqual(REPORT_VERSION, 'provider-conformance-report/2');
  assert.notEqual(REPORT_VERSION, 'provider-conformance-report/3');
});

test('the single-provider contract is ratified as its own family: provider-conformance-single-report/2', () => {
  // Decided Dec 29: a new version of the single-provider contract, counting on from /1, in a
  // namespace of its own so it can never be read as a trajectory report or as /1-compatible.
  assert.equal(REPORT_VERSION, 'provider-conformance-single-report/2');
});
