/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 460: a bill at another price than its goods receipt, as the agent and
 * the owner read it: the draft's answer, its approval, a batch in which the
 * goods receipt or another bill posts first, and Month end. It refuses nothing.
 * Synthetic company; every name and figure is made up (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

type Any = any;
const TOKEN = 'test-approver-token-other-price-460';
const LOCATION = 'Kho Mẫu';
const PI = 'PurchaseInvoice';
const RECEIPT = 'PurchaseReceipt';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `other-price-${tool}-${++seq}`,
    agentId: 'tro-ly',
    reason: 'thử',
    ...input,
  });
const ask = (schemaName: string, name: string) =>
  write('request_approval', { schemaName, name });
const decide = (id: string, decision: 'approve' | 'reject') =>
  decideApproval(
    fyo,
    id,
    {
      decision,
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'đã kiểm tra',
    },
    TOKEN
  );
async function post(
  schemaName: string,
  name: string,
  action: 'submit' | 'cancel' = 'submit'
): Promise<string> {
  const { approval } = await write('request_approval', {
    ...{ schemaName, name, action },
  });
  await decide(approval.id, 'approve');
  await write(action === 'cancel' ? 'cancel_document' : 'submit_document', {
    ...{ schemaName, name },
  });
  return name;
}
const page = async (id: string) =>
  (
    (await handleApprovalsRequest(
      {
        method: 'GET',
        id,
        query: {},
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => fyo }
    )) as Any
  ).payload.approval;
const line = (quantity: number, rate: string) => ({
  item: 'Ghế',
  quantity,
  rate,
});
const came = async (party: string, quantity: number, rate = '80000') =>
  (
    await write('create_draft_purchase_receipt', {
      party,
      date: '2026-03-02',
      items: [{ ...line(quantity, rate), location: LOCATION }],
    })
  ).name as string;
const supplier = async () => {
  const name = `Nhà cung cấp ${++seq}`;
  await write('create_party', { name, role: 'Supplier' });
  return name;
};
/** The bill made from a goods receipt, then put at another price. */
const billAt = async (receipt: string, party: string, rate: string) => {
  const { name } = await write('draft_invoice_from_receipt', {
    receipt,
    date: '2026-03-05',
  });
  const answer = await write('update_draft_invoice', {
    schemaName: PI,
    name,
    party,
    date: '2026-03-05',
    items: [{ ...line(8, rate), tax: 'VAT-10-IN' }],
  });
  return { name: name as string, answer };
};
const monthEnd = async (month: string, last: string) =>
  (
    await read('get_period_close_check', {
      fromDate: `2026-${month}-01`,
      toDate: `2026-${month}-${last}`,
    })
  ).otherPrices;

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await write('create_location', { name: LOCATION });
  await write('create_item', {
    name: 'Ghế',
    for: 'Both',
    itemType: 'Product',
    trackItem: true,
    incomeAccount: accountName('5111'),
    rate: '100000',
    tax: 'VAT-10-OUT',
  });
  t.end();
});

test('the draft, its approval and Month end say the same', async (t) => {
  const party = await supplier();
  const receipt = await post(RECEIPT, await came(party, 8));
  const { name, answer } = await billAt(receipt, party, '80000');
  t.equal(answer.otherPrice, undefined, 'at the same price nothing is asked');
  const dearer = await write('update_draft_invoice', {
    schemaName: PI,
    name,
    party,
    date: '2026-03-05',
    items: [{ ...line(8, '90000'), tax: 'VAT-10-IN' }],
  });
  const its = dearer.otherPrice;
  t.equal(Number(its.amount), -80000);
  t.deepEqual(its.goods[0].receipts, [receipt]);
  const [fact, compare, bill, wrong] = its.words.en.split('\n');
  t.ok(
    fact.startsWith(
      `Ghế: 8 at 80,000 đồng in ${receipt}, 90,000 đồng on this bill. 80,000 đồng would stay on the account`
    ),
    fact
  );
  t.match(compare, /more than you agreed\? Ask the supplier/, 'it is dearer');
  t.equal(bill, 'Is the bill wrong? Have your agent correct it.');
  t.match(
    wrong,
    /Don’t approve yet\..* check the bill against the supplier’s invoice first\. Approve it only if they match: .* Show your accountant the 80,000 đồng\.$/
  );
  for (const text of Object.values(its.words) as string[])
    t.notOk(/[{}]|undefined/.test(text), 'no word left open');
  const { approval } = await ask(PI, name);
  const onPage = (await page(approval.id)).otherPrice;
  t.deepEqual(onPage.words, its.words, 'the approval');
  t.notOk(await monthEnd('03', '31'), 'Month end: not while it is a draft');
  await decideApproval(
    fyo,
    approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'đã kiểm tra',
    },
    TOKEN
  );
  t.ok((await page(approval.id)).otherPrice, 'approved: until it is posted');
  await write('submit_document', { schemaName: PI, name });
  t.notOk((await page(approval.id)).otherPrice, 'posted: not asked again');
  const left = await monthEnd('03', '31');
  t.deepEqual([left.count, Number(left.amount)], [1, 80000]);
  t.match(left.summary.en, /^1 goods receipt was billed at another price: 80/);
  t.deepEqual(left.receipts[0].receipts, [receipt]);
  t.notOk(left.isYearEnd);
  t.notOk(/close the year/.test(left.todo.en));
  t.end();
});

test('the goods receipt is wrong: the advice, followed to its end', async (t) => {
  const party = await supplier();
  const receipt = await post(RECEIPT, await came(party, 8));
  const { name, answer } = await billAt(receipt, party, '90000');
  const { approval } = await ask(PI, name);
  t.match(
    answer.otherPrice.words.en,
    /Then reject the request if one is .* cancel the original goods receipt in Pacioli before replacing it, .* If Pacioli refuses the cancel, stop/
  );
  t.match(answer.otherPrice.next, /the approver rejects a waiting one first/);
  t.match(
    answer.otherPrice.next,
    /cancel of the original goods receipt by itself/
  );
  const discard = () =>
    write('discard_draft', { schemaName: PI, name }).then(
      () => 'done',
      (e: Any) => e.details?.draftCode as string
    );
  t.equal(await discard(), 'DRAFT_IN_APPROVAL', 'not while it waits');
  await decide(approval.id, 'reject');
  t.equal(await discard(), 'done', 'once it is rejected');
  await post(RECEIPT, receipt, 'cancel');
  const again = await post(RECEIPT, await came(party, 8, '90000'));
  const made = await billAt(again, party, '90000');
  t.equal(made.answer.otherPrice, undefined, 'nothing is asked any more');
  await post(PI, made.name);
  const left = (await monthEnd('03', '31'))?.receipts ?? [];
  t.notOk(
    left.some((x: Any) => x.party === party),
    'nothing is left'
  );
  t.end();
});

test('Month end goes on, and at the year’s end says so', async (t) => {
  t.equal((await monthEnd('05', '31')).count, 1, 'two months later');
  const last = await monthEnd('12', '31');
  t.ok(last.isYearEnd);
  t.match(last.todo.en, /before you close the year/);
  t.notOk(await monthEnd('02', '28'), 'not before it');
  t.end();
});

test('a batch: the goods receipt posts first', async (t) => {
  const party = await supplier();
  const receipt = await post(RECEIPT, await came(party, 8));
  const { name } = await billAt(receipt, party, '70000');
  const { batch } = await write('request_batch_approval', {
    documents: [{ schemaName: PI, name }],
  });
  const [its] = batch.otherPrices;
  t.deepEqual([its.schemaName, its.name], [PI, name]);
  t.equal(Number(its.amount), 80000, 'cheaper: on the credit side');
  t.match(its.words.vi, /^Ghế: /);
  // The same for each bill of a batch: the page tells it once.
  t.match(its.words.en, /Show your accountant the differences\.$/);
  t.notOk(/more than you agreed/.test(its.words.en), 'not where it is cheaper');
  t.end();
});

test('close', async (t) => {
  await closeTestFyo(fyo, __filename);
  t.end();
});
