/**
 * Issue 193: an invoice shipped (or received) in fractional parts has
 * nothing left once all of it has gone. 9.9 less 4.3 and 5.6 is
 * 0.0000000000000009 in floating point: the invoice showed that as left to
 * ship, no shipment could take it, and its credit note had nothing to take
 * back.
 *
 * What an earlier version stored that way is read as 0, not rewritten. A
 * real 0.000001 left is still left.
 *
 * All names and figures are made up (shared rule 9).
 */
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import {
  closeTestFyo,
  getTestFyo,
  setupTestFyo,
  withReturnReason,
} from 'tests/helpers';
import { draftStockReturnForInvoiceReturn } from '../invoiceReturnStock';
import { draftStockTransferFromInvoice } from '../stockLinks';
import { getMakeStockTransferAction } from 'models/helpers';
import { getItem } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type InvoiceType = 'SalesInvoice' | 'PurchaseInvoice';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const SHELF = 'Shelf P';
const PARTY = 'Larkmoor Grocers';
const CENTRES = ['East Shop', 'West Shop'];
const TYPES: InvoiceType[] = ['SalesInvoice', 'PurchaseInvoice'];
const day = (n: number) => new Date(2026, 2, n, 12);
const createOffered = (type: InvoiceType, doc: Doc) =>
  getMakeStockTransferAction(
    fyo,
    type as ModelNameEnum.SalesInvoice | ModelNameEnum.PurchaseInvoice
  ).condition!(doc);
const transferOf = (type: InvoiceType) =>
  type === 'SalesInvoice'
    ? ModelNameEnum.Shipment
    : ModelNameEnum.PurchaseReceipt;
let items = 0;

type Line = { quantity: number; costCenter?: string };

async function newItem(inStock = 0) {
  const name = `Grain ${++items}`;
  await fyo.doc.getNewDoc(ModelNameEnum.Item, getItem(name, 10)).sync();
  if (inStock)
    await transfer('PurchaseInvoice', name, [{ quantity: inStock }], 1);
  return name;
}

async function transfer(
  type: InvoiceType,
  item: string,
  lines: Line[],
  on: number,
  backReference?: string
) {
  const doc = fyo.doc.getNewDoc(transferOf(type), {
    party: PARTY,
    date: day(on),
  });
  for (const line of lines)
    await doc.append('items', { item, location: SHELF, rate: 10, ...line });
  // After the lines: set on the new document, it fills them in itself.
  if (backReference) doc.backReference = backReference;
  await doc.sync();
  await doc.submit();
  return doc;
}

async function invoice(
  type: InvoiceType,
  item: string,
  lines: Line[],
  another?: Line & { item: string }
) {
  const doc = fyo.doc.getNewDoc(type, {
    party: PARTY,
    date: day(2),
    account: type === 'SalesInvoice' ? 'Debtors' : 'Creditors',
  }) as Invoice;
  for (const line of lines)
    await doc.append('items', { item, rate: 10, ...line });
  if (another) await doc.append('items', { rate: 10, ...another });
  await doc.sync();
  await doc.submit();
  return doc;
}

/** Each line's quantity left, as stored, then the document's. */
async function leftOf(type: InvoiceType, name: string) {
  const lines = (await fyo.db.getAllRaw(`${type}Item`, {
    fields: ['stockNotTransferred'],
    filters: { parent: name },
    orderBy: 'idx',
    order: 'asc',
  })) as Any[];
  const whole = (await fyo.db.get(type, name, 'stockNotTransferred')) as Any;
  return [...lines, whole].map((r) => Number(r.stockNotTransferred));
}

const drafting = (type: InvoiceType, name: string) =>
  draftStockTransferFromInvoice(fyo, {
    invoiceType: type,
    invoice: name,
    location: SHELF,
    date: '2026-03-05',
  });

const refusal = (doing: Promise<unknown>) =>
  doing.then(
    () => 'done',
    (e) => String((e as Any).code ?? (e as Error).message)
  );

const fresh = (doc: Doc) => fyo.doc.getDoc(doc.schemaName, doc.name!);
const cancel = async (doc: Doc) => (await fresh(doc)).cancel();

async function fullNote(of: Invoice) {
  const note = withReturnReason(await of.getReturnDoc())!;
  note.date = day(6);
  await note.runFormulas();
  await note.sync();
  await note.submit();
  return note;
}

/**
 * One invoice sent in parts. `full`: also its note, with the goods back, then
 * all of it undone and sent again in one. The steps that went wrong.
 */
async function life(type: InvoiceType, parts: number[], full = true) {
  const whole = Number(parts.reduce((a, b) => a + b, 0).toFixed(3));
  const wrong: string[] = [];
  const is = (what: string, got: unknown, want: unknown) => {
    if (JSON.stringify(got) !== JSON.stringify(want))
      wrong.push(`${parts.join(' + ')}: ${what}: ${JSON.stringify(got)}`);
  };
  const item = await newItem(type === 'SalesInvoice' ? whole : 0);
  const inv = await invoice(type, item, [{ quantity: whole }]);
  const sent: Doc[] = [];
  for (const quantity of parts)
    sent.push(await transfer(type, item, [{ quantity }], 3, inv.name));
  is('left', await leftOf(type, inv.name!), [0, 0]);
  is(
    'one more',
    await refusal(drafting(type, inv.name!)),
    'NOTHING_TO_TRANSFER'
  );

  if (!full) return wrong;

  const note = await fullNote(inv);
  is('to take back', await leftOf(type, note.name!), [-whole, -whole]);
  const { drafts } = await draftStockReturnForInvoiceReturn(fyo, {
    invoiceType: type,
    creditNote: note.name!,
  });
  const returns: Doc[] = [];
  for (const d of drafts) {
    const doc = await fyo.doc.getDoc(d.schemaName, d.name);
    await doc.submit();
    returns.push(doc);
  }
  is('taken back', await leftOf(type, note.name!), [0, 0]);
  for (const doc of returns.reverse()) await cancel(doc);
  is('returns undone', await leftOf(type, note.name!), [-whole, -whole]);
  await cancel(note);

  for (const doc of sent.reverse()) await cancel(doc);
  is('all undone', await leftOf(type, inv.name!), [whole, whole]);
  const again = await drafting(type, inv.name!);
  is('again', again.lines[0].quantity, whole);
  const all = await fyo.doc.getDoc(again.schemaName, again.name);
  await all.submit();
  is('left again', await leftOf(type, inv.name!), [0, 0]);
  return wrong;
}

test('setup', async (t) => {
  await fyo.doc.getNewDoc(ModelNameEnum.Location, { name: SHELF }).sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: PARTY, role: 'Both' })
    .sync();
  for (const name of CENTRES)
    await fyo.doc.getNewDoc(ModelNameEnum.CostCenter, { name }).sync();
  t.ok(await fyo.db.exists(ModelNameEnum.Party, PARTY));
});

test('9.9 in two parts and in three', async (t) => {
  for (const type of TYPES)
    for (const parts of [
      [4.3, 5.6],
      [3.8, 1.8, 4.3],
    ])
      t.deepEqual(await life(type, parts), [], `${type}: ${parts.join(' + ')}`);
});

test('100 random splits', async (t) => {
  let seed = 193;
  const next = (below: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  const wrong: string[] = [];
  let uneven = 0;
  for (let i = 0; i < 100; i++) {
    const decimals = 10 ** (1 + next(3));
    const parts = Array.from(
      { length: 2 + next(3) },
      () => (1 + next(20 * decimals)) / decimals
    );
    const whole = Number(parts.reduce((a, b) => a + b, 0).toFixed(3));
    if (parts.reduce((left, p) => left - p, whole) !== 0) uneven++;
    wrong.push(...(await life(TYPES[i % 2], parts, i % 10 < 2)));
  }
  t.deepEqual(wrong, [], 'nothing left, taken back, undone and sent again');
  t.ok(uneven > 30, `${uneven} of them leave a rest in floating point`);
});

test('one item on two lines, and on two cost centres', async (t) => {
  for (const type of TYPES) {
    // A receipt posts to no income or expense account, so to no centre.
    for (const costCenters of type === 'SalesInvoice' ? [[], CENTRES] : [[]]) {
      const item = await newItem(type === 'SalesInvoice' ? 19.8 : 0);
      const line = (quantity: number, i: number) => ({
        quantity,
        ...(costCenters[i] ? { costCenter: costCenters[i] } : {}),
      });
      const inv = await invoice(type, item, [line(9.9, 0), line(9.9, 1)]);
      const what = `${type}, ${costCenters.length ? 'centres' : 'lines'}`;
      await transfer(type, item, [line(4.3, 0)], 3, inv.name);
      await transfer(type, item, [line(5.6, 0)], 3, inv.name);
      t.deepEqual(
        await leftOf(type, inv.name!),
        [0, 9.9, 9.9],
        `${what}: the first is done, the second whole`
      );
      await transfer(type, item, [line(3.8, 1), line(6.1, 1)], 3, inv.name);
      t.deepEqual(await leftOf(type, inv.name!), [0, 0, 0], `${what}: done`);
    }
  }
});

test('a rest an earlier version stored: read as 0, not rewritten', async (t) => {
  const rest = 9.9 - 4.3 - 5.6;
  t.ok(rest > 0 && rest < 1e-14, `${rest}`);
  for (const type of TYPES) {
    const item = await newItem(type === 'SalesInvoice' ? 9.9 : 0);
    const inv = await invoice(type, item, [{ quantity: 9.9 }]);
    for (const quantity of [4.3, 5.6])
      await transfer(type, item, [{ quantity }], 3, inv.name);
    await fyo.db.update(`${type}Item`, {
      name: inv.items![0].name!,
      stockNotTransferred: rest,
    });
    await fyo.db.update(type, { name: inv.name!, stockNotTransferred: rest });
    fyo.doc.removeFromCache(type, inv.name!);
    const old = (await fresh(inv)) as Invoice;
    t.equal(old.stockNotTransferred, rest, `${type}: as v0.4.25 stored it`);
    t.equal(
      await refusal(drafting(type, inv.name!)),
      'NOTHING_TO_TRANSFER',
      'nothing left to send'
    );
    // The Create action of models/helpers.ts reads the rest the same way
    // (verifier's mutant action-raw, verdict-193-v1).
    t.notOk(createOffered(type, old), 'no Create action for it');
    const note = await fullNote(old);
    t.deepEqual(
      await leftOf(type, note.name!),
      [-9.9, -9.9],
      'its full note takes back 9.9'
    );
    const { drafts } = await draftStockReturnForInvoiceReturn(fyo, {
      invoiceType: type,
      creditNote: note.name!,
    });
    for (const d of drafts)
      await (await fyo.doc.getDoc(d.schemaName, d.name)).submit();
    t.deepEqual(await leftOf(type, note.name!), [0, 0], 'all of it came back');
    t.deepEqual(
      await leftOf(type, inv.name!),
      [rest, rest],
      "the invoice's own figure isn't rewritten"
    );
  }
});

test('such a rest on one line, and another line still to go', async (t) => {
  for (const type of TYPES) {
    const sales = type === 'SalesInvoice';
    const done = await newItem(sales ? 9.9 : 0);
    const open = await newItem(sales ? 2 : 0);
    const inv = await invoice(type, done, [{ quantity: 9.9 }], {
      item: open,
      quantity: 2,
    });
    await transfer(type, done, [{ quantity: 9.9 }], 3, inv.name);
    await fyo.db.update(`${type}Item`, {
      name: inv.items![0].name!,
      stockNotTransferred: 9.9 - 4.3 - 5.6,
    });
    fyo.doc.removeFromCache(type, inv.name!);
    const { lines } = await drafting(type, inv.name!);
    t.deepEqual(
      lines.map((l) => [l.item, l.quantity]),
      [[open, 2]],
      `${type}: only the line still to go`
    );
  }
});

test('0.000001 left is left, and can be sent', async (t) => {
  for (const type of TYPES) {
    const item = await newItem(type === 'SalesInvoice' ? 9.9 : 0);
    const inv = await invoice(type, item, [{ quantity: 9.9 }]);
    await transfer(type, item, [{ quantity: 9.899999 }], 3, inv.name);
    const [left] = await leftOf(type, inv.name!);
    t.equal(left.toFixed(9), '0.000001000', `${type}: still left`);
    t.ok(createOffered(type, await fresh(inv)), 'the Create action is offered');
    t.notEqual(
      await refusal(
        transfer(type, item, [{ quantity: 0.000002 }], 3, inv.name)
      ),
      'done',
      'twice that is too much'
    );
    const draft = await drafting(type, inv.name!);
    await (await fyo.doc.getDoc(draft.schemaName, draft.name)).submit();
    t.deepEqual(await leftOf(type, inv.name!), [0, 0], 'sent: nothing left');
  }
});

closeTestFyo(fyo, __filename);
