/**
 * Issue 413: the list of notes from Frappe Books whose total it worked out
 * wrongly, the entry for one, the owner's word on it, and the warnings on a
 * balance. On a file that v0.31 made and v0.4.73 opened
 * (tests/fixtures/old-notes); every amount here is worked out by hand: goods of
 * 100.00 come back, less the discount, with the tax that the note has.
 */
import { DatabaseManager } from 'backend/database/manager';
import fs from 'fs-extra';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { countLinkedEntries } from 'models/baseModels/Invoice/linkedEntries';
import { registerPostingGate } from 'models/posting/gate';
import os from 'os';
import path from 'path';
import { initializeInstance } from 'setup/initialization';
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import { allowAllPostingGateForTests } from 'tests/helpers';
import { gunzipSync } from 'zlib';
import { invokeAgentTool } from '../invoke';
import { NoteOnList, notesToLookAt } from '../noteTotals';
import { answerNoteTotals } from '../noteTotalsOwner';
import { renderStatement, statementPrintModel } from '../print/statementPdf';

const FILES = path.join(__dirname, '../../tests/fixtures/old-notes');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-note-list-'));
const opened: Fyo[] = [];
const owner = {
  approverId: 'Sample Owner',
  approverKind: 'human' as const,
  reason: 'synthetic test',
};
let calls = 0;

async function open(version: string) {
  const file = path.join(tmp, `${opened.length}.books.db`);
  fs.writeFileSync(
    file,
    gunzipSync(fs.readFileSync(path.join(FILES, `${version}.books.db.gz`)))
  );
  const fyo = new Fyo({
    DatabaseDemux: class extends DatabaseManager {
      constructor() {
        super();
        this.backupInTests = true;
      }
    },
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  registerPostingGate(fyo, allowAllPostingGateForTests);
  await initializeInstance(file, false, '', fyo);
  opened.push(fyo);
  return fyo;
}

async function tool<T>(fyo: Fyo, name: string, input: object): Promise<T> {
  return (await invokeAgentTool(fyo, name, input)).result as T;
}
const listOf = async (fyo: Fyo, party?: string) =>
  (
    await tool<{ notes: NoteOnList[] }>(
      fyo,
      'get_note_totals',
      party ? { party } : {}
    )
  ).notes;

const statementOf = (fyo: Fyo, party: string) =>
  tool<{
    closing: string;
    notesInDoubt?: { notes: { note: string; words: string }[] };
  }>(fyo, 'get_party_statement', {
    party,
    fromDate: '2025-04-01',
    toDate: '2030-12-31',
  });

const draft = (fyo: Fyo, input: object) =>
  tool<{ name: string }>(fyo, 'create_draft_journal_entry', {
    ...input,
    idempotencyKey: `note-totals-${++calls}`,
    agentId: 'agent',
    reason: 'test',
  });

async function post(fyo: Fyo, name: string) {
  const entry = await fyo.doc.getDoc('JournalEntry', name);
  await entry.submit();
  return entry;
}

type Expected = [
  state: NoteOnList['state'],
  paper: string,
  right: string,
  off: string | null,
  raises: boolean,
  /** The party's line of the entry. */
  entry: [side: 'debit' | 'credit', amount: string] | null
];
const EXPECTED: Record<string, Expected> = {
  'two taxes': [
    'toCorrect',
    '100.00',
    '118.00',
    '218.00',
    true,
    ['credit', '218.00'],
  ],
  'three taxes': [
    'toCorrect',
    '101.00',
    '119.00',
    '18.00',
    false,
    ['credit', '18.00'],
  ],
  'two taxes, 10 off': [
    'toCorrect',
    '90.00',
    '108.00',
    '198.00',
    true,
    ['credit', '198.00'],
  ],
  dollars: [
    'toCorrect',
    '100.00',
    '118.00',
    '18139.78',
    true,
    ['credit', '18139.78'],
  ],
  'paid and refunded': [
    'toCorrect',
    '100.00',
    '118.00',
    '218.00',
    true,
    ['credit', '218.00'],
  ],
  'paid the rest': [
    'toCorrect',
    '100.00',
    '118.00',
    '218.00',
    true,
    ['credit', '218.00'],
  ],
  supplier: [
    'toCorrect',
    '100.00',
    '118.00',
    '218.00',
    true,
    ['debit', '218.00'],
  ],
  'one tax, 10 off': [
    'gaveTooMuch',
    '117.25',
    '97.25',
    null,
    false,
    ['debit', '20.00'],
  ],
  'three taxes, 10 off': [
    'gaveTooMuch',
    '111.00',
    '109.00',
    null,
    false,
    ['debit', '2.00'],
  ],
  'supplier, 10 off': [
    'gaveTooMuch',
    '117.25',
    '97.25',
    null,
    false,
    ['credit', '20.00'],
  ],
  'changed by hand': ['unproven', '90.00', '107.25', null, false, null],
};

test('a file that v0.4.73 opened: every wrong note is on the list, and nothing else', async (t) => {
  const fyo = await open('v031-opened');
  const list = await listOf(fyo);
  t.deepEqual(
    list.map(({ party }) => party).sort(),
    Object.keys(EXPECTED).sort(),
    'not the right one, and not the cancelled one'
  );
  for (const its of list) {
    const [state, paper, right, off, raises, entry] = EXPECTED[its.party];
    t.deepEqual(
      [its.state, its.paper, its.right, its.balanceOff, its.raisesBalance],
      [state, paper, right, off, raises],
      `${its.party}: ${state}`
    );
    const line = its.entry?.input.lines[0];
    t.deepEqual(
      line && [line.party, line.debit ?? line.credit, !!line.debit],
      entry ? [its.party, entry[1], entry[0] === 'debit'] : undefined,
      `${its.party}: ${entry ? `${entry[0]} ${entry[1]}` : 'no entry'}`
    );
  }
  const firstOther = list.findIndex(({ raisesBalance }) => !raisesBalance);
  t.ok(
    list.slice(firstOther).every(({ raisesBalance }) => !raisesBalance),
    'those that raise a balance come first'
  );
  for (const party of ['paid and refunded', 'paid the rest'])
    t.deepEqual(
      (({ given, right, left }) => [given, right, left])(
        list.find((its) => its.party === party)!.left!
      ),
      ['100.00', '118.00', '18.00'],
      `${party}: 18 is still theirs`
    );
  t.equal(
    list.filter(({ left }) => left).length,
    2,
    'and nothing is said of it where nothing was given back'
  );
  t.end();
});

test('the entry puts the balance right, and the note leaves the list', async (t) => {
  const fyo = await open('v031-opened');
  // [party, the statement before, after]: 472 less 118, and so on.
  const cases: [string, string, string][] = [
    ['two taxes', '572.00', '354.00'],
    ['three taxes', '375.00', '357.00'],
    ['two taxes, 10 off', '552.00', '354.00'],
    ['dollars', '47596.12', '29456.34'],
    ['paid and refunded', '200.00', '-18.00'],
    ['paid the rest', '200.00', '-18.00'],
    ['one tax, 10 off', '301.75', '321.75'],
  ];
  const register = () =>
    tool<object>(fyo, 'get_gst_register', {
      kind: 'sales',
      fromDate: '2025-04-01',
      toDate: '2026-03-31',
    });
  const before = await register();
  for (const [party, was, is] of cases) {
    const st = await statementOf(fyo, party);
    t.equal(st.closing, was, `${party}: ${was} before`);
    t.equal(st.notesInDoubt?.notes.length, 1, `${party}: and it says so`);
    const [its] = await listOf(fyo, party);
    const { name } = await draft(fyo, its.entry!.input);
    t.equal(
      (await listOf(fyo, party)).length,
      1,
      `${party}: a draft does nothing`
    );
    const entry = await post(fyo, name);
    const now = await statementOf(fyo, party);
    t.equal(now.closing, is, `${party}: ${is} after`);
    t.equal(now.notesInDoubt, undefined, `${party}: nothing in doubt`);
    t.deepEqual(await listOf(fyo, party), [], `${party}: off the list`);
    if (party !== 'three taxes') continue;
    await entry.cancel();
    t.equal((await listOf(fyo, party)).length, 1, 'cancelled: on it again');
  }
  t.deepEqual(await register(), before, "India's register doesn't change");
  t.end();
});

test('a printed statement says that the balance is under review, until it is not', async (t) => {
  const fyo = await open('v031-opened');
  const print = async (party: string, language: 'en' | 'vi' | 'pl') => {
    const model = await statementPrintModel(fyo, {
      party,
      fromDate: '2025-04-01',
      toDate: '2030-12-31',
      language,
    });
    return (await renderStatement(model)).texts.join(' ');
  };
  const [its] = await listOf(fyo, 'two taxes');
  for (const [language, words] of [
    ['en', 'This balance is under review'],
    ['vi', 'Số dư này đang được kiểm tra'],
    ['pl', 'To saldo jest sprawdzane'],
  ] as const) {
    const texts = await print('two taxes', language);
    t.ok(texts.includes(words), `${language}: under review`);
    t.ok(texts.split(words)[1].includes(its.note), `${language}: which note`);
    t.notOk((await print('one tax', language)).includes(words), 'not another');
  }
  await post(fyo, (await draft(fyo, its.entry!.input)).name);
  t.notOk(
    (await print('two taxes', 'en')).includes('under review'),
    'nor once it is put right'
  );
  t.end();
});

test('the CSV says it too, and only from the day of the note', async (t) => {
  const fyo = await open('v031-opened');
  const [its] = await listOf(fyo, 'two taxes');
  const before = new Date(Date.parse(`${its.date}T00:00:00Z`) - 86400000);
  const at = (toDate: string) =>
    tool<{ csv: string; notesInDoubt?: object }>(fyo, 'get_party_statement', {
      party: 'two taxes',
      fromDate: '2025-04-01',
      toDate,
      format: 'csv',
    });
  const day = await at(its.date);
  t.ok(
    day.csv.includes(`${its.date},Balance under review,${its.note},`),
    'the day of the note'
  );
  const earlier = await at(before.toISOString().slice(0, 10));
  t.notOk(earlier.csv.includes('under review'), 'the day before: not in it');
  t.equal(earlier.notesInDoubt, undefined, 'nor said beside it');
  t.end();
});

test('a balance from before the correction says that it is not in it', async (t) => {
  const fyo = await open('v031-opened');
  const [its] = await listOf(fyo, 'two taxes');
  const input = { ...its.entry!.input, date: '2026-05-10' };
  await post(fyo, (await draft(fyo, input)).name);
  type Said = {
    closing: string;
    csv: string;
    notesInDoubt?: {
      note: string;
      notes: { note: string; words: string; correctedOn?: string }[];
    };
  };
  const at = (toDate: string) =>
    tool<Said>(fyo, 'get_party_statement', {
      ...{ party: 'two taxes', fromDate: '2025-04-01', toDate, format: 'csv' },
    });
  const words = `This balance doesn't include the correction of 2026-05-10 for ${its.note}.`;
  const early = await at('2026-05-09');
  t.equal(early.closing, '572.00', 'the day before: the old balance');
  t.deepEqual(
    early.notesInDoubt?.notes.map((n) => [n.note, n.words, n.correctedOn]),
    [[its.note, words, '2026-05-10']],
    'and it says so'
  );
  t.notOk(
    early.notesInDoubt?.note.includes('get_note_totals'),
    'it is settled'
  );
  t.ok(
    early.csv.includes(
      `2026-05-09,Correction of 2026-05-10 not included,${its.note},`
    ),
    'the CSV too'
  );
  const day = await at('2026-05-10');
  t.equal(day.closing, '354.00', 'from its day on: the right one');
  t.equal(day.notesInDoubt, undefined, 'and nothing to say');
  t.equal(
    (await at('2025-11-29')).notesInDoubt,
    undefined,
    'nor before the note'
  );

  const texts = async (language: 'en' | 'vi' | 'pl') => {
    const model = await statementPrintModel(fyo, {
      ...{ party: 'two taxes', fromDate: '2025-04-01', toDate: '2026-05-09' },
      language,
    });
    return (await renderStatement(model)).texts.join(' ');
  };
  const en = await texts('en');
  t.ok(en.includes('include the correction of 2026-05-10 for'), 'on paper');
  t.notOk(en.includes('under review'), 'and not that it is under review');
  t.ok((await texts('vi')).includes('chưa gồm phần điều chỉnh ngày'), 'vi');
  t.ok((await texts('pl')).includes('nie obejmuje poprawki z'), 'pl');

  const late = await tool<Said>(fyo, 'list_overdue', { asOf: '2026-03-31' });
  t.ok(
    late.notesInDoubt?.notes.some((n) => n.words === words),
    'the overdue list as at an earlier day'
  );
  t.deepEqual(await listOf(fyo, 'two taxes'), [], 'nothing left to settle');
  t.end();
});

test('after the correction, what is overdue is what is owed', async (t) => {
  const fyo = await open('v031-opened');
  await fyo.singles.AccountingSettings!.setAndSync(
    'enablePartialPayment',
    true
  );
  const day = { asOf: '2026-06-30' };
  type Item = { party: string; outstanding: string; creditLeft?: string };
  const overdue = async (party: string, side: string) =>
    (
      await tool<{ parties: { party: string; total: string }[] }>(
        fyo,
        'list_overdue',
        { ...day, side }
      )
    ).parties.find((row) => row.party === party)?.total ?? null;
  const call = async (party: string) => {
    const { list } = await tool<{ list: Item[] }>(fyo, 'get_chase_list', {
      ...{ ...day, limit: 20 },
    });
    const its = list.find((row) => row.party === party);
    return its ? [its.outstanding, its.creditLeft ?? null] : null;
  };
  // [party, side, overdue before, after the entry, after the settlement]
  const cases: [string, string, string, string, string][] = [
    ['two taxes', 'receivable', '572.00', '372.00', '354.00'],
    ['three taxes', 'receivable', '375.00', '375.00', '357.00'],
    ['two taxes, 10 off', 'receivable', '552.00', '372.00', '354.00'],
    ['supplier', 'payable', '572.00', '372.00', '354.00'],
  ];
  for (const [party, side, was, corrected, settled] of cases) {
    const schemaName = side === 'payable' ? 'PurchaseInvoice' : 'SalesInvoice';
    t.equal(await overdue(party, side), was, `${party}: ${was} before`);
    const [its] = await listOf(fyo, party);
    const input = { ...its.entry!.input, date: '2026-05-10' };
    await post(fyo, (await draft(fyo, input)).name);
    t.equal(await overdue(party, side), corrected, `${party}: by the paper`);
    const stored = async () =>
      ((await fyo.doc.getDoc(schemaName, its.invoice)) as Invoice)
        .outstandingAmount!.abs()
        .round();
    t.equal(await stored(), corrected, `${party}: as the invoice says`);
    if (side === 'receivable')
      t.deepEqual(await call(party), [corrected, '18.00'], 'and 18 on account');

    const said = /with amount "([\d.]+)"/.exec(its.entry!.note);
    t.ok(
      its.entry!.input.userRemark.endsWith(
        `18.00 INR of it stays on account for invoice ${its.invoice}, which still shows that much too much open.`
      ),
      'and the entry says it itself'
    );
    t.equal(said?.[1], '18.00', `${party}: the agent is told of the 18`);
    const settlement = await tool<{ name: string }>(
      fyo,
      'create_draft_settlement',
      {
        ...{ party, date: '2026-05-11' },
        invoices: [{ schemaName, name: its.invoice, amount: said![1] }],
        ...{ idempotencyKey: `settle-413-${++calls}`, agentId: 'agent' },
        reason: 'test',
      }
    );
    await post(fyo, settlement.name);
    t.equal(await overdue(party, side), settled, `${party}: ${settled} then`);
    t.equal(await stored(), settled, `${party}: and on the invoice`);
    if (side === 'receivable')
      t.deepEqual(await call(party), [settled, null], 'nothing on account');
  }
  for (const party of ['paid and refunded', 'paid the rest']) {
    const [its] = await listOf(fyo, party);
    t.notOk(its.entry!.note.includes('create_draft_settlement'), party);
    const input = { ...its.entry!.input, date: '2026-05-10' };
    await post(fyo, (await draft(fyo, input)).name);
    t.equal(await overdue(party, 'receivable'), null, `${party}: owes nothing`);
    t.equal((await statementOf(fyo, party)).closing, '-18.00', 'and has 18');
  }
  t.end();
});

test('the wrong way round and too high: the entry says what the invoice does not show', async (t) => {
  const fyo = await open('v031-more-opened');
  const overdue = async (party: string, side: string) =>
    (
      await tool<{ parties: { party: string; total: string }[] }>(
        fyo,
        'list_overdue',
        { asOf: '2026-06-30', side }
      )
    ).parties.find((row) => row.party === party)?.total ?? null;
  // The note is 98.00: goods of 80.00 and 18.00 of tax. Its paper says 120.00.
  // [party, side, open on the invoice, owed]
  const cases: [string, 'receivable' | 'payable', string, string][] = [
    ['wrong way, too high', 'receivable', '272.00', '294.00'],
    ['supplier, wrong way, too high', 'payable', '272.00', '294.00'],
    ['wrong way, too high, paid', 'receivable', '0.00', '22.00'],
  ];
  for (const [party, side, shown, owed] of cases) {
    const [its] = await listOf(fyo, party);
    t.deepEqual([its.paper, its.right], ['120.00', '98.00'], party);
    const { input, note } = its.entry!;
    t.ok(
      input.userRemark.endsWith(
        ` Its paper gives 120.00 INR, and 98.00 INR is right: tell the ${
          side === 'receivable' ? 'customer' : 'supplier'
        }. After this entry the statement is right; invoice ${
          its.invoice
        } itself shows 22.00 INR less open than is owed.`
      ),
      'the entry says it'
    );
    t.ok(
      note.includes(
        `Before you draft this, tell the owner: ${party} will expect to owe that much less`
      ),
      'and the agent, that they are told first'
    );
    t.ok(
      note.includes(`with \`links\` to ${its.invoice} and not to the note`),
      'and how to book the rest'
    );
    t.equal(
      note.includes('create_draft_payment'),
      shown !== '0.00',
      'and what the invoice shows, if anything'
    );
    await post(fyo, (await draft(fyo, { ...input, date: '2026-05-10' })).name);
    const stored = async () =>
      ((await fyo.doc.getDoc(its.schemaName, its.invoice)) as Invoice)
        .outstandingAmount!.abs()
        .round();
    t.equal(await stored(), shown, `the invoice shows ${shown}`);
    t.equal((await statementOf(fyo, party)).closing, owed, `owed: ${owed}`);
    t.equal(await overdue(party, side), owed, 'and overdue');

    // As advised.
    if (shown !== '0.00') {
      const { payment } = await tool<{ payment: { name: string } }>(
        fyo,
        'create_draft_payment',
        {
          ...{ invoiceType: its.schemaName, invoice: its.invoice },
          ...{ amount: shown, date: '2026-05-12', cashAccount: 'Cash' },
          ...{ paymentMethod: 'Cash', reason: 'test', agentId: 'agent' },
          idempotencyKey: `rest-413-${++calls}`,
        }
      );
      await (await fyo.doc.getDoc('Payment', payment.name)).submit();
    }
    const [into, from] =
      side === 'receivable' ? ['debit', 'credit'] : ['credit', 'debit'];
    const rest = await draft(fyo, {
      date: '2026-05-12',
      links: [{ schemaName: its.schemaName, name: its.invoice }],
      lines: [
        { account: 'Cash', [into]: '22.00' },
        { account: input.lines[0].account, party, [from]: '22.00' },
      ],
    });
    await post(fyo, rest.name);
    t.equal(await stored(), '0.00', 'then nothing is open');
    t.equal((await statementOf(fyo, party)).closing, '0.00', 'nor owed');
    t.equal(await overdue(party, side), null, 'nor overdue');
  }

  const [dollars] = await listOf(fyo, 'dollars, wrong way, too high');
  t.ok(
    dollars.entry!.input.userRemark.includes(
      'paper gives 120.00 USD, and 98.00 USD is right: tell the customer. After this entry the statement is right; invoice'
    ),
    'dollars: in the currency of the invoice'
  );
  t.match(
    dollars.entry!.note,
    /Ask the accountant how to book the rest/,
    'and no entry'
  );
  t.end();
});

test('without partial payments: the whole invoice is settled once it is paid', async (t) => {
  for (const paidFirst of [false, true]) {
    const fyo = await open('v031-opened');
    const party = 'two taxes';
    const [its] = await listOf(fyo, party);
    const theirs = its.entry!.input.lines[0].account;
    const settle = () =>
      tool<{ name: string }>(fyo, 'create_draft_settlement', {
        ...{ party, date: '2026-05-11' },
        invoices: [{ schemaName: its.schemaName, name: its.invoice }],
        ...{ idempotencyKey: `whole-413-${++calls}`, agentId: 'agent' },
        reason: 'test',
      });
    const pay = async () =>
      post(
        fyo,
        (
          await draft(fyo, {
            date: '2026-05-09',
            lines: [
              { account: 'Cash', debit: '354.00' },
              { account: theirs, party, credit: '354.00' },
            ],
          })
        ).name
      );
    const correct = async () => {
      const input = { ...its.entry!.input, date: '2026-05-10' };
      await post(fyo, (await draft(fyo, input)).name);
    };
    const when = paidFirst ? 'paid before the entry' : 'paid after it';
    if (paidFirst) await pay();
    await correct();
    if (!paidFirst) {
      try {
        await settle();
        t.fail('not before it is paid');
      } catch (error) {
        t.match(String(error), /less than the/, 'not before it is paid');
      }
      await pay();
    }
    await post(fyo, (await settle()).name);
    const invoice = (await fyo.doc.getDoc(
      its.schemaName,
      its.invoice
    )) as Invoice;
    t.ok(invoice.outstandingAmount!.isZero(), `${when}: nothing open`);
    t.equal((await statementOf(fyo, party)).closing, '0.00', when);
    const { parties } = await tool<{ parties: { party: string }[] }>(
      fyo,
      'list_overdue',
      { asOf: '2026-06-30' }
    );
    t.notOk(
      parties.some((row) => row.party === party),
      `${when}: nothing overdue`
    );
  }
  t.end();
});

test('whom to call, and how a customer pays: the same warning', async (t) => {
  const fyo = await open('v031-opened');
  type Said = { notesInDoubt?: { notes: { party: string }[] } };
  const at = { asOf: '2026-03-31' };
  const partiesOf = async (name: string, input: object) =>
    (
      (await tool<Said>(fyo, name, { ...at, ...input })).notesInDoubt?.notes ??
      []
    )
      .map(({ party }) => party)
      .sort();
  t.ok((await partiesOf('get_chase_list', {})).includes('two taxes'), 'chase');
  t.notOk(
    (await partiesOf('get_chase_list', {})).includes('supplier'),
    'customers only'
  );
  const behaviour = 'get_payment_behaviour';
  const one = { party: 'two taxes' };
  t.deepEqual(await partiesOf(behaviour, one), ['two taxes'], 'one customer');
  t.deepEqual(await partiesOf(behaviour, { party: 'one tax' }), [], 'not each');
  t.deepEqual(
    await partiesOf(behaviour, { side: 'payable' }),
    ['supplier', 'supplier, 10 off'],
    'suppliers'
  );
  t.end();
});

test("the agent sends the owner to the page, and doesn't take the answer", async (t) => {
  const fyo = await open('v031-opened');
  for (const { state, words } of await listOf(fyo)) {
    t.ok(words.includes('on the page "Notes from Frappe Books"'), state);
    t.notOk(/say so here/i.test(words), 'a chat is not the page');
  }
  t.end();
});

test('overdue: the list names the notes of its side', async (t) => {
  const fyo = await open('v031-opened');
  const partiesOf = async (side: string) =>
    (
      await tool<{ notesInDoubt: { notes: { party: string }[] } }>(
        fyo,
        'list_overdue',
        { asOf: '2026-03-31', side }
      )
    ).notesInDoubt.notes
      .map(({ party }) => party)
      .sort();
  const suppliers = ['supplier', 'supplier, 10 off'];
  t.deepEqual(await partiesOf('payable'), suppliers, 'suppliers');
  t.deepEqual(
    await partiesOf('receivable'),
    Object.keys(EXPECTED)
      .filter((party) => !suppliers.includes(party))
      .sort(),
    'customers'
  );
  t.end();
});

test('an entry since the note may have been for it: it is shown first', async (t) => {
  const fyo = await open('v031-opened');
  const [its] = await listOf(fyo, 'two taxes');
  t.deepEqual(its.clearedBefore, [], 'nothing yet');
  // By hand, and tied to nothing.
  const { links: _, ...input } = its.entry!.input;
  void _;
  const { name } = await draft(fyo, input);
  await post(fyo, name);
  const [again] = await listOf(fyo, 'two taxes');
  t.deepEqual(
    again.clearedBefore.map((row) => [row.schemaName, row.name]),
    [['JournalEntry', name]],
    'the entry is named'
  );
  t.deepEqual(
    (await listOf(fyo, 'three taxes'))[0].clearedBefore,
    [],
    "and not for another customer's note"
  );
  t.end();
});

test("the owner's word puts a note aside, and can be taken back", async (t) => {
  const fyo = await open('v031-opened');
  const [its] = await listOf(fyo, 'one tax, 10 off');
  const say = (state: string, answer: string) =>
    answerNoteTotals(
      fyo,
      {
        notes: [{ schemaName: its.schemaName, note: its.note, state }],
        answer,
      },
      owner
    );
  const refused = async (state: string, answer: string, why: string) => {
    try {
      await say(state, answer);
      t.fail(why);
    } catch (error) {
      t.match(String(error), /Nothing was saved/, why);
    }
  };
  await refused('gaveTooMuch', 'right', 'not an answer to this one');
  await refused('toCorrect', 'corrected', 'the owner saw another state');
  // The clock is a year ahead now, and right again when it is taken back.
  const now = Date.now();
  pinClock(new Date(now + 365 * 24 * 3600e3).toISOString());
  const all = await say('gaveTooMuch', 'kept');
  const answered = all.find(({ note }) => note === its.note)!;
  t.deepEqual(
    [answered.answer?.answer, answered.answer?.by, answered.answer?.reason],
    ['kept', owner.approverId, owner.reason],
    'the owner still sees it, with what was said'
  );
  t.deepEqual(await listOf(fyo, its.party), [], 'the agent does not');
  t.equal(
    (await statementOf(fyo, its.party)).notesInDoubt,
    undefined,
    'and the balance is not in doubt'
  );
  await refused('gaveTooMuch', 'corrected', 'answered already');
  pinClock(new Date(now).toISOString());
  await say('gaveTooMuch', 'open');
  t.equal((await listOf(fyo, its.party)).length, 1, 'taken back: on it again');
  t.end();
});

test('issue 384 does not name such an entry among those that do not count', async (t) => {
  const fyo = await open('v031-opened');
  const [its] = await listOf(fyo, 'two taxes');
  const load = async (name: string) =>
    (await fyo.doc.getDoc('SalesInvoice', name)) as Invoice;
  const [note, invoice] = [await load(its.note), await load(its.invoice)];
  const notCounted = async () =>
    (await countLinkedEntries(note, invoice, [note], new Map())).not.map(
      ({ name }) => name
    );
  // On the note's day: a later one is named as later.
  const input = { ...its.entry!.input, date: '2025-11-30' };
  await post(fyo, (await draft(fyo, input)).name);
  t.deepEqual(await notCounted(), [], 'left out');
  const cash = 'Cash';
  const lines = [input.lines[0], { account: cash, debit: '218.00' }];
  const other = await draft(fyo, { ...input, lines });
  await post(fyo, other.name);
  t.deepEqual(await notCounted(), [other.name], 'another account: named');
  t.end();
});

test('a file opened now: the mended notes are listed until the owner has seen them', async (t) => {
  const fyo = await open('v031');
  const list = await listOf(fyo);
  const mended = list.filter(({ state }) => state === 'mended');
  t.deepEqual(
    mended.map(({ party, paper, right, difference }) => [
      party,
      paper,
      right,
      difference,
    ]),
    [
      ['two taxes', '100.00', '118.00', '18.00'],
      ['three taxes', '101.00', '119.00', '18.00'],
      ['two taxes, 10 off', '90.00', '108.00', '18.00'],
      ['dollars', '100.00', '118.00', '18.00'],
      ['paid and refunded', '100.00', '118.00', '18.00'],
      ['paid the rest', '100.00', '118.00', '18.00'],
      ['supplier', '100.00', '118.00', '18.00'],
    ].sort(
      (a, b) =>
        mended.findIndex(({ party }) => party === a[0]) -
        mended.findIndex(({ party }) => party === b[0])
    ),
    'each with both totals'
  );
  t.ok(
    mended.every(({ entry }) => !entry),
    'and no entry'
  );
  t.deepEqual(
    mended
      .filter(({ left }) => left)
      .map(({ party }) => party)
      .sort(),
    ['paid and refunded', 'paid the rest'],
    'what is still theirs'
  );
  t.equal(
    (await statementOf(fyo, 'two taxes')).notesInDoubt,
    undefined,
    'their balance is right'
  );
  const say = (notes: NoteOnList[]) =>
    answerNoteTotals(fyo, { notes, answer: 'seen' }, owner);
  try {
    await say(list);
    t.fail('one that gave too much needs its own answer');
  } catch (error) {
    t.match(String(error), /Nothing was saved/, 'not with the others');
  }
  t.equal((await listOf(fyo)).length, list.length, 'and nothing was saved');
  await say(mended);
  t.deepEqual(
    (await listOf(fyo)).map(({ state }) => state),
    ['gaveTooMuch', 'gaveTooMuch', 'gaveTooMuch'],
    'all seen at once'
  );
  t.deepEqual(
    list.filter(({ state }) => state !== 'mended').map(({ state }) => state),
    ['gaveTooMuch', 'gaveTooMuch', 'gaveTooMuch'],
    'the others gave too much'
  );
  t.end();
});

test('v0.37, and a file with nothing wrong', async (t) => {
  const fyo = await open('v037');
  const list = await notesToLookAt(fyo);
  t.deepEqual(
    Object.fromEntries(
      list.map((its) => [its.party, [its.state, its.difference]])
    ),
    {
      'two percentages': ['discountsCancel', '1.00'],
      'fixed and a percentage': ['gaveTooMuch', '4.00'],
    },
    'the two that are wrong, and not the right one'
  );
  t.end();
});

test('close', async () => {
  for (const fyo of opened) await fyo.close().catch(() => undefined);
  fs.removeSync(tmp);
});
