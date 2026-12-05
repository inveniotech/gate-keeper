// SPDX-License-Identifier: Apache-2.0
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { arch, cpus, release, tmpdir } from 'node:os';
import { basename, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../../', import.meta.url));
const referencePack = new URL('../native-release/reference.pack.json', import.meta.url);
const evaluatedOn = '2026-11-01';
const budgetMilliseconds = 30_000;
const samples = ['aspnetcore', 'express', 'nestjs', 'spring-boot'];
const corpus = JSON.parse(await readFile(new URL('../../tests/corpus/validation/repos.json', import.meta.url)));
const publicPin = corpus.repositories.find(({ repository }) => repository === 'fastify/fastify');

function command(program, args, options = {}) {
  return spawnSync(program, args, {
    encoding: 'utf8', timeout: 120_000, maxBuffer: 32 * 1024 * 1024, ...options,
  });
}

function coldCache() {
  // Run only on the dedicated hosted Linux job. Flush dirty pages before dropping clean pages.
  if (command('sync', []).status !== 0
    || command('sudo', ['-n', 'tee', '/proc/sys/vm/drop_caches'], { input: '3\n' }).status !== 0) {
    throw new Error('Could not reset the Linux filesystem cache.');
  }
}

function scan(binary, directory, sarif) {
  const start = performance.now();
  const result = command(binary, ['scan', '--json', '--sarif-output', sarif, '--evaluated-on', evaluatedOn], {
    cwd: directory, env: { ...process.env, NO_COLOR: '1' },
  });
  const milliseconds = performance.now() - start;
  if (result.error || ![0, 1].includes(result.status)) {
    throw new Error('A benchmark scan failed to complete. Check the binary and pack.');
  }
  const { exitCode, profile, historyScanned, engine, packs } = JSON.parse(result.stdout);
  if (exitCode !== result.status || profile !== 'default' || historyScanned !== false
    || !engine?.version || !packs?.some(({ packId }) => packId === 'local.benchmark')) {
    throw new Error('A benchmark scan used an unexpected profile or rule pack.');
  }
  return { milliseconds, version: engine.version, packs };
}

function median(values) {
  return values.toSorted((left, right) => left - right)[1];
}

async function main() {
  const [baseline, candidate, publicCheckout, destination, mode] = process.argv.slice(2);
  if (!baseline || !candidate || !publicCheckout || !destination || (mode && mode !== '--warm-only')) {
    throw new Error('Usage: node measure.mjs <baseline binary> <candidate binary> <Fastify checkout> <report path> [--warm-only]');
  }
  const revision = command('git', ['rev-parse', 'HEAD'], { cwd: publicCheckout });
  const clean = command('git', ['status', '--porcelain', '--ignored'], { cwd: publicCheckout });
  if (revision.status !== 0 || revision.stdout.trim() !== publicPin.revision || clean.status !== 0 || clean.stdout.trim()) {
    throw new Error('Supply a clean Fastify checkout at the validation corpus pin.');
  }
  const root = await mkdtemp(join(tmpdir(), 'gatekeeper-ci-benchmark-'));
  try {
    const binaries = { baseline: resolve(baseline), candidate: resolve(candidate) };
    const pack = await readFile(referencePack);
    const report = {
      evaluatedOn, budgetMilliseconds,
      runner: { image: process.env.ImageOS, imageVersion: process.env.ImageVersion, kernel: release(),
        architecture: arch(), cpuModel: cpus()[0]?.model, logicalProcessors: cpus().length },
      sourceRevision: command('git', ['rev-parse', 'HEAD'], { cwd: source }).stdout?.trim(),
      publicInput: { repository: publicPin.repository, revision: publicPin.revision },
      referencePackSha256: createHash('sha256').update(pack).digest('hex'),
      binaries: {}, measurements: [],
    };
    for (const name of [...samples, 'fastify']) {
      const directory = join(root, name);
      const input = name === 'fastify' ? resolve(publicCheckout) : join(source, 'samples', name);
      const tracked = command('git', ['ls-files', '-z', '--', '.'], { cwd: input });
      if (tracked.status !== 0 || !tracked.stdout) throw new Error('Could not list the benchmark input files.');
      const files = new Set(tracked.stdout.split('\0'));
      await cp(input, directory, {
        recursive: true,
        filter: path => {
          if (basename(path) === '.git') return false;
          const entry = relative(input, path).replaceAll('\\', '/');
          return !entry || files.has(entry) || [...files].some(file => file.startsWith(entry + '/'));
        },
      });
      const config = join(directory, '.gatekeeper');
      await mkdir(config);
      await writeFile(join(config, 'reference.json'), pack);
      await writeFile(join(config, 'gatekeeper.toml'),
        'schemaVersion = 1\nprofile = "default"\n[scan]\nhistory = false\n[repository]\nid = "benchmark/' + name
        + '"\n[packs]\nlocal = [".gatekeeper/reference.json"]\n');

      for (const cache of mode ? ['warm'] : ['cold', 'warm']) {
        const times = { baseline: [], candidate: [] };
        for (let pair = 0; pair < 4; pair++) {
          // Alternate order and discard the first pair.
          for (const arm of pair % 2 ? ['candidate', 'baseline'] : ['baseline', 'candidate']) {
            const sarif = join(root, 'results.sarif');
            const binary = binaries[arm];
            if (cache === 'cold') {
              coldCache();
            } else {
              scan(binary, directory, sarif);
              await rm(sarif);
            }
            const { milliseconds, ...metadata } = scan(binary, directory, sarif);
            await rm(sarif);
            report.binaries[arm] = metadata;
            if (pair > 0) times[arm].push(milliseconds);
          }
        }
        const baselineMilliseconds = median(times.baseline);
        const candidateMilliseconds = median(times.candidate);
        report.measurements.push({ name, cache, samples: times, baselineMilliseconds, candidateMilliseconds,
          withinBudget: candidateMilliseconds <= budgetMilliseconds,
          regression: candidateMilliseconds > baselineMilliseconds * 1.2 });
      }
    }
    await writeFile(destination, JSON.stringify(report, null, 2) + '\n');
    const summary = ['### Added scan wall time', '',
      '| Input | Cache | Baseline median (ms) | Candidate median (ms) | Within 30 s |',
      '| --- | --- | ---: | ---: | --- |',
      ...report.measurements.map(row => `| ${row.name} | ${row.cache} | ${row.baselineMilliseconds.toFixed(1)} | ${row.candidateMilliseconds.toFixed(1)} | ${row.withinBudget ? 'Yes' : 'No'} |`),
      '', 'Measured with the provisional reference rule pack.', ''].join('\n');
    if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, summary, { flag: 'a' });
    console.log(summary);
    if (report.measurements.some(row => !row.withinBudget)) process.exitCode = 1;
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

await main().catch(error => {
  console.error(error instanceof SyntaxError ? 'A benchmark scan returned invalid JSON.' : error.message);
  process.exitCode = 2;
});
