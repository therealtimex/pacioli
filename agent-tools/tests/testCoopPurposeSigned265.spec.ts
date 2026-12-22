/**
 * Issue 265 (task co1 round 2 step 4): a line's `cooperativePurpose` is
 * signed only when it is set. With it empty, an invoice, a return and a
 * journal entry have the content and hash they always had.
 * Synthetic company only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import {
  postingContent,
  postingContentHash,
} from 'models/posting/postingContent';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const PURPOSE = 'cooperativePurpose';
const TOKEN = 'test-approver-token-coop-purpose-265';
let fyo: Fyo;
let seq = 0;
const acc: Record<string, string> = {};
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `purpose-${++seq}`,
      agentId: 'coop-agent',
      reason: 'issue 265',
      ...input,
    })
  ).result as Any;
const approve = async (schemaName: string, name: string) => {
  const asked = await write('request_approval', { schemaName, name });
  await decideApproval(
    fyo,
    asked.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
};
const submit = (schemaName: string, name: string) =>
  write('submit_document', { schemaName, name });
const code = (work: Promise<unknown>) =>
  work.then(
    () => 'accepted',
    (e: Any) => String(e.code)
  );
const invoice = async () => {
  const doc = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Khách X (synthetic)',
    account: acc['131'],
    date: parseCalendarDate('2026-05-10'),
    items: [{ item: 'Gạo (synthetic)', rate: fyo.pesa(100), quantity: 1 }],
  } as DocValueMap);
  await doc.runFormulas();
  return doc.sync();
};
const journal = async () => {
  const made = await write('create_draft_journal_entry', {
    date: '2026-05-10',
    entryType: 'Journal Entry',
    lines: [
      { account: acc['1111'], debit: '100' },
      { account: acc['711'], credit: '100' },
    ],
  });
  return fyo.doc.getDoc('JournalEntry', String(made.name ?? made.draft?.name));
};
const linesOf = (doc: Doc) =>
  (doc.schemaName === 'JournalEntry' ? doc.accounts : doc.items) as Doc[];

test('setup: a cooperative', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  fyo = getTestFyo({ postingGate: approvalsPostingGate });
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: 'HTX Mục Đích (synthetic)',
      bankName: 'NH Mẫu',
      country: 'Vietnam',
      organizationType: 'cooperative',
      fiscalYearStart: '2026-01-01',
    } as NewCompanyOptions),
    fyo
  );
  for (const a of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    acc[a.accountNumber] = a.name;
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Khách X (synthetic)',
      role: 'Both',
      defaultAccount: acc['131'],
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Gạo (synthetic)',
      for: 'Both',
      itemType: 'Product',
      unit: 'Unit',
      incomeAccount: acc['5111'],
      expenseAccount: acc['632'],
    })
    .sync();
  t.end();
});

test('empty: nothing of it in what is signed; set, changed, cleared: the hash follows', async (t) => {
  const sold = await invoice();
  await approve('SalesInvoice', String(sold.name));
  await submit('SalesInvoice', String(sold.name));
  const back = await write('create_draft_credit_note', {
    invoiceType: 'SalesInvoice',
    invoice: sold.name,
    returnReason: 'Trả hàng (synthetic)',
    date: '2026-06-10',
  });
  const docs: [string, Doc][] = [
    ['an invoice', await invoice()],
    [
      'a return',
      await fyo.doc.getDoc(
        'SalesInvoice',
        String(back.name ?? back.draft?.name)
      ),
    ],
    ['a journal entry', await journal()],
  ];
  for (const [what, doc] of docs) {
    const line = linesOf(doc)[0];
    const before = JSON.stringify(postingContent(doc));
    const hash = postingContentHash(doc);
    t.notOk(before.includes(PURPOSE), `${what}: empty, not in the content`);
    t.notOk(line.get(PURPOSE), `${what}: nothing filled it in`);
    await line.set(PURPOSE, 'member-goods');
    const set = postingContentHash(doc);
    t.notEqual(set, hash, `${what}: set, another hash`);
    await line.set(PURPOSE, 'others');
    t.notEqual(postingContentHash(doc), set, `${what}: changed, another`);
    for (const empty of [null, '']) {
      await line.set(PURPOSE, empty);
      t.equal(
        JSON.stringify(postingContent(doc)),
        before,
        `${what}: cleared to ${JSON.stringify(empty)}, byte for byte`
      );
      t.equal(postingContentHash(doc), hash);
    }
  }
  t.end();
});

test('set after the approval: it doesn’t post until it is approved again', async (t) => {
  for (const doc of [await invoice(), await journal()]) {
    const { schemaName } = doc;
    const name = String(doc.name);
    await approve(schemaName, name);
    await linesOf(doc)[0].set(PURPOSE, 'others');
    await doc.sync();
    t.notEqual(await code(submit(schemaName, name)), 'accepted', schemaName);
    await approve(schemaName, name);
    t.equal(await code(submit(schemaName, name)), 'accepted', 'approved again');
    const posted = await fyo.doc.getDoc(schemaName, name);
    t.equal(linesOf(posted)[0].get(PURPOSE), 'others', 'kept on the line');
  }
  t.end();
});

test('teardown', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
  t.end();
});
