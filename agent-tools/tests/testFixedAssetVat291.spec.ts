/**
 * Issue 291: Pacioli's templates for input VAT on fixed assets (1332), which a
 * company adds when it needs them: only in their own shape, counted by the VAT
 * return, and proposed only for a line booked to 211, 213, 217 or 241.
 * Synthetic TT133 company.
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  chooseLineTaxes,
  counterpartOf,
  templatesFor,
} from 'models/baseModels/Tax/counterpartTax';
import { wrongSidesOf } from 'models/baseModels/Tax/wrongSide';
import { usualTemplate } from 'models/regionalModels/vn/vatCut';
import { isFixedAssetCode, parseVatTemplateName } from 'regional/vn';
import { getVatInvoiceList } from 'reports/vn/vatInvoiceList';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { offersFixedAssetVat } from '../fixedAssetVat';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { accountName as at, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, subAccounts: false });

let n = 0;
const make = async (name: string, details: Any[]) =>
  (
    (await invokeAgentTool(fyo, 'create_tax_template', {
      idempotencyKey: `issue-291-tscd-${++n}`,
      agentId: 'agent',
      reason: 'issue 291',
      name,
      details,
    })) as Any
  ).result;
const refused = async (name: string, details: Any[]) => {
  try {
    await make(name, details);
    return 'made';
  } catch (error) {
    return (error as Error).message;
  }
};

test('291 TSCD: the names', (t) => {
  t.deepEqual(parseVatTemplateName('VAT-5-IN-TSCD'), {
    category: '5',
    side: 'IN',
    fixedAssets: true,
  });
  t.deepEqual(parseVatTemplateName('VAT-10-IN'), {
    category: '10',
    side: 'IN',
  });
  for (const name of ['VAT-10-OUT-TSCD', 'VAT-0-IN-TSCD', 'VAT-KCT-IN-TSCD'])
    t.equal(parseVatTemplateName(name), null, `${name} isn’t one`);
  // Circular 99's chart has 213; Circular 133's keeps it under 2113.
  t.deepEqual(
    ['212', '2112', '2131', '2113', '217', '2412', '214', '242', '153', null].map(
      isFixedAssetCode
    ),
    [true, true, true, true, true, true, false, false, false, false]
  );
  t.equal(usualTemplate('VAT-8-IN-TSCD'), 'VAT-10-IN-TSCD');
  t.equal(usualTemplate('VAT-8-IN'), 'VAT-10-IN');
  t.end();
});

test('291 TSCD: made only in the shape the name says', async (t) => {
  t.equal(
    await offersFixedAssetVat(fyo, '2026-08-05'),
    true,
    'told while there are none'
  );
  const row = { account: '1332', rate: '10' };
  for (const [name, details, what] of [
    ['VAT-10-IN-TSCD', [{ ...row, rate: '8' }], 'another rate'],
    ['VAT-10-IN-TSCD', [{ ...row, account: '1331' }], '1331'],
    ['VAT-10-IN-TSCD', [row, { account: '1331', rate: '5' }], 'two rows'],
    [
      'VAT-10-IN-TSCD',
      [{ ...row, paymentAccount: '1331' }],
      'a payment account',
    ],
    ['VAT-10-IN', [row], 'an everyday name'],
  ] as [string, Any[], string][])
    t.match(await refused(name, details), /VAT-10-IN/, what);
  t.match(
    await refused('vat-10-in-tscd', [row]),
    /^name: Write the name exactly VAT-10-IN-TSCD, in capitals/,
    'small letters: how to write it, not another name'
  );
  for (const rate of ['10', '8', '5'])
    t.equal(
      (await make(`VAT-${rate}-IN-TSCD`, [{ ...row, rate }])).name,
      `VAT-${rate}-IN-TSCD`
    );
  t.equal(await offersFixedAssetVat(fyo, '2026-08-05'), false, 'and no longer');
});

test('291 TSCD: proposed only for a line on a fixed asset', async (t) => {
  const { fits } = await templatesFor(fyo, 'purchase');
  t.ok(fits.includes('VAT-10-IN'));
  t.notOk(fits.some((name) => name.endsWith('TSCD')));
  const all = (await templatesFor(fyo, 'purchase', true)).fits;
  t.equal(all.filter((name) => name.endsWith('TSCD')).length, 3);

  const match = async (account?: string) =>
    (
      (await counterpartOf(fyo, 'VAT-10-OUT', {
        side: 'purchase',
        date: '2026-08-05',
        account,
      })) as Any
    ).tax;
  t.deepEqual(
    [
      await match(at('2111')),
      await match(at('2411')),
      await match(at('2113')),
      await match(at('217')),
      await match(at('6422')),
      await match(at('242')),
      await match(at('153')),
      await match(),
    ],
    [
      'VAT-10-IN-TSCD',
      'VAT-10-IN-TSCD',
      'VAT-10-IN-TSCD',
      'VAT-10-IN-TSCD',
      'VAT-10-IN',
      'VAT-10-IN',
      'VAT-10-IN',
      'VAT-10-IN',
    ],
    'tools and supplies stay on 1331'
  );
  t.equal(
    (
      (await counterpartOf(fyo, 'VAT-10-IN', {
        side: 'sales',
        date: '2026-08-05',
        account: at('2111'),
      })) as Any
    ).tax,
    'VAT-10-OUT',
    'a sale has none'
  );
});

test('291 TSCD: the VAT return counts it beside 1331', async (t) => {
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Supplier',
      role: 'Supplier',
      defaultAccount: at('331'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Thing',
      rate: fyo.pesa(1),
      for: 'Both',
      itemType: 'Service',
      trackItem: false,
      expenseAccount: at('6422'),
      incomeAccount: at('5111'),
    })
    .sync();
  // A bill not saved yet, with a sales tax on each line.
  const unsaved = (tax: string, ...accounts: string[]) =>
    fyo.doc.getNewDoc('PurchaseInvoice', {
      party: 'Supplier',
      account: at('331'),
      date: dateFromISO('2026-08-05'),
      items: accounts.map((code) => ({
        item: 'Thing',
        quantity: 1,
        rate: fyo.pesa(1000000),
        tax,
        account: at(code),
      })),
    }) as Invoice;
  const doc = unsaved('VAT-10-OUT', '2111', '6422');
  t.deepEqual(
    (await wrongSidesOf(doc)).map((w) => [
      w.takes,
      w.fits.some((name) => name.endsWith('TSCD')),
    ]),
    [
      ['VAT-10-IN-TSCD', true],
      ['VAT-10-IN', false],
    ],
    'what each line should take'
  );
  // On a sale, the refusal names the account the VAT is on.
  const sale = (tax: string) =>
    fyo.doc.getNewDoc('SalesInvoice', {
      party: 'Supplier',
      date: dateFromISO('2026-08-05'),
      items: [{ item: 'Thing', quantity: 1, rate: fyo.pesa(1000000), tax }],
    }) as Invoice;
  for (const [tax, on] of [
    ['VAT-10-IN-TSCD', '1332'],
    ['VAT-10-IN', '1331'],
  ])
    t.ok(
      (await wrongSidesOf(sale(tax)))[0].sentence.includes(
        `${tax}, the purchase template (input VAT, ${on})`
      ),
      `${tax} is on ${on}`
    );
  await chooseLineTaxes(doc, []);
  t.deepEqual(
    doc.items!.map((i) => i.tax),
    ['VAT-10-IN-TSCD', 'VAT-10-IN'],
    'and what it is given'
  );
  try {
    await chooseLineTaxes(unsaved('VAT-0-OUT', '2111', '6422'), []);
    t.fail('0% can’t be matched');
  } catch (error) {
    t.deepEqual(
      (error as Any).lines.map((l: Any) =>
        l.fits.some((name: string) => name.endsWith('TSCD'))
      ),
      [true, false],
      'only the asset’s line is offered 1332’s'
    );
  }

  const buy = async (tax: string, amount: number, account: string) => {
    const doc = fyo.doc.getNewDoc('PurchaseInvoice', {
      party: 'Supplier',
      account: at('331'),
      date: dateFromISO('2026-08-05'),
      items: [
        { item: 'Thing', quantity: 1, rate: fyo.pesa(amount), tax, account },
      ],
    }) as Any;
    await doc.sync();
    await doc.submit();
    return doc.name as string;
  };
  await buy('VAT-10-IN', 1000000, at('6422'));
  const asset = await buy('VAT-10-IN-TSCD', 50000000, at('2111'));
  const r = (
    await invokeAgentTool(fyo, 'get_vat_return', { period: '2026-08' })
  ).result as Any;
  const value = (id: string) =>
    Number(r.indicators.find((i: Any) => i.id === id).value);
  t.deepEqual(
    [value('23'), value('24'), value('25')],
    [51000000, 5100000, 5100000]
  );
  t.deepEqual(
    [r.ledger.ties, r.ledger.inputVat.otherAccounts, r.issues],
    [true, [at('1332')], []]
  );
  const list = (
    (await invokeAgentTool(fyo, 'get_vat_invoice_list', {
      kind: 'purchase',
      fromDate: '2026-08-01',
      toDate: '2026-08-31',
    })) as Any
  ).result;
  const row = list.rows.find((x: Any) => x.invoice === asset);
  t.deepEqual(
    [row.rate, Number(row.net), Number(row.vat)],
    ['10', 50000000, 5000000],
    'at its rate in the list'
  );
  // What the return showed before it counted 1332: for "before and now".
  const range = {
    kind: 'purchase' as const,
    fromDate: '2026-08-01',
    toDate: '2026-08-31',
  };
  const vat = async (more = {}) =>
    (await getVatInvoiceList(fyo, { ...range, ...more })).rows
      .filter((x) => x.invoice === asset)
      .reduce((n, x) => n + Number(x.vat), 0);
  t.deepEqual(
    [await vat(), await vat({ asBefore: true })],
    [5000000, 0],
    'the earlier rule still leaves 1332 out'
  );
});
closeTestFyo(fyo, __filename);
