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
 * #120 SG9a: SRLVG (9%) and SRCA-S (0) on GST-Output, ME (0) on GST-Input,
 * so setup makes thirteen. SRLVG posts 9% and needs a GST registration
 * number; SRCA-S and ME post no GST. A sale takes SRLVG and SRCA-S, a
 * purchase ME, and the other side refuses each, by the model, the agent
 * tools and the CSV import. A company made before SG9a gets each through
 * create_tax_template, only as setup makes it.
 *
 * #120 SG9b: setup also makes TXCA, two rows (GST-Input 9, GST-Output -9),
 * so fourteen templates; TXRC-TS isn't made (testSgTwoSided120 covers the
 * two codes). The purchase side's words list both.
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
import { createTaxTemplateTool } from '../tools/taxTemplates';
import { submitAsBeforeGstn } from './sgBeforeGstn';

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

test("setup made the fourteen GST templates, each on its side's account at its rate (SG9b: TXCA's two rows; no TXRC-TS)", async (t) => {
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
      'ME GST-Input 0',
      'NR GST-Input 0',
      'OP GST-Input 0',
      'OS GST-Output 0',
      'SR GST-Output 9',
      'SRCA-S GST-Output 0',
      'SRLVG GST-Output 9',
      'TX GST-Input 9',
      'TXCA GST-Input 9',
      'TXCA GST-Output -9',
      'ZP GST-Input 0',
      'ZR GST-Output 0',
    ],
    'SR, ZR, ES33, ESN33, OS, SRLVG and SRCA-S on GST-Output; TX, ZP, EP, OP, NR and ME on GST-Input; SR, SRLVG and TX at 9%; one row each; TXCA two rows, GST-Input 9 and GST-Output -9; no TXRC-TS'
  );
  const listed = await read('get_tax_templates');
  t.deepEqual(
    (listed.templates as Any[])
      .filter((x) => x.reserved)
      .map((x) => x.name)
      .sort(),
    [
      'EP',
      'ES33',
      'ESN33',
      'ME',
      'NR',
      'OP',
      'OS',
      'SR',
      'SRCA-S',
      'SRLVG',
      'TX',
      'TXCA',
      'ZP',
      'ZR',
    ],
    'all fourteen read as reserved'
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
      'TX is a code for purchases. On a sale, use SR, ZR, ES33, ESN33, OS, SRLVG or SRCA-S. Nothing was saved.',
    ],
    'a sale with TX on its second line'
  );
  t.deepEqual(
    await save(draft('purchase', [[100, 'SR']])),
    [
      'SG_GST_CODE_OTHER_SIDE',
      'items[0].tax',
      'SR is a code for sales. On a purchase, use TX, ZP, EP, OP, NR, ME, TXCA or TXRC-TS. Nothing was saved.',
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
      'NR is a code for purchases. On a sale, use SR, ZR, ES33, ESN33, OS, SRLVG or SRCA-S. Nothing was saved.',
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

test('SG9a: an SRLVG sale of 100.00 posts 9.00 to GST-Output; an SRCA-S sale and an ME purchase post no GST', async (t) => {
  await setGstNumber(GST_NO);
  const lvg = draft('sales', [[100, 'SRLVG']]);
  t.deepEqual(await save(lvg), ['saved']);
  t.equal(lvg.grandTotal?.float.toFixed(2), '109.00', 'SRLVG charges 9%');
  await lvg.submit();
  t.deepEqual(
    await ledger(lvg.name!),
    ['Debtors 109.00', 'GST-Output -9.00', 'Sales Income -100.00'],
    'an SRLVG sale of 100.00: 9.00 to GST-Output, as SR'
  );

  const ca = draft('sales', [[12000, 'SRCA-S']]);
  t.deepEqual(await save(ca), ['saved']);
  t.equal(ca.grandTotal?.float.toFixed(2), '12000.00', 'SRCA-S charges nothing');
  // task gstn: as posted before L-gstn-1 (sgBeforeGstn.ts).
  await submitAsBeforeGstn(ca);
  t.deepEqual(
    (await ledger(ca.name!)).filter((r) => !r.endsWith(' 0.00')),
    ['Debtors 12000.00', 'Sales Income -12000.00'],
    'an SRCA-S sale: no GST posted (the customer accounts for it)'
  );

  const me = draft('purchase', [[5000, 'ME']]);
  t.deepEqual(await save(me), ['saved']);
  t.equal(me.grandTotal?.float.toFixed(2), '5000.00', 'ME charges nothing');
  await me.submit();
  t.deepEqual(
    (await ledger(me.name!)).filter((r) => !r.endsWith(' 0.00')),
    ['Creditors -5000.00', 'Legal and Professional Fees 5000.00'],
    'an ME purchase: no GST posted (suspended)'
  );
  t.end();
});

test('SG9a: without a GST registration number, SRLVG is refused as SR is; SRCA-S and ME are not', async (t) => {
  await setGstNumber('');
  try {
    t.deepEqual(
      await save(draft('sales', [[100, 'SRLVG']])),
      [
        'SG_GST_NOT_REGISTERED',
        'items[0].tax',
        'SRLVG charges GST, and this company has no GST registration number in Settings. Leave the line without a GST code, or add the number in Settings if the company is registered. Nothing was saved.',
      ],
      'a sale on SRLVG'
    );
    t.deepEqual(
      await save(draft('sales', [[12000, 'SRCA-S']])),
      ['saved'],
      'SRCA-S charges nothing: saved'
    );
    t.deepEqual(
      await save(draft('purchase', [[100, 'ME']])),
      ['saved'],
      'ME charges nothing: saved'
    );
    const before = await count(ModelNameEnum.SalesInvoice, {});
    const err = await fails('create_draft_sales_invoice', {
      party: CUSTOMER,
      date: '2026-03-12',
      items: [{ item: ITEM, quantity: 1, rate: '100', tax: 'SRLVG' }],
    });
    t.deepEqual(
      [err.details?.field, err.details?.reason, err.details?.tax],
      ['items[0].tax', 'SG_GST_NOT_REGISTERED', 'SRLVG'],
      'through the agent tool too'
    );
    t.equal(await count(ModelNameEnum.SalesInvoice, {}), before, 'nothing was saved');
  } finally {
    await setGstNumber(GST_NO);
  }
  t.end();
});

test('SG9a: a sale takes SRLVG and SRCA-S, a purchase ME; the other side refuses each, by the model, the agent tools and the CSV import', async (t) => {
  for (const [kind, code] of [
    ['sales', 'SRLVG'],
    ['sales', 'SRCA-S'],
    ['purchase', 'ME'],
  ] as const)
    t.deepEqual(await save(draft(kind, [[10, code]])), ['saved'], `${kind} on ${code}: saved`);

  t.deepEqual(
    await save(draft('sales', [[100, 'SR'], [100, 'ME']])),
    [
      'SG_GST_CODE_OTHER_SIDE',
      'items[1].tax',
      'ME is a code for purchases. On a sale, use SR, ZR, ES33, ESN33, OS, SRLVG or SRCA-S. Nothing was saved.',
    ],
    'a sale with ME on its second line'
  );
  t.deepEqual(
    await save(draft('purchase', [[100, 'SRLVG']])),
    [
      'SG_GST_CODE_OTHER_SIDE',
      'items[0].tax',
      'SRLVG is a code for sales. On a purchase, use TX, ZP, EP, OP, NR, ME, TXCA or TXRC-TS. Nothing was saved.',
    ],
    'a purchase with SRLVG'
  );
  t.equal(
    (await save(draft('purchase', [[100, 'SRCA-S']])))[0],
    'SG_GST_CODE_OTHER_SIDE',
    'a purchase with SRCA-S'
  );

  const sales = await count(ModelNameEnum.SalesInvoice, {});
  const purchases = await count(ModelNameEnum.PurchaseInvoice, {});
  for (const [tool, code, side] of [
    ['create_draft_sales_invoice', 'ME', 'purchases'],
    ['create_draft_purchase_invoice', 'SRLVG', 'sales'],
    ['create_draft_purchase_invoice', 'SRCA-S', 'sales'],
  ] as const) {
    const err = await fails(tool, {
      party: tool.includes('sales') ? CUSTOMER : SUPPLIER,
      date: '2026-03-12',
      items: [{ item: ITEM, quantity: 1, rate: '100', tax: code }],
    });
    t.deepEqual(
      [err.code, err.details?.field, err.details?.reason, err.details?.tax],
      ['VALIDATION_ERROR', 'items[0].tax', 'SG_GST_CODE_OTHER_SIDE', code],
      `${tool} with ${code}: refused on the line's tax field`
    );
    t.ok(err.message.startsWith(`${code} is a code for ${side}.`), err.message);
  }
  t.deepEqual(
    [
      await count(ModelNameEnum.SalesInvoice, {}),
      await count(ModelNameEnum.PurchaseInvoice, {}),
    ],
    [sales, purchases],
    'nothing was saved'
  );
  t.end();
});

test('SG9a: the CSV import makes each row through the draft tools, so the side check refuses ME on a sale there too', async (t) => {
  const sales = await count(ModelNameEnum.SalesInvoice, {});
  const mapping = {
    name: 'Sample old system sales (synthetic)',
    documentType: 'SalesInvoice',
    dateFormat: 'YYYY-MM-DD',
    fields: [
      { field: 'invoice', column: 'No' },
      { field: 'party', column: 'Customer' },
      { field: 'date', column: 'Date' },
      { field: 'item', column: 'Item' },
      { field: 'quantity', column: 'Qty' },
      { field: 'rate', column: 'Price' },
      { field: 'tax', column: 'GST code' },
    ],
  };
  await write('set_csv_mapping', mapping);
  const csv = [
    'No,Customer,Date,Item,Qty,Price,GST code',
    `S-1,${CUSTOMER},2026-03-13,${ITEM},1,100.00,SRLVG`,
    `S-2,${CUSTOMER},2026-03-13,${ITEM},1,100.00,ME`,
  ].join('\n');
  const err = await fails('import_csv', { mapping: mapping.name, content: csv });
  const rows = (err.details?.rows as Any[]) ?? [];
  t.deepEqual(
    [err.code, rows.map((r) => r.line)],
    ['VALIDATION_ERROR', [3]],
    'the CSV import: the ME row (line 3) refused'
  );
  t.ok(
    /ME is a code for purchases\./.test(String(rows[0]?.issues?.[0]?.message)),
    `in the check's words: ${rows[0]?.issues?.[0]?.message}`
  );
  t.equal(await count(ModelNameEnum.SalesInvoice, {}), sales, 'nothing kept: the SRLVG row rolled back too');
  t.end();
});

test('SG9a: a Singapore company made before SG9a gets SRLVG, SRCA-S and ME through create_tax_template, only as setup makes them', async (t) => {
  const older = getTestFyo();
  const call = async (tool: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(older, tool, {
        idempotencyKey: k(tool),
        ...who,
        ...input,
      })
    ).result as Any;
  const refused = async (tool: string, input: Record<string, unknown>) => {
    try {
      await call(tool, input);
    } catch (err) {
      if (err instanceof AgentToolError) return err;
      throw err;
    }
    throw new Error(`${tool} unexpectedly succeeded`);
  };
  const taxes = async () =>
    ((await older.db.getAllRaw(ModelNameEnum.Tax, { fields: ['name'] })) as {
      name: string;
    }[])
      .map((x) => x.name)
      .sort();
  try {
    const options = await resolveSetupWizardOptions(older, {
      country: 'Singapore',
      companyName: 'Sample Earlier Pte. Ltd.',
      bankName: 'Sample Bank',
      chartOfAccounts: SG_CHART,
    });
    await setupInstance(':memory:', options, older);
    // A file made after SG4 and before SG9a: SG4's ten, not the three
    // (nor SG9b's TXCA).
    for (const code of ['SRLVG', 'SRCA-S', 'ME', 'TXCA'])
      await (await older.doc.getDoc(ModelNameEnum.Tax, code)).delete();
    const ten = await taxes();
    t.equal(ten.length, 10, 'SG4\'s ten templates');

    // Any other shape, or another spelling, under those names: refused.
    for (const [name, details, why] of [
      ['SRLVG', [{ account: 'GST-Output', rate: '8' }], 'another rate'],
      ['SRLVG', [{ account: 'GST-Input', rate: '9' }], 'the other side\'s account'],
      ['SRCA-S', [{ account: 'GST-Output', rate: '9' }], 'a rate'],
      [
        'SRCA-S',
        [
          { account: 'GST-Output', rate: '0' },
          { account: 'GST-Input', rate: '0' },
        ],
        'a second row',
      ],
      ['ME', [{ account: 'GST-Input', rate: '9' }], 'a rate'],
      [
        'ME',
        [{ account: 'GST-Input', rate: '0', paymentAccount: 'GST-Output' }],
        'a payment account',
      ],
      ['srlvg', [{ account: 'GST-Output', rate: '9' }], 'another case'],
    ] as const) {
      const err = await refused('create_tax_template', { name, details });
      t.deepEqual(
        [err.code, err.details?.field, err.details?.taxCode],
        ['VALIDATION_ERROR', 'name', 'RESERVED_NAME'],
        `${name} with ${why}: refused`
      );
    }
    const words = await refused('create_tax_template', {
      name: 'SRLVG',
      details: [{ account: 'GST-Output', rate: '8' }],
    });
    t.equal(
      words.message,
      'name: SRLVG is one of the Singapore GST codes. Pacioli reads which side, and which GST return box, a line goes to from that name, so a template called SRLVG is kept as setup makes it: named SRLVG, with one row on GST-Output at 9% and no payment account. Give it that row, or give yours another name. Nothing was saved.',
      'the refusal says the shape setup makes'
    );
    t.deepEqual(await taxes(), ten, 'nothing was saved');

    // As setup makes them: made, and kept from then on.
    for (const [name, account, rate] of [
      ['SRLVG', 'GST-Output', 9],
      ['SRCA-S', 'GST-Output', 0],
      ['ME', 'GST-Input', 0],
    ] as const) {
      const made = await call('create_tax_template', {
        name,
        details: [{ account, rate: String(rate) }],
      });
      t.deepEqual(
        [made.name, made.reserved, made.details.map((d: Any) => `${d.account} ${d.rate}`)],
        [name, true, [`${account} ${rate}`]],
        `${name}: made as setup makes it, and reserved`
      );
      const again = await refused('create_tax_template', {
        name: name.toLowerCase(),
        details: [{ account, rate: String(rate) }],
      });
      t.equal(again.details?.taxCode, 'RESERVED_NAME', `${name}: a second one refused`);
      const changed = await refused('update_tax_template', {
        template: name,
        details: [{ account, rate: '5' }],
      });
      t.equal(changed.details?.taxCode, 'RESERVED_NAME', `${name}: not changed`);
    }

    // The company's documents take them on their side.
    const s = await older.doc.getDoc(ModelNameEnum.AccountingSettings);
    await s.setAndSync({ gstRegistrationNumber: GST_NO } as DocValueMap);
    await call('create_party', { name: CUSTOMER, role: 'Customer' });
    await call('create_item', {
      name: ITEM,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales Income',
      expenseAccount: 'Legal and Professional Fees',
      tax: null,
    });
    const sale = await call('create_draft_sales_invoice', {
      party: CUSTOMER,
      date: '2026-03-14',
      items: [{ item: ITEM, quantity: 1, rate: '100', tax: 'SRLVG' }],
    });
    t.equal(sale.draft?.grandTotal ?? sale.grandTotal, '109.00', 'a sale on the new SRLVG: 9% on 100.00');
  } catch (err) {
    t.fail(`setup or a call failed: ${String(err)}`);
  } finally {
    await older.close();
  }
  t.end();
});

test('SG9a: a template named ME made before SG9a, not as setup makes it, is changed only to setup\'s row', async (t) => {
  const older = getTestFyo();
  try {
    const options = await resolveSetupWizardOptions(older, {
      country: 'Singapore',
      companyName: 'Sample Earliest Pte. Ltd.',
      bankName: 'Sample Bank',
      chartOfAccounts: SG_CHART,
    });
    await setupInstance(':memory:', options, older);
    await (await older.doc.getDoc(ModelNameEnum.Tax, 'ME')).delete();
    // Saved before SG9a, when ME was an ordinary name.
    await older.doc
      .getNewDoc(ModelNameEnum.Tax, {
        name: 'ME',
        details: [{ account: 'GST-Input', rate: 9 }],
      })
      .sync();
    const update = (rate: string) =>
      invokeAgentTool(older, 'update_tax_template', {
        idempotencyKey: k('update_tax_template'),
        ...who,
        template: 'ME',
        details: [{ account: 'GST-Input', rate }],
      }).then(
        (out) => out.result as Any,
        (err: AgentToolError) => err
      );
    const other = await update('7');
    t.deepEqual(
      [other instanceof AgentToolError, other.details?.field, other.details?.taxCode],
      [true, 'template', 'RESERVED_NAME'],
      'another rate: refused'
    );
    t.ok(String(other.message).endsWith('Nothing was changed.'), other.message);
    const fixed = await update('0');
    t.deepEqual(
      [fixed.changed, fixed.reserved],
      [true, true],
      'setup\'s row: changed, and kept from then on'
    );
  } catch (err) {
    t.fail(`setup or a call failed: ${String(err)}`);
  } finally {
    await older.close();
  }
  t.end();
});

test('SG9a: create_tax_template\'s description names the three codes, so the agent knows it can add them', (t) => {
  const d = createTaxTemplateTool.description;
  t.ok(
    ['SRLVG', 'SRCA-S', 'ME'].every((c) => d.includes(c)) &&
      d.includes('a company made before SG9a lacks'),
    'SRLVG, SRCA-S and ME, and that a company made before SG9a lacks them'
  );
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
