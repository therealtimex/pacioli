/**
 * Issue 308: recurring documents that weren't entered, in the morning's
 * message (recurring/openWords.ts). Only for an owner who chose everything;
 * each period once; one line for a template; never called new or a finding.
 * And a database's error skips no period. A synthetic US company.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { openPeriods } from '../recurring/openPeriods';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { RecurringOpenPeriod, RecurringOpenTemplate } from '../viewTypes';
import { newRecurring, recurringWords } from '../recurring/openWords';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
// The mornings are days of one December; the company's day is UTC here.
const morning = (day: number) =>
  pinClock(`2026-12-${String(day).padStart(2, '0')}T08:30:00Z`);
morning(1);
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const write = async (tool: string, input: Record<string, unknown> = {}) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `told-${tool}-${++seq}`,
      agentId: 'night-agent',
      reason: 'tidy up',
      ...input,
    })
  ).result as Any;
const choose = (what: string, language = 'en') =>
  fyo.db.update('SystemSettings', {
    tellOwner: JSON.stringify({ what, language }),
  } as Any);
const take = () => write('take_new_findings');
const confirm = (report: string) => write('confirm_owner_told', { report });
const template = (name: string, startDate: string, more: Any = {}) =>
  write('create_recurring_template', {
    ...{ name, documentType: 'SalesInvoice', frequency: 'weekly', startDate },
    body: {
      party: 'Buyer',
      items: [{ item: 'Retainer', quantity: 1, rate: '100.00', tax: null }],
    },
    ...more,
  });

test('setup', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    ...{ companyName: 'Synthetic Co', country: 'United States' },
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  const { accounts } = (await invokeAgentTool(fyo, 'get_chart_of_accounts', {}))
    .result as Any;
  const of = (rootType: string) =>
    accounts.find((a: Any) => !a.isGroup && a.rootType === rootType).name;
  await write('create_party', { name: 'Buyer', role: 'Customer' });
  await write('create_item', {
    ...{ name: 'Retainer', for: 'Sales', itemType: 'Service', tax: null },
    ...{ incomeAccount: of('Income'), expenseAccount: of('Expense') },
    rate: '100.00',
  });
  t.ok(await fyo.db.exists('Item', 'Retainer'));
});

test('told once, in one line; a further period is told again', async (t) => {
  await template('Cleaning', '2026-11-03');
  await choose('paidTwice');
  t.deepEqual(await take(), { status: 'nothing' }, 'made today: 3 days first');
  morning(5);
  t.deepEqual(await take(), { status: 'nothing' }, 'only bills paid twice');
  await choose('all');
  const first = await take();
  t.equal(first.status, 'report', JSON.stringify(first));
  t.deepEqual([first.findings, first.recurring], [0, 1], 'not a finding');
  t.equal(first.proposal, null);
  t.equal(
    first.message,
    [
      'Recurring documents that weren’t entered:',
      'This is the first report that names these. Some periods are older; the oldest is 3 Nov 2026.',
      '- Cleaning: 5 periods not billed to Buyer, the oldest 3 Nov 2026: I haven’t drafted it.',
      'If you have filed a tax return for that time already, ask your accountant before I draft it.',
      'What to do about each: Home, See the periods.',
    ].join('\n')
  );
  t.deepEqual(await take(), { status: 'alreadyGiven' });
  morning(6);
  const again = await take();
  t.match(again.message, /You may have had part of this on 5 Dec 2026/);
  t.equal((await confirm(again.report)).confirmed, 1);
  morning(7);
  t.deepEqual(await take(), { status: 'nothing' }, 'told');
  morning(12);
  const more = await take();
  t.match(more.message, /6 periods not billed to Buyer/, 'with the new one');
  t.notOk(/first report/.test(more.message), 'said once');
  t.notOk(/0 finding/.test(more.message), 'nothing counted as findings');
  await confirm(more.report);
});

test('an end by an agent is named once', async (t) => {
  morning(13);
  await write('set_recurring_template_disabled', {
    ...{ name: 'Cleaning', disabled: true },
  });
  const r = await take();
  t.match(
    r.message,
    /^Recurring documents that I ended:\n- Cleaning: I switched this template off on 13 Dec 2026, .* Is that right\?/
  );
  t.notOk(/periods not billed/.test(r.message), 'no period is new');
  await confirm(r.report);
  morning(14);
  t.deepEqual(await take(), { status: 'nothing' });
});

test('with a finding: the finding first, then these', async (t) => {
  await write('create_party', { name: 'Maker', role: 'Supplier' });
  const { accounts } = (await invokeAgentTool(fyo, 'get_chart_of_accounts', {}))
    .result as Any;
  const of = (rootType: string) =>
    accounts.find((a: Any) => !a.isGroup && a.rootType === rootType).name;
  await write('create_item', {
    ...{ name: 'Paper', for: 'Purchases', itemType: 'Service', tax: null },
    ...{ incomeAccount: of('Income'), expenseAccount: of('Expense') },
    rate: '40.00',
  });
  for (const date of ['2026-12-02', '2026-12-03'])
    await write('create_draft_purchase_invoice', {
      ...{ party: 'Maker', date, supplierReference: 'B-77' },
      items: [{ item: 'Paper', quantity: 1, rate: '40.00', tax: null }],
    });
  await template('Garden', '2026-12-10');
  morning(21);
  await choose('all', 'vi');
  const r = await take();
  t.deepEqual([r.findings, r.recurring], [1, 1], r.message);
  const [a, b, c] = ['B-77', 'Chứng từ định kỳ', 'Xem tất cả'].map((x) =>
    r.message.indexOf(x)
  );
  t.ok(a >= 0 && a < b && b < c, r.message);
  t.match(r.message, /- Garden: 2 kỳ chưa xuất hóa đơn cho Buyer/);
  t.equal((await confirm(r.report)).confirmed, 2, 'both are told');
});

/** Runs `fn` while the save of a sale that `when` names fails with `code`. */
async function whileSalesFail(
  code: string,
  when: (doc: Any) => boolean,
  fn: () => Promise<void>
) {
  const proto = (fyo.doc.models.SalesInvoice as Any).prototype;
  const had = Object.prototype.hasOwnProperty.call(proto, 'beforeSync');
  const before = proto.beforeSync;
  proto.beforeSync = async function (...args: Any[]) {
    if (when(this)) throw Object.assign(new Error('INSERT INTO x'), { code });
    return before?.apply(this, args);
  };
  try {
    await fn();
  } finally {
    if (had) proto.beforeSync = before;
    else delete proto.beforeSync;
  }
}

test('a database’s error skips no period', async (t) => {
  // Before and after it by name, a template that can go on.
  await template('Attic', '2026-12-16');
  await template('Roof', '2026-12-16');
  const names = ['Attic', 'Garden', 'Roof'];
  // The day as typed: a stored date is midnight where this runs.
  const isGarden = (doc: Any) => doc.date.getDate() % 7 === 3;
  await whileSalesFail('SQLITE_CONSTRAINT', isGarden, async () => {
    const r = await write('draft_due_recurring', {
      ...{ asOf: '2026-12-21', templates: names },
    });
    t.deepEqual(
      [r.drafted.map((d: Any) => d.template), r.skipped, r.stopped],
      [['Attic', 'Roof'], [], undefined],
      'the other templates still get their drafts'
    );
    t.deepEqual(
      r.failed.map((f: Any) => [f.template, f.period]),
      [['Garden', '2026-12-10']],
      'and the one that failed is named'
    );
    t.notOk(/INSERT/.test(r.failed[0].message), 'in our words');
  });
  const o = (await openPeriods(fyo)).find((x) => x.template === 'Garden')!;
  t.deepEqual(
    o.open.map((p) => p.why),
    ['notRun', 'notRun'],
    'still due'
  );
  const { drafted } = await write('draft_due_recurring', {
    asOf: '2026-12-21',
    templates: ['Garden'],
  });
  t.equal(drafted.length, 2, 'and drafted the next time');
});

test('another program has the file: it stops, says so, and skips nothing', async (t) => {
  const names = ['Bank', 'Canal', 'Dock'];
  for (const n of names) await template(n, '2026-12-16');
  const due = { asOf: '2026-12-21', templates: names };
  let room = 1;
  await whileSalesFail(
    'SQLITE_BUSY',
    () => room-- <= 0,
    async () => {
      const r = await write('draft_due_recurring', due);
      t.deepEqual(
        [r.drafted.length, r.failed?.length, r.stopped, r.skipped],
        [1, 1, 'file_busy', []],
        'what was done is said'
      );
      t.equal(r.drafted[0].template, 'Bank');
      try {
        await write('draft_due_recurring', due);
        t.fail('nothing done: the call fails');
      } catch (e) {
        t.match(String((e as Error).message), /another program/i);
      }
    }
  );
  const { drafted } = await write('draft_due_recurring', due);
  t.deepEqual(
    drafted.map((d: Any) => d.template),
    ['Canal', 'Dock'],
    'the rest the next time'
  );
});

test('every reason in both languages; typed text stays text; many', (t) => {
  const is = [
    ...(['closed', 'again', 'account', 'party'] as const),
    ...(['vatCut', 'taxSide', 'exempt', 'other'] as const),
  ];
  const whys = [
    ...(['notRun', 'discarded', 'notAsked', 'declined', 'notPosted'] as const),
  ];
  const one = (n: number, p: Partial<RecurringOpenPeriod>) =>
    ({
      ...{ template: `T${n} {day} www.evil.example`, party: 'Shop {n}' },
      parties: ['Shop {n}'],
      ...{ documentType: 'JournalEntry', each: null, isOwed: false },
      ...{ stopped: null, answered: [] },
      open: [
        {
          ...{ period: '2026-12-10', why: 'skipped', cause: null },
          ...{ party: 'Shop {n}', document: null, maybe: [], ...p },
        },
      ],
    } as RecurringOpenTemplate);
  const all = [
    ...is.map((x, i) =>
      one(i, { cause: { is: x, about: '2026-11-30' } as Any })
    ),
    ...whys.map((why, i) => one(50 + i, { why })),
  ];
  const said = (o: RecurringOpenTemplate[], lang: 'en' | 'vi') =>
    recurringWords(newRecurring(o, new Map()), new Map(), '2026-12-15', lang)!;
  for (const lang of ['en', 'vi'] as const) {
    const lines = all.map((o) => said([o], lang).split('\n')[1]);
    t.equal(new Set(lines.map((l) => l.replace(/T\d+/, ''))).size, all.length);
    for (const l of lines)
      t.ok(!/www|undefined|\{about\}/.test(l) && l.endsWith('.'), l);
    t.match(lines[0], /\{day\}/, 'a name with braces is a name');
    t.equal(said(all, lang).split('\n').length, 1 + 5 + 1 + 1, 'five named');
  }
  const [due] = all.slice(-1);
  const moved = {
    ...{ ...due, documentType: 'SalesInvoice' as const, parties: ['First'] },
    open: [{ ...due.open[0], party: 'First' }],
  };
  t.match(said([moved], 'en'), /not billed to First, 10 Dec 2026/);
  t.match(said([moved], 'en'), /for Shop.* now, but was for First when some/);
  t.match(said([moved], 'vi'), /hiện dành cho Shop.*thì dành cho First\./);
  const more = { ...moved, parties: ['A', 'B', 'C'] };
  t.match(said([more], 'en'), /not billed to A, B or C, /);
  t.match(said([more], 'vi'), /cho A, B hoặc C, /);
  const draft = { ...moved.open[0], why: 'notAsked' as const, document: 'X-1' };
  t.notOk(
    /but was for/.test(said([{ ...moved, open: [draft] }], 'en')),
    'drafted'
  );
  const wages = { ...all[8], isOwed: true };
  t.match(said([wages], 'en'), /so the tax calendar doesn’t show what is due/);
  t.match(said([wages], 'vi'), /lịch thuế không hiển thị/);
  t.notOk(/tax return/.test(said([wages], 'en')), 'an entry is on none');
  t.end();
});

test('close', async () => {
  await fyo.close();
});
