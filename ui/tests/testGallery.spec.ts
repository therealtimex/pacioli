/**
 * #77 (lead ui r96–r98, r102): the Pacioli design gallery, as built.
 *
 * - `yarn gallery:build` makes static files only: relative assets, no
 *   fetch or API call, no token-shaped string, no local path;
 * - the headless pass: every page and scenario in Chromium, at 1920, 1280,
 *   1024, 560 and 390, light and dark: no sideways scroll, no console
 *   error, focus where the scenario says. In an ordinary run
 *   testGalleryPages1 to 12.spec.ts do this, a twelfth of the views each
 *   (galleryPass.ts);
 * - the review bar: the address keeps the page, scenario, theme and width,
 *   and the iframe is that wide.
 *
 * Issue 77: PACIOLI_GALLERY_PUBLISH=<a built gallery> runs the headless
 * pass alone, every page in this file, on that build, and fails instead of skipping when there is no
 * browser: gallery-pages.yml's last check before it publishes the same
 * folder.
 *
 * UI side only: it serves the built files itself (no Pacioli server, no
 * company, no token) and imports nothing from ui/src at run time.
 */
import { execFileSync, spawnSync } from 'child_process';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import test from 'tape';
import {
  buildGallery,
  drawPages,
  manifestOf,
  openGallery,
  pageWider,
  PARTS,
  partOf,
  PUBLISH,
  root,
  sidewaysBoxes,
  startPreview,
  watch,
} from './galleryPass';
import { prebuilt } from './prebuilt';

function filesIn(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? filesIn(p) : [p];
  });
}

/**
 * G1b (lead r98): what may be published, the one list the Pages workflow
 * runs on the built folder before uploading it (ui/gallery/check.cjs).
 */
const checkPath = path.join(root, 'ui/gallery/check.cjs');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const check = require(checkPath) as {
  publishProblems: (name: string, text: string) => string[];
  fileRefs: (html: string) => string[];
  checkBuild: (dir: string) => string[];
  hostsIn: (text: string) => string[];
  HOSTS: string[];
};

/** Runs check.cjs as the workflow does: its exit code and its lines. */
function runCheck(dir: string): { code: number; out: string } {
  try {
    const out = execFileSync(process.execPath, [checkPath, dir], {
      cwd: root,
      stdio: 'pipe',
    }).toString();
    return { code: 0, out };
  } catch (e) {
    const err = e as { status: number; stderr: Buffer };
    return { code: err.status, out: err.stderr.toString() };
  }
}

test('gallery #77: one command builds static files; nothing in them calls a server, holds a token or names a local path; assets are relative', (t) => {
  const out = buildGallery();
  const bad = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-gallery-bad-'));
  try {
    const files = filesIn(out).map((f) => path.relative(out, f));
    const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
    const refs = check.fileRefs(html);
    t.ok(files.includes('index.html'), 'index.html');
    t.ok(
      files.some((f) => /^assets\/.*\.js$/.test(f)) &&
        files.some((f) => /^assets\/.*\.css$/.test(f)),
      `the script and styles under assets/ (${files.length} files)`
    );
    t.ok(
      refs.length >= 2 && refs.every((r) => r.startsWith('./')),
      `index.html refers to its files relatively only (works under /pacioli/): ${refs.join(
        ', '
      )}`
    );
    // The icon inline, so the browser never asks for /favicon.ico (a 404,
    // reported as a console error).
    t.ok(
      /<link[^>]*rel="icon"[^>]*href="data:image\/svg\+xml,/.test(html),
      'the icon is inline (no /favicon.ico request)'
    );
    t.deepEqual(
      check.checkBuild(out),
      [],
      'no fetch, API, token or local path (check.cjs, as the workflow runs it)'
    );
    const ok = runCheck(out);
    t.equal(ok.code, 0, `node ui/gallery/check.cjs <the build>: exit 0`);
    // The check catches what it is for.
    t.deepEqual(
      check
        .publishProblems(
          'x.js',
          `fetch("/api/approvals",{headers:{Authorization:"Bearer ${'ab'.repeat(
            32
          )}"}});x="/Users/someone/books"`
        )
        .map((p) => p.replace(/^x\.js: /, '')),
      [
        'a fetch',
        'an /api/ address',
        'an Authorization header',
        'a token-shaped string',
        'a local path',
      ],
      'a fetch, an /api/ address, a header, a token and a local path are each caught'
    );
    // Lead r117: no host but GitHub and SVG's namespace, no local address.
    t.deepEqual(
      [
        check.publishProblems(
          'x.js',
          'a="http://www.w3.org/2000/svg";b="https://github.com/therealtimex/pacioli";c=window.localStorage'
        ),
        check
          .publishProblems('x.js', 'a="https://example.com/x"')
          .map((p) => p.replace(/^x\.js: /, '')),
        check
          .publishProblems('x.js', 'a="ws://10.0.0.5:7430/"')
          .map((p) => p.replace(/^x\.js: /, '')),
        ...[
          'localhost:7430',
          '127.0.0.1',
          '0.0.0.0',
          '[::1]',
          'farm.local',
        ].map((a) =>
          check
            .publishProblems('x.js', `a="${a}"`)
            .map((p) => p.replace(/^x\.js: /, ''))
        ),
      ],
      [
        [],
        ['another host (example.com)'],
        ['another host (10.0.0.5)'],
        ['a local address'],
        ['a local address'],
        ['a local address'],
        ['a local address'],
        ['a local address'],
      ],
      'GitHub and www.w3.org pass; another host, a loopback, any-address or IPv6 loopback address and a .local name are each caught'
    );
    t.deepEqual(
      filesIn(out)
        .filter((f) => /\.(html|js|css)$/.test(f))
        .flatMap((f) => check.hostsIn(fs.readFileSync(f, 'utf8')))
        .filter((h, i, a) => a.indexOf(h) === i)
        .sort(),
      ['github.com', 'www.w3.org'],
      'the build names GitHub (the repository’s links) and www.w3.org (SVG) only'
    );
    // And on a built folder: an absolute asset, the icon gone and a fetch
    // added each stop the workflow before anything is uploaded.
    fs.cpSync(out, bad, { recursive: true });
    const index = path.join(bad, 'index.html');
    fs.writeFileSync(
      index,
      fs
        .readFileSync(index, 'utf8')
        .replace('src="./assets/', 'src="/assets/')
        .replace(/<link[^>]*rel="icon"[^>]*>/, '')
    );
    const js = filesIn(bad).find((f) => f.endsWith('.js')) as string;
    fs.appendFileSync(js, '\nfetch("x");');
    const found = check.checkBuild(bad).map((p) => p.replace(/ \(.*$/, ''));
    t.deepEqual(
      [
        found.some((p) =>
          /^index\.html: \/assets\/.* is not relative$/.test(p)
        ),
        found.includes('index.html: the icon is not inline'),
        found.some((p) => /^assets\/.*\.js: a fetch$/.test(p)),
      ],
      [true, true, true],
      `a broken build is refused: ${found.join('; ')}`
    );
    const no = runCheck(bad);
    t.deepEqual(
      [no.code, no.out.trim().split('\n').length],
      [1, found.length],
      'node ui/gallery/check.cjs <a broken build>: exit 1, one line per problem'
    );
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
    fs.rmSync(bad, { recursive: true, force: true });
  }
  t.end();
});

/** One request as sent (no URL clean-up of `..`): status, type, body. */
function request(
  base: string,
  pathname: string,
  method = 'GET'
): Promise<{ status: number; type: string; body: string }> {
  const { hostname, port } = new URL(base);
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: hostname, port, path: pathname, method },
      (res) => {
        let body = '';
        res.on('data', (d: Buffer) => (body += String(d)));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            type: String(res.headers['content-type'] ?? ''),
            body,
          })
        );
      }
    );
    req.on('error', reject);
    req.end();
  });
}

test('gallery #77 (lead r114, Product/UX S2-1): `yarn gallery:preview` serves the build to this computer only, its own files only; design.md says to use it', async (t) => {
  const out = buildGallery();
  // A link inside the build that leads out of it.
  fs.symlinkSync(path.join(root, 'package.json'), path.join(out, 'link.txt'));
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  const script = [...html.matchAll(/src="\.\/([^"]+\.js)"/g)].map(
    (m) => m[1]
  )[0];
  const preview = await startPreview(out);
  try {
    const home = await request(preview.base, '/');
    const index = await request(preview.base, '/index.html');
    const js = await request(preview.base, `/${script}`);
    const refused = await Promise.all(
      [
        '/../package.json',
        '/%2e%2e/package.json',
        '/assets/..%2f..%2fpackage.json',
        '/link.txt',
        '/nothing.html',
        // verifier-2 r84 note 3: a folder (the file check is load-bearing).
        '/assets',
        '/assets/',
      ].map(async (p) => `${p} ${(await request(preview.base, p)).status}`)
    );
    const post = await request(preview.base, '/', 'POST');
    t.ok(
      /^http:\/\/127\.0\.0\.1:\d+$/.test(preview.base),
      `on loopback only: ${preview.base}`
    );
    t.deepEqual(
      [
        home.status,
        /^text\/html/.test(home.type),
        home.body.includes('<div id="app">'),
        index.body === home.body,
        js.status,
        /^text\/javascript/.test(js.type),
      ],
      [200, true, true, true, 200, true],
      `serves the gallery page and its script (${script})`
    );
    t.deepEqual(
      refused,
      [
        '/../package.json 404',
        '/%2e%2e/package.json 404',
        '/assets/..%2f..%2fpackage.json 404',
        '/link.txt 404',
        '/nothing.html 404',
        '/assets 404',
        '/assets/ 404',
      ],
      'nothing outside the build, through .. or a link; no file that isn’t there; no folder'
    );
    t.equal(post.status, 405, 'read-only: a POST is refused');

    // verifier-2 r84 notes 3–4 (lead r117): the font's type; a file that
    // can't be read answers 500 and the server stays up (it used to stop
    // on the read stream's error).
    const font = filesIn(path.join(out, 'assets')).find((f) =>
      f.endsWith('.ttf')
    );
    const fontRes = font
      ? await request(preview.base, `/assets/${path.basename(font)}`, 'HEAD')
      : null;
    const locked = path.join(out, 'locked.txt');
    fs.writeFileSync(locked, 'x');
    fs.chmodSync(locked, 0o000);
    // As root (a container) the file stays readable: then it is served.
    let readable = true;
    try {
      fs.accessSync(locked, fs.constants.R_OK);
    } catch {
      readable = false;
    }
    const lockedGet = await request(preview.base, '/locked.txt');
    const lockedHead = await request(preview.base, '/locked.txt', 'HEAD');
    const after = await request(preview.base, '/');
    fs.chmodSync(locked, 0o600);
    t.deepEqual(
      [
        Boolean(font),
        fontRes?.status,
        fontRes?.type,
        lockedGet.status,
        lockedHead.status,
        after.status,
      ],
      [true, 200, 'font/ttf', readable ? 200 : 500, readable ? 200 : 500, 200],
      `the font as font/ttf; a file it can't read: ${
        readable ? '200 (readable here: run as root)' : '500'
      }, GET and HEAD, and the server still answers`
    );
  } finally {
    preview.stop();
    fs.rmSync(out, { recursive: true, force: true });
  }

  // Lead r117: under a base path, as GitHub Pages serves the gallery
  // (https://therealtimex.github.io/pacioli/): the page and its files
  // under /pacioli/ only.
  const built = buildGallery();
  const pages = await startPreview(built, ['--base', '/pacioli/']);
  try {
    const html2 = fs.readFileSync(path.join(built, 'index.html'), 'utf8');
    const script2 = [...html2.matchAll(/src="\.\/([^"]+\.js)"/g)].map(
      (m) => m[1]
    )[0];
    const at = async (p: string) => {
      const r = await request(pages.base, p);
      return `${p} ${r.status}`;
    };
    const bare = await new Promise<{ status: number; location: string }>(
      (resolve, reject) => {
        const { hostname, port } = new URL(pages.base);
        http
          .get({ host: hostname, port, path: '/pacioli' }, (res) => {
            res.resume();
            resolve({
              status: res.statusCode ?? 0,
              location: String(res.headers.location ?? ''),
            });
          })
          .on('error', reject);
      }
    );
    t.deepEqual(
      [
        /^http:\/\/127\.0\.0\.1:\d+\/pacioli$/.test(pages.base),
        await at('/pacioli/'),
        await at('/pacioli/index.html'),
        await at(`/pacioli/${script2}`),
        await at('/'),
        await at('/index.html'),
        await at(`/${script2}`),
        await at('/pacioli/../package.json'),
        await at('/pacioli/%2e%2e/package.json'),
        bare,
      ],
      [
        true,
        '/pacioli/ 200',
        '/pacioli/index.html 200',
        `/pacioli/${script2} 200`,
        '/ 404',
        '/index.html 404',
        `/${script2} 404`,
        '/pacioli/../package.json 404',
        '/pacioli/%2e%2e/package.json 404',
        { status: 301, location: '/pacioli/' },
      ],
      '--base /pacioli/: served there only, as Pages does (/pacioli redirects to /pacioli/); nothing outside the build'
    );
  } finally {
    pages.stop();
    fs.rmSync(built, { recursive: true, force: true });
  }
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-gallery-'));
  try {
    const run = spawnSync(
      process.execPath,
      [
        path.join(root, 'ui/gallery/preview.mjs'),
        '--dir',
        empty,
        '--port',
        '0',
      ],
      { encoding: 'utf8' }
    );
    t.deepEqual(
      [run.status, /run yarn gallery:build first/.test(run.stderr)],
      [2, true],
      'with no build it says to build first (exit 2)'
    );
  } finally {
    fs.rmSync(empty, { recursive: true, force: true });
  }
  const source = fs.readFileSync(
    path.join(root, 'ui/gallery/preview.mjs'),
    'utf8'
  );
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8')
  ) as { scripts: Record<string, string> };
  const design = fs.readFileSync(path.join(root, 'docs/design.md'), 'utf8');
  t.deepEqual(
    [
      pkg.scripts['gallery:preview'],
      /\.listen\(port, '127\.0\.0\.1'/.test(source),
      /^import .* from '(?!node:)/m.test(source),
      design.includes('yarn gallery:preview'),
      /from any folder/i.test(design),
    ],
    ['node ui/gallery/preview.mjs', true, false, true, false],
    'the script, loopback in the source, Node’s own modules only; design.md sends a reviewer to it, no longer to opening the file'
  );
  t.end();
});

test('gallery G3 S10c: the gallery build alone answers server calls from sample data (swaps.json: useApi only); the app build has the real client and none of the stand-in', (t) => {
  const ui = path.join(root, 'ui');
  const swaps = JSON.parse(
    fs.readFileSync(path.join(ui, 'gallery/swaps.json'), 'utf8')
  ) as Record<string, string>;
  t.deepEqual(
    swaps,
    { 'src/lib/useApi.ts': 'gallery/sampleApi.ts' },
    'swaps.json names one swap, useApi for the gallery’s sampleApi: a new one is a design decision (docs/design.md, Prototyping in the design gallery)'
  );
  const exportsOf = (file: string) =>
    [
      ...fs
        .readFileSync(path.join(ui, file), 'utf8')
        .matchAll(/^export (?:const|function|async function) (\w+)/gm),
    ].map((m) => m[1]);
  const real = exportsOf('src/lib/useApi.ts');
  const stand = exportsOf('gallery/sampleApi.ts');
  t.deepEqual(
    real.filter((n) => !stand.includes(n)),
    [],
    `sampleApi exports everything useApi does (${real.join(', ')})`
  );
  // Its imports: Vue and pure helpers, never the real client or a router.
  const sample = fs.readFileSync(path.join(ui, 'gallery/sampleApi.ts'), 'utf8');
  const imports = [...sample.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
  t.deepEqual(
    imports.filter(
      (i) =>
        ![
          'vue',
          '../src/lib/api',
          '../src/lib/asking',
          '../src/lib/cashiers',
          '../src/lib/credentials',
          '../src/lib/passkeyWords',
          '../src/lib/rulesRefused',
          '../src/lib/session',
          '../src/lib/tillWait',
        ].includes(i)
    ),
    [],
    `sampleApi imports Vue and pure helpers only (${[...new Set(imports)].join(
      ', '
    )})`
  );
  t.notOk(
    /\bfetch\s*\(|XMLHttpRequest|createApi\s*\(|\brouter\b/.test(sample),
    'sampleApi makes no request and moves no page'
  );
  // The app's build never reads it.
  for (const f of ['vite.config.mjs', 'build.mjs'])
    t.notOk(
      /swaps\.json|sampleApi|gallery/.test(
        fs.readFileSync(path.join(ui, f), 'utf8')
      ),
      `ui/${f} doesn't name the gallery or its swaps`
    );
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-ui-'));
  fs.rmdirSync(app);
  const built = prebuilt('ui', app);
  const js = filesIn(built)
    .filter((f) => f.endsWith('.js'))
    .map((f) => fs.readFileSync(f, 'utf8'))
    .join('\n');
  t.notOk(
    js.includes('GALLERY_NO_ANSWER'),
    'the app’s build holds none of the stand-in'
  );
  t.ok(
    /\bfetch\s*\(/.test(js),
    'the app’s build has the real client (its fetch)'
  );
  t.end();
});

test('gallery #77 G1b: the Pages workflow builds the gallery on master pushes that touch ui/, checks it, and publishes only its build, with Pages and id-token write only, no secret, on Linux', (t) => {
  const file = path.join(root, '.github/workflows/gallery-pages.yml');
  const yml = fs.readFileSync(file, 'utf8');
  // Comments aside, so a word in one can't satisfy a check.
  const code = yml
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .map((l) => l.replace(/\s+#.*$/, ''))
    .join('\n');
  const block = (key: string) =>
    (code.match(new RegExp(`^${key}:\\n((?:[ ]{2}.*\\n?)+)`, 'm'))?.[1] ?? '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
  t.deepEqual(
    block('permissions'),
    ['contents: read', 'pages: write', 'id-token: write'],
    'permissions: contents read, pages and id-token write, nothing else'
  );
  t.notOk(
    /permissions:/.test(code.split(/^jobs:/m)[1] ?? ''),
    'no job widens them'
  );
  const on = block('on');
  t.ok(
    on.includes('branches: [master]') && on.includes("- 'ui/**'"),
    `on pushes to master that touch ui/** (${on.join(' ')})`
  );
  t.notOk(/pull_request/.test(code), 'never from a pull request');
  t.notOk(/secrets\./.test(code), 'no secret');
  const runners = [...code.matchAll(/runs-on:\s*(\S+)/g)].map((m) => m[1]);
  t.ok(
    runners.length === 2 && runners.every((r) => /^ubuntu-/.test(r)),
    `Linux runners only: ${runners.join(', ')}`
  );
  t.equal(
    runners[0],
    'ubuntu-24.04',
    'the build on an Ubuntu that the repository’s Playwright has a browser for'
  );
  const uses = [...code.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
  t.deepEqual(
    uses,
    [
      'actions/checkout@v4',
      'actions/setup-node@v4',
      'actions/upload-pages-artifact@v3',
      'actions/deploy-pages@v4',
    ],
    "GitHub's own actions only, the official Pages ones to publish"
  );
  const runs = [...code.matchAll(/run:\s*(.+)/g)].map((m) => m[1].trim());
  t.deepEqual(
    runs,
    [
      'yarn install --frozen-lockfile',
      'yarn gallery:build',
      'node ui/gallery/check.cjs ui/gallery/dist',
      'sudo apt-get update && sudo apt-get install -y zsh',
      'yarn playwright install --with-deps chromium-headless-shell',
      'sh scripts/test.sh ui/tests/testGallery.spec.ts',
    ],
    'install, build, then both checks (the files, then every page in a browser), before the upload'
  );
  t.ok(
    /PACIOLI_GALLERY_PUBLISH: ui\/gallery\/dist\n\s+run: sh scripts\/test\.sh/.test(
      code
    ) && !/continue-on-error|\|\| true/.test(code),
    'the browser check reads the folder that is published, and its failure stops the job'
  );
  const uploaded = [...code.matchAll(/^\s+path:\s*(\S+)/gm)].map((m) => m[1]);
  t.deepEqual(
    uploaded,
    ['ui/gallery/dist'],
    'only the gallery build is uploaded'
  );
  t.ok(
    code.indexOf('check.cjs') < code.indexOf('upload-pages-artifact') &&
      code.indexOf('testGallery.spec.ts') <
        code.indexOf('upload-pages-artifact') &&
      /deploy:\n\s+needs: build/.test(code),
    'checked before the upload; deployed only after the build job'
  );
  t.end();
});

async function headlessPass(t: test.Test) {
  const gallery = await openGallery(t);
  if (!gallery) return;
  const { browser, base, out } = gallery;
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 800 },
    });
    const { errors, requests } = watch(page, base);

    // The review bar, from an address.
    await page.goto(`${base}/#page=button&scenario=focus&theme=dark&width=390`);
    await page.waitForSelector('[data-test=g-frame]');
    const manifest = await manifestOf(page);
    const bar = await page.evaluate(() => {
      const v = (s: string) =>
        (document.querySelector(`[data-test=${s}]`) as HTMLSelectElement).value;
      const f = document.querySelector('[data-test=g-frame]') as HTMLElement;
      return {
        page: v('g-page'),
        scenario: v('g-scenario'),
        theme: v('g-theme'),
        width: v('g-width'),
        frameWidth: f.getBoundingClientRect().width,
        src: f.getAttribute('src'),
        alone: document
          .querySelector('[data-test=g-alone]')
          ?.getAttribute('href'),
        title: document.title,
        context: [...document.querySelectorAll('[data-test=g-context] a')].map(
          (a) =>
            `${a.textContent?.trim() ?? ''} ${a.getAttribute('href') ?? ''}`
        ),
        source: `${
          document.querySelector('[data-test=g-source]')?.textContent?.trim() ??
          ''
        } ${
          document
            .querySelector('[data-test=g-source]')
            ?.getAttribute('href') ?? ''
        }`,
      };
    });
    // The frame draws in the address's theme (dark here), focused as the
    // scenario says (Button's focus state).
    const inner = page.frames().find((f) => f.url().includes('frame=1'));
    await inner?.waitForSelector('body[data-gallery-ready]');
    const frameState = await inner?.evaluate(() => [
      document.documentElement.getAttribute('data-theme'),
      document.activeElement?.tagName ?? '',
    ]);
    await page.selectOption('[data-test=g-page]', 'input');
    await page.selectOption('[data-test=g-width]', '1920');
    const hashAfter = await page.evaluate(() => window.location.hash);
    t.deepEqual(
      [bar, frameState, hashAfter],
      [
        {
          page: 'button',
          scenario: 'focus',
          theme: 'dark',
          width: '390',
          frameWidth: 390,
          src: './index.html?frame=1&page=button&scenario=focus&theme=dark&width=390',
          alone:
            './index.html?frame=1&page=button&scenario=focus&theme=dark&width=390',
          title: 'Button · Pacioli design gallery',
          // Product/UX G1 S3-5 (lead r114): a visitor's context.
          context: [
            'Repository https://github.com/therealtimex/pacioli',
            'How the gallery works https://github.com/therealtimex/pacioli/blob/master/docs/design.md#gallery',
            'Issue #77 https://github.com/therealtimex/pacioli/issues/77',
          ],
          source:
            'ui/src/components/ui/Button.vue https://github.com/therealtimex/pacioli/blob/master/ui/src/components/ui/Button.vue',
        },
        ['dark', 'BUTTON'],
        '#page=input&scenario=all&theme=dark&width=1920',
      ],
      'the review bar links the repository, design.md’s Gallery section, issue #77 and the component’s source on GitHub; it reads page, scenario, theme and width from the address, draws the iframe that wide in that theme with the scenario’s focus (and links the same page on its own), and a new choice is written back (a new page starts on all states)'
    );

    // Product/UX G1 S3-4 (lead r114): under All states a focus state
    // looks like Default (one page focuses one element). Its "Show this
    // state alone" opens the review bar on it, and the ring shows there.
    // The bar's own link says only what is true.
    await page.goto(`${base}/#page=button&scenario=all&theme=light&width=1280`);
    // (A new hash re-keys the iframe: wait for the new one.)
    await page.waitForFunction(() => {
      const f = document.querySelector<HTMLIFrameElement>(
        '[data-test=g-frame]'
      );
      return Boolean(
        f?.src.includes('page=button&scenario=all') &&
          f.contentDocument?.body?.hasAttribute('data-gallery-ready')
      );
    });
    const allFrame = page
      .frames()
      .find((f) => f.url().includes('frame=1&page=button&scenario=all'));
    await allFrame?.click('[data-g-state="focus"] a[data-g-show-alone]');
    await page.waitForFunction(() =>
      window.location.hash.includes('scenario=focus')
    );
    // The new iframe, not the old one still marked ready: the frame on
    // the focus state, drawn and focused (it marks itself ready after).
    await page.waitForFunction(() => {
      const f = document.querySelector<HTMLIFrameElement>(
        '[data-test=g-frame]'
      );
      return Boolean(
        f?.src.includes('frame=1&page=button&scenario=focus') &&
          f.contentDocument?.location.search.includes('scenario=focus') &&
          f.contentDocument.body?.hasAttribute('data-gallery-ready')
      );
    });
    const followed = await page.evaluate(() => {
      const doc = document.querySelector<HTMLIFrameElement>(
        '[data-test=g-frame]'
      )?.contentDocument;
      const a = doc?.activeElement;
      return {
        hash: window.location.hash,
        scenario: (
          document.querySelector('[data-test=g-scenario]') as HTMLSelectElement
        ).value,
        focused: a?.tagName ?? '',
        ring: Boolean(a?.matches(':focus-visible')),
        barLink: (
          document.querySelector('[data-test=g-alone]')?.parentElement
            ?.textContent ?? ''
        )
          .replace(/\s+/g, ' ')
          .trim(),
      };
    });
    t.deepEqual(
      followed,
      {
        hash: '#page=button&scenario=focus&theme=light&width=1280',
        scenario: 'focus',
        focused: 'BUTTON',
        ring: true,
        barLink:
          'Open this page on its own (in a new tab, without the review bar, as wide as your window)',
      },
      'All states → "Show this state alone" on Button’s focus state: the review bar on it, the button focused with its ring; the bar’s link claims nothing about rings'
    );

    // G3 S10a: Layout "One state, with the strip of states" puts strip=1 in
    // the address and the frame: one state, under a strip that links each
    // state (the address keeps strip=1) and marks the one shown. A Screen
    // is always shown so, and its bar has no Layout.
    await page.goto(`${base}/#page=button&scenario=all&theme=light&width=1280`);
    await page.waitForSelector('[data-test=g-layout]');
    await page.selectOption('[data-test=g-layout]', 'strip');
    await page.waitForFunction(() => {
      const f = document.querySelector<HTMLIFrameElement>(
        '[data-test=g-frame]'
      );
      return Boolean(
        f?.src.includes('strip=1') &&
          f.contentDocument?.location.search.includes('strip=1') &&
          f.contentDocument.body?.hasAttribute('data-gallery-ready')
      );
    });
    const stripped = await page.evaluate(() => {
      const doc = document.querySelector<HTMLIFrameElement>(
        '[data-test=g-frame]'
      )!.contentDocument!;
      const links = [
        ...doc.querySelectorAll<HTMLAnchorElement>('[data-g-states] a'),
      ];
      return {
        hash: window.location.hash,
        sections: [...doc.querySelectorAll('section[data-g-state]')].map((x) =>
          x.getAttribute('data-g-state')
        ),
        labels: doc.querySelectorAll('[data-gallery-frame] h2').length,
        links: links.length,
        first: `${links[0]?.getAttribute('href')} ${links[0]?.getAttribute(
          'target'
        )}`,
        current: links
          .filter((a) => a.getAttribute('aria-current') === 'true')
          .map((a) =>
            a.closest('[data-g-state]')?.getAttribute('data-g-state')
          ),
        nav: doc.querySelector('[data-g-states]')?.tagName ?? '',
      };
    });
    const buttonStates = manifest.find((e) => e.id === 'button')!.states;
    t.deepEqual(
      stripped,
      {
        hash: '#page=button&scenario=all&theme=light&width=1280&strip=1',
        sections: [buttonStates[0].id],
        labels: 0,
        links: buttonStates.length,
        first: `./#page=button&scenario=${buttonStates[0].id}&theme=light&width=1280&strip=1 _top`,
        current: [buttonStates[0].id],
        nav: 'NAV',
      },
      'Layout “One state, with the strip of states”: strip=1 in the address; the frame draws one state (the first under All states), with no label, under a nav that links every state (keeping strip=1) and marks the one shown'
    );
    const screens = manifest.filter((e) => e.group === 'Screens');
    if (screens.length) {
      await page.goto(
        `${base}/#page=${screens[0].id}&scenario=all&theme=light&width=1280`
      );
      await page.waitForFunction(() => {
        const f = document.querySelector<HTMLIFrameElement>(
          '[data-test=g-frame]'
        );
        return Boolean(
          f?.contentDocument?.body?.hasAttribute('data-gallery-ready')
        );
      });
      const screenView = await page.evaluate(() => {
        const doc = document.querySelector<HTMLIFrameElement>(
          '[data-test=g-frame]'
        )!.contentDocument!;
        return {
          layout: Boolean(document.querySelector('[data-test=g-layout]')),
          sections: doc.querySelectorAll('section[data-g-state]').length,
          strip: Boolean(doc.querySelector('[data-g-states]')),
          mains: doc.querySelectorAll('main').length,
        };
      });
      t.deepEqual(
        screenView,
        { layout: false, sections: 1, strip: true, mains: 1 },
        `a Screen (${screens[0].id}) is one state under the strip, its own main only, and its bar has no Layout`
      );
    }

    // Each source link leads to a file that is there, and design.md has
    // the Gallery heading the docs link's #gallery points at.
    t.deepEqual(
      [
        manifest
          .filter((e) => !fs.existsSync(path.join(root, e.path)))
          .map((e) => e.path),
        /^## Gallery$/m.test(
          fs.readFileSync(path.join(root, 'docs/design.md'), 'utf8')
        ),
      ],
      [[], true],
      'every page’s source file exists (its GitHub link resolves on master), and design.md has its Gallery heading'
    );

    // verifier-2 r79 suggestion 2: junk in the address falls back (the
    // first page, all states, light, 1280), as design.md says; never a
    // 7 px frame.
    await page.setViewportSize({ width: 1920, height: 900 });
    await page.goto(`${base}/#page=nope&scenario=zzz&theme=sepia&width=7`);
    await page.reload();
    await page.waitForSelector('[data-test=g-frame]');
    const junk = await page.evaluate(() => {
      const v = (s: string) =>
        (document.querySelector(`[data-test=${s}]`) as HTMLSelectElement).value;
      return {
        page: v('g-page'),
        scenario: v('g-scenario'),
        theme: v('g-theme'),
        width: v('g-width'),
        frameWidth: (
          document.querySelector('[data-test=g-frame]') as HTMLElement
        ).getBoundingClientRect().width,
      };
    });
    t.deepEqual(
      junk,
      {
        page: manifest[0].id,
        scenario: 'all',
        theme: 'light',
        width: '1280',
        frameWidth: 1280,
      },
      `junk in the address (a page, scenario, theme and width that don't exist) falls back: ${manifest[0].id}, all states, light, 1280`
    );

    // Lead r117 (Product/UX S4-6): the frame takes the height the bar
    // leaves, so the page itself doesn't scroll (Product/UX measured the
    // bar at 297 px at 1440 and 549 px at 390). Below 16rem left, the
    // frame stays 16rem and the page scrolls instead.
    // ui r151 (verifier-2 r109 S4): the heights at 390 come from the bar's
    // own height there (how far it wraps), not a fixed 844 that fits only
    // while the longest page title is short enough.
    const measure = async (w: number, h: number) => {
      await page.setViewportSize({ width: w, height: h });
      await page.goto(`${base}/#page=${manifest[0].id}&width=390`);
      await page.reload();
      await page.waitForSelector('[data-test=g-frame]');
      return page.evaluate(() => {
        const bar = document
          .querySelector('[data-test=review-bar]')!
          .getBoundingClientRect();
        const f = document
          .querySelector('[data-test=g-frame]')!
          .getBoundingClientRect();
        const room = window.innerHeight - bar.height;
        return {
          bar: Math.ceil(bar.height),
          pageScrolls:
            document.documentElement.scrollHeight > window.innerHeight,
          frameToBottom:
            room >= 256
              ? Math.abs(f.bottom - window.innerHeight) <= 1
              : Math.abs(f.height - 256) <= 1,
          frameTall: f.height >= 255,
          fits: room >= 256,
        };
      });
    };
    const narrowBar = (await measure(390, 2000)).bar;
    const heights: unknown[] = [];
    for (const [w, h] of [
      [1440, 900],
      [390, narrowBar + 300],
      [390, narrowBar + 100],
    ]) {
      const { bar, ...rest } = await measure(w, h);
      // The bar at 390 wraps the same at any height.
      heights.push(w === 390 ? { ...rest, sameBar: bar === narrowBar } : rest);
    }
    t.deepEqual(
      heights,
      [
        {
          pageScrolls: false,
          frameToBottom: true,
          frameTall: true,
          fits: true,
        },
        {
          pageScrolls: false,
          frameToBottom: true,
          frameTall: true,
          fits: true,
          sameBar: true,
        },
        {
          pageScrolls: true,
          frameToBottom: true,
          frameTall: true,
          fits: false,
          sameBar: true,
        },
      ],
      `the frame takes the height the bar leaves (1440 × 900, and 390 with 300 px under its ${narrowBar} px bar: the page doesn’t scroll, the frame reaches the window’s bottom); with under 16rem left (100 px under the bar) the frame stays 16rem and the page scrolls`
    );
    await page.setViewportSize({ width: 1920, height: 900 });

    // Every entry has its required states, or says why not.
    t.deepEqual(
      manifest.filter((e) => e.missing.length).map((e) => [e.id, e.missing]),
      [],
      `${manifest.length} pages: each shows default, focus, disabled, loading, error and long text, or says why it can't`
    );

    // Before a publish this is the only spec that runs: it draws every page.
    // In an ordinary run the part specs do, each page in one of them.
    if (PUBLISH) await drawPages(t, page, base, manifest);
    const parts = Array.from({ length: PARTS }, (_, i) =>
      partOf(manifest, i + 1).map((e) => e.id)
    );
    t.deepEqual(
      parts.flat().sort(),
      manifest.map((e) => e.id).sort(),
      `the ${PARTS} parts draw each of the ${manifest.length} pages once`
    );
    // The longest part sets how long a suite in parts takes at least.
    const draws = Array.from({ length: PARTS }, (_, i) =>
      partOf(manifest, i + 1).reduce((sum, e) => sum + e.states.length + 1, 0)
    );
    t.ok(
      Math.max(...draws) <= Math.min(...draws) * 1.1,
      `no part has much more to draw than another: ${draws.join(', ')}`
    );
    // The app's `@container content` rules apply in the frame (lead r114,
    // Product/UX G1 S3-3): a table on the ledger's rule (styles.css,
    // cards under 52 rem of content) is cards at "1024 (sidebar open)",
    // as in the app, and a table at 1280 (the sidebar hidden).
    const drawn: string[] = [];
    for (const width of [1024, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(
        `${base}/index.html?frame=1&page=card&scenario=all&theme=light&width=${width}`
      );
      await page.waitForSelector('body[data-gallery-ready]');
      drawn.push(
        await page.evaluate((w) => {
          const main = document.querySelector('[data-gallery-frame]');
          const tbl = document.createElement('table');
          tbl.className = 'tbl-cards-content';
          tbl.innerHTML =
            '<thead><tr><th>Account</th><th>Debit</th></tr></thead><tbody><tr><td>Cash</td><td>10.00</td></tr></tbody>';
          main?.append(tbl);
          const thead = tbl.querySelector('thead') as HTMLElement;
          return `${w}: ${
            getComputedStyle(thead).position === 'absolute' ? 'cards' : 'table'
          }`;
        }, width)
      );
    }
    t.deepEqual(
      drawn,
      ['1024: cards', '1280: table'],
      'the content rules apply in the frame: cards at 1024 (sidebar open), a table at 1280'
    );
    // Lead (DONE v1): the two exemptions are narrow. A statement frame
    // missing any one of role=region, tabindex and aria-label is still a
    // finding; a truncating name is left out as a box, but a page it makes
    // wider still is.
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(
      `${base}/index.html?frame=1&page=card&scenario=default&theme=light&width=390`
    );
    await page.waitForSelector('body[data-gallery-ready]');
    const pinned = await page.evaluate(() => {
      const main = document.querySelector('[data-gallery-frame]')!;
      const frame = (id: string, attrs: Record<string, string>) => {
        const d = document.createElement('div');
        d.className = 'overflow-x-auto';
        d.id = id;
        for (const [k, v] of Object.entries(attrs)) d.setAttribute(k, v);
        d.innerHTML = '<div style="width: 2000px">wide statement</div>';
        main.append(d);
      };
      const all = { role: 'region', tabindex: '0', 'aria-label': 'Statement' };
      frame('g-pin-all', all);
      frame('g-pin-no-role', { tabindex: '0', 'aria-label': 'Statement' });
      frame('g-pin-no-tab', { role: 'region', 'aria-label': 'Statement' });
      frame('g-pin-no-label', { role: 'region', tabindex: '0' });
      return null;
    });
    const framesFlagged = (await page.evaluate(sidewaysBoxes)).length;
    const cleanPage = await page.evaluate(pageWider);
    await page.evaluate(() => {
      for (const el of document.querySelectorAll('[id^=g-pin-]')) el.remove();
      const s = document.createElement('span');
      s.className = 'truncate';
      s.style.display = 'block';
      s.style.width = '1600px';
      s.textContent = 'A name that gives way '.repeat(40);
      document.querySelector('[data-gallery-frame]')!.append(s);
    });
    const truncBoxes = await page.evaluate(sidewaysBoxes);
    const truncPage = await page.evaluate(pageWider);
    t.deepEqual(
      [pinned, framesFlagged, cleanPage, truncBoxes, truncPage > 0],
      [null, 3, 0, [], true],
      'a statement frame missing role=region, tabindex or aria-label is still flagged (3 of 4; the one with all three is not); a truncating name is no box finding, but a page it makes wider still is'
    );
    // Lead r117: as GitHub Pages serves it, under /pacioli/ (preview.mjs
    // --base): the bar, the frame and every file load from there; the
    // links that leave the gallery are absolute (GitHub); the ones that
    // stay resolve under /pacioli/.
    const pagesSrv = await startPreview(out, ['--base', '/pacioli/']);
    try {
      const pb = pagesSrv.base;
      const pp = await browser.newPage({
        viewport: { width: 1280, height: 800 },
      });
      const pErrors: string[] = [];
      const pRequests: string[] = [];
      const pFailed: string[] = [];
      pp.on('pageerror', (e) => pErrors.push(e.message));
      pp.on('console', (m) => {
        if (m.type() === 'error') pErrors.push(m.text());
      });
      pp.on('request', (r) => {
        if (!r.url().startsWith(`${pb}/`)) pRequests.push(r.url());
      });
      pp.on('response', (r) => {
        if (r.status() >= 400) pFailed.push(`${r.status()} ${r.url()}`);
      });
      await pp.goto(`${pb}/#page=dialog&scenario=long&theme=dark&width=390`);
      await pp.waitForFunction(() => {
        const f = document.querySelector(
          '[data-test=g-frame]'
        ) as HTMLIFrameElement | null;
        return Boolean(f?.contentDocument?.querySelector('.ui-dialog'));
      });
      const seen = await pp.evaluate(() => {
        const f = document.querySelector(
          '[data-test=g-frame]'
        ) as HTMLIFrameElement;
        const hrefs = (sel: string) =>
          [...document.querySelectorAll<HTMLAnchorElement>(sel)].map(
            (a) => a.href
          );
        return {
          frame: f.contentWindow!.location.pathname,
          leaving: [
            ...hrefs('[data-test=g-context] a'),
            ...hrefs('[data-test=g-source]'),
          ],
          alone: hrefs('[data-test=g-alone]'),
          raw: [
            ...document.querySelectorAll<HTMLAnchorElement>(
              '[data-test=g-context] a, [data-test=g-source]'
            ),
          ].map((a) => a.getAttribute('href') ?? ''),
        };
      });
      t.deepEqual(
        [
          seen.frame,
          seen.leaving.length,
          seen.raw.every((h) =>
            h.startsWith('https://github.com/therealtimex/pacioli')
          ),
          seen.alone.every((h) => h.startsWith(`${pb}/index.html?frame=1&`)),
          pFailed,
          pRequests,
          pErrors,
        ],
        ['/pacioli/index.html', 4, true, true, [], [], []],
        `under /pacioli/ (${pb}): the frame loads from there; the context and source links are absolute GitHub addresses; “Open this page on its own” stays under /pacioli/; no failed request, nothing from elsewhere, no console error`
      );
      await pp.close();
    } finally {
      pagesSrv.stop();
    }

    t.deepEqual(errors, [], 'no console error, no page error');
    t.deepEqual(requests, [], 'nothing requested outside the gallery’s files');
  } finally {
    await gallery.close();
  }
  t.end();
}

test('gallery #77: each part of the pages has its spec file', (t) => {
  const files = fs
    .readdirSync(__dirname)
    .filter((f) => /^testGalleryPages.*\.spec\.ts$/.test(f))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  t.deepEqual(
    files.map((f) => [
      f,
      /drawPart\(t, (\d+)\)/.exec(
        fs.readFileSync(path.join(__dirname, f), 'utf8')
      )?.[1],
    ]),
    Array.from({ length: PARTS }, (_, i) => [
      `testGalleryPages${i + 1}.spec.ts`,
      String(i + 1),
    ]),
    `testGalleryPages1 to ${PARTS}, each drawing its own part`
  );
  t.end();
});

(PUBLISH ? test.only : test)(
  'gallery #77: the headless pass, every page and scenario at 1920, 1280, 1024, 560 and 390, light and dark: no sideways scroll, no console error, focus where the scenario says; the review bar keeps the choice in the address',
  headlessPass
);
