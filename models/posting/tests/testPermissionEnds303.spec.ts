/**
 * Pacioli (issue 303): the gate's permission ends with the submit or cancel
 * that asked for it, whether that returns or throws. It used to stay with the
 * instance, so `getPosting().post()` on it wrote the ledger rows again (no
 * user, agent or page called that).
 *
 * - Every posting type: after a post, a post that threw, a cancel, a cancel
 *   that threw, and a save with the flag set by hand.
 * - What a posting was allowed by can still be told; it permits nothing.
 * - What is posted for a document (an automatic payment, a stock transfer, the
 *   payments cancelled with it) is posted inside its act, and the link ends
 *   with it too.
 * - No gate and no approval required: the same.
 * - An order's confirm gives no permission to post.
 */
import { knexOf } from 'agent-tools/tests/dbFailures';
import { execFileSync } from 'child_process';
import fs from 'fs';
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { getItem } from 'models/inventory/tests/helpers';
import { MovementTypeEnum } from 'models/inventory/types';
import {
  assertPostingAuthorised,
  checkConfirmGate,
  checkPostingGate,
  derivePosting,
  inPostingAct,
  PostingAction,
  postingAllowedBy,
  PostingGate,
  PostingRequest,
  POSTING_SCHEMAS,
} from 'models/posting/gate';
import { postingContent } from 'models/posting/postingContent';
import { Transactional } from 'models/Transactional/Transactional';
import { ModelNameEnum } from 'models/types';
import path from 'path';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

const DATE = parseCalendarDate('2021-10-15');
const SHELF = 'Shelf Q';
const GOODS = 'Barley sack';

interface Asked {
  request: PostingRequest;
  /** Whether the document it is posted for was still in its own act. */
  parentLives: boolean | null;
}
const asked: Asked[] = [];
const instances = new Map<string, Doc>();
const gate: PostingGate = {
  id: 'ends-303',
  check: (request) => {
    const from = request.derivedFrom;
    const parent = from && instances.get(from.name);
    instances.set(request.name, request.doc);
    asked.push({
      request,
      parentLives: from
        ? !!parent && permitted(parent, from.action) === 'yes'
        : null,
    });
    return Promise.resolve({ allow: true, ref: `REF-${asked.length}` });
  },
};
const fyo = getTestFyo({ postingGate: gate });

function permitted(doc: Doc, action: PostingAction) {
  try {
    assertPostingAuthorised(doc, action);
    return 'yes';
  } catch (error) {
    return String((error as { code?: string }).code);
  }
}

async function errorOf(run: () => Promise<unknown>) {
  try {
    await run();
    return 'none';
  } catch (error) {
    return String((error as { code?: string }).code ?? error);
  }
}

const rows = async (on: Fyo) =>
  (
    await on.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['*'],
      orderBy: 'name',
    })
  ).map((row) => JSON.stringify(row));

/** Neither action is permitted on `doc`, and its posting writes nothing. */
async function ended(t: Test, doc: Transactional, when: string) {
  const before = await rows(doc.fyo);
  t.deepEqual(
    [permitted(doc, 'submit'), permitted(doc, 'cancel')],
    ['POSTING_NOT_AUTHORISED', 'POSTING_NOT_AUTHORISED'],
    `${when}: no permission left`
  );
  const posting = await doc.getPosting();
  if (posting) {
    t.equal(
      await errorOf(() => posting.post()),
      'POSTING_NOT_AUTHORISED',
      `${when}: post() refused`
    );
    t.equal(
      await errorOf(() => posting.postReverse()),
      'POSTING_NOT_AUTHORISED',
      `${when}: postReverse() refused`
    );
  }
  t.deepEqual(await rows(doc.fyo), before, `${when}: nothing written`);
}

async function draft(
  schemaName: string,
  values: Record<string, unknown>,
  on = fyo
) {
  const doc = on.doc.getNewDoc(schemaName, {
    date: DATE,
    ...values,
  }) as Transactional;
  await doc.sync();
  return doc;
}

const invoice = (schemaName: string, more: Record<string, unknown> = {}) =>
  draft(schemaName, {
    party: 'Acme',
    account: schemaName === 'SalesInvoice' ? 'Debtors' : 'Creditors',
    items: [{ item: 'Widget', rate: fyo.pesa(100), quantity: 2 }],
    ...more,
  });
const entry = (on = fyo) =>
  draft(
    'JournalEntry',
    {
      entryType: 'Journal Entry',
      accounts: [
        { account: 'Cash', debit: on.pesa(30), credit: on.pesa(0) },
        { account: 'Sales', debit: on.pesa(0), credit: on.pesa(30) },
      ],
    },
    on
  );
const goods = (schemaName: string, quantity: number) =>
  draft(schemaName, {
    party: 'Acme',
    items: [{ item: GOODS, location: SHELF, quantity, rate: fyo.pesa(10) }],
  });

const makers: Record<string, () => Promise<Transactional>> = {
  SalesInvoice: () => invoice('SalesInvoice'),
  PurchaseInvoice: () => invoice('PurchaseInvoice'),
  Payment: () =>
    draft('Payment', {
      party: 'Acme',
      paymentType: 'Receive',
      account: 'Debtors',
      paymentAccount: 'Cash',
      amount: fyo.pesa(50),
      paymentMethod: 'Cash',
    }),
  JournalEntry: () => entry(),
  Shipment: () => goods('Shipment', 1),
  PurchaseReceipt: () => goods('PurchaseReceipt', 2),
  StockMovement: () =>
    draft('StockMovement', {
      movementType: MovementTypeEnum.MaterialReceipt,
      items: [
        { item: GOODS, toLocation: SHELF, quantity: 2, rate: fyo.pesa(10) },
      ],
    }),
};

/** The act's own work is done, then it fails. */
function failAfter(doc: Transactional, hook: 'afterSubmit' | 'afterCancel') {
  const real = doc[hook];
  doc[hook] = async function (this: Transactional) {
    await real.call(this);
    doc[hook] = real;
    throw new Error('synthetic: the disk is full');
  };
}

test('303 ends: set up', async (t) => {
  await setupInstance(':memory:', getTestSetupWizardOptions(), fyo);
  await fyo.singles.AccountingSettings?.setAndSync({ enableInventory: true });
  await fyo.doc.getNewDoc('Location', { name: SHELF }).sync();
  await fyo.doc.getNewDoc('Party', { name: 'Acme', role: 'Both' }).sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Widget',
      rate: fyo.pesa(100),
      unit: 'Unit',
      for: 'Both',
    })
    .sync();
  await fyo.doc.getNewDoc('Item', getItem(GOODS, 10)).sync();
  await (await goods('PurchaseReceipt', 50)).submit();
  t.deepEqual(
    Object.keys(makers).sort(),
    [...POSTING_SCHEMAS].sort(),
    'a draft of every posting type'
  );
});

for (const schemaName of POSTING_SCHEMAS) {
  test(`303 ends: ${schemaName}`, async (t) => {
    const make = makers[schemaName];
    const doc = await make();
    failAfter(doc, 'afterSubmit');
    const before = await rows(fyo);
    t.ok(/disk is full/.test(await errorOf(() => doc.submit())), 'it threw');
    t.deepEqual(await rows(fyo), before, 'and was undone');
    await ended(t, doc, 'after a post that threw');

    await doc.submit();
    t.equal(doc.submitted, true, 'the same one posts when asked again');
    await ended(t, doc, 'after its post');
    const by = postingAllowedBy(doc);
    t.deepEqual(
      [by?.action, by?.ref, by?.gateId],
      ['submit', `REF-${asked.length}`, 'ends-303'],
      'what allowed it can still be told'
    );
    t.notOk(by && 'contentHash' in by, 'without what a permission needs');

    failAfter(doc, 'afterCancel');
    const posted = await rows(fyo);
    t.ok(/disk is full/.test(await errorOf(() => doc.cancel())), 'it threw');
    t.deepEqual(await rows(fyo), posted, 'and was undone');
    await ended(t, doc, 'after a cancel that threw');

    await doc.cancel();
    t.equal(doc.cancelled, true, 'cancelled when asked again');
    await ended(t, doc, 'after its cancel');

    // The last one: a save by hand posts nothing, so its books don't agree.
    const byHand = await make();
    const hold = await rows(fyo);
    byHand.submitted = true;
    await byHand.sync();
    await ended(t, byHand, 'after a save with the flag set by hand');
    t.deepEqual(await rows(fyo), hold, 'which posted nothing');
    const knex = await knexOf(fyo);
    await knex(schemaName)
      .where({ name: byHand.name })
      .update({ submitted: 0 });
    await byHand.load();
  });
}

test('303 ends: what is posted for an invoice is posted inside its act', async (t) => {
  await fyo.singles.Defaults?.setAndSync({
    salesPaymentAccount: 'Cash',
    shipmentLocation: SHELF,
  });
  const line = [{ item: GOODS, rate: fyo.pesa(10), quantity: 1 }];
  asked.length = 0;
  const sale = await invoice('SalesInvoice', {
    items: line,
    makeAutoPayment: true,
    makeAutoStockTransfer: true,
  });
  t.deepEqual(
    [sale.makeAutoPayment, sale.makeAutoStockTransfer],
    [true, true],
    'both automatic'
  );
  await sale.submit();
  t.deepEqual(
    asked.map((a) => [
      a.request.schemaName,
      a.request.derivedFrom?.name ?? null,
      a.parentLives,
    ]),
    [
      ['SalesInvoice', null, null],
      ['Payment', sale.name, true],
      ['Shipment', sale.name, true],
    ],
    'its payment and its shipment, while its own permission lives'
  );
  const made = asked.map((a) => a.request.doc as Transactional);
  for (const doc of made)
    await ended(t, doc, `${doc.schemaName}, after the sale`);

  // The link is gone too: also while the sale has a permission again, its
  // payment and shipment are asked about on their own.
  const [, payment, shipment] = made;
  await checkPostingGate(sale, 'cancel');
  t.equal(permitted(sale, 'cancel'), 'yes', 'the sale, asked about again');
  asked.length = 0;
  await checkPostingGate(payment, 'cancel');
  await shipment.cancel();
  t.deepEqual(
    asked.map((a) => [a.request.schemaName, a.request.derivedFrom]),
    [
      ['Payment', null],
      ['Shipment', null],
    ],
    'its payment and its shipment, asked about alone'
  );

  asked.length = 0;
  await sale.cancel();
  t.deepEqual(
    asked.map((a) => [
      a.request.schemaName,
      a.request.action,
      a.request.derivedFrom?.name ?? null,
      a.parentLives,
    ]),
    [
      ['SalesInvoice', 'cancel', null, null],
      ['Payment', 'cancel', sale.name, true],
    ],
    'cancelled: its payment with it, inside its act'
  );
  for (const { request } of asked)
    await ended(
      t,
      request.doc as Transactional,
      `${request.schemaName}, after the cancel`
    );
});

test('303 ends: the payment posted for it threw', async (t) => {
  asked.length = 0;
  const sale = (await invoice('SalesInvoice', {
    makeAutoPayment: true,
  })) as Invoice;
  const real = sale.getPayment;
  sale.getPayment = function () {
    const payment = real.call(this);
    failAfter(payment as Transactional, 'afterSubmit');
    return payment;
  };
  const before = await rows(fyo);
  t.ok(/disk is full/.test(await errorOf(() => sale.submit())), 'it threw');
  t.deepEqual(await rows(fyo), before, 'both undone');
  t.equal(asked[1].parentLives, true, 'it was posted inside');
  const payment = asked[1].request.doc as Transactional;
  await ended(t, sale, 'the sale');
  await ended(t, payment, 'its payment');
  await checkPostingGate(payment, 'submit');
  t.equal(asked[2].request.derivedFrom, null, 'and the link is gone');
});

test('303 ends: nothing is posted for a document outside its act', async (t) => {
  const sale = await invoice('SalesInvoice');
  const other = await entry();
  t.throws(
    () => derivePosting(other, sale),
    /outside its own submit or cancel/,
    'before it'
  );
  await sale.submit();
  t.throws(
    () => derivePosting(other, sale),
    /outside its own submit or cancel/,
    'after it'
  );
});

test('303 ends: what allowed it is told of the last act only', async (t) => {
  const doc = await entry();
  await doc.submit();
  t.ok(postingAllowedBy(doc), 'told after its post');
  doc.beforeCancel = () => Promise.reject(new Error('synthetic: stopped'));
  t.ok(/stopped/.test(await errorOf(() => doc.cancel())), 'never asked');
  t.equal(postingAllowedBy(doc), null, 'not the number of the post');
});

test('303 ends: the same one twice at once', async (t) => {
  const doc = await entry();
  let endFirst = () => {};
  const first = inPostingAct(doc, async () => {
    await checkPostingGate(doc, 'submit');
    await new Promise<void>((end) => (endFirst = end));
  });
  const second = inPostingAct(doc, async () => {
    await checkPostingGate(doc, 'submit');
    endFirst();
    await first;
    t.equal(
      permitted(doc, 'submit'),
      'POSTING_NOT_AUTHORISED',
      'the first to end ends it for both'
    );
    await checkPostingGate(doc, 'submit');
    t.equal(permitted(doc, 'submit'), 'yes', 'the second may ask again');
  });
  await second;
  await ended(t, doc, 'after both');
});

test('303 ends: who asks the gate, and who writes the ledger', (t) => {
  const root = path.join(__dirname, '..', '..', '..');
  const files = execFileSync(
    'git',
    ['ls-files', '-z', '--', '*.ts', '*.js', '*.mjs', '*.vue'],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  )
    .split('\0')
    .filter((f) => f && !/(^|\/)tests\//.test(f));
  t.ok(files.length > 500, `${files.length} files`);
  const calls = files.flatMap((file) =>
    fs
      .readFileSync(path.join(root, file), 'utf8')
      .split('\n')
      .filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line))
      .filter((line) =>
        /heckPostingGate\(|\bderivePosting\(|\.(post|postReverse)\(\)/.test(
          line
        )
      )
      .map((line) => `${file}: ${line.trim()}`)
  );
  t.deepEqual(
    calls.sort(),
    [
      'fyo/model/doc.ts: async _checkPostingGate(',
      'fyo/model/doc.ts: await checkPostingGate(this, action);',
      'fyo/model/doc.ts: await this._checkPostingGate(await this._getStoredPostingFlags());',
      'fyo/model/doc.ts: await this._checkPostingGate(null);',
      'models/Transactional/Transactional.ts: await posting.post();',
      'models/Transactional/Transactional.ts: await posting.postReverse();',
      'models/baseModels/Invoice/Invoice.ts: derivePosting(payment, this);',
      'models/baseModels/Invoice/Invoice.ts: derivePosting(paymentDoc, this);',
      'models/baseModels/Invoice/Invoice.ts: derivePosting(stockTransfer, this);',
      'models/posting/gate.ts: export async function checkPostingGate(',
      'models/posting/gate.ts: export function derivePosting(child: Doc, parent: Doc): void {',
    ],
    'only the document’s own save, submit and cancel'
  );
  t.end();
});

test('303 ends: an order’s confirm gives no permission to post', async (t) => {
  const doc = await entry();
  asked.length = 0;
  const ref = await checkConfirmGate(doc, postingContent(doc), true);
  t.deepEqual([asked[0].request.action, ref], ['confirm', 'REF-1'], 'allowed');
  t.equal(permitted(doc, 'confirm'), 'POSTING_NOT_AUTHORISED', 'not kept');
  t.equal(postingAllowedBy(doc), null, 'nor told as a posting');
  await ended(t, doc, 'after a confirm');
});

test('303 ends: no gate, and no approval required', async (t) => {
  const plain = getTestFyo({ postingGate: null });
  await setupInstance(':memory:', getTestSetupWizardOptions(), plain);
  const knex = await knexOf(plain);
  await knex('SingleValue')
    .where({ fieldname: 'requirePostingApproval' })
    .update({ value: '0' });
  const doc = await entry(plain);
  failAfter(doc, 'afterSubmit');
  t.ok(/disk is full/.test(await errorOf(() => doc.submit())), 'it threw');
  await ended(t, doc, 'after a post that threw');
  await doc.submit();
  t.equal(postingAllowedBy(doc)?.ref, 'approval-not-required', 'posted');
  await ended(t, doc, 'after its post');
  await doc.cancel();
  await ended(t, doc, 'after its cancel');
  await plain.close();
});

test('303 ends: close', async (t) => {
  await fyo.close();
  t.end();
});
