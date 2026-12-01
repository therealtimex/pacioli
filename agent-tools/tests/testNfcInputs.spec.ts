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

closeTestFyo(fyo, __filename);
