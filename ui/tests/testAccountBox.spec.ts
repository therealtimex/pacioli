/**
 * The box that opens from the account at the foot of the sidebar and of the
 * Menu panel. Both scroll, so their edge cuts off whatever is wider: with a
 * long name the box was, and the language, the theme and Sign out were partly
 * out of sight. The running app in Chromium, signed in under long names, in
 * every language, at the sidebar's widths and a phone's.
 *
 * Synthetic company in the run's temp folder only (shared rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { startServer } from 'server/app';
import test from 'tape';
import { LANGUAGES } from '../src/locales';
import { prebuilt } from './prebuilt';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const T = (id: string) => `[data-test=${id}]`;
const OWNER = 'main-approver-token-for-account-box-0123456789abcd';
const AGENT = 'main-agent-token-for-account-box-0123456789abcdef';
const NAMES = {
  'a long name': 'Katarzyna Magdalena Wisniewska-Kowalczykowska',
  'one long word': 'Rueckerstattungsbescheinigungsverfahrensdokumentation',
};
const SIZES = [
  [1280, 900],
  [1024, 700],
  [390, 664],
] as const;
const VARS = [
  'PACIOLI_APPROVER_TOKEN',
  'PACIOLI_AGENT_TOOL_TOKEN',
  'PACIOLI_UI_DIR',
] as const;

/** What sticks out: of the scrolling box around it, of the window, of itself. */
const cutOff = (page: Any): Promise<string[]> =>
  page.evaluate(() => {
    const isShown = (e: Element) => e.getClientRects().length > 0;
    const panel = [
      ...document.querySelectorAll('[data-test=account-panel]'),
    ].find(isShown);
    if (!panel) return ['no box is open'];
    let around = panel.parentElement!;
    while (getComputedStyle(around).overflowX === 'visible')
      around = around.parentElement!;
    const edge = around.getBoundingClientRect().left + around.clientWidth;
    const box = panel.getBoundingClientRect();
    const out: string[] = [];
    if (box.right > edge) out.push(`the box ends at ${box.right}, not ${edge}`);
    if (box.top < 0) out.push(`the box starts at ${box.top}`);
    for (const e of [...panel.querySelectorAll('*')].filter(isShown))
      if (e.getBoundingClientRect().right > box.right + 0.5)
        out.push(`${e.tagName} sticks out of the box`);
    for (const id of ['lang', 'signout'])
      if (!panel.querySelector(`[data-test=${id}]`)) out.push(`no ${id}`);
    return out;
  });

test('the account box is whole in the sidebar and in the Menu panel, with a long name', async (t) => {
  const pw = await import('playwright');
  let browser: Any;
  try {
    browser = await pw.chromium.launch();
  } catch (error) {
    // Only a browser that isn't installed is a skip.
    if (!/Executable doesn't exist/i.test(String(error))) throw error;
    t.skip('SKIP: no chromium on this host: the account box was not measured');
    return;
  }
  const saved = VARS.map((k) => [k, process.env[k]] as const);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-account-box-'));
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  process.env.PACIOLI_UI_DIR = path.join(dir, 'dist');
  prebuilt('ui', process.env.PACIOLI_UI_DIR);
  const running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'a', 'pacioli.books.db'),
    newCompany: { companyName: 'Synthetic Box Co', country: 'Vietnam' },
  });
  try {
    for (const [what, name] of Object.entries(NAMES)) {
      const context = await browser.newContext();
      const page = await context.newPage();
      const shown = (selector: string) =>
        page.locator(`${selector}:visible`).first();
      await page.goto(`${running.url}/#/signin`);
      await page.fill(T('token'), OWNER);
      await page.fill(T('name'), name);
      await page.click(`${T('signin')} button[type=submit]`);
      await page.waitForSelector(T('nav'));
      for (const { code } of LANGUAGES) {
        await page.evaluate(
          (l: string) => localStorage.setItem('pacioli.ui.lang', l),
          code
        );
        await page.reload();
        for (const [width, height] of SIZES) {
          await page.setViewportSize({ width, height });
          if (width < 1024) await shown(T('menu-button')).click();
          await shown(T('account-button')).click();
          await shown(T('account-panel')).waitFor();
          t.deepEqual(
            await cutOff(page),
            [],
            `${what}, ${code}, ${width} px: nothing is cut off`
          );
          await shown(T('account-button')).click();
        }
      }
      await context.close();
    }
  } finally {
    await browser.close();
    await running.close();
    for (const [k, v] of saved)
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
