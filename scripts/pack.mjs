// Makes the file a browser store takes: a zip of the built extension, without the source maps.
// Run after a build: npm run pack
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';

if (!existsSync('dist/manifest.json')) throw new Error('Build first: npm run build');
const manifest = JSON.parse(readFileSync('dist/manifest.json', 'utf8'));
mkdirSync('release', { recursive: true });
const out = `release/limen-tab-${manifest.version}.zip`;
rmSync(out, { force: true });
// A store gives the extension its own ID and does not take a manifest that carries a `key`
// (the key only pins the ID of the unpacked build), so the zip is made from a copy without it.
const stage = 'release/.stage';
rmSync(stage, { recursive: true, force: true });
cpSync('dist', stage, { recursive: true });
delete manifest.key;
writeFileSync(`${stage}/manifest.json`, JSON.stringify(manifest, null, 2) + '\n');
try {
  // The tar that ships with Windows 10+ and macOS (bsdtar) writes a zip when the name ends in .zip.
  // Git Bash puts GNU tar first on the PATH, which writes a tar whatever the name, so on Windows
  // the system's own is asked for by its full path.
  const tar = process.platform === 'win32' ? `${process.env.SystemRoot}\\System32\\tar.exe` : 'tar';
  // Each top-level item is named, not '.', so the zip holds manifest.json and not ./manifest.json.
  const items = readdirSync(stage).filter((name) => !name.endsWith('.map'));
  execFileSync(tar, ['-a', '-c', '-f', out, '-C', stage, ...items], { stdio: 'inherit' });
} finally {
  rmSync(stage, { recursive: true, force: true });
}
// A store refuses anything that is not really a zip, so check the first two bytes.
if (readFileSync(out).subarray(0, 2).toString() !== 'PK') throw new Error(`${out} is not a zip: this tar cannot write one`);
console.log(`${out}  ${(statSync(out).size / 1024).toFixed(0)} KB`);
