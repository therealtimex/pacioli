/**
 * Issue 317: a journal entry on a credit or debit note
 * (models/baseModels/JournalEntry/journalRefunds.ts). A refund posted on
 * account is tied to its note, or the entry is the refund itself; every
 * other entry on a note stays refused. Each case runs for a customer's
 * credit note and a supplier's debit note. Synthetic company, parties and
 * figures (rule 9).
 */
import { knexOf } from 'agent-tools/tests/dbFailures';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { planReturnRepair } from 'models/posting/returnRepair';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import test, { Test } from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';

const fyo = getTestFyo();
const SI = ModelNameEnum.SalesInvoice;
const PI = ModelNameEnum.PurchaseInvoice;
const JE = ModelNameEnum.JournalEntry;
const PAY = ModelNameEnum.Payment;
const EXCEEDS = 'JOURNAL_REFERENCE_EXCEEDS_OUTSTANDING';
const USD_BANK = 'Tài khoản USD 317';
const twin = (side: Side) => `${side === SI ? '131' : '331'} khác 317`;

type Side = ModelNameEnum.SalesInvoice | ModelNameEnum.PurchaseInvoice;
type Row = Record<string, unknown>;
type Link = { linkedType: string; linkedName: string };

const accounts = new Map<string, string>();
const at = (code: string) => {
  const name = accounts.get(code);
  if (!name) throw new Error(`no account ${code}`);
  return name;
};
const own = (side: Side) => at(side === SI ? '131' : '331');

/** A row of the entry: `amount` on the side that pays the party back. */
const back = (side: Side, amount: number, row: Row): Row => ({
  ...row,
  [side === SI ? 'debit' : 'credit']: fyo.pesa(amount),
});
const forth = (side: Side, amount: number, row: Row): Row => ({
  ...row,
  [side === SI ? 'credit' : 'debit']: fyo.pesa(amount),
});
const party = (side: Side, name: string): Row => ({
  account: own(side),
  party: name,
});
const against = (doc: Doc): Row => ({
  referenceType: doc.schemaName,
  referenceName: doc.name,
});

async function newParty(side: Side, tag: string) {
  const name = `${side === SI ? 'Khách' : 'NCC'} ${tag}`;
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name,
      role: side === SI ? 'Customer' : 'Supplier',
    })
    .sync();
  return name;
}

async function entry(
  rows: Row[],
  links: Link[] = [],
  day = '2026-03-12',
  entryType = 'Journal Entry'
) {
  const doc = fyo.doc.getNewDoc(JE, {
    entryType,
    date: parseCalendarDate(day),
    accounts: rows,
    links,
  } as DocValueMap);
  await doc.sync();
  return doc;
}

async function post(doc: Doc) {
  await doc.submit();
  return doc;
}

/** A sale or purchase of `amount`, paid by `paid`, and returned whole. */
async function noteOf(
  side: Side,
  name: string,
  amount: number,
  opts: { paid?: number; tax?: string } = {}
) {
  const gross = opts.tax ? amount * 1.1 : amount;
  const inv = fyo.doc.getNewDoc(side, {
    party: name,
    account: own(side),
    date: parseCalendarDate('2026-03-01'),
    items: [
      { item: 'Dịch vụ', rate: fyo.pesa(amount), quantity: 1, tax: opts.tax },
    ],
  } as DocValueMap) as Invoice;
  await inv.sync();
  await inv.submit();
  await post(await payment(side, name, opts.paid ?? gross, inv, false));
  const note = withReturnReason(
    (await (
      (await fyo.doc.getDoc(side, inv.name!, {
        skipDocumentCache: true,
      })) as Invoice
    ).getReturnDoc()) as Invoice
  );
  await note.set('date', parseCalendarDate('2026-03-05'));
  await note.sync();
  await note.submit();
  return note;
}

/** A payment of an invoice (`refund` false), or a refund, of a note or not. */
async function payment(
  side: Side,
  name: string,
  amount: number,
  of: Doc | null,
  refund = true,
  day = refund ? '2026-03-10' : '2026-03-02'
) {
  const out = (side === SI) === refund;
  const doc = fyo.doc.getNewDoc(PAY, {
    party: name,
    date: parseCalendarDate(day),
    paymentType: out ? 'Pay' : 'Receive',
    paymentMethod: 'Cash',
    account: out ? at('1111') : own(side),
    paymentAccount: out ? own(side) : at('1111'),
    amount: fyo.pesa(amount),
    ...(of ? { for: [{ ...against(of), amount: fyo.pesa(amount) }] } : {}),
  } as DocValueMap);
  await doc.sync();
  return doc;
}

const refundEntry = (side: Side, name: string, amount: number) =>
  entry(
    [
      back(side, amount, party(side, name)),
      forth(side, amount, { account: at('1111') }),
    ],
    [],
    '2026-03-10',
    'Bank Entry'
  );

/**
 * What the repair of old return postings would change: the note's rows are
 * written with their old, negative signs, planned, and put back.
 */
async function rebuilt(note: Doc) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['name', 'debit', 'credit'],
    filters: { referenceType: note.schemaName, referenceName: note.name! },
  })) as { name: string; debit: string; credit: string }[];
  // Past the ledger's guard, as an old version left them.
  const knex = await knexOf(fyo);
  const write = async (old: boolean) => {
    for (const { name, debit, credit } of rows)
      await knex(ModelNameEnum.AccountingLedgerEntry)
        .where({ name })
        .update({
          debit: old ? fyo.pesa(credit).neg().store : debit,
          credit: old ? fyo.pesa(debit).neg().store : credit,
        });
  };
  await write(true);
  const plan = await planReturnRepair(fyo);
  await write(false);
  if (plan.repaired.length !== 1 || plan.repaired[0].name !== note.name)
    throw new Error(`${note.name!} was not the one to repair`);
  return plan.outstanding;
}

const linkTo = (doc: Doc): Link => ({
  linkedType: doc.schemaName,
  linkedName: doc.name!,
});

const tie = (
  side: Side,
  name: string,
  note: Doc,
  refund: Doc,
  amount: number,
  day?: string
) =>
  entry(
    [
      forth(side, amount, party(side, name)),
      back(side, amount, { ...party(side, name), ...against(note) }),
    ],
    [linkTo(refund)],
    day
  );

async function owes(doc: Doc) {
  const [row] = (await fyo.db.getAllRaw(doc.schemaName, {
    fields: ['outstandingAmount'],
    filters: { name: doc.name! },
  })) as Row[];
  return Number(row.outstandingAmount);
}

/** Debit less credit on an account, for one party when given. */
async function balance(account: string, name?: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { account, reverted: false, ...(name ? { party: name } : {}) },
  })) as Row[];
  return rows.reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0);
}

/** The party's stored outstanding against its ledger, both ways of adding. */
async function partyTies(t: Test, side: Side, name: string, expected: number) {
  const doc = await fyo.doc.getDoc(ModelNameEnum.Party, name, {
    skipDocumentCache: true,
  });
  const ledger = await balance(own(side), name);
  t.deepEqual(
    [Number((doc.outstandingAmount as Money).round(0)), ledger],
    [expected, side === SI ? expected : expected ? -expected : 0],
    `${name}: outstanding ${expected}, as its ledger`
  );
}

async function refused(
  t: Test,
  what: string,
  code: string,
  run: () => Promise<unknown>,
  words?: RegExp
) {
  try {
    await run();
    t.fail(`${what}: not refused`);
  } catch (err) {
    const { code: got, message } = err as { code?: string; message: string };
    t.equal(got, code, `${what}: ${code}${got === code ? '' : ` ${message}`}`);
    if (words) t.match(message, words, `${what}: its words`);
  }
}

async function setPartial(on: boolean) {
  await fyo.singles.AccountingSettings!.setAndSync('enablePartialPayment', on);
}

test('setup: a TT133 company, held taxes, a USD bank account', async (t) => {
  await setupVietnam(fyo);
  for (const { name } of (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { isGroup: false },
  })) as { name: string }[])
    accounts.set(name.split(' - ')[0], name);
  const [bank] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['parentAccount'],
    filters: { name: at('1111') },
  })) as Row[];
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: USD_BANK,
      rootType: 'Asset',
      accountType: 'Bank',
      parentAccount: bank.parentAccount,
      isGroup: false,
      currency: 'USD',
    } as DocValueMap)
    .sync();
  for (const side of [SI, PI] as Side[]) {
    const [like] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['rootType', 'accountType', 'parentAccount'],
      filters: { name: own(side) },
    })) as Row[];
    await fyo.doc
      .getNewDoc(ModelNameEnum.Account, {
        ...like,
        name: twin(side),
        isGroup: false,
      } as DocValueMap)
      .sync();
  }
  await fyo.singles.AccountingSettings!.setAndSync({
    exchangeGainAccount: at('515'),
    exchangeLossAccount: at('635'),
  } as DocValueMap);
  for (const [name, account, payment_account] of [
    ['Giữ bán 10', at('3388'), at('33311')],
    ['Giữ mua 10', at('1388'), at('1331')],
  ])
    await fyo.doc
      .getNewDoc(ModelNameEnum.Tax, {
        name,
        details: [{ account, payment_account, rate: 10 }],
      })
      .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Dịch vụ',
      rate: fyo.pesa(1000000),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: at('5113'),
      expenseAccount: at('6422'),
    })
    .sync();
  await setPartial(false);
  t.ok(at('131') && at('331'));
});

for (const side of [SI, PI] as Side[]) {
  const s = side === SI ? 'credit note' : 'debit note';
  const sign = side === SI ? 1 : -1;

  for (const kind of [PAY, JE])
    test(`${s}: a ${kind} on account is tied, and untied`, async (t) => {
      const name = await newParty(side, `tie ${kind}`);
      const note = await noteOf(side, name, 1100000);
      t.equal(await owes(note), -1100000, 'the note owes 1,100,000 back');
      const refund = await post(
        kind === PAY
          ? await payment(side, name, 1100000, null)
          : await refundEntry(side, name, 1100000)
      );
      t.equal(await owes(note), -1100000, 'refunded on account: still owed');
      const cash = await balance(at('1111'));

      const draft = await tie(side, name, note, refund, 1100000);
      t.equal(await owes(note), -1100000, 'a draft tie changes nothing');
      await draft.submit();
      t.equal(await owes(note), 0, 'tied: nothing is owed back');
      await partyTies(t, side, name, 0);
      t.equal(await balance(at('1111')), cash, 'and no money moved');
      t.deepEqual(
        await rebuilt(note),
        [],
        'the outstanding rebuilt from what settled it is the same'
      );

      await refused(
        t,
        'the tied refund cancelled',
        'JOURNAL_REFUND_TIED',
        async () => (await fyo.doc.getDoc(kind, refund.name!)).cancel(),
        new RegExp(`Cancel ${draft.name!} first, then ${refund.name!}`)
      );
      await refused(
        t,
        'the tied note cancelled',
        'INVOICE_SETTLED_BY_JOURNAL_ENTRY',
        async () =>
          (
            await fyo.doc.getDoc(side, note.name!, { skipDocumentCache: true })
          ).cancel(),
        new RegExp(draft.name!)
      );
      await refused(t, 'a second tie of it', EXCEEDS, () =>
        tie(side, name, note, refund, 1100000)
      );

      await draft.cancel();
      t.equal(await owes(note), -1100000, 'the tie cancelled: owed again');
      await partyTies(t, side, name, 0);
      await (
        await fyo.doc.getDoc(kind, refund.name!, { skipDocumentCache: true })
      ).cancel();
      await partyTies(t, side, name, -1100000);
    });

  test(`${s}: parts, with partial payments off and on`, async (t) => {
    const name = await newParty(side, 'parts');
    const note = await noteOf(side, name, 1100000);
    const first = await post(await payment(side, name, 400000, null));
    const second = await post(await payment(side, name, 700000, null));
    await refused(
      t,
      'off: a tie leaving some of its refund',
      'JOURNAL_REFERENCE_PARTIAL',
      () => tie(side, name, note, second, 300000),
      /only part of the .*1\.100\.000/
    );
    await refused(
      t,
      'more than the refund was',
      'JOURNAL_REFUND_LEFT',
      () => tie(side, name, note, first, 1100000),
      /only .*400\.000.* isn't tied yet/
    );
    await post(await tie(side, name, note, first, 400000));
    t.equal(await owes(note), -700000, 'off: a tie of all of a refund posts');
    await post(await tie(side, name, note, second, 700000));
    t.equal(await owes(note), 0, 'and the second one closes the note');
    await partyTies(t, side, name, 0);

    await setPartial(true);
    const other = await noteOf(side, name, 1000000);
    const third = await post(await payment(side, name, 900000, null));
    const a = await tie(side, name, other, third, 300000);
    const b = await tie(side, name, other, third, 700000);
    await a.submit();
    t.equal(await owes(other), -700000, 'on: a part of a refund');
    await refused(t, 'a draft that no longer fits', 'JOURNAL_REFUND_LEFT', () =>
      b.submit()
    );
    await setPartial(false);
  });

  test(`${s}: what a tie refuses`, async (t) => {
    const name = await newParty(side, 'refusals');
    const else_ = await newParty(side, 'someone else');
    const note = await noteOf(side, name, 1100000);
    const small = await noteOf(side, name, 200000);
    const refund = await post(await payment(side, name, 1100000, null));
    const draftRefund = await payment(side, name, 1100000, null);
    const theirs = await post(await payment(side, else_, 1100000, null));
    const advance = await post(await payment(side, name, 1100000, null, false));
    const onNote = await post(await payment(side, name, 200000, small));
    const RETURN = 'JOURNAL_REFERENCE_RETURN';
    const line = back(side, 1100000, {
      ...party(side, name),
      ...against(note),
    });
    const other = forth(side, 1100000, party(side, name));

    await refused(t, 'no link', RETURN, () => entry([line, other]));
    await refused(t, 'two links', RETURN, () =>
      entry([line, other], [linkTo(refund), linkTo(advance)])
    );
    await refused(t, 'a link that is no refund', RETURN, () =>
      entry([line, other], [linkTo(small)])
    );
    await refused(t, 'the other line on another party', RETURN, () =>
      entry([line, forth(side, 1100000, party(side, else_))], [linkTo(refund)])
    );
    await refused(t, 'written off', RETURN, () =>
      entry(
        [
          line,
          forth(side, 1100000, { account: at(side === SI ? '711' : '811') }),
        ],
        [linkTo(refund)]
      )
    );
    await refused(t, 'a small bank line, the rest written off', RETURN, () =>
      entry([
        line,
        forth(side, 1000, { account: at('1111') }),
        forth(side, 1099000, { account: at(side === SI ? '711' : '811') }),
      ])
    );
    const cash = forth(side, 1100000, { account: at('1111') });
    await refused(
      t,
      "the note's line on another account",
      'JOURNAL_REFERENCE_ACCOUNT',
      () => entry([{ ...line, account: twin(side) }, cash])
    );
    await refused(
      t,
      "the note's line on another party",
      'JOURNAL_REFERENCE_PARTY',
      () => entry([{ ...line, party: else_ }, cash])
    );
    await refused(t, 'cash both ways', RETURN, () =>
      entry([
        line,
        forth(side, 1200000, { account: at('1111') }),
        back(side, 100000, { account: at('1111') }),
      ])
    );
    await refused(t, 'the wrong side', 'JOURNAL_REFERENCE_SIDE', () =>
      entry(
        [
          forth(side, 1100000, { ...party(side, name), ...against(note) }),
          back(side, 1100000, party(side, name)),
        ],
        [linkTo(refund)]
      )
    );
    await refused(t, 'more than is owed back', EXCEEDS, () =>
      tie(side, name, small, refund, 1100000)
    );
    await refused(t, 'a draft refund', 'JOURNAL_LINK_DRAFT', () =>
      tie(side, name, note, draftRefund, 1100000)
    );
    await refused(t, "another party's", 'JOURNAL_REFUND_PARTY', () =>
      tie(side, name, note, theirs, 1100000)
    );
    await refused(
      t,
      'an advance',
      'JOURNAL_REFUND_DIRECTION',
      () => tie(side, name, note, advance, 1100000),
      side === SI ? /paid nothing out/ : /brought nothing in/
    );
    const noCash = await post(
      await entry([
        back(side, 1100000, party(side, name)),
        forth(side, 1100000, { account: at(side === SI ? '5111' : '6422') }),
      ])
    );
    await refused(
      t,
      'an entry that moved no money',
      'JOURNAL_REFUND_DIRECTION',
      () => tie(side, name, note, noCash, 1100000)
    );
    const mixed = await post(
      await entry([
        forth(side, 1100000, party(side, name)),
        forth(side, 100000, { account: at('1111') }),
        back(side, 1200000, { account: at(side === SI ? '6422' : '5111') }),
      ])
    );
    await refused(
      t,
      'money moved, the account the other way',
      'JOURNAL_REFUND_DIRECTION',
      () => tie(side, name, note, mixed, 1100000)
    );
    await refused(
      t,
      'a refund that names its note',
      'JOURNAL_REFUND_LEFT',
      () => tie(side, name, note, onNote, 1100000),
      /nothing of .* is left/
    );
    await refused(
      t,
      'dated before the refund',
      'JOURNAL_REFUND_DATE',
      () => tie(side, name, note, refund, 1100000, '2026-03-09'),
      /2026-03-10/
    );
    await post(await tie(side, name, note, refund, 1100000, '2026-03-10'));
    t.equal(await owes(note), 0, 'on the day of the refund it posts');

    const gone = await post(await payment(side, name, 200000, null));
    await gone.cancel();
    const again = await noteOf(side, name, 200000);
    await refused(t, 'cancelled', 'JOURNAL_REFUND_NOT_POSTED', () =>
      tie(side, name, again, gone, 200000)
    );
  });

  test(`${s}: an entry that is the refund itself`, async (t) => {
    const name = await newParty(side, 'itself');
    const note = await noteOf(side, name, 1300000);
    const doc = await post(
      await entry([
        back(side, 1300000, { ...party(side, name), ...against(note) }),
        forth(side, 1300000, { account: at('1111') }),
      ])
    );
    t.equal(await owes(note), 0, 'from a bank account: nothing left');
    await partyTies(t, side, name, 0);
    t.deepEqual(await rebuilt(note), [], 'and it rebuilds the same');

    const small = await noteOf(side, name, 200000);
    const before = await post(await payment(side, name, 50000, null));
    const naming = await post(
      await entry(
        [
          back(side, 200000, { ...party(side, name), ...against(small) }),
          forth(side, 200000, { account: at('1111') }),
        ],
        [linkTo(before)]
      )
    );
    await before.cancel();
    t.ok(before.cancelled, 'a payment it only links is not tied by it');
    await naming.cancel();
    await doc.cancel();
    t.equal(await owes(note), -1300000, 'cancelled: owed again');

    // 100 USD bought at 12,000, then paid at 13,000 (or received at 13,000).
    const usd = (foreign: 'foreignDebit' | 'foreignCredit', rate: number) => ({
      account: USD_BANK,
      [foreign]: 100,
      exchangeRate: rate,
    });
    if (side === SI)
      await post(
        await entry(
          [
            usd('foreignDebit', 12000),
            { account: at('1111'), credit: fyo.pesa(1200000) },
          ],
          [],
          '2026-03-06'
        )
      );
    const gain = await balance(at('515'));
    const foreign = await post(
      await entry([
        back(side, 1300000, { ...party(side, name), ...against(note) }),
        usd(side === SI ? 'foreignCredit' : 'foreignDebit', 13000),
      ])
    );
    t.equal(await owes(note), 0, 'from a USD account: nothing left');
    t.equal(
      (await balance(at('515'))) - gain,
      side === SI ? -100000 : 0,
      'the exchange difference is the USD account’s only'
    );
    await foreign.cancel();
  });

  test(`${s}: tax held until payment moves with the tie`, async (t) => {
    const name = await newParty(side, 'held');
    const [held, due] = side === SI ? ['3388', '33311'] : ['1388', '1331'];
    const tax = side === SI ? 'Giữ bán 10' : 'Giữ mua 10';
    const moved = async () => [await balance(at(held)), await balance(at(due))];
    const start = await moved();
    const since = async () => (await moved()).map((v, i) => v - start[i]);

    const note = await noteOf(side, name, 1000000, { tax });
    t.deepEqual(
      await since(),
      [100000 * sign, -100000 * sign],
      'after the note'
    );
    const first = await post(await payment(side, name, 400000, null));
    const second = await post(await refundEntry(side, name, 700000));
    t.deepEqual(
      await since(),
      [100000 * sign, -100000 * sign],
      'refunded on account: it stays'
    );
    const a = await tie(side, name, note, first, 400000);
    t.equal((a.accounts as Doc[]).length, 4, 'the draft shows the tax lines');
    await a.submit();
    t.deepEqual(
      await since(),
      [63636 * sign, -63636 * sign],
      '400,000 of 1,100,000 tied: its part'
    );
    const b = await post(await tie(side, name, note, second, 700000));
    t.deepEqual(await since(), [0, 0], 'all tied: both are cleared');
    await b.cancel();
    await a.cancel();
    t.deepEqual(
      await since(),
      [100000 * sign, -100000 * sign],
      'both ties cancelled: back as after the note'
    );

    await post(await payment(side, name, 1100000, note));
    t.deepEqual(await since(), [0, 0], 'the same as a payment on the note');
  });
}

test('opening balances are no refund', async (t) => {
  const name = await newParty(PI, 'opening');
  const note = await noteOf(PI, name, 1100000);
  const opening = await post(
    await entry(
      [
        back(PI, 1100000, party(PI, name)),
        forth(PI, 1100000, { account: at('1111') }),
      ],
      [],
      '2026-03-06',
      'Opening Entry'
    )
  );
  await refused(t, 'an opening entry', 'JOURNAL_REFUND_DIRECTION', () =>
    tie(PI, name, note, opening, 1100000)
  );
});

closeTestFyo(fyo, __filename);
