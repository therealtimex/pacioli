/**
 * The PDF viewer's frame page (ui/pdf-frame/), as the server gives it.
 *
 * The frame is sandboxed (an opaque origin), so every request of its own goes
 * out as another site's; a web address with its own password in front of
 * Pacioli refuses those, cookie or not. So it makes none: its script and its
 * style are written into its page, allowed by their sha256 in its CSP (no
 * 'unsafe-inline', no 'self'), and the page hands it pdf.js, which the frame
 * runs from blob: URLs only after checking both files against the sha256
 * written into its script here. `connect-src` is none (default-src 'none'):
 * whatever a PDF holds, the frame can send nothing out.
 *
 * Made from the files the server serves, again whenever one of them changes;
 * ui/tests/testApprovalUi.spec.ts works the hashes out on its own and fails
 * when they differ.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

/** pdf.js, as shipped: these two only (no sandbox, viewer, maps or fonts). */
export const PDFJS_FILES = ['pdf.min.mjs', 'pdf.worker.min.mjs'] as const;

const sha256 = (data: string | Buffer, enc: 'hex' | 'base64') =>
  crypto.createHash('sha256').update(data).digest(enc);

export interface FramePage {
  html: Buffer;
  /** CSP source expressions of the script and the style written in. */
  scripts: string[];
  styles: string[];
}

const STYLE_TAG = '<link rel="stylesheet" href="pdf-frame.css" />';
const SCRIPT_TAG = '<script src="pdf-frame.js" defer></script>';
const MARK = '/*PDFJS_SHA256*/ null';

function read(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** The page, or null without one. Its parts that are missing stay out. */
function make(dir: string): FramePage | null {
  let html = read(path.join(dir, 'pdf-frame.html'));
  if (html === null) return null;
  const css = read(path.join(dir, 'pdf-frame.css'));
  let js = read(path.join(dir, 'pdf-frame.js'));
  const scripts: string[] = [];
  const styles: string[] = [];
  if (css !== null && html.includes(STYLE_TAG)) {
    if (/<\/style/i.test(css)) throw new Error('pdf-frame.css ends its tag');
    html = html.replace(STYLE_TAG, () => `<style>${css}</style>`);
    styles.push(`'sha256-${sha256(css, 'base64')}'`);
  }
  if (js !== null && html.includes(SCRIPT_TAG)) {
    const sums: Record<string, string> = {};
    for (const [key, f] of [
      ['lib', PDFJS_FILES[0]],
      ['worker', PDFJS_FILES[1]],
    ] as const) {
      try {
        sums[key] = sha256(fs.readFileSync(path.join(dir, 'pdfjs', f)), 'hex');
      } catch {
        // Not shipped: the frame keeps null and runs nothing.
      }
    }
    if (sums.lib && sums.worker)
      js = js.replace(MARK, () => JSON.stringify(sums));
    if (/<\/script/i.test(js)) throw new Error('pdf-frame.js ends its tag');
    const inline = js;
    html = html
      .replace(SCRIPT_TAG, '')
      .replace('</body>', () => `<script>${inline}</script>\n  </body>`);
    scripts.push(`'sha256-${sha256(inline, 'base64')}'`);
  }
  return { html: Buffer.from(html), scripts, styles };
}

/**
 * The page as made last, by the five files' mtime and size: the same for
 * every company. A file replaced with the same size within one mtime step is
 * not seen until the next change or a restart; the files come with a build,
 * and a build changes their size or time. A wrong hash only makes the frame
 * refuse pdf.js (Save is offered), never run another.
 */
let kept: { key: string; page: FramePage | null } | null = null;

/** The frame's page from `dir` (ui/pdf-frame/), made again when a file moved. */
export function framePage(dir: string): FramePage | null {
  const files = [
    'pdf-frame.html',
    'pdf-frame.css',
    'pdf-frame.js',
    ...PDFJS_FILES.map((f) => path.join('pdfjs', f)),
  ];
  const key = [
    dir,
    ...files.map((f) => {
      try {
        const s = fs.statSync(path.join(dir, f));
        return `${s.mtimeMs}:${s.size}`;
      } catch {
        return '-';
      }
    }),
  ].join('|');
  if (kept?.key !== key) kept = { key, page: make(dir) };
  return kept.page;
}

/**
 * The frame page's CSP: nothing by URL, its own script and style by their
 * hashes, pdf.js from the blob: URLs it makes, pictures from blob: and data:.
 * No frame-ancestors, as Pacioli's own pages have none: RealTimeX may show
 * them in its window, and the frame checks pdf.js itself. (The approval
 * listener doesn't serve the frame: passkeyListener.ts HANDED_ON.)
 */
export function frameCsp(page: Pick<FramePage, 'scripts' | 'styles'>): string {
  return [
    "default-src 'none'",
    `script-src ${[...page.scripts, 'blob:'].join(' ')}`,
    'worker-src blob:',
    `style-src ${page.styles.length ? page.styles.join(' ') : "'none'"}`,
    'img-src blob: data:',
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}
