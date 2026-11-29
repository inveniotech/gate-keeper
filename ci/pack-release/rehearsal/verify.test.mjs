// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

// Only the committed, clearly labelled development signature is used here.
test('rehearsal verifier accepts the development fixture and rejects altered inputs', () => {
  const temporary = mkdtempSync(join(tmpdir(), 'gate-keeper-rehearsal-'));
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const fixture = name => readFileSync(join(root, 'tests/vectors/pack', name));
  const key = JSON.parse(fixture('development-public-key.json')).keys.find(item => item.keyId === 'gkpk-dev-1');
  const record = { algorithm: 'Ed25519', keyId: key.keyId, purpose: key.purpose, publicKeyHex: key.publicKeyHex };
  const content = fixture('assembly.pack.json');
  const signature = Buffer.from(fixture('assembly.signature.hex').toString().trim(), 'hex');
  const sdk = process.env.REHEARSAL_SDK_DLL ? [process.env.REHEARSAL_SDK_DLL] : [];
  const run = () => spawnSync('dotnet', [...sdk, 'run', '--file', 'ci/pack-release/rehearsal/Verify.cs', '--no-restore', '--', temporary,
    join(temporary, 'signature.bin'), join(temporary, 'public-key.json')], { cwd: root, encoding: 'utf8', timeout: 120000 });
  const writeRecord = value => writeFileSync(join(temporary, 'public-key.json'), JSON.stringify(value));
  const reject = expected => { const result = run(); assert.ifError(result.error); assert.notEqual(result.status, 0); assert.match(result.stderr, expected); };
  try {
    writeFileSync(join(temporary, 'pack.json'), content);
    writeFileSync(join(temporary, 'manifest.payload.json'), fixture('assembly.manifest.payload.json'));
    writeFileSync(join(temporary, 'signature.bin'), signature);
    writeRecord(record);
    const accepted = run();
    assert.ifError(accepted.error);
    assert.equal(accepted.status, 0, accepted.stderr);
    assert.match(accepted.stdout, /Verified invenio.synthetic.assembly 2027.1.0 \(2 rules\) with gkpk-dev-1/);
    const changed = Buffer.from(content); changed[0] ^= 1;
    writeFileSync(join(temporary, 'pack.json'), changed); reject(/digest/i);
    writeFileSync(join(temporary, 'pack.json'), content);
    writeFileSync(join(temporary, 'signature.bin'), Buffer.alloc(64)); reject(/signature/i);
    writeFileSync(join(temporary, 'signature.bin'), signature);
    writeRecord({ ...record, keyId: 'gkpk-unknown' }); reject(/key identifiers must agree/i);
    writeRecord({ ...record, publicKeyHex: null }); reject(/Rehearsal verification failed/);
    writeRecord([]); reject(/Rehearsal verification failed/);
  } finally { assert.equal(dirname(resolve(temporary)), resolve(tmpdir())); rmSync(temporary, { recursive: true, force: true }); }
});
