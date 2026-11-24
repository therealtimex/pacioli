/**
 * Static import trace for the headless server (`yarn server:trace:static`).
 *
 * Bundles server/index.ts and reports/index.ts with esbuild (write: false) and reads the
 * metafile: every project file reachable by static or dynamic import,
 * including lazy branches that only run in Electron. `.vue` files are not
 * followed (they are UI-only and not loadable by Node anyway). Fails if any
 * reachable project file imports 'electron' or if 'electron' is reached as a
 * package. Type-only imports are erased by esbuild and are not counted.
 *
 * Use --list to print every reachable file.
 */
/* eslint-disable */
import { build } from 'esbuild';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..'
);
const tsconfig = JSON.parse(
  fs.readFileSync(path.join(root, 'tsconfig.json'), 'utf8')
);
// tsconfig `paths` plus everything `baseUrl: "."` makes importable (e.g. 'fyo').
const aliases = [
  ...new Set([
    ...Object.keys(tsconfig.compilerOptions.paths).map((k) =>
      k.replace('/*', '')
    ),
    ...fs
      .readdirSync(root, { withFileTypes: true })
      .filter(
        (d) =>
          d.isDirectory() &&
          !d.name.startsWith('.') &&
          d.name !== 'node_modules'
      )
      .map((d) => d.name),
  ]),
];
const aliasRe = new RegExp(`^(${aliases.join('|')})(/|$)`);

const plugin = {
  name: 'pacioli-alias-and-vue',
  setup(b) {
    b.onResolve({ filter: /\.vue$/ }, (a) => ({
      path: a.path,
      external: true,
    }));
    b.onResolve({ filter: aliasRe }, async (a) => {
      if (a.pluginData?.aliased) return undefined;
      return b.resolve('./' + a.path, {
        resolveDir: root,
        kind: a.kind,
        pluginData: { aliased: true },
      });
    });
  },
};

const result = await build({
  // reports/index.ts too: route modules (agent tools) will import reports.
  entryPoints: [
    path.join(root, 'server/index.ts'),
    path.join(root, 'reports/index.ts'),
  ],
  outdir: path.join(root, 'dist-server-trace'),
  absWorkingDir: root,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
  metafile: true,
  logLevel: 'error',
  packages: 'external',
  plugins: [plugin],
});

const inputs = Object.keys(result.metafile.inputs).sort();
const packages = new Set();
for (const input of Object.values(result.metafile.inputs)) {
  for (const im of input.imports) {
    if (
      im.external &&
      !im.path.startsWith('.') &&
      !aliasRe.test(im.path) &&
      !im.path.endsWith('.vue')
    ) {
      packages.add(
        im.path.startsWith('@')
          ? im.path.split('/').slice(0, 2).join('/')
          : im.path.split('/')[0]
      );
    }
  }
}

const electronRe =
  /(from\s+['"]electron(\/[^'"]*)?['"])|(require\(\s*['"]electron(\/[^'"]*)?['"]\s*\))|(import\(\s*['"]electron(\/[^'"]*)?['"]\s*\))/;
const projectFiles = inputs.filter((f) => !f.includes('node_modules'));
const electronImporters = projectFiles.filter((f) =>
  electronRe.test(fs.readFileSync(path.join(root, f), 'utf8'))
);
const electronPackages = [...packages].filter(
  (p) =>
    p === 'electron' || p.startsWith('electron-') || p.startsWith('@electron/')
);

const dirs = {};
for (const f of projectFiles) {
  const d = f.split('/')[0];
  dirs[d] = (dirs[d] ?? 0) + 1;
}

if (process.argv.includes('--list')) {
  console.log(projectFiles.join('\n'));
}

console.log(
  JSON.stringify(
    {
      entries: ['server/index.ts', 'reports/index.ts'],
      reachableProjectFiles: projectFiles.length,
      dirs,
      packages: [...packages].sort(),
      electronPackages,
      electronImporters,
    },
    null,
    2
  )
);

if (electronPackages.length || electronImporters.length) {
  console.error('FAIL: electron reachable from the server entries');
  process.exit(1);
}

console.log(
  'OK: electron not reachable from server/index.ts or reports/index.ts (static + dynamic imports)'
);
