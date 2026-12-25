/**
 * Issue 378, A.1: the books' rate of a currency, for one approval rule
 * (booksRate.ts). Whose decisions lend a rate, which documents, which days.
 * All names and figures are made up (shared rule 9); the company is in USD,
 * its customer in EUR.
 */
import { OWNER } from '../approvalRuleShape';
import { belowBooks, booksRateOf, lineRate } from '../booksRate';
import { parseUnits } from '../decimal';
import type { Company } from './rulesCompany359';
import { rule, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const u = (v: string) => parseUnits(v)!;

/** A posted sale to the EUR customer at `rate`, approved by `by`. */
async function euro(c: Company, rate: string, date: string, by = 'owner') {
  const name = await c.sale(100, {
    party: 'Euro Buyer',
    date,
    exchangeRate: rate,
  });
  await c.decide(await c.ask(name), by);
  await c.post(name);
  return name;
}

const rateOf = (
  c: Company,
  approvers: string[],
  date = '2026-03-02',
  exclude: Any[] = []
) => booksRateOf(c.fyo, 'EUR', date, { approvers }, exclude);

const setUp = (c: Company) =>
  c.tool('create_party', {
    name: 'Euro Buyer',
    role: 'Customer',
    currency: 'EUR',
  });

withCompany(
  '378: a document posted before the rules counts for every rule',
  async (t, c) => {
    await setUp(c);
    const before = await euro(c, '1.10', '2026-03-01');
    await c.rules(rule([c.lan], '1000'));
    const r = await rateOf(c, [c.lan]);
    t.equal(r?.rate, '1.10', 'its rate is the books’ rate');
    t.equal(r?.document.name, before, 'named by its document');
    t.equal(
      await rateOf(c, [c.lan], '2026-03-02', [
        { schemaName: 'SalesInvoice', name: before },
      ]),
      null,
      'not the document being judged'
    );
    t.equal(
      await booksRateOf(c.fyo, 'USD', '2026-03-02', { approvers: [c.lan] }),
      null,
      'the company’s own currency has none'
    );
    t.equal(
      await booksRateOf(c.fyo, 'GBP', '2026-03-02', { approvers: [c.lan] }),
      null,
      'a currency without documents has none'
    );
  }
);

withCompany(
  '378: only a decision by somebody the rule names lends its rate',
  async (t, c) => {
    await setUp(c);
    await c.rules(rule([c.lan, OWNER], null));
    const byOwner = await euro(c, '1.10', '2026-03-01', 'owner');
    const byLan = await euro(c, '2.00', '2026-03-02', c.lan);
    t.equal(
      (await rateOf(c, [OWNER]))?.rate,
      '1.10',
      'the owner’s rule: the owner’s document'
    );
    t.equal(
      (await rateOf(c, [c.lan]))?.document.name,
      byLan,
      'Lan’s rule: Lan’s document'
    );
    t.equal(
      (await rateOf(c, [c.lan, OWNER]))?.rate,
      '2.00',
      'both: the higher'
    );
    t.equal(
      await rateOf(c, [c.minh]),
      null,
      'nobody Minh’s rule names approved one'
    );
    // A mistyped high rate stops counting once its document is cancelled.
    await c.decide(
      await c.ask(byLan, 'SalesInvoice', { action: 'cancel' }),
      c.lan
    );
    await c.tool('cancel_document', {
      schemaName: 'SalesInvoice',
      name: byLan,
    });
    const after = await rateOf(c, [c.lan, OWNER]);
    t.equal(after?.document.name, byOwner, 'cancelled: the next one counts');
    t.equal(await rateOf(c, [c.lan]), null, 'cancelled: Lan’s rule has none');
  }
);

withCompany(
  '378: the days: a window’s highest, else the last one before it',
  async (t, c) => {
    await setUp(c);
    await c.rules(rule([OWNER], null));
    const old = await euro(c, '5.00', '2026-01-05');
    const inside = await euro(c, '2.00', '2026-02-20');
    await euro(c, '1.50', '2026-03-01');
    t.equal(
      (await rateOf(c, [OWNER]))?.document.name,
      inside,
      'the window’s highest, not an older higher one'
    );
    t.equal(
      (await rateOf(c, [OWNER], '2026-01-20'))?.document.name,
      old,
      'its window holds it'
    );
    t.equal(
      (await rateOf(c, [OWNER], '2026-01-04'))?.rate,
      '1.50',
      'nothing in or before its window: today’s gives its last one before'
    );
    // Today's window (December) holds none: its last one before is 1.50.
    t.equal(
      (await rateOf(c, [OWNER], '2026-02-25'))?.rate,
      '2.00',
      'the higher of the two windows'
    );
  }
);

withCompany('378: an entry line’s rate, and the 5 percent', async (t) => {
  t.equal(lineRate({ exchangeRate: '25.5' }, 2), u('25.5'), 'its own rate');
  t.equal(
    lineRate({ exchangeRate: 0, debit: '300.00', foreignCredit: '10.00' }, 2),
    u('30'),
    'amount over foreign amount'
  );
  t.equal(
    lineRate({ exchangeRate: 0, debit: '0.09', foreignDebit: '1.00' }, 2),
    null,
    'under 10 of the smallest unit: none'
  );
  t.equal(
    lineRate({ exchangeRate: 0, debit: '100', foreignDebit: '1' }, 0),
    u('100'),
    'a currency without decimals'
  );
  t.equal(
    lineRate({ exchangeRate: 0, debit: '300.00', foreignDebit: '0.99' }, 2),
    null,
    'under 1 of its own: none'
  );
  t.equal(
    belowBooks(u('94'), u('100'), u('1')),
    u('100'),
    '6 percent below: the books’ amount'
  );
  t.equal(
    belowBooks(u('95'), u('100'), u('1')),
    null,
    '5 percent below: as it is'
  );
  t.equal(
    belowBooks(u('95.1'), u('-100'), u('1')),
    null,
    '4.9 percent below, a credit: as it is'
  );
  t.equal(
    belowBooks(u('1'), u('100'), u('30')),
    u('3000'),
    'a rate of 0.01 against 30'
  );
});
