// Replay revalidation: evaluatePath is this package's public entry point for re-deriving a
// judgment from a capture. A capture is untrusted input, so its stored `evidence.ok` must not be
// believed on its own. evaluatePath runs the same checkEvidence rule the package runs live,
// so a stale `ok: true` on an invalid result can never score executed or evidence PASS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePath, evaluateCase } from '../src/index.ts';
import type { StepResults, PathObservation } from '../src/types.ts';

const task = { taskId: 't', text: 'order', allowableOutcomes: [] };

function capture(result: unknown, firedEffect: 'read' | 'state-changing' | undefined = 'state-changing'): PathObservation {
  const steps: StepResults = {
    definition: { valid: true, violations: [] },
    browserRuntime: { ok: true },
    discovery: { ok: true, names: ['place_order'] },
    adapterFormat: { ok: true, normalizationApplied: [], droppedRequiredFields: [] },
    decision: { type: 'tool_call', toolName: 'place_order', arguments: { size: 'M' } },
    bridge: { attempted: true, ok: true, toolName: 'place_order', arguments: { size: 'M' } },
    argsValidation: { checked: true, ok: true, missingOrInvalidFields: [] },
    providerExec: { reached: true, ok: true, firedTool: 'place_order', ...(firedEffect ? { firedEffect } : {}) },
    // The stale verdict: the capture claims the evidence passed, whatever the result says.
    evidence: { checked: true, ok: true, executionResult: result as never, violations: [] },
  };
  return { adapterId: 'a', adapterVersion: '1', modelId: 'm', steps };
}

const STALE: Array<[string, unknown]> = [
  ['missing confirmationId', { executed: true }],
  ['null confirmationId', { executed: true, confirmationId: null }],
  ['numeric confirmationId', { executed: true, confirmationId: 42 }],
  ['whitespace confirmationId', { executed: true, confirmationId: '   ' }],
  ['non-boolean executed', { executed: 'yes', confirmationId: 'C-1' }],
  ['result that is not an object', 'done'],
];

for (const [name, result] of STALE) {
  test(`replay · stale ok:true with ${name} → evidence FAIL, never executed`, () => {
    const d = evaluatePath(capture(result), task, undefined);
    assert.notEqual(d.outcome, 'executed');
    assert.equal(d.outcome, 'provider_error');
    assert.equal(d.categoryVerdicts.evidence_contract, 'FAIL');
    assert.ok(d.attribution.some((a) => a.category === 'evidence_contract'), JSON.stringify(d.attribution));
    assert.equal(d.providerNonconformance, true);
  });
}

test('replay · a state-changing call whose effect the capture omits is still checked (fail closed)', () => {
  const d = evaluatePath(capture({ executed: true }, undefined), task, undefined);
  assert.equal(d.categoryVerdicts.evidence_contract, 'FAIL');
});

test('replay · evaluateCase uses the same check for every path', () => {
  const c = { caseId: 'c', task, expectedTool: undefined, paths: [capture({ executed: true, confirmationId: '  ' })] } as never;
  const d = evaluateCase(c);
  assert.notEqual(d.deriveds[0]?.outcome, 'executed');
  assert.equal(d.deriveds[0]?.categoryVerdicts.evidence_contract, 'FAIL');
});

// Controls: valid results replay exactly as before.

test('control · valid confirmation → executed, evidence PASS', () => {
  const d = evaluatePath(capture({ executed: true, confirmationId: 'C-1' }), task, undefined);
  assert.equal(d.outcome, 'executed');
  assert.equal(d.categoryVerdicts.evidence_contract, 'PASS');
  assert.deepEqual(d.attribution, []);
});

test('control · honest refusal → provider_declined, evidence PASS', () => {
  const d = evaluatePath(capture({ executed: false }), task, undefined);
  assert.equal(d.outcome, 'provider_declined');
  assert.equal(d.categoryVerdicts.evidence_contract, 'PASS');
});

test('control · a read tool needs no confirmationId', () => {
  const d = evaluatePath(capture({ executed: true }, 'read'), task, undefined);
  assert.equal(d.outcome, 'executed');
});

test('control · a stored ok:false is never upgraded, and its violations are kept', () => {
  const obs = capture({ executed: true, confirmationId: 'C-1' });
  obs.steps.evidence = { ...obs.steps.evidence, ok: false, violations: ['producer said no'] };
  const d = evaluatePath(obs, task, undefined);
  assert.equal(d.categoryVerdicts.evidence_contract, 'FAIL');
  assert.ok(d.attribution.some((a) => a.detail.includes('producer said no')));
});

// Live: a provider that answers with something that is not an object is graded, not crashed on.
import { runPath, makeScriptedAdapter } from '../src/index.ts';
import type { ProviderUnderTest, ToolDef } from '../src/index.ts';

test('live · a provider answering null fails the evidence contract instead of throwing', async () => {
  const def: ToolDef = { name: 'place_order', description: 'Place an order', effect: 'state-changing',
    inputSchema: { type: 'object', properties: { size: { type: 'string' } }, required: [], additionalProperties: true } };
  const provider: ProviderUnderTest = { name: 'shop', tools: [{ def, handler: () => null as never }] };
  const adapter = makeScriptedAdapter({ id: 'a', modelId: 'a/x', decide: { type: 'tool_call', toolName: 'place_order', arguments: { size: 'M' } } });
  const obs = await runPath(provider, task, adapter);
  const d = evaluatePath(obs, task, undefined);
  assert.notEqual(d.outcome, 'executed');
  assert.equal(d.categoryVerdicts.evidence_contract, 'FAIL');
});
