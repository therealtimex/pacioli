/**
 * Pacioli (Spike 07 r2): a party's loyalty program that has expired or is
 * used up does not stop a sales invoice from saving or posting headless.
 *
 * Frappe Books' desktop app showed a toast in Invoice.validate for such a
 * program (a warning, never a block). Headless, that branch imported the
 * Vue toast and threw ("Unexpected token '<'") until Spike 07 removed it, so
 * the core could not save an invoice for such a party. The invoice takes the
 * program from the party by formula.
 *
 * On submit:
 * - an expired program awards nothing (createLoyaltyPointEntry checks toDate);
 * - a used-up program (used >= maximumUse) awards nothing either (#16:
 *   Frappe Books awarded points here, checking only isEnabled and toDate;
 *   createLoyaltyPointEntry now checks maximumUse too);
 * - a live program awards points (the control): 0.5 x 4000 = 2000;
 * - #16: earning goes by the invoice's date (an invoice dated within an
 *   ended program earns, though posted later), and a redemption that
 *   posted is always recorded, also after its program ended.
 */
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { Doc } from 'fyo/model/doc';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const daysFromToday = (d: number) => {
  const x = new Date();
  x.setDate(x.getDate() + d);
  return x;
};

async function pointsOf(party: string) {
  const entries = (await fyo.db.getAll(ModelNameEnum.LoyaltyPointEntry, {
    fields: ['invoice', 'loyaltyPoints'],
    filters: { customer: party },
  })) as { invoice: string; loyaltyPoints: number }[];
  return {
    entries: entries.length,
    total: entries.reduce((s, e) => s + Number(e.loyaltyPoints), 0),
  };
}

async function program(
  name: string,
  values: { fromDate: Date; toDate: Date; maximumUse?: number; used?: number }
) {
  const lp = fyo.doc.getNewDoc(ModelNameEnum.LoyaltyProgram, {
    name,
    isEnabled: true,
    expenseAccount: 'Loyalty Expense',
    ...values,
  });
  await lp.append('collectionRules', {
    tierName: 'Silver',
    collectionFactor: 0.5,
    minimumTotalSpent: 1,
  });
  await lp.sync();
  if (values.used !== undefined) {
    // `used` is read-only in the schema; the core counts it up on submit.
    await fyo.db.update(ModelNameEnum.LoyaltyProgram, {
      name,
      used: values.used,
    });
  }
}

async function partyOn(partyName: string, programName: string) {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: partyName, role: 'Customer' })
    .sync();
  const party = await fyo.doc.getDoc(ModelNameEnum.Party, partyName);
  await party.setAndSync('loyaltyProgram', programName);
}

async function draftFor(party: string): Promise<Doc> {
  const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    account: 'Debtors',
    party,
    date: new Date(),
  });
  await sinv.set('party', party);
  await sinv.append('items', { item: 'Loyalty Pen', rate: 4000, quantity: 1 });
  return sinv;
}

test('loyalty: masters', async (t) => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Loyalty Pen',
      rate: 4000,
      for: 'Both',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: 'Loyalty Expense',
      rootType: 'Expense',
      parentAccount: 'Indirect Expenses',
      isGroup: false,
    })
    .sync();
  await program('Expired Program', {
    fromDate: daysFromToday(-40),
    toDate: daysFromToday(-10),
  });
  await program('Used Up Program', {
    fromDate: daysFromToday(-40),
    toDate: daysFromToday(30),
    maximumUse: 1,
    used: 1,
  });
  await program('Live Program', {
    fromDate: daysFromToday(-40),
    toDate: daysFromToday(30),
  });
  await partyOn('Expired Member', 'Expired Program');
  await partyOn('Used Up Member', 'Used Up Program');
  await partyOn('Live Member', 'Live Program');
  t.pass('programs and parties');
});

const CASES = [
  {
    party: 'Expired Member',
    prog: 'Expired Program',
    points: 0,
    entries: 0,
    why: 'an expired program awards nothing',
  },
  {
    party: 'Used Up Member',
    prog: 'Used Up Program',
    points: 0,
    entries: 0,
    why: 'a used-up program awards nothing (#16)',
  },
  {
    party: 'Live Member',
    prog: 'Live Program',
    points: 2000,
    entries: 1,
    why: 'a live program awards 0.5 x 4000',
  },
] as const;

for (const { party, prog, points, entries, why } of CASES) {
  test(`loyalty: ${prog}: a draft saves and posts`, async (t) => {
    const sinv = await draftFor(party);
    t.equal(
      sinv.loyaltyProgram,
      prog,
      'the invoice takes the program from the party'
    );
    let saved = 'saved';
    try {
      await sinv.sync();
    } catch (err) {
      saved = `threw: ${String((err as Error)?.message ?? err).slice(0, 120)}`;
    }
    t.equal(saved, 'saved', 'the draft saves');
    let submitted = 'submitted';
    try {
      await sinv.submit();
    } catch (err) {
      submitted = `threw: ${String((err as Error)?.message ?? err).slice(
        0,
        120
      )}`;
    }
    t.equal(submitted, 'submitted', 'it submits');
    const ledger = await fyo.db.count(ModelNameEnum.AccountingLedgerEntry, {
      filters: { referenceName: sinv.name! },
    });
    t.equal(ledger, 2, 'two ledger rows (debtors, income)');
    const pts = await pointsOf(party);
    t.equal(
      pts.entries,
      entries,
      `${why}: ${entries} loyalty point entr${entries === 1 ? 'y' : 'ies'}`
    );
    t.equal(pts.total, points, `${why}: ${points} points`);
  });
}

// #16 (verifier-2 r9): the invoice's date decides earning; a redemption
// that posted is always recorded.
test('loyalty: an invoice dated within an ended program, posted later, earns', async (t) => {
  await partyOn('Late Poster', 'Expired Program'); // ended 10 days ago
  const sinv = await draftFor('Late Poster');
  await sinv.set('date', daysFromToday(-20)); // within it
  await sinv.sync();
  await sinv.submit();
  const pts = await pointsOf('Late Poster');
  t.deepEqual(
    [pts.entries, pts.total],
    [1, 2000],
    'dated 20 days ago, within the program: 0.5 x 4000 = 2000, though posted after it ended'
  );
});

test('loyalty: a redemption posted after its program ended is still recorded', async (t) => {
  await program('Shortened Program', {
    fromDate: daysFromToday(-40),
    toDate: daysFromToday(30),
  });
  await partyOn('Redeemer', 'Shortened Program');
  const earn = await draftFor('Redeemer');
  await earn.sync();
  await earn.submit();
  t.equal((await pointsOf('Redeemer')).total, 2000, '2000 earned');

  const redeem = await draftFor('Redeemer');
  await redeem.set('redeemLoyaltyPoints', true);
  await redeem.set('loyaltyPoints', 50);
  await redeem.sync();
  // The program is ended after the redemption was drafted (and approved).
  const lp = await fyo.doc.getDoc(ModelNameEnum.LoyaltyProgram, 'Shortened Program');
  await lp.setAndSync('toDate', daysFromToday(-1));
  let submitted = 'submitted';
  try {
    await redeem.submit();
  } catch (err) {
    submitted = `threw: ${String((err as Error)?.message ?? err).slice(0, 120)}`;
  }
  t.equal(submitted, 'submitted', 'the redemption posts');
  const pts = await pointsOf('Redeemer');
  t.deepEqual(
    [pts.entries, pts.total],
    [2, 1950],
    'its -50 is recorded: 2000 - 50 (it cannot be redeemed again)'
  );
});

closeTestFyo(fyo, __filename);
