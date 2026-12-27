/**
 * Issue 77: draws the gallery's pages in a browser, for testGallery.spec.ts
 * and the specs that each draw a part (testGalleryPages1.spec.ts and on).
 */
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Page } from 'playwright';
import type test from 'tape';
import { prebuilt } from './prebuilt';

export const root = path.resolve(__dirname, '..', '..');
export const WIDTHS = [1920, 1280, 1024, 560, 390];
export const THEMES = ['light', 'dark'];
/** The built gallery about to be published; '': an ordinary test run. */
export const PUBLISH = process.env.PACIOLI_GALLERY_PUBLISH ?? '';

/**
 * The gallery's build in a fresh temporary folder (a test may change it):
 * ui r149 (brief 10 H3c), a copy of the one made for these sources
 * (ui/tests/prebuilt.ts); PACIOLI_PREBUILT=0 builds each time, as before.
 */
export function buildGallery(): string {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-gallery-'));
  fs.rmdirSync(out);
  return prebuilt('gallery', out);
}

/** The build the headless pass draws: the one to publish (a copy), or ours. */
function galleryToDraw(): string {
  if (!PUBLISH) return buildGallery();
  const from = path.resolve(root, PUBLISH);
  if (!fs.existsSync(path.join(from, 'index.html')))
    throw new Error(`PACIOLI_GALLERY_PUBLISH: no built gallery in ${from}`);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-gallery-'));
  fs.cpSync(from, out, { recursive: true });
  return out;
}

/**
 * `yarn gallery:preview` (ui/gallery/preview.mjs) on a build, on a free
 * port: its address (the first line it prints) and a stop.
 */
export async function startPreview(
  dir: string,
  extra: string[] = []
): Promise<{ base: string; stop: () => void }> {
  const child = spawn(
    process.execPath,
    [
      path.join(root, 'ui/gallery/preview.mjs'),
      '--dir',
      dir,
      '--port',
      '0',
      ...extra,
    ],
    { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] }
  );
  const base = await new Promise<string>((resolve, reject) => {
    let out = '';
    let err = '';
    child.stdout.on('data', (d: Buffer) => {
      out += String(d);
      const line = out.split('\n')[0];
      if (out.includes('\n')) resolve(line.replace(/\/$/, ''));
    });
    child.stderr.on('data', (d: Buffer) => (err += String(d)));
    child.on('exit', (code) =>
      reject(new Error(`preview exited ${String(code)}: ${err}`))
    );
  });
  return { base, stop: () => child.kill() };
}

export interface ManifestEntry {
  id: string;
  group: string;
  source: string;
  /** In the repository (#77 G2: a pattern's file is under ui/src). */
  path: string;
  states: { id: string; kind: string; focus: string | null; alone: boolean }[];
  missing: string[];
}

/**
 * Product/UX G1 review S3-2 (lead r114): a box inside the page that scrolls
 * or cuts its content sideways counts too (a dialog's body with a long
 * word), not only the page. A form control scrolling its own value is how
 * controls work, and text for screen readers only is clipped to 1 px on
 * purpose. Runs in the page (page.evaluate).
 *
 * #77 G2 (lead, DONE v1): two cuts the app makes on purpose are left out,
 * each as the element's own overflow only; the page's own sideways check
 * (its scrollWidth) still runs on that page:
 * - a name that gives way with an ellipsis (`truncate`: the bar's company,
 *   the account's name);
 * - a statement's own scroll frame, only with all three of role=region,
 *   tabindex and aria-label (it says it scrolls and is reached by keyboard).
 *   A frame missing any one is still a finding (pinned below).
 */
export function sidewaysBoxes(): string[] {
  return [...document.querySelectorAll<HTMLElement>('body *')]
    .filter((el) => {
      if (!el.getClientRects().length) return false;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return false;
      if (el.getBoundingClientRect().width <= 1) return false;
      // verifier r1 note 2: a cut with an ellipsis, and only one that cuts.
      const cs = getComputedStyle(el);
      if (cs.textOverflow === 'ellipsis' && cs.overflowX === 'hidden')
        return false;
      if (el.matches('.overflow-x-auto[role=region][tabindex][aria-label]'))
        return false;
      const ox = getComputedStyle(el).overflowX;
      return ox !== 'visible' && el.scrollWidth - el.clientWidth > 1;
    })
    .map(
      (el) =>
        `${el.tagName.toLowerCase()}.${[...el.classList]
          .slice(0, 2)
          .join('.')} ${el.scrollWidth - el.clientWidth}px`
    );
}

/**
 * #77 G2 (Product/UX S2 on v1): a money cell (`.num`, `.tnum`) never shows
 * more decimals than its currency has: 2 unless the nearest
 * `[data-currency]` says otherwise (VND 0, by Intl, as lib/money does),
 * read with the page language's decimal separator. In the page.
 */
function moneyDecimals(): string[] {
  const lang = document.documentElement.lang || 'en';
  const dec =
    new Intl.NumberFormat(lang)
      .formatToParts(1.5)
      .find((p) => p.type === 'decimal')?.value ?? '.';
  const sep = dec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const out: string[] = [];
  for (const el of document.querySelectorAll<HTMLElement>('.num, .tnum')) {
    if (!el.getClientRects().length) continue;
    const code = el.closest('[data-currency]')?.getAttribute('data-currency');
    let max = 2;
    if (code)
      try {
        max =
          new Intl.NumberFormat('en', {
            style: 'currency',
            currency: code,
          }).resolvedOptions().maximumFractionDigits ?? 2;
      } catch {
        max = 2;
      }
    for (const m of (el.textContent ?? '').matchAll(
      new RegExp(`\\d${sep}(\\d+)`, 'g')
    ))
      if (m[1].length > max)
        out.push(
          `${el.tagName.toLowerCase()} "${m[0]}" (${m[1].length} decimals, ${
            code ?? 'its currency'
          } has ${max})`
        );
  }
  return [...new Set(out)];
}

/** How much wider than the window the page is (0: none). In the page. */
export function pageWider(): number {
  const d = document.documentElement;
  return d.scrollWidth - d.clientWidth;
}

/**
 * Issue 77 (task vn11): on Linux, the pages are drawn with DejaVu Sans, the
 * widest of the usual fonts and what GitHub's runner has. Our farm's image
 * also has Noto Sans, which is narrower: pages passed there and then were too
 * wide on GitHub. Where DejaVu isn't installed, the host's own font is used.
 */
function wideFonts(dir: string): string {
  const file = path.join(dir, 'fonts.conf');
  const families = ['system-ui', 'sans-serif', 'sans']
    .map(
      (f) => `<match target="pattern">
  <test name="family"><string>${f}</string></test>
  <edit name="family" mode="prepend" binding="strong"><string>DejaVu Sans</string></edit>
</match>`
    )
    .join('\n');
  fs.writeFileSync(
    file,
    `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
${families}
<include ignore_missing="yes">/etc/fonts/fonts.conf</include>
</fontconfig>
`
  );
  return file;
}

/** A browser on the served gallery, and how to close all of it. */
export interface OpenGallery {
  browser: import('playwright').Browser;
  base: string;
  out: string;
  close: () => Promise<void>;
}

/** Opens the gallery in a browser; null when there is none (`t` has ended). */
export async function openGallery(t: test.Test): Promise<OpenGallery | null> {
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
  // Before a publish, a pass that can't run is a failure.
  const cantRun = () => {
    if (PUBLISH)
      t.fail(noChromium.replace('SKIP: no', 'Not to be published: no'));
    else t.skip(noChromium);
    t.end();
  };
  if (!linuxShell && (!chromiumPath || !fs.existsSync(chromiumPath))) {
    cantRun();
    return null;
  }
  const out = galleryToDraw();
  // Served as a reviewer serves it: `yarn gallery:preview` (lead r114).
  const preview = await startPreview(out);
  const base = preview.base;
  let browser: import('playwright').Browser;
  const fonts = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-fonts-'));
  try {
    browser = await chromium.launch({
      ...(linuxShell ? {} : { executablePath: chromiumPath }),
      ...(process.platform === 'linux'
        ? {
            env: { ...process.env, FONTCONFIG_FILE: wideFonts(fonts) } as never,
          }
        : {}),
    });
  } catch (err) {
    fs.rmSync(fonts, { recursive: true, force: true });
    preview.stop();
    fs.rmSync(out, { recursive: true, force: true });
    if (linuxShell && /Executable doesn't exist/i.test(String(err))) {
      cantRun();
      return null;
    }
    throw err;
  }
  const close = async () => {
    await browser.close();
    fs.rmSync(fonts, { recursive: true, force: true });
    preview.stop();
    fs.rmSync(out, { recursive: true, force: true });
  };
  return { browser, base, out, close };
}

/** What a page logs and asks for, from now on. */
export function watch(page: Page, base: string) {
  const errors: string[] = [];
  const requests: string[] = [];
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${page.url()}: ${m.text()}`);
  });
  page.on('request', (r) => {
    if (!r.url().startsWith(base)) requests.push(r.url());
  });
  return { errors, requests };
}

/** The gallery's own list of its pages. */
export const manifestOf = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { pacioliGallery: { manifest: unknown } })
        .pacioliGallery.manifest
  ) as Promise<ManifestEntry[]>;

/**
 * Drawing every page takes about 24 minutes on the test farm, so an ordinary
 * run does it in PARTS spec files (testGalleryPages1.spec.ts and on), side by
 * side. A suite in parts can't be faster than its longest file: with 12, none
 * takes much over 3 minutes. Before a publish testGallery.spec.ts draws them
 * all itself: it is the only spec the Pages workflow runs.
 */
export const PARTS = 12;

/**
 * Part `n` (1 to PARTS), in the manifest's order. A page takes as long as it
 * has states to draw (and all of them together), so the page with the most
 * goes first, each to the part with the least so far. A new page joins one by
 * itself.
 */
export function partOf(manifest: ManifestEntry[], n: number): ManifestEntry[] {
  const draws = (e: ManifestEntry) => e.states.length + 1;
  const parts = Array.from({ length: PARTS }, () => ({
    pages: new Set<ManifestEntry>(),
    draws: 0,
  }));
  // The sort is stable: pages with as many states stay in their order.
  for (const e of [...manifest].sort((a, b) => draws(b) - draws(a))) {
    const least = parts.reduce((a, b) => (b.draws < a.draws ? b : a));
    least.pages.add(e);
    least.draws += draws(e);
  }
  return manifest.filter((e) => parts[n - 1].pages.has(e));
}

/** One part, in a spec file of its own. */
export async function drawPart(t: test.Test, n: number) {
  const gallery = await openGallery(t);
  if (!gallery) return;
  try {
    const { browser, base } = gallery;
    const page = await browser.newPage({
      viewport: { width: 1280, height: 800 },
    });
    const { errors, requests } = watch(page, base);
    await page.goto(`${base}/`);
    await page.waitForSelector('[data-test=g-frame]');
    await drawPages(t, page, base, partOf(await manifestOf(page), n));
    t.deepEqual(errors, [], 'no console error, no page error');
    t.deepEqual(requests, [], 'nothing requested outside the gallery’s files');
  } finally {
    await gallery.close();
  }
  t.end();
}

/** Draws `manifest`'s pages in every state, width and theme, and checks them. */
export async function drawPages(
  t: test.Test,
  page: Page,
  base: string,
  manifest: ManifestEntry[]
) {
  const scroll: string[] = [];
  const shell: string[] = [];
  const aloneLinks: string[] = [];
  let focusStates = 0;
  for (const e of manifest)
    focusStates += e.states.filter((x) => x.focus).length;
  const focus: string[] = [];
  const codes: string[] = [];
  const money: string[] = [];
  let views = 0;
  const darkBg = new Set<string>();
  const lightBg = new Set<string>();
  // The frame as the review bar draws it: "1024 (sidebar open)" has
  // the sidebar band and a 768 px `content` box (lead r114); the
  // other widths are one load at 1280, resized.
  for (const entry of manifest)
    for (const scenario of ['all', ...entry.states.map((s) => s.id)])
      for (const frameWidth of [1280, 1024]) {
        const state = entry.states.find((s) => s.id === scenario);
        await page.setViewportSize({ width: frameWidth, height: 800 });
        await page.goto(
          `${base}/index.html?frame=1&page=${entry.id}&scenario=${scenario}&theme=light&width=${frameWidth}`
        );
        await page.waitForSelector('body[data-gallery-ready]');
        // Under All states, each focus state and each modal dialog
        // links "Show this state alone" to the review bar on it.
        if (scenario === 'all' && frameWidth === 1280)
          for (const st of entry.states.filter((x) => x.focus || x.alone)) {
            const link = await page.evaluate((id) => {
              const a = document.querySelector(
                `[data-g-state="${id}"] a[data-g-show-alone]`
              );
              return a
                ? `${a.getAttribute('href') ?? ''} ${
                    a.getAttribute('target') ?? ''
                  }`
                : 'none';
            }, st.id);
            const want = `./#page=${entry.id}&scenario=${st.id}&theme=light&width=1280 _top`;
            if (link !== want) aloneLinks.push(`${entry.id}/${st.id}: ${link}`);
          }
        // #77 G2 (Product/UX): an error state says what went wrong in
        // the person's words, never a code (VIEWER_NOT_ALLOWED).
        if (state?.kind === 'error' && frameWidth === 1280) {
          const code = await page.evaluate(
            () =>
              /\b[A-Z]{2,}(?:_[A-Z]+)+\b/.exec(document.body.innerText)?.[0] ??
              null
          );
          if (code) codes.push(`${entry.id}/${scenario}: ${code}`);
        }
        if (scenario !== 'all' && frameWidth === 1280)
          for (const m of await page.evaluate(moneyDecimals))
            money.push(`${entry.id}/${scenario}: ${m}`);
        if (state?.focus && frameWidth === 1280) {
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
          for (const width of WIDTHS.filter((w) =>
            frameWidth === 1024 ? w === 1024 : w !== 1024
          )) {
            await page.setViewportSize({ width, height: 800 });
            views++;
            const box = await page.evaluate(() => [
              Boolean(document.querySelector('[data-g-sidebar]')),
              Math.round(
                document
                  .querySelector('[data-g-content]')
                  ?.getBoundingClientRect().width ?? -1
              ),
              getComputedStyle(
                document.querySelector('[data-g-content]') ?? document.body
              ).getPropertyValue('container-name'),
              // G3 S10a: a Screen's own shell's `content` box.
              Math.round(
                document
                  .querySelector('[data-test=content]')
                  ?.getBoundingClientRect().width ?? -1
              ),
            ]);
            // G3 S10a: a Screen draws the app's own shell, so no band:
            // its real sidebar from 1024 px puts its content beside it.
            const screen = entry.group === 'Screens';
            const want = [
              width === 1024 && !screen,
              width === 1024 && !screen ? 768 : width,
              'content',
              screen ? (width >= 1024 ? width - 256 : width) : box[3],
            ];
            if (JSON.stringify(box) !== JSON.stringify(want))
              shell.push(
                `${entry.id}/${scenario} ${theme} ${width}: ${JSON.stringify(
                  box
                )}`
              );
            const over = await page.evaluate(pageWider);
            if (over > 0)
              scroll.push(
                `${entry.id}/${scenario} ${theme} ${width}: ${over}px wider`
              );
            // Product/UX G1 review S3-2 (lead r114): a box inside the page
            // that scrolls or cuts its content sideways counts too (a
            // dialog's body with a long word), not only the page. A form
            // control scrolling its own value is how controls work, and
            // text for screen readers only is clipped to 1 px on purpose.
            const boxes = await page.evaluate(sidewaysBoxes);
            for (const b of boxes)
              scroll.push(`${entry.id}/${scenario} ${theme} ${width}: ${b}`);
            // verifier-2 r84 note 1 (lead r117): a dialog is fixed, and its
            // header lets text overflow visibly, so neither check above
            // sees a word running out of it. Inside .ui-dialog, every text
            // run must end inside the window.
            const pastWindow = await page.evaluate(() => {
              const out: string[] = [];
              for (const d of document.querySelectorAll('.ui-dialog')) {
                const walk = document.createTreeWalker(d, NodeFilter.SHOW_TEXT);
                for (let n = walk.nextNode(); n; n = walk.nextNode()) {
                  if (!n.textContent?.trim()) continue;
                  const r = document.createRange();
                  r.selectNodeContents(n);
                  for (const rect of r.getClientRects())
                    if (rect.right > window.innerWidth + 1 || rect.left < -1)
                      out.push(
                        `${
                          (n.parentElement?.className ?? '').split(' ')[0]
                        } text to ${Math.round(rect.right)}px`
                      );
                }
              }
              return [...new Set(out)];
            });
            for (const b of pastWindow)
              scroll.push(`${entry.id}/${scenario} ${theme} ${width}: ${b}`);
          }
        }
      }
  const states = manifest.reduce((n, e) => n + e.states.length, 0);
  t.ok(manifest.length > 0, `${manifest.length} pages to draw`);
  t.equal(
    views,
    (states + manifest.length) * WIDTHS.length * THEMES.length,
    `${manifest.length} pages with ${states} states, and all states together: each drawn at every width, light and dark`
  );
  t.deepEqual(
    scroll,
    [],
    'no sideways scroll at any width, either theme: neither the page nor a box inside it'
  );
  t.deepEqual(focus, [], 'focus where each scenario says');
  t.deepEqual(
    codes,
    [],
    'every error state is in words, with no code (#77 G2, Product/UX)'
  );
  t.deepEqual(
    money,
    [],
    'no money cell shows more decimals than its currency has (#77 G2, Product/UX S2 on v1)'
  );
  t.deepEqual(
    aloneLinks,
    [],
    `under All states, each of the ${focusStates} focus states and each modal dialog links "Show this state alone" (lead r114, Product/UX G1 S3-4)`
  );
  t.deepEqual(
    shell,
    [],
    'every view’s page sits in a `content` container: 768 px beside the 256 px sidebar band at 1024 (sidebar open), the whole frame at the other widths; a Screen’s in its own shell, beside its real sidebar from 1024 px'
  );
  const [light] = [...lightBg];
  const [dark] = [...darkBg];
  t.ok(
    lightBg.size === 1 && darkBg.size === 1 && light !== dark,
    `the theme applies: light ${light}, dark ${dark}`
  );
}
