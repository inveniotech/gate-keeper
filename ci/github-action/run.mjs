// SPDX-License-Identifier: Apache-2.0
import { spawnSync } from 'node:child_process';
import { createHash, createPublicKey } from 'node:crypto';
import { appendFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadAsset, installRelease } from '../native-release/install.mjs';

/** Summarises a completed scan without exposing finding details or scanner diagnostics. */
export function scanSummary(status, stdout, sarif) {
  if (status !== 0 && status !== 1) throw new Error('Gate-Keeper scan failed with a tool error (exit 2). Check the configuration and that the pinned CLI supports --sarif-output.');
  const evidence = parseDocument(stdout, 'evidence');
  if (evidence?.schemaVersion !== 1 || evidence.engine?.product !== 'gatekeeper'
    || evidence.exitCode !== status || !Array.isArray(evidence.findings)
    || !Array.isArray(evidence.history) || !Array.isArray(evidence.packs)) {
    throw new Error('Gate-Keeper returned invalid scan evidence.');
  }
  const log = parseDocument(sarif, 'SARIF');
  if (log?.version !== '2.1.0' || !Array.isArray(log.runs) || log.runs.length !== 1) {
    throw new Error('Gate-Keeper returned an invalid SARIF document.');
  }
  return [
    '### Gate-Keeper scan',
    '',
    '| Metric | Result |',
    '| --- | --- |',
    `| Outcome | ${status === 0 ? 'Passed' : 'Policy violations'} |`,
    `| Work-tree findings | ${evidence.findings.length} |`,
    `| History findings | ${evidence.history.length} |`,
    `| Loaded packs | ${evidence.packs.length} |`,
    '',
    '',
  ].join('\n');
}

function parseDocument(text, kind) {
  try { return JSON.parse(text); }
  catch { throw new Error(`Gate-Keeper returned invalid ${kind}.`); }
}

async function output(name, value) {
  await appendFile(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

async function main(command) {
  const { RUNNER_TEMP, GITHUB_WORKSPACE, GK_DIRECTORY, GK_ASSETS, GK_CACHE_HIT,
    GK_BINARY, GK_VERSION, GK_PUBLIC_KEY, GK_EVALUATED_ON } = process.env;
  if (command === 'prepare') {
    if (Number(process.versions.node.split('.')[0]) < 26) throw new Error('Gate-Keeper installation requires Node.js 26 or later.');
    if (!GK_PUBLIC_KEY?.startsWith('-----BEGIN PUBLIC KEY-----') || GK_PUBLIC_KEY.length > 16384) {
      throw new Error('Supply an independently trusted Ed25519 release public key in PEM format.');
    }
    const key = createPublicKey(GK_PUBLIC_KEY);
    if (key.asymmetricKeyType !== 'ed25519') throw new Error('The release verification key must use Ed25519.');
    if (!GK_VERSION || GK_VERSION.length > 80 || /[^0-9a-z.-]/.test(GK_VERSION)) {
      throw new Error('Supply an explicit CLI release version.');
    }
    const date = GK_EVALUATED_ON;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || !Number.isFinite(Date.parse(date))
      || new Date(date).toISOString().slice(0, 10) !== date) {
      throw new Error('Supply a valid evaluation date in YYYY-MM-DD form.');
    }
    const digest = createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('hex');
    const cacheKey = `gatekeeper-release-v1-${process.platform}-${process.arch}-${GK_VERSION}-${digest}`;
    const root = await mkdtemp(join(RUNNER_TEMP, 'gatekeeper-action-'));
    await output('directory', root);
    await output('cache-key', cacheKey);
    await output('assets', join(RUNNER_TEMP, cacheKey));
    return;
  }
  if (command === 'install') {
    const assets = GK_ASSETS;
    const created = await mkdir(assets, { recursive: true });
    const reuseAssets = GK_CACHE_HIT === 'true' || created === undefined;
    const installed = await installRelease({
      version: GK_VERSION,
      publicKey: GK_PUBLIC_KEY,
      destination: join(GK_DIRECTORY, 'bin'),
      sourceDirectory: reuseAssets ? assets : undefined,
      fetchAsset: reuseAssets ? undefined : async (name, maximum) => {
        const bytes = await downloadAsset(GK_VERSION, name, maximum);
        await writeFile(join(assets, name), bytes, { flag: 'wx' });
        return bytes;
      },
    });
    await output('binary', installed);
    return;
  }
  if (command !== 'scan') throw new Error('Unknown Gate-Keeper Action operation.');
  const sarifPath = join(GK_DIRECTORY, 'results.sarif');
  const result = spawnSync(GK_BINARY, ['scan', '--json', '--sarif-output', sarifPath, '--evaluated-on', GK_EVALUATED_ON], {
    cwd: GITHUB_WORKSPACE, encoding: 'utf8', timeout: 120_000, maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, NO_COLOR: '1' },
  });
  const sarif = result.status === 0 || result.status === 1 ? await readFile(sarifPath, 'utf8').catch(() => '') : '';
  const summary = scanSummary(result.status, result.stdout, sarif);
  const evidencePath = join(GK_DIRECTORY, 'results.gk.json');
  await writeFile(evidencePath, result.stdout, { flag: 'wx' });
  await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
  await output('evidence', evidencePath);
  await output('sarif', sarifPath);
  await output('exit-code', result.status);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await main(...process.argv.slice(2)); }
  catch (error) {
    console.error(error.code ? 'Gate-Keeper Action setup or file access failed.' : error.message);
    process.exitCode = 2;
  }
}
