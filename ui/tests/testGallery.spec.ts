/**
 * #77 (lead ui r96–r98, r102): the Pacioli design gallery, as built.
 *
 * - `yarn gallery:build` makes static files only: relative assets, no
 *   fetch or API call, no token-shaped string, no local path;
 * - the headless pass: every page and scenario in Chromium, at 1920, 1280,
 *   1024, 560 and 390, light and dark: no sideways scroll, no console
 *   error, focus where the scenario says;
 * - the review bar: the address keeps the page, scenario, theme and width,
 *   and the iframe is that wide.
 *
 * UI side only: it serves the built files itself (no Pacioli server, no
 * company, no token) and imports nothing from ui/src at run time.
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import http from 'http';
import type { AddressInfo } from 'net';
import os from 'os';
import path from 'path';
import test from 'tape';

const root = path.resolve(__dirname, '..', '..');
const WIDTHS = [1920, 1280, 1024, 560, 390];
const THEMES = ['light', 'dark'];

/** Builds the gallery into a fresh temporary folder. */
function buildGallery(): string {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-gallery-'));
  fs.rmdirSync(out);
  execFileSync(
    process.execPath,
    [path.join(root, 'ui/gallery/build.mjs'), '--out', out, '--quiet'],
    { cwd: root, stdio: 'pipe' }
  );
  return out;
}

function filesIn(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? filesIn(p) : [p];
  });
}

/** What may not be in a published file (lead r98), as "file: what". */
function publishProblems(name: string, text: string): string[] {
  const out: string[] = [];
  const add = (what: string) => out.push(`${name}: ${what}`);
  if (/\bfetch\s*\(/.test(text)) add('a fetch');
  if (/XMLHttpRequest|sendBeacon|new WebSocket|EventSource/.test(text))
    add('a network call');
  if (/["'`]\/api\//.test(text)) add('an /api/ address');
  if (/Bearer\s/.test(text)) add('an Authorization header');
  // Pacioli's tokens: 64 hex digits (32 random bytes), some with a prefix.
  if (/[0-9a-f]{32,}/i.test(text)) add('a token-shaped string');
  if (/\/Users\/|\/home\/|\/private\/|\/tmp\/|[A-Za-z]:\\\\/.test(text))
    add('a local path');
  return out;
}

test('gallery #77: one command builds static files; nothing in them calls a server, holds a token or names a local path; assets are relative', (t) => {
  const out = buildGallery();
  try {
    const files = filesIn(out).map((f) => path.relative(out, f));
    const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
    const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
    const problems = filesIn(out)
      .filter((f) => /\.(html|js|css)$/.test(f))
      .flatMap((f) =>
        publishProblems(path.relative(out, f), fs.readFileSync(f, 'utf8'))
      );
    t.ok(files.includes('index.html'), 'index.html');
    t.ok(
      files.some((f) => /^assets\/.*\.js$/.test(f)) &&
        files.some((f) => /^assets\/.*\.css$/.test(f)),
      `the script and styles under assets/ (${files.length} files)`
    );
    const files_ = refs.filter((r) => !r.startsWith('data:'));
    t.ok(
      files_.length >= 2 && files_.every((r) => r.startsWith('./')),
      `index.html refers to its files relatively only (works under /pacioli/): ${files_.join(
        ', '
      )}`
    );
    // The icon inline, so the browser never asks for /favicon.ico (a 404,
    // reported as a console error: seen on macmini-0xw7's Chromium).
    t.ok(
      /<link[^>]*rel="icon"[^>]*href="data:image\/svg\+xml,/.test(html),
      'the icon is inline (no /favicon.ico request)'
    );
    t.deepEqual(problems, [], 'no fetch, API, token or local path');
    // The check catches what it is for.
    t.deepEqual(
      publishProblems(
        'x.js',
        `fetch("/api/approvals",{headers:{Authorization:"Bearer ${'ab'.repeat(
          32
        )}"}});x="/Users/someone/books"`
      ).length,
      5,
      'a fetch, an /api/ address, a header, a token and a local path are each caught'
    );
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
  t.end();
});

interface ManifestEntry {
  id: string;
  source: string;
  states: { id: string; kind: string; focus: string | null; alone: boolean }[];
  missing: string[];
}

test('gallery #77: the headless pass, every page and scenario at 1920, 1280, 1024, 560 and 390, light and dark: no sideways scroll, no console error, focus where the scenario says; the review bar keeps the choice in the address', async (t) => {
  // A Chromium as the approve-flow smoke finds one (testApprovalUi, ui
  // #58): PACIOLI_CHROMIUM; else, on Linux, Playwright's headless shell;
  // else Playwright's own download. "SKIP:" first (lead r57).
  const envChromium = process.env.PACIOLI_CHROMIUM ?? '';
  const { chromium } = await import('playwright');
  const linuxShell =
    process.platform === 'linux' &&
    !(envChromium && fs.existsSync(envChromium));
  let chromiumPath = envChromium;
  if (!linuxShell && (!chromiumPath || !fs.existsSync(chromiumPath))) {
    try {
      chromiumPath = chromium.executablePath();
    } catch {
      chromiumPath = '';
    }
  }
  const noChromium = `SKIP: no Chromium on this host (PACIOLI_CHROMIUM unset or missing; Playwright's not downloaded): the gallery's headless pass did not run`;
  if (!linuxShell && (!chromiumPath || !fs.existsSync(chromiumPath))) {
    t.skip(noChromium);
    t.end();
    return;
  }
  const out = buildGallery();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const file = path.resolve(out, rel || 'index.html');
    if (!file.startsWith(out) || !fs.existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    const type =
      { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[
        path.extname(file)
      ] ?? 'application/octet-stream';
    res.writeHead(200, { 'content-type': type });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  let browser: import('playwright').Browser;
  try {
    browser = await chromium.launch(
      linuxShell ? {} : { executablePath: chromiumPath }
    );
  } catch (err) {
    server.close();
    fs.rmSync(out, { recursive: true, force: true });
    if (linuxShell && /Executable doesn't exist/i.test(String(err))) {
      t.skip(noChromium);
      t.end();
      return;
    }
    throw err;
  }
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 800 },
    });
    const errors: string[] = [];
    const requests: string[] = [];
    page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`${page.url()}: ${m.text()}`);
    });
    page.on('request', (r) => {
      if (!r.url().startsWith(base)) requests.push(r.url());
    });

    // The review bar, from an address.
    await page.goto(`${base}/#page=button&scenario=focus&theme=dark&width=390`);
    await page.waitForSelector('[data-test=g-frame]');
    const manifest = (await page.evaluate(
      () =>
        (window as unknown as { pacioliGallery: { manifest: unknown } })
          .pacioliGallery.manifest
    )) as ManifestEntry[];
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
        },
        ['dark', 'BUTTON'],
        '#page=input&scenario=all&theme=dark&width=1920',
      ],
      'the review bar reads page, scenario, theme and width from the address, draws the iframe that wide in that theme with the scenario’s focus (and links the same page on its own), and a new choice is written back (a new page starts on all states)'
    );

    // Every entry has its required states, or says why not.
    t.deepEqual(
      manifest.filter((e) => e.missing.length).map((e) => [e.id, e.missing]),
      [],
      `${manifest.length} pages: each shows default, focus, disabled, loading, error and long text, or says why it can't`
    );

    // The pass.
    const scroll: string[] = [];
    const focus: string[] = [];
    let views = 0;
    const darkBg = new Set<string>();
    const lightBg = new Set<string>();
    for (const entry of manifest)
      for (const scenario of ['all', ...entry.states.map((s) => s.id)]) {
        const state = entry.states.find((s) => s.id === scenario);
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.goto(
          `${base}/index.html?frame=1&page=${entry.id}&scenario=${scenario}&theme=light&width=1280`
        );
        await page.waitForSelector('body[data-gallery-ready]');
        if (state?.focus) {
          const ok = await page.evaluate((sel) => {
            const a = document.activeElement;
            return Boolean(a && a !== document.body && a.matches(sel));
          }, state.focus);
          if (!ok) focus.push(`${entry.id}/${scenario}: ${state.focus}`);
        }
        for (const theme of THEMES) {
          await page.evaluate(
            (th) => document.documentElement.setAttribute('data-theme', th),
            theme
          );
          (theme === 'dark' ? darkBg : lightBg).add(
            await page.evaluate(
              () => getComputedStyle(document.body).backgroundColor
            )
          );
          for (const width of WIDTHS) {
            await page.setViewportSize({ width, height: 800 });
            views++;
            const over = await page.evaluate(() => {
              const d = document.documentElement;
              return d.scrollWidth - d.clientWidth;
            });
            if (over > 0)
              scroll.push(
                `${entry.id}/${scenario} ${theme} ${width}: ${over}px wider`
              );
          }
        }
      }
    t.ok(views >= 15 * 2 * 2 * 5, `${views} views drawn`);
    t.deepEqual(scroll, [], 'no sideways scroll at any width, either theme');
    t.deepEqual(focus, [], 'focus where each scenario says');
    const [light] = [...lightBg];
    const [dark] = [...darkBg];
    t.ok(
      lightBg.size === 1 && darkBg.size === 1 && light !== dark,
      `the theme applies: light ${light}, dark ${dark}`
    );
    t.deepEqual(errors, [], 'no console error, no page error');
    t.deepEqual(requests, [], 'nothing requested outside the gallery’s files');
  } finally {
    await browser.close();
    server.close();
    fs.rmSync(out, { recursive: true, force: true });
  }
  t.end();
});
