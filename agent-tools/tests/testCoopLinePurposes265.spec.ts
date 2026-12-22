/**
 * Issue 265 (task co1 round 2 step 4): what a posted line was for, by one
 * function (models/cooperative/linePurposes.ts): the newest mark in force,
 * then the line's own field, then nothing (the account's default side).
 * - A return reads its original when counted, also a mark made after the
 *   return was posted (core-dev's S3-1, the four steps).
 * - A return's line that takes back two lines of different purposes is
 *   shared by the quantities taken.
 * - A mark that no longer finds or fits its line is named, not counted.
 * Synthetic company only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import {
  COOPERATIVE_MARK,
  LinePurposes,
  LINE_PURPOSE,
  postedLines,
} from 'models/cooperative/linePurposes';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-coop-lines-265';
const BUYER = 'Khách X (synthetic)';
const RICE = 'Gạo (synthetic)';
const SEED = 'Hạt giống (synthetic)';
const SALE = 'SalesInvoice';
let fyo: Fyo;
let seq = 0;
const acc: Record<string, string> = {};

const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `coop-lines-${++seq}`,
      agentId: 'coop-agent',
      reason: 'issue 265',
      ...input,
    })
  ).result as Any;
const post = async (schemaName: string, name: string) => {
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
  await write('submit_document', { schemaName, name });
};
type Line = { item: string; quantity?: number; purpose?: string };
const sale = async (lines: Line[]) => {
  const doc = fyo.doc.getNewDoc(SALE, {
    party: BUYER,
    account: acc['131'],
    date: parseCalendarDate('2026-05-10'),
    items: lines.map((l) => ({
      item: l.item,
      rate: fyo.pesa(100),
      quantity: l.quantity ?? 1,
      ...(l.purpose ? { [LINE_PURPOSE]: l.purpose } : {}),
    })),
  } as DocValueMap);
  await doc.runFormulas();
  await doc.sync();
  await post(SALE, String(doc.name));
  return String(doc.name);
};
/** A posted return of the whole sale. */
const giveBack = async (name: string) => {
  const back = await write('create_draft_credit_note', {
    invoiceType: SALE,
    invoice: name,
    returnReason: 'Trả hàng (synthetic)',
    date: '2026-06-10',
  });
  const made = String(back.name ?? back.draft?.name);
  await post(SALE, made);
  return made;
};
/** A decision as the owner's write stores it; `over` breaks it on purpose. */
const mark = async (
  document: string,
  at: number,
  purpose: string,
  over: Record<string, unknown> = {}
) => {
  const l = (await postedLines(fyo, SALE, document))[at];
  const row = fyo.doc.getNewDoc(COOPERATIVE_MARK, {
    documentType: SALE,
    document,
    line: l.line,
    account: l.account,
    amount: l.amount,
    item: l.item,
    purpose,
    approverId: 'Chủ nhiệm (synthetic)',
    reason: 'Đã kiểm tra (synthetic)',
    ...over,
  } as DocValueMap);
  await row.sync();
  return String(row.name);
};
const withdraw = (name: string) =>
  fyo.db.update(COOPERATIVE_MARK, { name, withdrawn: true });
/** Each line's parts, as "purpose/source/share". */
const count = async (document: string, documentType = SALE) =>
  (await (await LinePurposes.read(fyo)).of(documentType, document)).map((l) =>
    l.parts
      .map((p) => `${p.purpose ?? '-'}/${p.from}/${p.share.n}:${p.share.d}`)
      .join(' + ')
  );

test('setup: a cooperative', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  fyo = getTestFyo({ postingGate: approvalsPostingGate });
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: 'HTX Từng Dòng (synthetic)',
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
      name: BUYER,
      role: 'Both',
      defaultAccount: acc['131'],
    })
    .sync();
  for (const name of [RICE, SEED])
    await fyo.doc
      .getNewDoc('Item', {
        name,
        for: 'Both',
        itemType: 'Product',
        unit: 'Unit',
        incomeAccount: acc['5111'],
        expenseAccount: acc['632'],
      })
      .sync();
  t.end();
});

test('the mark in force, then the line’s own, then nothing; the newest mark; withdrawn is back to the one before it all', async (t) => {
  const name = await sale([{ item: RICE, purpose: 'others' }, { item: SEED }]);
  t.deepEqual(await count(name), ['others/line/1:1', '-/default/1:1']);
  const first = await mark(name, 0, 'member-goods');
  t.deepEqual(
    await count(name),
    ['member-goods/mark/1:1', '-/default/1:1'],
    'the mark goes before the line’s own; the other line is as it was'
  );
  const second = await mark(name, 0, 'fund');
  t.equal((await count(name))[0], 'fund/mark/1:1', 'the newest');
  await withdraw(second);
  await withdraw(first);
  t.equal((await count(name))[0], 'others/line/1:1', 'withdrawn: its own');
  t.end();
});

test('core-dev’s four steps: a sale marked after its return was posted takes the return with it', async (t) => {
  const name = await sale([{ item: RICE, purpose: 'others' }]);
  const back = await giveBack(name);
  t.equal(
    (await postedLines(fyo, SALE, back))[0].own,
    'others',
    'the return has a copy, for the approver to see'
  );
  t.deepEqual(await count(back), ['others/line/1:1']);
  await mark(name, 0, 'member-goods');
  t.deepEqual(await count(name), ['member-goods/mark/1:1']);
  t.deepEqual(await count(back), ['member-goods/mark/1:1'], 'with its sale');
  const [line] = await (await LinePurposes.read(fyo)).of(SALE, back);
  t.equal(line.copyDiffers, true, 'and is named: its copy says otherwise');

  await mark(back, 0, 'fund');
  t.deepEqual(
    await count(back),
    ['member-goods/mark/1:1'],
    'a mark on the return itself doesn’t count'
  );
  const named = await (await LinePurposes.read(fyo)).notCounted();
  t.deepEqual(
    named.map((n) => [n.mark.document, n.why]),
    [[back, 'return']],
    'it is named'
  );
  t.end();
});

test('a return’s line that takes back two lines is shared by quantity', async (t) => {
  const name = await sale([
    { item: RICE, quantity: 1, purpose: 'member-goods' },
    { item: RICE, quantity: 2, purpose: 'others' },
  ]);
  const made = await write('create_draft_credit_note', {
    invoiceType: SALE,
    invoice: name,
    returnReason: 'Trả hàng (synthetic)',
    date: '2026-06-10',
  });
  const doc = await fyo.doc.getDoc(SALE, String(made.name ?? made.draft?.name));
  // One line for all three units, as someone could type it.
  await doc.remove('items', 1);
  await (doc.items as Doc[])[0].set('quantity', -3);
  await doc.runFormulas();
  await doc.sync();
  await post(SALE, String(doc.name));
  t.deepEqual(
    (await postedLines(fyo, SALE, String(doc.name))).map((l) =>
      Number(l.amount)
    ),
    [-300],
    'one line, for all three'
  );
  t.deepEqual(await count(String(doc.name)), [
    'member-goods/line/1:3 + others/line/2:3',
  ]);
  t.end();
});

test('a mark that no longer finds or fits its line is named, and the line counts as if it had none', async (t) => {
  const name = await sale([{ item: RICE, purpose: 'others' }, { item: SEED }]);
  const before = (await (await LinePurposes.read(fyo)).notCounted()).length;
  await mark(name, 0, 'member-goods', { amount: '99' });
  await mark(name, 1, 'member-goods', { line: 'no-such-line' });
  t.deepEqual(await count(name), ['others/line/1:1', '-/default/1:1']);
  const named = (await (await LinePurposes.read(fyo)).notCounted()).slice(
    before
  );
  t.deepEqual(named.map((n) => n.why).sort(), ['changed', 'line']);
  t.end();
});

test('a journal entry’s line, by its own field', async (t) => {
  const made = await write('create_draft_journal_entry', {
    date: '2026-05-10',
    entryType: 'Journal Entry',
    lines: [
      { account: acc['1111'], debit: '100' },
      { account: acc['711'], credit: '100' },
    ],
  });
  const name = String(made.name ?? made.draft?.name);
  const doc = await fyo.doc.getDoc('JournalEntry', name);
  await (doc.accounts as Doc[])[1].set(LINE_PURPOSE, 'fund');
  await doc.sync();
  await post('JournalEntry', name);
  t.deepEqual(await count(name, 'JournalEntry'), [
    '-/default/1:1',
    'fund/line/1:1',
  ]);
  t.equal(
    Number((await postedLines(fyo, 'JournalEntry', name))[1].amount),
    -100,
    'its amount is debit less credit'
  );
  t.end();
});

test('teardown', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
  t.end();
});
