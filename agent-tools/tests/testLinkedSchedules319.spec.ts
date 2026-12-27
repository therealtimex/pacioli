/**
 * Issue 319: a journal entry linked to an invoice moved its income to 3387,
 * and a schedule spreads that entry. A credit note of the invoice changes
 * neither: its approval says so and what to do first, and doing it comes out
 * right. The same for a bill whose cost was moved to 242. Synthetic.
 */
import test from 'tape';
import { setPeriodLock } from 'models/closing/periodLock';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { approvalsPostingGate } from '../postingGate';
import { APPROVER_TOKEN, Any } from './fa3Company';
import { M, returnsCompany } from './returnsCompany';

/** Both sentences, as the owner reads them. */
const whole = (x: Any, l = 'en') => `${x.words[l]} ${x.first.words[l]}`;
const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
const OWNER = { approverId: 'human-1', approverKind: 'human' as const };

async function company(sale: boolean) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const c = await returnsCompany(fyo, sale);
  const [advance, result] = sale ? ['3387', '5113'] : ['242', '6422'];
  const { schemaName } = c;
  /** A posted invoice of so many million, on the income or the cost. */
  const invoice = async (date: string, millions: number) => {
    const d = await c.write(
      sale ? 'create_draft_sales_invoice' : 'create_draft_purchase_invoice',
      {
        party: 'Bên Thử',
        date,
        items: [
          {
            item: 'Gói thử',
            quantity: millions,
            rate: String(M),
            tax: 'Không thuế',
          },
        ],
      }
    );
    return c.postInvoice(d.name as string);
  };
  /** Moves so many million between the result and the account in advance. */
  const linesOf = (millions: number) => {
    const v = String(Math.abs(millions) * M);
    const [debit, credit] =
      sale === millions > 0 ? [result, advance] : [advance, result];
    return [
      { account: debit, debit: v },
      { account: credit, credit: v },
    ];
  };
  const entry = async (date: string, millions: number, links: string[]) => {
    const d = await c.write('create_draft_journal_entry', {
      date,
      lines: linesOf(millions),
      ...(links.length
        ? { links: links.map((name) => ({ schemaName, name })) }
        : {}),
    });
    await c.post(d.name);
    return d.name as string;
  };
  const plan = (code: string, sourceName: string, months = 6) =>
    c.plan(code, sourceName, { sourceType: 'JournalEntry', months });
  const note = (against: string, date: string, millions: number) =>
    c.write('create_draft_credit_note', {
      invoiceType: schemaName,
      invoice: against,
      date,
      returnReason: 'trả lại thử',
      lines: [{ item: 'Gói thử', quantity: millions }],
    });
  const ask = async (name: string) =>
    (await c.write('request_approval', { schemaName, name })).approval
      .id as string;
  const said = async (id: string) =>
    ((await c.read('get_approval', { id })).returnedMonths ?? []) as Any[];
  const balance = async () => {
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { reverted: false },
    })) as Any[];
    return [advance, result].map((code) =>
      rows
        .filter((r) => r.account === c.acc(code))
        .reduce((n, r) => n + Number(r.debit) - Number(r.credit), 0)
    );
  };
  const approve = (id: string) =>
    decideApproval(
      fyo,
      id,
      { decision: 'approve', ...OWNER, reason: 'thử' },
      APPROVER_TOKEN
    );
  const http = async (request: Any) =>
    (
      (await handleApprovalsRequest(
        {
          query: {},
          headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
          ...request,
        } as Any,
        { getFyo: () => fyo } as Any
      )) as Any
    ).payload;
  return {
    ...c,
    fyo,
    invoice,
    entry,
    linesOf,
    plan,
    note,
    ask,
    said,
    balance,
    approve,
    http,
  };
}
type Company = Awaited<ReturnType<typeof company>>;

const both = (
  title: string,
  run: (t: test.Test, c: Company, sale: boolean) => Promise<void>
) => {
  for (const sale of [true, false])
    test(`319: ${sale ? 'a credit' : 'a debit'} note, ${title}`, async (t) => {
      const c = await company(sale);
      t.teardown(() => c.fyo.close());
      await run(t, c, sale);
    });
};
/** One invoice of 12 million in March, moved and planned over 6 months. */
const moved = async (c: Company, links?: string[]) => {
  const inv = await c.invoice('2026-03-02', 12);
  const je = await c.entry('2026-03-02', 12, links ?? [inv]);
  await c.plan('S1', je);
  return { inv, je };
};

both('nothing posted yet: cancel the entry first', async (t, c, sale) => {
  const { inv, je } = await moved(c);
  const drafted = await c.note(inv, '2026-04-20', 12);
  const id = await c.ask(drafted.name);
  const [one, ...more] = await c.said(id);
  t.deepEqual(more, []);
  const { words, first, ...rest } = one;
  t.equal(first.by, 'agent');
  t.deepEqual(rest, {
    schedule: 'S1',
    source: { schemaName: c.schemaName, name: inv },
    entry: je,
  });
  const [what, kind] = sale ? ['income', 'credit'] : ['cost', 'debit'];
  t.equal(
    words.en,
    `Journal entry ${je} moved ${what} of ${inv} to ${c.acc(
      sale ? '3387' : '242'
    )}, and schedule S1 still brings 12,000,000 of it back in later months. This ${kind} note doesn't change that: your ${what} is then too low by up to 12,000,000 until the last of these months.`
  );
  t.equal(
    first.words.en,
    `No month of it is posted yet, so before you approve this, have your agent cancel ${je}: that stops the schedule.`
  );
  t.match(whole(one, 'vi'), /12\.000\.000 .*hãy nhờ agent của bạn hủy JV-/);
  t.match(
    whole(one, 'pl'),
    /12\u00a0000\u00a0000 .*poproś agenta o anulowanie JV-/
  );
  t.deepEqual(drafted.returnedMonths, [one], 'the agent hears it at the draft');
  const page = await c.http({ method: 'GET', id });
  t.deepEqual(
    (page.approval ?? page).returnedMonths,
    [one],
    'and the owner’s page has it'
  );
  const r = await c.write('request_batch_approval', {
    documents: [{ schemaName: c.schemaName, name: drafted.name }],
  });
  const batch = await c.read('get_batch_approval', {
    id: (r.batch ?? r).id,
    checkCurrent: true,
  });
  t.deepEqual(
    batch.returnedMonths,
    [{ schemaName: c.schemaName, name: drafted.name, ...one }],
    'and a batch'
  );

  // As it says; the request that was made before still counts.
  await c.cancel(je);
  t.deepEqual(await c.said(id), [], 'then nothing is said');
  await c.approve(id);
  await c.write('submit_document', {
    schemaName: c.schemaName,
    name: drafted.name,
  });
  t.deepEqual(await c.balance(), [0, 0], 'both accounts are at nothing');
  t.notOk((await c.allocate('2026-04')).journalEntry, 'and no month comes');
});

both('months posted: the accountant', async (t, c, sale) => {
  const { inv, je } = await moved(c);
  await c.month('2026-03');
  const { name } = await c.note(inv, '2026-04-20', 12);
  const [{ words, first }] = await c.said(await c.ask(name));
  t.equal(first.by, 'accountant');
  t.match(words.en, /still brings 10,000,000 of it/);
  t.match(words.en, /too low by up to 10,000,000/);
  t.match(first.words.en, /posted already: ask your accountant before/);
  for (const l of ['en', 'vi', 'pl'])
    t.notOk(
      new RegExp(`(cancel|hủy|anulowanie) ${je}`).test(first.words[l]),
      l
    );
  await c.postInvoice(name);
  const [, off] = await c.balance();
  t.equal(off, sale ? 10 * M : -10 * M, 'what it says is what the books have');
});

both('a part: what is left is spread again', async (t, c, sale) => {
  const { inv, je } = await moved(c);
  const { name } = await c.note(inv, '2026-04-20', 4);
  const id = await c.ask(name);
  const [{ words, first }] = await c.said(id);
  t.match(words.en, /still brings 12,000,000 of it/);
  t.match(words.en, /too low by up to 4,000,000/);
  t.match(
    first.words.en,
    /Once this (credit|debit) note is posted, have what is/
  );
  await c.cancel(je);
  await c.approve(id);
  await c.write('submit_document', { schemaName: c.schemaName, name });
  t.ok(
    first.words.en.includes(`with a new entry, dated as ${je} was, and a new`)
  );
  const again = await c.entry('2026-03-02', 8, [inv]);
  await c.plan('S2', again, 4);
  t.deepEqual(
    await c.balance(),
    [sale ? -8 * M : 8 * M, 0],
    'what is left waits for its months'
  );
  // A second one, of the rest: only the new schedule is named.
  const rest = await c.note(inv, '2026-04-25', 8);
  t.deepEqual(
    rest.returnedMonths.map((x: Any) => [x.schedule, x.entry]),
    [['S2', again]]
  );
  t.match(rest.returnedMonths[0].words.en, /up to 8,000,000/);
});

both('the entry’s month is closed', async (t, c) => {
  const { inv, je } = await moved(c);
  await setPeriodLock(c.fyo, {
    lockDate: '2026-03-31',
    ...OWNER,
    reason: 'thử',
  });
  const { returnedMonths } = await c.note(inv, '2026-04-20', 12);
  t.ok(
    returnedMonths[0].first.words.en.endsWith(
      `${je} is in a period that is closed: ask your accountant before you approve this.`
    ),
    returnedMonths[0].first.words.en
  );
  t.equal(returnedMonths[0].first.by, 'accountant');
  t.notOk(/hủy|anulowanie/.test(JSON.stringify(returnedMonths)), 'no cancel');
});

both('the entry is in an earlier fiscal year', async (t, c, sale) => {
  const inv = await c.invoice('2026-12-02', 12);
  const je = await c.entry('2026-12-02', 12, [inv]);
  await c.plan('S1', je);
  const { returnedMonths } = await c.note(inv, '2027-01-20', 4);
  const { words, by } = returnedMonths[0].first;
  t.equal(by, 'accountant');
  const [what, kind] = sale ? ['income', 'credit'] : ['cost', 'debit'];
  t.ok(
    words.en.endsWith(
      `${je} is in an earlier fiscal year than this ${kind} note: ask your accountant before you approve this. Don't cancel ${je} yourself: that would put all of this ${what} into that year.`
    ),
    words.en
  );
  t.match(words.vi, /hãy hỏi kế toán trước khi duyệt\. Đừng tự hủy JV-/);
  t.match(words.pl, /zapytaj księgowego, .* Nie anuluj samodzielnie JV-/);

  // The company's own year, not the calendar's.
  const settings = await c.fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync({
    fiscalYearStart: new Date('2026-07-01T00:00:00'),
    fiscalYearEnd: new Date('2027-06-30T00:00:00'),
  });
  const same = await c.note(inv, '2027-01-21', 4);
  t.match(same.returnedMonths[0].first.words.en, /have your agent cancel JV-/);
  const later = await c.note(inv, '2027-07-01', 4);
  t.match(later.returnedMonths[0].first.words.en, /in an earlier fiscal year/);
});

both('an entry without a link took it back', async (t, c) => {
  await c.entry('2026-02-27', -1, []);
  const { inv } = await moved(c);
  await c.entry('2026-04-01', 1, []);
  const other = await c.invoice('2026-03-10', 2);
  await c.entry('2026-04-02', -1, [other]);
  const first = await c.note(inv, '2026-04-20', 4);
  t.match(
    first.returnedMonths?.[0].words.en ?? '',
    /too low by up to 4,000,000/,
    'one from before, one that adds or one of another invoice: no matter'
  );
  await c.postInvoice(first.name);
  const hand = await c.entry('2026-04-21', -4, []);
  const second = await c.note(inv, '2026-04-22', 3);
  t.notOk(
    'returnedMonths' in second,
    'nobody knows whether it was for this one'
  );
  await c.cancel(hand);
  t.match(
    (await c.said(await c.ask(second.name)))[0].words.en,
    /too low by up to 7,000,000/,
    'cancelled: both are too much again'
  );
  const third = async () =>
    'returnedMonths' in (await c.note(inv, '2026-04-23', 1));
  t.equal(await third(), true);
  const back = await c.entry('2026-02-28', -4, []);
  t.equal(await third(), false, 'dated before, but entered since');
  await c.cancel(back);
  // 2 back and 5 of another invoice in: together 3 more in advance.
  const both = await c.write('create_draft_journal_entry', {
    date: '2026-04-30',
    lines: [...c.linesOf(-2), ...c.linesOf(5)],
  });
  await c.post(both.name);
  t.equal(await third(), false, 'one entry for two things: line by line');
  await c.cancel(both.name);
  t.equal(await third(), true);
});

both('a posted month that has a link is no correction', async (t, c) => {
  const { inv } = await moved(c);
  const { journalEntry } = await c.allocate('2026-03');
  const doc = await c.fyo.doc.getDoc('JournalEntry', journalEntry.name);
  await doc.append('links', { linkedType: c.schemaName, linkedName: inv });
  await doc.sync();
  await c.post(journalEntry.name);
  const { returnedMonths } = await c.note(inv, '2026-04-20', 12);
  t.match(returnedMonths?.[0].first.words.en ?? '', /Months of it are posted/);
});

both('where the books don’t show it, nothing', async (t, c) => {
  const none = async (inv: string, millions: number, why: string) =>
    t.notOk(
      'returnedMonths' in (await c.note(inv, '2026-04-20', millions)),
      why
    );
  const { inv: loose } = await moved(c, []);
  await none(loose, 12, 'an entry without a link');

  const [a, b] = [
    await c.invoice('2026-03-03', 12),
    await c.invoice('2026-03-03', 12),
  ];
  await c.plan('S3', await c.entry('2026-03-03', 12, [a, b]));
  await none(a, 12, 'linked to two: nobody knows how much is whose');

  const more = await c.invoice('2026-03-04', 15);
  await c.plan('S4', await c.entry('2026-03-04', 12, [more]));
  await none(more, 3, 'only what was never spread');

  const set = await c.invoice('2026-03-05', 6);
  await c.plan('S5', await c.entry('2026-03-05', 6, [set]));
  await c.entry('2026-04-10', -6, [set]);
  await none(set, 6, 'a linked entry took it back already');

  const over = await c.invoice('2026-03-05', 6);
  await c.plan('S7', await c.entry('2026-03-05', 9, [over]));
  await none(over, 6, 'more was moved than the invoice posted there');

  const only = await c.invoice('2026-03-06', 6);
  await c.entry('2026-03-06', 6, [only]);
  await none(only, 6, 'no schedule');

  const all = await c.invoice('2026-03-07', 2);
  await c.plan('S6', await c.entry('2026-03-07', 2, [all]), 1);
  for (const m of ['2026-03']) await c.month(m);
  await none(all, 2, 'all of its months are posted');
});

both('another linked entry, not on that account', async (t, c) => {
  const { inv, je } = await moved(c);
  const other = await c.write('create_draft_journal_entry', {
    date: '2026-04-10',
    lines: [
      { account: '6421', debit: String(M) },
      { account: '6422', credit: String(M) },
    ],
    links: [{ schemaName: c.schemaName, name: inv }],
  });
  await c.post(other.name);
  const { returnedMonths } = await c.note(inv, '2026-04-20', 12);
  t.deepEqual(
    (returnedMonths ?? []).map((x: Any) => x.entry),
    [je],
    'it doesn’t hide the one that is spread'
  );
});

test('319: an amount beyond what was never spread', async (t) => {
  const c = await company(true);
  t.teardown(() => c.fyo.close());
  const inv = await c.invoice('2026-03-02', 15);
  await c.plan('S1', await c.entry('2026-03-02', 12, [inv]));
  const { name, returnedMonths } = await c.note(inv, '2026-04-20', 3);
  t.equal(returnedMonths, undefined, '12 of 15 are left: as many as moved');
  await c.postInvoice(name);
  const next = await c.note(inv, '2026-04-21', 5);
  t.match(next.returnedMonths[0].words.en, /too low by up to 5,000,000/);
});

test('teardown', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
