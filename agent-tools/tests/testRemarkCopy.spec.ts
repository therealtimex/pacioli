/**
 * Task en1: the English copy of Pacioli's own remark. For a company whose
 * remark language isn't en, a draft keeps userRemark in the company's
 * language (the record) and an English copy in remarkEn; an en company gets
 * no copy. The copy is in the signed content only when set, an edited
 * userRemark clears it, and an agent can't write it. Synthetic data only.
 */
import test from 'tape';
import {
  postingContent,
  postingContentHash,
} from 'models/posting/postingContent';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import {
  remarkAmount,
  remarkDate,
  remarkLanguages,
  remarkNumber,
  remarkPair,
} from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const company = (country: unknown) => ({
  singles: { AccountingSettings: { country } },
});

test('remarkLanguages and remarkPair: a copy only beside another language', (t) => {
  t.deepEqual(remarkLanguages(company('Vietnam')), ['vi', 'en']);
  t.deepEqual(remarkLanguages(company('Poland')), ['pl', 'en']);
  t.deepEqual(remarkLanguages(company('United States')), ['en']);
  const write = (language: string, enCopy: boolean) =>
    `${language}${enCopy ? ' copy' : ''}`;
  t.deepEqual(remarkPair(company('Vietnam'), write), {
    userRemark: 'vi',
    remarkEn: 'en copy',
  });
  t.deepEqual(
    remarkPair(company('India'), write),
    { userRemark: 'en' },
    'an en company: no copy, and write is never asked for one'
  );
  t.deepEqual(
    remarkPair(company('Vietnam'), () => 'same'),
    { userRemark: 'same' },
    'a copy that says the same is not stored'
  );
  t.end();
});

test('a Polish general year-end close has local words beside the English copy', (t) => {
  const pair = remarkPair(company('Poland'), (language) =>
    language === 'en'
      ? 'Closing the income and expense accounts for 2026-01-01..2026-12-31 to Retained Earnings'
      : REMARK_WORDS.yearEndClose[language](
          remarkDate(language, '2026-01-01'),
          remarkDate(language, '2026-12-31'),
          'Retained Earnings'
        )
  );
  t.ok(pair.userRemark.includes('2026') && pair.userRemark !== pair.remarkEn);
  t.equal(
    pair.remarkEn,
    'Closing the income and expense accounts for 2026-01-01..2026-12-31 to Retained Earnings'
  );
  t.end();
});

test("the copy's figures: en forms, as the page's tables show them", (t) => {
  t.deepEqual(
    [
      remarkAmount('en', '1200000.00', 'VND'),
      remarkAmount('en', '1100000', 'VND'),
      remarkAmount('en', '2000', 'USD', true),
      remarkAmount('en', '-1234.5', 'USD'),
      remarkNumber('en', '25400.5'),
      remarkDate('en', '2026-03-01'),
      remarkDate('en', '2026-03-01T00:00:00'),
    ],
    [
      '1,200,000',
      '1,100,000',
      '2,000.00 USD',
      '-1,234.50',
      '25,400.5',
      '2026-03-01',
      '2026-03-01',
    ],
    'lr1 PUX S3-1: 1,200,000, never ₫ 1.200.000,00'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* End to end: create_draft_settlement for a Vietnamese company          */
/* ------------------------------------------------------------------ */

const APPROVER_TOKEN = 'test-approver-token-en1-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

const who = { agentId: 'en1-agent', reason: 'remark copy test' };
let seq = 0;
const k = (label: string) => `en1-copy-${label}-${++seq}`;
const run = async (
  tool: string,
  input: Record<string, unknown>
): Promise<Any> => (await invokeAgentTool(fyo, tool, input)).result;
const fails = async (tool: string, input: Record<string, unknown>) => {
  try {
    await invokeAgentTool(fyo, tool, input);
  } catch (e) {
    return e as Any;
  }
  throw new Error(`${tool} did not refuse`);
};

async function approve(schemaName: string, name: string) {
  const req = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName,
    name,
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
}
const submit = (schemaName: string, name: string) => ({
  idempotencyKey: k('s'),
  ...who,
  schemaName,
  name,
});
async function post(schemaName: string, name: string) {
  await approve(schemaName, name);
  return run('submit_document', submit(schemaName, name));
}

/** A posted invoice and the same amount on the party's account. */
async function owedAndOnAccount(party: string) {
  const inv = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si'),
    ...who,
    party,
    date: '2026-06-01',
    items: [{ item: 'En1 Service', quantity: 1, rate: '100', tax: 'GST-18' }],
  });
  await post('SalesInvoice', inv.name);
  const je = await run('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date: '2026-06-02',
    userRemark: 'on account',
    lines: [
      { account: 'Cash', debit: '118' },
      { account: 'Debtors', credit: '118', party },
    ],
  });
  await post('JournalEntry', je.name);
  return inv.name as string;
}

const settle = (party: string, invoice: string, more = {}) =>
  run('create_draft_settlement', {
    idempotencyKey: k('st'),
    ...who,
    party,
    date: '2026-06-30',
    invoices: [{ schemaName: 'SalesInvoice', name: invoice }],
    ...more,
  });

/** Runs `body` with the company's country set to `country`. */
async function asCountry<T>(country: string, body: () => Promise<T>) {
  const settings = fyo.singles.AccountingSettings!;
  const was = settings.country;
  settings.country = country;
  try {
    return await body();
  } finally {
    settings.country = was;
  }
}

const loadJe = async (name: string) =>
  await fyo.doc.getDoc('JournalEntry', name, { skipDocumentCache: true });

const PARTIES = ['En1 A', 'En1 B', 'En1 C', 'En1 D', 'En1 E'];

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  for (const name of PARTIES)
    await run('create_party', {
      idempotencyKey: k('p'),
      ...who,
      name,
      role: 'Customer',
    });
  await run('create_item', {
    idempotencyKey: k('i'),
    ...who,
    name: 'En1 Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: 'GST-18',
    rate: '100',
  });
  t.end();
});

test('an en company: the remark as before, and no copy', async (t) => {
  const a = await owedAndOnAccount('En1 A');
  const d = await settle('En1 A', a);
  t.equal(d.userRemark, `Settles ${a} from the amount on En1 A's account`);
  t.notOk('remarkEn' in d, 'the answer has no remarkEn key');
  const doc = await loadJe(d.name);
  t.notOk(doc.remarkEn, 'nothing stored');
  t.notOk(
    'remarkEn' in postingContent(doc),
    'the signed content has no remarkEn key: its hash is as before'
  );
});

test('a Vietnamese company: vi stored, the en copy beside it, both signed', async (t) => {
  const b = await owedAndOnAccount('En1 B');
  const d = await asCountry('Vietnam', () => settle('En1 B', b));
  t.equal(
    d.userRemark,
    `Cấn trừ ${b} bằng số dư trên tài khoản của En1 B`,
    'the record stays in vi'
  );
  t.equal(
    d.remarkEn,
    `Settles ${b} from the amount on En1 B's account`,
    'the en copy: the en words an en company gets'
  );
  const doc = await loadJe(d.name);
  t.equal(doc.remarkEn, d.remarkEn, 'stored');
  const content = postingContent(doc) as Any;
  t.equal(content.remarkEn, d.remarkEn, 'in the signed content');
  t.equal(content.userRemark, d.userRemark);
  const signed = postingContentHash(doc);
  doc.remarkEn = null;
  t.notEqual(
    postingContentHash(doc),
    signed,
    'the copy is part of what is signed'
  );
});

test("the agent's own remark is passed through, with no copy", async (t) => {
  const c = await owedAndOnAccount('En1 C');
  const d = await asCountry('Vietnam', () =>
    settle('En1 C', c, { userRemark: 'Bù trừ theo thỏa thuận (synthetic)' })
  );
  t.equal(d.userRemark, 'Bù trừ theo thỏa thuận (synthetic)');
  t.notOk('remarkEn' in d, 'no copy of text Pacioli did not write');
});

test('an edited userRemark clears the copy (lead Q2)', async (t) => {
  const e = await owedAndOnAccount('En1 E');
  const d = await asCountry('Vietnam', () => settle('En1 E', e));
  t.ok(d.remarkEn, 'drafted with a copy');
  const doc = await loadJe(d.name);
  await doc.setAndSync('userRemark', 'Ghi chú của chủ (synthetic)');
  const after = await loadJe(d.name);
  t.equal(after.userRemark, 'Ghi chú của chủ (synthetic)');
  t.notOk(after.remarkEn, 'the copy is gone, so the en page shows the record');
  t.notOk('remarkEn' in postingContent(after));

  await doc.setAndSync({ userRemark: 'vi again', remarkEn: 'en again' });
  const both = await loadJe(d.name);
  t.deepEqual(
    [both.userRemark, both.remarkEn],
    ['vi again', 'en again'],
    'a writer that sets both, remark first, keeps both'
  );
});

test('a copy changed after approval makes the approval stale', async (t) => {
  const d0 = await owedAndOnAccount('En1 D');
  const d = await asCountry('Vietnam', () => settle('En1 D', d0));
  await approve('JournalEntry', d.name);
  const doc = await loadJe(d.name);
  await doc.setAndSync('remarkEn', 'Something else (synthetic)');
  const stale = await fails('submit_document', submit('JournalEntry', d.name));
  t.equal(stale.code, 'APPROVAL_STALE', 'refused: the signed copy changed');
});

test("an agent can't give remarkEn", async (t) => {
  const err = await fails('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date: '2026-06-02',
    userRemark: 'mine',
    remarkEn: 'not mine',
    lines: [
      { account: 'Cash', debit: '1' },
      { account: 'Sales', credit: '1' },
    ],
  });
  t.ok(
    /remarkEn/.test(JSON.stringify(err.details ?? err.message)),
    `refused, naming the field: ${err.code}`
  );
});

test('teardown', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

closeTestFyo(fyo, __filename);
