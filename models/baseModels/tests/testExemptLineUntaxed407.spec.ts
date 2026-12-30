/**
 * Issue 407 (United States): a line without tax on a sale to a customer who
 * is exempt from sales tax stays without tax, though its item, or the item's
 * group, has a default one. Only where somebody said so of that line, or where
 * it is stored so; a line of which nothing is said gets the default.
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import type { Fyo } from 'fyo';
import { chooseLineTaxes } from 'models/baseModels/Tax/counterpartTax';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const SI = ModelNameEnum.SalesInvoice;
const ITEMS = ['Bolts', 'Grouped'];

async function company(country: string, currency: string) {
  const fyo: Fyo = getTestFyo();
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      ...{ country, currency },
      chartOfAccounts: 'Standard Chart of Accounts',
    },
    fyo
  );
  const add = async (schemaName: string, values: Any) => {
    await fyo.doc.getNewDoc(schemaName, values).sync();
  };
  await add('Account', {
    ...{ name: 'Tax owed', rootType: 'Liability', accountType: 'Tax' },
    ...{ parentAccount: 'Duties and Taxes', isGroup: false },
  });
  for (const [name, rate] of [
    ['T6', 6],
    ['T8', 8],
  ])
    await add('Tax', { name, details: [{ account: 'Tax owed', rate }] });
  await add('ItemGroup', { name: 'Taxed goods', tax: 'T6' });
  const item = { rate: fyo.pesa(100), unit: 'Unit', itemType: 'Service' };
  await add('Item', { ...item, name: 'Bolts', for: 'Both', tax: 'T6' });
  await add('Item', { ...item, name: 'Shelf', for: 'Both', tax: 'T8' });
  await add('Item', { ...item, name: 'Bare', for: 'Both' });
  await add('Item', {
    ...{ ...item, name: 'Grouped', for: 'Both', itemGroup: 'Taxed goods' },
  });
  const isUs = country === 'United States';
  for (const name of ['Reseller', 'Other reseller'])
    await add('Party', {
      ...{ name, role: 'Customer' },
      ...(isUs ? { salesTaxExempt: true, exemptionCertificate: 'EX-1' } : {}),
    });
  await add('Party', { name: 'Shopper', role: 'Customer' });

  const open = async (name: string): Promise<Any> =>
    fyo.doc.getDoc(SI, name, { skipDocumentCache: true });
  /** Lines of [item, whether it is said to have no tax]. */
  const draft = async (party: string, ...lines: [string, boolean][]) => {
    const doc: Any = fyo.doc.getNewDoc(SI, {}, false);
    await doc.set('party', party);
    await doc.set('date', new Date('2026-03-02'));
    await doc.set('account', 'Debtors');
    for (const [name, isBare] of lines) {
      await doc.append('items', {});
      const row = doc.items.at(-1);
      await row.set('item', name);
      await row.set('quantity', 1);
      if (isBare) await doc.leaveUntaxed(row);
    }
    await doc.sync();
    return doc;
  };
  return { fyo, add, open, draft };
}
const taxes = (doc: Any) => doc.items.map((r: Any) => r.tax || null);
const total = (doc: Any) => doc.grandTotal.float;

test('an exempt sale: said for one line, stored, read afresh, saved again, posted', async (t) => {
  const c = await company('United States', 'USD');
  for (const name of ITEMS) {
    const doc = await c.draft('Reseller', [name, true], ['Shelf', false]);
    t.deepEqual(taxes(doc), [null, 'T8'], `${name}: only the line it was of`);
    t.equal(total(doc), 208);
    await doc.set('terms', 'again');
    await doc.sync();
    t.deepEqual(taxes(doc), [null, 'T8'], 'saved again');

    const fresh = await c.open(doc.name);
    await fresh._applyFormula();
    t.deepEqual(taxes(fresh), [null, 'T8'], 'as the posting check reads it');
    await fresh.set('terms', 'and again');
    await fresh.sync();
    t.deepEqual(taxes(await c.open(doc.name)), [null, 'T8']);
    const last = await c.open(doc.name);
    await last.submit();
    const posted = await c.open(doc.name);
    t.deepEqual([taxes(posted), total(posted)], [[null, 'T8'], 208], 'posted');
  }
  await c.fyo.close();
});

test('nothing said, or no exempt customer: the default, as ever', async (t) => {
  const c = await company('United States', 'USD');
  for (const name of ITEMS) {
    t.deepEqual(taxes(await c.draft('Reseller', [name, false])), ['T6'], name);
    const doc = await c.draft('Shopper', [name, true]);
    t.deepEqual(taxes(doc), ['T6'], 'no mark: said in vain');
  }
  // A line made from values, as a copy, an order or an import makes it.
  const made: Any = c.fyo.doc.getNewDoc(SI, {
    ...{ party: 'Reseller', date: new Date('2026-03-02'), account: 'Debtors' },
    items: [{ item: 'Bolts', quantity: 1, rate: c.fyo.pesa(100) }],
  });
  await made.sync();
  t.deepEqual(taxes(made), ['T6'], 'made at once');
  t.ok(made.customerTaxExempt, 'on an exempt sale');
  const doc = await c.draft('Reseller', ['Bolts', true]);
  const copy: Any = (await c.open(doc.name)).duplicate();
  await copy.sync();
  t.deepEqual(taxes(copy), ['T6'], 'a copy: its lines are new');
  await c.fyo.close();
});

test('another customer, another item: in one change and one save', async (t) => {
  const c = await company('United States', 'USD');
  for (const isRead of [false, true])
    for (const name of ITEMS) {
      const made = await c.draft('Reseller', [name, true]);
      const doc = isRead ? await c.open(made.name) : made;
      await doc.set('party', 'Shopper');
      await doc.sync();
      const now = await c.open(doc.name);
      t.deepEqual(
        [!!now.customerTaxExempt, taxes(now), total(now)],
        [false, ['T6'], 106],
        `${name}: to one who isn’t exempt, the default is back`
      );
      await now.set('party', 'Reseller');
      await now.sync();
      t.deepEqual(taxes(now), ['T6'], 'and it stays until somebody says so');
      await now.leaveUntaxed(now.items[0]);
      await now.set('party', 'Other reseller');
      await now.sync();
      t.deepEqual(
        taxes(await c.open(now.name)),
        [null],
        'to another exempt one'
      );
      await now.items[0].set('item', 'Shelf');
      await now.sync();
      t.deepEqual(
        taxes(await c.open(now.name)),
        ['T8'],
        'another item: its own'
      );
    }
  await c.fyo.close();
});

test('a new draft whose customer is assigned, not set: right once it is opened', async (t) => {
  const c = await company('United States', 'USD');
  const doc: Any = c.fyo.doc.getNewDoc(SI, {
    ...{ party: 'Reseller', date: new Date('2026-03-02'), account: 'Debtors' },
    items: [{ item: 'Bolts', quantity: 1, rate: c.fyo.pesa(100) }],
  });
  await doc._applyFormula();
  await doc.leaveUntaxed(doc.items[0]);
  doc.party = 'Shopper';
  await doc.sync();
  const fresh = await c.open(doc.name);
  await fresh._applyFormula();
  t.deepEqual(
    [!!fresh.customerTaxExempt, taxes(fresh), total(fresh)],
    [false, ['T6'], 106],
    'what is approved and posted has the default'
  );
  await c.fyo.close();
});

test('said for an invoice made from an order or a shipment: the same', async (t) => {
  const c = await company('United States', 'USD');
  for (const [party, want] of [
    ['Reseller', null],
    ['Shopper', 'T6'],
  ]) {
    const doc: Any = c.fyo.doc.getNewDoc(SI, {
      ...{ party: 'Reseller', date: new Date('2026-03-02') },
      ...{ account: 'Debtors' },
      items: [{ item: 'Bolts', quantity: 1, rate: c.fyo.pesa(100) }],
    });
    await doc._applyFormula();
    await chooseLineTaxes(doc, [{ line: 1, tax: null }]);
    t.deepEqual(taxes(doc), [null], 'said');
    await doc.set('party', party);
    await doc.sync();
    t.deepEqual(taxes(await c.open(doc.name)), [want], `for ${String(party)}`);
  }
  await c.fyo.close();
});

test('the item gets a default after the draft: a saved line keeps none', async (t) => {
  const c = await company('United States', 'USD');
  const exempt = await c.draft('Reseller', ['Bare', false]);
  const other = await c.draft('Shopper', ['Bare', false]);
  const item = await c.fyo.doc.getDoc('Item', 'Bare');
  await item.setAndSync('tax', 'T6');
  for (const doc of [exempt, other]) {
    const shown = await c.open(doc.name);
    await shown._applyFormula();
    t.deepEqual([taxes(shown), total(shown)], [[null], 100], 'as it is asked');
    const fresh = await c.open(doc.name);
    await fresh.set('terms', 'later');
    await fresh.sync();
    t.deepEqual([taxes(fresh), total(fresh)], [[null], 100], 'saved again');
    // What is new in the draft takes the item's tax of today.
    await fresh.append('items', { item: 'Bare', quantity: 1 });
    await fresh.sync();
    t.deepEqual(taxes(fresh), [null, 'T6'], 'a new line');
    await fresh.items[0].set('item', 'Shelf');
    await fresh.sync();
    t.deepEqual(taxes(await c.open(doc.name)), ['T8', 'T6'], 'another item');
  }
  // The sale stops being exempt: then the defaults are back.
  const sold = await c.draft('Reseller', ['Bolts', true]);
  const now = await c.open(sold.name);
  await now.set('party', 'Shopper');
  await now.sync();
  t.deepEqual(taxes(await c.open(sold.name)), ['T6']);
  await c.fyo.close();
});

test('purchases, and another country: nothing changes', async (t) => {
  const us = await company('United States', 'USD');
  await us.add('Party', { name: 'Maker', role: 'Supplier' });
  const bill: Any = us.fyo.doc.getNewDoc('PurchaseInvoice', {
    ...{ party: 'Maker', date: new Date('2026-03-02'), account: 'Creditors' },
    items: [{ item: 'Bolts', quantity: 1, rate: us.fyo.pesa(100) }],
  });
  await bill.leaveUntaxed(bill.items[0]);
  await bill.sync();
  t.deepEqual(taxes(bill), ['T6'], 'a purchase');
  await us.fyo.close();
  const c = await company('Poland', 'PLN');
  const doc = await c.draft('Reseller', ['Bolts', true], ['Grouped', true]);
  t.deepEqual(taxes(doc), ['T6', 'T6'], 'Poland');
  await c.fyo.close();
});
