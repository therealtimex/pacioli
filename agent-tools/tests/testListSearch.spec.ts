/**
 * Task ls1 (#148): `search` on the quotes and orders lists, for the agent
 * (`list_quotes`, `list_orders`) and the pages (GET /api/view/quotes,
 * /api/view/orders), and the fold they share (agent-tools/textSearch.ts).
 *
 * - **The fold:** capitals and accents (Vietnamese included: đ is d) don't
 *   matter.
 * - **Several words:** each must be in the number or the party.
 * - **Blank:** a blank search is no search.
 * - **With the other filters:** the search works with them, and the limit
 *   (and quotes' `truncated`) count the rows found.
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
import test from 'tape';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { foldText, matchesSearch, searchWords } from '../textSearch';
import { ViewRoute, handleViewRequest } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-list-search-0001';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `ls1-list-${tool}-${++seq}`,
    agentId: 'ls1-agent',
    reason: 'search test',
    ...input,
  });
const view = async (route: ViewRoute, query: Record<string, string>) =>
  (await handleViewRequest(
    {
      method: 'GET',
      route,
      params: {},
      query,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
const names = (rows: { name: string }[]) => rows.map((r) => r.name).sort();
const line = { item: 'LS Service', quantity: 1, rate: '100.00', tax: null };

test('the fold: capitals and accents, đ is d, every word', (t) => {
  t.equal(
    foldText('Nguyễn Văn An'),
    'nguyen van an',
    'Vietnamese marks dropped'
  );
  t.equal(foldText('ĐÔNG Hải'), 'dong hai', 'Đ is d, capitals lower');
  t.equal(foldText('Nguyễn'), 'nguyen', 'decomposed marks too');
  t.deepEqual(searchWords('  An   NGUYỄN '), ['an', 'nguyen'], 'words, folded');
  t.deepEqual(searchWords(''), [], 'empty: no words');
  t.deepEqual(searchWords(undefined), [], 'none: no words');
  t.ok(matchesSearch([], ['x']), 'no words match everything');
  t.ok(
    matchesSearch(searchWords('an nguyen'), ['Nguyễn Văn An']),
    'words in any order'
  );
  t.ok(
    matchesSearch(searchWords('nguyen so-10'), ['SO-1002', 'Nguyễn Văn An']),
    'words across the fields'
  );
  t.notOk(
    matchesSearch(searchWords('nguyen zzz'), ['SO-1002', 'Nguyễn Văn An']),
    'each word must match'
  );
  t.notOk(
    matchesSearch(searchWords('nguyen'), [null, undefined, '']),
    'empty fields match nothing'
  );
  t.ok(matchesSearch(searchWords('dong'), ['Đông Hải']), '"dong" finds Đông');
  t.end();
});

const n: Record<string, string> = {};

test('setup: a US company, customers and a supplier with Vietnamese names', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'List Search Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const name of ['Nguyễn Văn An', 'Đông Hải Trading', 'LS Birch'])
    await write('create_party', { name, role: 'Customer' });
  await write('create_party', { name: 'Đỗ Supplies', role: 'Supplier' });
  await write('create_item', {
    name: 'LS Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    rate: '100.00',
    tax: null,
  });
  const quote = async (party: string, date: string) =>
    (await write('create_draft_quote', { party, date, items: [line] }))
      .name as string;
  n.qAn1 = await quote('Nguyễn Văn An', '2026-03-01');
  n.qAn2 = await quote('Nguyễn Văn An', '2026-03-02');
  n.qDong = await quote('Đông Hải Trading', '2026-03-03');
  n.qBirch = await quote('LS Birch', '2026-03-04');
  const order = async (tool: string, party: string, date: string) =>
    (await write(tool, { party, date, items: [line] })).name as string;
  n.soAn = await order(
    'create_draft_sales_order',
    'Nguyễn Văn An',
    '2026-03-05'
  );
  n.soDong = await order(
    'create_draft_sales_order',
    'Đông Hải Trading',
    '2026-03-06'
  );
  n.poDo = await order(
    'create_draft_purchase_order',
    'Đỗ Supplies',
    '2026-03-07'
  );
  await write('confirm_order', { order: n.soAn, reason: 'accepted' });
  t.ok(n.qAn1 && n.soAn && n.poDo, 'four quotes, three orders (one confirmed)');
});

test('list_quotes: by customer (capitals and accents ignored), by number, every word', async (t) => {
  for (const search of ['nguyen', 'NGUYỄN', 'van an', 'an nguyen'])
    t.deepEqual(
      names((await read('list_quotes', { search })).quotes),
      [n.qAn1, n.qAn2].sort(),
      `"${search}": Nguyễn Văn An's two quotes`
    );
  t.deepEqual(
    names((await read('list_quotes', { search: 'dong' })).quotes),
    [n.qDong],
    '"dong" finds Đông Hải'
  );
  t.deepEqual(
    names(
      (await read('list_quotes', { search: n.qBirch.toLowerCase() })).quotes
    ),
    [n.qBirch],
    'by the number, lower case'
  );
  t.deepEqual(
    names((await read('list_quotes', { search: `nguyen ${n.qAn2}` })).quotes),
    [n.qAn2],
    'a name word and a number'
  );
  const none = await read('list_quotes', { search: 'zzz' });
  t.deepEqual(
    [none.count, none.quotes, none.truncated],
    [0, [], false],
    'nothing found: count 0'
  );
  t.equal((await read('list_quotes', {})).count, 4, 'no search: all four');
});

test('list_quotes: with party and invoiced; limit and truncated count the rows found', async (t) => {
  t.deepEqual(
    names(
      (await read('list_quotes', { search: 'nguyen', party: 'LS Birch' }))
        .quotes
    ),
    [],
    'with party: both must hold'
  );
  t.deepEqual(
    names(
      (await read('list_quotes', { search: 'nguyen', invoiced: false })).quotes
    ),
    [n.qAn1, n.qAn2].sort(),
    'with invoiced false'
  );
  t.deepEqual(
    names(
      (await read('list_quotes', { search: 'nguyen', invoiced: true })).quotes
    ),
    [],
    'with invoiced true: none'
  );
  const one = await read('list_quotes', { search: 'nguyen', limit: 1 });
  t.deepEqual(
    [one.count, one.quotes.length, one.truncated, one.quotes[0].name],
    [2, 1, true, n.qAn2],
    'limit 1: the newest, truncated'
  );
  const two = await read('list_quotes', { search: 'nguyen', limit: 2 });
  t.equal(two.truncated, false, 'limit 2: not truncated');
});

test('list_orders: by party and number, with side and filter; limit after the search', async (t) => {
  const all = (input: Record<string, unknown>) =>
    read('list_orders', { filter: 'all', ...input });
  t.deepEqual(
    names((await all({ search: 'nguyen' })).orders),
    [n.soAn],
    'the customer, folded'
  );
  t.deepEqual(
    names((await all({ search: 'do supplies' })).orders),
    [n.poDo],
    'the supplier: Đỗ is do'
  );
  t.deepEqual(
    names((await all({ search: n.soDong })).orders),
    [n.soDong],
    'by the number'
  );
  t.deepEqual(
    names((await all({ search: 'dong', side: 'purchase' })).orders),
    [],
    'with side: purchase'
  );
  t.deepEqual(
    names((await all({ search: 'do', side: 'purchase' })).orders),
    [n.poDo],
    'with side: purchase, its supplier'
  );
  t.deepEqual(
    names((await read('list_orders', { search: 'nguyen' })).orders),
    [n.soAn],
    'open (the default): the confirmed one'
  );
  t.deepEqual(
    names((await read('list_orders', { search: 'dong' })).orders),
    [],
    'open: a draft isn’t'
  );
  const one = await all({ search: 'o', limit: 1 });
  t.deepEqual(
    [one.count, one.orders.length],
    [3, 1],
    '"o" in all three; limit 1 shows one, count is three'
  );
  t.equal((await all({ search: 'zzz' })).count, 0, 'nothing found');
});

test('the views pass search on; a blank one is no search; over 200 characters is refused', async (t) => {
  const q = await view('quotes', { search: 'nguyen', limit: '500' });
  t.equal(q.status, 200, 'quotes view');
  t.deepEqual(
    names(q.payload.quotes.quotes),
    [n.qAn1, n.qAn2].sort(),
    'quotes view: search passed on'
  );
  const o = await view('orders', {
    search: 'dong',
    filter: 'all',
    limit: '500',
  });
  t.deepEqual(
    names(o.payload.orders.orders),
    [n.soDong],
    'orders view: search passed on'
  );
  t.equal(
    (await view('quotes', { search: '  ' })).payload.quotes.count,
    4,
    'quotes: a blank search lists all'
  );
  t.equal(
    (await view('orders', { search: '', filter: 'all' })).payload.orders.count,
    3,
    'orders: an empty one too'
  );
  for (const route of ['quotes', 'orders'] as const) {
    const long = await view(route, { search: 'x'.repeat(201) });
    t.equal(long.status, 400, `${route}: 201 characters refused`);
    t.ok(
      JSON.stringify(long.payload).includes('search'),
      `${route}: naming search`
    );
  }
});

test('teardown: the approver token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

closeTestFyo(fyo, __filename);
