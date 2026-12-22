/**
 * Issue 256: the rule's table (Tax/counterpartTax.ts), a row a check, on
 * invoices not saved: what a line takes when its item's tax is the other
 * side's, and why nothing is chosen. The tools over receipts and shipments
 * are in agent-tools/tests/testCounterpartTax256.spec.ts. Synthetic companies.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  chooseLineTaxes,
  counterpartOf,
  LineTaxNeededError,
} from 'models/baseModels/Tax/counterpartTax';
import type { StatedLineTax } from 'models/baseModels/Tax/lineTaxes';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

type More = NonNullable<Parameters<typeof chooseLineTaxes>[2]>;
interface Case extends More {
  date?: string;
  party?: string;
  stated?: StatedLineTax[];
}

const IN_CUT = '2026-07-01';

/** A test on its own company, closed however the test ends. */
function check(
  name: string,
  country: string,
  run: (t: test.Test, fyo: Fyo) => Promise<void>
) {
  test(`256: ${name}`, async (t) => {
    const fyo = await company(country);
    try {
      await run(t, fyo);
    } finally {
      await fyo.close();
    }
  });
}

async function company(country: string): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    country,
    companyName: `Công ty Mẫu ${country}`,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  return fyo;
}

async function party(
  fyo: Fyo,
  name: string,
  more: Record<string, string | boolean>
) {
  let address: string | undefined;
  if (more.country) {
    address = `Địa chỉ ${name}`;
    await fyo.doc
      .getNewDoc('Address', {
        name: address,
        addressLine1: '1 Đường Mẫu',
        city: 'Mẫu',
        country: more.country,
      })
      .sync();
  }
  const fields = { ...more };
  delete fields.country;
  await fyo.doc
    .getNewDoc('Party', {
      name,
      role: 'Both',
      ...fields,
      ...(address ? { address } : {}),
    })
    .sync();
}

/** An item whose own tax is `tax`, named after it. */
async function itemOn(fyo: Fyo, tax: string | null, group = false) {
  const name = `Hàng ${group ? 'nhóm ' : ''}${String(tax)}`;
  if (await fyo.db.exists('Item', name)) return name;
  if (group)
    await fyo.doc.getNewDoc('ItemGroup', { name: `Nhóm ${name}`, tax }).sync();
  const [income] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { rootType: 'Income', isGroup: false },
  })) as { name: string }[];
  await fyo.doc
    .getNewDoc('Item', {
      name,
      for: 'Both',
      incomeAccount: income.name,
      ...(group ? { itemGroup: `Nhóm ${name}` } : { tax }),
    })
    .sync();
  return name;
}

/** Each line's tax, and what was chosen; or the refusal. */
async function draft(
  fyo: Fyo,
  kind: 'bill' | 'sale',
  items: string[],
  c: Case = {}
) {
  const { date = IN_CUT, party: who = 'Bên Mẫu', stated = [], ...more } = c;
  const doc = fyo.doc.getNewDoc(
    kind === 'bill' ? 'PurchaseInvoice' : 'SalesInvoice',
    { party: who, date: parseCalendarDate(date) }
  ) as Invoice;
  await doc.set('party', who);
  for (const item of items) await doc.append('items', { item, quantity: 1 });
  try {
    const chosen = await chooseLineTaxes(doc, stated, more);
    return { taxes: doc.items!.map((r) => r.tax || null), chosen, lines: [] };
  } catch (err) {
    if (!(err instanceof LineTaxNeededError)) throw err;
    return {
      taxes: [],
      chosen: [],
      lines: err.lines,
      message: err.message,
      code: err.code,
    };
  }
}

/** One line's outcome in a word: the tax, or the reason none was chosen. */
async function outcome(
  fyo: Fyo,
  kind: 'bill' | 'sale',
  tax: string | null,
  c: Case = {}
) {
  const r = await draft(fyo, kind, [await itemOn(fyo, tax)], c);
  return r.lines.length ? r.lines[0].reason : r.taxes[0];
}

check('Vietnam, the table', 'Vietnam', async (t, fyo) => {
  await party(fyo, 'Bên Mẫu', {});
  await party(fyo, 'Bên Vietnam', { country: 'Vietnam' });
  await party(fyo, 'Bên Singapore', { country: 'Singapore' });
  await party(fyo, 'Bên USD', { currency: 'USD' });
  await party(fyo, 'Nhà thầu nước ngoài', { foreignContractor: true });

  const rows: [string, 'bill' | 'sale', string | null, Case, string | null][] =
    [
      ['10%', 'bill', 'VAT-10-OUT', {}, 'VAT-10-IN'],
      ['10%', 'sale', 'VAT-10-IN', {}, 'VAT-10-OUT'],
      [
        '5%, which can change with the seller',
        'bill',
        'VAT-5-OUT',
        {},
        'KIND_OF_DEAL',
      ],
      [
        '5%, which can change with the buyer',
        'sale',
        'VAT-5-IN',
        {},
        'KIND_OF_DEAL',
      ],
      ['8% in the cut', 'bill', 'VAT-8-OUT', {}, 'VAT-8-IN'],
      ['8% in the cut', 'sale', 'VAT-8-IN', {}, 'VAT-8-OUT'],
      ['the right side already', 'bill', 'VAT-0-IN', {}, 'VAT-0-IN'],
      ['no tax on the item', 'bill', null, {}, null],
      ['0%', 'bill', 'VAT-0-OUT', {}, 'KIND_OF_DEAL'],
      ['0%', 'sale', 'VAT-0-IN', {}, 'KIND_OF_DEAL'],
      ['KKKNT', 'bill', 'VAT-KKKNT-OUT', {}, 'KIND_OF_DEAL'],
      ['KCT, likewise', 'bill', 'VAT-KCT-OUT', {}, 'KIND_OF_DEAL'],
      ['KCT, likewise', 'sale', 'VAT-KCT-IN', {}, 'KIND_OF_DEAL'],
    ];
  for (const [what, kind, tax, c, want] of rows)
    t.equal(
      await outcome(fyo, kind, tax, c),
      want,
      `${kind}, ${what}: ${String(want)}`
    );

  for (const [tax, why] of [
    ['VAT-5-OUT', /farm produce is not subject from the grower/],
    ['VAT-KCT-OUT', /farm produce is not subject from the grower/],
    ['VAT-0-OUT', /0% depends on the sale being an export/],
    ['VAT-KKKNT-OUT', /VAT-KKKNT-OUT depends on the deal/],
  ] as const) {
    const item = await itemOn(fyo, tax);
    t.ok(
      why.test(String((await draft(fyo, 'bill', [item])).lines[0]?.why)),
      `${tax}: its own reason`
    );
    const given = `${tax.slice(0, -3)}IN`;
    t.deepEqual(
      (await draft(fyo, 'bill', [item], { stated: [{ line: 1, tax: given }] }))
        .taxes,
      [given],
      `${given} is taken when it is stated`
    );
  }

  // The cut's first and last days, and the days beside them.
  for (const [date, want] of [
    ['2025-06-30', 'CUT_DATE_UNKNOWN'],
    ['2025-07-01', 'VAT-8-IN'],
    ['2026-12-31', 'VAT-8-IN'],
    ['2027-01-01', 'CUT_DATE_UNKNOWN'],
  ])
    t.equal(
      await outcome(fyo, 'bill', 'VAT-8-OUT', { date }),
      want,
      `a bill dated ${date}: ${want}`
    );
  t.equal(
    await outcome(fyo, 'sale', 'VAT-8-IN', {
      date: '2027-01-05',
      shipmentDate: '2026-12-30',
    }),
    'VAT-8-OUT',
    'shipped in the cut, invoiced after it: the shipment decides'
  );
  t.equal(
    await outcome(fyo, 'sale', 'VAT-8-IN', {
      date: '2027-01-05',
      shipmentDate: '2027-01-02',
    }),
    'CUT_DATE_UNKNOWN',
    'shipped after the cut: not chosen'
  );
  t.equal(
    await outcome(fyo, 'sale', 'VAT-8-IN', {
      date: '2026-12-30',
      shipmentDate: '2027-01-02',
    }),
    'VAT-8-OUT',
    "invoiced in the cut, shipped after it: the invoice's date is asked first"
  );
  t.equal(
    await outcome(fyo, 'bill', 'VAT-10-OUT', { date: '2027-01-05' }),
    'VAT-10-IN',
    'the cut is about 8% only'
  );
  const early = await draft(fyo, 'bill', [await itemOn(fyo, 'VAT-8-OUT')], {
    date: '2025-06-20',
  });
  t.ok(
    /Pacioli knows the 8% cut only for 2025-07-01 to 2026-12-31, and the invoice is dated 2025-06-20/.test(
      String(early.message)
    ),
    "an earlier cut isn't denied: only what Pacioli knows is said"
  );

  for (const [who, kind, want] of [
    ['Bên Vietnam', 'bill', 'VAT-10-IN'],
    ['Bên Singapore', 'bill', 'PARTY_ABROAD'],
    ['Bên USD', 'bill', 'PARTY_ABROAD'],
    ['Nhà thầu nước ngoài', 'bill', 'PARTY_ABROAD'],
  ] as const)
    t.equal(
      await outcome(fyo, kind, 'VAT-10-OUT', { party: who }),
      want,
      `a bill from ${who}: ${want}`
    );
  t.equal(
    await outcome(fyo, 'sale', 'VAT-10-IN', { party: 'Bên Singapore' }),
    'PARTY_ABROAD',
    'a sale abroad may be an export: not chosen'
  );
  const hint = await counterpartOf(fyo, 'VAT-10-OUT', {
    side: 'purchase',
    date: IN_CUT,
    party: 'Bên USD',
  });
  t.equal(
    'reason' in hint && hint.reason,
    'PARTY_ABROAD',
    "no currency given (a refusal's hint): the party's"
  );

  const group = await itemOn(fyo, 'VAT-10-OUT', true);
  t.deepEqual(
    (await draft(fyo, 'bill', [group])).taxes,
    ['VAT-10-IN'],
    "the item group's tax, by the same rule"
  );
});

check(
  'Vietnam, several lines, stated taxes, the lists',
  'Vietnam',
  async (t, fyo) => {
    await party(fyo, 'Bên Mẫu', {});
    const ten = await itemOn(fyo, 'VAT-10-OUT');
    const zero = await itemOn(fyo, 'VAT-0-OUT');
    const none = await itemOn(fyo, null);
    const account = (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountNumber: '1331' },
      })) as { name: string }[]
    )[0].name;
    await fyo.doc
      .getNewDoc('Tax', {
        name: 'Thuế riêng 10',
        details: [{ account, rate: 10 }],
      })
      .sync();
    const own = await itemOn(fyo, 'Thuế riêng 10');
    // Issue 261: known by its account, 1331, so for purchases; 33312, the VAT
    // on imports, is on neither side.
    const [imports] = (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber: '33312' },
    })) as { name: string }[];
    await fyo.doc
      .getNewDoc('Tax', {
        name: 'Thuế nhập khẩu 10',
        details: [{ account: imports.name, rate: 10 }],
      })
      .sync();

    const two = await draft(fyo, 'bill', [ten, zero, zero]);
    t.deepEqual(
      two.lines.map((l) => [l.line, l.item, l.itemTax, l.reason]),
      [
        [2, zero, 'VAT-0-OUT', 'KIND_OF_DEAL'],
        [3, zero, 'VAT-0-OUT', 'KIND_OF_DEAL'],
      ],
      'one refusal names every line that needs a tax, and no other'
    );
    t.deepEqual(
      two.lines[0].fits,
      [
        'Thuế riêng 10',
        'VAT-0-IN',
        'VAT-10-IN',
        'VAT-5-IN',
        'VAT-8-IN',
        'VAT-KCT-IN',
        'VAT-KKKNT-IN',
      ],
      'what fits: the purchase templates'
    );
    t.deepEqual(
      two.lines[0].sideUnknown,
      ['Thuế nhập khẩu 10'],
      'apart: side not known'
    );
    t.equal(two.code, 'VAT_TEMPLATE_WRONG_SIDE', "today's code is kept");
    t.ok(
      String(two.message).endsWith(
        'lineTaxes: [{ line: 2, tax: "…" }, { line: 3, tax: "…" }].'
      ),
      'and the call to make'
    );

    const given = await draft(fyo, 'bill', [ten, ten, none], {
      stated: [
        { line: 2, tax: 'VAT-5-IN' },
        { line: 3, tax: 'Thuế riêng 10' },
      ],
    });
    t.deepEqual(
      given.taxes,
      ['VAT-10-IN', 'VAT-5-IN', 'Thuế riêng 10'],
      'two lines of one item, one stated; and a custom one where there was none'
    );
    t.deepEqual(
      given.chosen.map((c) => [c.line, c.itemTax, c.tax, c.from]),
      [[1, 'VAT-10-OUT', 'VAT-10-IN', 'counterpart']],
      'a stated tax is never said to be chosen'
    );
    const wrong = await draft(fyo, 'bill', [ten], {
      stated: [{ line: 1, tax: 'VAT-8-OUT' }],
    });
    t.deepEqual(
      wrong.lines.map((l) => [l.reason, l.statedTax]),
      [['STATED_OTHER_SIDE', 'VAT-8-OUT']],
      'a stated tax of the other side: refused'
    );
    t.equal(
      (await draft(fyo, 'bill', [own])).taxes[0],
      'Thuế riêng 10',
      'a custom template on the item: used as today'
    );

    // The rate is the templates' own, not the name's.
    const edited = await fyo.doc.getDoc('Tax', 'VAT-10-IN');
    await edited.set('details', [{ account, rate: 9 }]);
    await edited.sync();
    t.equal(
      (await draft(fyo, 'bill', [ten])).lines[0]?.reason,
      'NONE_FITS',
      'an edited rate no longer matches'
    );
    await (await fyo.doc.getDoc('Tax', 'VAT-8-IN')).delete();
    t.equal(
      await outcome(fyo, 'bill', 'VAT-8-OUT'),
      'NONE_FITS',
      'a deleted counterpart: none fits'
    );
  }
);

check(
  'Vietnam, a company not known to deduct VAT',
  'Vietnam',
  async (t, fyo) => {
    await party(fyo, 'Bên Mẫu', {});
    const settings = fyo.singles.AccountingSettings!;
    for (const type of ['household', 'landlord', 'micro']) {
      await settings.setAndSync('organizationType', type);
      // Issue 287: known not to deduct, its VAT goes into the cost.
      t.equal(
        await outcome(fyo, 'bill', 'VAT-10-OUT'),
        type === 'micro' ? 'VAT_NOT_DEDUCTED' : 'VAT-10-IN',
        `${type}: ${type === 'micro' ? 'no group known, not ' : ''}chosen`
      );
      t.equal(
        await outcome(fyo, 'sale', 'VAT-10-IN'),
        'VAT_NOT_DEDUCTED',
        `${type}: not on a sale`
      );
    }
    const asked: string[] = [];
    const deducts = (yes: boolean) => async (date: string) => {
      asked.push(date);
      return yes;
    };
    t.equal(
      await outcome(fyo, 'sale', 'VAT-10-IN', {
        date: '2027-02-03',
        shipmentDate: '2026-12-30',
        microDeductsVat: deducts(true),
      }),
      'VAT-10-OUT',
      'micro, a group that deducts: chosen'
    );
    t.equal(
      await outcome(fyo, 'bill', 'VAT-10-OUT', {
        microDeductsVat: deducts(false),
      }),
      'VAT_NOT_DEDUCTED',
      'micro, a group that does not: not chosen'
    );
    t.deepEqual(
      asked,
      ['2027-02-03', IN_CUT],
      "the group is the invoice date's"
    );
  }
);

check('Singapore', 'Singapore', async (t, fyo) => {
  await party(fyo, 'Bên Mẫu', { taxId: 'M90312345A' });
  await party(fyo, 'No GST number', {});
  await party(fyo, 'Overseas', { taxId: 'M90312345A', country: 'Malaysia' });

  const off = await draft(fyo, 'bill', [await itemOn(fyo, 'SR')]);
  t.equal(
    off.lines[0]?.reason,
    'NOT_REGISTERED',
    'SR, not registered: refused'
  );
  t.notOk(
    off.lines[0]?.fits.some((c) => ['TX', 'TXCA'].includes(c)),
    'and no code that charges GST is listed'
  );
  await fyo.singles.AccountingSettings!.setAndSync(
    'gstRegistrationNumber',
    'M90312345A'
  );
  for (const [kind, tax, c, want] of [
    ['bill', 'SR', {}, 'TX'],
    ['sale', 'TX', {}, 'SR'],
    ['bill', 'SR', { party: 'No GST number' }, 'SUPPLIER_NOT_REGISTERED'],
    ['sale', 'TX', { party: 'No GST number' }, 'SR'],
    ['sale', 'TX', { party: 'Overseas' }, 'PARTY_ABROAD'],
    ['bill', 'ES33', {}, 'EP'],
    ['bill', 'ESN33', {}, 'EP'],
    ['bill', 'ES33', { party: 'No GST number' }, 'SUPPLIER_NOT_REGISTERED'],
    ['bill', 'ESN33', { party: 'No GST number' }, 'SUPPLIER_NOT_REGISTERED'],
    ['sale', 'EP', {}, 'SEVERAL_FIT'],
    ['bill', 'ZR', {}, 'KIND_OF_DEAL'],
    ['bill', 'OS', {}, 'KIND_OF_DEAL'],
    ['bill', 'SRLVG', {}, 'KIND_OF_DEAL'],
    ['sale', 'TXCA', {}, 'KIND_OF_DEAL'],
    ['sale', 'NR', {}, 'KIND_OF_DEAL'],
  ] as ['bill' | 'sale', string, Case, string][])
    t.equal(
      await outcome(fyo, kind, tax, c),
      want,
      `${kind}, ${tax}${c.party ? `, ${c.party}` : ''}: ${want}`
    );
  t.equal(
    (await draft(fyo, 'bill', [await itemOn(fyo, 'ZR')])).code,
    'SG_GST_CODE_OTHER_SIDE',
    "today's code is kept"
  );
});

check(
  'India, one template for both sides: nothing is done',
  'India',
  async (t, fyo) => {
    await party(fyo, 'Bên Mẫu', {});
    const item = await itemOn(fyo, 'GST-18');
    for (const kind of ['bill', 'sale'] as const) {
      const r = await draft(fyo, kind, [item]);
      t.deepEqual(
        [r.taxes, r.chosen],
        [['GST-18'], []],
        `${kind}: the item's own`
      );
    }
  }
);
