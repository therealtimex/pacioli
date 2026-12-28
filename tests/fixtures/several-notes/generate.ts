/**
 * Builds the files of this folder: a made-up USD company whose discounted
 * invoices have two, three or four notes each, posted by an older version. A
 * later version never finished opening such a file (models/baseModels/tests/
 * testSeveralNotesOpen.spec.ts).
 *
 * It must run against that older version's models, not the current tree:
 *
 *   git archive <commit> | tar -x -C /tmp/old-src
 *   ln -s "$PWD/node_modules" /tmp/old-src/node_modules
 *   cp tests/fixtures/several-notes/generate.ts /tmp/old-src/
 *   (cd /tmp/old-src && IS_TEST=true TS_NODE_TRANSPILE_ONLY=1 \
 *     ./scripts/runner.sh generate.ts <out.books.db>)
 *   gzip -9n <out.books.db>
 *
 * - books-v0.31.0.db.gz: 81333cd4 (Frappe Books v0.31.0)
 * - books-v0.37.0.db.gz: 8a4ae666 (Frappe Books v0.37.0)
 * - pacioli-v0.4.18.db.gz: 1d6c5d7f (Pacioli v0.4.18)
 *
 * The spec builds the same documents with the current models too.
 */
/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return -- it runs against older versions, whose types differ */
import type { Fyo } from 'fyo';

type Any = any;

const at = (day: string) => new Date(`2026-${day}T00:00:00`);

export const SEVERAL_NOTES_COMPANY = {
  logo: null,
  companyName: 'Several Notes Co',
  country: 'United States',
  fullname: 'Sample Owner',
  email: 'owner@example.com',
  bankName: 'Sample Bank',
  currency: 'USD',
  fiscalYearStart: '2026-01-01',
  fiscalYearEnd: '2026-12-31',
  chartOfAccounts: 'Standard Chart of Accounts',
};

/** Each kind of discount before tax, on the line or on the whole invoice. */
const DISCOUNTS: Record<string, { head?: Any; line?: Any }> = {
  'line, percentage': { line: { itemDiscountPercent: 7.5 } },
  'line, 5%': { line: { itemDiscountPercent: 5 } },
  'line, 10%': { line: { itemDiscountPercent: 10 } },
  'line, amount': {
    line: { setItemDiscountAmount: true, itemDiscountAmount: 1.11 },
  },
  'whole, percentage': { head: { discountPercent: 3.3 } },
  'whole, amount': { head: { setDiscountAmount: true, discountAmount: 10.01 } },
  // Nothing is left to pay, so neither it nor its notes post anything.
  'line, all of it': { line: { itemDiscountPercent: 100 } },
  'whole, all of it': { head: { discountPercent: 100 } },
  both: {
    head: { setDiscountAmount: true, discountAmount: 10.01 },
    line: { itemDiscountPercent: 10 },
  },
};

export interface SeveralNotes {
  schemaName: string;
  name: string;
  what: string;
  notes: string[];
}

/** The documents, in order; what it made. */
export async function buildSeveralNotes(fyo: Fyo): Promise<SeveralNotes[]> {
  const make = (schema: string, data: Any) =>
    fyo.doc.getNewDoc(schema, data) as Any;
  for (const name of ['Tax A', 'Tax B'])
    await make('Account', {
      name,
      rootType: 'Liability',
      parentAccount: 'Duties and Taxes',
      accountType: 'Tax',
      isGroup: false,
    }).sync();
  await make('Tax', {
    name: 'T9',
    details: [{ account: 'Tax A', rate: 9 }],
  }).sync();
  await make('Tax', {
    name: 'T9 and 9',
    details: [
      { account: 'Tax A', rate: 9 },
      { account: 'Tax B', rate: 9 },
    ],
  }).sync();
  await make('Item', {
    name: 'Cloth',
    for: 'Both',
    itemType: 'Service',
    rate: fyo.pesa(33.33),
  }).sync();
  await make('Party', { name: 'Sample Shop', role: 'Both' }).sync();
  await (fyo.singles.AccountingSettings as Any).setAndSync({
    enableDiscounting: true,
    enableInvoiceReturns: true,
    discountAccount: 'Sales',
  });

  const money = (o: Any = {}) =>
    Object.fromEntries(
      Object.entries(o).map(([k, v]) => [
        k,
        k.endsWith('Amount') && typeof v === 'number' ? fyo.pesa(v) : v,
      ])
    );
  const out: SeveralNotes[] = [];
  const one = async (
    schemaName: string,
    what: string,
    count: number,
    how: '' | 'first at full price' | 'one too many' | 'both of these' = '',
    rate = 33.33,
    tax = 'T9'
  ) => {
    const { head, line } = DISCOUNTS[what];
    const doc = make(schemaName, {
      party: 'Sample Shop',
      account: schemaName === 'SalesInvoice' ? 'Debtors' : 'Creditors',
      date: at('03-02'),
      ...money(head),
      items: [
        {
          item: 'Cloth',
          rate: fyo.pesa(rate),
          quantity: count,
          ...(tax ? { tax } : {}),
          ...money(line),
        },
      ],
    });
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    const notes: string[] = [];
    const draft = async () =>
      await (
        (await fyo.doc.getDoc(schemaName, doc.name)) as Any
      ).getReturnDoc();
    // Drafted while there was something left. Today's Pacioli refuses both
    // kinds; then the invoice has the notes made until there.
    const extra =
      how === 'one too many' || how === 'both of these' ? await draft() : null;
    for (let n = 0; n < count + (extra ? 1 : 0); n++) {
      const note = n === count ? extra : await draft();
      note.date = at(`03-${10 + n}`);
      // Older versions have no such field, and leave it out.
      note.returnReason = 'Goods returned (test)';
      await note.items[0].set('quantity', -1);
      await note.items[0].set('rate', fyo.pesa(rate));
      if (
        (how === 'first at full price' || how === 'both of these') &&
        n === 0
      ) {
        await note.items[0].set('setItemDiscountAmount', false);
        await note.items[0].set('itemDiscountPercent', 0);
      }
      try {
        await note.runFormulas();
        await note.sync();
        await note.submit();
      } catch (error) {
        if (!how) throw error;
        break;
      }
      notes.push(note.name);
    }
    out.push({ schemaName, name: doc.name, what: `${what} ${how}`, notes });
  };
  const nineBack = async () => {
    const line = (quantity: number, rate: number) => ({
      item: 'Cloth',
      rate: fyo.pesa(rate),
      quantity,
      tax: 'T9 and 9',
      itemDiscountPercent: 10,
    });
    const doc = make('SalesInvoice', {
      party: 'Sample Shop',
      account: 'Debtors',
      date: at('03-02'),
      items: [line(10, 3.35), line(1, 149.95)],
    });
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    const notes: string[] = [];
    for (let n = 0; n < 9; n++) {
      const sale = (await fyo.doc.getDoc('SalesInvoice', doc.name)) as Any;
      const note = await sale.getReturnDoc();
      note.date = at(`03-${10 + n}`);
      note.returnReason = 'Goods returned (test)';
      await note.remove('items', 1);
      await note.items[0].set('quantity', -1);
      await note.items[0].set('rate', fyo.pesa(3.35));
      await note.runFormulas();
      await note.sync();
      await note.submit();
      notes.push(note.name);
    }
    out.push({
      schemaName: 'SalesInvoice',
      name: doc.name,
      what: 'nine',
      notes,
    });
  };
  for (const what of Object.keys(DISCOUNTS).filter((w) => w !== 'line, 10%'))
    for (const count of [2, 3, 4]) await one('SalesInvoice', what, count);
  for (const what of ['line, percentage', 'whole, amount'])
    await one('PurchaseInvoice', what, 2);
  for (const what of ['line, percentage', 'line, amount', 'both'])
    for (const count of [2, 3]) {
      await one('SalesInvoice', what, count, 'first at full price');
      await one('SalesInvoice', what, count, 'one too many');
      await one('SalesInvoice', what, count, 'both of these');
    }
  // Pacioli v0.4.18 gave the second note's discount up by itself.
  await one('PurchaseInvoice', 'line, 5%', 3, '', 149.95, 'T9 and 9');
  // 33.33 less 10% is 29.997: two of them leave 29.99 for the last, once the
  // first is rounded (issue 133).
  for (const schema of ['SalesInvoice', 'PurchaseInvoice'])
    for (const tax of ['T9 and 9', ''])
      await one(schema, 'line, 10%', 2, '', 33.33, tax);
  // Ten pieces and one of another price, nine back: the last note, with both
  // lines, is for the spec to make.
  await nineBack();
  // Frappe Books' last note gave its own lines, not what the first one left.
  for (const what of ['line, 5%', 'line, all of it'])
    for (const schemaName of ['SalesInvoice', 'PurchaseInvoice'])
      for (const tax of ['', 'T9'])
        await one(schemaName, what, 3, 'first at full price', 100, tax);
  return out;
}

async function main() {
  // The older versions have these elsewhere, or not at all.
  const at = (paths: string[]): Any => {
    for (const path of paths) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        return require(path);
      } catch {
        // the next one
      }
    }
    return undefined;
  };
  const { Fyo } = at(['fyo']);
  const fyo = new Fyo({
    DatabaseDemux: at(['backend/database/manager']).DatabaseManager,
    AuthDemux: at(['fyo/tests/helpers']).DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  fyo.store.appVersion = require('./package.json').version;
  const gate = at(['models/posting/gate']);
  if (gate)
    gate.registerPostingGate(
      fyo,
      at(['tests/helpers']).allowAllPostingGateForTests
    );
  const setup = at(['setup/setupInstance', 'src/setup/setupInstance']).default;
  await setup(process.argv[2], SEVERAL_NOTES_COMPANY, fyo);
  console.log(JSON.stringify(await buildSeveralNotes(fyo)));
  await fyo.close();
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
