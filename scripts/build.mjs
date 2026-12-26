// Keep production files at the same relative URLs as the previous PWA.
import { cp, mkdir, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const dist = new URL('dist/', root);
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
const compiler = fileURLToPath(new URL('node_modules/typescript/bin/tsc', root));
for (const project of ['tsconfig.json', 'tsconfig.sw.json']) {
  execFileSync(process.execPath, [compiler, '-p', project], {
    cwd: fileURLToPath(root), stdio: 'inherit',
  });
}
for (const path of ['index.html', 'styles.css', 'manifest.webmanifest', 'assets', '.nojekyll']) {
  await cp(new URL(path, root), new URL(path, dist), { recursive: true });
}
