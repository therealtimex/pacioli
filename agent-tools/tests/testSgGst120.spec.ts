/**
 * #120 SG4: Singapore's GST codes (regional/sg.ts) and each document's own
 * codes (models/baseModels/Invoice/singaporeInvoice.ts).
 *
 * - Setup on Singapore's chart makes ten templates, named by IRAS code:
 *   SR, ZR, ES33, ESN33 and OS on GST-Output; TX, ZP, EP, OP and NR on
 *   GST-Input; SR and TX at 9%, the rest at 0. The standard chart gets none.
 * - SR and TX post 9% to the cent: a sale's GST to GST-Output, a purchase's
 *   to GST-Input.
 * - A sale takes only supply codes and a purchase only purchase codes; SR
 *   and TX need a GST registration number. Refused on save, on the line's
 *   tax field, in Product/UX's words (words-120, SG4), by the model and
 *   through the agent tools alike. Nothing is saved.
 * - In a Singapore company the pack's ten templates are kept: no new
 *   template takes one's name (in any case), and they aren't changed. Where
 *   the company has no such template (a file made before SG4, or on the
 *   standard chart), the names are open, and the owner's own may be changed
 *   unless it is as the pack makes it (verifier S2-1). Elsewhere a template
 *   may be called TX, and a sale may take it.
 *
 * All names, numbers and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import { offeredCountries } from 'server/companySetup';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import type { QueryFilter } from 'utils/db/types';
import { AgentToolError, httpStatusFor } from '../errors';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SG_CHART = 'Singapore - Chart of Accounts';
const fyo: Fyo = getTestFyo();
const who = { agentId: 'sg-gst-120', reason: 'SG4 test (synthetic)' };
let seq = 0;
const k = (s: string) => `sg-gst-120-${s}-${++seq}`;

const CUSTOMER = 'Sample Customer Pte. Ltd.';
const SUPPLIER = 'Sample Supplier Pte. Ltd.';
const ITEM = 'Sample Consulting (synthetic)';
/** A made-up number in the GST registration number's shape. */
const GST_NO = 'M91234567X';

async function write(tool: string, input: Record<string, unknown>) {
  return (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: k(tool),
      ...who,
      ...input,
    })
  ).result as Any;
}

/** A read tool: no key, agent or reason. */
async function read(tool: string, input: Record<string, unknown> = {}) {
  return (await invokeAgentTool(fyo, tool, input)).result as Any;
}

async function fails(
  tool: string,
  input: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await invokeAgentTool(fyo, tool, { idempotencyKey: k(tool), ...who, ...input });
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}

async function setGstNumber(value: string) {
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({ gstRegistrationNumber: value } as DocValueMap);
}

function draft(kind: 'sales' | 'purchase', lines: [number, string][]) {
  const sales = kind === 'sales';
  return fyo.doc.getNewDoc(
    sales ? ModelNameEnum.SalesInvoice : ModelNameEnum.PurchaseInvoice,
    {
      party: sales ? CUSTOMER : SUPPLIER,
      date: parseCalendarDate('2026-03-10'),
      items: lines.map(([rate, tax]) => ({
        item: ITEM,
        rate: fyo.pesa(rate),
        quantity: 1,
        tax,
      })),
    } as DocValueMap
  ) as Invoice;
}

/** Saved, or the refusal's code, field and words. */
async function save(doc: Invoice): Promise<string[]> {
  try {
    await doc.runFormulas();
    await doc.sync();
  } catch (error) {
    const e = error as { code?: string; field?: string; message: string };
    return [String(e.code), String(e.field), e.message];
  }
  return ['saved'];
}

async function ledger(name: string) {
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name, reverted: false },
    })) as { account: string; debit: string; credit: string }[]
  )
    .map(
      (r) =>
        `${r.account} ${fyo.pesa(r.debit).sub(r.credit).float.toFixed(2)}`
    )
    .sort();
}

const count = async (schemaName: string, filters: QueryFilter) =>
  ((await fyo.db.getAllRaw(schemaName, { fields: ['name'], filters })) as [])
    .length;

test('setup: a Singapore company on its own chart, a customer, a supplier and an item', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Singapore',
    companyName: 'Sample Trading Pte. Ltd.',
    bankName: 'Sample Bank',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  });
  t.equal(options.chartOfAccounts, SG_CHART);
  await setupInstance(':memory:', options, fyo);
  await write('create_party', { name: CUSTOMER, role: 'Customer' });
  await write('create_party', { name: SUPPLIER, role: 'Supplier' });
  await write('create_item', {
    name: ITEM,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales Income',
    expenseAccount: 'Legal and Professional Fees',
    tax: null,
  });
  t.end();
});

test('setup made the ten GST templates, each on its side\'s account at its rate', async (t) => {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
    fields: ['parent', 'account', 'rate'],
    orderBy: 'parent',
    order: 'asc',
  })) as { parent: string; account: string; rate: number }[];
  t.deepEqual(
    rows.map((r) => `${r.parent} ${r.account} ${Number(r.rate)}`).sort(),
    [
      'EP GST-Input 0',
      'ES33 GST-Output 0',
      'ESN33 GST-Output 0',
      'NR GST-Input 0',
      'OP GST-Input 0',
      'OS GST-Output 0',
      'SR GST-Output 9',
      'TX GST-Input 9',
      'ZP GST-Input 0',
      'ZR GST-Output 0',
    ],
    'SR, ZR, ES33, ESN33 and OS on GST-Output; TX, ZP, EP, OP and NR on GST-Input; one row each'
  );
  const listed = await read('get_tax_templates');
  t.deepEqual(
    (listed.templates as Any[])
      .filter((x) => x.reserved)
      .map((x) => x.name)
      .sort(),
    ['EP', 'ES33', 'ESN33', 'NR', 'OP', 'OS', 'SR', 'TX', 'ZP', 'ZR'],
    'all ten read as reserved'
  );
  t.end();
});

test('SR and TX post 9% to the cent, once the company has a GST registration number', async (t) => {
  await setGstNumber(GST_NO);

  const sale = draft('sales', [[100, 'SR']]);
  t.deepEqual(await save(sale), ['saved']);
  await sale.submit();
  t.deepEqual(
    await ledger(sale.name!),
    ['Debtors 109.00', 'GST-Output -9.00', 'Sales Income -100.00'],
    'a sale of 100.00 on SR: 9.00 to GST-Output'
  );

  const purchase = draft('purchase', [[100, 'TX']]);
  t.deepEqual(await save(purchase), ['saved']);
  await purchase.submit();
  t.deepEqual(
    await ledger(purchase.name!),
    ['Creditors -109.00', 'GST-Input 9.00', 'Legal and Professional Fees 100.00'],
    'a purchase of 100.00 on TX: 9.00 to GST-Input'
  );

  const odd = draft('sales', [[33.33, 'SR']]);
  t.deepEqual(await save(odd), ['saved']);
  t.equal(
    odd.grandTotal?.float.toFixed(2),
    '36.33',
    '33.33 at 9% is 2.9997: 3.00 GST, 36.33 in all'
  );
  await odd.submit();
  t.deepEqual(
    await ledger(odd.name!),
    ['Debtors 36.33', 'GST-Output -3.00', 'Sales Income -33.33'],
    'posted to the cent'
  );

  const zero = draft('sales', [[100, 'ZR'], [50, 'OS']]);
  t.deepEqual(await save(zero), ['saved']);
  t.equal(zero.grandTotal?.float.toFixed(2), '150.00', 'ZR and OS charge nothing');
  t.end();
});

test('a code from the other side is refused on its line, in Product/UX\'s words', async (t) => {
  t.deepEqual(
    await save(draft('sales', [[100, 'SR'], [100, 'TX']])),
    [
      'SG_GST_CODE_OTHER_SIDE',
      'items[1].tax',
      'TX is a code for purchases. On a sale, use SR, ZR, ES33, ESN33 or OS. Nothing was saved.',
    ],
    'a sale with TX on its second line'
  );
  t.deepEqual(
    await save(draft('purchase', [[100, 'SR']])),
    [
      'SG_GST_CODE_OTHER_SIDE',
      'items[0].tax',
      'SR is a code for sales. On a purchase, use TX, ZP, EP, OP or NR. Nothing was saved.',
    ],
    'a purchase with SR'
  );
  for (const code of ['ZP', 'EP', 'OP', 'NR'])
    t.equal(
      (await save(draft('sales', [[10, code]])))[0],
      'SG_GST_CODE_OTHER_SIDE',
      `a sale with ${code}`
    );
  for (const code of ['ZR', 'ES33', 'ESN33', 'OS'])
    t.equal(
      (await save(draft('purchase', [[10, code]])))[0],
      'SG_GST_CODE_OTHER_SIDE',
      `a purchase with ${code}`
    );

  const before = await count(ModelNameEnum.SalesInvoice, {});
  const err = await fails('create_draft_sales_invoice', {
    party: CUSTOMER,
    date: '2026-03-11',
    items: [{ item: ITEM, quantity: 1, rate: '100', tax: 'NR' }],
  });
  t.deepEqual(
    [
      err.code,
      err.details?.field,
      err.details?.reason,
      err.details?.tax,
      err.message,
    ],
    [
      'VALIDATION_ERROR',
      'items[0].tax',
      'SG_GST_CODE_OTHER_SIDE',
      'NR',
      'NR is a code for purchases. On a sale, use SR, ZR, ES33, ESN33 or OS. Nothing was saved.',
    ],
    'the agent tool: the same words, on the line\'s tax field, with the code'
  );
  t.equal(
    httpStatusFor(err.code),
    400,
    'a 400, which the invoice page shows at the line'
  );
  t.equal(await count(ModelNameEnum.SalesInvoice, {}), before, 'nothing was saved');
  t.end();
});

test('without a GST registration number, SR and TX are refused; the 0% codes are not', async (t) => {
  await setGstNumber('');
  t.deepEqual(
    await save(draft('sales', [[100, 'ZR'], [100, 'SR']])),
    [
      'SG_GST_NOT_REGISTERED',
      'items[1].tax',
      'SR charges GST, and this company has no GST registration number in Settings. Leave the line without a GST code, or add the number in Settings if the company is registered. Nothing was saved.',
    ],
    'a sale with SR'
  );
  t.deepEqual(
    (await save(draft('purchase', [[100, 'TX']]))).slice(0, 2),
    ['SG_GST_NOT_REGISTERED', 'items[0].tax'],
    'a purchase with TX'
  );
  t.deepEqual(
    (await save(draft('sales', [[100, 'TX']])))[0],
    'SG_GST_CODE_OTHER_SIDE',
    'the other side is said first'
  );
  for (const [kind, code] of [
    ['sales', 'ZR'],
    ['sales', 'ES33'],
    ['sales', 'ESN33'],
    ['sales', 'OS'],
    ['purchase', 'ZP'],
    ['purchase', 'EP'],
    ['purchase', 'OP'],
    ['purchase', 'NR'],
    ['sales', ''],
  ] as const)
    t.deepEqual(
      await save(draft(kind, [[10, code]])),
      ['saved'],
      `${kind} on ${code || 'no code'}: saved`
    );

  const err = await fails('create_draft_purchase_invoice', {
    party: SUPPLIER,
    date: '2026-03-11',
    items: [{ item: ITEM, quantity: 1, rate: '100', tax: 'TX' }],
  });
  t.deepEqual(
    [err.details?.field, err.details?.reason, err.details?.tax],
    ['items[0].tax', 'SG_GST_NOT_REGISTERED', 'TX'],
    'through the agent tool too'
  );

  await setGstNumber('   ');
  t.equal(
    (await save(draft('sales', [[100, 'SR']])))[0],
    'SG_GST_NOT_REGISTERED',
    'spaces are no number'
  );
  await setGstNumber(GST_NO);
  t.deepEqual(await save(draft('sales', [[100, 'SR']])), ['saved'], 'with the number: saved');
  t.end();
});

test('the pack\'s ten templates are kept: no new template takes one\'s name, and they are not changed', async (t) => {
  for (const name of ['SR', 'tx', 'Es33']) {
    const err = await fails('create_tax_template', {
      name,
      details: [{ account: 'GST-Output', rate: '9' }],
    });
    t.deepEqual(
      [err.code, err.details?.field, err.details?.taxCode, err.message],
      [
        'VALIDATION_ERROR',
        'name',
        'RESERVED_NAME',
        `name: ${name.toUpperCase()} is one of the Singapore GST codes, and this company already has its template. Use that template, or give yours another name. Nothing was saved.`,
      ],
      `create "${name}"`
    );
  }
  const changed = await fails('update_tax_template', {
    template: 'SR',
    details: [{ account: 'GST-Output', rate: '8' }],
  });
  t.deepEqual(
    [changed.code, changed.details?.field, changed.details?.taxCode],
    ['VALIDATION_ERROR', 'template', 'RESERVED_NAME'],
    'SR is not changed'
  );
  t.equal(
    changed.message,
    'template: SR is one of the Singapore GST codes, kept as setup makes it: GST-Output at 9%. Pacioli reads which side, and later which GST return box, a line goes to from that name, so it can\'t be changed. To use another rate or account, make a new template with another name. Nothing was changed.'
  );
  t.ok(
    await write('create_tax_template', {
      name: 'GST 9% (owner\'s own, synthetic)',
      details: [{ account: 'GST-Output', rate: '9' }],
    }),
    'another name is fine'
  );
  t.end();
});

test('a Singapore file without the pack\'s templates may make the codes itself (verifier S2-1)', async (t) => {
  const older = getTestFyo();
  const call = async (tool: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(older, tool, {
        idempotencyKey: k(tool),
        ...who,
        ...input,
      })
    ).result as Any;
  // Closed whatever happens, so a failure fails instead of hanging.
  try {
    const options = await resolveSetupWizardOptions(older, {
      country: 'Singapore',
      companyName: 'Sample Older Pte. Ltd.',
      bankName: 'Sample Bank',
      chartOfAccounts: SG_CHART,
    });
    await setupInstance(':memory:', options, older);
    // A file made before SG4: Singapore's chart, none of the ten templates.
    for (const code of ['SR', 'ZR', 'ES33', 'ESN33', 'OS', 'TX', 'ZP', 'EP', 'OP', 'NR'])
      await (await older.doc.getDoc(ModelNameEnum.Tax, code)).delete();

    const sr = await call('create_tax_template', {
      name: 'SR',
      details: [{ account: 'GST-Output', rate: '9' }],
    });
    t.deepEqual([sr.name, sr.reserved], ['SR', true], 'SR as the pack makes it: made, then kept');
    const kept = await call('update_tax_template', {
      template: 'SR',
      details: [{ account: 'GST-Output', rate: '8' }],
    }).then(
      () => null,
      (err: AgentToolError) => err.details?.taxCode
    );
    t.equal(kept, 'RESERVED_NAME', 'and not changed');

    const tx = await call('create_tax_template', {
      name: 'TX',
      details: [{ account: 'GST-Input', rate: '8' }],
    });
    t.deepEqual([tx.name, tx.reserved], ['TX', false], 'TX at 8%: made, the owner\'s own');
    const changed = await call('update_tax_template', {
      template: 'TX',
      details: [{ account: 'GST-Input', rate: '9' }],
    });
    t.deepEqual(
      [changed.changed, changed.reserved],
      [true, true],
      'changed like any template, to the pack\'s shape, and kept from then on'
    );

    // Not the pack's shape either (verifier S4-7): a second row, or a
    // payment account. The owner's own, and changed like any template.
    const zr = await call('create_tax_template', {
      name: 'ZR',
      details: [
        { account: 'GST-Output', rate: '0' },
        { account: 'GST-Input', rate: '0' },
      ],
    });
    const os = await call('create_tax_template', {
      name: 'OS',
      details: [{ account: 'GST-Output', rate: '0', paymentAccount: 'GST-Input' }],
    });
    t.deepEqual(
      [zr.reserved, os.reserved],
      [false, false],
      'a second row, or a payment account: the owner\'s own'
    );
  } catch (err) {
    t.fail(`setup or a call failed: ${String(err)}`);
  } finally {
    await older.close();
  }
  t.end();
});

test('outside Singapore, the codes are ordinary names: a sale may take TX', async (t) => {
  const settings = fyo.singles.SystemSettings!;
  const country = settings.countryCode;
  // The schema map is frozen; the country is changed in memory only.
  settings.countryCode = 'us';
  try {
    t.deepEqual(await save(draft('sales', [[100, 'TX']])), ['saved'], 'a sale on TX');
    await setGstNumber('');
    t.deepEqual(await save(draft('sales', [[100, 'SR']])), ['saved'], 'SR with no number');
    const listed = await read('get_tax_templates');
    t.deepEqual(
      (listed.templates as Any[]).filter((x) => x.reserved).map((x) => x.name),
      [],
      'none reserved'
    );
  } finally {
    settings.countryCode = country;
    await setGstNumber(GST_NO);
  }
  t.end();
});

test('a Singapore company on the standard chart gets no GST templates', async (t) => {
  const other = getTestFyo();
  const sg = offeredCountries().find((c) => c.name === 'Singapore');
  const standard = sg?.charts.find((c) => c !== SG_CHART) as string;
  // Closed whatever happens: a setup that throws would otherwise leave this
  // company open, and the spec would hang instead of failing.
  try {
    const options = await resolveSetupWizardOptions(other, {
      country: 'Singapore',
      companyName: 'Sample Holdings Pte. Ltd.',
      bankName: 'Sample Bank',
      chartOfAccounts: standard,
    });
    await setupInstance(':memory:', options, other);
    t.equal(
      ((await other.db.getAllRaw(ModelNameEnum.Tax, {
        fields: ['name'],
        filters: { name: ['in', ['SR', 'TX']] },
      })) as []).length,
      0,
      `${standard}: no SR, no TX`
    );
    // The standard chart's Duties and Taxes is an empty group: the owner
    // adds a tax account first.
    const taxAccount = 'GST Payable (synthetic)';
    await other.doc
      .getNewDoc(ModelNameEnum.Account, {
        name: taxAccount,
        parentAccount: 'Duties and Taxes',
        rootType: 'Liability',
        accountType: 'Tax',
        isGroup: false,
      })
      .sync();
    const sr = (
      await invokeAgentTool(other, 'create_tax_template', {
        idempotencyKey: k('create_tax_template'),
        ...who,
        name: 'SR',
        details: [{ account: taxAccount, rate: '9' }],
      })
    ).result as Any;
    t.deepEqual([sr.name, sr.reserved], ['SR', false], `${standard}: the owner may make SR`);
  } catch (err) {
    t.fail(`${standard}: setup failed: ${String(err)}`);
  } finally {
    await other.close();
  }
  t.end();
});

test('close the company', async (t) => {
  await fyo.close();
  t.end();
});
