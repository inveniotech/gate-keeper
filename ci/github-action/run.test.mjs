// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scanSummary } from './run.mjs';

for (const status of [0, 1]) {
  test(`retains completed scans with exit ${status} and summarises counts only`, () => {
    const evidence = { schemaVersion: 1, engine: { product: 'gatekeeper' },
      exitCode: status, findings: [{ path: 'synthetic.txt' }], history: [], packs: [{}] };
    const summary = scanSummary(status, JSON.stringify(evidence), '{"version":"2.1.0","runs":[{}]}');
    assert.match(summary, /\| Work-tree findings \| 1 \|/);
    assert.match(summary, status === 0 ? /Passed/ : /Policy violations/);
    assert.doesNotMatch(summary, /synthetic.txt/);
  });
}

test('rejects tool errors, mismatched evidence and missing SARIF', () => {
  assert.throws(() => scanSummary(2, '{}', '{}'), /tool error/);
  assert.throws(() => scanSummary(0, '{"exitCode":1}', '{}'), /evidence/);
  const evidence = '{"schemaVersion":1,"engine":{"product":"gatekeeper"},"exitCode":0,"findings":[],"history":[],"packs":[{}]}';
  assert.throws(() => scanSummary(0, evidence, '{}'), /SARIF/);
});
