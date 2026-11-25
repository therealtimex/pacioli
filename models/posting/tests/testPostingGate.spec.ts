/**
 * Spike 03 / WP1.4: the posting gate.
 *
 * - A Fyo with no gate (the desktop UI path) refuses every posting: submit
 *   and a raw `setAndSync('submitted', true)` of SalesInvoice,
 *   PurchaseInvoice, Payment and JournalEntry, and a direct
 *   `getPosting().post()`. Nothing is written: documents, ledger and row
 *   counts are unchanged.
 * - With a gate: the gate receives the content being written (its hash equals
 *   the stored document's), denials and errors refuse with nothing written,
 *   cancel is asked separately, an invoice's automatic payment is asked with
 *   `derivedFrom`, the gate cannot be replaced, and the setting cannot be
 *   turned off.
 * - The core content hash equals agent-tools' `documentHash` for the three
 *   schemas the approval store covers.
 */
import { documentHash } from 'agent-tools/approvals';
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import {
  checkPostingGate,
  PostingGate,
  PostingRefusedError,
  PostingRequest,
  registerPostingGate,
  requiresPostingApproval,
} from 'models/posting/gate';
import { postingContentHash } from 'models/posting/postingContent';
import { Transactional } from 'models/Transactional/Transactional';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'src/setup/setupInstance';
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

  const makers: [string, () => Promise<Transactional>][] = [
    ['SalesInvoice', () => draftInvoice(fyo, ModelNameEnum.SalesInvoice)],
    ['PurchaseInvoice', () => draftInvoice(fyo, ModelNameEnum.PurchaseInvoice)],
    ['Payment', () => draftPayment(fyo)],
    ['JournalEntry', () => draftJournalEntry(fyo)],
  ];

  for (const [label, make] of makers) {
    test(`no gate: ${label} submit() refused, nothing written`, async (t) => {
      const doc = await make();
      const before = await snapshot(fyo);

      const error = await refusal(() => doc.submit());
      t.equal(error?.name, 'PostingRefusedError', 'refused');
      t.equal(error?.code, 'POSTING_GATE_MISSING', 'code POSTING_GATE_MISSING');
      t.equal(error?.action, 'submit', 'action submit');
      t.equal(doc.submitted, false, 'instance not submitted');
      t.equal(await snapshot(fyo), before, 'documents, ledger and counts unchanged');

      const raw = await refusal(() => doc.setAndSync('submitted', true));
      t.equal(raw?.code, 'POSTING_GATE_MISSING', 'setAndSync(submitted) refused');
      t.equal(await snapshot(fyo), before, 'still unchanged');

      const post = await refusal(async () =>
        (await doc.getPosting())!.post()
      );
      t.equal(post?.code, 'POSTING_NOT_AUTHORISED', 'getPosting().post() refused');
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

  test('no gate: cleanup', async () => fyo.close());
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
    t.doesNotThrow(() => registerPostingGate(fyo, gate), 'same gate is a no-op');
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
    t.equal(req.contentHash, postingContentHash(stored), 'hash == stored document');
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
    t.equal(pay.derivedFrom?.schemaName, 'SalesInvoice', 'payment derived from invoice');
    t.equal(pay.derivedFrom?.name, doc.name, 'from this invoice');
    t.equal(pay.derivedFrom?.contentHash, inv.contentHash, 'with its authorised hash');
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
