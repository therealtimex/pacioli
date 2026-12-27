/**
 * Spike 03 / WP1.4: the posting gate.
 *
 * - A Fyo with no gate (the desktop UI path) refuses every posting: submit
 *   and a raw `setAndSync('submitted', true)` of every type in
 *   POSTING_SCHEMAS, and a direct `getPosting().post()`. Nothing is written:
 *   documents, ledgers and row counts are unchanged. Pacioli (#54): the list
 *   is POSTING_SCHEMAS itself, so a new posting type fails here until it has
 *   a fixture.
 * - With a gate: the gate receives the content being written (its hash equals
 *   the stored document's), denials and errors refuse with nothing written,
 *   cancel is asked separately, an invoice's automatic payment is asked with
 *   `derivedFrom`, the gate cannot be replaced, and the setting cannot be
 *   turned off.
 * - A file without the stored setting requires approval too: posting is
 *   refused with no gate, by the tool as well, and by the server's own gate.
 * - The core content hash equals agent-tools' `documentHash` for the three
 *   schemas the approval store covers.
 */
import { documentHash } from 'agent-tools/approvals';
import { invokeAgentTool } from 'agent-tools/invoke';
import { approvalsPostingGate } from 'agent-tools/postingGate';
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import {
  checkPostingGate,
  PostingGate,
  PostingRefusedError,
  PostingRequest,
  POSTING_SCHEMAS,
  registerPostingGate,
  requiresPostingApproval,
} from 'models/posting/gate';
import { postingContentHash } from 'models/posting/postingContent';
import { Transactional } from 'models/Transactional/Transactional';
import { MovementTypeEnum } from 'models/inventory/types';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

const DATE = parseCalendarDate('2026-06-15');

const COUNTED = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
  ModelNameEnum.Payment,
  ModelNameEnum.JournalEntry,
  ModelNameEnum.AccountingLedgerEntry,
  ModelNameEnum.Party,
  ModelNameEnum.StockLedgerEntry,
  ModelNameEnum.Shipment,
  ModelNameEnum.PurchaseReceipt,
  ModelNameEnum.StockMovement,
];

async function setup(fyo: Fyo, t: Test) {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      fiscalYearStart: '2026-04-01',
      fiscalYearEnd: '2027-03-31',
    },
    fyo
  );
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Acme', role: 'Both' })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Widget',
      rate: fyo.pesa(100),
      unit: 'Unit',
      for: 'Both',
    })
    .sync();
  // #54: a stock item and a location, for the stock posting types.
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Gadget',
      rate: fyo.pesa(40),
      unit: 'Unit',
      for: 'Both',
      trackItem: true,
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Location, { name: 'Gate Store' })
    .sync();
  t.equal(
    await requiresPostingApproval(fyo),
    true,
    'a company created by Pacioli requires approval'
  );
}

async function snapshot(fyo: Fyo) {
  const out: Record<string, unknown> = {};
  for (const schemaName of COUNTED) {
    out[schemaName] = await fyo.db.getAllRaw(schemaName, {
      fields: ['*'],
      orderBy: 'name',
    });
  }
  return JSON.stringify(out);
}

async function draftInvoice(
  fyo: Fyo,
  schemaName: ModelNameEnum.SalesInvoice | ModelNameEnum.PurchaseInvoice,
  extra: Record<string, unknown> = {}
) {
  const doc = fyo.doc.getNewDoc(schemaName, {
    party: 'Acme',
    account:
      schemaName === ModelNameEnum.SalesInvoice ? 'Debtors' : 'Creditors',
    date: DATE,
    items: [{ item: 'Widget', rate: fyo.pesa(100), quantity: 2 }],
    ...extra,
  }) as Transactional;
  await doc.sync();
  return doc;
}

async function draftPayment(fyo: Fyo) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: 'Acme',
    paymentType: 'Receive',
    date: DATE,
    account: 'Debtors',
    paymentAccount: 'Cash',
    amount: fyo.pesa(50),
    paymentMethod: 'Cash',
  }) as Transactional;
  await doc.sync();
  return doc;
}

async function draftJournalEntry(fyo: Fyo) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: DATE,
    accounts: [
      { account: 'Cash', debit: fyo.pesa(30), credit: fyo.pesa(0) },
      { account: 'Sales', debit: fyo.pesa(0), credit: fyo.pesa(30) },
    ],
  }) as Transactional;
  await doc.sync();
  return doc;
}

async function draftStockTransfer(
  fyo: Fyo,
  schemaName: ModelNameEnum.Shipment | ModelNameEnum.PurchaseReceipt
) {
  if (schemaName === ModelNameEnum.Shipment) {
    // The core checks stock on hand before the gate, and a company with no
    // gate can post no receipt. So one unit is put straight into the stock
    // ledger, at value 0 (the stock accounts stay 0: books-sound R5 holds).
    const now = new Date().toISOString();
    await fyo.db.insert(ModelNameEnum.StockLedgerEntry, {
      name: 'GATE-SEED-1',
      date: '2026-06-01',
      item: 'Gadget',
      location: 'Gate Store',
      rate: 0,
      quantity: 1,
      value: 0,
      referenceType: ModelNameEnum.StockMovement,
      referenceName: 'GATE-SEED',
      created: now,
      modified: now,
      createdBy: 'test',
      modifiedBy: 'test',
    });
  }
  const doc = fyo.doc.getNewDoc(schemaName, {
    party: 'Acme',
    date: DATE,
    items: [
      {
        item: 'Gadget',
        location: 'Gate Store',
        quantity: 1,
        rate: fyo.pesa(40),
      },
    ],
  }) as Transactional;
  await doc.sync();
  return doc;
}

async function draftStockMovement(fyo: Fyo) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.StockMovement, {
    movementType: MovementTypeEnum.MaterialReceipt,
    date: DATE,
    items: [
      {
        item: 'Gadget',
        toLocation: 'Gate Store',
        quantity: 2,
        rate: fyo.pesa(40),
      },
    ],
  }) as Transactional;
  await doc.sync();
  return doc;
}

/** As a file older than the setting has it: no stored row. */
async function withoutSetting(fyo: Fyo) {
  const of = {
    fieldname: 'requirePostingApproval',
    parent: ModelNameEnum.AccountingSettings,
  };
  const rows = await fyo.db.getAllRaw('SingleValue', {
    fields: ['name'],
    filters: of,
  });
  for (const { name } of rows) await fyo.db.delete('SingleValue', String(name));
  return (await fyo.db.getSingleValues(of)).length;
}

/** The agent's tool on a draft that nobody approved. */
const submitByTool = async (fyo: Fyo, doc: Doc, key: string) =>
  (await refusal(() =>
    invokeAgentTool(fyo, 'submit_document', {
      schemaName: doc.schemaName,
      name: doc.name,
      idempotencyKey: `gate-no-setting-${key}`,
      agentId: 'gate-agent',
      reason: 'synthetic',
    })
  )) as (Error & { code: string; details?: Record<string, unknown> }) | null;

async function refusal(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (error) {
    return error as PostingRefusedError;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* No gate registered: the desktop UI path                             */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo({ postingGate: null });
  test('no gate: setup', async (t) => setup(fyo, t));

  // #54: one draft per posting type. The list walked is POSTING_SCHEMAS.
  const makers: Record<string, () => Promise<Transactional>> = {
    [ModelNameEnum.SalesInvoice]: () =>
      draftInvoice(fyo, ModelNameEnum.SalesInvoice),
    [ModelNameEnum.PurchaseInvoice]: () =>
      draftInvoice(fyo, ModelNameEnum.PurchaseInvoice),
    [ModelNameEnum.Payment]: () => draftPayment(fyo),
    [ModelNameEnum.JournalEntry]: () => draftJournalEntry(fyo),
    [ModelNameEnum.Shipment]: () =>
      draftStockTransfer(fyo, ModelNameEnum.Shipment),
    [ModelNameEnum.PurchaseReceipt]: () =>
      draftStockTransfer(fyo, ModelNameEnum.PurchaseReceipt),
    [ModelNameEnum.StockMovement]: () => draftStockMovement(fyo),
  };

  test('no gate: a draft for every posting type (POSTING_SCHEMAS)', (t) => {
    t.deepEqual(
      Object.keys(makers).sort(),
      [...POSTING_SCHEMAS].sort(),
      'the fixtures are POSTING_SCHEMAS, no more and no fewer'
    );
    t.end();
  });

  for (const label of POSTING_SCHEMAS) {
    test(`no gate: ${label} submit() refused, nothing written`, async (t) => {
      const make = makers[label];
      if (!make) {
        t.fail(`no draft for ${label}: add one to makers`);
        return;
      }
      const doc = await make();
      const before = await snapshot(fyo);

      const error = await refusal(() => doc.submit());
      t.equal(error?.name, 'PostingRefusedError', 'refused');
      t.equal(error?.code, 'POSTING_GATE_MISSING', 'code POSTING_GATE_MISSING');
      t.equal(error?.action, 'submit', 'action submit');
      t.equal(doc.submitted, false, 'instance not submitted');
      t.equal(
        await snapshot(fyo),
        before,
        'documents, ledger and counts unchanged'
      );

      const raw = await refusal(() => doc.setAndSync('submitted', true));
      t.equal(
        raw?.code,
        'POSTING_GATE_MISSING',
        'setAndSync(submitted) refused'
      );
      t.equal(await snapshot(fyo), before, 'still unchanged');

      const post = await refusal(async () => (await doc.getPosting())!.post());
      t.equal(
        post?.code,
        'POSTING_NOT_AUTHORISED',
        'getPosting().post() refused'
      );
      t.equal(await snapshot(fyo), before, 'still unchanged');

      // The refused instance can still be edited and saved as a draft.
      await doc.sync();
      t.equal(
        await fyo.getValue(doc.schemaName, doc.name!, 'submitted'),
        false,
        'still a saved draft'
      );
    });
  }

  test('no gate: inserting with submitted: true stores a draft', async (t) => {
    // Doc._insert resets submitted/cancelled; the gate check on insert is a
    // backstop for that path.
    const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
      entryType: 'Journal Entry',
      date: DATE,
      submitted: true,
      accounts: [
        { account: 'Cash', debit: fyo.pesa(1), credit: fyo.pesa(0) },
        { account: 'Sales', debit: fyo.pesa(0), credit: fyo.pesa(1) },
      ],
    });
    await doc.sync();
    t.equal(
      await fyo.getValue(doc.schemaName, doc.name!, 'submitted'),
      false,
      'stored as a draft'
    );
    const ledger = await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      filters: { referenceName: doc.name! },
    });
    t.equal(ledger.length, 0, 'nothing posted');
  });

  test('no gate: the setting cannot be turned off', async (t) => {
    const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
    t.equal(settings.requirePostingApproval, true, 'on');
    const error = await refusal(() =>
      settings.setAndSync('requirePostingApproval', false)
    );
    t.ok(
      /cannot be turned off/.test(String((error as Error)?.message)),
      'turning it off is refused'
    );
    await settings.load();
    t.equal(await requiresPostingApproval(fyo), true, 'still required');
  });

  test('no gate, no stored setting: approval is required, nothing posts', async (t) => {
    t.equal(await withoutSetting(fyo), 0, 'the file has no such row');
    t.equal(await requiresPostingApproval(fyo), true, 'required all the same');
    const doc = await draftInvoice(fyo, ModelNameEnum.SalesInvoice);
    const entry = await draftJournalEntry(fyo);
    const before = await snapshot(fyo);
    t.equal(
      (await refusal(() => doc.submit()))?.code,
      'POSTING_GATE_MISSING',
      'the document'
    );
    t.equal(
      (await submitByTool(fyo, entry, 'none'))?.details?.postingCode,
      'POSTING_GATE_MISSING',
      'the tool'
    );
    t.equal(await snapshot(fyo), before, 'nothing written');
  });

  test('no gate: cleanup', async () => fyo.close());
}

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  test("the server's gate, no stored setting: the tool posts nothing without an approval", async (t) => {
    await setup(fyo, t);
    t.equal(await withoutSetting(fyo), 0, 'the file has no such row');
    const doc = await draftInvoice(fyo, ModelNameEnum.SalesInvoice);
    const before = await snapshot(fyo);
    t.equal(
      (await submitByTool(fyo, doc, 'server'))?.code,
      'APPROVAL_REQUIRED'
    );
    t.equal(await snapshot(fyo), before, 'nothing written');
    await fyo.close();
  });
}

/* ------------------------------------------------------------------ */
/* A registered gate                                                   */
/* ------------------------------------------------------------------ */

{
  const requests: PostingRequest[] = [];
  let mode: 'allow' | 'deny' | 'throw' | 'no-ref' = 'allow';
  const gate: PostingGate = {
    id: 'spec-gate',
    async check(request) {
      requests.push(request);
      if (mode === 'deny') {
        return { allow: false, code: 'APPROVAL_PENDING', message: 'pending' };
      }
      if (mode === 'throw') {
        throw new Error('approval store unavailable');
      }
      if (mode === 'no-ref') {
        return { allow: true, ref: '' };
      }
      return { allow: true, ref: `APR-${requests.length}` };
    },
  };

  const fyo = getTestFyo({ postingGate: gate });
  test('gate: setup', async (t) => setup(fyo, t));

  test('gate: cannot be replaced', (t) => {
    t.throws(
      () => registerPostingGate(fyo, { ...gate, id: 'other' }),
      /already registered/,
      'a second gate is refused'
    );
    t.doesNotThrow(
      () => registerPostingGate(fyo, gate),
      'same gate is a no-op'
    );
    t.end();
  });

  for (const [m, code] of [
    ['deny', 'APPROVAL_PENDING'],
    ['throw', 'POSTING_GATE_ERROR'],
    ['no-ref', 'POSTING_REFUSED'],
  ] as const) {
    test(`gate: ${m} refuses, nothing written`, async (t) => {
      const doc = await draftInvoice(fyo, ModelNameEnum.SalesInvoice);
      const before = await snapshot(fyo);
      mode = m;
      const error = await refusal(() => doc.submit());
      mode = 'allow';
      t.equal(error?.code, code, `code ${code}`);
      t.equal(error?.gateId, 'spec-gate', 'gate id reported');
      t.equal(await snapshot(fyo), before, 'nothing written');
    });
  }

  test('gate: receives the content that is written', async (t) => {
    requests.length = 0;
    const doc = await draftInvoice(fyo, ModelNameEnum.SalesInvoice);
    await doc.submit();
    t.equal(requests.length, 1, 'asked once');
    const [req] = requests;
    t.equal(req.action, 'submit', 'action');
    t.equal(req.schemaName, 'SalesInvoice', 'schemaName');
    t.equal(req.name, doc.name, 'name');
    t.equal(req.derivedFrom, null, 'not derived');
    t.equal(req.content.grandTotal, '200.00', 'content: grand total');

    const stored = await fyo.doc.getDoc(doc.schemaName, doc.name!, {
      skipDocumentCache: true,
    });
    t.equal(
      req.contentHash,
      postingContentHash(stored),
      'hash == stored document'
    );
    const ledger = await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      filters: { referenceName: doc.name! },
    });
    t.equal(ledger.length, 2, 'posted');

    // Re-syncing a submitted document (e.g. outstanding updates) is not a
    // posting and does not ask the gate.
    await stored.sync();
    t.equal(requests.length, 1, 're-sync of a submitted doc does not ask');
  });

  test('gate: cancel is asked separately; denial leaves it posted', async (t) => {
    const doc = await draftInvoice(fyo, ModelNameEnum.SalesInvoice);
    await doc.submit();
    requests.length = 0;
    const before = await snapshot(fyo);
    mode = 'deny';
    const error = await refusal(() => doc.cancel());
    mode = 'allow';
    t.equal(requests[0]?.action, 'cancel', 'asked for cancel');
    t.equal(error?.code, 'APPROVAL_PENDING', 'cancel refused');
    t.equal(doc.cancelled, false, 'not cancelled');
    t.equal(await snapshot(fyo), before, 'nothing written');

    await doc.cancel();
    t.equal(
      await fyo.getValue(doc.schemaName, doc.name!, 'cancelled'),
      true,
      'allowed cancel cancels'
    );
  });

  test('gate: an invoice’s automatic payment is asked with derivedFrom', async (t) => {
    requests.length = 0;
    const defaults = await fyo.doc.getDoc(ModelNameEnum.Defaults);
    await defaults.setAndSync('salesPaymentAccount', 'Cash');
    const doc = await draftInvoice(fyo, ModelNameEnum.SalesInvoice, {
      makeAutoPayment: true,
    });
    t.equal(doc.makeAutoPayment, true, 'makeAutoPayment on');
    await doc.submit();
    t.deepEqual(
      requests.map((r) => r.schemaName),
      ['SalesInvoice', 'Payment'],
      'invoice, then its payment'
    );
    const [inv, pay] = requests;
    t.equal(inv.derivedFrom, null, 'invoice not derived');
    t.equal(
      pay.derivedFrom?.schemaName,
      'SalesInvoice',
      'payment derived from invoice'
    );
    t.equal(pay.derivedFrom?.name, doc.name, 'from this invoice');
    t.equal(
      pay.derivedFrom?.contentHash,
      inv.contentHash,
      'with its authorised hash'
    );
    t.equal(pay.derivedFrom?.ref, 'APR-1', 'and its ref');
  });

  test('gate: content changed after authorisation does not post', async (t) => {
    const doc = await draftInvoice(fyo, ModelNameEnum.SalesInvoice);
    await checkPostingGate(doc, 'submit');
    const before = await snapshot(fyo);
    await (doc.items as Doc[])[0].set('quantity', 3);
    const error = await refusal(async () => (await doc.getPosting())!.post());
    t.equal(error?.code, 'POSTING_CONTENT_CHANGED', 'refused');
    t.equal(await snapshot(fyo), before, 'nothing written');
  });

  test('gate: core hash equals agent-tools documentHash', async (t) => {
    for (const doc of [
      await draftInvoice(fyo, ModelNameEnum.SalesInvoice, {
        discountAmount: fyo.pesa(3.5),
        setDiscountAmount: true,
      }),
      await draftInvoice(fyo, ModelNameEnum.PurchaseInvoice),
      await draftPayment(fyo),
    ]) {
      t.equal(
        postingContentHash(doc),
        documentHash(doc),
        `${doc.schemaName}: same hash`
      );
    }
  });

  test('gate: cleanup', async () => fyo.close());
}
