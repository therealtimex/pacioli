/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
// Issue 379: what an older Pacioli would read wrongly marks the company file.
// The approval says so before, exactly when its posting will. Synthetic.
import { versionToPost } from 'models/inventory/postNeeds';
import * as needVersions from 'models/needVersion';
import type { PostingGate } from 'models/posting/gate';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { allowAllPostingGateForTests } from 'tests/helpers';
import { RUNNING } from 'utils/appVersion';
import { Version } from 'utils/version';
import { approvalRead } from '../approvalRead';
import { decideApproval, getApproval } from '../approvals';
import { handleViewRequest } from '../viewHttp';
import { approvalsPostingGate } from '../postingGate';
import { Any, closeAll, TOKEN } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

const { PurchaseReceipt: P, PurchaseInvoice: PI } = ModelNameEnum;
type Lines = [units: number, price: number][];
/** Before its release is numbered, this very version (needVersion.ts). */
const markOf = (release: string) =>
  Version.gt(release, RUNNING) ? RUNNING : release;
const FOREIGN = markOf(needVersions.FOREIGN_BILL_NEED);
const NOTE = `Once it is posted, this company file opens only in Pacioli ${FOREIGN} or later.`;

async function start(kind: 'household' | 'tt133', gated: boolean) {
  const g: Any = await goods('FIFO', kind, gated && forBills);
  const { fyo } = g;
  const item = await g.item();
  const row = ([quantity, rate]: Lines[0]) => ({
    ...{ item, quantity, rate, location: g.location },
  });
  const needs = async () => {
    const [its] = await fyo.db.getSingleValues({
      ...{ fieldname: 'minAppVersion', parent: 'SystemSettings' },
    });
    return String(its?.value ?? '');
  };
  const receipt = await g.post(
    P,
    { party: 'NCC', date: day('2026-08-01') },
    [
      [5, 80000],
      [3, 60000],
    ].map((l) => row(l as Lines[0]))
  );
  const bill = async (lines: Lines) => {
    const doc = fyo.doc.getNewDoc(PI, {
      ...{ party: 'NCC', date: day('2026-08-05'), account: g.acc('331') },
      backReference: receipt.name,
    });
    for (const [quantity, rate] of lines)
      await doc.append('items', {
        ...{ item, quantity, rate, account: g.acc('3389'), tax: VAT },
      });
    await doc.sync();
    return doc;
  };
  const back = async ([units, price]: Lines[0], date: string) => {
    const doc = fyo.doc.getNewDoc(P, {
      ...{ party: 'NCC', date: day(date), returnAgainst: receipt.name },
    });
    await doc.append('items', row([-units, price]));
    await doc.sync();
    return doc;
  };
  return { g, fyo, item, needs, receipt, bill, back };
}

/** Goods that came first, at a price rounded to whole đồng. */
async function dollarBill({ fyo, g, item }: Awaited<ReturnType<typeof start>>) {
  const party = { name: 'Abroad', role: 'Supplier', currency: 'USD' };
  const ours = { defaultAccount: g.acc('331') };
  await fyo.doc.getNewDoc('Party', { ...party, ...ours }).sync();
  const receipt = await g.post(
    P,
    { party: 'Abroad', date: day('2026-08-01') },
    [{ item, quantity: 10, rate: 222739, location: g.location }]
  );
  const bill = fyo.doc.getNewDoc(PI, {
    ...{ party: 'Abroad', date: day('2026-08-03'), account: g.acc('331') },
    ...{ backReference: receipt.name, currency: 'USD', exchangeRate: 25340 },
  });
  await bill.append('items', {
    ...{ item, quantity: 10, rate: fyo.pesa(8.79), tax: VAT },
    account: g.acc('3389'),
  });
  await bill.sync();
  return bill as Any;
}

/** Bills need their approval; the goods post without one. */
const forBills: PostingGate = {
  ...approvalsPostingGate,
  check: (request, fyo) =>
    (request.schemaName === PI
      ? approvalsPostingGate
      : allowAllPostingGateForTests
    ).check(request, fyo),
};

/** More of the same goods still to come, and 2 of them went back before. */
const MORE: Lines = [
  [5, 80000],
  [1, 60000],
  [9, 100000],
];

test('issue 379: it is told exactly when the posting marks the file', async (t) => {
  for (const kind of ['household', 'tt133'] as const) {
    const c = await start(kind, false);
    const { fyo } = c;
    let marked = 0;
    const post = async (doc: Any, what: string) => {
      const { schemaName, name } = doc;
      const its = await fyo.doc.getDoc(schemaName, name);
      const was = await c.needs();
      const said = await versionToPost(fyo, { schemaName, name });
      t.equal(await c.needs(), was, `${kind}, ${what}: asking marks nothing`);
      // What reads it once it is posted would find a draft otherwise.
      t.equal(
        await fyo.doc.getDoc(schemaName, name),
        its,
        `${kind}, ${what}: asking leaves no copy behind`
      );
      await its.submit();
      const now = await c.needs();
      t.equal(said, now === was ? null : now, `${kind}, ${what}: ${said}`);
      if (now !== was) marked++;
      t.equal(
        await versionToPost(fyo, { schemaName, name }),
        null,
        `${kind}, ${what}: nothing once it is posted`
      );
    };
    await post(await c.back([2, 60000], '2026-08-02'), 'a goods return');
    const bill = await c.bill(MORE);
    await post(bill, 'the bill');
    const note = await c.g.write('create_draft_credit_note', {
      ...{ invoiceType: PI, invoice: bill.name, date: '2026-08-10' },
      ...{ returnReason: 'x', lines: [{ item: c.item, line: 1, quantity: 2 }] },
    });
    await post({ schemaName: PI, name: note.name }, 'its debit note');
    t.equal(marked, 1, `${kind}: the file is marked once`);
    await closeAll();
  }
  t.end();
});

test('issue 379: no version that a posting can need is newer than the last', (t) => {
  const all = Object.entries(needVersions).filter(([k]) => /_NEED$/.test(k));
  t.ok(all.length > 5, `${all.length} of them`);
  for (const [name, release] of all)
    t.notOk(Version.gt(String(release), needVersions.LAST_NEED), name);
  t.end();
});

test('issue 434: a bill in dollars, if its VAT goes to the goods', async (t) => {
  for (const kind of ['household', 'tt133'] as const) {
    const c = await start(kind, false);
    const { fyo, needs } = c;
    // What an older one can read already hides nothing newer.
    await needVersions.needVersion(fyo, needVersions.INSTEAD_NEED);
    const bill = await dollarBill(c);
    const was = await needs();
    const said = await versionToPost(fyo, { schemaName: PI, name: bill.name });
    await bill.submit();
    const now = await needs();
    t.equal(said, now === was ? null : now, `${kind}: ${said}`);
    t.equal(now === FOREIGN, kind === 'household', `${kind}: marked or not`);
    await closeAll();
  }
  t.end();
});

test('issue 437: bills in parts, at a price with a fraction of a đồng', async (t) => {
  for (const kind of ['household', 'tt133'] as const) {
    const c = await start(kind, false);
    const { fyo, g, item, needs } = c;
    await needVersions.needVersion(fyo, needVersions.INSTEAD_NEED);
    const rate = fyo.pesa('44545.45');
    const receipt = await g.post(P, { party: 'NCC', date: day('2026-08-01') }, [
      { item, quantity: 21, rate, location: g.location },
    ]);
    for (const quantity of [10, 11]) {
      const bill = fyo.doc.getNewDoc(PI, {
        ...{ party: 'NCC', date: day('2026-08-03'), account: g.acc('331') },
        backReference: receipt.name,
      }) as Any;
      const line = { item, quantity, rate, tax: VAT, account: g.acc('3389') };
      await bill.append('items', line);
      await bill.sync();
      const { name } = bill;
      const was = await needs();
      const said = await versionToPost(fyo, { schemaName: PI, name });
      await bill.submit();
      const now = await needs();
      const what = `${kind}, the bill for ${quantity}`;
      t.equal(said, now === was ? null : now, `${what}: ${said}`);
    }
    const isMarked =
      (await needs()) === markOf(needVersions.ENTERED_PRICE_NEED);
    t.equal(isMarked, kind === 'household', `${kind}: marked or not`);
    await closeAll();
  }
  t.end();
});

test('issue 379: beside the draft, its approval and a batch', async (t) => {
  const c = await start('household', true);
  const { fyo, g } = c;
  await needVersions.needVersion(fyo, needVersions.INSTEAD_NEED);
  const plain = await c.bill([
    [5, 80000],
    [3, 60000],
  ]);
  const page = async (name: string) =>
    (
      (await handleViewRequest(
        {
          ...{ method: 'GET', route: 'document', query: {} },
          params: { schemaName: PI, name },
          headers: { authorization: `Bearer ${TOKEN}` },
        } as Any,
        { getFyo: () => fyo }
      )) as Any
    ).payload;
  const ask = async (name: string) =>
    (await g.write('request_approval', { schemaName: PI, name })).approval;
  t.notOk((await ask(plain.name)).opensOnlyIn, 'nothing for a plain bill');

  const bill = await dollarBill(c);
  const want = { needs: FOREIGN, note: NOTE };
  const asked = await ask(bill.name);
  t.deepEqual(asked.opensOnlyIn, want, 'to the agent that asks');
  const record = (await getApproval(fyo, asked.id))!;
  const read = (await approvalRead(fyo, record)) as Any;
  t.deepEqual(read.opensOnlyIn, want, 'to whoever approves');
  t.notOk(
    /opensOnlyIn|opens only in/.test(JSON.stringify(record)),
    'it is not in what is signed'
  );
  const shown = await page(bill.name);
  t.ok(JSON.stringify(shown).includes(NOTE), 'on the page of the draft');

  const { batch } = await g.write('request_batch_approval', {
    documents: [plain, bill].map(({ name }: Any) => ({ schemaName: PI, name })),
  });
  t.deepEqual(batch.opensOnlyIn, want, 'and for all of a batch');

  const was = await c.needs();
  await decideApproval(
    ...([fyo, asked.id] as const),
    {
      ...{ decision: 'approve', reason: 'ok', approverId: 'human-1' },
      approverKind: 'human',
    } as Any,
    TOKEN
  );
  t.equal(await c.needs(), was, 'the yes alone marks nothing');
  const again = await approvalRead(fyo, (await getApproval(fyo, asked.id))!);
  t.ok((again as Any).opensOnlyIn, 'still so until it is posted');
  await closeAll();
  t.end();
});
