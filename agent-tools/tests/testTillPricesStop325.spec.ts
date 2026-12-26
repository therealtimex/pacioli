/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 325: what still stops a till session whose sales had a rule, coupon or
 * points: no record of the prices, a record that isn't this sale's, a sale
 * changed since; and who may write such a record. Synthetic.
 */
import test from 'tape';
import packageJson from '../../package.json';
import type { Test } from 'tape';
import { contentHashOf } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { withSalePricedPermit } from 'models/inventory/Point of Sale/salePricedRecord';
import { approvalContent } from '../approvals';
import { decideBatch, runInBatch, tillSessionPosting } from '../batches';
import { judgeTillPrices } from '../till/salePriced';
import { pricingDriftFacts } from '../tools/pricingApply';
import { knexOf } from './dbFailures';
import { CUSTOMER, refused, shop, TOKEN } from './tillPrices325';
import type { Any } from './tillPrices325';

const c = shop(__filename);
const { fyo } = c;
let knex: Any;
const five = { discount: { kind: 'percentage', value: '5' } };

test('325: setup', async (t) => {
  await c.setup();
  knex = await knexOf(fyo);
  t.pass('a shop with a till');
});

/** A session with one sale at 10% off, the rule changed since, counted. */
async function changedSince(
  between: (sale: string, session: string) => Promise<unknown>,
  how: Any = {}
) {
  const { item, rule, code } = how.coupon
    ? await c.couponItem(how.maximumUse)
    : await c.item().then(async (name) => ({
        item: name,
        rule: await c.rule(name),
        code: '',
      }));
  const session = await c.open();
  const sale = await c.sell(session, [[item, 1]], code ? { coupon: code } : {});
  if (!how.unchanged)
    await c.write('update_pricing_rule', { name: rule, ...five });
  await between(sale, session);
  const batch = await c.close(session);
  return { item, rule, code, session, sale, batch };
}
/** Not to be approved; put back, it is, and the shop can go on. */
async function stops(
  t: Test,
  s: Awaited<ReturnType<typeof changedSince>>,
  noProof: string | undefined,
  words: RegExp
) {
  const seen = await c.batchOf(s.batch);
  t.deepEqual(
    [seen.effectiveStatus, seen.notCurrent?.map((n: Any) => n.noProof)],
    ['stale', [noProof]],
    'the page says so'
  );
  t.equal(seen.pricesPaid, undefined, 'nothing goes on at the price paid');
  t.deepEqual(
    c.salesRefused(seen),
    [s.sale],
    'tried now, posting refuses it too'
  );
  const out = await c.decide(s.batch);
  t.equal(out.status, 409);
  t.match(out.payload.error, words);
}
async function finish(t: Test, s: { session: string; batch: string }) {
  t.equal((await c.decide(s.batch)).status, 200, 'approved');
  const out = await c.post(s.batch);
  t.equal(out?.complete, true, out?.stoppedAt?.error);
}
const back = (rule: string) =>
  c.write('update_pricing_rule', {
    name: rule,
    discount: { kind: 'percentage', value: '10' },
  });
/** Straight into the file, as no tool or page can. */
const inFile = (schemaName: string, name: string, values: Any) =>
  knex(schemaName).where({ name }).update(values);

test('325: without a record, as before', async (t) => {
  const s = await changedSince(async (sale) => {
    const [r] = await c.records({ referenceName: sale });
    await knex(ModelNameEnum.AuditRecord).where({ name: r.name }).del();
  });
  await stops(
    t,
    s,
    'noRecord',
    /no record it can read of what SINV-\d+ was priced/
  );
  await back(s.rule);
  const put = await c.batchOf(s.batch);
  t.equal(put.effectiveStatus, 'pending', 'the owner had it put back');
  await finish(t, s);
});

const BROKEN: [string, (r: Any, s: { sale: string }) => Any, string][] = [
  ["that can't be read", () => ({ after: '{"v":1' }), 'noRecord'],
  [
    'of another form',
    (r) => ({ after: JSON.stringify({ ...JSON.parse(r.after), v: 2 }) }),
    'noRecord',
  ],
  ['of another session', () => ({ targetName: 'TS-9999' }), 'saleChanged'],
  [
    'of another total',
    (r) => ({
      after: JSON.stringify({ ...JSON.parse(r.after), contentHash: 'x' }),
    }),
    'saleChanged',
  ],
  [
    'of another version, with another total',
    (r) => ({
      after: JSON.stringify({
        ...JSON.parse(r.after),
        by: '0.4.1',
        contentHash: 'x',
      }),
    }),
    'noRecord',
  ],
  [
    "whose rule doesn't give the price",
    (r) => {
      const after = JSON.parse(r.after);
      after.rules[0].rule.discountPercentage = 20;
      return { after: JSON.stringify(after) };
    },
    'saleChanged',
  ],
];
for (const [how, values, noProof] of BROKEN)
  test(`325: a record ${how}`, async (t) => {
    const s = await changedSince(async (sale) => {
      const [r] = await c.records({ referenceName: sale });
      await inFile(ModelNameEnum.AuditRecord, r.name, values(r, { sale }));
    });
    await stops(
      t,
      s,
      noProof,
      noProof === 'noRecord'
        ? /no record it can read/
        : /isn't what the till recorded/
    );
    await back(s.rule);
    await finish(t, s);
  });

test('325: an open session with sales from an older version is named', async (t) => {
  const noted = async (name: string, input: Any) =>
    (await c.write(name, input)).tillSalesWithoutRecord;
  const discount = (value: string) => ({ kind: 'percentage', value });
  const item = await c.item();
  const rule = await c.rule(item);
  const session = await c.open();
  const sale = await c.sell(session, [[item, 1]]);
  t.equal(
    await noted('update_pricing_rule', {
      name: rule,
      discount: discount('20'),
    }),
    undefined,
    'its sale has a record'
  );
  const view = async () => (await c.sessionOf(session)).salesWithoutRecord;
  t.equal(await view(), undefined, 'nor does the till say anything');
  await back(rule);
  const [r] = await c.records({ referenceName: sale });
  await knex(ModelNameEnum.AuditRecord).where({ name: r.name }).del();
  t.equal(await view(), 1, 'the till says it before anybody changes a rule');
  const said = await noted('update_pricing_rule', {
    name: rule,
    discount: discount('20'),
  });
  t.deepEqual([said.sessions, said.sales], [[session], 1]);
  t.match(said.message, /has 1 sale from before .* can stop it from being/);
  await back(rule);
  const batch = await c.close(session);
  t.equal(await view(), 1, 'closed and waiting: still');
  await finish(t, { session, batch });
  t.equal(await view(), undefined, 'posted: over');
  t.equal(
    await noted('update_pricing_rule', {
      name: rule,
      discount: discount('20'),
    }),
    undefined
  );
});

test('325: a sale without a rule, coupon or points is never named', async (t) => {
  // Its price depends on none of them, so no version kept a record of it.
  const saidOf = async (session: string) =>
    (await c.sessionOf(session)).salesWithoutRecord;
  const titled = async (name: string) =>
    (await c.write('update_pricing_rule', { name, title: `T${name}` }))
      .tillSalesWithoutRecord;
  const plain = await c.item();
  const item = await c.item();
  const rule = await c.rule(item);
  const coupon = await c.couponItem();

  // In a shop that uses none of them; its sales give the points used below.
  const settings = (isOn: boolean) =>
    c.write('update_accounting_settings', {
      enablePricingRule: isOn,
      enableCouponCode: isOn,
    });
  await settings(false);
  const first = await c.open();
  t.equal(await saidOf(first), undefined, 'no sale yet');
  const bare = await c.sell(first, [[plain, 2]]);
  t.equal((await c.records({ referenceName: bare })).length, 0, 'no record');
  t.equal(await saidOf(first), undefined, 'and the till says nothing');
  t.equal(await titled(rule), undefined, 'nor is an agent told');
  await finish(t, { session: first, batch: await c.close(first) });
  await settings(true);

  // Beside sales with one each: only those count once their record is gone.
  const session = await c.open();
  await c.sell(session, [[plain, 1]]);
  const priced = [
    await c.sell(session, [
      [plain, 1],
      [item, 1],
    ]),
    await c.sell(session, [[coupon.item, 1]], { coupon: coupon.code }),
    await c.sell(session, [[plain, 1]], { redeemLoyaltyPoints: 10 }),
  ];
  t.equal(await saidOf(session), undefined, 'each has its record');
  for (const [i, sale] of priced.entries()) {
    const rows = await c.records({ referenceName: sale });
    t.equal(rows.length, 1, 'a rule, a coupon, points: kept');
    await knex(ModelNameEnum.AuditRecord).where({ name: rows[0].name }).del();
    t.equal(await saidOf(session), i + 1, 'without it, it counts');
  }
  t.equal((await titled(rule)).sales, 3, 'an agent is told of these');
  await finish(t, { session, batch: await c.close(session) });
});

test('325: a sale made before its content had another field', async (t) => {
  // As a version that signs less would have written it; and with the total
  // changed since.
  for (const isChanged of [false, true]) {
    const s = await changedSince(async (sale) => {
      const doc = await fyo.doc.getDoc('SalesInvoice', sale, {
        skipDocumentCache: true,
      });
      const less = JSON.parse(JSON.stringify(approvalContent(doc, 'submit')));
      delete less.sourceFiles;
      for (const row of less.items) delete row.description;
      if (isChanged) less.grandTotal = '1';
      const [r] = await c.records({ referenceName: sale });
      const after = JSON.parse(r.after);
      t.ok(after.fields.invoice.includes('sourceFiles'));
      t.ok(after.fields.line.includes('description'));
      await inFile(ModelNameEnum.AuditRecord, r.name, {
        after: JSON.stringify({
          ...after,
          by: '0.4.1',
          contentHash: contentHashOf(less),
          fields: {
            invoice: Object.keys(less),
            line: Object.keys(less.items[0]),
          },
        }),
      });
    });
    if (isChanged) {
      await stops(t, s, 'noRecord', /no record it can read/);
      await back(s.rule);
    } else
      t.deepEqual(
        (await c.batchOf(s.batch)).pricesPaid?.map((p: Any) => p.name),
        [s.rule],
        'compared in the shape it had: it goes on'
      );
    await finish(t, s);
  }
});

test('325: an item taken off its rule after the sale', async (t) => {
  const s = await changedSince(() => Promise.resolve(), { unchanged: true });
  const other = await c.item();
  await c.write('update_pricing_rule', {
    name: s.rule,
    items: [{ item: other }],
  });
  const seen = await c.batchOf(s.batch);
  t.deepEqual([seen.effectiveStatus, seen.notCurrent], ['pending', []]);
  await finish(t, s);
  t.equal((await c.booked(s.sale)).total, 90000);
});

test('325: two records of one sale', async (t) => {
  const s = await changedSince(async (sale) => {
    const [row] = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
      fields: ['*'],
      filters: { kind: 'TillSalePriced', referenceName: sale },
    })) as Any[];
    await knex(ModelNameEnum.AuditRecord).insert({
      ...row,
      name: `${String(row.name)}-2`,
    });
  });
  await stops(t, s, 'saleChanged', /isn't what the till recorded/);
  await back(s.rule);
  await finish(t, s);
});

test('325: a sale whose date was changed in the file', async (t) => {
  const s = await changedSince(() => Promise.resolve());
  const [{ date: day }] = await knex('SalesInvoice')
    .where({ name: s.sale })
    .select('date');
  await inFile('SalesInvoice', s.sale, {
    date: new Date(Date.parse(day) - 86400000).toISOString(),
  });
  const out = await c.decide(s.batch);
  t.equal(out.status, 409, out.payload.error);
  t.equal((await c.batchOf(s.batch)).pricesPaid, undefined);
  await inFile('SalesInvoice', s.sale, { date: day });
  await finish(t, s);
});

test('325: only the writer of a till sale can write its record', async (t) => {
  for (const values of [
    { targetName: 'TS-1001', referenceName: 'SINV-1001' },
    { targetName: 'TS-1001' },
  ]) {
    const before = (await c.records({})).length;
    const doc = fyo.doc.getNewDoc(ModelNameEnum.AuditRecord, {
      at: new Date(),
      run: 'x',
      source: 'x',
      kind: 'TillSalePriced',
      actor: 'x',
      targetType: ModelNameEnum.TillSession,
      referenceType: 'SalesInvoice',
      after: '{}',
      ...values,
    });
    const err = await doc.sync().then(
      () => null,
      (e: Error) => e
    );
    t.match(String(err?.message), /only the till writes one/);
    t.equal((await c.records({})).length, before, 'nothing written');
  }
});

test('325: a sale that uses no rule has no record, one that does has one', async (t) => {
  const [plain, less] = [await c.item(), await c.item()];
  await c.rule(less);
  const session = await c.open();
  const [a, b] = [
    await c.sell(session, [[plain, 1]]),
    await c.sell(session, [
      [plain, 1],
      [less, 2],
    ]),
  ];
  t.equal((await c.records({ referenceName: a })).length, 0);
  const [r] = await c.records({ referenceName: b });
  const kept = JSON.parse(r.after);
  t.deepEqual(
    [r.targetName, kept.total, kept.rules.length, kept.rules[0].item],
    [session, '280000.00', 1, less]
  );
  t.equal(kept.by, packageJson.pacioliVersion);
  t.comment(`a record of two lines and one rule: ${r.after.length} characters`);
  await finish(t, { session, batch: await c.close(session) });
});

test("325: a record that can't be written: no sale", async (t) => {
  const item = await c.item();
  await c.rule(item);
  const session = await c.open();
  const count = async () =>
    [
      await fyo.db.count('SalesInvoice'),
      await fyo.db.count('Payment'),
      await fyo.db.count(ModelNameEnum.AuditRecord),
    ].join();
  const before = await count();
  const insert = fyo.db.insert.bind(fyo.db);
  fyo.db.insert = ((schemaName: string, row: Any) => {
    if (row.kind === 'TillSalePriced') throw new Error('disk full');
    return insert(schemaName, row);
  }) as typeof fyo.db.insert;
  const out = await c.send(session, [[item, 1]]);
  fyo.db.insert = insert;
  t.deepEqual(
    [out.status, out.payload.code, out.payload.error],
    [500, 'SALE_NOT_RECORDED', "The sale wasn't recorded. Try again."]
  );
  t.equal(await count(), before, 'no sale, no payment, no record');
  await c.sell(session, [[item, 1]]);
  await finish(t, { session, batch: await c.close(session) });
});

test('325: two changes, one of which still stops it', async (t) => {
  const { item, code, rule } = await c.couponItem(1);
  const session = await c.open();
  const sale = await c.sell(session, [[item, 1]], { coupon: code });
  await c.write('update_pricing_rule', { name: rule, ...five });
  // The coupon changed too: that alone wouldn't stop it, its use does.
  await c.write('update_coupon_code', { code, validTo: c.today });
  await inFile('CouponCode', code, { used: 1 });
  const batch = await c.close(session);
  const seen = await c.batchOf(batch);
  t.deepEqual(
    seen.notCurrent?.map((n: Any) => [
      n.name,
      n.pricingDriftFacts.map((f: Any) => [f.kind, f.state]),
      n.noProof,
    ]),
    [[sale, [['coupon', 'usedUp']], undefined]],
    'only what stops it is named'
  );
  t.equal(seen.pricesPaid, undefined, 'it waits: no price stands yet');
  t.equal((await c.decide(batch)).status, 409);
  await inFile('CouponCode', code, { used: 0 });
  await finish(t, { session, batch });
});

test("325: the item's own price changed, not its rule: as before", async (t) => {
  const item = await c.item();
  // Its limit is judged on the item's price (pricingRuleBasis).
  await c.rule(item, 'percentage', '10', { minAmount: '90000' });
  const session = await c.open();
  await c.sell(session, [[item, 1]]);
  await c.write('update_item', { name: item, rate: '50000' });
  const batch = await c.close(session);
  const [n] = (await c.batchOf(batch)).notCurrent ?? [];
  t.deepEqual(
    [n?.pricingDriftFacts?.[0]?.state, n?.noProof],
    ['notApplicable', undefined],
    'the rule is as at the sale: no change to show'
  );
  t.equal((await c.decide(batch)).status, 409);
  await c.write('update_item', { name: item, rate: '100000' });
  await finish(t, { session, batch });
});

test("325: an ordinary draft's coupon goes when a newer rule comes first", async (t) => {
  const { item, code } = await c.couponItem();
  const { name } = await c.write('create_draft_sales_invoice', {
    party: CUSTOMER,
    date: c.today,
    items: [{ item, quantity: 1, rate: '100000', tax: null }],
    coupons: [code],
  });
  const newer = await c.rule(item, 'percentage', '20', { priority: 5 });
  const no = await refused(() => c.approved('SalesInvoice', name));
  t.ok(no, 'refused, as before: a draft can be updated');
  t.equal((await c.booked(name)).posted, false);
  await c.write('update_pricing_rule', { name: newer, enabled: false });
});

test('325: only for a sale of the session that is asked about', async (t) => {
  const { sale, session, rule, batch } = await changedSince(() =>
    Promise.resolve()
  );
  const doc = (await fyo.doc.getDoc('SalesInvoice', sale, {
    skipDocumentCache: true,
  })) as Any;
  const drift = await pricingDriftFacts(fyo, doc);
  const judged = async (of: Any, its: string | null) => {
    const { stops, paid, noProof } = await judgeTillPrices(fyo, of, drift, its);
    return [stops.length, paid.map((p) => p.name), noProof];
  };
  t.deepEqual(await judged(doc, session), [0, [rule], null]);
  const asBefore = [1, [], null];
  t.deepEqual(await judged(doc, null), asBefore, 'posted by itself');
  t.deepEqual(await judged(doc, 'TILL-9999'), asBefore, 'another session');
  const other = (o: Any) =>
    new Proxy(doc, { get: (d, k) => (k in o ? o[k as string] : d[k]) });
  t.deepEqual(
    await judged(other({ returnAgainst: 'SINV-1' }), session),
    asBefore,
    'a return'
  );
  await finish(t, { session, batch });
});

test('325: at posting too, only what a person approved', async (t) => {
  const s = await changedSince(() => Promise.resolve());
  const asked = () => runInBatch(s.batch, () => tillSessionPosting(fyo));
  t.equal(await tillSessionPosting(fyo), null, 'no batch is posting');
  t.equal(await asked(), null, 'not approved yet');
  t.equal((await c.decide(s.batch)).status, 200);
  t.equal(await asked(), s.session, 'approved by a person');
  const kind = (approverKind: string) =>
    inFile('AgentApprovalBatch', s.batch, { approverKind });
  await kind('delegate');
  t.equal(await asked(), null, 'a delegate’s would not do');
  await kind('human');
  t.equal((await c.post(s.batch))?.complete, true);
});

test('325: a permit is for one record of one sale', async (t) => {
  const record = (targetName: string, referenceName: string) =>
    fyo.doc
      .getNewDoc(ModelNameEnum.AuditRecord, {
        at: new Date(),
        run: 'x',
        source: 'x',
        kind: 'TillSalePriced',
        actor: 'x',
        targetType: ModelNameEnum.TillSession,
        targetName,
        referenceType: 'SalesInvoice',
        referenceName,
        after: '{}',
      })
      .sync();
  const permit = { session: 'TILL-9', invoice: 'SINV-9' };
  const tried = async (fn: () => Promise<unknown>) =>
    withSalePricedPermit(fyo, permit, fn).then(
      () => 'written',
      (e: Error) => e.name
    );
  const no = 'SalePricedRefusedError';
  t.equal(await tried(() => record('TILL-8', 'SINV-9')), no, 'other session');
  t.equal(await tried(() => record('TILL-9', 'SINV-8')), no, 'other sale');
  const before = (await c.records({})).length;
  t.equal(
    await tried(async () => {
      await record('TILL-9', 'SINV-9');
      await record('TILL-9', 'SINV-9');
    }),
    no,
    'a second one'
  );
  t.equal((await c.records({})).length, before + 1, 'one was written');
  await record('TILL-9', 'SINV-9').then(
    () => t.fail('written without a permit'),
    (e: Error) => t.equal(e.name, no, 'and none once it is over')
  );
});

test('325: only a person approves such a session', async (t) => {
  const s = await changedSince(() => Promise.resolve());
  const no = await refused(() =>
    decideBatch(
      fyo,
      s.batch,
      {
        decision: 'approve',
        approverId: 'delegate',
        approverKind: 'delegate',
        reason: 'ok',
      },
      TOKEN
    )
  );
  t.equal(no?.details?.reason, 'TILL_HUMAN_ONLY');
  await finish(t, s);
});

test('325: an ordinary draft is refused as before', async (t) => {
  const item = await c.item();
  const rule = await c.rule(item);
  const { name } = await c.write('create_draft_sales_invoice', {
    party: 'Khách Giá',
    date: c.today,
    items: [{ item, quantity: 1, rate: '100000', tax: null }],
  });
  const { approval } = await c.write('request_approval', {
    schemaName: 'SalesInvoice',
    name,
  });
  const { batch } = await c.write('request_batch_approval', {
    documents: [{ schemaName: 'SalesInvoice', name }],
  });
  await c.write('update_pricing_rule', { name: rule, ...five });
  for (const [id, words] of [
    [approval.id, /no longer matches|changed since/],
    [batch.id, /no longer match what was requested/],
  ] as const) {
    const out = await c.decide(id);
    t.equal(out.status, 409);
    t.match(out.payload.error, words);
    t.notOk(/no record/.test(out.payload.error), 'nothing of a till');
  }
  const seen = await c.batchOf(batch.id);
  t.deepEqual(
    [seen.notCurrent.map((n: Any) => n.noProof), seen.pricesPaid],
    [[undefined], undefined]
  );
});

test('325: cleanup', () => c.cleanup());
