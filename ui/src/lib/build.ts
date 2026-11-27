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
 */
import { reactive } from 'vue';

export const build = reactive({ newer: false });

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

function loadedAssets(): string[] {
  const out: string[] = [];
  document
    .querySelectorAll('script[type="module"][src]')
    .forEach((s) => out.push(s.getAttribute('src') ?? ''));
  document
    .querySelectorAll('link[rel="stylesheet"][href]')
    .forEach((l) => out.push(l.getAttribute('href') ?? ''));
  return out.filter(Boolean).sort();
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
    const res = await fetch('./', { cache: 'no-store' });
    if (res.ok && isNewerBuild(loadedAssets(), buildAssets(await res.text())))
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
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void checkBuild();
  });
  setInterval(() => {
    if (!document.hidden) void checkBuild();
  }, EVERY_MS);
}
