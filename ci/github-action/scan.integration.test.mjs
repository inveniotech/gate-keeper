// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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
        const evidencePath = join(resultDirectory, 'results.gk.json');
        const evidenceBytes = await readFile(evidencePath);
        const evidence = JSON.parse(evidenceBytes);
        const digest = createHash('sha256').update(evidenceBytes).digest('hex');
        const publish = (command, env) => spawnSync(process.execPath, [runner, command], {
          encoding: 'utf8',
          env: { ...process.env, GK_EVIDENCE: evidencePath, GITHUB_OUTPUT: outputs, ...env },
        });
        const witness = publish('witness');
        assert.equal(witness.status, 0, witness.stderr);
        assert.match(witness.stdout, new RegExp(`^${digest}  results\\.gk\\.json\\r?\\n$`));
        assert.equal(await readFile(`${evidencePath}.sha256`, 'utf8'), `${digest}  results.gk.json\n`);
        assert.ok((await readFile(outputs, 'utf8')).includes(`sidecar=${evidencePath}.sha256\n`));

        const folder = join(temporary, 'mounted evidence');
        const ref = expected === 1 ? 'refs/pull/42/merge' : 'refs/heads/feature/example';
        const copied = publish('copy-evidence', { GK_EVIDENCE_FOLDER: folder, GITHUB_REF: ref });
        assert.equal(copied.status, 0, copied.stderr);
        const storedName = '2026-11-01-norev.gk.json';
        const storedPath = join(folder, 'synthetic', 'sample',
          ...(expected === 1 ? ['prs', '42'] : ['feature', 'example']), storedName);
        assert.deepEqual(await readFile(storedPath), evidenceBytes);
        assert.equal(await readFile(`${storedPath}.sha256`, 'utf8'), `${digest}  ${storedName}\n`);
        if (expected === 1) {
          const failed = publish('copy-evidence', { GK_EVIDENCE_FOLDER: evidencePath, GITHUB_REF: ref });
          assert.equal(failed.status, 1);
          assert.match(failed.stderr, /after three attempts/);
          assert.deepEqual(await readFile(evidencePath), evidenceBytes);
        }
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
