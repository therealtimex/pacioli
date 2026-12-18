/**
 * Issue 231 part 2, the screens' server side, over HTTP: a person attaches
 * and removes the source files of a draft they made in the UI.
 * - POST /api/ui/drafts/source-attach runs attach_source, and
 *   POST /api/ui/drafts/source-detach runs detach_source, as
 *   "human:<name>";
 * - only on a draft the same person drafted in the UI. Another person's
 *   draft, an agent's, or one whose drafter isn't known is FORBIDDEN
 *   (NOT_YOUR_DRAFT). The agent token can't call either route;
 * - the tool's own refusals come through as they are;
 * - a file over the general 1 MB body limit still goes up, as on the
 *   agent's route (10 MB).
 * Synthetic company and figures (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import { RunningServer, startServer } from 'server/app';
import { getFyo } from 'server/core';
import { sourcesDir } from '../../agent-tools/sources/store';
import test from 'tape';

const APPROVER_TOKEN = 'sources-231-approver-token-0123456789';
const AGENT_TOKEN = 'sources-231-agent-token-0123456789abcdef';
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-231s-'));
const dbPath = path.join(tmpDir, 'vn.books.db');
let server: RunningServer | undefined;
let seq = 0;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function http(
  method: string,
  route: string,
  token: string,
  body?: Record<string, unknown>
) {
  const res = await fetch(`${server!.url}${route}`, {
    method,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: (await res.json()) as Any };
}

async function ok(tool: string, input: Record<string, unknown>) {
  const res = await http('POST', `/api/agent-tools/${tool}`, AGENT_TOKEN, {
    idempotencyKey: `sources-231-${++seq}`,
    agentId: 'books-agent',
    reason: 'issue 231 part 2 test',
    ...input,
  });
  if (!res.body.success)
    throw new Error(
      `${tool}: ${res.status} ${String(res.body.code)} ${String(
        res.body.error
      )}`
    );
  return res.body.result as Any;
}

async function pdfBytes(text: string): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.addPage([200, 200]).drawText(text);
  return Buffer.from(await pdf.save());
}
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
);

const LINES = (amount: string) => [
  { account: '6422', debit: amount },
  { account: '4111', credit: amount },
];

const attach = (
  schemaName: string,
  name: string,
  draftedBy: string,
  fileName: string,
  bytes: Buffer,
  mediaType: string,
  key = `ui-attach-231-${++seq}`,
  token = APPROVER_TOKEN
) =>
  http('POST', '/api/ui/drafts/source-attach', token, {
    idempotencyKey: key,
    draftedBy,
    schemaName,
    name,
    fileName,
    mediaType,
    contentBase64: bytes.toString('base64'),
  });

const detach = (
  schemaName: string,
  name: string,
  draftedBy: string,
  fileName: string
) =>
  http('POST', '/api/ui/drafts/source-detach', APPROVER_TOKEN, {
    idempotencyKey: `ui-detach-231-${++seq}`,
    draftedBy,
    schemaName,
    name,
    fileName,
  });

const putBack = (
  name: string,
  draftedBy: string,
  fileName: string,
  bytes: Buffer
) =>
  http('POST', '/api/ui/drafts/source-put-back', APPROVER_TOKEN, {
    idempotencyKey: `ui-put-back-231-${++seq}`,
    draftedBy,
    schemaName: 'JournalEntry',
    name,
    fileName,
    contentBase64: bytes.toString('base64'),
  });

async function filesOf(schemaName: string, name: string) {
  const res = await http(
    'GET',
    `/api/view/document/${schemaName}/${encodeURIComponent(name)}`,
    APPROVER_TOKEN
  );
  return ((res.body.document?.sources ?? []) as Any[]).map((s) => s.fileName);
}

const refusal = (res: { status: number; body: Any }) => [
  res.status,
  res.body.code,
  res.body.details?.reason ?? null,
];

const leaf = async (code: string) =>
  (
    (await getFyo().db.getAllRaw('Account', {
      fields: ['name'],
      filters: { name: ['like', `${code}%`], isGroup: false },
      limit: 1,
    })) as { name: string }[]
  )[0].name;

let mine = '';
let invoice = '';
let pdf = Buffer.alloc(0);

test('setup: a Vietnam company; a journal entry and a purchase invoice drafted in the UI by Lan', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  server = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Công ty Mẫu 231', country: 'Vietnam' },
  });
  pdf = await pdfBytes('Bang tinh phan bo 231');
  const je = await http(
    'POST',
    '/api/ui/drafts/journal-entry',
    APPROVER_TOKEN,
    {
      idempotencyKey: `ui-je-231-${++seq}`,
      draftedBy: 'Lan Nguyen',
      date: '2026-06-30',
      userRemark: 'Phân bổ chi phí trả trước',
      lines: LINES('1250000'),
    }
  );
  mine = String(je.body.draft?.name ?? '');
  await ok('create_party', { name: 'Nhà cung cấp 231', role: 'Supplier' });
  await ok('create_item', {
    name: 'Dịch vụ 231',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: await leaf('5113'),
    expenseAccount: await leaf('6422'),
    tax: null,
    rate: '100000',
  });
  const pi = await http(
    'POST',
    '/api/ui/drafts/purchase-invoice',
    APPROVER_TOKEN,
    {
      idempotencyKey: `ui-pi-231-${++seq}`,
      draftedBy: 'Lan Nguyen',
      party: 'Nhà cung cấp 231',
      date: '2026-06-30',
      items: [{ item: 'Dịch vụ 231', quantity: 1, rate: '100000', tax: null }],
    }
  );
  invoice = String(pi.body.draft?.name ?? '');
  t.ok(
    mine && invoice,
    `${mine}, ${invoice} ${JSON.stringify(pi.body).slice(0, 200)}`
  );
});

test('its drafter attaches files to a draft entry and a draft invoice', async (t) => {
  const res = await attach(
    'JournalEntry',
    mine,
    'lan  NGUYEN',
    'phan-bo.pdf',
    pdf,
    'application/pdf'
  );
  t.deepEqual(
    [res.status, res.body.result?.changed, res.body.draftedBy],
    [200, true, 'lan  NGUYEN'],
    'the same person (any case, spaces collapsed)'
  );
  t.deepEqual(
    await filesOf('JournalEntry', mine),
    ['phan-bo.pdf'],
    'listed on the entry'
  );
  const png = await attach(
    'PurchaseInvoice',
    invoice,
    'Lan Nguyen',
    'hoa-don.png',
    PNG,
    'image/png'
  );
  t.equal(png.status, 200, 'an invoice too');
  t.deepEqual(
    await filesOf('PurchaseInvoice', invoice),
    ['hoa-don.png'],
    'listed on the invoice'
  );

  const first = await attach(
    'JournalEntry',
    mine,
    'Lan Nguyen',
    'anh.png',
    PNG,
    'image/png'
  );
  const again = await attach(
    'JournalEntry',
    mine,
    'Lan Nguyen',
    'anh-lai.png',
    PNG,
    'image/png'
  );
  t.deepEqual(
    [
      first.status,
      again.status,
      again.body.result?.alreadyAttached,
      again.body.result?.file?.fileName,
    ],
    [200, 200, true, 'anh.png'],
    'the same bytes again, under any name: already attached, as the first'
  );
});

test('Product/UX S2-3: a name the draft has never replaces its file: the first free one is taken', async (t) => {
  const other = await pdfBytes('Mot ban khac');
  const res = await attach(
    'JournalEntry',
    mine,
    'Lan Nguyen',
    'phan-bo.pdf',
    other,
    'application/pdf'
  );
  t.deepEqual(
    [res.status, res.body.result?.renamedFrom, res.body.result?.file?.fileName],
    [200, 'phan-bo.pdf', 'phan-bo (2).pdf'],
    'scan.pdf twice: the second is "scan (2).pdf"'
  );
  // verifier v36: the tool trims the name, so spaces or a tab around it
  // are the same name: still the next free one, never a replacement.
  const third = await attach(
    'JournalEntry',
    mine,
    'Lan Nguyen',
    ' phan-bo.pdf ',
    await pdfBytes('Ban thu ba'),
    'application/pdf'
  );
  t.deepEqual(
    [third.body.result?.renamedFrom, third.body.result?.file?.fileName],
    [' phan-bo.pdf ', 'phan-bo (3).pdf'],
    'then "(3)", even sent as " phan-bo.pdf "'
  );
  const fourth = await attach(
    'JournalEntry',
    mine,
    'Lan Nguyen',
    'phan-bo.pdf\t',
    await pdfBytes('Ban thu tu'),
    'application/pdf'
  );
  t.equal(
    fourth.body.result?.file?.fileName,
    'phan-bo (4).pdf',
    'and "(4)" for a tab after it'
  );
  t.deepEqual(
    (await filesOf('JournalEntry', mine)).sort(),
    [
      'anh.png',
      'phan-bo (2).pdf',
      'phan-bo (3).pdf',
      'phan-bo (4).pdf',
      'phan-bo.pdf',
    ],
    'all kept'
  );
  await detach('JournalEntry', mine, 'Lan Nguyen', 'phan-bo (3).pdf');
  await detach('JournalEntry', mine, 'Lan Nguyen', 'phan-bo (4).pdf');
});

test('a file over the general 1 MB body limit goes up, as on the agent route', async (t) => {
  const big = Buffer.concat([pdf, Buffer.alloc(1_500_000, 0x20)]);
  const res = await attach(
    'JournalEntry',
    mine,
    'Lan Nguyen',
    'lon.pdf',
    big,
    'application/pdf'
  );
  t.deepEqual(
    [res.status, res.body.code ?? null],
    [200, null],
    `${big.length} bytes`
  );
});

test("nobody else's draft: another person's, an agent's, one whose drafter isn't known", async (t) => {
  const other = await attach(
    'JournalEntry',
    mine,
    'Minh Tran',
    'x.pdf',
    pdf,
    'application/pdf'
  );
  t.deepEqual(
    refusal(other),
    [403, 'FORBIDDEN', 'NOT_YOUR_DRAFT'],
    "another person's"
  );
  t.equal(other.body.details?.draftedBy, 'human:Lan Nguyen', 'named');
  const otherRemove = await detach(
    'JournalEntry',
    mine,
    'Minh Tran',
    'phan-bo.pdf'
  );
  t.deepEqual(
    refusal(otherRemove),
    [403, 'FORBIDDEN', 'NOT_YOUR_DRAFT'],
    'nor removes one'
  );

  const agents = await ok('create_draft_journal_entry', {
    date: '2026-06-30',
    userRemark: 'Bút toán của agent',
    lines: LINES('500000'),
  });
  const agent = await attach(
    'JournalEntry',
    String(agents.name),
    'Lan Nguyen',
    'x.pdf',
    pdf,
    'application/pdf'
  );
  t.deepEqual(
    refusal(agent),
    [403, 'FORBIDDEN', 'NOT_YOUR_DRAFT'],
    "an agent's draft"
  );
  t.equal(agent.body.details?.draftedBy, 'books-agent', 'the agent named');

  const fyo = getFyo();
  const doc = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: '2026-06-30',
    userRemark: 'Không rõ người lập',
  }) as Any;
  await doc.append('accounts', {
    account: await leaf('6422'),
    debit: fyo.pesa(1000),
    credit: fyo.pesa(0),
  });
  await doc.append('accounts', {
    account: await leaf('4111'),
    debit: fyo.pesa(0),
    credit: fyo.pesa(1000),
  });
  await doc.sync();
  const unknown = await attach(
    'JournalEntry',
    String(doc.name),
    'Lan Nguyen',
    'x.pdf',
    pdf,
    'application/pdf'
  );
  t.deepEqual(
    [...refusal(unknown), unknown.body.details?.draftedBy],
    [403, 'FORBIDDEN', 'NOT_YOUR_DRAFT', null],
    'a drafter not known'
  );
  t.deepEqual(
    await filesOf('JournalEntry', String(doc.name)),
    [],
    'nothing attached'
  );

  const bad = await attach(
    'Item',
    'Dịch vụ 231',
    'Lan Nguyen',
    'x.pdf',
    pdf,
    'application/pdf'
  );
  t.deepEqual(
    [bad.status, bad.body.code, (bad.body.details?.issues ?? [])[0]?.field],
    [400, 'VALIDATION_ERROR', 'schemaName'],
    'another type: refused at schemaName'
  );
  const token = await attach(
    'JournalEntry',
    mine,
    'Lan Nguyen',
    'x.pdf',
    pdf,
    'application/pdf',
    `ui-attach-231-${++seq}`,
    AGENT_TOKEN
  );
  t.equal(token.status, 403, 'the agent token: refused');
});

test("the tool's refusals come through as they are", async (t) => {
  const html = await attach(
    'JournalEntry',
    mine,
    'Lan Nguyen',
    'trang.html',
    Buffer.from('<html></html>'),
    'text/html'
  );
  t.deepEqual(
    [html.status, html.body.details?.sourceCode],
    [400, 'TYPE_REFUSED'],
    'HTML'
  );
  const lie = await attach(
    'JournalEntry',
    mine,
    'Lan Nguyen',
    'gia.pdf',
    Buffer.concat([PNG, Buffer.from([0])]),
    'application/pdf'
  );
  t.deepEqual(
    [lie.status, lie.body.details?.sourceCode],
    [400, 'TYPE_MISMATCH'],
    'a PNG called PDF'
  );
  const unknown = await detach(
    'JournalEntry',
    mine,
    'Lan Nguyen',
    'khong-co.pdf'
  );
  t.deepEqual(
    [unknown.status, unknown.body.code],
    [404, 'NOT_FOUND'],
    'removing a file it has not'
  );
});

test('Product/UX (d): its drafter puts a missing file back, only the same bytes', async (t) => {
  const fyo = getFyo();
  const listed = async () =>
    ((
      await http(
        'GET',
        `/api/view/sources/JournalEntry/${encodeURIComponent(mine)}`,
        APPROVER_TOKEN
      )
    ).body.sources ?? []) as Any[];
  const row = (await listed()).find((f) => f.fileName === 'phan-bo.pdf');
  const stored = path.join(sourcesDir(fyo), String(row.sha256));
  const aside = path.join(tmpDir, 'aside.pdf');
  fs.renameSync(stored, aside);
  t.equal(
    (await listed()).find((f) => f.fileName === 'phan-bo.pdf')?.missing,
    true,
    'missing'
  );

  const wrong = await putBack(
    mine,
    'Lan Nguyen',
    'phan-bo.pdf',
    await pdfBytes('Khong phai')
  );
  t.deepEqual(
    [wrong.status, wrong.body.details?.reason, wrong.body.details?.sha256],
    [400, 'NOT_THE_SAME_FILE', row.sha256],
    'other bytes: not the same file'
  );
  t.notOk(fs.existsSync(stored), 'nothing stored');
  const other = await putBack(mine, 'Minh Tran', 'phan-bo.pdf', pdf);
  t.deepEqual(
    refusal(other),
    [403, 'FORBIDDEN', 'NOT_YOUR_DRAFT'],
    "another person's draft"
  );
  const unknown = await putBack(mine, 'Lan Nguyen', 'khong-co.pdf', pdf);
  t.deepEqual(
    [unknown.status, unknown.body.code],
    [404, 'NOT_FOUND'],
    'a name the draft has not'
  );

  const back = await putBack(mine, 'Lan Nguyen', 'phan-bo.pdf', pdf);
  t.deepEqual(
    [back.status, back.body.result?.putBack, back.body.result?.changed],
    [200, true, false],
    'the same bytes: put back, nothing signed changed'
  );
  t.ok(fs.existsSync(stored), 'stored again');
  t.equal(
    (await listed()).find((f) => f.fileName === 'phan-bo.pdf')?.missing,
    undefined,
    'no longer missing'
  );

  fs.renameSync(stored, aside);
  const again = await attach(
    'JournalEntry',
    mine,
    'Lan Nguyen',
    'tai-lai.pdf',
    pdf,
    'application/pdf'
  );
  t.deepEqual(
    [
      again.status,
      again.body.result?.putBack,
      again.body.result?.file?.fileName,
    ],
    [200, true, 'phan-bo.pdf'],
    'attaching the same bytes puts it back under its own name'
  );
  t.ok(fs.existsSync(stored), 'stored again');
});

test('its drafter removes a file', async (t) => {
  const res = await detach('JournalEntry', mine, 'Lan Nguyen', 'anh.png');
  t.deepEqual(
    [res.status, res.body.result?.removed],
    [200, 'anh.png'],
    'removed'
  );
  t.deepEqual(
    (await filesOf('JournalEntry', mine)).sort(),
    ['lon.pdf', 'phan-bo (2).pdf', 'phan-bo.pdf'],
    'the others stay'
  );
});

test("lead's L-2: Frappe's old attachment field reaches no screen: the document, print and approval views (a journal entry has no print)", async (t) => {
  const MARK = 'L2-MARK-231';
  const fyo = getFyo();
  for (const [schemaName, name] of [
    ['JournalEntry', mine],
    ['PurchaseInvoice', invoice],
  ])
    await fyo.db.update(schemaName, {
      name,
      attachment: {
        name: `${MARK}.pdf`,
        type: 'application/pdf',
        data: `data:application/pdf;base64,${MARK}`,
      },
    });
  const stored = (await fyo.db.getAllRaw('JournalEntry', {
    fields: ['attachment'],
    filters: { name: mine },
  })) as { attachment?: string }[];
  t.ok(String(stored[0]?.attachment).includes(MARK), 'the field holds a value');

  const req = await ok('request_approval', {
    schemaName: 'JournalEntry',
    name: mine,
  });
  const reads: [string, string][] = [
    [
      'the entry',
      `/api/view/document/JournalEntry/${encodeURIComponent(mine)}`,
    ],
    [
      'the invoice',
      `/api/view/document/PurchaseInvoice/${encodeURIComponent(invoice)}`,
    ],
    [
      'its print',
      `/api/view/print/PurchaseInvoice/${encodeURIComponent(invoice)}`,
    ],
    ['the approval', `/api/approvals/${String(req.approval.id)}`],
    [
      'the sources',
      `/api/view/sources/JournalEntry/${encodeURIComponent(mine)}`,
    ],
  ];
  for (const [what, route] of reads) {
    const res = await fetch(`${server!.url}${route}`, {
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    });
    const text = await res.text();
    t.ok(
      res.status === 200 && !text.includes(MARK),
      `${what}: ${res.status}, not shown`
    );
  }
});

test('Product/UX S2-1: after a file change the request is stale, and its drafter asks again; the new one signs the file', async (t) => {
  const draft = await http(
    'POST',
    '/api/ui/drafts/journal-entry',
    APPROVER_TOKEN,
    {
      idempotencyKey: `ui-je-231-ask-${++seq}`,
      draftedBy: 'Lan Nguyen',
      date: '2026-06-30',
      userRemark: 'Chi phí có chứng từ',
      lines: LINES('300000'),
    }
  );
  const name = String(draft.body.draft?.name ?? '');
  const ask = () =>
    http('POST', '/api/approvals/request', APPROVER_TOKEN, {
      draftedBy: 'Lan Nguyen',
      reason: 'Drafted in the approval UI by Lan Nguyen',
      schemaName: 'JournalEntry',
      name,
    });
  const first = await ask();
  const firstId = String(first.body.approval?.id ?? '');
  t.ok(firstId, `asked: ${first.status}`);
  const added = await attach(
    'JournalEntry',
    name,
    'Lan Nguyen',
    'chung-tu.pdf',
    await pdfBytes('Chung tu 231'),
    'application/pdf'
  );
  t.equal(added.status, 200, 'a file attached');
  const view = await http(
    'GET',
    `/api/view/document/JournalEntry/${encodeURIComponent(name)}`,
    APPROVER_TOKEN
  );
  const before = (view.body.approvals as Any[]).find((a) => a.id === firstId);
  t.equal(before?.effectiveStatus, 'stale', 'the request is stale');
  const second = await ask();
  const secondId = String(second.body.approval?.id ?? '');
  t.ok(
    second.status < 300 && secondId && secondId !== firstId,
    `asked again: ${second.status} ${secondId}`
  );
  const got = await http('GET', `/api/approvals/${secondId}`, APPROVER_TOKEN);
  const signed = JSON.stringify(
    got.body.approval?.snapshot ?? got.body.approval ?? {}
  );
  t.ok(signed.includes('chung-tu.pdf'), 'the new request signs the file');
});

test('teardown', async (t) => {
  await server?.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  t.pass('closed');
});
