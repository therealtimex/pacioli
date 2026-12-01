/**
 * Lead r49 (NFC): text sent to the tools is composed (NFC) and trimmed at
 * the input boundary (StringSpec; the till routes' bodies), so a name typed
 * decomposed (NFD), as macOS and some keyboards send Vietnamese, is stored
 * composed, and a decomposed lookup finds the composed record. File contents
 * whose rows are keyed by their text (bank statement, NKC journal, CSV) are
 * kept as sent (`compose: false`); the CSV import composes its cells itself.
 *
 * Synthetic VND company (TT133). All names are made up (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { FieldIssue } from '../errors';
import { invokeAgentTool } from '../invoke';
import { composeBody, s } from '../spec';
import { handleTillRequest } from '../till/tillHttp';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const nfd = (text: string) => text.normalize('NFD');
const isNfc = (text: string) => text === text.normalize('NFC');

const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `nfc-${tool}-${++seq}`,
    agentId: 'nfc-agent',
    reason: 'nfc test',
    ...input,
  });

const PARTY = 'Công ty Hữu Hạn Đức Thịnh';
const ITEM = 'Dịch vụ Tư vấn Thuế';
const ACCOUNT = 'Chi phí Điện thoại Ước tính';

test('the spec: strings composed and trimmed; compose: false keeps the text', (t) => {
  const issues: FieldIssue[] = [];
  const sent = `  ${nfd(PARTY)} `;
  t.notOk(isNfc(sent), 'sent decomposed');
  t.equal(s.string().parse(sent, 'name', issues), PARTY, 'composed, trimmed');
  t.equal(
    s.string({ compose: false }).parse(sent, 'content', issues),
    nfd(PARTY),
    'compose: false: trimmed only'
  );
  t.equal(s.column().parse(nfd('Tên khách'), 'c', issues), 'Tên khách');
  t.deepEqual(
    composeBody({
      customer: ` ${nfd(PARTY)}`,
      lines: [{ item: nfd(ITEM) }],
      n: 2,
    }),
    { customer: PARTY, lines: [{ item: ITEM }], n: 2 },
    'a till body: every string composed and trimmed'
  );
  t.deepEqual(issues, [], 'no issues');
  t.end();
});

test('an NFD create_party is stored NFC; NFD lookups find it', async (t) => {
  const made = await write('create_party', {
    name: nfd(PARTY),
    role: 'Customer',
  });
  t.equal(made.name, PARTY, 'the result names it composed');
  t.ok(await fyo.db.exists('Party', PARTY), 'stored composed');
  t.notOk(await fyo.db.exists('Party', nfd(PARTY)), 'not decomposed');
  const again = await write('create_party', {
    name: nfd(PARTY),
    role: 'Customer',
  }).catch((e: Any) => e);
  t.equal(again.code, 'CONFLICT', 'the same name decomposed: CONFLICT');
});

test('an NFD account and item are stored NFC; an invoice by NFD names finds them', async (t) => {
  const parent = accountName('642');
  const acc = await write('create_account', {
    name: nfd(ACCOUNT),
    parentAccount: nfd(parent),
    accountNumber: '642-91',
    isGroup: false,
  });
  t.equal(acc.account?.name ?? acc.name, ACCOUNT, 'account stored composed');
  t.ok(await fyo.db.exists('Account', ACCOUNT), 'in the chart composed');

  await write('create_item', {
    name: nfd(ITEM),
    itemType: 'Service',
    for: 'Sales',
    incomeAccount: nfd(accountName('5113-05')),
    expenseAccount: nfd(ACCOUNT),
    rate: '500000',
    tax: null,
  });
  t.ok(await fyo.db.exists('Item', ITEM), 'item stored composed');
  const item = (await fyo.db.get('Item', ITEM, [
    'incomeAccount',
    'expenseAccount',
  ])) as Any;
  t.deepEqual(
    [item.incomeAccount, item.expenseAccount],
    [accountName('5113-05'), ACCOUNT],
    'its accounts, named decomposed, found'
  );

  const inv = await write('create_draft_sales_invoice', {
    party: nfd(PARTY),
    date: '2026-03-01',
    // master's create_party leaves a TT133 party without an account.
    receivableAccount: nfd(accountName('131')),
    items: [{ item: nfd(ITEM), quantity: 1, rate: '500000', tax: null }],
    terms: `  ${nfd('Thanh toán trong tháng')}  `,
  });
  t.deepEqual(
    [inv.party, inv.items?.[0]?.item],
    [PARTY, ITEM],
    'the invoice names the party and item composed'
  );
  const stored = (await fyo.db.get('SalesInvoice', inv.name, ['terms'])) as Any;
  t.equal(
    stored.terms,
    'Thanh toán trong tháng',
    'free text (terms) composed and trimmed'
  );
});

test('a party stored decomposed before (no migration): create names it; an exact lookup by the composed name misses', async (t) => {
  const OLD = 'Cửa hàng Lưu Trữ Cũ';
  await fyo.doc
    .getNewDoc('Party', {
      name: nfd(OLD),
      role: 'Customer',
      defaultAccount: accountName('131'),
    })
    .sync();
  const err = await write('create_party', {
    name: OLD,
    role: 'Customer',
  }).catch((e: Any) => e);
  t.deepEqual(
    [err.code, err.details?.existing?.name ?? err.details?.name ?? null],
    ['CONFLICT', nfd(OLD)],
    'create_party: CONFLICT naming the stored (decomposed) party'
  );
  const miss = await write('create_draft_sales_invoice', {
    party: nfd(OLD),
    date: '2026-03-02',
    items: [{ item: ITEM, quantity: 1, rate: '500000', tax: null }],
  }).catch((e: Any) => e);
  t.ok(
    miss.code && miss.code !== 'accepted',
    `an invoice for it by name: refused (${String(
      miss.code
    )}): the known gap, no migration`
  );
});

test('the till routes: a sale priced for a customer and item named decomposed', async (t) => {
  const TOKEN = 'test-approver-token-nfc-0123456789';
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const CUSTOMER = 'Khách Quầy Hòa Bình';
  await fyo.doc
    .getNewDoc('Party', {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: accountName('131'),
    })
    .sync();
  const till = (parts: string[], body: Record<string, unknown>) =>
    handleTillRequest(
      {
        method: 'POST',
        parts,
        body,
        headers: { authorization: `Bearer ${TOKEN}` },
      },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  const opened = await till([], {
    idempotencyKey: 'nfc-till-open-0001',
    openedBy: nfd(' Lê Thị Hoà '),
    openingCount: [],
  });
  t.equal(opened.status, 200, JSON.stringify(opened.payload));
  const session = opened.payload.session.name as string;
  const cashier = (
    (await fyo.db.get('TillSession', session, ['cashier'])) as Any
  ).cashier;
  t.equal(cashier, 'Lê Thị Hoà', 'the cashier stored composed and trimmed');
  const priced = await till([session, 'price'], {
    customer: nfd(CUSTOMER),
    lines: [{ item: nfd(ITEM), quantity: 2 }],
  });
  t.deepEqual(
    [priced.status, priced.payload.priced?.grandTotal],
    [200, '1000000.00'],
    `priced: the customer and item found (${JSON.stringify(
      priced.payload.error ?? null
    )})`
  );
});

closeTestFyo(fyo, __filename);
