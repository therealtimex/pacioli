/**
 * Pacioli (issue 419): the owner gives an account the number 1331 in a
 * company that can't deduct VAT. From then on the VAT of a new bill goes into
 * its cost. The page says so before the yes, and a bill that was approved
 * before it doesn't post otherwise than it was shown. Synthetic data.
 */
import test from 'tape';
import {
  allowAllPostingGateForTests,
  closeTestFyo,
  getTestFyo,
} from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import {
  BOTH,
  IN,
  OUT,
  owner,
  TOKEN,
  unnumberedCompany,
  why,
} from './vatNumbers419';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

// The company's own documents don't go through the real gate; the bills do.
const gate = { real: false };
const fyo = getTestFyo({
  postingGate: {
    ...approvalsPostingGate,
    check: (...of) =>
      (gate.real ? approvalsPostingGate : allowAllPostingGateForTests).check(
        ...of
      ),
  },
});
const { page, preview, save, give } = owner(fyo);

let calls = 0;
async function tool(name: string, input: Any): Promise<Any> {
  try {
    const out = (await invokeAgentTool(fyo, name, {
      idempotencyKey: `vat-cost-419-${++calls}`,
      agentId: 'agent',
      reason: 'test',
      ...input,
    })) as Any;
    return out.result;
  } catch (e) {
    return { refused: e };
  }
}
const schemaName = 'PurchaseInvoice';
/** A bill of 1,000,000 with 100,000 VAT, approved by the owner. */
async function approved(): Promise<string> {
  const { name } = await tool('create_draft_purchase_invoice', {
    party: 'Khách Mẫu',
    date: '2026-10-20',
    items: [{ item: 'Việc', quantity: 1, rate: '1000000', tax: 'VAT vào' }],
    payableAccount: 'Creditors',
  });
  const { approval } = await tool('request_approval', {
    schemaName,
    name,
    action: 'submit',
  });
  const res = (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'decide',
      id: approval.id,
      query: {},
      headers: { authorization: `Bearer ${TOKEN}` },
      body: {
        decision: 'approve',
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'ok',
      },
    } as Any,
    { getFyo: () => fyo } as Any
  )) as Any;
  if (res.status !== 200) throw new Error(JSON.stringify(res.payload));
  return name;
}
const read = async (name: string, input: Any): Promise<Any> =>
  ((await invokeAgentTool(fyo, name, input)) as Any).result;
const postIt = (name: string) => tool('submit_document', { schemaName, name });
/** What the bill put on the account for VAT, or null if it isn't posted. */
async function onVatAccount(name: string): Promise<number | null> {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit'],
    filters: { referenceName: name },
  })) as Any[];
  return rows.length
    ? rows
        .filter((r) => r.account === IN)
        .reduce((a, r) => a + Number(r.debit), 0)
    : null;
}
const yes = async (choice: Any) =>
  give({ ...choice, state: (await preview(choice)).state });

test('a company that can’t deduct VAT', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await unnumberedCompany(fyo);
  await save({ vatMethod: { method: 'direct', effectiveFrom: '2026-01-01' } });
  gate.real = true;

  const [before, waiting] = [await approved(), await approved()];
  t.notOk((await postIt(before)).refused);
  t.equal(await onVatAccount(before), 100_000, 'on the account, as until now');

  const shown = await preview({ numbers: BOTH });
  t.equal(shown.intoCost, true, 'it is said');
  t.equal((await page()).direct, true, 'and that there is no return');
  t.deepEqual(shown.askAgain, [waiting], 'and which bill needs another yes');
  const meanwhile = await approved();
  t.equal(
    why(await give({ numbers: BOTH, state: shown.state })),
    'STATE_CHANGED',
    'one more approved meanwhile: shown first'
  );
  t.deepEqual(
    (await preview({ numbers: BOTH })).askAgain.sort(),
    [waiting, meanwhile].sort()
  );
  const sales = { numbers: [{ number: '33311', account: OUT }] };
  t.equal((await preview(sales)).intoCost, false, 'not for 33311 alone');

  t.equal((await yes({ numbers: BOTH })).status, 200);
  const { refused } = await postIt(waiting);
  t.equal(refused?.code, 'APPROVAL_STALE', 'approved as it was before');
  t.match(refused.message, /gave an account its number for VAT/);
  t.equal(await onVatAccount(waiting), null, 'nothing is posted');
  t.equal(await onVatAccount(before), 100_000, 'a posted bill stays');
  const now = await approved();
  t.notOk((await postIt(now)).refused);
  t.equal(await onVatAccount(now), 0, 'a new one has it in its cost');

  const back = { numbers: BOTH, takeBack: true };
  const between = await approved();
  t.equal((await preview(back)).intoCost, true, 'said there too');
  t.equal((await yes(back)).status, 200);
  const other = (await postIt(between)).refused;
  t.equal(other?.code, 'APPROVAL_STALE');
  t.match(other.message, /took back an account's number for VAT/);
  const after = await approved();
  t.notOk((await postIt(after)).refused);
  t.equal(await onVatAccount(after), 100_000, 'on the account again');
  t.end();
});

test('the method is changed while the page is open', async (t) => {
  await save({
    vatMethod: { method: 'deduction', effectiveFrom: '2026-02-01' },
  });
  const shown = await preview({ numbers: BOTH });
  t.equal(shown.intoCost, false);
  // After every bill: only the VAT of new ones goes elsewhere.
  await save({ vatMethod: { method: 'direct', effectiveFrom: '2026-11-01' } });
  const out = await give({ numbers: BOTH, state: shown.state });
  t.equal(why(out), 'STATE_CHANGED', 'the yes was for something else');
  const now = await preview({ numbers: BOTH });
  t.equal(now.intoCost, true);
  t.deepEqual(now.accounts, shown.accounts, 'and only that changed');
  t.end();
});

test('the direct method up to June: no return before July', async (t) => {
  gate.real = false;
  for (const [method, effectiveFrom] of [
    ['direct', '2026-02-01'],
    ['deduction', '2026-07-01'],
  ])
    t.equal(
      (await save({ vatMethod: { method, effectiveFrom } })).status,
      200,
      `${method} from ${effectiveFrom}`
    );
  const from = async (firstReturn: string) =>
    (await preview({ numbers: BOTH, firstReturn })).beforeFirst;
  t.equal(await from('2026-07'), null, 'March’s bill needs no such return');
  t.equal((await from('2026-08')).from, '2026-07-10', 'July’s documents do');
  t.equal((await yes({ numbers: BOTH })).status, 200);
  const { notFilled } = await read('get_vat_return', { period: '2026-07' });
  t.equal(notFilled[0].nothingBefore, true);
  t.match(notFilled[0].why, /question for the accountant: usually it is 0/);
  const next = await read('get_vat_return', { period: '2026-08' });
  t.equal(next.notFilled[0].nothingBefore, undefined, 'August has one');
  const { unknown } = await read('get_tax_calendar', {
    asOf: '2026-08-05',
    horizon: '13weeks',
    vatFrequency: 'monthly',
  });
  const july = unknown.find((o: Any) => o.id === 'vn-vat-2026-07');
  t.match(july?.fact, /from the accountant: usually it is 0/, 'the calendar');
  t.end();
});

closeTestFyo(fyo, __filename);
