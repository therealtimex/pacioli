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
import { redeemableLoyaltyPoints } from 'models/helpers';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo, withReturnReason } from 'tests/helpers';
import { Doc } from 'fyo/model/doc';
import { toCalendarDate } from 'utils/dates';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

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
  // #60 (lead): the program's end is judged by the invoice's date. A
  // redemption dated within the program posts after the end and is
  // recorded (#16); one dated after the end is refused at submit. Until
  // #60 this test posted a redemption dated today after the end moved to
  // yesterday.
  await program('Shortened Program', {
    fromDate: daysFromToday(-40),
    toDate: daysFromToday(30),
  });
  await partyOn('Redeemer', 'Shortened Program');
  const earn = await draftFor('Redeemer');
  await earn.set('date', daysFromToday(-3));
  await earn.sync();
  await earn.submit();
  t.equal((await pointsOf('Redeemer')).total, 2000, '2000 earned');

  const within = await draftFor('Redeemer');
  await within.set('date', daysFromToday(-3));
  await within.set('redeemLoyaltyPoints', true);
  await within.set('loyaltyPoints', 50);
  await within.sync();
  const after = await draftFor('Redeemer');
  await after.set('redeemLoyaltyPoints', true);
  await after.set('loyaltyPoints', 50);
  await after.sync();
  // The program is ended after both were drafted (and approved).
  const lp = await fyo.doc.getDoc(ModelNameEnum.LoyaltyProgram, 'Shortened Program');
  await lp.setAndSync('toDate', daysFromToday(-1));
  const submit = async (doc: Doc) => {
    try {
      await doc.submit();
      return 'submitted';
    } catch (err) {
      return `threw: ${String((err as Error)?.message ?? err).slice(0, 160)}`;
    }
  };
  t.equal(await submit(within), 'submitted', 'the redemption dated within the program posts');
  const refused = await submit(after);
  t.ok(refused.includes('ended on'), `the one dated after the end is refused (#60): ${refused}`);
  const pts = await pointsOf('Redeemer');
  t.deepEqual(
    [pts.entries, pts.total],
    [2, 1950],
    'its -50 is recorded: 2000 - 50 (it cannot be redeemed again); the refused one records nothing'
  );
});

// #16 (lead core2-task r3): points follow cancels and returns; an invoice
// dated before the program starts posts and earns nothing.
async function postedSale(party: string, quantity: number, rate: number) {
  const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    account: 'Debtors',
    party,
    date: new Date(),
  });
  await sinv.set('party', party);
  await sinv.append('items', { item: 'Loyalty Pen', rate, quantity });
  await sinv.sync();
  await sinv.submit();
  return sinv;
}
async function returnOf(sinv: Doc, quantity?: number) {
  const ret = (withReturnReason(await (sinv as Any).getReturnDoc())) as Doc;
  if (quantity !== undefined) {
    await (ret.items as Doc[])[0].set('quantity', -quantity);
  }
  await ret.sync();
  await ret.submit();
  return ret;
}
const partyPoints = async (party: string) =>
  Number(await fyo.getValue(ModelNameEnum.Party, party, 'loyaltyPoints'));

test('loyalty: a cancelled invoice gives back the points it earned', async (t) => {
  await partyOn('Canceller', 'Live Program');
  const sinv = await postedSale('Canceller', 1, 4000);
  t.equal(await partyPoints('Canceller'), 2000, '2000 earned');
  await sinv.cancel();
  const pts = await pointsOf('Canceller');
  t.deepEqual(
    [pts.entries, pts.total, await partyPoints('Canceller')],
    [2, 0, 0],
    'cancelled: a -2000 entry next to the +2000; the party has 0'
  );
});

test('loyalty: a full credit note takes back all the points', async (t) => {
  await partyOn('Full Returner', 'Live Program');
  const sinv = await postedSale('Full Returner', 1, 4000);
  const ret = await returnOf(sinv);
  const pts = await pointsOf('Full Returner');
  t.deepEqual(
    [pts.entries, pts.total, await partyPoints('Full Returner')],
    [2, 0, 0],
    'the whole invoice returned: -2000'
  );
  await ret.cancel();
  t.equal(await partyPoints('Full Returner'), 2000, 'the credit note cancelled: the 2000 are back');
});

test('loyalty: partial returns take back their share, exactly in total', async (t) => {
  await partyOn('Part Returner', 'Live Program');
  // 3 pens at 1000: 0.5 x 3000 = 1500 points.
  const sinv = await postedSale('Part Returner', 3, 1000);
  t.equal(await partyPoints('Part Returner'), 1500, '1500 earned');
  await returnOf(sinv, 1);
  t.equal(await partyPoints('Part Returner'), 1000, 'one of three returned: -500');
  const second = await returnOf(sinv, 1);
  t.equal(await partyPoints('Part Returner'), 500, 'two of three: -500 more (cumulative 1000)');
  await second.cancel();
  t.equal(await partyPoints('Part Returner'), 1000, 'the second return cancelled: +500');
  const sinvNow = await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, sinv.name!, { skipDocumentCache: true });
  await returnOf(sinvNow);
  t.equal(await partyPoints('Part Returner'), 0, 'the rest returned: exactly 0 left');
});

test('loyalty: an invoice dated before the program starts posts and earns nothing', async (t) => {
  await program('Future Program', {
    fromDate: daysFromToday(10),
    toDate: daysFromToday(60),
  });
  await partyOn('Early Bird', 'Future Program');
  const sinv = await draftFor('Early Bird');
  let state = 'submitted';
  try {
    await sinv.sync();
    await sinv.submit();
  } catch (err) {
    state = `threw: ${String((err as Error)?.message ?? err).slice(0, 120)}`;
  }
  t.equal(state, 'submitted', 'it posts (it was refused: "Loyalty program is not yet active")');
  const pts = await pointsOf('Early Bird');
  t.deepEqual([pts.entries, pts.total], [0, 0], 'and earns nothing');
});

test('loyalty: points expire after the invoice date, not the posting day (#16)', async (t) => {
  const lp = fyo.doc.getNewDoc(ModelNameEnum.LoyaltyProgram, {
    name: 'Thirty Day Program',
    isEnabled: true,
    expenseAccount: 'Loyalty Expense',
    fromDate: daysFromToday(-120),
    toDate: daysFromToday(120),
    expiryDuration: 30,
  });
  await lp.append('collectionRules', { tierName: 'Silver', collectionFactor: 0.5, minimumTotalSpent: 1 });
  await lp.sync();
  await partyOn('Late Poster Two', 'Thirty Day Program');
  const sinv = await draftFor('Late Poster Two');
  await sinv.set('date', daysFromToday(-60)); // an old invoice, posted today
  await sinv.sync();
  await sinv.submit();
  const [entry] = (await fyo.db.getAll(ModelNameEnum.LoyaltyPointEntry, {
    fields: ['expiryDate', 'postingDate', 'loyaltyPoints'],
    filters: { customer: 'Late Poster Two' },
  })) as { expiryDate: Date; postingDate: Date; loyaltyPoints: number }[];
  const day = (d: Date) => toCalendarDate(d);
  t.deepEqual(
    [day(entry.postingDate), day(entry.expiryDate), entry.loyaltyPoints],
    [day(daysFromToday(-60)), day(daysFromToday(-30)), 2000],
    'posted 60 days late: the 2000 points expire 30 days after the invoice, not 30 days from today'
  );
  t.equal(
    Number(await fyo.getValue(ModelNameEnum.Party, 'Late Poster Two', 'loyaltyPoints')),
    2000,
    'and count in the balance (expiry is not enforced against today: unchanged)'
  );
});

test('loyalty: a redeeming invoice can be cancelled below its points (#16, agent-dev r8)', async (t) => {
  await partyOn('Redeem Twice', 'Live Program');
  await postedSale('Redeem Twice', 1, 2000); // 0.5 x 2000 = 1000 points
  const redeem = async (points: number) => {
    const sinv = await draftFor('Redeem Twice');
    await sinv.set('redeemLoyaltyPoints', true);
    await sinv.set('loyaltyPoints', points);
    await sinv.sync();
    await sinv.submit();
    return sinv;
  };
  const a = await redeem(500);
  await redeem(300);
  t.equal(await partyPoints('Redeem Twice'), 200, '1000 - 500 - 300 = 200 left');
  let cancelled = 'cancelled';
  try {
    await a.cancel();
  } catch (err) {
    cancelled = `threw: ${String((err as Error)?.message ?? err).slice(0, 120)}`;
  }
  t.equal(cancelled, 'cancelled', 'cancelling A (500) is allowed though only 200 are left');
  t.equal(await partyPoints('Redeem Twice'), 700, 'and its 500 come back: 700');

  const over = await draftFor('Redeem Twice');
  await over.set('redeemLoyaltyPoints', true);
  let refused = 'saved';
  try {
    await over.set('loyaltyPoints', 900);
    await over.sync();
  } catch (err) {
    refused = String((err as Error)?.message ?? err);
  }
  t.ok(/only has 700 points/.test(refused), `a draft redeeming 900 is still refused (${refused.slice(0, 60)})`);
});

test('loyalty: expired points cannot be redeemed; valid ones can (#16, lead r5)', async (t) => {
  const lp = fyo.doc.getNewDoc(ModelNameEnum.LoyaltyProgram, {
    name: 'Ten Day Program',
    isEnabled: true,
    expenseAccount: 'Loyalty Expense',
    fromDate: daysFromToday(-120),
    toDate: daysFromToday(120),
    expiryDuration: 10,
  });
  await lp.append('collectionRules', { tierName: 'Silver', collectionFactor: 0.5, minimumTotalSpent: 1 });
  await lp.sync();
  await partyOn('Expirer', 'Ten Day Program');
  const sale = async (days: number) => {
    const sinv = await draftFor('Expirer');
    await sinv.set('date', daysFromToday(days));
    await sinv.sync();
    await sinv.submit();
  };
  await sale(-60); // 2000, expired 50 days ago
  await sale(-5); // 2000, valid for 5 more days
  const today = toCalendarDate(new Date()) as string;
  t.deepEqual(
    [await redeemableLoyaltyPoints(fyo, 'Expirer', today), await partyPoints('Expirer')],
    [2000, 4000],
    'redeemable today: 2000 (the older 2000 expired); recorded: still 4000'
  );

  const redeem = async (days: number, points: number) => {
    const sinv = await draftFor('Expirer');
    await sinv.set('date', daysFromToday(days));
    await sinv.set('redeemLoyaltyPoints', true);
    let state = 'posted';
    try {
      await sinv.set('loyaltyPoints', points);
      await sinv.sync();
      await sinv.submit();
    } catch (err) {
      state = String((err as Error)?.message ?? err);
    }
    return state;
  };
  t.ok(
    /only has 2000 points/.test(await redeem(0, 3000)),
    'today, 3000: refused, only 2000 can be redeemed'
  );
  t.equal(
    await redeem(-55, 1500),
    'posted',
    'dated 55 days ago, when the older 2000 were valid: 1500 redeemed'
  );
  t.equal(
    await redeemableLoyaltyPoints(fyo, 'Expirer', today),
    2000,
    'that took from the older (now expired) points: today still 2000'
  );
  t.equal(await redeem(0, 2000), 'posted', 'today, 2000: redeemed');
  t.equal(await redeemableLoyaltyPoints(fyo, 'Expirer', today), 0, 'nothing left to redeem');
});

closeTestFyo(fyo, __filename);
