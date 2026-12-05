// SPDX-License-Identifier: Apache-2.0
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

if (process.argv.length !== 3) throw new Error('Supply a new directory for the Marketplace action payload.');
const destination = resolve(process.argv[2]);
const source = new URL('./run.mjs', import.meta.url);
const installer = '../native-release/install.mjs';
const runner = await readFile(source, 'utf8');
if (!runner.includes(`'${installer}'`)) throw new Error('The runner no longer imports the shared installer.');
await mkdir(destination);
await copyFile(new URL('./action.yml', source), join(destination, 'action.yml'));
await copyFile(new URL(installer, source), join(destination, 'install.mjs'));
await copyFile(new URL('./README.md', source), join(destination, 'README.md'));
await writeFile(join(destination, 'run.mjs'), runner.replace(`'${installer}'`, "'./install.mjs'"));
await import(pathToFileURL(join(destination, 'run.mjs')).href);
