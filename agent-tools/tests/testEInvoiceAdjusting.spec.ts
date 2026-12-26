/**
 * Pacioli #114 round 6a-tools (lead tools-task r138, contract-114-6a §5, §6,
 * §8): adjusting e-invoices for credit notes, against the fake provider. No
 * network.
 *
 * - The sweep queues a credit note whose approval signed an adjusting block,
 *   never an unsigned one; one record per credit note
 *   (`EINV-<creditNote>-adjusting`, `kind: 'adjusting'`, `adjusts`), so two
 *   credit notes make two records and two clientRefs.
 * - The request: `kind: 'adjusting'`, `original` from the signed block (it
 *   doesn't move when the original's record is edited under the core),
 *   `adjustment: 'decrease'`, the lines, VAT and totals negative.
 * - The order: originals first (a later original before an earlier credit
 *   note); an adjusting record waits, queued, while its original isn't
 *   issued (awaiting the authority's code), then goes.
 * - The fake's scripts: ok, refused, timeout found on the retry (never
 *   twice); it refuses an adjusting request with no original, not a
 *   decrease, or naming an e-invoice it never issued.
 * - The retry guard: an original's retry is refused while a posted credit
 *   note points at it; after the credit note is cancelled, it goes.
 * - The status tool: a credit note's row (`kind`, `adjusts`, its reasons:
 *   not-signed, original-not-issued-here, original-pending,
 *   original-refused); an original's `adjustments`.
 * - No credential in any record, request or answer.
 * - tools r139 (verifier-2 r99 S3 1): an unsigned credit note reads
 *   `original-pending` while its original's e-invoice is queued, sending or
 *   awaiting the code (not only before it has a record), and nothing is
 *   queued for it; a cancelled credit note leaves its original's
 *   `adjustments`.
 *
 * **The signing (tools r143):** 6a-core (core r99) signs a credit note's
 * adjusting block at its approval, so `signedCreditNote` below posts one with
 * e-invoicing on and the core's block is the one swept (r138's
 * `signAdjusting` seam is gone; the pins stay). 6a-core refuses a credit
 * note whose original's e-invoice is pending or refused, so the cases that
 * need one of those, or an unsigned note, post through `creditNote`, as one
 * posted before 6a.
 *
 * Synthetic names only (rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { FakeEInvoiceProvider } from '../einvoice/fakeProvider';
import {
  issueOf,
  listIssues,
  retryIssue,
  RetryRefused,
  runWorker,
  sweep,
  WorkerDeps,
} from '../einvoice/issues';
import { clientRefOf, IssueRequest } from '../einvoice/provider';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-einvadj-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const CREDS = {
  username: '0109999999-adj',
  password: 'fake-adjusting-pass-QRSTUVWXYZ-89',
};
const fake = new FakeEInvoiceProvider(CREDS);
// As Viettel says it behaves: one clientRef sent twice is two invoices.
fake.dedupe = false;
const deps: WorkerDeps = {
  enqueue: (fn) => fn(),
  provider: (id) => (id === 'fake' ? fake : null),
  credentials: () => CREDS,
  timeoutMs: 150,
};
// The same provider with no authority-code check: an invoice issued
// `ok-code-later` stays awaiting-code through a run.
const noCodeDeps: WorkerDeps = {
  ...deps,
  provider: (id) =>
    id === 'fake'
      ? {
          id: 'fake',
          issue: (req, ctx) => fake.issue(req, ctx),
          lookup: (ref, ctx) => fake.lookup(ref, ctx),
        }
      : null,
};

const who = { agentId: 'einvoice-agent', reason: 'synthetic sale' };
const owner = {
  approverId: 'human-1',
  approverKind: 'human',
  reason: 'try again',
};
let seq = 0;
const k = (l: string) => `einvadj-${l}-${++seq}`;
const run = async (
  tool: string,
  input: Record<string, unknown>
): Promise<Any> => (await invokeAgentTool(fyo, tool, input)).result;

async function post(name: string, action: 'submit' | 'cancel' = 'submit') {
  const req = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName: 'SalesInvoice',
    name,
    ...(action === 'cancel' ? { action } : {}),
  });
  const out = await handleApprovalsRequest(
    {
      method: 'POST',
      id: req.approval.id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  return run(action === 'cancel' ? 'cancel_document' : 'submit_document', {
    idempotencyKey: k('s'),
    ...who,
    schemaName: 'SalesInvoice',
    name,
  });
}

const PARTY = 'Công ty TNHH Khách Điều Chỉnh Mẫu';
const ITEM = 'Dịch vụ điều chỉnh mẫu';

/** A posted sales invoice: 2 × 1,000,000 at VAT 10%. */
async function invoice(date: string): Promise<string> {
  const d = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si'),
    ...who,
    party: PARTY,
    date,
    items: [{ item: ITEM, quantity: 2, rate: '1000000', tax: 'VAT-10-OUT' }],
  });
  await post(d.name);
  return d.name;
}

/**
 * A posted credit note returning one of the two, as one posted before
 * 6a-core: unsigned, whatever its original's e-invoice says. 6a-core (core
 * r99) signs a credit note's block at its approval and refuses one whose
 * original isn't issued (testEInvoiceAdjustingCore.spec.ts), so this one
 * posts it with e-invoicing briefly off: for an unsigned note, or one whose
 * original is pending or refused. `signedCreditNote` posts a signed one.
 */
async function creditNote(of: string, date: string): Promise<string> {
  const cn = await run('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    idempotencyKey: k('cn'),
    ...who,
    invoiceType: 'SalesInvoice',
    invoice: of,
    date,
    lines: [{ item: ITEM, quantity: 1 }],
  });
  const s = await fyo.doc.getDoc('AccountingSettings', 'AccountingSettings', {
    skipDocumentCache: true,
  });
  await s.setAndSync({ einvoiceProvider: '' } as never);
  try {
    await post(cn.name);
  } finally {
    await s.setAndSync({ einvoiceProvider: 'fake' } as never);
  }
  return cn.name;
}

const row = async (name: string) =>
  (await fyo.db.get(ModelNameEnum.SalesInvoice, name)) as Any;

/**
 * A posted credit note returning one of the two, its adjusting block signed
 * by 6a-core at its approval (contract-114-6a §2, C2): e-invoicing on, the
 * original's e-invoice issued. Throws unless the stored block is the core's
 * `adjusting` one naming the original as issued.
 */
async function signedCreditNote(of: string, date: string): Promise<string> {
  const cn = await run('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    idempotencyKey: k('cn'),
    ...who,
    invoiceType: 'SalesInvoice',
    invoice: of,
    date,
    lines: [{ item: ITEM, quantity: 1 }],
  });
  await post(cn.name);
  const stored = JSON.parse(String((await row(cn.name)).einvoiceSnapshot));
  const rec = (await issueOf(fyo, of))!;
  if (
    stored?.kind !== 'adjusting' ||
    stored.original?.invoice !== of ||
    stored.original?.number !== rec.number ||
    stored.original?.date !== storedCalendarDate((await row(of)).date)
  ) {
    throw new Error(`${cn.name}: no adjusting block signed by the core`);
  }
  return cn.name;
}

const status = (input: Record<string, unknown> = {}) =>
  run('get_einvoice_status', input);
const storedRequest = async (cn: string): Promise<IssueRequest> =>
  JSON.parse(
    String(
      (
        (await fyo.db.get(
          ModelNameEnum.EInvoiceIssue,
          `EINV-${cn}-adjusting`
        )) as Any
      ).request
    )
  ) as IssueRequest;
const instance = () =>
  String((fyo.singles.SystemSettings as Any)?.instanceId ?? 'unknown');
const sendsOf = (ref: string) => fake.sends.filter((r) => r === ref).length;
const issuedOf = (ref: string) =>
  fake.issued.filter((i) => i.clientRef === ref).length;
const sweepAndRun = async () => {
  const queued = await sweep(fyo);
  await runWorker(fyo, deps);
  return queued;
};

const n: Record<string, string> = {};

test('setup: a customer, a service; e-invoicing on from 2026-06-01', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await run('create_party', {
    idempotencyKey: k('p'),
    ...who,
    name: PARTY,
    role: 'Customer',
  });
  const party = await fyo.doc.getDoc('Party', PARTY);
  await party.setAndSync({
    defaultAccount: (await getAccountByCode(fyo, '131'))!.name,
    taxId: '0312345679',
  });
  await run('create_item', {
    idempotencyKey: k('i'),
    ...who,
    name: ITEM,
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
    tax: null,
    rate: '1000000',
  });
  const s = await fyo.doc.getDoc('AccountingSettings', 'AccountingSettings', {
    skipDocumentCache: true,
  });
  await s.setAndSync({
    taxId: '0109999999',
    einvoiceProvider: 'fake',
    einvoiceTemplate: '1',
    einvoiceSeries: '1C26TAD',
    einvoiceFrom: '2026-06-01',
  } as never);
  t.pass('ready');
});

test('a credit note its approval signed no adjusting block for: never queued; not-signed (before 6a)', async (t) => {
  n.z = await invoice('2026-06-02');
  n.a = await invoice('2026-06-02');
  await sweepAndRun();
  n.a0 = await creditNote(n.z, '2026-06-03');
  const queued = await sweep(fyo);
  const s = await status({ invoice: n.a0 });
  t.deepEqual(
    [
      (await issueOf(fyo, n.z))?.status,
      queued,
      await issueOf(fyo, n.a0),
      [s.kind, s.adjusts, s.state, s.reason],
      /before Pacioli issued adjusting e-invoices/.test(s.reasonText),
    ],
    ['issued', [], null, ['adjusting', n.z, 'not-issued', 'not-signed'], true],
    'the original issued; its unsigned credit note: no record, not-signed with its own words'
  );
});

test('signed by the core at approval: one record per credit note; two notes, two records, two clientRefs; the unsigned one never', async (t) => {
  n.a1 = await signedCreditNote(n.a, '2026-06-03');
  n.a2 = await signedCreditNote(n.a, '2026-06-04');
  // Under the core, the original's record says another number: the request
  // still names the e-invoice its credit notes' approvals signed.
  const recA = (await issueOf(fyo, n.a))!;
  n.aNumber = recA.number!;
  await fyo.db.update(ModelNameEnum.EInvoiceIssue, {
    name: recA.name,
    number: '9999999',
  });
  const queued = await sweep(fyo);
  await fyo.db.update(ModelNameEnum.EInvoiceIssue, {
    name: recA.name,
    number: n.aNumber,
  });
  const recs = await listIssues(fyo, { kind: 'adjusting' });
  t.deepEqual(
    [
      queued,
      recs.map((r) => [r.name, r.invoice, r.kind, r.adjusts, r.status]),
      recs.map((r) => r.clientRef),
      await sweep(fyo),
    ],
    [
      [n.a1, n.a2],
      [
        [`EINV-${n.a1}-adjusting`, n.a1, 'adjusting', n.a, 'queued'],
        [`EINV-${n.a2}-adjusting`, n.a2, 'adjusting', n.a, 'queued'],
      ],
      [
        clientRefOf(instance(), n.a1, 'adjusting'),
        clientRefOf(instance(), n.a2, 'adjusting'),
      ],
      [],
    ],
    'two adjusting records, each its own clientRef; swept again: nothing new'
  );
  t.notEqual(
    recs[0].clientRef,
    recs[1].clientRef,
    'two credit notes: two clientRefs'
  );
});

test('the request: kind, the signed original, a decrease (negative amounts)', async (t) => {
  const req = await storedRequest(n.a1);
  const recA = (await issueOf(fyo, n.a))!;
  t.deepEqual(
    [
      [req.kind, req.invoice, req.adjustment, req.issueDate],
      req.original,
      req.lines.map((l) => [l.quantity, l.amount, l.vatRate]),
      req.vat,
      req.totals,
      [req.template, req.series],
    ],
    [
      ['adjusting', n.a1, 'decrease', '2026-06-03'],
      {
        invoice: n.a,
        template: '1',
        series: recA.series,
        number: n.aNumber,
        date: '2026-06-02',
        authorityCode: recA.authorityCode,
      },
      [[-1, '-1000000.00', 10]],
      [{ rate: 10, amount: '-100000.00' }],
      { beforeVat: '-1000000.00', vat: '-100000.00', total: '-1100000.00' },
      // core r113: the series with the credit note's year (2026).
      ['1', 'C26TAD'],
    ],
    'adjusting, its original as signed (not the number written under the core), every amount negative'
  );
});

test('the worker: ok; the fake holds each original; once each; the original lists its adjustments', async (t) => {
  await runWorker(fyo, deps);
  const [r1, r2] = [(await issueOf(fyo, n.a1))!, (await issueOf(fyo, n.a2))!];
  const a = await status({ invoice: n.a });
  const one = await status({ invoice: n.a1 });
  t.deepEqual(
    [
      [r1.status, r2.status],
      fake
        .adjustingOf()
        .map((i) => [i.request.invoice, i.request.original?.number]),
      [sendsOf(r1.clientRef), sendsOf(r2.clientRef)],
    ],
    [
      ['issued', 'issued'],
      [
        [n.a1, n.aNumber],
        [n.a2, n.aNumber],
      ],
      [1, 1],
    ],
    'both issued, each naming the original; one send each'
  );
  t.deepEqual(
    [
      a.adjustments,
      [one.kind, one.adjusts, one.state, one.issue.kind, one.issue.adjusts],
    ],
    [
      [
        {
          creditNote: n.a1,
          date: '2026-06-03',
          state: 'issued',
          series: r1.series,
          number: r1.number,
          total: one.grandTotal,
        },
        {
          creditNote: n.a2,
          date: '2026-06-04',
          state: 'issued',
          series: r2.series,
          number: r2.number,
          total: (await status({ invoice: n.a2 })).grandTotal,
        },
      ],
      ['adjusting', n.a, 'issued', 'adjusting', n.a],
    ],
    'the original’s adjustments; the credit note’s row: kind, adjusts'
  );
});

test('the order: originals first; an adjusting record waits while its original awaits the code', async (t) => {
  n.c = await invoice('2026-06-05');
  await sweepAndRun();
  n.c1 = await signedCreditNote(n.c, '2026-06-06');
  // 6a-core refuses a credit note whose original awaits the code, so the
  // worker's wait is reached only by the original's record moving under the
  // core after the credit note was signed: the guard stays pinned.
  const recC = (await issueOf(fyo, n.c))!;
  await fyo.db.update(ModelNameEnum.EInvoiceIssue, {
    name: recC.name,
    status: 'awaiting-code',
  });
  // A later original, posted after the credit note was signed.
  n.e = await invoice('2026-06-08');
  const queued = await sweep(fyo);
  await runWorker(fyo, noCodeDeps);
  const ref = clientRefOf(instance(), n.c1, 'adjusting');
  const waiting = await status({ invoice: n.c1 });
  const mid = [
    (await issueOf(fyo, n.c))!.status,
    (await issueOf(fyo, n.e))!.status,
    [waiting.state, waiting.waitingFor],
    sendsOf(ref),
  ];
  await runWorker(fyo, deps);
  t.deepEqual(
    [
      queued,
      mid,
      [
        (await issueOf(fyo, n.c))!.status,
        (await issueOf(fyo, n.c1))!.status,
        sendsOf(ref),
        (await status({ invoice: n.c1 })).waitingFor,
      ],
    ],
    [
      [n.e, n.c1],
      ['awaiting-code', 'issued', ['queued', n.c], 0],
      ['issued', 'issued', 1, null],
    ],
    'swept: the original first though dated later; the credit note waits, unsent, until its original has the code'
  );
});

test('the fake’s scripts for an adjusting one: refused; timeout found on the retry, never twice', async (t) => {
  n.f = await invoice('2026-06-10');
  await sweepAndRun();
  n.f1 = await signedCreditNote(n.f, '2026-06-11');
  fake.script('refused:ADJ_TEST:the provider refused this adjustment');
  await sweepAndRun();
  const refused = (await issueOf(fyo, n.f1))!;
  n.f2 = await signedCreditNote(n.f, '2026-06-12');
  fake.script('timeout-after');
  await sweepAndRun();
  const lost = (await issueOf(fyo, n.f2))!;
  const retried = await retryIssue(fyo, n.f2, owner);
  await runWorker(fyo, deps);
  const found = (await issueOf(fyo, n.f2))!;
  t.deepEqual(
    [
      [refused.status, refused.errorCode],
      [lost.status, retried.status, found.status],
      [sendsOf(found.clientRef), issuedOf(found.clientRef)],
      found.events.map((e) => e.event),
    ],
    [
      ['refused', 'ADJ_TEST'],
      ['unknown', 'queued', 'issued'],
      [1, 1],
      [
        'queued',
        'looking-up',
        'sending',
        'unknown',
        'retry',
        'looking-up',
        'issued',
      ],
    ],
    'refused: the provider’s code; the lost reply: looked up on the retry, found, one send, one e-invoice'
  );
});

test('the fake refuses an adjusting request with no original, not a decrease, or an original it never issued', async (t) => {
  const base = await storedRequest(n.a1);
  const ctx = { credentials: CREDS, environment: 'sandbox' as const };
  const try1 = async (req: IssueRequest) => {
    const o = await fake.issue({ ...req, clientRef: k('ref') }, ctx);
    return o.status === 'refused' ? o.code : o.status;
  };
  const { original, ...noOriginal } = base;
  t.deepEqual(
    [
      await try1(noOriginal as IssueRequest),
      await try1({
        ...base,
        totals: { ...base.totals, total: '1100000.00' },
      }),
      await try1({ ...base, original: { ...original!, number: '0000999' } }),
    ],
    ['ADJUSTING_NO_ORIGINAL', 'ADJUSTING_NOT_DECREASE', 'ORIGINAL_NOT_FOUND'],
    'each refused, nothing issued'
  );
});

test('the retry guard: an original with a posted credit note isn’t retried; once it is cancelled, it is', async (t) => {
  fake.script('refused:BUYER_TAXCODE');
  n.g = await invoice('2026-06-13');
  await sweepAndRun();
  // Before 6a-core: a credit note posted while its original was refused.
  n.g1 = await creditNote(n.g, '2026-06-14');
  const cn = await status({ invoice: n.g1 });
  const refused = await retryIssue(fyo, n.g, owner).then(
    () => null,
    (e: RetryRefused) => [e.code, e.message]
  );
  const still = (await issueOf(fyo, n.g))!.status;
  await post(n.g1, 'cancel');
  const retried = await retryIssue(fyo, n.g, owner);
  await runWorker(fyo, deps);
  t.deepEqual(
    [
      [cn.state, cn.reason, !!cn.reasonText],
      refused,
      still,
      [retried.status, (await issueOf(fyo, n.g))!.status],
    ],
    [
      ['not-issued', 'original-refused', true],
      [
        'CONFLICT',
        `${n.g} has a posted credit note (${n.g1}) made while its e-invoice was refused; retrying would issue the full amount next to it. Cancel the credit note first, then retry. Nothing was queued.`,
      ],
      'refused',
      ['queued', 'issued'],
    ],
    'CONFLICT naming the credit note, nothing queued; after it is cancelled the retry goes'
  );
});

test('a credit note’s reasons: original-not-issued-here, original-pending', async (t) => {
  // Its original dated before einvoiceFrom: Pacioli never issued it.
  n.h = await invoice('2026-05-20');
  n.h1 = await creditNote(n.h, '2026-06-15');
  // Its original posted, not swept yet.
  n.i = await invoice('2026-06-15');
  n.i1 = await creditNote(n.i, '2026-06-16');
  const rows = [
    await status({ invoice: n.h1 }),
    await status({ invoice: n.i1 }),
  ];
  const listed = (await status({ state: 'not-issued' })).invoices.map(
    (e: Any) => [e.invoice, e.reason]
  );
  const queued = await sweep(fyo);
  t.deepEqual(
    [
      rows.map((r: Any) => [r.kind, r.adjusts, r.state, r.reason]),
      rows.map((r: Any) => !!r.reasonText),
      listed.filter((e: string[]) => [n.h1, n.i1].includes(e[0])),
      queued,
    ],
    [
      [
        ['adjusting', n.h, 'not-issued', 'original-not-issued-here'],
        ['adjusting', n.i, 'not-issued', 'original-pending'],
      ],
      [true, true],
      [
        [n.h1, 'original-not-issued-here'],
        [n.i1, 'original-pending'],
      ],
      [n.i],
    ],
    'each says why; listed as not-issued; the sweep queues the original only'
  );
  await runWorker(fyo, deps);
});

test('r139 (verifier-2 r99 S3 1): original-pending while queued, sending or awaiting-code; a cancelled credit note leaves adjustments', async (t) => {
  n.j = await invoice('2026-06-17');
  await sweep(fyo);
  n.j1 = await creditNote(n.j, '2026-06-18');
  const recJ = (await issueOf(fyo, n.j))!;
  const reason = async () => (await status({ invoice: n.j1 })).reason;
  const queued = [recJ.status, await reason()];
  // Under the core: a send in flight (no worker runs here).
  await fyo.db.update(ModelNameEnum.EInvoiceIssue, {
    name: recJ.name,
    status: 'sending',
  });
  const sending = [(await issueOf(fyo, n.j))!.status, await reason()];
  await fyo.db.update(ModelNameEnum.EInvoiceIssue, {
    name: recJ.name,
    status: 'queued',
  });
  fake.script('ok-code-later');
  await runWorker(fyo, noCodeDeps);
  const awaiting = [(await issueOf(fyo, n.j))!.status, await reason()];
  const sweptMeanwhile = await sweep(fyo);
  await runWorker(fyo, deps);
  const issued = [(await issueOf(fyo, n.j))!.status, await reason()];
  t.deepEqual(
    [queued, sending, awaiting, sweptMeanwhile, await issueOf(fyo, n.j1)],
    [
      ['queued', 'original-pending'],
      ['sending', 'original-pending'],
      ['awaiting-code', 'original-pending'],
      [],
      null,
    ],
    'original-pending while its original is queued, sending or awaiting the code; nothing queued for the credit note'
  );
  t.deepEqual(
    issued,
    ['issued', 'not-signed'],
    'once the original is issued: not-signed (posted before 6a)'
  );
  const before = (await status({ invoice: n.j })).adjustments.map((a: Any) => [
    a.creditNote,
    a.state,
  ]);
  await post(n.j1, 'cancel');
  const after = await status({ invoice: n.j });
  const listed = (await status()).invoices.find((e: Any) => e.invoice === n.j);
  const cn = await status({ invoice: n.j1 });
  t.deepEqual(
    [
      before,
      after.adjustments,
      listed.adjustments,
      [cn.state, cn.reason, cn.invoiceCancelled],
    ],
    [[[n.j1, 'not-issued']], [], [], ['not-issued', 'cancelled', true]],
    'posted: in adjustments; cancelled: gone from adjustments (one invoice and the list), its own row cancelled'
  );
});

test('no credential in any record, request or answer', async (t) => {
  const raw = await fyo.db.getAllRaw(ModelNameEnum.EInvoiceIssue, {
    fields: ['*'],
  });
  const text = JSON.stringify([
    raw,
    await status(),
    await status({ invoice: n.a }),
    await status({ invoice: n.a1 }),
  ]);
  t.deepEqual(
    [text.includes(CREDS.password), text.includes(CREDS.username)],
    [false, false],
    'neither the password nor the username'
  );
});

closeTestFyo(fyo, __filename);
