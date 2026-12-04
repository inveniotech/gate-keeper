// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const binary = resolve(process.env.GATEKEEPER_TEST_BINARY);
const runner = fileURLToPath(new URL('./run.mjs', import.meta.url));
const project = fileURLToPath(new URL('../../', import.meta.url));
const samples = [
  'samples/aspnetcore/SampleApplication.cs',
  'samples/express/app.mjs',
  'samples/nestjs/app.mjs',
  'samples/spring-boot/src/main/java/sample/SampleApplication.java',
];

for (const sample of samples) {
  test(`stages matching evidence and SARIF for clean and violating ${sample} scans`, async () => {
    const temporary = await mkdtemp(join(tmpdir(), 'gk-action-test-'));
    assert.equal(dirname(temporary), resolve(tmpdir()));
    try {
      const checkout = join(temporary, 'checkout');
      const config = join(checkout, '.gatekeeper');
      await mkdir(config, { recursive: true });
      const { rules } = JSON.parse(await readFile(join(project, 'rule-packs/bvn.pack.json'), 'utf8'));
      await writeFile(join(config, 'test.json'), JSON.stringify({
        schemaVersion: 1, id: 'local.sample', version: 1, minEngineVersion: '0.1.0', provenance: 'local',
        rules: rules.map(rule => ({ ...rule, id: `local.${rule.id}`, sinceVersion: 1 })),
      }));
      await writeFile(join(config, 'gatekeeper.toml'),
        'schemaVersion = 1\n[repository]\nid = "synthetic/sample"\n[packs]\nlocal = [".gatekeeper/test.json"]\n');
      for (const expected of [0, 1, 2]) {
        if (expected === 1) await copyFile(join(project, sample), join(checkout, sample.split('/').at(-1)));
        const resultDirectory = join(temporary, `result-${expected}`);
        await mkdir(resultDirectory);
        const outputs = join(resultDirectory, 'outputs');
        const summary = join(resultDirectory, 'summary');
        const result = spawnSync(process.execPath, [runner, 'scan'], {
          encoding: 'utf8',
          env: { ...process.env, GITHUB_WORKSPACE: checkout, GK_DIRECTORY: resultDirectory, GK_BINARY: binary,
            GK_EVALUATED_ON: expected === 2 ? 'invalid' : '2026-11-01', GITHUB_OUTPUT: outputs, GITHUB_STEP_SUMMARY: summary },
        });
        if (expected === 2) {
          assert.equal(result.status, 2);
          assert.match(result.stderr, /tool error/);
          await assert.rejects(readFile(outputs), { code: 'ENOENT' });
          await assert.rejects(readFile(join(resultDirectory, 'results.gk.json')), { code: 'ENOENT' });
          continue;
        }
        assert.equal(result.status, 0, result.stderr);
        assert.match(await readFile(outputs, 'utf8'), new RegExp(`^exit-code=${expected}$`, 'm'));
        assert.match(await readFile(summary, 'utf8'), expected ? /Policy violations/ : /Passed/);
        const evidence = JSON.parse(await readFile(join(resultDirectory, 'results.gk.json'), 'utf8'));
        const sarif = JSON.parse(await readFile(join(resultDirectory, 'results.sarif'), 'utf8'));
        assert.equal(evidence.exitCode, expected);
        assert.equal(evidence.findings.length > 0, Boolean(expected));
        assert.equal(sarif.runs[0].results.length, evidence.findings.length);
      }
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  });
}
