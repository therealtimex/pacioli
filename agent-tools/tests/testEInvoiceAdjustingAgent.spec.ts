/**
 * Pacioli #114 round 6a-agent (agent r188; contract
 * team/tools-dev/contract-114-6a.md §7 and §8's 6a-agent row, with D1 and
 * D2): what approvers and agents see of a credit note's adjusting
 * e-invoice, and the refusals at the request.
 *
 * - The request refuses a credit note whose original's e-invoice isn't
 *   issued: no record yet (C1), queued (EINVOICE_PENDING), refused
 *   (EINVOICE_ORIGINAL_NOT_ISSUED); single and per batch item.
 * - D1: a draft saved while the original was pending is requested, without
 *   a save, once it's issued: the request signs the adjusting block and the
 *   posting doesn't read stale.
 * - The one line ("Adjusts e-invoice …") in get_approval and the overview.
 * - D2: the moved words name `original.*`.
 * - The VAT period: a credit note in the next month goes in its own month.
 *
 * Synthetic names only (rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import { einvoicingOf } from 'models/einvoice/einvoiceBlock';
import { decideApproval, describeApproval, getApproval } from '../approvals';
import { decideBatch } from '../batches';
import {
  adjustingSummary,
  einvoiceChanges,
  einvoiceMovedWords,
} from '../einvoiceApproval';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { FakeEInvoiceProvider } from '../einvoice/fakeProvider';
import { issueOf, runWorker, sweep, WorkerDeps } from '../einvoice/issues';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN = 'test-approver-token-einv-adj-agent-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const CREDS = {
  username: '0109999999-ex',
  password: 'fake-pass-einvadjagent-0123',
};
const fake = new FakeEInvoiceProvider(CREDS);
const deps: WorkerDeps = {
  enqueue: (fn) => fn(),
  provider: (id) => (id === 'fake' ? fake : null),
  credentials: () => CREDS,
  timeoutMs: 150,
};

let seq = 0;
const run = async (
  tool: string,
  input: Record<string, unknown>
): Promise<Any> =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `einvadjag-${++seq}`,
      agentId: 'einvadjag-agent',
      reason: 'synthetic',
      ...input,
    })
  ).result;
async function refusal(p: Promise<unknown>): Promise<Any> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  return null;
}
const HUMAN = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const SI = 'SalesInvoice';
const request = (name: string) =>
  run('request_approval', { schemaName: SI, name });
async function approveAndPost(name: string) {
  const req = await request(name);
  await decideApproval(fyo, req.approval.id, HUMAN, TOKEN);
  await run('submit_document', { schemaName: SI, name });
  return req.approval.id as string;
}
const isPosted = async (name: string) =>
  Number(await fyo.getValue(SI, name, 'submitted')) === 1;

const PARTY = 'Công ty Cổ phần Khách Điều Chỉnh Agent';
const ITEM = 'Dịch vụ điều chỉnh agent mẫu';

async function draft(date: string): Promise<string> {
  const d = await run('create_draft_sales_invoice', {
    party: PARTY,
    date,
    items: [{ item: ITEM, quantity: 10, rate: '1500000', tax: 'VAT-10-OUT' }],
  });
  return d.name as string;
}
async function creditNote(invoice: string, date: string): Promise<string> {
  return (
    // One unit each (1,500,000 + 150,000 VAT), so several notes fit.
    (
      await run('create_draft_credit_note', {
        returnReason: 'Goods returned (test)',
        invoiceType: SI,
        invoice,
        date,
        lines: [{ item: ITEM, quantity: 1 }],
      })
    ).name as string
  );
}
async function setIssue(invoice: string, values: Record<string, unknown>) {
  const rec = await issueOf(fyo, invoice);
  await fyo.db.update(ModelNameEnum.EInvoiceIssue, {
    name: rec!.name,
    ...values,
  });
}

let o1 = '';
let cn1 = '';
let other = '';

test('setup: a customer with a tax code, a service, e-invoicing from 2026-04-01', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await run('create_party', { name: PARTY, role: 'Customer' });
  const p = await fyo.doc.getDoc('Party', PARTY, { skipDocumentCache: true });
  await p.setAndSync({
    defaultAccount: (await getAccountByCode(fyo, '131'))!.name,
    taxId: '0312345678',
  } as never);
  await run('create_item', {
    name: ITEM,
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
    tax: null,
    rate: '1500000',
  });
  const ps = await fyo.doc.getDoc('PrintSettings', 'PrintSettings', {
    skipDocumentCache: true,
  });
  await ps.setAndSync({ email: 'ketoan@example.vn' } as never);
  const s = await fyo.doc.getDoc('AccountingSettings', 'AccountingSettings', {
    skipDocumentCache: true,
  });
  await s.setAndSync({
    einvoiceProvider: 'fake',
    einvoiceSeries: '1C26TAA',
    taxId: '0109999999',
    einvoiceTemplate: '1',
    einvoiceFrom: '2026-04-01',
  } as never);
  t.ok(await einvoicingOf(fyo), 'e-invoicing on');
  o1 = await draft('2026-04-06');
  await approveAndPost(o1);
  t.ok(await isPosted(o1), `${o1} posted, not yet swept`);
  cn1 = await creditNote(o1, '2026-04-10');
  other = await draft('2026-04-11');
});

test('request: refused while the original has no record yet (C1), single and in a batch', async (t) => {
  const e = await refusal(request(cn1));
  t.deepEqual(
    [
      e?.code,
      e?.details?.field,
      e?.details?.reason,
      e?.details?.invoice,
      e?.details?.einvoice,
    ],
    ['BUSINESS_RULE_VIOLATION', 'returnAgainst', 'EINVOICE_PENDING', o1, null],
    `request_approval refused: ${e?.message}`
  );
  t.ok(
    /isn't sent to the provider yet/.test(e?.message ?? ''),
    'the words say the original isn’t sent yet'
  );
  const b = await refusal(
    run('request_batch_approval', {
      documents: [
        { schemaName: SI, name: other },
        { schemaName: SI, name: cn1 },
      ],
    })
  );
  const issue = (b?.details?.issues as Any[] | undefined)?.find(
    (i) => i.field === 'documents[1].name'
  );
  t.deepEqual(
    [b?.code, issue?.coreCode, issue?.invoice, issue?.einvoice],
    ['BUSINESS_RULE_VIOLATION', 'EINVOICE_PENDING', o1, null],
    'the batch names the credit note’s item'
  );
  t.notOk(
    (b?.details?.issues as Any[]).some((i) => i.field === 'documents[0].name'),
    'and only it'
  );
});

test('request: queued is pending; refused is not issued, with its record', async (t) => {
  await sweep(fyo);
  const rec = (await issueOf(fyo, o1))!;
  t.equal(rec.status, 'queued', 'swept: queued');
  const q = await refusal(request(cn1));
  t.deepEqual(
    [q?.details?.reason, q?.details?.einvoice?.status],
    ['EINVOICE_PENDING', 'queued'],
    'queued: pending'
  );
  await setIssue(o1, { status: 'refused' });
  const r = await refusal(request(cn1));
  t.deepEqual(
    [r?.details?.reason, r?.details?.einvoice?.name],
    ['EINVOICE_ORIGINAL_NOT_ISSUED', rec.name],
    'refused: not issued'
  );
  const b = await refusal(
    run('request_batch_approval', {
      documents: [{ schemaName: SI, name: cn1 }],
    })
  );
  t.equal(
    (b?.details?.issues as Any[])[0]?.coreCode,
    'EINVOICE_ORIGINAL_NOT_ISSUED',
    'in a batch too'
  );
  await setIssue(o1, { status: 'queued' });
});

let rec1: Any;
let approvalId = '';

test('D1: issued, the draft saved while pending is requested without a save: it signs the adjusting block, and posts', async (t) => {
  await runWorker(fyo, deps);
  rec1 = (await issueOf(fyo, o1))!;
  t.equal(rec1.status, 'issued', `issued as ${rec1.series} ${rec1.number}`);
  const stored = (
    (await fyo.db.getAllRaw(SI, {
      fields: ['einvoiceSnapshot'],
      filters: { name: cn1 },
    })) as Any[]
  )[0]?.einvoiceSnapshot;
  t.notOk(stored, 'the draft still stores no block');
  const req = await request(cn1);
  approvalId = req.approval.id as string;
  const a = (await getApproval(fyo, approvalId))!;
  const content = a.snapshot as Any;
  t.deepEqual(
    [content.einvoice?.kind, content.einvoice?.original],
    [
      'adjusting',
      {
        invoice: o1,
        template: '1',
        series: rec1.series,
        number: rec1.number,
        date: '2026-04-06',
        authorityCode: rec1.authorityCode,
      },
    ],
    'the request signs the adjusting block'
  );
  const v: Any = await describeApproval(fyo, a);
  const line = `Adjusts e-invoice ${rec1.series} ${rec1.number} of 2026-04-06 (${o1}); decrease 1,650,000 VND`;
  t.equal(v.einvoice?.adjusts, line, 'get_approval’s line');
  t.deepEqual(v.einvoice?.moved, [], 'nothing moved');
  t.deepEqual(
    v.overview?.einvoice,
    { documents: 1, adjusts: [line] },
    'the overview’s line'
  );
  await decideApproval(fyo, approvalId, HUMAN, TOKEN);
  await run('submit_document', { schemaName: SI, name: cn1 });
  t.ok(await isPosted(cn1), 'posted: the posting signs the same content');
});

test('D2: the original moving under an approval: stale, and the words name original.*', async (t) => {
  const cn2 = await creditNote(o1, '2026-04-20');
  const req = await request(cn2);
  await fyo.db.update(ModelNameEnum.EInvoiceIssue, {
    name: rec1.name,
    number: '0009999',
    authorityCode: 'M1-26-SYNTH-MOVED',
  });
  const e = await refusal(decideApproval(fyo, req.approval.id, HUMAN, TOKEN));
  t.deepEqual(
    e?.details?.einvoiceMoved,
    ['einvoice.original.number', 'einvoice.original.authorityCode'],
    `stale, with the paths: ${e?.message}`
  );
  t.ok(
    /einvoice\.original\.number \(the adjusted e-invoice’s number\)/.test(
      e?.message ?? ''
    ),
    'the words name them'
  );
  await fyo.db.update(ModelNameEnum.EInvoiceIssue, {
    name: rec1.name,
    number: rec1.number,
    authorityCode: rec1.authorityCode,
  });
});

test('D2: every original.* path has words; kind too', (t) => {
  const before = {
    kind: 'adjusting',
    original: {
      invoice: 'SINV-A',
      template: '1',
      series: '1C26TAA',
      number: '0000001',
      date: '2026-04-06',
      authorityCode: 'X',
    },
  };
  const after = {
    kind: 'original',
    original: {
      invoice: 'SINV-B',
      template: '2',
      series: '1C26TBB',
      number: '0000002',
      date: '2026-04-07',
      authorityCode: null,
    },
  };
  const moved = einvoiceChanges(before, after);
  t.deepEqual(
    moved,
    [
      'einvoice.kind',
      'einvoice.original.invoice',
      'einvoice.original.template',
      'einvoice.original.series',
      'einvoice.original.number',
      'einvoice.original.date',
      'einvoice.original.authorityCode',
    ],
    'each path'
  );
  const words = einvoiceMovedWords(moved);
  for (const p of moved)
    t.ok(
      new RegExp(`${p.replace(/\./g, '\\.')} \\(`).test(words),
      `${p}: words`
    );
  t.equal(
    adjustingSummary(after, '-3300000', 'VND'),
    null,
    'an original block: no line'
  );
  t.equal(
    adjustingSummary(
      { ...before, original: { ...before.original, authorityCode: null } },
      '-3300000',
      'VND'
    ),
    'Adjusts e-invoice 1C26TAA 0000001 of 2026-04-06 (SINV-A); decrease 3,300,000 VND (the tax authority’s code isn’t back yet)',
    'no code yet: said'
  );
  // agent r189 (verify2 r121 S4 1): the amount to the currency's minor unit.
  const tail = (total: string, cur: string) =>
    adjustingSummary(before, total, cur)?.split('; ')[1];
  t.deepEqual(
    [
      tail('-1650000.4', 'VND'),
      tail('-1234.56', 'USD'),
      tail('-1234.5', 'USD'),
      tail('-1234', 'USD'),
      tail('-1.234', 'KWD'),
    ],
    [
      'decrease 1,650,000 VND',
      'decrease 1,234.56 USD',
      'decrease 1,234.50 USD',
      'decrease 1,234.00 USD',
      'decrease 1.234 KWD',
    ],
    'VND whole đồng; USD to the cent; KWD to the fils'
  );
  t.end();
});

test('the VAT period: a credit note in August goes in August’s 01/GTGT, never July’s', async (t) => {
  // 01/GTGT answers from 2026-07 (Circular 89/2026), so a July original.
  const vat = async (period: string): Promise<Any> =>
    (await invokeAgentTool(fyo, 'get_vat_return', { period })).result;
  const vals = (r: Any) =>
    Object.fromEntries(r.indicators.map((i: Any) => [i.id, i.value]));
  const o2 = await draft('2026-07-20');
  await approveAndPost(o2);
  await sweep(fyo);
  await runWorker(fyo, deps);
  t.equal(
    (await issueOf(fyo, o2))?.status,
    'issued',
    'the July original issued'
  );
  const julBefore = vals(await vat('2026-07'));
  const augBefore = vals(await vat('2026-08'));
  const cn3 = await creditNote(o2, '2026-08-05');
  await approveAndPost(cn3);
  t.ok(await isPosted(cn3), 'posted');
  t.deepEqual(vals(await vat('2026-07')), julBefore, 'July unchanged');
  t.equal(
    Number(vals(await vat('2026-08'))['33']) - Number(augBefore['33']),
    -150000,
    'August [33]: the credit note’s VAT, −150,000'
  );
});

test('batch: an issued original’s credit note is planned with the rest', async (t) => {
  const cn4 = await creditNote(o1, '2026-04-25');
  const req = await run('request_batch_approval', {
    documents: [
      { schemaName: SI, name: other },
      { schemaName: SI, name: cn4 },
    ],
  });
  t.ok(req.batch?.id, 'requested');
  await decideBatch(fyo, req.batch.id, HUMAN, TOKEN);
  t.pass('decided');
});

closeTestFyo(fyo, __filename);
