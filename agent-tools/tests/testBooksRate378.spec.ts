/**
 * Issue 378, A.1: the books' rate of a currency, for one approval rule
 * (booksRate.ts). Whose decisions lend a rate, which documents, which days.
 * All names and figures are made up (shared rule 9); the company is in USD,
 * its customer in EUR.
 */
import { OWNER } from '../approvalRuleShape';
import { belowBooks, booksRateOf, lineRate } from '../booksRate';
import { parseUnits } from '../decimal';
import { onDevice } from './euroCompany378';
import type { Device, Signing } from './passkeyDevice360';
import { Person } from './passkeyPerson360';
import { signer } from './passkeyRules360';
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
    await euro(c, '1.00', '2026-01-01');
    t.equal(
      (await rateOf(c, [OWNER], '2026-01-02'))?.rate,
      '1.50',
      'also when that is today’s'
    );
    await c
      .knex('AgentApproval')
      .where({ referenceName: inside })
      .update({ referenceName: 'SINV-x' });
    t.equal(
      (await rateOf(c, [OWNER]))?.rate,
      '1.50',
      'one without a decision, since the rules, gives none'
    );
  }
);

withCompany(
  '378: a rule with a passkey: only a passkey gives it a rate',
  async (t, c) => {
    await setUp(c);
    const old = await euro(c, '1.20', '2026-03-01');
    const owner = new Person(c.fyo, {
      approverCredential: 'owner',
      approverId: 'human-1',
    });
    const { device: phone } = await owner.first();
    const laptop = await owner.another(phone);
    await signer(c, phone).save([
      {
        // Not on sales: the key alone could approve none of them then.
        ...rule([OWNER], null, {
          schemaName: 'SalesInvoice',
          action: 'cancel',
        }),
        passkey: true,
      },
    ]);
    const signed = async (
      rate: string,
      device: Device,
      how: Partial<Signing> = {},
      date = '2026-03-01'
    ) => {
      const name = await c.sale(100, {
        party: 'Euro Buyer',
        date,
        exchangeRate: rate,
      });
      await onDevice(owner, device, await c.ask(name), how);
      await c.post(name);
      return name;
    };
    const withKey = { approvers: [OWNER], passkey: true };
    const rate = async (r: Any = withKey, exclude: Any[] = []) =>
      booksRateOf(c.fyo, 'EUR', '2026-03-02', r, exclude);
    t.equal((await rate({ approvers: [OWNER] }))?.document.name, old);
    t.equal(await rate(), null, 'none from before the rules');
    await euro(c, '0.01', '2026-03-01');
    t.equal(await rate(), null, 'nor from the approver key alone');

    const first = await signed('1.10', phone);
    t.equal(
      (await rate())?.document.name,
      old,
      'once a passkey gave one, the others may raise it'
    );
    const only = [{ schemaName: 'SalesInvoice', name: old }];
    t.equal((await rate(withKey, only))?.document.name, first, 'never lower');
    t.equal((await rate(withKey, only))?.rate, '1.10');
    t.equal(
      await booksRateOf(c.fyo, 'EUR', '2026-03-02', {
        approvers: [c.lan],
        passkey: true,
      }),
      null,
      'by somebody the rule names'
    );

    await owner.sign(
      await owner.start({
        kind: 'revoke',
        by: await owner.name(laptop),
        revoked: await owner.name(phone),
      }),
      laptop
    );
    t.equal(await rate(), null, 'its passkey was revoked since');
    t.equal(
      (await rate({ approvers: [OWNER] }))?.rate,
      '1.20',
      'a rule without a passkey: as before'
    );

    // An older one by a passkey, above what the key alone approved since.
    const january = await signed('1.35', laptop, {}, '2026-01-10');
    t.equal((await rate())?.document.name, january, 'the higher of the two');
    const older = [{ schemaName: 'SalesInvoice', name: january }];

    // A batch, signed as a whole.
    const inBatch = await c.sale(100, {
      party: 'Euro Buyer',
      date: '2026-03-01',
      exchangeRate: '1.30',
    });
    const { batch } = await c.tool('request_batch_approval', {
      documents: [{ schemaName: 'SalesInvoice', name: inBatch }],
    });
    await onDevice(owner, laptop, batch.id as string);
    const done = await c.tool('submit_batch', { batchId: batch.id });
    t.equal(done.complete, true, 'the batch posts');
    t.equal(
      (await rate(withKey, older))?.document.name,
      inBatch,
      'by the new passkey'
    );
    const bound = { ...withKey, deviceBound: true };
    t.equal((await rate(bound, older))?.document.name, inBatch, 'stays put');
    // Present, verified, and one that can be copied to other devices.
    const copied = await signed('1.40', laptop, { flags: 0x0d });
    t.equal((await rate())?.document.name, copied);
    const others = [...older, { schemaName: 'SalesInvoice', name: inBatch }];
    t.equal((await rate(withKey, others))?.document.name, copied);
    t.equal(await rate(bound, others), null, 'gives none where a rule asks');
    await c
      .knex('AgentApprovalBatch')
      .where({ name: batch.id })
      .update({ passkeyStatement: '{}' });
    const batched = [...older, { schemaName: 'SalesInvoice', name: copied }];
    t.equal(await rate(withKey, batched), null, 'only as it was signed');
  }
);

// The verifier's finding: the one entered first counted.
withCompany('378: two rates on the last day before', async (t, c) => {
  await setUp(c);
  await c.rules(rule([OWNER], null));
  await euro(c, '30.00', '2026-01-10');
  await euro(c, '0.01', '2026-01-10');
  t.equal((await rateOf(c, [OWNER]))?.rate, '30.00', 'the higher first');
  await euro(c, '0.02', '2026-01-12');
  await euro(c, '31.00', '2026-01-12');
  t.equal((await rateOf(c, [OWNER]))?.rate, '31.00', 'the lower first');
  await euro(c, '29.00', '2026-01-13');
  t.equal(
    (await rateOf(c, [OWNER]))?.rate,
    '29.00',
    'a later day before a higher rate'
  );
});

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
    belowBooks(u('94.99'), u('100'), u('1')),
    u('100'),
    'a hundredth more than 5 percent: the books’ amount'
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
