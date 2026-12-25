/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 384: a posted document keeps its lines when it is saved again, as its
 * goods are sent, it is paid, returned or cancelled, whatever its item, price
 * list, rules and codes are by then. Every stored field is compared.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { withDbTransaction } from 'models/dbTransaction';
import type { StockTransfer } from 'models/inventory/StockTransfer';
import { withReturnReason } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { Any, closeAll, make, TOKEN } from './vatCompany287';
import { day, goods } from './vatGoods287';

/** What such a save is for; `modified` tells that it was saved. */
const MAY_CHANGE = new Set([
  ...['modified', 'modifiedBy', 'cancelled', 'outstandingAmount'],
  ...['stockNotTransferred', 'isReturned', 'isFullyReturned'],
]);

type Fields = Record<string, string>;
const stored = async (fyo: Fyo, doc: Doc): Promise<Fields> => {
  const out: Fields = {};
  const put = (at: string, row: Any) => {
    for (const [k, v] of Object.entries(row))
      if (!MAY_CHANGE.has(k)) out[`${at}${k}`] = String(v ?? '');
  };
  const read = async (schemaName: string, filters: Any) =>
    fyo.db.getAllRaw(schemaName, {
      fields: fyo.schemaMap[schemaName]!.fields.filter(
        (f) => f.fieldtype !== 'Table' && !f.computed
      ).map((f) => f.fieldname),
      filters,
    });
  put('', (await read(doc.schemaName, { name: doc.name! }))[0]);
  for (const { fieldname, target } of doc.tableFields) {
    const rows = await read(target, { parent: doc.name! });
    out[fieldname] = `${rows.length} rows`;
    rows
      .sort((a, b) => Number(a.idx) - Number(b.idx))
      .forEach((row, i) => put(`${fieldname}.${i}.`, row));
  }
  return out;
};
const changes = (was: Fields, now: Fields) =>
  [...new Set([...Object.keys(was), ...Object.keys(now)])]
    .filter((k) => was[k] !== now[k])
    .map((k) => `${k}: ${was[k]} is ${now[k]}`);

async function shop(rules = true) {
  const g = await goods('FIFO', 'tt133');
  const { fyo } = g;
  const set = async (schemaName: string, name: string, value: DocValueMap) =>
    (await fyo.doc.getDoc(schemaName, name)).setAndSync(value);
  await set('AccountingSettings', 'AccountingSettings', {
    enablePricingRule: rules,
    enableCouponCode: rules,
    enablePriceList: true,
  });
  const make = async (schemaName: string, value: Any) =>
    fyo.doc.getNewDoc(schemaName, value as DocValueMap).sync();
  const dates = { validFrom: day('2026-01-01'), validTo: day('2027-12-31') };
  const rule = (item: string, value: Any) =>
    make('PricingRule', {
      title: `Giảm ${item}`,
      priority: '1',
      isEnabled: true,
      appliedItems: [{ item, unit: 'Unit' }],
      discountType: 'Price Discount',
      minQuantity: 1,
      maxQuantity: 0,
      ...dates,
      ...value,
    });

  /** One of 100,000, 20 in stock, sold or bought `kind`'s way, and posted. */
  const post = async (isSales: boolean, kind: string) => {
    const item = await g.item();
    await g.receive([{ item, quantity: 20, rate: 40000 }], '2026-12-01');
    const gift = await g.item();
    let its: Doc | undefined;
    if (kind === 'percentage' || kind === 'coupon')
      its = await rule(item, {
        priceDiscountType: 'percentage',
        discountPercentage: 10,
        isCouponCodeBased: kind === 'coupon',
      });
    else if (kind === 'amount' || kind === 'rate')
      its = await rule(item, {
        priceDiscountType: kind,
        discountAmount: fyo.pesa(10000),
        discountRate: fyo.pesa(90000),
      });
    else if (kind === 'gift')
      its = await rule(item, {
        discountType: 'Product Discount',
        freeItem: gift,
        freeItemQuantity: 1,
        freeItemUnit: 'Unit',
        freeItemRate: fyo.pesa(0),
      });
    const code = kind === 'coupon' ? `MA ${item}` : null;
    if (code)
      await make('CouponCode', {
        name: code,
        couponName: code,
        isEnabled: true,
        pricingRule: its!.name,
        minAmount: fyo.pesa(0),
        maxAmount: fyo.pesa(0),
        maximumUse: 0,
        ...dates,
      });
    const list = kind === 'price list' ? `Bảng giá ${item}` : null;
    if (list)
      await make('PriceList', {
        name: list,
        isSales,
        isPurchase: !isSales,
        isEnabled: true,
        priceListItem: [{ item, unit: 'Unit', rate: fyo.pesa(90000) }],
      });
    const invoice = fyo.doc.getNewDoc(
      isSales ? 'SalesInvoice' : 'PurchaseInvoice',
      {
        party: isSales ? 'KH' : 'NCC',
        date: day('2026-12-05'),
        account: g.acc(isSales ? '131' : '331'),
        ...(list ? { priceList: list } : {}),
      }
    ) as Invoice;
    await invoice.append('items', { item, quantity: 2 });
    const line = invoice.items![0];
    // Without price rules, and on a bill, no price is filled in.
    if (kind === 'by hand' || !isSales || !rules)
      await line.set('rate', fyo.pesa(90000));
    if (kind !== 'no tax')
      await line.set('tax', isSales ? 'VAT-10-OUT' : 'VAT-10-IN');
    if (code) await invoice.append('coupons', { coupons: code });
    await invoice.runFormulas();
    await invoice.sync();
    await invoice.submit();
    /** All that a line is worked out from, but not what posted. */
    const changeAll = async () => {
      await set('Item', item, {
        rate: fyo.pesa(55000),
        tax: isSales ? 'VAT-5-OUT' : 'VAT-5-IN',
        description: 'Mới',
      });
      if (list) {
        const doc = await fyo.doc.getDoc('PriceList', list);
        await (doc.priceListItem as Doc[])[0].set('rate', fyo.pesa(50000));
        await doc.sync();
      }
      if (code) await set('CouponCode', code, { isEnabled: false });
      if (its) await set('PricingRule', its.name!, { isEnabled: false });
      else if (isSales && rules)
        await rule(item, {
          priceDiscountType: 'percentage',
          discountPercentage: 50,
        });
    };
    return { item, invoice, changeAll };
  };

  const fresh = async <T extends Doc>(doc: Doc) =>
    (await fyo.doc.getDoc(doc.schemaName, doc.name)) as T;
  const move = async (invoice: Invoice) => {
    const doc = (await (
      await fresh<Invoice>(invoice)
    ).getStockTransfer()) as StockTransfer;
    await doc.set('date', day('2026-12-07'));
    for (const row of doc.items!) await row.set('location', g.location);
    await doc.sync();
    return doc.submit().then(() => doc);
  };
  const pay = async (invoice: Invoice) => {
    const doc = (await fresh<Invoice>(invoice)).getPayment()!;
    await doc.set('date', day('2026-12-07'));
    await doc.set('paymentMethod', 'Cash');
    await doc.set(
      invoice.isSales ? 'paymentAccount' : 'account',
      g.acc('1111')
    );
    await doc.sync();
    return doc.submit().then(() => doc as Doc);
  };
  const giveBack = async (of: Invoice | StockTransfer, units: number) => {
    const from = await fresh<Invoice>(of);
    const doc = (await from.getReturnDoc()) as Invoice;
    withReturnReason(doc);
    await doc.set('date', day('2026-12-08'));
    for (const row of doc.items!) await row.set('quantity', -units);
    await doc.sync();
    return doc.submit().then(() => doc);
  };
  return { ...g, set, post, fresh, move, pay, giveBack };
}
type Shop = Awaited<ReturnType<typeof shop>>;
type Way = {
  /** Posted before the changes. */
  first?: (s: Shop, invoice: Invoice) => Promise<Doc>;
  then: (s: Shop, invoice: Invoice, first: Doc) => Promise<unknown>;
};
const WAYS: Record<string, Way> = {
  'goods sent or received': { then: (s, i) => s.move(i) },
  'goods sent, and that cancelled': {
    first: (s, i) => s.move(i),
    then: async (s, _, first) => (await s.fresh(first)).cancel(),
  },
  'goods sent, and one back': {
    first: (s, i) => s.move(i),
    then: (s, _, first) => s.giveBack(first as StockTransfer, 1),
  },
  paid: { then: (s, i) => s.pay(i) },
  'paid, and that cancelled': {
    first: (s, i) => s.pay(i),
    then: async (s, _, first) => (await s.fresh(first)).cancel(),
  },
  'a credit note for one': { then: (s, i) => s.giveBack(i, 1) },
  'a credit note, and that cancelled': {
    first: (s, i) => s.giveBack(i, 2),
    then: async (s, _, first) => (await s.fresh(first)).cancel(),
  },
  cancelled: { then: async (s, i) => (await s.fresh(i)).cancel() },
  'saved as it is': { then: async (s, i) => (await s.fresh(i)).sync() },
};
const KINDS = {
  sales: [
    ...['by hand', 'no tax', 'price list', 'percentage', 'amount', 'rate'],
    ...['coupon', 'gift'],
  ],
  purchases: ['by hand', 'no tax', 'price list'],
};
for (const rules of [true, false])
  for (const [side, kinds] of Object.entries(KINDS))
    test(`${side}, price rules ${rules ? 'on' : 'off'}`, async (t) => {
      const s = await shop(rules);
      for (const kind of kinds.slice(0, rules ? undefined : 3))
        for (const [way, { first, then }] of Object.entries(WAYS)) {
          const label = `${kind}, ${way}`;
          try {
            const its = await s.post(side === 'sales', kind);
            const before = first ? await first(s, its.invoice) : its.invoice;
            const docs = [...new Set([its.invoice, before])];
            const was = await Promise.all(docs.map((d) => stored(s.fyo, d)));
            await its.changeAll();
            await then(s, its.invoice, before);
            for (const [i, doc] of docs.entries())
              t.deepEqual(
                changes(was[i], await stored(s.fyo, doc)),
                [],
                `${label}: ${doc.schemaName} keeps all`
              );
          } catch (error) {
            t.fail(`${label}: ${(error as Error).message}`);
          }
        }
    });

test('one comes back at what was paid', async (t) => {
  const s = await shop();
  for (const kind of KINDS.sales.filter((k) => k !== 'gift')) {
    const { invoice, changeAll } = await s.post(true, kind);
    const total = invoice.grandTotal!.float;
    await changeAll();
    await s.move(invoice);
    const note = await s.giveBack(invoice, 1);
    t.equal((note as Invoice).grandTotal!.float, -total / 2, kind);
  }
});

test('refused or rolled back, it is a draft: all is worked out', async (t) => {
  let isRefusing = false;
  const g = await goods('FIFO', 'tt133', {
    id: 'test-384',
    check: () =>
      Promise.resolve(
        isRefusing
          ? { allow: false, code: 'NOT_YET', message: 'Not yet.' }
          : { allow: true, ref: 'test' }
      ),
  });
  const item = await g.item();
  await g.receive([{ item, quantity: 20, rate: 40000 }], '2026-12-01');
  const draft = g.fyo.doc.getNewDoc('SalesInvoice', {
    party: 'KH',
    date: day('2026-12-05'),
    account: g.acc('131'),
  }) as Invoice;
  await draft.append('items', { item, quantity: 2 });
  await draft.sync();
  t.equal(draft.isStoredPosted, false);
  isRefusing = true;
  await draft.submit().then(
    () => t.fail('it posted'),
    () => t.pass('refused')
  );
  isRefusing = false;
  t.equal(draft.isStoredPosted, false);
  await draft.items![0].set('quantity', 3);
  t.equal(draft.items![0].amount!.float, 300000, 'the same instance');
  await draft.sync();
  await withDbTransaction(g.fyo, async () => {
    await draft.submit();
    t.equal(draft.isStoredPosted, true);
    throw new Error('rolled back');
  }).catch(() => null);
  // The caller's instance still says that it is posted; its row doesn't.
  t.equal(draft.submitted, true);
  await draft.sync().then(
    () => t.fail('saved as posted, without its postings'),
    (error: Error) => t.match(error.message, /modified after loading/)
  );
  t.equal(draft.isStoredPosted, false, 'a save asks the database');
  const again = (await g.fyo.doc.getDoc('SalesInvoice', draft.name)) as Invoice;
  t.equal(again.isStoredPosted, false);
  await again.items![0].set('quantity', 4);
  t.equal(again.items![0].amount!.float, 400000, 'read again');
  await again.sync();
  await again.submit();
  t.equal(again.isStoredPosted, true);
  t.equal(again.items![0].isStoredPosted, true, 'and its lines');
  await again.items![0].set('quantity', 5);
  t.equal(again.items![0].amount!.float, 400000, 'posted: nothing follows');
});

test('a cancellation approved before its item changed still posts', async (t) => {
  const c = await make('tt133');
  const { fyo } = c;
  const invoice = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'KH',
    date: day('2026-12-05'),
    account: c.acc('131'),
  }) as Invoice;
  await invoice.append('items', {
    item: 'Dịch vụ',
    quantity: 1,
    rate: fyo.pesa(100000),
  });
  await invoice.sync();
  const name = invoice.name!;
  await c.post('SalesInvoice', name);
  const of = { schemaName: 'SalesInvoice', name };
  const asked = await c.write('request_approval', { ...of, action: 'cancel' });
  await decideApproval(
    fyo,
    asked.approval.id,
    {
      decision: 'approve',
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'ok',
    },
    TOKEN
  );
  const its = await fyo.doc.getDoc('Item', 'Dịch vụ');
  await its.setAndSync({ tax: 'VAT-10-OUT', description: 'Mới' });
  await c.write('cancel_document', of);
  const now = (await c.doc('SalesInvoice', name)) as Invoice;
  t.equal(now.cancelled, true);
  t.equal(now.items![0].tax ?? '', '');
  t.equal(now.items![0].description ?? '', '');
});

test('close', closeAll);
