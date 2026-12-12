/**
 * Pacioli (#42, lead core-task r69/r70): one item on two lines with
 * different cost centres or projects is two lines, for what is returned
 * against each and what is shipped against each.
 *
 * Returns (Invoice.ts allocateReturnLines):
 * - a note's line takes units off the invoice line with its own item, rate,
 *   cost centre and project; a note can't take another centre's units
 *   while posting to its own, nor return a centre's units twice;
 * - a note line without a centre, against a centred invoice line, is
 *   refused (it would post unassigned what was sold on a centre);
 * - notes already submitted that match no line that way (legacy, edited by
 *   hand) still count, on the same item and rate;
 * - a return's line that reverses its source line isn't refused for a
 *   centre disabled or a project closed since (dimensions.ts), on a note
 *   and on a goods return;
 * - the note that completes the invoice nets every account to zero on
 *   each centre.
 *
 * Transfers (§2, lead r70; lineAllocation.ts):
 * - a shipment from an invoice takes off what its own centre's line has
 *   left (StockTransfer back reference), so the next shipment drafted from
 *   the invoice ships the other centre's units, and cost of sales by
 *   centre is what was sold by centre; its cancel puts them back;
 * - a shipment can't take more of a centre's units than its lines have
 *   left (stockLinkChecks);
 * - an invoice made from a shipment with the item on two lines has
 *   nothing left to ship (InvoiceItem.stockNotTransferred: the item's
 *   total, not the last line's), with or without centres;
 * - a second goods return against a shipment offers each line what it has
 *   left, on its own centre;
 * - a shipment line takes its own invoice line's discount;
 * - an order made from a quote keeps its lines' centre and project;
 * - a shipment or receipt made from a posted invoice posts on its
 *   invoice line's centre or project disabled or closed since, its cost
 *   of sales on them (lead r72); a line moved by hand to a disabled
 *   centre, or an unlinked one on it, is still refused; an invoice line
 *   with only a project carries dimensions for (i) (verifier-2 r43); the
 *   request's check (dimensionRefusal, as request_approval) agrees, and
 *   the invoice can't be cancelled while the draft exists (core-dev-2's
 *   core2 r84 probe); an invoice stored as cancelled gives no exemption
 *   (verifier-2's r44 probe c);
 * - a credit note's goods return on centres disabled since (core-dev-2's
 *   core2 r81 probe): on the invoice's centre, or the shipment's own
 *   where the invoice line has none;
 * - a cancel puts units back no further than the line was shipped (probe
 *   h); a shipment line on a centre and project no invoice line of its
 *   item has is refused where the invoice's lines of it carry any (lead
 *   r71, option (i)); a shipment drafted from an invoice keeps its
 *   lines' centres, none included, not the item's default set since
 *   (core-dev-2's core2 r83 probe);
 * - a note's goods return of one centre's line, its cancel and the rest,
 *   and a hand goods return of a two-rate shipment and its cancel
 *   (core-dev-2's core2 r82 probes).
 *
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { dimensionRefusal } from 'agent-tools/lineDimensions';
import { convertQuoteToOrder } from 'models/baseModels/Order/orderDocuments';
import { draftStockReturnForInvoiceReturn } from 'models/inventory/invoiceReturnStock';
import { draftStockTransferFromInvoice } from 'models/inventory/stockLinks';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo: Fyo = getTestFyo();
const day = (d: string) => new Date(`2026-${d}T00:00:00`);
const code = new Map<string, string>();
const acc = (n: string) => code.get(n)!;
const SERVICE = 'Dịch Vụ Hai Miền';
const STOCK = 'Hàng Hai Miền';
const LOC = 'Kho Hai Miền';
const NORTH = 'CN Miền Bắc';
const SOUTH = 'CN Miền Nam';
const OTHER = 'CN Miền Trung';
const RETIRED = 'CN Sắp Đóng';
const PROJECT = 'DA Hai Miền';

async function refusal(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (e) {
    return `${String((e as Any).code ?? '')} ${(e as Error).message}`.trim();
  }
  return 'saved';
}

/** A document's ledger rows: account, Dr, Cr, centre, project. */
async function rowsOf(name: string) {
  return (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit', 'costCenter', 'project'],
      filters: { referenceName: name },
    })) as Any[]
  ).map((r) => [
    r.account,
    Number(r.debit),
    Number(r.credit),
    r.costCenter ?? null,
    r.project ?? null,
  ]);
}

/** Dr − Cr per account, centre and project over `names`, non-zero only. */
async function unnetted(names: string[]) {
  const net = new Map<string, number>();
  for (const name of names) {
    for (const r of await rowsOf(name)) {
      const k = `${String(r[0])}|${String(r[3])}|${String(r[4])}`;
      net.set(k, (net.get(k) ?? 0) + Number(r[1]) - Number(r[2]));
    }
  }
  return [...net].filter(([, v]) => Math.abs(v) > 1e-9);
}

/** Income (sales) or expense (purchase) Dr − Cr by centre over `names`. */
async function byCentre(names: string[], account: string) {
  const net = new Map<string, number>();
  for (const name of names) {
    for (const r of await rowsOf(name)) {
      if (r[0] !== acc(account)) continue;
      const k = String(r[3]);
      net.set(k, (net.get(k) ?? 0) + Number(r[1]) - Number(r[2]));
    }
  }
  return Object.fromEntries([...net].sort());
}

async function invoice(
  schemaName: 'SalesInvoice' | 'PurchaseInvoice',
  date: string,
  lines: Record<string, unknown>[]
) {
  const sales = schemaName === 'SalesInvoice';
  const party = sales ? 'KH Hai Miền' : 'NCC Hai Miền';
  const doc = fyo.doc.getNewDoc(schemaName, {
    party,
    date: day(date),
    account: acc(sales ? '131' : '331'),
  });
  await doc.set('party', party);
  for (const l of lines) await doc.append('items', { ...l } as Any);
  await doc.sync();
  await doc.submit();
  return doc;
}

/**
 * A note against `inv` from its own return document (getReturnDoc), with
 * only the lines at `keep`, each line edited by `edit` (its quantity, a
 * centre cleared), saved and submitted.
 */
async function note(
  inv: Doc,
  keep: number[],
  edit?: (rows: Doc[]) => Promise<void>
) {
  const n = (withReturnReason(await (inv as Any).getReturnDoc())) as Doc;
  n.date = day('05-10');
  const rows = n.items as Doc[];
  for (let i = rows.length - 1; i >= 0; i--) {
    if (!keep.includes(i)) await n.remove('items', i);
  }
  if (edit) await edit(n.items as Doc[]);
  await n.runFormulas();
  await n.sync();
  await n.submit();
  return n;
}

const quantity = (q: number) => async (rows: Doc[]) => {
  for (const r of rows) await r.set('quantity', -q);
};

test('setup: a VN company (FIFO), four centres, a project, a service and a stocked item', async () => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Công ty TNHH Hai Miền',
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[]) {
    if (r.accountNumber) code.set(String(r.accountNumber), r.name);
  }
  await fyo.doc.getNewDoc('Location', { name: LOC }).sync();
  await (
    await fyo.doc.getDoc('InventorySettings')
  ).setAndSync('defaultLocation', LOC);
  await fyo.doc
    .getNewDoc(ModelNameEnum.CostCenter, { name: 'Cả Nước', isGroup: true })
    .sync();
  for (const name of [NORTH, SOUTH, OTHER, RETIRED]) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.CostCenter, {
        name,
        parentCostCenter: 'Cả Nước',
      })
      .sync();
  }
  await fyo.doc.getNewDoc(ModelNameEnum.Project, { name: PROJECT }).sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'KH Hai Miền',
      role: 'Customer',
      defaultAccount: acc('131'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'NCC Hai Miền',
      role: 'Supplier',
      defaultAccount: acc('331'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: SERVICE,
      rate: 1000,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: acc('5113'),
      expenseAccount: acc('6422'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: STOCK,
      rate: 300000,
      for: 'Both',
      trackItem: true,
      incomeAccount: acc('5111'),
    })
    .sync();
  const pr = fyo.doc.getNewDoc('PurchaseReceipt', {
    party: 'NCC Hai Miền',
    date: day('01-05'),
  });
  await pr.append('items', {
    item: STOCK,
    location: LOC,
    quantity: 50,
    rate: 200000,
  });
  await pr.sync();
  await pr.submit();
});

for (const schemaName of ['SalesInvoice', 'PurchaseInvoice'] as const) {
  const sales = schemaName === 'SalesInvoice';
  const account = sales ? '5113' : '6422';
  test(`${schemaName}: one item, 2 on ${NORTH} and 1 on ${SOUTH}; each note takes its own centre's units`, async (t) => {
    const inv = await invoice(schemaName, '05-01', [
      { item: SERVICE, quantity: 2, rate: 1000, costCenter: NORTH },
      { item: SERVICE, quantity: 1, rate: 1000, costCenter: SOUTH },
    ]);
    const left = async () =>
      (await (inv as Any).getReturnableByLine()) as number[];
    const n1 = await note(inv, [1]);
    t.deepEqual(
      [
        await left(),
        await (inv as Any).getReturnableQuantities(
          (inv.items as Doc[]).map((l) => l.getValidDict())
        ),
      ],
      [
        [2, 0],
        [2, 0],
      ],
      `a note for ${SOUTH}'s 1: ${NORTH} has 2 left, ${SOUTH} none (both reads)`
    );
    // The return document now offers only NORTH's line; its line made
    // SOUTH's 1 is the second note for SOUTH.
    const again = await refusal(() =>
      note(inv, [0], async (rows) => {
        await rows[0].set('costCenter', SOUTH);
        await rows[0].set('quantity', -1);
      })
    );
    t.ok(
      again.includes('returns more than is still unreturned') &&
        again.includes(`cost centre ${SOUTH}, no project`) &&
        again.includes('unreturned on such a line: 0'),
      `a second note for ${SOUTH}'s 1 is refused, naming the centre: ${again}`
    );
    const n2 = await note(inv, [0]);
    t.deepEqual(
      await left(),
      [0, 0],
      `a note for ${NORTH}'s 2: nothing left on either line`
    );
    const sign = sales ? -1 : 1;
    t.deepEqual(
      await byCentre([inv.name!], account),
      { [NORTH]: sign * 2000, [SOUTH]: sign * 1000 },
      `the ${
        sales ? 'sale' : 'purchase'
      } on ${account}: 2,000 on ${NORTH}, 1,000 on ${SOUTH}`
    );
    t.deepEqual(
      await unnetted([inv.name!, n1.name!, n2.name!]),
      [],
      'the invoice and its two notes: every account nets to exactly zero on each centre (the second note completes it)'
    );
  });
}

test('a note line with no centre, against a centred invoice line: refused', async (t) => {
  const inv = await invoice('SalesInvoice', '05-02', [
    { item: SERVICE, quantity: 1, rate: 1000, costCenter: NORTH },
  ]);
  const r = await refusal(() =>
    note(inv, [0], async (rows) => {
      await rows[0].set('costCenter', null);
    })
  );
  t.ok(
    r.includes('returns more than is still unreturned') &&
      r.includes('no cost centre, no project') &&
      r.includes('unreturned on such a line: 0'),
    `refused, naming the line as one without a centre: ${r}`
  );
  const ok = await note(inv, [0]);
  t.deepEqual(
    await unnetted([inv.name!, ok.name!]),
    [],
    `the same note with its centre (${NORTH}) is accepted and nets to zero`
  );
});

test('a submitted note whose line matches no invoice line on centre (legacy, edited by hand) still counts on the same item and rate', async (t) => {
  const inv = await invoice('SalesInvoice', '05-03', [
    { item: SERVICE, quantity: 2, rate: 1000, costCenter: NORTH },
    { item: SERVICE, quantity: 1, rate: 1000, costCenter: SOUTH },
  ]);
  const n = await note(inv, [1]);
  const row = (n.items as Doc[])[0];
  await fyo.db.update('SalesInvoiceItem', {
    name: row.name!,
    costCenter: OTHER,
  });
  // The note as stored, not the instance in hand.
  fyo.doc.removeFromCache('SalesInvoice', n.name!);
  t.deepEqual(
    await (inv as Any).getReturnableByLine(),
    [1, 1],
    `its line now says ${OTHER}, on no invoice line: counted on the first line of the item at that rate, as before #42 (3 − 1 = 2 left)`
  );
});

test('a centre disabled and a project closed since the sale: the note reverses them; a centre the invoice never had is refused', async (t) => {
  const inv = await invoice('SalesInvoice', '05-04', [
    {
      item: SERVICE,
      quantity: 1,
      rate: 1000,
      costCenter: RETIRED,
      project: PROJECT,
    },
    { item: SERVICE, quantity: 1, rate: 1000, costCenter: NORTH },
  ]);
  const centre = await fyo.doc.getDoc(ModelNameEnum.CostCenter, RETIRED);
  await centre.setAndSync('disabled', true);
  const project = await fyo.doc.getDoc(ModelNameEnum.Project, PROJECT);
  await project.setAndSync('status', 'closed');
  try {
    const other = await refusal(() =>
      note(inv, [1], async (rows) => {
        await rows[0].set('costCenter', RETIRED);
      })
    );
    t.ok(
      other.startsWith('COST_CENTER_DISABLED') && other.includes(RETIRED),
      `${NORTH}'s line returned on ${RETIRED} (disabled, and not that line's): refused: ${other}`
    );
    const n = await note(inv, [0]);
    t.deepEqual(
      (await rowsOf(n.name!))
        .filter((r) => r[0] === acc('5113'))
        .map((r) => [r[1], r[3], r[4]]),
      [[1000, RETIRED, PROJECT]],
      `the note for the ${RETIRED} line is accepted and reverses to ${RETIRED}, ${PROJECT}`
    );
    t.deepEqual(
      (await unnetted([inv.name!, n.name!])).filter(([k]) =>
        k.includes(RETIRED)
      ),
      [],
      `${RETIRED} and ${PROJECT} net to zero`
    );
  } finally {
    await centre.setAndSync('disabled', false);
    await project.setAndSync('status', 'open');
  }
});

test("a goods return against a shipment whose line's centre was disabled since: accepted, back on that centre", async (t) => {
  const shp = fyo.doc.getNewDoc(ModelNameEnum.Shipment, {
    party: 'KH Hai Miền',
    date: day('05-05'),
  });
  await shp.append('items', {
    item: STOCK,
    location: LOC,
    quantity: 2,
    rate: 200000,
    costCenter: RETIRED,
  });
  await shp.sync();
  await shp.submit();
  const centre = await fyo.doc.getDoc(ModelNameEnum.CostCenter, RETIRED);
  await centre.setAndSync('disabled', true);
  try {
    const back = (withReturnReason(await (shp as Any).getReturnDoc())) as Doc;
    back.date = day('05-06');
    const r = await refusal(async () => {
      await back.sync();
      await back.submit();
    });
    t.equal(r, 'saved', 'the goods return is accepted');
    t.deepEqual(
      [...new Set((await rowsOf(back.name!)).map((r) => r[3]))].filter(Boolean),
      [RETIRED],
      `its cost of sales reverses on ${RETIRED}`
    );
    t.deepEqual(
      (await unnetted([shp.name!, back.name!])).filter(([k]) =>
        k.includes(RETIRED)
      ),
      [],
      `${RETIRED} nets to zero`
    );
  } finally {
    await centre.setAndSync('disabled', false);
  }
});

/** What each of `invoice`'s lines has left to ship, by its centre. */
async function leftToShip(invoice: string) {
  return (
    (await fyo.db.getAllRaw('SalesInvoiceItem', {
      fields: ['costCenter', 'stockNotTransferred'],
      filters: { parent: invoice },
      orderBy: 'idx',
      order: 'asc',
    })) as Any[]
  ).map((r) => [r.costCenter ?? null, Number(r.stockNotTransferred)]);
}

async function shipmentFrom(invoice: string, date: string) {
  const d = await draftStockTransferFromInvoice(fyo, {
    invoiceType: 'SalesInvoice',
    invoice,
    date,
    location: LOC,
  });
  return fyo.doc.getDoc(ModelNameEnum.Shipment, d.name, {
    skipDocumentCache: true,
  });
}

const linesOf = (doc: Doc) =>
  (doc.items as Doc[]).map((r) => [Number(r.quantity), r.costCenter ?? null]);

test(`a shipment of ${SOUTH}'s 1: ${NORTH}'s 2 are what is left; the next shipment ships them; cost of sales by centre is what was sold`, async (t) => {
  const inv = await invoice('SalesInvoice', '05-11', [
    { item: STOCK, quantity: 2, rate: 300000, costCenter: NORTH },
    { item: STOCK, quantity: 1, rate: 300000, costCenter: SOUTH },
  ]);
  const s1 = await shipmentFrom(inv.name!, '2026-05-12');
  await s1.remove('items', 0);
  await s1.sync();
  await s1.submit();
  t.deepEqual(
    await leftToShip(inv.name!),
    [
      [NORTH, 2],
      [SOUTH, 0],
    ],
    `after ${SOUTH}'s 1 shipped: ${NORTH} 2 left, ${SOUTH} none`
  );
  const s2 = await shipmentFrom(inv.name!, '2026-05-13');
  t.deepEqual(
    linesOf(s2).filter(([q]) => q !== 0),
    [[2, NORTH]],
    `the next shipment drafted from the invoice: 2 on ${NORTH}`
  );
  await s2.submit();
  t.deepEqual(
    await byCentre([s1.name!, s2.name!], '632'),
    { [NORTH]: 400000, [SOUTH]: 200000 },
    `cost of sales: 2 × 200,000 on ${NORTH}, 1 × 200,000 on ${SOUTH}`
  );
  await s1.cancel();
  t.deepEqual(
    await leftToShip(inv.name!),
    [
      [NORTH, 0],
      [SOUTH, 1],
    ],
    `the first shipment cancelled: ${SOUTH}'s 1 is back, ${NORTH} stays shipped`
  );
});

test(`a shipment of 2 on ${SOUTH}, whose line has 1 left: refused`, async (t) => {
  const inv = await invoice('SalesInvoice', '05-14', [
    { item: STOCK, quantity: 2, rate: 300000, costCenter: NORTH },
    { item: STOCK, quantity: 1, rate: 300000, costCenter: SOUTH },
  ]);
  const s = await shipmentFrom(inv.name!, '2026-05-14');
  await s.remove('items', 0);
  await (s.items as Doc[])[0].set('quantity', 2);
  const r = await refusal(async () => {
    await s.sync();
    await s.submit();
  });
  t.ok(
    r.includes(
      `2 of ${STOCK} on cost centre ${SOUTH}, no project is more than`
    ) && r.includes('(1, in the stock unit)'),
    `refused, naming the centre: ${r}`
  );
});

for (const centred of [true, false]) {
  test(`an invoice made from a shipment with the item on two lines (${
    centred ? 'two centres' : 'no centres'
  }): nothing left to ship on either`, async (t) => {
    const shp = fyo.doc.getNewDoc(ModelNameEnum.Shipment, {
      party: 'KH Hai Miền',
      date: day('05-15'),
    });
    for (const [quantity, costCenter] of [
      [2, NORTH],
      [1, SOUTH],
    ] as const) {
      await shp.append('items', {
        item: STOCK,
        location: LOC,
        quantity,
        rate: 300000,
        ...(centred ? { costCenter } : {}),
      });
    }
    await shp.sync();
    await shp.submit();
    const inv = (await (shp as Any).getInvoice()) as Doc;
    await inv.sync();
    t.deepEqual(
      (inv.items as Doc[]).map((r) => Number(r.stockNotTransferred)),
      [0, 0],
      "both lines: 0 left to ship (Frappe Books' sum was the last line's quantity: 2 − 1 = 1 left on the first)"
    );
  });
}

test('a second goods return against a shipment: each line what it has left, on its own centre', async (t) => {
  const shp = fyo.doc.getNewDoc(ModelNameEnum.Shipment, {
    party: 'KH Hai Miền',
    date: day('05-16'),
  });
  await shp.append('items', {
    item: STOCK,
    location: LOC,
    quantity: 2,
    rate: 300000,
    costCenter: NORTH,
  });
  await shp.append('items', {
    item: STOCK,
    location: LOC,
    quantity: 1,
    rate: 300000,
    costCenter: SOUTH,
  });
  await shp.sync();
  await shp.submit();
  const first = (withReturnReason(await (shp as Any).getReturnDoc())) as Doc;
  first.date = day('05-17');
  await first.remove('items', 1);
  await (first.items as Doc[])[0].set('quantity', -1);
  await first.sync();
  await first.submit();
  const second = (withReturnReason(await (shp as Any).getReturnDoc())) as Doc;
  t.deepEqual(
    linesOf(second),
    [
      [-1, NORTH],
      [-1, SOUTH],
    ],
    `after 1 of ${NORTH}'s back: ${NORTH} −1, ${SOUTH} −1 (was the item's −2 on ${NORTH}, ${SOUTH} left out)`
  );
});

test("a shipment line takes its own invoice line's discount", async (t) => {
  const settings = await fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync({
    enableDiscounting: true,
    discountAccount: acc('6422'),
  });
  try {
    const inv = await invoice('SalesInvoice', '05-18', [
      {
        item: STOCK,
        quantity: 1,
        rate: 300000,
        costCenter: NORTH,
        itemDiscountPercent: 10,
      },
      {
        item: STOCK,
        quantity: 1,
        rate: 300000,
        costCenter: SOUTH,
        itemDiscountPercent: 20,
      },
    ]);
    t.deepEqual(
      (inv.items as Doc[]).map((r) => Number(r.itemDiscountPercent)),
      [10, 20],
      'the invoice: 10% off the first line, 20% off the second'
    );
    const s = await shipmentFrom(inv.name!, '2026-05-18');
    t.deepEqual(
      await Promise.all(
        (s.items as Any[]).map(async (r) =>
          Number(await r.getItemDiscountPercent())
        )
      ),
      [10, 20],
      "each shipment line: its own invoice line's discount"
    );
  } finally {
    await settings.setAndSync('enableDiscounting', false);
  }
});

test("an order made from a quote keeps its lines' cost centre and project", async (t) => {
  const quote = fyo.doc.getNewDoc(ModelNameEnum.SalesQuote, {
    party: 'KH Hai Miền',
    date: day('05-19'),
  });
  await quote.append('items', {
    item: SERVICE,
    quantity: 1,
    rate: 1000,
    costCenter: NORTH,
    project: PROJECT,
  });
  await quote.append('items', {
    item: SERVICE,
    quantity: 2,
    rate: 1000,
    costCenter: SOUTH,
  });
  await quote.sync();
  await quote.submit();
  const made = await convertQuoteToOrder(fyo, {
    quote: quote.name!,
    date: '2026-05-19',
  });
  const order = await fyo.doc.getDoc(made.schemaName, made.name, {
    skipDocumentCache: true,
  });
  t.deepEqual(
    (order.items as Doc[]).map((r) => [
      r.item,
      r.costCenter ?? null,
      r.project ?? null,
    ]),
    [
      [SERVICE, NORTH, PROJECT],
      [SERVICE, SOUTH, null],
    ],
    "each order line: its quote line's centre and project"
  );
});

test(`a hand return of ${NORTH}'s unit, then a credit note for ${SOUTH}'s: its goods go back on ${SOUTH}`, async (t) => {
  const inv = await invoice('SalesInvoice', '05-20', [
    { item: STOCK, quantity: 1, rate: 300000, costCenter: NORTH },
    { item: STOCK, quantity: 1, rate: 300000, costCenter: SOUTH },
  ]);
  const s = await shipmentFrom(inv.name!, '2026-05-20');
  await s.submit();
  const hand = (withReturnReason(await (s as Any).getReturnDoc())) as Doc;
  hand.date = day('05-21');
  await hand.remove('items', 1);
  await hand.sync();
  await hand.submit();
  t.deepEqual(linesOf(hand), [[-1, NORTH]], `the hand return: ${NORTH}'s 1`);
  const n = await note(inv, [1]);
  const out = await draftStockReturnForInvoiceReturn(fyo, {
    invoiceType: 'SalesInvoice',
    creditNote: n.name!,
    date: '2026-05-22',
  });
  const back = await fyo.doc.getDoc(
    ModelNameEnum.Shipment,
    (out.drafts[0] as Any).name,
    { skipDocumentCache: true }
  );
  t.deepEqual(
    linesOf(back),
    [[-1, SOUTH]],
    `the note's goods: ${SOUTH}'s 1 (the hand return came off ${NORTH}'s line, not the last line)`
  );
});

test('lead r71 (probe h): a cancel puts units back no further than the line was shipped', async (t) => {
  const inv = await invoice('SalesInvoice', '05-25', [
    { item: STOCK, quantity: 2, rate: 300000 },
    { item: STOCK, quantity: 1, rate: 310000 },
  ]);
  const s1 = await shipmentFrom(inv.name!, '2026-05-25');
  await s1.remove('items', 1);
  await s1.sync();
  await s1.submit();
  const s2 = await shipmentFrom(inv.name!, '2026-05-25');
  t.deepEqual(
    linesOf(s2).filter(([q]) => q !== 0),
    [[1, null]],
    "the second shipment: the second line's 1"
  );
  await s2.submit();
  t.deepEqual(
    await leftToShip(inv.name!),
    [
      [null, 0],
      [null, 0],
    ],
    'all shipped'
  );
  await s1.cancel();
  t.deepEqual(
    await leftToShip(inv.name!),
    [
      [null, 2],
      [null, 0],
    ],
    'the first cancelled: its 2 back on the first line'
  );
  await s2.cancel();
  t.deepEqual(
    await leftToShip(inv.name!),
    [
      [null, 2],
      [null, 1],
    ],
    "the second cancelled: its 1 back on the second line, not past the first line's 2 ([3, 0] uncapped)"
  );
});

test(`lead r71 (i): a shipment line on a centre no invoice line of the item has is refused, naming the line and the invoice's centres`, async (t) => {
  const inv = await invoice('SalesInvoice', '05-26', [
    { item: STOCK, quantity: 2, rate: 300000, costCenter: NORTH },
    { item: STOCK, quantity: 1, rate: 300000, costCenter: SOUTH },
  ]);
  const s1 = await shipmentFrom(inv.name!, '2026-05-26');
  await s1.remove('items', 1);
  await (s1.items as Doc[])[0].set('quantity', 1);
  await s1.sync();
  await s1.submit();
  // verifier-2's r42 probe i: 2 on a centre the invoice doesn't have.
  const off = await shipmentFrom(inv.name!, '2026-05-26');
  for (const r of off.items as Doc[]) await r.set('costCenter', OTHER);
  const r = await refusal(async () => {
    await off.sync();
    await off.submit();
  });
  t.ok(
    r.includes(
      `line 1 (${STOCK}) is on cost centre ${OTHER}, no project, which no line of ${STOCK} on ${inv.name!} has (it has: cost centre ${NORTH}, no project; cost centre ${SOUTH}, no project)`
    ),
    `refused, naming the line and the invoice's centres: ${r}`
  );
  const on = await shipmentFrom(inv.name!, '2026-05-26');
  await on.remove('items', 1);
  t.equal(
    await refusal(async () => {
      await on.sync();
      await on.submit();
    }),
    'saved',
    `the same shipment of ${NORTH}'s 1 on ${NORTH}: accepted`
  );
  t.deepEqual(
    await leftToShip(inv.name!),
    [
      [NORTH, 0],
      [SOUTH, 1],
    ],
    `${NORTH} all shipped; ${SOUTH}'s 1 left`
  );

  const plain = await invoice('SalesInvoice', '05-26', [
    { item: STOCK, quantity: 1, rate: 300000 },
  ]);
  const own = await shipmentFrom(plain.name!, '2026-05-26');
  await (own.items as Doc[])[0].set('costCenter', OTHER);
  t.equal(
    await refusal(async () => {
      await own.sync();
      await own.submit();
    }),
    'saved',
    `an invoice whose line has no centre: a shipment on ${OTHER} is accepted, as before`
  );
});

for (const dflt of [OTHER, NORTH] as const) {
  test(`core-dev-2's core2 r83 probe: invoice lines on ${NORTH} and on none; the item's default set to ${dflt} after posting; the shipment drafted from it posts on the invoice's centres`, async (t) => {
    const inv = await invoice('SalesInvoice', '06-01', [
      { item: STOCK, quantity: 1, rate: 300000, costCenter: NORTH },
      { item: STOCK, quantity: 1, rate: 300000 },
    ]);
    t.deepEqual(
      await leftToShip(inv.name!),
      [
        [NORTH, 1],
        [null, 1],
      ],
      `the invoice's lines: ${NORTH}, none`
    );
    const itemDoc = await fyo.doc.getDoc('Item', STOCK);
    await itemDoc.setAndSync('defaultCostCenter', dflt);
    try {
      const s = await shipmentFrom(inv.name!, '2026-06-02');
      t.deepEqual(
        linesOf(s),
        [
          [1, NORTH],
          [1, null],
        ],
        `drafted: ${NORTH}, and none (not the item's default, ${dflt})`
      );
      t.equal(
        await refusal(async () => {
          await s.submit();
        }),
        'saved',
        'it posts'
      );
    } finally {
      await itemDoc.setAndSync('defaultCostCenter', null);
    }
  });
}

// lead r71 (i): a shipment made from an invoice whose line carries a
// centre can't be on another; the shipment on its own centre is now an
// invoice line without one (the case (i) leaves as it was).
for (const variant of ['same', 'shipmentOwn'] as const) {
  test(`core-dev-2's core2 r81 probe (${variant}): a credit note's goods return on centres disabled since`, async (t) => {
    const shipCentre = variant === 'same' ? RETIRED : SOUTH;
    const noteCentre = variant === 'same' ? RETIRED : null;
    const inv = await invoice('SalesInvoice', '05-07', [
      {
        item: STOCK,
        quantity: 1,
        rate: 300000,
        ...(noteCentre ? { costCenter: noteCentre } : {}),
      },
    ]);
    const shp = fyo.doc.getNewDoc(ModelNameEnum.Shipment, {
      party: 'KH Hai Miền',
      date: day('05-07'),
      backReference: inv.name,
    });
    await shp.append('items', {
      item: STOCK,
      location: LOC,
      quantity: 1,
      rate: 300000,
      costCenter: shipCentre,
    });
    await shp.sync();
    await shp.submit();
    const centres = [RETIRED, SOUTH];
    try {
      const n = (withReturnReason(await (inv as Any).getReturnDoc())) as Doc;
      n.date = day('05-09');
      t.equal(
        (n.items as Any[])[0].costCenter ?? null,
        noteCentre,
        `the note's line carries the invoice's centre (${String(noteCentre)})`
      );
      t.equal(
        await refusal(async () => {
          await n.sync();
          await n.submit();
        }),
        'saved',
        'the note is accepted'
      );
      for (const c of centres) {
        await (
          await fyo.doc.getDoc(ModelNameEnum.CostCenter, c)
        ).setAndSync('disabled', true);
      }
      const out = await draftStockReturnForInvoiceReturn(fyo, {
        invoiceType: 'SalesInvoice',
        creditNote: n.name!,
        date: '2026-05-09',
      });
      t.equal(out.drafts.length, 1, 'one goods return drafted');
      const gr = await fyo.doc.getDoc(
        ModelNameEnum.Shipment,
        (out.drafts[0] as Any).name
      );
      t.equal(
        (gr.items as Any[])[0].costCenter,
        shipCentre,
        `its line carries the shipment's centre, ${shipCentre}`
      );
      t.equal(
        await refusal(async () => {
          await gr.submit();
        }),
        'saved',
        'the goods return is accepted, its centre disabled since'
      );
      t.deepEqual(
        await unnetted([shp.name!, gr.name!]),
        [],
        'the shipment and its goods return net to zero per centre'
      );
    } finally {
      for (const c of centres) {
        await (
          await fyo.doc.getDoc(ModelNameEnum.CostCenter, c)
        ).setAndSync('disabled', false);
      }
    }
  });
}

async function noteLeft(name: string) {
  return (
    (await fyo.db.getAllRaw('SalesInvoiceItem', {
      fields: ['costCenter', 'stockNotTransferred'],
      filters: { parent: name },
      orderBy: 'idx',
      order: 'asc',
    })) as Any[]
  ).map((r) => [r.costCenter ?? null, Number(r.stockNotTransferred)]);
}

test(`core-dev-2's core2 r82 probe a: a note on both centres; its goods return of ${SOUTH}'s line only, its cancel, then the rest`, async (t) => {
  const inv = await invoice('SalesInvoice', '05-20', [
    { item: STOCK, quantity: 2, rate: 300000, costCenter: NORTH },
    { item: STOCK, quantity: 1, rate: 300000, costCenter: SOUTH },
  ]);
  const s = await shipmentFrom(inv.name!, '2026-05-20');
  await s.submit();
  t.deepEqual(
    await leftToShip(inv.name!),
    [
      [NORTH, 0],
      [SOUTH, 0],
    ],
    'all shipped'
  );
  const n = (withReturnReason(await (inv as Any).getReturnDoc())) as Doc;
  n.date = day('05-21');
  await (n.items as Doc[])[0].set('quantity', -1);
  await n.runFormulas();
  await n.sync();
  await n.submit();
  t.deepEqual(
    await noteLeft(n.name!),
    [
      [NORTH, -1],
      [SOUTH, -1],
    ],
    'note: 1 + 1 to take back'
  );
  const out1 = await draftStockReturnForInvoiceReturn(fyo, {
    invoiceType: 'SalesInvoice',
    creditNote: n.name!,
    date: '2026-05-21',
  });
  const g1 = await fyo.doc.getDoc(
    ModelNameEnum.Shipment,
    (out1.drafts[0] as Any).name
  );
  t.deepEqual(
    linesOf(g1).sort(),
    [
      [-1, NORTH],
      [-1, SOUTH],
    ].sort(),
    'drafted: one per centre'
  );
  const ni = (g1.items as Doc[]).findIndex((r) => r.costCenter === NORTH);
  await g1.remove('items', ni);
  await g1.sync();
  await g1.submit();
  t.deepEqual(
    await noteLeft(n.name!),
    [
      [NORTH, -1],
      [SOUTH, 0],
    ],
    `a goods return of ${SOUTH}'s line only clears the note's ${SOUTH} line`
  );
  await g1.cancel();
  t.deepEqual(
    await noteLeft(n.name!),
    [
      [NORTH, -1],
      [SOUTH, -1],
    ],
    `its cancel puts it back on ${SOUTH}`
  );
  const out2 = await draftStockReturnForInvoiceReturn(fyo, {
    invoiceType: 'SalesInvoice',
    creditNote: n.name!,
    date: '2026-05-22',
  });
  const g2 = await fyo.doc.getDoc(
    ModelNameEnum.Shipment,
    (out2.drafts[0] as Any).name
  );
  await g2.submit();
  t.deepEqual(
    await noteLeft(n.name!),
    [
      [NORTH, 0],
      [SOUTH, 0],
    ],
    'the rest: both 0'
  );
  t.equal(
    Number(
      (
        (await fyo.db.getAllRaw('SalesInvoice', {
          fields: ['stockNotTransferred'],
          filters: { name: n.name! },
        })) as Any[]
      )[0].stockNotTransferred
    ),
    0,
    'note total 0'
  );
  t.deepEqual(
    await leftToShip(inv.name!),
    [
      [NORTH, 0],
      [SOUTH, 0],
    ],
    'invoice untouched by the note path'
  );
  t.deepEqual(
    await unnetted([s.name!, g2.name!]).then((u) =>
      u.filter(([k]) => k.includes(SOUTH))
    ),
    [],
    `${SOUTH}: shipped 1, back 1`
  );
});

test("core-dev-2's core2 r82 probe b: no centres, 2 + 1 of one item at two rates; a hand goods return of the shipment, then its cancel", async (t) => {
  const inv = await invoice('SalesInvoice', '05-23', [
    { item: STOCK, quantity: 2, rate: 300000 },
    { item: STOCK, quantity: 1, rate: 310000 },
  ]);
  const s = await shipmentFrom(inv.name!, '2026-05-23');
  await s.submit();
  t.deepEqual(
    await leftToShip(inv.name!),
    [
      [null, 0],
      [null, 0],
    ],
    'all shipped'
  );
  const back = (withReturnReason(await (s as Any).getReturnDoc())) as Doc;
  back.date = day('05-24');
  await back.sync();
  await back.submit();
  t.deepEqual(
    await leftToShip(inv.name!),
    [
      [null, 2],
      [null, 1],
    ],
    'goods back: each line its own quantity, capped'
  );
  t.equal(
    Number(
      (
        (await fyo.db.getAllRaw('SalesInvoice', {
          fields: ['stockNotTransferred'],
          filters: { name: inv.name! },
        })) as Any[]
      )[0].stockNotTransferred
    ),
    3,
    'invoice total 3'
  );
  await back.cancel();
  t.deepEqual(
    await leftToShip(inv.name!),
    [
      [null, 0],
      [null, 0],
    ],
    'cancel of the return: 0 again'
  );
});

test(`verifier-2's r43 probe 2: an invoice line with a project and no centre carries dimensions; a shipment line adding a centre to it is refused`, async (t) => {
  const inv = await invoice('SalesInvoice', '06-03', [
    { item: STOCK, quantity: 2, rate: 300000, project: PROJECT },
  ]);
  const off = await shipmentFrom(inv.name!, '2026-06-03');
  await (off.items as Doc[])[0].set('costCenter', NORTH);
  const r = await refusal(async () => {
    await off.sync();
    await off.submit();
  });
  t.ok(
    r.includes(
      `line 1 (${STOCK}) is on cost centre ${NORTH}, project ${PROJECT}, which no line of ${STOCK} on ${inv.name!} has (it has: no cost centre, project ${PROJECT})`
    ),
    `refused: ${r}`
  );
  const on = await shipmentFrom(inv.name!, '2026-06-03');
  t.deepEqual(
    (on.items as Doc[]).map((l) => [
      Number(l.quantity),
      l.costCenter ?? null,
      l.project ?? null,
    ]),
    [[2, null, PROJECT]],
    `drafted: 2, no centre, ${PROJECT}`
  );
  t.equal(
    await refusal(async () => {
      await on.submit();
    }),
    'saved',
    'the drafted shipment posts'
  );
});

/** 632's rows of `name`: Dr, centre, project. */
async function costOfSales(name: string) {
  return (await rowsOf(name))
    .filter((r) => r[0] === acc('632'))
    .map((r) => [r[1], r[3], r[4]]);
}

test(`lead r72: a centre disabled since the sale; the shipment drafted from the invoice posts on it, its cost of sales on that centre`, async (t) => {
  const inv = await invoice('SalesInvoice', '06-04', [
    { item: STOCK, quantity: 1, rate: 300000, costCenter: RETIRED },
  ]);
  const centre = await fyo.doc.getDoc(ModelNameEnum.CostCenter, RETIRED);
  await centre.setAndSync('disabled', true);
  try {
    const s = await shipmentFrom(inv.name!, '2026-06-05');
    t.equal(
      await refusal(async () => {
        await s.submit();
      }),
      'saved',
      `the drafted shipment on ${RETIRED} (disabled) posts`
    );
    t.deepEqual(
      await costOfSales(s.name!),
      [[200000, RETIRED, null]],
      `its cost of sales: 200,000 on ${RETIRED}`
    );

    const other = await invoice('SalesInvoice', '06-04', [
      { item: STOCK, quantity: 1, rate: 300000, costCenter: NORTH },
    ]);
    const hand = await shipmentFrom(other.name!, '2026-06-05');
    await (hand.items as Doc[])[0].set('costCenter', RETIRED);
    const r = await refusal(async () => {
      await hand.sync();
      await hand.submit();
    });
    t.ok(
      r.startsWith('COST_CENTER_DISABLED') && r.includes(RETIRED),
      `a linked line moved by hand to ${RETIRED}, which its invoice doesn't have: refused: ${r}`
    );

    const unlinked = fyo.doc.getNewDoc(ModelNameEnum.Shipment, {
      party: 'KH Hai Miền',
      date: day('06-05'),
    });
    await unlinked.append('items', {
      item: STOCK,
      location: LOC,
      quantity: 1,
      rate: 300000,
      costCenter: RETIRED,
    });
    const u = await refusal(async () => {
      await unlinked.sync();
      await unlinked.submit();
    });
    t.ok(
      u.startsWith('COST_CENTER_DISABLED') && u.includes(RETIRED),
      `an unlinked shipment on ${RETIRED}: refused: ${u}`
    );
  } finally {
    await centre.setAndSync('disabled', false);
  }
});

test(`lead r72: a project closed since the sale; the shipment drafted from the invoice posts on it`, async (t) => {
  const inv = await invoice('SalesInvoice', '06-06', [
    {
      item: STOCK,
      quantity: 1,
      rate: 300000,
      costCenter: NORTH,
      project: PROJECT,
    },
  ]);
  const project = await fyo.doc.getDoc(ModelNameEnum.Project, PROJECT);
  await project.setAndSync('status', 'closed');
  try {
    const s = await shipmentFrom(inv.name!, '2026-06-07');
    t.equal(
      await refusal(async () => {
        await s.submit();
      }),
      'saved',
      `the drafted shipment on ${PROJECT} (closed) posts`
    );
    t.deepEqual(
      await costOfSales(s.name!),
      [[200000, NORTH, PROJECT]],
      `its cost of sales: 200,000 on ${NORTH}, ${PROJECT}`
    );
  } finally {
    await project.setAndSync('status', 'open');
  }
});

test(`lead r72: a receipt made from a posted purchase invoice whose line's centre was disabled since: it posts`, async (t) => {
  const pinv = await invoice('PurchaseInvoice', '06-08', [
    {
      item: STOCK,
      quantity: 1,
      rate: 200000,
      account: acc('6422'),
      costCenter: RETIRED,
    },
  ]);
  t.equal(
    (pinv.items as Doc[])[0].costCenter,
    RETIRED,
    `the purchase line (on expense account 6422) carries ${RETIRED}`
  );
  const centre = await fyo.doc.getDoc(ModelNameEnum.CostCenter, RETIRED);
  await centre.setAndSync('disabled', true);
  try {
    const d = await draftStockTransferFromInvoice(fyo, {
      invoiceType: 'PurchaseInvoice',
      invoice: pinv.name!,
      date: '2026-06-09',
      location: LOC,
    });
    const rc = await fyo.doc.getDoc(ModelNameEnum.PurchaseReceipt, d.name, {
      skipDocumentCache: true,
    });
    t.deepEqual(
      (rc.items as Doc[]).map((l) => [
        Number(l.quantity),
        l.costCenter ?? null,
      ]),
      [[1, RETIRED]],
      `drafted: 1 on ${RETIRED}`
    );
    t.equal(
      await refusal(async () => {
        await rc.submit();
      }),
      'saved',
      `the receipt on ${RETIRED} (disabled) posts`
    );
  } finally {
    await centre.setAndSync('disabled', false);
  }
});

test(`lead r72: a shipment linked to an invoice still a draft gets no exemption: its line on a centre disabled is refused`, async (t) => {
  const draft = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'KH Hai Miền',
    date: day('06-10'),
    account: acc('131'),
  });
  await draft.set('party', 'KH Hai Miền');
  await draft.append('items', {
    item: STOCK,
    quantity: 1,
    rate: 300000,
    costCenter: RETIRED,
  } as Any);
  await draft.sync();
  const centre = await fyo.doc.getDoc(ModelNameEnum.CostCenter, RETIRED);
  await centre.setAndSync('disabled', true);
  try {
    const shp = fyo.doc.getNewDoc(ModelNameEnum.Shipment, {
      party: 'KH Hai Miền',
      date: day('06-10'),
      backReference: draft.name,
    });
    await shp.append('items', {
      item: STOCK,
      location: LOC,
      quantity: 1,
      rate: 300000,
      costCenter: RETIRED,
    });
    const r = await refusal(async () => {
      await shp.sync();
      await shp.submit();
    });
    // The shipment's own line is refused (without the posted check, the
    // shipment's line passes and the draft invoice's save refuses it).
    t.ok(
      r.startsWith('COST_CENTER_DISABLED Shipment ') && r.includes(RETIRED),
      `the shipment's line refused, the invoice not posted: ${r}`
    );
  } finally {
    await centre.setAndSync('disabled', false);
  }
});

test(`core-dev-2's core2 r84 probe: the request's check passes a drafted shipment on a centre disabled since; its invoice can't be cancelled while the draft exists`, async (t) => {
  const inv = await invoice('SalesInvoice', '07-01', [
    { item: STOCK, quantity: 1, rate: 300000, costCenter: RETIRED },
  ]);
  const centre = await fyo.doc.getDoc(ModelNameEnum.CostCenter, RETIRED);
  await centre.setAndSync('disabled', true);
  try {
    const s = await shipmentFrom(inv.name!, '2026-07-02');
    t.deepEqual(linesOf(s), [[1, RETIRED]], 'drafted on the retired centre');
    t.equal(
      await dimensionRefusal(s),
      null,
      'request-time check (dimensionRefusal, as request_approval): no refusal'
    );
    // The posted check can't be outrun: an invoice can't be cancelled while
    // a shipment made from it exists, even a draft (lead r72b).
    const i2 = await fyo.doc.getDoc('SalesInvoice', inv.name!);
    const cr = await refusal(async () => {
      await i2.cancel();
    });
    t.ok(
      cr.includes('Cannot cancel') && cr.includes(s.name!),
      'invoice cancel refused while its shipment draft exists'
    );
  } finally {
    await centre.setAndSync('disabled', false);
  }
});

test(`verifier-2's r44 probe c: a shipment linked to an invoice stored as cancelled gets no exemption: its line on a centre disabled since is refused`, async (t) => {
  const inv = await invoice('SalesInvoice', '07-03', [
    { item: STOCK, quantity: 1, rate: 300000, costCenter: RETIRED },
  ]);
  const s = await shipmentFrom(inv.name!, '2026-07-04');
  // A cancel is refused while a shipment made from the invoice exists
  // (core-dev-2's r84 probe), so the cancelled state is written as
  // stored, as from before that rule; put back after, so the company's
  // books stay sound at close.
  await fyo.db.update('SalesInvoice', { name: inv.name!, cancelled: true });
  const centre = await fyo.doc.getDoc(ModelNameEnum.CostCenter, RETIRED);
  await centre.setAndSync('disabled', true);
  try {
    const r = await refusal(async () => {
      await s.submit();
    });
    t.ok(
      r.startsWith('COST_CENTER_DISABLED Shipment ') && r.includes(RETIRED),
      `the shipment's line refused, its invoice cancelled: ${r}`
    );
  } finally {
    await centre.setAndSync('disabled', false);
    await fyo.db.update('SalesInvoice', { name: inv.name!, cancelled: false });
  }
});

closeTestFyo(fyo, __filename);
