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
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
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
  const n = (await (inv as Any).getReturnDoc()) as Doc;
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
    const back = (await (shp as Any).getReturnDoc()) as Doc;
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

closeTestFyo(fyo, __filename);
