/**
 * Pacioli (#21, lead core2-task r24): an item's barcode is digits only, of
 * length 8, 12, 13 or 14 (EAN-8, UPC-A, EAN-13, GTIN-14). Upstream took 12
 * only, and goods in Vietnam carry EAN-13 (893…). No check digit is
 * enforced. Uniqueness is unchanged; an item saved with a 12-digit barcode
 * saves again unchanged; the till's item lookup resolves an EAN-13 and a
 * weight barcode's item code.
 *
 * Synthetic VND company (TT133). All names and figures are made up (shared
 * rule 9).
 */
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { tillItemsView } from '../till/tillViews';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `barcode-${tool}-${++seq}`,
      agentId: 'barcode-agent',
      reason: 'barcode test',
      ...input,
    })
  ).result as Any;
const outcome = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return 'saved';
  } catch (e) {
    return `${String((e as Any).code ?? '')} ${(e as Error).message}`;
  }
};
const item = (name: string, barcode?: string, extra = {}) =>
  write('create_item', {
    name,
    for: 'Both',
    itemType: 'Product',
    incomeAccount: accountName('5111'),
    tax: null,
    trackItem: true,
    rate: '30000',
    ...(barcode === undefined ? {} : { barcode }),
    ...extra,
  });

test('EAN-8, UPC-A, EAN-13 and GTIN-14 are accepted (create_item and the model)', async (t) => {
  const accepted: [string, string][] = [
    ['EAN-8', '89300001'],
    ['UPC-A (12)', '036000291452'],
    ['EAN-13', '8934567890123'],
    ['GTIN-14', '18934567890120'],
    ['EAN-13, any check digit (not enforced)', '8934567890120'],
  ];
  for (const [label, barcode] of accepted) {
    t.equal(
      await outcome(() => item(`Hàng ${label}`, barcode)),
      'saved',
      `${label} ${barcode}: saved`
    );
  }
  const doc = fyo.doc.getNewDoc(ModelNameEnum.Item, {
    name: 'Hàng mẫu',
    for: 'Both',
    incomeAccount: accountName('5111'),
    expenseAccount: accountName('632'),
    rate: fyo.pesa(1000),
    barcode: '8930000000017',
  });
  t.equal(await outcome(() => doc.sync()), 'saved', 'the model: EAN-13 saved');
});

test('any other length, or a non-digit, is refused, naming the lengths', async (t) => {
  for (const barcode of [
    '8930000',
    '893000001',
    '8930000001',
    '89300000012',
    '893456789012345',
    '893456789012A',
    '893-4567890129',
  ]) {
    const out = await outcome(() => item(`Sai ${barcode}`, barcode));
    t.ok(
      out.includes('Barcode must be 8, 12, 13 or 14 digits.'),
      `${JSON.stringify(barcode)}: refused (${out})`
    );
  }
});

test('uniqueness unchanged: an EAN-13 another item has is refused', async (t) => {
  const out = await outcome(() => item('Hàng trùng', '8934567890123'));
  t.ok(out.startsWith('CONFLICT'), `refused: ${out}`);
});

test('an item saved with a 12-digit barcode (as an old file has) saves again unchanged', async (t) => {
  const old = (
    (await fyo.db.getAllRaw(ModelNameEnum.Item, {
      fields: ['name', 'barcode'],
      filters: { barcode: '036000291452' },
    })) as Any[]
  )[0];
  const doc = await fyo.doc.getDoc(ModelNameEnum.Item, old.name, {
    skipDocumentCache: true,
  });
  await doc.setAndSync({ description: 'saved again' });
  const back = (
    (await fyo.db.getAllRaw(ModelNameEnum.Item, {
      fields: ['barcode', 'description'],
      filters: { name: old.name },
    })) as Any[]
  )[0];
  t.deepEqual(
    [back.barcode, back.description],
    ['036000291452', 'saved again'],
    'the 12-digit barcode is kept'
  );
});

test("the till's item lookup resolves a plain EAN-13 and a weight barcode's item code", async (t) => {
  await item('Chuối cân', undefined, { unit: 'Kg' });
  const weighed = await fyo.doc.getDoc(ModelNameEnum.Item, 'Chuối cân', {
    skipDocumentCache: true,
  });
  await weighed.setAndSync({ itemCode: '12345' });
  const ean = await tillItemsView(fyo, { barcode: '8934567890123' });
  t.deepEqual(
    ean.items.map((i) => i.item),
    ['Hàng EAN-13'],
    'a scanned EAN-13 resolves its item'
  );
  // A 13-digit weight barcode, prefix "21", 5 digits of item code, 6 of
  // weight (the till page's parseScan, pinned in ui/tests): its item code
  // is what the lookup gets.
  const scanned = '2112345001250';
  const prefix = '21';
  const code = scanned.slice(prefix.length, prefix.length + 5);
  const weight = scanned.slice(prefix.length + 5);
  t.deepEqual([code, Number(weight)], ['12345', 1250], 'parsed: 12345, 1250 g');
  const byWeight = await tillItemsView(fyo, { barcode: code });
  t.deepEqual(
    byWeight.items.map((i) => i.item),
    ['Chuối cân'],
    "the weight barcode's item code resolves the weighed item"
  );
});

test('cleanup', async () => {
  await fyo.close();
});
