/**
 * Issue 138 (VN-5, task vn9): a Vietnamese household owner's own money.
 *
 * The example the accountant can check by hand (plan section 2): revenue
 * 1,500 m, goods 900 m; the owner puts in 50 m and takes out 30 m, a 5 m
 * family bill and 20 m for their own work. Income 600 m, PIT 15 % = 90 m,
 * 63 m after Decree 398/2026's 30 %. With the three withdrawals booked as
 * costs instead: 545 m, 81.75 m, 57.225 m.
 *
 * Synthetic names and amounts only (rule 9).
 */
import { Fyo } from 'fyo';
import {
  ensureHouseholdOwnerAccounts,
  OWNER_MONEY_FIELD,
  OWNER_MONEY_KINDS,
} from 'models/regionalModels/vn/householdOwnerMoney';
import { setPeriodLock } from 'models/closing/periodLock';
import { contentHashOf, postingContent } from 'models/posting/postingContent';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { answerHouseholdOwnerMoney } from '../householdOwnerCard';
import { ownerWordsIn, withoutParty } from '../householdOwnerMoney';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { approvalsPostingGate } from '../postingGate';
import { AGENT_TOOLS } from '../registry';

pinClock('2026-12-31T10:00:00+07:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-vn9-0123456789';
process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
const TOOL = 'create_draft_household_owner_money';
const YEAR = { fromDate: '2026-01-01', toDate: '2026-12-31' };
const M = (n: number) => `${Math.round(n * 1e6)}.00`;
let seq = 0;

async function company(
  name: string,
  opts: { type?: string; status?: string | null; country?: string } = {}
) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const vn = (opts.country ?? 'Vietnam') === 'Vietnam';
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: name,
      bankName: 'NH Thử',
      country: opts.country ?? 'Vietnam',
      currency: vn ? 'VND' : 'USD',
      ...(opts.type === undefined && !vn
        ? {}
        : { organizationType: opts.type ?? 'household' }),
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as Any),
    fyo
  );
  if (vn && !opts.type && opts.status !== null)
    await settings(fyo, {
      householdTaxStatus: {
        status: opts.status ?? 'taxableIncome',
        effectiveFrom: '2026-01-01',
      },
    });
  return fyo;
}

const http = async (fyo: Fyo, req: Any) =>
  (await handleApprovalsRequest(
    {
      method: 'POST',
      query: {},
      headers: { authorization: `Bearer ${TOKEN}` },
      ...req,
    } as Any,
    { getFyo: () => fyo } as Any
  )) as Any;

async function settings(fyo: Fyo, body: Any) {
  const r = await http(fyo, {
    action: 'settings',
    body: {
      ...body,
      approverId: 'Chủ Hộ',
      approverKind: 'human',
      reason: 'thử',
    },
  });
  if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
}

const read = async (fyo: Fyo, tool: string, input: Any) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (fyo: Fyo, tool: string, input: Any) =>
  read(fyo, tool, {
    idempotencyKey: `vn9-owner-${++seq}`,
    agentId: 'agent',
    reason: 'owner money test',
    ...input,
  });
const refused = async (fn: () => Promise<unknown>): Promise<Any> => {
  try {
    await fn();
  } catch (e) {
    return e;
  }
  return null;
};
const decide = {
  decision: 'approve' as const,
  approverId: 'chu',
  approverKind: 'human' as const,
  reason: 'ok',
};

async function post(fyo: Fyo, names: string[]) {
  const req = await write(fyo, 'request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  await decideBatch(fyo, req.batch.id, decide, TOKEN);
  const out = await write(fyo, 'submit_batch', { batchId: req.batch.id });
  if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
}
const draft = (
  fyo: Fyo,
  date: string,
  userRemark: string,
  lines: [string, number][]
) =>
  write(fyo, 'create_draft_journal_entry', {
    date,
    userRemark,
    lines: lines.map(([account, v]) => ({
      account,
      ...(v > 0 ? { debit: M(v) } : { credit: M(-v) }),
    })),
  });
async function je(
  fyo: Fyo,
  date: string,
  remark: string,
  lines: [string, number][]
) {
  const d = await draft(fyo, date, remark, lines);
  await post(fyo, [d.name]);
  return d.name as string;
}
async function owner(
  fyo: Fyo,
  kind: string,
  amount: number,
  date: string,
  more: Any = {}
) {
  const r = await write(fyo, TOOL, {
    kind,
    amount: M(amount),
    date,
    account: '1121',
    ...more,
  });
  await post(fyo, [r.journalEntry.name]);
  return r.journalEntry.name as string;
}
/** Cancels a posted entry with its own approval. */
async function cancel(fyo: Fyo, name: string) {
  const req = await write(fyo, 'request_approval', {
    schemaName: 'JournalEntry',
    name,
    action: 'cancel',
  });
  const r = await http(fyo, {
    id: req.approval?.id ?? req.id,
    action: 'decide',
    body: decide,
  });
  if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
  return write(fyo, 'cancel_document', { schemaName: 'JournalEntry', name });
}
/** Revenue 1,500 m and goods 900 m: the example's books. */
async function trading(name: string) {
  const fyo = await company(name);
  await je(fyo, '2026-03-10', 'Bán hàng', [
    ['1121', 1500],
    ['5111', -1500],
  ]);
  await je(fyo, '2026-03-11', 'Giá vốn', [
    ['632', 900],
    ['1561', -900],
  ]);
  return fyo;
}
const book = (fyo: Fyo, id: string, range = YEAR) =>
  read(fyo, 'get_accounting_book', { book: id, ...range });
const figures = async (fyo: Fyo) => {
  const c = await book(fyo, 'VN-S2c-HKD');
  const total = (k: string) =>
    c.sections
      .find((s: Any) => s.key === k)
      ?.rows.filter((r: Any) => r.kind !== 'entry')
      .map((r: Any) => r.cells.amount)[0];
  const st = await read(fyo, 'get_household_income_settlement', {
    year: 2026,
  });
  return {
    revenue: total('revenue'),
    costs: total('costs'),
    pit: st.codes['13'],
    due: st.reduction.stillDue,
    ties: [...c.checks, ...st.checks].every((x: Any) => x.ties),
    book: c,
    settlement: st,
  };
};
const importLines = async (fyo: Fyo, rows: [string, number, string][]) => {
  const out = await write(fyo, 'import_bank_statement', {
    account: '1121',
    content: [
      'date,amount,description',
      ...rows.map(([d, v, text]) => `${d},${v * 1e6},${text}`),
    ].join('\n'),
    mapping: { date: 'date', amount: 'amount', description: 'description' },
  });
  return out;
};
const lineOf = async (fyo: Fyo, text: string) =>
  (
    (await fyo.db.getAllRaw('BankStatementLine', {
      fields: ['name', 'status', 'journalEntry'],
      filters: { description: text },
    })) as Any[]
  )[0];

test('the owner’s money: four kinds, none a cost, and the books say so', async (t) => {
  const fyo = await trading('Hộ Thử A');
  const before = await figures(fyo);
  await owner(fyo, 'putIn', 50, '2026-02-01');
  const out = await owner(fyo, 'takenOut', 30, '2026-04-01', {
    account: '1121',
  });
  await owner(fyo, 'personalSpending', 5, '2026-05-01', {
    note: 'Tiền học của con',
  });
  await owner(fyo, 'ownerPay', 20, '2026-06-01');
  const f = await figures(fyo);
  t.deepEqual(
    [f.revenue, f.costs, f.pit, f.due, f.ties],
    [M(1500), M(900), M(90), M(63), true],
    'income 600 m, PIT 90 m, 63 m due, every tie holds'
  );
  t.deepEqual(
    [before.costs, before.pit, before.due],
    [f.costs, f.pit, f.due],
    'the same as without the owner’s money'
  );

  const r = await read(fyo, 'get_household_owner_money', YEAR);
  t.equal(r.putIn.total, M(50), 'put in 50 m');
  t.deepEqual(
    [r.takenOut.total, r.takenOut.byKind],
    [
      M(55),
      {
        takenOut: M(30),
        personalSpending: M(5),
        ownerPay: M(20),
        unstated: '0.00',
      },
    ],
    'taken out 55 m, by kind'
  );
  t.deepEqual(
    r.takenOut.documents.map((d: Any) => [d.kind, d.rule]),
    [
      ['takenOut', 'a'],
      ['personalSpending', 'g'],
      ['ownerPay', 'c'],
    ],
    'each with its point of Art. 6(2)'
  );
  t.ok(
    /bảo hiểm bắt buộc của họ thì được trừ/.test(
      r.takenOut.documents[2].words.vi
    ),
    'the owner’s pay: their compulsory insurance can be deducted'
  );
  t.equal(r.toCheck.count, 0, 'nothing to check');
  t.deepEqual(
    [r.toCheck.costs.effect, r.toCheck.revenue.effect],
    [null, null],
    'so no PIT effect'
  );
  t.deepEqual(f.book.beside.putIn, r.putIn, 'S2c-HKD carries the same lists');
  t.notOk(
    f.settlement.notes.some((n: Any) => n.key === 'ownerToCheck'),
    'the settlement says nothing about it'
  );

  const doc = await fyo.doc.getDoc('JournalEntry', out);
  t.equal(doc[OWNER_MONEY_FIELD], 'takenOut', 'the kind is on the entry');
  t.deepEqual(
    (doc.accounts as Any[]).map((a) => [a.account, a.debit.float]),
    [
      ['4111-01 - Chủ hộ rút vốn, chi tiêu riêng', 30e6],
      [(doc.accounts as Any[])[1].account, 0],
    ],
    'Dr 4111-01 / Cr the bank'
  );

  const e = await book(fyo, 'VN-S2e-HKD');
  const rows = e.sections.flatMap((s: Any) =>
    s.rows
      .filter((x: Any) => x.kind === 'entry')
      .map((x: Any) => x.cells.description)
  );
  t.deepEqual(
    rows,
    [
      'Chủ hộ góp vốn',
      'Bán hàng',
      'Chủ hộ rút tiền',
      'Chi tiêu cá nhân, gia đình: Tiền học của con',
      'Tiền công của chủ hộ, thành viên hộ',
    ],
    'S2e-HKD names the owner’s money'
  );
  t.ok(
    e.checks.every((c: Any) => c.ties),
    'S2e-HKD ties'
  );
  await fyo.close();
  t.end();
});

test('booked as costs or revenue: a question, its PIT for all of them, and no figure moved', async (t) => {
  const fyo = await trading('Hộ Thử B');
  await je(fyo, '2026-04-01', 'Chủ hộ rút tiền', [
    ['6422', 30],
    ['1121', -30],
  ]);
  const school = await draft(fyo, '2026-05-01', 'Tiền học của con', [
    ['6422', 5],
    ['1121', -5],
  ]);
  t.equal(school.warnings?.length, 1, 'the draft comes with one warning');
  t.ok(
    /Ask the owner: is this the owner's own money, or the business's\?/.test(
      school.warnings[0]
    ) && school.warnings[0].includes(TOOL),
    'which asks, and names the tool'
  );
  await post(fyo, [school.name]);
  await je(fyo, '2026-06-01', 'Lương chủ hộ', [
    ['6422', 20],
    ['1121', -20],
  ]);
  const f = await figures(fyo);
  t.deepEqual(
    [f.costs, f.pit, f.due, f.ties],
    [M(955), M(81.75), M(57.225), true],
    'still counted until corrected: 81.75 m, 57.225 m'
  );
  const c = f.book.beside.toCheck;
  t.deepEqual(
    [c.count, c.costs.total, c.revenue.total],
    [3, M(55), '0.00'],
    'three to check, 55 m'
  );
  t.deepEqual(
    c.costs.documents.map((d: Any) => d.matched),
    [['chủ hộ'], ['tiền học'], ['chủ hộ']],
    'with the words that matched'
  );
  t.deepEqual(
    c.costs.effect,
    {
      pitAsBooked: M(57.225),
      pitIfAllOwners: M(63),
      difference: M(5.775),
    },
    'PIT as booked and if all of them are the owner’s'
  );
  t.ok(
    /all of them together/.test(c.costs.effectWords.en) &&
      /not tax you owe/.test(c.costs.effectWords.en),
    'the figure says it is for all together and not tax owed'
  );
  t.ok(
    /^Are these/.test(c.costs.words.en) && /không\?/.test(c.costs.words.vi),
    'the list is a question'
  );
  const note = f.settlement.notes.find((n: Any) => n.key === 'ownerToCheck');
  t.ok(
    note &&
      note.words.en.startsWith('3 entries') &&
      /55,000,000/.test(note.words.en),
    'the settlement has one note'
  );
  await fyo.close();
  t.end();
});

test('a cost and a sale: each its own figure, never netted; one entry reads as one', async (t) => {
  const fyo = await trading('Hộ Thử Hai Phía');
  await je(fyo, '2026-04-01', 'Chủ hộ rút tiền', [
    ['6422', 55],
    ['1121', -55],
  ]);
  const one = await figures(fyo);
  const note = one.settlement.notes.find((n: Any) => n.key === 'ownerToCheck');
  t.ok(/^1 entry /.test(note.words.en), 'the settlement: 1 entry');
  await je(fyo, '2026-06-01', 'Chủ hộ nộp tiền', [
    ['1121', 50],
    ['5111', -50],
  ]);
  const c = (await figures(fyo)).book.beside.toCheck;
  t.deepEqual(
    [c.costs.effect.pitAsBooked, c.costs.effect.pitIfAllOwners],
    [M(62.475), M(68.25)],
    'the cost alone: the tax goes up'
  );
  t.deepEqual(
    [c.revenue.effect.pitAsBooked, c.revenue.effect.pitIfAllOwners],
    [M(62.475), M(57.225)],
    'the sale alone: it goes down'
  );
  t.notOk('effect' in c, 'no figure for both together');
  await fyo.close();
  t.end();
});

test('revenue: the owner’s money booked as sales', async (t) => {
  const fyo = await trading('Hộ Thử C');
  await je(fyo, '2026-02-01', 'Chủ hộ nộp tiền', [
    ['1121', 50],
    ['5111', -50],
  ]);
  await je(fyo, '2026-02-02', 'Chủ hộ nộp tiền', [
    ['1121', 7],
    ['711', -7],
  ]);
  await je(fyo, '2026-02-03', 'Bán cho gia đình anh Nam', [
    ['1121', 1],
    ['5111', -1],
  ]);
  const r = (await read(fyo, 'get_household_owner_money', YEAR)).toCheck;
  t.deepEqual(
    [r.revenue.total, r.revenue.documents.length, r.costs.documents.length],
    [M(57), 2, 0],
    'both found; a sale to someone’s family is not'
  );
  t.deepEqual(
    [r.revenue.effect.pitAsBooked, r.revenue.effect.pitIfAllOwners],
    [M(68.355), M(63.105)],
    'only 511 counts in the PIT'
  );
  await fyo.close();
  t.end();
});

test('words that aren’t the owner’s money', (t) => {
  for (const x of [
    'Thuế thu nhập cá nhân tháng 6',
    'Bán cho khách hàng cá nhân',
    'BHXH của chủ hộ tháng 6',
    'Bảo hiểm y tế cho thành viên hộ',
    'Thu hộ tiền hàng',
    'Sửa máy lạnh',
    // Accents count where the text has them (verifier v1 S3).
    'Vận chuyển đi chợ Gia Định',
    'Chú Họ giao hàng',
    'Mua tiền học liệu',
    '',
  ])
    t.deepEqual(ownerWordsIn(x), [], x || '(empty)');
  t.deepEqual(ownerWordsIn('CHU HO RUT TIEN MAT'), ['chủ hộ'], 'bank capitals');
  t.deepEqual(
    ownerWordsIn('CK CHU HO chuyển khoản'),
    ['chủ hộ'],
    'a word without accents, in a text with some'
  );
  t.deepEqual(
    ownerWordsIn('FT26|CHU HO|RUT TIEN'),
    ['chủ hộ'],
    'a bank’s bars'
  );
  t.deepEqual(
    ownerWordsIn('Tiền học của con'.normalize('NFD')),
    ['tiền học'],
    'accents typed as separate marks'
  );
  t.deepEqual(
    ownerWordsIn('Tiền lương và BHXH của chủ hộ'),
    ['chủ hộ'],
    'pay with insurance is asked about'
  );
  t.deepEqual(
    ownerWordsIn('Đồ gia đình', { strongOnly: true }),
    [],
    'a party’s or a buyer’s family is not the owner'
  );
  t.end();
});

test('a party’s own name is taken out of the remark, a bar too (verifier v2)', (t) => {
  t.deepEqual(
    ownerWordsIn(withoutParty('Mua ở Gia Đình, Gia Đình', 'Gia Đình') ?? ''),
    [],
    'each time it is written'
  );
  t.equal(withoutParty('Mua | bán |', '|'), 'mua | bán |', 'and it ends');
  t.end();
});

test('two opening entries start the books: neither is money put in', async (t) => {
  const fyo = await company('Hộ Thử Số Dư');
  const before: string[] = [];
  for (const [account, v] of [
    ['1121', 70],
    ['1111', 30],
  ] as [string, number][]) {
    const d = await write(fyo, 'create_draft_journal_entry', {
      date: '2026-01-01',
      entryType: 'Opening Entry',
      ...(before.length ? { besideOpening: [...before] } : {}),
      userRemark: 'Số dư đầu kỳ',
      lines: [
        { account, debit: M(v) },
        { account: '4111', credit: M(v) },
      ],
    });
    before.push(d.name as string);
    await post(fyo, [d.name]);
  }
  await owner(fyo, 'putIn', 5, '2026-01-01');
  const r = await read(fyo, 'get_household_owner_money', YEAR);
  t.deepEqual(
    [r.putIn.total, r.putIn.documents.length],
    [M(5), 1],
    'only what the owner put in that day'
  );
  await fyo.close();
  t.end();
});

test('insurance through 338x and a bill the owner paid are costs', async (t) => {
  const fyo = await trading('Hộ Thử D');
  await je(fyo, '2026-06-01', 'Trích đóng cho chủ hộ', [
    ['6422', 3],
    ['3383', -3],
  ]);
  const bill = await draft(fyo, '2026-06-02', 'Chủ hộ trả hộ tiền điện', [
    ['6422', 1],
    ['4111', -1],
  ]);
  t.notOk(bill.warnings, 'no warning on a bill the owner paid');
  await post(fyo, [bill.name]);
  const r = await read(fyo, 'get_household_owner_money', YEAR);
  t.equal(r.toCheck.count, 0, 'neither is asked about');
  t.equal(r.putIn.total, M(1), 'the bill the owner paid is money put in');
  await fyo.close();
  t.end();
});

test('only insurance owed (3383, 3384, 3385) is left unasked, not 338 as a whole (verifier v1)', async (t) => {
  const fyo = await trading('Hộ Thử 338');
  const ask = async (account: string, remark: string) => {
    const d = await draft(fyo, '2026-06-01', remark, [
      ['6422', 25],
      [account, -25],
    ]);
    await post(fyo, [d.name]);
    return { name: d.name as string, warned: Boolean(d.warnings) };
  };
  const other = await ask('3388', 'Chi tiêu cá nhân của chủ hộ');
  const union = await ask('3382', 'Đóng góp của chủ hộ');
  const insured = [];
  for (const a of ['3383', '3384', '3385'])
    insured.push(await ask(a, 'Đóng góp của chủ hộ'));
  t.deepEqual(
    [other.warned, union.warned, ...insured.map((x) => x.warned)],
    [true, true, false, false, false],
    'the draft’s warning: 3388 and 3382 asked, insurance not'
  );
  const f = await figures(fyo);
  t.deepEqual(
    f.book.beside.toCheck.costs.documents.map((d: Any) => d.referenceName),
    [other.name, union.name],
    'and the list'
  );
  t.ok(
    f.settlement.notes.some((n: Any) => n.key === 'ownerToCheck'),
    'and the settlement'
  );
  await fyo.close();
  t.end();
});

test('straight on 4111, profit moved into it, and the closing entries', async (t) => {
  const fyo = await trading('Hộ Thử E');
  await je(fyo, '2026-02-01', 'Nộp vốn', [
    ['1121', 40],
    ['4111', -40],
  ]);
  await je(fyo, '2026-02-02', 'Lấy về', [
    ['4111', 10],
    ['1121', -10],
  ]);
  await je(fyo, '2026-02-03', 'Chuyển lợi nhuận', [
    ['4212', 8],
    ['4111', -8],
  ]);
  const r = await read(fyo, 'get_household_owner_money', YEAR);
  t.deepEqual(
    [r.putIn.total, r.takenOut.total, r.takenOut.byKind.unstated],
    [M(40), M(10), M(10)],
    'counted; profit moved into capital is not money put in'
  );
  const e = await book(fyo, 'VN-S2e-HKD');
  const rows = e.sections[0].rows
    .concat(...e.sections.slice(1).map((s: Any) => s.rows))
    .filter((x: Any) => x.kind === 'entry')
    .map((x: Any) => x.cells.description);
  t.ok(
    rows.includes('Chủ hộ góp vốn: Nộp vốn') &&
      rows.includes('Chủ hộ rút tiền: Lấy về'),
    'S2e-HKD says whose, whatever the remark'
  );
  await fyo.close();
  t.end();
});

test('profit paid straight out of cash or the bank is taken out; a move to a tax or a debt is not', async (t) => {
  const fyo = await trading('Hộ Thử 4212');
  const before = await figures(fyo);
  const bank = await je(fyo, '2026-04-01', 'Chi lợi nhuận', [
    ['4212', 12],
    ['1121', -12],
  ]);
  const cash = await je(fyo, '2026-04-02', 'Chi lợi nhuận tiền mặt', [
    ['4212', 3],
    ['1111', -3],
  ]);
  await je(fyo, '2026-04-03', 'Thuế phải nộp', [
    ['4212', 7],
    ['3335', -7],
  ]);
  await je(fyo, '2026-04-04', 'Điều chỉnh', [
    ['1121', 2],
    ['4212', -2],
  ]);
  const f = await figures(fyo);
  const r = await read(fyo, 'get_household_owner_money', YEAR);
  t.deepEqual(
    r.takenOut.documents.map((d: Any) => [
      d.referenceName,
      d.amount,
      d.kind,
      d.rule,
    ]),
    [
      [bank, M(12), null, null],
      [cash, M(3), null, null],
    ],
    'the two paid out, not the tax'
  );
  t.deepEqual(
    [r.takenOut.total, r.takenOut.byKind.unstated, r.putIn.total],
    [M(15), M(15), M(0)],
    'counted once, with no record of what for; money back in is not said to be put in'
  );
  t.ok(
    /profit/.test(r.takenOut.documents[0].words.en) &&
      /lợi nhuận/.test(r.takenOut.documents[0].words.vi),
    'said to be from the profit, not from the owner’s account'
  );
  t.deepEqual(
    [f.revenue, f.costs, f.pit, f.due, f.ties],
    [before.revenue, before.costs, before.pit, before.due, true],
    'no figure of the book or the tax moved'
  );
  await fyo.close();
  t.end();
});

test('costs are asked about only when they can move the tax', async (t) => {
  const asked = async (
    name: string,
    status: string | null,
    later?: [string, string]
  ) => {
    const fyo = await company(name, { status });
    if (later)
      await settings(fyo, {
        householdTaxStatus: { status: later[0], effectiveFrom: later[1] },
      });
    await je(fyo, '2026-03-01', 'Học phí con chủ hộ', [
      ['6422', 5],
      ['1121', -5],
    ]);
    await je(fyo, '2026-03-02', 'Chủ hộ nộp tiền', [
      ['1121', 9],
      ['5111', -9],
    ]);
    const r = await read(fyo, 'get_household_owner_money', YEAR);
    await fyo.close();
    return [
      r.toCheck.costs.documents.length,
      r.toCheck.revenue.documents.length,
      r.toCheck.count,
      r.toCheck.costs.total,
    ];
  };
  t.deepEqual(
    await asked('Hộ TN', 'taxableIncome'),
    [1, 1, 2, M(5)],
    'on taxable income: both'
  );
  t.deepEqual(
    await asked('Hộ TL', 'revenuePercent'),
    [0, 1, 1, M(0)],
    'on % of revenue: only the sale'
  );
  t.deepEqual(
    await asked('Hộ KCT', 'notSubject'),
    [0, 1, 1, M(0)],
    'not subject: only the sale'
  );
  t.deepEqual(
    await asked('Hộ CC', null),
    [1, 1, 2, M(5)],
    'no status yet: both'
  );
  t.deepEqual(
    await asked('Hộ Đổi', 'revenuePercent', ['taxableIncome', '2026-07-01']),
    [1, 1, 2, M(5)],
    'taxable income from July: the year’s costs are asked about'
  );
  t.end();
});

test('a March cost can be answered when taxable income starts in July', async (t) => {
  const fyo = await company('Hộ Trả Lời', { status: 'revenuePercent' });
  await settings(fyo, {
    householdTaxStatus: {
      status: 'taxableIncome',
      effectiveFrom: '2026-07-01',
    },
  });
  const name = await je(fyo, '2026-03-01', 'Học phí con chủ hộ', [
    ['6422', 5],
    ['1121', -5],
  ]);
  await answerHouseholdOwnerMoney(fyo, {
    schemaName: 'JournalEntry',
    name,
    answer: 'business',
    approverId: 'chu',
    approverKind: 'human',
    reason: 'thử',
  });
  const r = await read(fyo, 'get_household_owner_money', YEAR);
  t.deepEqual(
    [r.toCheck.count, r.toCheck.answered.map((d: Any) => d.referenceName)],
    [0, [name]],
    'the answer is taken, as the page asks by the year'
  );
  await fyo.close();
  t.end();
});

test('from a bank line: each way, the wrong way, and the question', async (t) => {
  const fyo = await trading('Hộ Thử F');
  await importLines(fyo, [
    ['2026-07-01', 50, 'CHU HO NOP TIEN'],
    ['2026-07-02', -30, 'RUT TIEN MAT CHU HO'],
    ['2026-07-03', -2, 'TRA TIEN DIEN'],
  ]);
  const inn = await lineOf(fyo, 'CHU HO NOP TIEN');
  const out = await lineOf(fyo, 'RUT TIEN MAT CHU HO');
  const other = await lineOf(fyo, 'TRA TIEN DIEN');
  const s = await read(fyo, 'suggest_matches', { line: inn.name });
  t.deepEqual(
    [s.ownerMoney.tool, s.ownerMoney.kinds, s.ownerMoney.matched],
    [TOOL, ['putIn'], ['chủ hộ']],
    'suggest_matches asks about money in'
  );
  t.deepEqual(
    (await read(fyo, 'suggest_matches', { line: out.name })).ownerMoney.kinds,
    ['takenOut', 'personalSpending', 'ownerPay'],
    'and about money out'
  );
  t.notOk(
    'ownerMoney' in (await read(fyo, 'suggest_matches', { line: other.name })),
    'not about the power bill'
  );
  const wrong = await refused(() =>
    write(fyo, TOOL, { kind: 'putIn', bankLine: out.name })
  );
  t.equal(wrong?.details?.reason, 'OWNER_MONEY_WRONG_WAY', 'the wrong way');
  t.equal((await lineOf(fyo, 'RUT TIEN MAT CHU HO')).status, 'Unreconciled');
  const both = await refused(() =>
    write(fyo, TOOL, { kind: 'takenOut', bankLine: out.name, amount: M(30) })
  );
  t.equal(both?.code, 'VALIDATION_ERROR', 'a bank line gives the amount');

  const a = await write(fyo, TOOL, { kind: 'putIn', bankLine: inn.name });
  t.deepEqual(
    [
      a.journalEntry.date,
      a.kind,
      (await lineOf(fyo, 'CHU HO NOP TIEN')).status,
    ],
    ['2026-07-01', 'putIn', 'Drafted'],
    'the line’s date, and the line is drafted'
  );
  const again = await refused(() =>
    write(fyo, TOOL, { kind: 'putIn', bankLine: inn.name })
  );
  t.equal(again?.code, 'CONFLICT', 'a drafted line is refused');
  const b = await write(fyo, TOOL, {
    kind: 'personalSpending',
    bankLine: out.name,
    note: 'Đi chợ',
  });
  const cost = await write(fyo, 'create_draft_from_bank_line', {
    line: other.name,
    type: 'JournalEntry',
    account: '6422',
  });
  t.notOk(cost.warnings, 'the power bill is a plain cost');
  await post(fyo, [a.journalEntry.name, b.journalEntry.name]);
  const r = await read(fyo, 'get_household_owner_money', YEAR);
  t.deepEqual(
    [r.putIn.total, r.takenOut.byKind.personalSpending, r.toCheck.count],
    [M(50), M(30), 0],
    'posted'
  );
  await fyo.close();
  t.end();
});

test('cancel and redo: the bank line is free again; a closed period is refused first', async (t) => {
  const fyo = await trading('Hộ Thử G');
  await importLines(fyo, [['2026-07-02', -5, 'TIEN HOC CUA CON']]);
  const text = 'TIEN HOC CUA CON';
  const line = await lineOf(fyo, text);
  const bad = await write(fyo, 'create_draft_from_bank_line', {
    line: line.name,
    type: 'JournalEntry',
    account: '6422',
  });
  t.equal(
    bad.warnings?.[0]?.code,
    'MAY_BE_OWNERS_MONEY',
    'drafting it as a cost warns'
  );
  await post(fyo, [bad.draft.name]);
  await write(fyo, 'reconcile_bank_line', {
    line: line.name,
    journalEntry: bad.draft.name,
  });
  t.equal(
    (await read(fyo, 'get_household_owner_money', YEAR)).toCheck.count,
    1,
    'posted as a cost, it is asked about'
  );
  const tied = await refused(() => cancel(fyo, bad.draft.name));
  t.ok(
    tied && /unreconcile/i.test(String(tied.message)),
    'reconciled: the way out is to unreconcile the line first'
  );
  await write(fyo, 'unreconcile_bank_line', { line: line.name });
  await setPeriodLock(fyo, {
    lockDate: '2026-07-31',
    approverId: 'chu',
    approverKind: 'human',
    reason: 'khóa sổ',
  } as Any);
  const locked = await refused(() => cancel(fyo, bad.draft.name));
  t.ok(
    locked && /books are closed up to 2026-07-31/.test(String(locked.message)),
    'a closed period: refused, naming the day'
  );
  const lockedDraft = await write(fyo, TOOL, {
    kind: 'personalSpending',
    bankLine: line.name,
  }).catch((e) => e);
  if (lockedDraft?.journalEntry) {
    const p = await refused(() => post(fyo, [lockedDraft.journalEntry.name]));
    t.ok(p, 'nor does a new one post there');
    await write(fyo, 'discard_draft', {
      schemaName: 'JournalEntry',
      name: lockedDraft.journalEntry.name,
    }).catch(() => null);
  }
  await setPeriodLock(fyo, {
    lockDate: null,
    reopen: true,
    approverId: 'chu',
    approverKind: 'human',
    reason: 'mở lại để sửa',
  } as Any);
  t.equal(
    (
      (await fyo.db.getAllRaw('JournalEntry', {
        fields: ['cancelled'],
        filters: { name: bad.draft.name },
      })) as Any[]
    )[0].cancelled,
    0,
    'nothing was cancelled while it was closed'
  );
  await cancel(fyo, bad.draft.name);
  const redo = await write(fyo, TOOL, {
    kind: 'personalSpending',
    bankLine: line.name,
    note: 'Tiền học của con',
  });
  await post(fyo, [redo.journalEntry.name]);
  await write(fyo, 'reconcile_bank_line', {
    line: line.name,
    journalEntry: redo.journalEntry.name,
  });
  const after = await lineOf(fyo, text);
  t.deepEqual(
    [after.status, after.journalEntry],
    ['Reconciled', redo.journalEntry.name],
    'the same line, reconciled to the new entry'
  );
  const f = await figures(fyo);
  t.deepEqual(
    [f.costs, f.due, f.book.beside.toCheck.count],
    [M(900), M(63), 0],
    'and the figures are right'
  );
  await fyo.close();
  t.end();
});

const PINNED =
  '97d4767c3ff6510794492dfe51ee1d16561889cb35a005ba63521ad87db21e04';
/** A journal entry's posting content, made by hand: same on any day. */
const fixedEntry = (fyo: Fyo, kind?: string) =>
  postingContent({
    schemaName: 'JournalEntry',
    name: 'JE-PIN',
    entryType: 'Journal Entry',
    date: '2026-08-01',
    userRemark: 'Chi phí',
    ...(kind ? { [OWNER_MONEY_FIELD]: kind } : {}),
    accounts: [
      { account: 'A', debit: fyo.pesa(5), credit: fyo.pesa(0) },
      { account: 'B', debit: fyo.pesa(0), credit: fyo.pesa(5) },
    ],
  } as Any);

test('the kind: signed only when set, fixed once written, set by one tool', async (t) => {
  const fyo = await trading('Hộ Thử H');
  const plain = await draft(fyo, '2026-08-01', 'Chi phí', [
    ['6422', 1],
    ['1121', -1],
  ]);
  const before = postingContent(
    (await fyo.doc.getDoc('JournalEntry', plain.name)) as Any
  );
  t.notOk(OWNER_MONEY_FIELD in before, 'an entry without it signs as before');
  // The hash this entry had before the field existed (12f664b9), so an
  // approval given then still matches.
  t.equal(contentHashOf(fixedEntry(fyo)), PINNED, 'its hash is the old one');
  t.notEqual(
    contentHashOf(fixedEntry(fyo, 'takenOut')),
    PINNED,
    'the kind changes the hash'
  );

  const r = await write(fyo, TOOL, {
    kind: 'takenOut',
    amount: M(3),
    date: '2026-08-02',
    account: '1111',
  });
  const name = r.journalEntry.name as string;
  const doc = await fyo.doc.getDoc('JournalEntry', name);
  t.equal(
    postingContent(doc as Any)[OWNER_MONEY_FIELD],
    'takenOut',
    'an entry with it signs it'
  );
  const draftChange = await refused(() =>
    doc.setAndSync(OWNER_MONEY_FIELD, 'ownerPay')
  );
  t.equal(draftChange?.code, 'OWNER_MONEY_KIND_LOCKED', 'fixed on the draft');
  (fyo.doc.docs as Any).delete?.('JournalEntry', name);

  // Changed underneath, the approval no longer covers it.
  const req = await write(fyo, 'request_approval', {
    schemaName: 'JournalEntry',
    name,
  });
  const id = req.approval?.id ?? req.id;
  const ok = await http(fyo, { id, action: 'decide', body: decide });
  t.equal(ok.status, 200, 'approved');
  const raw = (v: string) =>
    fyo.db.update('JournalEntry', { name, [OWNER_MONEY_FIELD]: v } as Any);
  await raw('ownerPay');
  const stale = await refused(() =>
    write(fyo, 'submit_document', { schemaName: 'JournalEntry', name })
  );
  t.equal(stale?.code, 'APPROVAL_STALE', 'a changed kind makes it stale');
  await raw('takenOut');
  await write(fyo, 'submit_document', { schemaName: 'JournalEntry', name });
  const posted = await fyo.doc.getDoc('JournalEntry', name, {
    skipDocumentCache: true,
  });
  const postedChange = await refused(() =>
    posted.setAndSync(OWNER_MONEY_FIELD, 'ownerPay')
  );
  t.equal(postedChange?.code, 'OWNER_MONEY_KIND_LOCKED', 'fixed once posted');
  t.ok(/Cancel it/.test(String(postedChange?.message)), 'with its way out');

  // No other writer can put one on an entry it doesn't describe.
  const bank = (posted.accounts as Any[])[1].account as string;
  const cost = (await fyo.doc.getDoc('JournalEntry', plain.name))
    .accounts as Any[];
  const wrong = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO('2026-08-03'),
    [OWNER_MONEY_FIELD]: 'takenOut',
    accounts: [
      { account: cost[0].account, debit: fyo.pesa(5), credit: fyo.pesa(0) },
      { account: bank, debit: fyo.pesa(0), credit: fyo.pesa(5) },
    ],
  } as Any);
  t.equal(
    (await refused(() => wrong.sync()))?.code,
    'OWNER_MONEY_ENTRY_INVALID',
    'a cost can’t carry the kind'
  );
  const schemas = Object.values(AGENT_TOOLS).filter((x) =>
    JSON.stringify(x.input).includes(OWNER_MONEY_FIELD)
  );
  t.deepEqual(
    schemas.map((x) => x.name),
    [],
    'no tool takes the field as input'
  );
  const unknown = await refused(() =>
    write(fyo, 'create_draft_journal_entry', {
      date: '2026-08-04',
      [OWNER_MONEY_FIELD]: 'putIn',
      lines: [
        { account: '1121', debit: M(1) },
        { account: '4111', credit: M(1) },
      ],
    })
  );
  t.equal(unknown?.code, 'VALIDATION_ERROR', 'the journal tool refuses it');
  await fyo.close();
  t.end();
});

test('the accounts: made once, found by link, and B01 reads them with 4111', async (t) => {
  const fyo = await trading('Hộ Thử I');
  await owner(fyo, 'putIn', 50, '2026-02-01');
  await owner(fyo, 'takenOut', 30, '2026-04-01');
  const one = await ensureHouseholdOwnerAccounts(fyo);
  t.equal(one.created, null, 'nothing made a second time');
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'parentAccount', 'isGroup'],
  })) as Any[];
  const at = (n: string) => rows.find((r) => r.accountNumber === n);
  t.equal(at('4111-01').parentAccount, at('4111').parentAccount, 'beside 4111');
  t.notOk(at('4111').isGroup, '4111 stays an account entries post to');
  const renamed = await refused(() =>
    write(fyo, 'rename_account', {
      account: one.draws,
      newName: '4111-01 - Khác',
    })
  );
  t.ok(renamed, 'the account can’t be renamed away from its link');
  await fyo.close();
  t.end();
});

test('only a household, and no word of it elsewhere', async (t) => {
  for (const [label, opts] of [
    ['an enterprise', { type: 'tt133' }],
    ['a US company', { country: 'United States', type: 'sole-proprietor' }],
  ] as const) {
    const fyo = await company(`Thử ${label}`, opts);
    const no = await refused(() =>
      write(fyo, TOOL, {
        kind: 'putIn',
        amount: '100',
        date: '2026-08-01',
        account: opts.type === 'tt133' ? '1121' : 'Cash',
      })
    );
    t.equal(no?.details?.reason, 'NOT_HOUSEHOLD', `${label}: refused`);
    t.equal(
      (await refused(() => read(fyo, 'get_household_owner_money', YEAR)))
        ?.details?.reason,
      'NOT_HOUSEHOLD',
      `${label}: nothing to read`
    );
    if (opts.type === 'tt133') {
      const d = await draft(fyo, '2026-05-01', 'Tiền học của chủ hộ', [
        ['6422', 5],
        ['1121', -5],
      ]);
      t.notOk('warnings' in d, 'an enterprise’s draft has no warning');
    }
    await fyo.close();
  }
  const fyo = await company('Hộ Thử J');
  const su = await refused(() => write(fyo, 'set_up_owner_accounts', {}));
  t.ok(String(su?.message).includes(TOOL), 'set_up_owner_accounts points here');
  t.deepEqual([...OWNER_MONEY_KINDS].length, 4);
  await fyo.close();
  t.end();
});

test('payroll in a household: a note on the owner’s pay', async (t) => {
  const run = (fyo: Fyo) =>
    write(fyo, 'create_draft_vn_payroll_entry', {
      period: '2026-06',
      payrollDate: '2026-06-30',
      expenseAccount: '6422',
      region: 'I',
      employees: [{ code: 'NV1', grossPay: '20000000', dependants: 0 }],
    });
  const fyo = await company('Hộ Thử K');
  const r = await run(fyo);
  t.ok(
    r.warnings?.length === 1 && /compulsory insurance can/.test(r.warnings[0]),
    'the pay is not a cost, the insurance is'
  );
  await fyo.close();
  const dn = await company('DN Thử K', { type: 'tt133' });
  t.notOk('warnings' in (await run(dn)), 'an enterprise: nothing');
  await dn.close();
  t.end();
});
