#!/usr/bin/env node
/**
 * Browser check of the approval UI against a running Pacioli server with a
 * SYNTHETIC company (shared rule 9: never RTA's company, never port 8090).
 * Takes screenshots at desktop, Local App panel and phone widths.
 *
 *   node ui/scripts/browser-check.mjs --base-url http://127.0.0.1:7460 \
 *        --token-file <data dir>/approver.token --out <dir> \
 *        [--approve APB-0001] [--reject APB-0002] [--name "Demo Approver"]
 *        [--delegate pacioli-lead --authority "<on whose authority>"]
 *                              (decide as a Delegate instead of the Human)
 *        [--views]            (also the read-only views, /api/view/…)
 *        [--submit-with <agent token file> | open]
 *                              (after approving, call submit_batch as the
 *                               agent while the batch page stays open, and
 *                               record whether "Posted" advances by itself)
 *        [--chromium <path>]   (or PACIOLI_CHROMIUM; when Playwright's own
 *                               browser build is not installed)
 *        [--theme light|dark]  (the device's colour scheme; default: the
 *                               browser's, light)
 *        [--keyboard APB-0002] (decide this batch with the keyboard only:
 *                               Tab to the reason, Approve, Esc must not
 *                               close the confirmation, Tab to Confirm)
 *        [--doc SalesInvoice/SINV-1001,...]
 *                              (also open these documents: settlements)
 *        [--swap-build <the server's PACIOLI_UI_DIR>]
 *                              (a new build appears on the server while a
 *                               tab is open: the tab must offer a reload.
 *                               It copies the entry script under a new hashed
 *                               name and points index.html at it; nothing is
 *                               deleted. Use a scratch copy of ui/dist.)
 *
 * Steps: sign-in screen; a wrong token refused; sign in; the list; every
 * batch and approval in the list opened (documents expanded); then, when
 * asked, reject one batch and approve another through the confirm step, and
 * screenshot the recorded decision. Prints a JSON report.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const base = String(arg('base-url', 'http://127.0.0.1:7460')).replace(
  /\/+$/,
  ''
);
if (/:8090\b/.test(base))
  throw new Error('port 8090 is RTA’s company; use a synthetic one');
const token = fs.readFileSync(arg('token-file', ''), 'utf8').trim();
const out = path.resolve(arg('out', 'ui-screenshots'));
const name = arg('name', 'Demo Approver');
const toApprove = arg('approve');
const toReject = arg('reject');
const delegate = arg('delegate');
const submitWith = arg('submit-with');
const docs = String(arg('doc', '')).split(',').filter(Boolean);
const swapBuild = arg('swap-build');
const theme = arg('theme');
const keyboard = arg('keyboard');
const authority = arg(
  'authority',
  "the Human's standing delegation (browser check)"
);
fs.mkdirSync(out, { recursive: true });

const report = { base, shots: [], checks: {}, consoleErrors: [] };
// Console errors (a CSP violation shows up here) on every page opened.
const watch = (page) => {
  page.on(
    'console',
    (m) => m.type() === 'error' && report.consoleErrors.push(m.text())
  );
  page.on('pageerror', (e) => report.consoleErrors.push(String(e)));
  return page;
};
const executablePath = arg('chromium', process.env.PACIOLI_CHROMIUM);
const browser = await chromium.launch(executablePath ? { executablePath } : {});
// Spike 07: the device's light or dark preference, which the page follows.
const scheme = theme ? { colorScheme: theme } : {};
const shot = async (page, file) => {
  const p = path.join(out, file);
  await page.screenshot({ path: p, fullPage: true });
  report.shots.push(p);
};

async function signedInPage(width, height) {
  const context = await browser.newContext({
    viewport: { width, height },
    ...scheme,
  });
  const page = watch(await context.newPage());
  await page.goto(`${base}/`);
  await page.fill('[data-test=token]', token);
  await page.fill('[data-test=name]', name);
  await page.click('button[type=submit]');
  await page.waitForSelector('[data-test=nav]');
  await page.goto(`${base}/#/approvals`);
  // Task 70: the inbox's tabs (Waiting for you, Decided).
  await page.waitForSelector('[data-test=tabs]');
  return page;
}

// 1. Sign-in, a wrong token refused, nothing sensitive before sign-in.
{
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    ...scheme,
  });
  const page = watch(await context.newPage());
  await page.goto(`${base}/#/a/APB-0001`);
  await page.waitForSelector('[data-test=signin]');
  report.checks.redirectedToSignIn = page.url().includes('#/signin');
  report.checks.noApprovalsBeforeSignIn =
    (await page.locator('[data-test=list], [data-test=summary]').count()) === 0;
  await shot(page, '01-signin.png');
  await page.fill('[data-test=token]', 'not-the-approver-token-0000000000');
  await page.fill('[data-test=name]', name);
  await page.click('button[type=submit]');
  await page.waitForSelector('[data-test=signin-error]');
  report.checks.wrongTokenMessage = await page.textContent(
    '[data-test=signin-error]'
  );
  await shot(page, '02-signin-wrong-token.png');
  report.checks.tokenInLocalStorage = await page.evaluate(
    (t) =>
      Object.keys(localStorage).some((k) =>
        (localStorage.getItem(k) ?? '').includes(t)
      ),
    token
  );
  await context.close();
}

// 2. Signed in: list and every detail, at three widths.
const widths = [
  ['desktop', 1280, 900],
  ['panel', 560, 900],
  ['phone', 390, 844],
];
for (const [label, w, h] of widths) {
  const page = await signedInPage(w, h);
  await page.waitForLoadState('networkidle');
  await shot(page, `10-list-${label}.png`);
  const ids = await page.evaluate(() => [
    ...new Set(
      [...document.querySelectorAll('a[href*="#/a/"]')].map((a) =>
        decodeURIComponent(a.getAttribute('href').split('#/a/')[1])
      )
    ),
  ]);
  report.checks[`ids-${label}`] = ids;
  // r4 (WP7 item 9): a pending batch whose drafts changed is flagged in the
  // list, in the detail's words (table on desktop, cards when narrow).
  report.checks[`listNotCurrent-${label}`] = await page
    .locator('[data-test=row-not-current], [data-test=card-not-current]')
    .evaluateAll((els) =>
      els
        .filter((e) => e.offsetParent !== null)
        .map((e) => ({
          id:
            e.closest('[data-id]')?.getAttribute('data-id') ??
            decodeURIComponent(
              (e.closest('a')?.getAttribute('href') ?? '').split('#/a/')[1] ??
                ''
            ),
          text: e.textContent.replace(/\s+/g, ' ').trim(),
          status: (
            e.closest('[data-id], a')?.querySelector('[data-status]')
              ?.textContent ?? ''
          ).trim(),
        }))
    );
  report.checks.tokenInSessionOnly = await page.evaluate(
    (t) => ({
      session: Object.keys(sessionStorage).some((k) =>
        (sessionStorage.getItem(k) ?? '').includes(t)
      ),
      local: Object.keys(localStorage).some((k) =>
        (localStorage.getItem(k) ?? '').includes(t)
      ),
      cookie: document.cookie.includes(t),
    }),
    token
  );
  // Spike 07: which theme the page shows, and in which font.
  report.checks[`theme-${label}`] = await page.evaluate(() => {
    const cs = getComputedStyle(document.body);
    return {
      dataTheme: document.documentElement.getAttribute('data-theme'),
      bg: cs.backgroundColor,
      text: cs.color,
      font: cs.fontFamily.split(',')[0],
      fontLoaded: [...document.fonts].some(
        (f) => f.family.includes('Plus Jakarta') && f.status === 'loaded'
      ),
    };
  });
  if (label !== 'desktop') {
    // At narrow widths, the first batch is enough.
    const first = ids.find((i) => i.startsWith('APB-')) ?? ids[0];
    ids.splice(0, ids.length, ...(first ? [first] : []));
  }
  for (const id of ids) {
    await page.goto(`${base}/#/a/${id}`);
    await page.waitForSelector('[data-test=decide], [data-test=already]');
    if (id.startsWith('APB-')) {
      // Spike 07: before anything is opened, the agent's words are cut to
      // two lines; the facts never are.
      await page.waitForLoadState('networkidle');
      report.checks[`itemClamp-${id}-${label}`] = await page
        .locator('[data-test=item-agent-reason]')
        .evaluateAll((els) =>
          els.map((a) => {
            const lh = parseFloat(getComputedStyle(a).lineHeight);
            return {
              name: a.closest('li')?.getAttribute('data-name'),
              clamped: a.hasAttribute('data-clamped'),
              lines: Math.round(a.getBoundingClientRect().height / lh),
              fullLines: Math.round(a.scrollHeight / lh),
              factsCut:
                a.parentElement.querySelector('[data-test=item-facts]')
                  .scrollWidth >
                a.parentElement.clientWidth + 1,
            };
          })
        );
      await page.click(
        'text=' +
          (await page.evaluate(() =>
            document.documentElement.lang === 'vi' ? 'Xem tất cả' : 'Show all'
          ))
      );
    }
    if (id.startsWith('APB-') && label === 'desktop') {
      // r5: the agent's reasons for JEs without a remark load after the page.
      await page.waitForLoadState('networkidle');
      // WP7.1: one summary line per document; the hash is secondary.
      report.checks[`itemLines-${id}`] = await page
        .locator('[data-test=items] > li')
        .evaluateAll((lis) =>
          lis.map((li) => {
            const text = (sel) =>
              (li.querySelector(sel)?.textContent ?? '').trim();
            return {
              name: li.getAttribute('data-name'),
              date: text('[data-test=item-date]'),
              what: text('[data-test=item-what]'),
              // r6: the snapshot's facts, always shown (the reason beside).
              facts: text('[data-test=item-facts]'),
              // r5: a JE without a remark: the creating call's reason.
              agentReason: text('[data-test=item-agent-reason]'),
              agentReasonTitle:
                li
                  .querySelector('[data-test=item-agent-reason]')
                  ?.getAttribute('title') ?? null,
              // Spike 07: the agent's words cut to two lines until opened.
              agentReasonLines: (() => {
                const a = li.querySelector('[data-test=item-agent-reason]');
                if (!a) return null;
                const lh = parseFloat(getComputedStyle(a).lineHeight);
                return Math.round(a.getBoundingClientRect().height / lh);
              })(),
              agentReasonClamped:
                li
                  .querySelector('[data-test=item-agent-reason]')
                  ?.hasAttribute('data-clamped') ?? null,
              total: text('[data-test=item-total]'),
              hash: text('[data-test=item-hash]'),
              // r4: what a settlement entry settles, from the stored summary.
              settles: [...li.querySelectorAll('[data-test=settles-line]')].map(
                (x) => x.textContent.replace(/\s+/g, ' ').trim()
              ),
              settlesLinks: [
                ...li.querySelectorAll('[data-test=settles-invoice]'),
              ].map((a) => a.getAttribute('href')),
            };
          })
        );
    }
    if (id.startsWith('APB-')) {
      // r6: a long party and a long reason wrap; nothing overflows the line.
      await page.waitForLoadState('networkidle');
      report.checks[`itemOverflow-${id}-${label}`] = await page.evaluate(
        () => ({
          lines: [...document.querySelectorAll('[data-test=items] > li')]
            .map((li) => li.querySelector('[data-test=item-what]'))
            .filter((w) => w && w.scrollWidth > w.clientWidth + 1).length,
          pageFits: document.documentElement.scrollWidth <= window.innerWidth,
        })
      );
    }
    await shot(page, `20-${id}-${label}.png`);
  }
  await page.context().close();
}

// 3. Decide: reject one batch, approve another, through the confirm step.
async function decide(id, decision) {
  const page = await signedInPage(1280, 900);
  await page.goto(`${base}/#/a/${id}`);
  await page.waitForSelector('[data-test=decide]');
  // WP7.7: "Human", the signed-in name apart, a warning for an id-like name.
  report.checks[`humanLabel-${id}`] = {
    label: (await page.locator('label:has([data-test=as-human])').textContent())
      .replace(/\s+/g, ' ')
      .trim(),
    nameWarning: (await page.locator('[data-test=name-looks-like-id]').count())
      ? (await page.textContent('[data-test=name-looks-like-id]')).trim()
      : null,
  };
  if (delegate) {
    await page.check('[data-test=as-delegate]');
    await page.fill('[data-test=delegate-id]', delegate);
    await page.fill('[data-test=authority]', authority);
    // r4 item 6: a reload keeps Delegate with its id and authority.
    await page.reload();
    await page.waitForSelector('[data-test=decide]');
    report.checks[`deciderAfterReload-${id}`] = {
      delegate: await page.isChecked('[data-test=as-delegate]'),
      delegateId: await page
        .inputValue('[data-test=delegate-id]')
        .catch(() => null),
      authority: await page
        .inputValue('[data-test=authority]')
        .catch(() => null),
    };
    // ... and Approve with a required field empty says so, at the field.
    await page.fill('[data-test=authority]', '');
    await page.fill('[data-test=reason]', '');
    await page.click(`[data-test=${decision}]`);
    await page.waitForSelector('[data-test=field-error]');
    report.checks[`fieldErrors-${id}`] = {
      confirmShown: (await page.locator('[data-test=confirm]').count()) > 0,
      errors: await page
        .locator('[data-test=field-error]')
        .evaluateAll((els) =>
          els.map((e) => [e.getAttribute('data-field'), e.textContent.trim()])
        ),
      focused: await page.evaluate(() =>
        document.activeElement?.getAttribute('data-test')
      ),
    };
    await shot(page, `29-${id}-field-errors.png`);
    await page.fill('[data-test=authority]', authority);
  }
  await page.fill(
    '[data-test=reason]',
    `${
      decision === 'approve'
        ? 'Checked against the source documents'
        : 'Wrong period; re-draft'
    } (browser check)`
  );
  await page.click(`[data-test=${decision}]`);
  await page.waitForSelector('[data-test=confirm]');
  report.checks[`confirm-${id}`] = await page.textContent(
    '[data-test=confirm]'
  );
  await shot(page, `30-${id}-confirm-${decision}.png`);
  await page.click('[data-test=confirm-send]');
  await page.waitForSelector('[data-test=decision]');
  report.checks[`decision-${id}`] = await page.textContent(
    '[data-test=decision]'
  );
  report.checks[`already-${id}`] =
    (await page.locator('[data-test=already]').count()) === 1;
  // WP7.2: the banner names the kind; WP7.5: what happens next.
  report.checks[`notice-${id}`] = (
    await page.textContent('[data-test=notice]')
  ).trim();
  report.checks[`posting-${id}`] = (await page
    .locator('[data-test=posting]')
    .count())
    ? (await page.textContent('[data-test=posting]'))
        .replace(/\s+/g, ' ')
        .trim()
    : null;
  await shot(page, `31-${id}-decided.png`);
  if (decision === 'approve' && submitWith) {
    // The agent posts while the page stays open: no reload, no click.
    // "open": a server run without an agent token (local development).
    const agentToken =
      submitWith === 'open' ? '' : fs.readFileSync(submitWith, 'utf8').trim();
    const res = await fetch(`${base}/api/agent-tools/submit_batch`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(agentToken ? { authorization: `Bearer ${agentToken}` } : {}),
      },
      body: JSON.stringify({
        agentId: 'browser-check-agent',
        reason: 'post the approved batch (browser check)',
        idempotencyKey: `browser-check-submit-${id}-${Date.now()}`,
        batchId: id,
      }),
    });
    const json = await res.json();
    const started = Date.now();
    await page
      .waitForSelector('[data-test=posting]', {
        state: 'detached',
        timeout: 20000,
      })
      .catch(() => null);
    report.checks[`postingAdvanced-${id}`] = {
      submitBatch: json.success ? 'ok' : `${json.code} ${json.error}`,
      noticeGone: (await page.locator('[data-test=posting]').count()) === 0,
      afterMs: Date.now() - started,
      status: await page
        .getAttribute('[data-status]', 'data-status')
        .catch(() => null),
      postedLine: (
        await page.locator('text=/Posted \\d+ of \\d+/').first().textContent()
      ).trim(),
      itemsPosted: await page
        .locator('[data-test=items] > li')
        .evaluateAll(
          (lis) =>
            lis.filter((li) => /Posted/.test(li.textContent ?? '')).length
        ),
    };
    await shot(page, `33-${id}-posted-by-agent.png`);
  }
  await page.goto(`${base}/#/approvals`);
  await page.waitForSelector(`[data-id="${id}"]`);
  report.checks[`list-status-${id}`] = await page.getAttribute(
    `[data-id="${id}"] [data-status]`,
    'data-status'
  );
  await shot(page, `32-list-after-${id}.png`);
  if (delegate) {
    // Sign out and back in on the same page: "Deciding as" starts on Human
    // again, with no Delegate id or authority carried over.
    await page.click('[data-test=signout]');
    await page.waitForSelector('[data-test=signin]');
    await page.fill('[data-test=token]', token);
    await page.fill('[data-test=name]', name);
    await page.click('button[type=submit]');
    await page.waitForSelector('[data-test=nav]');
    await page.goto(`${base}/#/approvals`);
    await page.waitForSelector('[data-id]');
    await page.waitForLoadState('networkidle');
    const pending = page.locator('[data-status=pending]').first();
    const row = (await pending.count())
      ? await page
          .locator('[data-id]', { has: page.locator('[data-status=pending]') })
          .first()
          .getAttribute('data-id')
      : null;
    report.checks[`deciderAfterSignOut-${id}`] = { item: null };
    if (row) {
      await page.goto(`${base}/#/a/${row}`);
      await page.waitForSelector('[data-test=decide]');
      report.checks[`deciderAfterSignOut-${id}`] = {
        item: row,
        human: await page.isChecked('[data-test=as-human]'),
        delegateIdShown: await page.locator('[data-test=delegate-id]').count(),
      };
    }
  }
  await page.context().close();
}
// 3b. Spike 07: decide a batch with the keyboard only.
async function keyboardDecide(id) {
  const page = await signedInPage(1280, 900);
  await page.goto(`${base}/#/a/${id}`);
  await page.waitForSelector('[data-test=decide]');
  await page.waitForLoadState('networkidle');
  const focused = () =>
    page.evaluate(() => document.activeElement?.getAttribute('data-test'));
  const tabTo = async (target, max = 120) => {
    for (let i = 0; i < max; i++) {
      if ((await focused()) === target) return i;
      await page.keyboard.press('Tab');
    }
    return -1;
  };
  const out = {};
  await page.evaluate(() => document.activeElement?.blur());
  out.tabsToReason = await tabTo('reason');
  await page.keyboard.type('Checked with the keyboard only (browser check)');
  out.tabsToApprove = await tabTo('approve', 10);
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-test=confirm]');
  out.focusInDialog = await page.evaluate(() =>
    Boolean(document.activeElement?.closest('[role=alertdialog]'))
  );
  out.pageInert = await page.evaluate(() =>
    document.getElementById('app').hasAttribute('inert')
  );
  await shot(page, `34-${id}-keyboard-confirm.png`);
  await page.keyboard.press('Escape');
  out.escKeepsConfirm =
    (await page.locator('[data-test=confirm]').count()) === 1;
  // A click outside (on the overlay) leaves it open too.
  await page.mouse.click(5, 5);
  out.clickOutsideKeepsConfirm =
    (await page.locator('[data-test=confirm]').count()) === 1;
  // r2: ... and the keyboard user's place stays inside it.
  out.focusAfterClickOutside = await page.evaluate(() =>
    document.activeElement?.closest('[role=alertdialog]')
      ? document.activeElement.getAttribute('data-test') ?? 'dialog'
      : document.activeElement?.tagName
  );
  // Tab cycles inside the dialog: Cancel, Confirm, back to Cancel.
  const seen = [];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    seen.push(await focused());
  }
  out.tabCycle = seen;
  // Go back closes it and returns focus to Approve; then open it again.
  await tabTo('confirm-cancel', 4);
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-test=confirm]', { state: 'detached' });
  out.focusAfterGoBack = await focused();
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-test=confirm]');
  out.tabsToConfirm = await tabTo('confirm-send', 4);
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-test=decision]');
  out.focusAfter = await focused();
  out.decision = (await page.textContent('[data-test=decision]'))
    .replace(/\s+/g, ' ')
    .trim();
  out.inertCleared = await page.evaluate(
    () => !document.getElementById('app').hasAttribute('inert')
  );
  await shot(page, `35-${id}-keyboard-decided.png`);
  report.checks[`keyboard-${id}`] = out;
  // The theme switch: a preference in localStorage, kept across a reload.
  await page.selectOption(
    '[data-test=theme]',
    theme === 'dark' ? 'light' : 'dark'
  );
  await page.reload();
  await page.waitForSelector('[data-test=nav]');
  report.checks.themeSwitch = await page.evaluate(
    (t) => ({
      dataTheme: document.documentElement.getAttribute('data-theme'),
      localStorage: Object.fromEntries(
        Object.keys(localStorage).map((k) => [
          k,
          (localStorage.getItem(k) ?? '').includes(t)
            ? '(TOKEN!)'
            : localStorage.getItem(k),
        ])
      ),
    }),
    token
  );
  await page.selectOption('[data-test=theme]', 'system');
  await page.context().close();
}

if (keyboard) await keyboardDecide(keyboard);
if (toReject) await decide(toReject, 'reject');
if (toApprove) await decide(toApprove, 'approve');

// 4. Vietnamese labels, sign-out clears the session.
{
  const page = await signedInPage(1280, 900);
  await page.selectOption('[data-test=lang]', 'vi');
  await page.waitForTimeout(100);
  await shot(page, '40-list-vi.png');
  const firstBatch = (report.checks['ids-desktop'] ?? []).find((i) =>
    i.startsWith('APB-')
  );
  if (firstBatch) {
    await page.goto(`${base}/#/a/${firstBatch}`);
    await page.waitForSelector('[data-test=summary]');
    await shot(page, `41-${firstBatch}-vi.png`);
  }
  await page.selectOption('[data-test=lang]', 'en');
  await page.click('[data-test=signout]');
  await page.waitForSelector('[data-test=signin]');
  report.checks.signOutClearsSession = await page.evaluate(
    () => sessionStorage.length === 0
  );
  await page.goto(`${base}/#/`);
  await page.waitForSelector('[data-test=signin]');
  report.checks.afterSignOutNoList =
    (await page.locator('[data-test=list]').count()) === 0;
  await page.goto(`${base}/#/tb`);
  await page.waitForSelector('[data-test=signin]');
  report.checks.afterSignOutNoViews =
    (await page.locator('[data-test=nav], [data-test=tb-table]').count()) === 0;
  await page.context().close();
}

// 5. Read-only views (WP5), with --views: home, trial balance (both
// layouts), ledgers, documents, bank, VAT, agent activity; desktop and phone.
if (process.argv.includes('--views')) {
  const pages = [
    ['50-home', '/', '[data-test=home-activity] ul'],
    ['51-tb-plain', '/tb', '[data-test=tb-table]'],
    ['52-tb-tt133', '/tb?format=tt133', '[data-test=tb-table]'],
    [
      '53-ledger-usd',
      `/ledger?account=${encodeURIComponent('1122-01 - Ngân hàng Mẫu (USD)')}`,
      '[data-test=ledger-closing]',
    ],
    [
      '54-ledger-131',
      `/ledger?account=${encodeURIComponent('131 - Phải thu của khách hàng')}`,
      '[data-test=ledger-closing]',
    ],
    [
      '55-doc-JV-1004',
      '/doc/JournalEntry/JV-1004',
      '[data-test=doc-approvals]',
    ],
    [
      '56-doc-JV-1007-cancelled',
      '/doc/JournalEntry/JV-1007',
      '[data-test=doc-approvals]',
    ],
    [
      '56b-doc-SINV-1001',
      '/doc/SalesInvoice/SINV-1001',
      '[data-test=doc-approvals]',
    ],
    ['56c-doc-PAY-1001', '/doc/Payment/PAY-1001', '[data-test=doc-approvals]'],
    [
      '56d-ledger-642-group',
      `/ledger?account=${encodeURIComponent(
        '642 - Chi phí quản lý kinh doanh'
      )}`,
      '[data-test=ledger-closing]',
    ],
    [
      '57-bank-1121-01',
      `/bank?account=${encodeURIComponent(
        '1121-01 - Ngân hàng Mẫu (VND)'
      )}&status=all`,
      '[data-test=bank-lines] table',
    ],
    [
      '58-bank-unmatched',
      `/bank?account=${encodeURIComponent(
        '1121-01 - Ngân hàng Mẫu (VND)'
      )}&status=unreconciled`,
      '[data-test=bank-lines] table',
    ],
    ['59-vat-sales', '/vat?kind=sales', '[data-test=vat-rows]'],
    ['60-activity', '/activity', '[data-test=activity-table]'],
  ];
  for (const [label, w, h] of [
    ['desktop', 1280, 900],
    ['phone', 390, 844],
  ]) {
    const page = await signedInPage(w, h);
    for (const [file, route, ready] of pages) {
      if (
        label === 'phone' &&
        !/home|ledger-usd|bank-1121|doc-JV-1004/.test(file)
      )
        continue;
      await page.goto(`${base}/#${route}`);
      // Ready, or the page's error (a company without that document or
      // account): then the page must show the error and nothing else.
      const failed = 'main [role=alert][data-tone=error]';
      await page.waitForSelector(`${ready}, ${failed}`);
      await page.waitForLoadState('networkidle');
      if (await page.locator(failed).count()) {
        report.checks.errorAlerts ??= {};
        report.checks.errorAlerts[`${file}-${label}`] = {
          error: (await page.locator(failed).first().textContent()).trim(),
          contentShownToo: (await page.locator(ready).count()) > 0,
        };
      }
      await shot(page, `${file}-${label}.png`);
    }
    if (label === 'desktop') {
      // Follow links: trial balance → ledger → document (131 when the
      // company has it, else the first account with a row).
      await page.goto(`${base}/#/tb`);
      await page.waitForSelector('[data-test=tb-account]');
      const r131 = page.locator('[data-test=tb-account] >> text=131');
      await ((await r131.count())
        ? r131.first()
        : page.locator('[data-test=tb-account]').first()
      ).click();
      await page.waitForSelector('[data-test=ledger-closing]');
      report.checks.tbToLedger = page.url();
      await page.click('[data-test=ledger-doc] >> nth=0');
      await page.waitForSelector('[data-test=doc-status]');
      report.checks.ledgerToDocument = page.url();
      // A TT133 group row opens its ledger (all its leaf accounts).
      await page.goto(`${base}/#/tb?format=tt133`);
      await page.click('[data-test=tb-group] >> nth=0');
      await page.waitForSelector('[data-test=ledger-group]');
      report.checks.tt133GroupToLedger = page.url();
      // Rows posted on a group itself (older books), if the company has the
      // synthetic 711-01 case: shown as lines and named in the group note.
      // (Wait for 711-01's own lines or an error, not the previous ledger.)
      await page.goto(`${base}/#/ledger?account=711-01`);
      await page.waitForSelector(
        '[data-test=ledger-line-account][title^="711-01"], [data-test=ledger] [role=alert]'
      );
      const own = page.locator('[data-test=ledger-group-own]');
      report.checks.groupOwnRows = (await own.count())
        ? {
            note: (await own.textContent()).trim(),
            lines: (
              await page
                .locator('[data-test=ledger-line-account]')
                .allTextContents()
            ).map((x) => x.trim()),
          }
        : null;
      if (report.checks.groupOwnRows)
        await shot(page, `56e-ledger-711-01-group-own-${label}.png`);
      // A bank difference, if the company has one, is on the home page.
      await page.goto(`${base}/#/`);
      await page.waitForSelector('[data-test=bank-accounts]');
      await page.waitForLoadState('networkidle');
      // WP7.3 and WP7.4: the waiting line, pluralised; the accounts listed.
      report.checks.home = {
        waiting: (await page.textContent('[data-test=home-waiting]'))
          .replace(/\s+/g, ' ')
          .trim(),
        bankAccounts: await page
          .locator('[data-test=bank-accounts] [data-account]')
          .evaluateAll((els) => els.map((e) => e.getAttribute('data-account'))),
        bankHidden: (await page.locator('[data-test=bank-hidden]').count())
          ? (await page.textContent('[data-test=bank-hidden]')).trim()
          : null,
      };
      const differs = page.locator('[data-test=bank-differs]');
      report.checks.homeBankDiffers = (await differs.count())
        ? await differs.first().textContent()
        : null;
      // Each bank line's match cell says one thing: a link (reconciled), a
      // link and "Drafted", or "Not matched", never a link and "Not matched".
      report.checks.bankLineCells = {};
      for (const a of await page
        .locator('[data-test=bank-accounts] [data-account]')
        .evaluateAll((els) => els.map((e) => e.getAttribute('data-account')))) {
        await page.goto(
          `${base}/#/bank?account=${encodeURIComponent(a)}&status=all`
        );
        await page.waitForSelector(
          '[data-test=bank-lines] table, [data-test=bank-lines] [role=alert]'
        );
        await page.waitForLoadState('networkidle');
        report.checks.bankLineCells[a] = await page
          .locator('[data-test=bank-lines] tbody tr')
          .evaluateAll((rows) =>
            rows
              .filter((r) => r.cells.length === 5)
              .map((r) => ({
                link: r.querySelectorAll('[data-test=line-match]').length,
                drafted: r.querySelectorAll('[data-test=line-drafted]').length,
                unmatched: r.querySelectorAll('[data-test=line-unmatched]')
                  .length,
                reconciled: r.querySelectorAll('[data-test=line-reconciled]')
                  .length,
                // WP7.6: the description whole, wrapped, never cut off.
                description: (
                  r.querySelector('[data-test=line-description]')
                    ?.textContent ?? ''
                ).trim(),
                descriptionOverflows: (() => {
                  const d = r.querySelector('[data-test=line-description]');
                  return d ? d.scrollWidth > d.clientWidth + 1 : null;
                })(),
                descriptionLines: (() => {
                  const d = r.querySelector('[data-test=line-description]');
                  if (!d) return null;
                  const lh = parseFloat(getComputedStyle(d).lineHeight) || 20;
                  return Math.round(
                    (d.getBoundingClientRect().height -
                      parseFloat(getComputedStyle(d).paddingTop) -
                      parseFloat(getComputedStyle(d).paddingBottom)) /
                      lh
                  );
                })(),
              }))
          );
      }
      report.checks.bankLineCellsConsistent = Object.values(
        report.checks.bankLineCells
      ).every((cells) =>
        cells.every(
          (c) =>
            !(c.link && c.unmatched) &&
            !(c.reconciled && (c.link || c.unmatched)) &&
            (c.link || c.unmatched || c.reconciled) &&
            c.descriptionOverflows === false
        )
      );
      // WP7.6 at the Local App panel's width: the bank page with long
      // descriptions, wrapped.
      {
        const narrow = await signedInPage(560, 900);
        const first = Object.keys(report.checks.bankLineCells)[0];
        if (first) {
          await narrow.goto(
            `${base}/#/bank?account=${encodeURIComponent(first)}&status=all`
          );
          await narrow.waitForSelector('[data-test=bank-lines] table');
          await narrow.waitForLoadState('networkidle');
          await shot(narrow, '57b-bank-panel.png');
        }
        await narrow.context().close();
      }
      // r4 item 3: at panel and phone widths the match cell wraps; it is
      // never cut off (the table may still scroll sideways on a phone).
      report.checks.bankFit = {};
      for (const [label, w] of [
        ['desktop', 1280],
        ['panel', 560],
        ['phone', 390],
      ]) {
        const narrow = await signedInPage(w, 900);
        for (const a of Object.keys(report.checks.bankLineCells)) {
          await narrow.goto(
            `${base}/#/bank?account=${encodeURIComponent(a)}&status=all`
          );
          await narrow.waitForSelector(
            '[data-test=bank-lines] table, [data-test=bank-lines] [role=alert]'
          );
          await narrow.waitForLoadState('networkidle');
          report.checks.bankFit[`${label} ${a}`] = await narrow.evaluate(() => {
            const table = document.querySelector(
              '[data-test=bank-lines] table'
            );
            if (!table) return null;
            const box = table.parentElement;
            return {
              table: table.scrollWidth,
              box: box.clientWidth,
              fits: table.scrollWidth <= box.clientWidth + 1,
              matchCut: [
                ...document.querySelectorAll('[data-test=line-match-cell]'),
              ].filter((c) => c.scrollWidth > c.clientWidth + 1).length,
              matchTexts: [
                ...document.querySelectorAll('[data-test=line-match]'),
              ].map((x) => x.textContent.replace(/\s+/g, ' ').trim()),
              // r5: a document name is never split across lines.
              namesSplit: [
                ...document.querySelectorAll('[data-test=line-match-name]'),
              ].filter((x) => x.getClientRects().length !== 1).length,
              // r5: below 480 px one card per line; the page never scrolls.
              cards: getComputedStyle(table).display === 'block',
              pageFits:
                document.documentElement.scrollWidth <= window.innerWidth,
            };
          });
          if (a === Object.keys(report.checks.bankLineCells)[0])
            await shot(narrow, `57c-bank-${label}-match.png`);
        }
        await narrow.context().close();
      }
    }
    await page.context().close();
  }
}

// 6. Documents named with --doc: what settles an invoice, what an entry settles.
for (const d of docs) {
  for (const [label, w, h] of [
    ['desktop', 1280, 900],
    ['phone', 390, 844],
  ]) {
    const page = await signedInPage(w, h);
    await page.goto(`${base}/#/doc/${d}`);
    await page.waitForSelector('[data-test=doc-approvals]');
    await page.waitForLoadState('networkidle');
    if (label === 'desktop')
      report.checks[`doc-${d}`] = {
        status: (await page.textContent('[data-test=doc-status]')).trim(),
        settlements: (await page.locator('[data-test=doc-settlements]').count())
          ? (await page.textContent('[data-test=doc-settlements]'))
              .replace(/\s+/g, ' ')
              .trim()
          : null,
        settledBy: await page
          .locator('[data-test=settled-by] a')
          .evaluateAll((as) => as.map((a) => a.getAttribute('href'))),
        settlesLinks: await page
          .locator('[data-test=settles-invoice]')
          .evaluateAll((as) => as.map((a) => a.getAttribute('href'))),
      };
    await shot(page, `60-doc-${d.replace(/\//g, '-')}-${label}.png`);
    await page.context().close();
  }
}

// 7. --swap-build: a new UI build lands on the server while a tab is open.
if (swapBuild) {
  const page = await signedInPage(560, 900);
  await page.waitForSelector('[data-test=nav]');
  const loaded = await page.evaluate(() =>
    document.querySelector('script[type=module][src]')?.getAttribute('src')
  );
  const bannerBefore = await page.locator('[data-test=new-build]').count();
  // The "new build": the entry script under a new hashed name.
  const indexFile = path.join(swapBuild, 'index.html');
  const html = fs.readFileSync(indexFile, 'utf8');
  const m = /\.\/assets\/(index-[\w-]+)\.js/.exec(html);
  const fresh = `${m[1]}r4swap${Date.now().toString(36)}`;
  fs.copyFileSync(
    path.join(swapBuild, 'assets', `${m[1]}.js`),
    path.join(swapBuild, 'assets', `${fresh}.js`)
  );
  fs.writeFileSync(indexFile, html.replace(`${m[1]}.js`, `${fresh}.js`));
  const swappedAt = Date.now();
  // The next check: the next navigation 15 s on, or the minute timer.
  await page.waitForTimeout(16000);
  await page.click('[data-test=nav] a[href="#/approvals"]');
  await page
    .waitForSelector('[data-test=new-build]', { timeout: 70000 })
    .catch(() => null);
  const shownAfterMs = Date.now() - swappedAt;
  const banner = (await page.locator('[data-test=new-build]').count())
    ? (await page.textContent('[data-test=new-build]'))
        .replace(/\s+/g, ' ')
        .trim()
    : null;
  await shot(page, '70-new-build-panel.png');
  if (banner) {
    await page.click('[data-test=new-build-reload]');
    await page.waitForSelector('[data-test=nav]');
  }
  report.checks.newBuild = {
    loaded,
    bannerBefore,
    banner,
    shownAfterMs,
    afterReload: {
      script: await page.evaluate(() =>
        document.querySelector('script[type=module][src]')?.getAttribute('src')
      ),
      banner: await page.locator('[data-test=new-build]').count(),
      stillSignedIn: (await page.locator('[data-test=nav]').count()) === 1,
    },
  };
  await page.context().close();
}

await browser.close();
console.log(JSON.stringify(report, null, 2));
