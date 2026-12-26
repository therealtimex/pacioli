/**
 * Pacioli (issue 303): the gate's permission belongs to one document and to
 * one act.
 *
 * The permission is kept by the document itself (a WeakMap in
 * models/posting/gate.ts), not by its name. So nobody finds another's: not a
 * second instance of the same draft, a copy, another invoice with the same
 * content, an invoice's automatic payment, or the document of the same name
 * in another company. And each act asks again: what one item of a batch was
 * given doesn't carry the next, and after a post that was refused or that
 * threw, the next one is asked about again.
 *
 * Written before the documents stopped being Vue proxies, and the same after.
 */
import type { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { withDbTransaction } from 'models/dbTransaction';
import {
  assertPostingAuthorised,
  checkPostingGate,
  PostingGate,
  PostingRequest,
} from 'models/posting/gate';
import { Transactional } from 'models/Transactional/Transactional';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

/** A company whose gate allows what `allows` says, and notes who asked. */
function company() {
  const asked: PostingRequest[] = [];
  const the = { allows: (_: PostingRequest): boolean => true };
  const gate: PostingGate = {
    id: 'one-act',
    check: async (request) => {
      asked.push(request);
      return the.allows(request)
        ? { allow: true, ref: `REF-${asked.length}` }
        : { allow: false, code: 'NOT_THIS_ONE', message: 'synthetic' };
    },
  };
  return { fyo: getTestFyo({ postingGate: gate }), asked, the };
}

const a = company();
const b = company();

async function setUp(fyo: Fyo) {
  await setupInstance(':memory:', getTestSetupWizardOptions(), fyo);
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
}

async function draft(fyo: Fyo, more: Record<string, unknown> = {}) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Acme',
    account: 'Debtors',
    date: parseCalendarDate('2021-10-15'),
    items: [{ item: 'Widget', rate: fyo.pesa(100), quantity: 2 }],
    ...more,
  }) as Transactional;
  await doc.sync();
  return doc;
}

const again = (doc: Doc) =>
  doc.fyo.doc.getDoc(doc.schemaName, doc.name!, {
    skipDocumentCache: true,
  }) as Promise<Transactional>;

const ledger = async (fyo: Fyo) =>
  (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry)).length;

function codeNow(run: () => unknown) {
  try {
    run();
    return null;
  } catch (error) {
    return String((error as { code?: string }).code ?? error);
  }
}

async function codeOf(run: () => unknown) {
  try {
    await run();
    return 'none';
  } catch (error) {
    return String((error as { code?: string }).code ?? error);
  }
}

/** Nothing of the permission is found for `doc`, and nothing posts by it. */
async function hasNone(t: Test, doc: Transactional, who: string) {
  const before = await ledger(doc.fyo);
  t.equal(
    await codeOf(() => assertPostingAuthorised(doc, 'submit')),
    'POSTING_NOT_AUTHORISED',
    `${who}: may not write to the ledger`
  );
  t.equal(
    await codeOf(async () => (await doc.getPosting())!.post()),
    'POSTING_NOT_AUTHORISED',
    `${who}: its posting is refused`
  );
  t.equal(await ledger(doc.fyo), before, `${who}: nothing written`);
}

test('303 permission: set up two companies', async (t) => {
  await setUp(a.fyo);
  await setUp(b.fyo);
  t.pass('two companies');
});

test('303 permission: only the document that was asked about has it', async (t) => {
  const doc = await draft(a.fyo);
  const twin = await draft(a.fyo);
  const second = await again(doc);
  const copy = doc.duplicate() as Transactional;
  const theirs = await draft(b.fyo);
  t.equal(theirs.name, doc.name, 'the other company has one of the same name');

  await checkPostingGate(doc, 'submit');
  t.equal(
    await codeOf(() => assertPostingAuthorised(doc, 'submit')),
    'none',
    'it has it'
  );
  t.equal(
    await codeOf(() => assertPostingAuthorised(doc, 'cancel')),
    'POSTING_NOT_AUTHORISED',
    'for this action only'
  );
  await hasNone(t, second, 'a second instance of the same draft');
  await hasNone(t, twin, 'another with the same content');
  await hasNone(t, copy, 'a copy');
  await hasNone(t, theirs, 'the same name in the other company');
  t.equal(
    await codeOf(() =>
      assertPostingAuthorised((doc.items as Doc[])[0], 'submit')
    ),
    'POSTING_NOT_AUTHORISED',
    'a line of it: none'
  );
  t.equal(
    (doc.items as Doc[])[0].parentdoc === doc,
    true,
    'though the line knows its invoice'
  );
});

test('303 permission: a payment made with an invoice is asked about itself', async (t) => {
  await a.fyo.singles.Defaults?.setAndSync('salesPaymentAccount', 'Cash');
  const invoice = await draft(a.fyo, { makeAutoPayment: true });
  const before: string[] = [];
  a.the.allows = ({ doc }) => {
    before.push(
      `${doc.schemaName} ${
        codeNow(() => assertPostingAuthorised(doc, 'submit')) ?? 'has one'
      }`
    );
    return true;
  };
  await invoice.submit();
  a.the.allows = () => true;
  await a.fyo.singles.Defaults?.setAndSync('salesPaymentAccount', null);
  t.deepEqual(
    before,
    ['SalesInvoice POSTING_NOT_AUTHORISED', 'Payment POSTING_NOT_AUTHORISED'],
    'the invoice’s permission isn’t the payment’s'
  );
  const [first, second] = a.asked.slice(-2);
  t.equal(second.derivedFrom?.name, invoice.name, 'told whom it is posted for');
  t.equal(
    second.derivedFrom?.contentHash,
    first.contentHash,
    'with what was allowed there'
  );
});

test('303 permission: one item of a batch doesn’t carry the next', async (t) => {
  const first = await draft(a.fyo);
  const next = await draft(a.fyo);
  a.the.allows = (r) => r.name === first.name;
  await first.submit();
  t.equal(first.submitted, true, 'item 1 posts');
  await hasNone(t, next, 'item 2');
  t.equal(await codeOf(() => next.submit()), 'NOT_THIS_ONE', 'asked, refused');
  await hasNone(t, next, 'item 2 after its refusal');
  a.the.allows = () => true;
});

test('303 permission: refused after it was allowed, it is gone', async (t) => {
  const doc = await draft(a.fyo);
  await checkPostingGate(doc, 'submit');
  a.the.allows = () => false;
  t.equal(await codeOf(() => doc.submit()), 'NOT_THIS_ONE', 'refused');
  await hasNone(t, doc, 'after the refusal');
  a.the.allows = () => true;
});

test('303 permission: a post that threw leaves nothing to the next', async (t) => {
  const doc = await draft(a.fyo);
  const before = await ledger(a.fyo);
  const post = doc.afterSubmit;
  doc.afterSubmit = async function () {
    await post.call(this);
    throw new Error('synthetic: the disk is full');
  };
  t.ok(
    /disk is full/.test(
      await codeOf(() => withDbTransaction(a.fyo, () => doc.submit()))
    ),
    'the write failed after the gate allowed it'
  );
  t.equal(await ledger(a.fyo), before, 'undone');
  const fresh = await again(doc);
  t.notOk(fresh.submitted, 'still a draft');
  await hasNone(t, fresh, 'read again after the throw');
  a.the.allows = () => false;
  t.equal(await codeOf(() => fresh.submit()), 'NOT_THIS_ONE', 'asked again');
  a.the.allows = () => true;
});

test('303 permission: close', async (t) => {
  await a.fyo.close();
  await b.fyo.close();
  t.end();
});
