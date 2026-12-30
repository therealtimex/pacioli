/**
 * Pacioli approval UI: notice that the server now serves a newer UI build.
 *
 * The page is a single-page app, so a tab opened before the app was rebuilt
 * keeps running the old bundle. The server serves index.html with
 * `cache-control: no-store`, and Vite names the entry script and stylesheet
 * by content hash, so those names are the build's id: when the served
 * index.html names other files than the ones this tab loaded, a new build is
 * on the server. No token is involved (index.html carries none), and no new
 * API field is needed.
 *
 * Lead r85 (verifier-2's r70 note 1): the tab's side is what its own
 * index.html named, read once at start (watchBuild, before the app mounts),
 * never the document as it is later: a page loaded lazily (the till's
 * pages) adds its own stylesheet, which is the same build, not a new one.
 */
import { reactive } from 'vue';
import { fromAddressInFront, PAGE_CREDENTIALS } from './api';

export const build = reactive({ newer: false });

/** Set by Vite at build time (ui/vite.config.mjs): package.json pacioliVersion. */
declare const __PACIOLI_VERSION__: string | undefined;

/**
 * Issue 247: the Pacioli version this tab runs, as built ('' when not
 * known: code run without Vite, as in a spec). No server read.
 */
export function appVersion(): string {
  return typeof __PACIOLI_VERSION__ === 'string' ? __PACIOLI_VERSION__ : '';
}

/** Issue 247: load the newer build (Settings' Reload to update). */
export function reloadPage(): void {
  window.location.reload();
}

/** The build's assets an HTML page names: module scripts and stylesheets, sorted. */
export function buildAssets(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<(script|link)\b([^>]*)>/gi)) {
    const tag = m[1].toLowerCase();
    const attrs = m[2];
    const attr = (name: string) =>
      new RegExp(
        `(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`,
        'i'
      )
        .exec(attrs)
        ?.slice(2)
        .find((v) => v !== undefined) ?? null;
    if (tag === 'script' && attr('type') === 'module' && attr('src'))
      out.push(attr('src')!);
    if (
      tag === 'link' &&
      (attr('rel') ?? '').toLowerCase() === 'stylesheet' &&
      attr('href')
    )
      out.push(attr('href')!);
  }
  return out.sort();
}

/**
 * Whether the served page is a different build from the loaded one. Unknown
 * (no assets named on either side, e.g. the "not built" page) is not newer.
 */
export function isNewerBuild(loaded: string[], served: string[]): boolean {
  if (!loaded.length || !served.length) return false;
  return loaded.join('\n') !== served.join('\n');
}

type AssetDocument = Pick<Document, 'querySelectorAll'>;

/** The module scripts and stylesheets a document has now, sorted. */
export function pageAssets(doc: AssetDocument): string[] {
  const out: string[] = [];
  doc
    .querySelectorAll('script[type="module"][src]')
    .forEach((s) => out.push(s.getAttribute('src') ?? ''));
  doc
    .querySelectorAll('link[rel="stylesheet"][href]')
    .forEach((l) => out.push(l.getAttribute('href') ?? ''));
  return out.filter(Boolean).sort();
}

/** What this tab's index.html named: read once, at start. */
let started: string[] | null = null;

/**
 * The build this tab runs: the first call reads the document (at start,
 * only index.html's own tags are there); later calls give the same list.
 */
export function rememberBuild(doc: AssetDocument = document): string[] {
  started ??= pageAssets(doc);
  return started;
}

const MIN_GAP_MS = 15_000;
const EVERY_MS = 60_000;
let last = 0;
let running = false;

/** Fetch index.html and compare; at most once every 15 s unless forced. */
export async function checkBuild(force = false): Promise<boolean> {
  if (build.newer) return true;
  const now = Date.now();
  if (running || (!force && now - last < MIN_GAP_MS)) return build.newer;
  running = true;
  last = now;
  try {
    const res = await fetch('./', {
      cache: 'no-store',
      credentials: PAGE_CREDENTIALS,
    });
    // A page of the web address in front of Pacioli (its sign-in) is no
    // newer build: only Pacioli's own index.html is compared.
    if (
      res.ok &&
      !fromAddressInFront(res, {}) &&
      isNewerBuild(rememberBuild(), buildAssets(await res.text()))
    )
      build.newer = true;
  } catch {
    /* the server is restarting or unreachable: ask again later */
  } finally {
    running = false;
  }
  return build.newer;
}

/**
 * Check when the tab comes back into view, every minute while it is visible,
 * and (wired in main.ts) on each navigation and each posting poll.
 */
export function watchBuild() {
  // Before the app mounts and any page loads its own stylesheet.
  rememberBuild();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void checkBuild();
  });
  setInterval(() => {
    if (!document.hidden) void checkBuild();
  }, EVERY_MS);
}
