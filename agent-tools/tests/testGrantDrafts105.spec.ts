/**
 * Pacioli (#105 piece 105-2b, core-dev; plan-105 §2; Product/UX
 * words-105-2b and PRODUCTUX-words-105-2b.md): a private foundation's
 * three grant drafts through the agent tools, with the approvals gate.
 *
 * - draft_grant: the Grant and its commitment draft (Dr 5500 / Cr 2500
 *   naming the grantee, dated the board's day), saved together or not at
 *   all; paid on approval: the record only; a replay makes nothing new.
 * - draft_grant_payment: refused until the commitment is posted (not asked
 *   yet / waiting under APR-…), then Dr 2500 / Cr the bank; Dr 5500 for a
 *   grant paid on approval; the model's refusals leave no draft behind.
 * - draft_grant_reduction: back on 5500 in the grant's year, on 4920 after
 *   it; recorded with no entry on a grant paid on approval; refused when
 *   nothing is left.
 * - discard_draft: a payment draft leaves its grant; a draft commitment
 *   removes its grant (which never counted); a rejected one says so first.
 * - core-verify r115: no deleting a grant under posted entries; a payment
 *   doesn't post before its commitment.
 * Synthetic figures and parties only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { grantHistoryWords, grantStates } from 'models/foundation/grants';
import { handleApprovalsRequest } from '../approverHttp';
import { toAgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { approvedEarlier } from './approvedEarlier';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-grant-drafts-105';
const READING = 'Reading Bridge (synthetic)';
const CLINIC = 'Harbor Clinic (synthetic)';
const BANK = '1010';
const PURPOSE = 'After-school reading program, 2026–27';
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: "the board's minutes (synthetic)",
};
const who = { agentId: 'grants-agent', reason: 'synthetic' };
const opened: Fyo[] = [];
let seq = 0;
let key = 0;

async function company(organizationType = 'private-foundation') {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Grant Drafts Sample ${++seq} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  for (const name of [READING, CLINIC])
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  opened.push(fyo);
  return fyo;
}

const tools = (fyo: Fyo) => {
  const run = async (
    tool: string,
    input: Record<string, unknown>,
    idempotencyKey = `g105b-${tool}-${++key}`
  ) =>
    (await invokeAgentTool(fyo, tool, { idempotencyKey, ...who, ...input }))
      .result as Any;
  const decide = async (id: string, decision: 'approve' | 'reject') => {
    const out = (await handleApprovalsRequest(
      {
        method: 'POST',
        id,
        action: 'decide',
        body: { decision, ...owner },
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    )) as { status: number; payload: Any };
    if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  };
  const ask = async (name: string) =>
    (
      await run('request_approval', {
        schemaName: ModelNameEnum.JournalEntry,
        name,
      })
    ).approval.id as string;
  const post = async (name: string) => {
    await decide(await ask(name), 'approve');
    return run('submit_document', {
      schemaName: ModelNameEnum.JournalEntry,
      name,
    });
  };
  return { run, decide, ask, post };
};

async function refusal(p: Promise<unknown>): Promise<[string, string] | null> {
  try {
    await p;
    return null;
  } catch (e) {
    const x = toAgentToolError(e);
    return [String(x.details?.reason ?? x.code), x.message];
  }
}

const count = async (fyo: Fyo, schemaName: string) =>
  ((await fyo.db.getAllRaw(schemaName, { fields: ['name'] })) as Any[]).length;

/** The entry's lines as [account number, debit, credit, party]. */
async function lines(fyo: Fyo, je: string) {
  const numbers = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    numbers.set(String(r.name), String(r.accountNumber ?? ''));
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['account', 'debit', 'credit', 'party'],
    filters: { parent: je },
  })) as Any[];
  return rows
    .map((r) => [
      numbers.get(String(r.account)),
      fyo.pesa(String(r.debit ?? 0)).float,
      fyo.pesa(String(r.credit ?? 0)).float,
      r.party ?? '',
    ])
    .sort((a, b) => Number(b[1]) - Number(a[1]));
}

const stateOf = async (fyo: Fyo, name: string) =>
  (await grantStates(fyo)).find((s) => s.name === name);

const grantArgs = (over: Record<string, unknown> = {}) => ({
  grantee: READING,
  recipientStatus: 'PC',
  purpose: PURPOSE,
  approvedOn: '2026-03-10',
  amount: '30000',
  ...over,
});

test('draft_grant: the record and its commitment draft, saved together (Product/UX words-105-2b)', async (t) => {
  const fyo = await company();
  const { run } = tools(fyo);
  const out = await run('draft_grant', grantArgs(), 'g105b-grant-reading');
  const g = out.grant.grant as string;
  const je = out.grant.commitment as string;
  t.equal(
    out.words,
    `Drafted: grant ${g} to ${READING}, 30,000.00, approved by the board 2026-03-10, for '${PURPOSE}'. Its commitment (${je}, Dr 5500 Grants / Cr 2500 Grants payable) is drafted; until it's approved and posted, the grant isn't counted anywhere.`,
    'the answer, word for word (S4: "is drafted")'
  );
  t.deepEqual(
    await lines(fyo, je),
    [
      ['5500', 30000, 0, ''],
      ['2500', 0, 30000, READING],
    ],
    'Dr 5500 / Cr 2500 naming the grantee'
  );
  const [head] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['date', 'submitted'],
    filters: { name: je },
  })) as Any[];
  t.equal(
    String(head.date).slice(0, 10),
    '2026-03-10',
    "dated the board's day"
  );
  t.notOk(head.submitted, 'a draft: posts nothing');
  t.equal(
    out.note,
    'Posts nothing: request_approval, then submit_document. Form 990-PF figures here are a preview for a US preparer to check; Pacioli files nothing.',
    'the note'
  );
  t.equal(
    out.grant.history,
    `Approved by the board 2026-03-10 · 30,000.00 · not counted yet: its commitment entry isn't posted`,
    'counted nowhere until posted'
  );

  const again = await run('draft_grant', grantArgs(), 'g105b-grant-reading');
  t.equal(again.grant.grant, g, 'a replay answers the same grant');
  t.equal(await count(fyo, ModelNameEnum.Grant), 1, '... and makes no other');

  const grants = await count(fyo, ModelNameEnum.Grant);
  const entries = await count(fyo, ModelNameEnum.JournalEntry);
  t.deepEqual(
    await refusal(run('draft_grant', grantArgs({ purpose: 'Charitable' }))),
    [
      'GRANT_PURPOSE_VAGUE',
      "Say what the grant is for, for example 'after-school reading program, 2026–27': Form 990-PF lists each grant's purpose, so 'Charitable' alone isn't enough. Nothing was saved.",
    ],
    "the model's refusal, in its words"
  );
  t.deepEqual(
    [
      await count(fyo, ModelNameEnum.Grant),
      await count(fyo, ModelNameEnum.JournalEntry),
    ],
    [grants, entries],
    'nothing saved: no grant, no draft'
  );

  const paidAtOnce = await run(
    'draft_grant',
    grantArgs({
      grantee: CLINIC,
      purpose: 'Free dental clinic days, spring 2026',
      approvedOn: '2026-04-01',
      amount: '4000',
      bookPayable: false,
    })
  );
  t.equal(
    paidAtOnce.words,
    `Recorded: grant ${paidAtOnce.grant.grant} to ${CLINIC}, 4,000.00, approved by the board 2026-04-01, to be paid on approval, so nothing is booked as payable. Draft its payment with draft_grant_payment.`,
    'paid on approval: the record only'
  );
  t.equal(paidAtOnce.grant.commitment, null, 'no commitment');
  t.equal(
    await count(fyo, ModelNameEnum.JournalEntry),
    entries,
    'and no entry'
  );

  const charity = await company('nonprofit');
  t.equal(
    (await refusal(tools(charity).run('draft_grant', grantArgs())))?.[0],
    'NOT_A_FOUNDATION',
    'a public charity: refused'
  );
  t.end();
});

test('draft_grant_payment: after the commitment posts; the words; the refusals (Q2)', async (t) => {
  const fyo = await company();
  const { run, ask, post } = tools(fyo);
  const out = await run('draft_grant', grantArgs());
  const g = out.grant.grant as string;
  const commitment = out.grant.commitment as string;
  const pay = (over: Record<string, unknown> = {}) =>
    run('draft_grant_payment', {
      grant: g,
      amount: '18000',
      date: '2026-05-01',
      bankAccount: BANK,
      ...over,
    });

  t.deepEqual(
    await refusal(pay()),
    [
      'GRANT_COMMITMENT_NOT_POSTED',
      `Grant ${g}'s commitment (${commitment}) isn't posted yet, so there's nothing payable to pay from. Ask for its approval, and draft the payment once it's posted. Nothing was saved.`,
    ],
    'not asked yet: ask'
  );
  const id = await ask(commitment);
  t.deepEqual(
    await refusal(pay()),
    [
      'GRANT_COMMITMENT_NOT_POSTED',
      `Grant ${g}'s commitment (${commitment}) is waiting for approval (${id}), so there's nothing payable to pay from yet. Draft the payment once it's posted. Nothing was saved.`,
    ],
    'waiting: wait, naming the approval'
  );

  await post(commitment);
  const paid = await pay();
  const je = paid.payment.entry as string;
  t.equal(
    paid.words,
    `Drafted: a payment of 18,000.00 on grant ${g} to ${READING}, 2026-05-01, from ${
      paid.payment.bank ?? (await bankName(fyo))
    }. Once it's posted, 12,000.00 is left on the grant.`,
    'the answer, word for word'
  );
  t.deepEqual(
    await lines(fyo, je),
    [
      ['2500', 18000, 0, READING],
      [BANK, 0, 18000, ''],
    ],
    'Dr 2500 naming the grantee / Cr the bank'
  );
  t.equal(paid.grant.waiting, '18000.00', 'the draft waits for approval');

  const entries = await count(fyo, ModelNameEnum.JournalEntry);
  t.deepEqual(
    await refusal(pay({ amount: '13000' })),
    [
      'GRANT_OVERPAID',
      "This payment is 1,000.00 more than what's left on the grant: 12,000.00, after 18,000.00 waiting for approval. Nothing was saved. Pay up to 12,000.00, or, if the board approved more, record the extra as a grant of its own.",
    ],
    "the model's overpay words, drafts counted"
  );
  t.equal(
    await count(fyo, ModelNameEnum.JournalEntry),
    entries,
    'no draft left behind'
  );
  t.deepEqual(
    await refusal(pay({ date: '2026-03-09' })),
    [
      'GRANT_BEFORE_APPROVAL',
      `Grant ${g} was approved by the board on 2026-03-10; a payment or reduction can't come before it. Nothing was saved.`,
    ],
    "not before the board's day"
  );
  t.deepEqual(
    await refusal(pay({ grant: '999' })),
    ['GRANT_UNKNOWN', "There's no grant '999'. Nothing was saved."],
    'an unknown grant'
  );
  const expense = await refusal(pay({ bankAccount: '5500' }));
  t.ok(
    expense?.[1].includes(
      'is an expense account. A grant payment moves money: pick a bank or cash account'
    ) && expense[1].includes('Nothing was saved.'),
    'an expense account: refused in words (S4: capitalised, "saved")'
  );
  t.end();
});

async function bankName(fyo: Fyo) {
  const [row] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountNumber: BANK },
  })) as Any[];
  return String(row.name);
}

test('draft_grant_reduction: 5500 in its year, 4920 after; recorded with no entry when paid on approval (gap 2)', async (t) => {
  const fyo = await company();
  const { run, post } = tools(fyo);
  const out = await run('draft_grant', grantArgs());
  const g = out.grant.grant as string;
  await post(out.grant.commitment);
  const cut = await run('draft_grant_reduction', {
    grant: g,
    amount: '5000',
    date: '2026-11-02',
  });
  const income5500 = (await lines(fyo, cut.reduction.entry)).map((l) => l[0]);
  t.deepEqual(income5500, ['2500', '5500'], 'Dr 2500 / Cr 5500 in its year');
  t.ok(
    cut.words.startsWith(
      `Drafted: a reduction of 5,000.00 on grant ${g} (${READING}), 2026-11-02, back on `
    ) &&
      cut.words.endsWith(". Once it's posted, 25,000.00 is left on the grant."),
    'the answer'
  );
  await post(cut.reduction.entry);
  const later = await run('draft_grant_reduction', {
    grant: g,
    amount: '1000',
    date: '2027-02-01',
  });
  t.deepEqual(
    (await lines(fyo, later.reduction.entry)).map((l) => l[0]),
    ['2500', '4920'],
    'a later year: Cr 4920'
  );
  t.ok(
    later.words.includes(
      ": the grant was booked in 2026, so that year isn't touched. Once it's posted, 24,000.00 is left on the grant."
    ),
    'the later-year sentence'
  );

  const clinic = await run(
    'draft_grant',
    grantArgs({
      grantee: CLINIC,
      purpose: 'Free dental clinic days, spring 2026',
      approvedOn: '2026-04-01',
      amount: '4000',
      bookPayable: false,
    })
  );
  const c = clinic.grant.grant as string;
  const payment = await run('draft_grant_payment', {
    grant: c,
    amount: '3000',
    date: '2026-04-15',
    bankAccount: BANK,
  });
  t.deepEqual(
    (await lines(fyo, payment.payment.entry)).map((l) => l.slice(0, 3)),
    [
      ['5500', 3000, 0],
      [BANK, 0, 3000],
    ],
    'paid on approval: Dr 5500 / Cr the bank'
  );
  await post(payment.payment.entry);
  const entries = await count(fyo, ModelNameEnum.JournalEntry);
  const recorded = await run('draft_grant_reduction', {
    grant: c,
    amount: '1000',
    date: '2026-06-30',
  });
  t.equal(
    recorded.words,
    `Recorded: a reduction of 1,000.00 on grant ${c} (${CLINIC}). Nothing was booked as payable, so there's no entry; 0.00 is left on the grant.`,
    'recorded with no entry, word for word'
  );
  t.equal(recorded.reduction.entry, null, 'no entry');
  t.equal(
    await count(fyo, ModelNameEnum.JournalEntry),
    entries,
    'none drafted'
  );
  const state = (await stateOf(fyo, c))!;
  t.deepEqual(
    [state.left.float, state.reduced.float],
    [0, 1000],
    "what's left counts it"
  );
  t.equal(
    grantHistoryWords(state),
    'Approved 2026-04-01 · 4,000.00 · paid 3,000.00 · 0.00 left · reduced 1,000.00 on 2026-06-30',
    'the history line'
  );
  t.deepEqual(
    await refusal(
      run('draft_grant_reduction', {
        grant: c,
        amount: '1',
        date: '2026-07-01',
      })
    ),
    [
      'GRANT_NOTHING_TO_REDUCE',
      `Grant ${c} has nothing left to reduce: 4,000.00 approved, 3,000.00 paid, 1,000.00 reduced. Nothing was saved.`,
    ],
    'refused only when nothing is left'
  );
  t.end();
});

test('discard_draft: a payment leaves its grant; a draft commitment takes its grant; rejected says so (gap 1)', async (t) => {
  const fyo = await company();
  const { run, ask, decide, post } = tools(fyo);
  const discard = (name: string) =>
    run('discard_draft', { schemaName: ModelNameEnum.JournalEntry, name });

  const kept = await run('draft_grant', grantArgs());
  const g = kept.grant.grant as string;
  await post(kept.grant.commitment);
  const pay = await run('draft_grant_payment', {
    grant: g,
    amount: '2000',
    date: '2026-05-01',
    bankAccount: BANK,
  });
  const gone = await discard(pay.payment.entry);
  t.deepEqual(
    gone.grant,
    { grant: g, kind: 'payment', removed: false },
    'the payment draft leaves the grant'
  );
  t.equal((await stateOf(fyo, g))!.waiting.float, 0, 'nothing waits now');

  const rejected = await run(
    'draft_grant',
    grantArgs({ grantee: CLINIC, purpose: 'Mobile clinic van, 2026' })
  );
  const r = rejected.grant.grant as string;
  await decide(await ask(rejected.grant.commitment), 'reject');
  const again = await run('draft_grant_payment', {
    grant: r,
    amount: '1',
    date: '2026-05-01',
    bankAccount: BANK,
  }).catch(() => null);
  t.equal(again, null, 'no payment on a rejected commitment');
  const fresh = await run('draft_grant_payment', {
    grant: r,
    amount: '1',
    date: '2026-05-01',
    bankAccount: BANK,
  }).catch((e: unknown) => toAgentToolError(e).message);
  t.ok(
    String(fresh).includes("isn't posted yet"),
    'rejected: not waiting any more'
  );
  const st = (await stateOf(fyo, r))!;
  t.equal(
    grantHistoryWords(st, { rejected: true }),
    "Approved by the board 2026-03-10 · 30,000.00 · its commitment entry was rejected, so it isn't counted. Ask your agent to discard it, which removes the grant, and to draft the grant again if the board's decision stands",
    'the rejected history line (Product/UX gap 1)'
  );
  // 105-2c: the reads say it the same way (g105 verdict-v1 follow-up 2b).
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  t.deepEqual(
    [
      (await read('get_grant', { name: r })).history,
      (await read('get_grants', {})).grants.find((x: Any) => x.grant === r)
        .history,
    ],
    [
      grantHistoryWords(st, { rejected: true }),
      grantHistoryWords(st, { rejected: true }),
    ],
    'get_grant and get_grants: the rejected history line'
  );
  const removed = await discard(rejected.grant.commitment);
  t.deepEqual(
    removed.grant,
    { grant: r, kind: 'commitment', removed: true },
    'discarding the commitment removes the grant'
  );
  t.notOk(
    await fyo.db.exists(ModelNameEnum.Grant, r),
    'the grant is gone (it never counted)'
  );
  t.end();
});

test('core-verify r115: a grant under posted entries stays; a payment posts after its commitment', async (t) => {
  const fyo = await company();
  const { run, post } = tools(fyo);
  const out = await run('draft_grant', grantArgs());
  const g = out.grant.grant as string;
  await post(out.grant.commitment);
  const pay = await run('draft_grant_payment', {
    grant: g,
    amount: '500',
    date: '2026-05-01',
    bankAccount: BANK,
  });
  await post(pay.payment.entry);
  const doc = await fyo.doc.getDoc(ModelNameEnum.Grant, g, {
    skipDocumentCache: true,
  });
  t.deepEqual(
    await refusal(doc.delete()),
    [
      'GRANT_IN_USE',
      `Grant ${g} can't be removed: ${out.grant.commitment}, ${pay.payment.entry} are posted on it. Nothing was removed.`,
    ],
    'S3-1: refused in words'
  );
  t.ok(await fyo.db.exists(ModelNameEnum.Grant, g), 'the grant stays');

  // A payment linked by hand to a grant whose commitment is a draft.
  const other = await run(
    'draft_grant',
    grantArgs({ grantee: CLINIC, purpose: 'Mobile clinic van, 2026' })
  );
  const o = other.grant.grant as string;
  const hand = await run('create_draft_journal_entry', {
    date: '2026-05-02',
    entryType: 'Journal Entry',
    lines: [
      { account: '2500', debit: '100', party: CLINIC },
      { account: BANK, credit: '100' },
    ],
  });
  const grantDoc = await fyo.doc.getDoc(ModelNameEnum.Grant, o, {
    skipDocumentCache: true,
  });
  await grantDoc.append('entries', {
    kind: 'payment',
    journalEntry: hand.name,
  } as Any);
  await grantDoc.sync();
  // Asked for and approved before issue 259; now asking already refuses it.
  const posting = await refusal(approvedEarlier(() => post(hand.name)));
  t.deepEqual(
    posting,
    [
      'GRANT_COMMITMENT_NOT_POSTED',
      `${hand.name} can't be posted yet: grant ${o}'s commitment (${other.grant.commitment}) isn't posted, so there's nothing payable to pay from. Post the commitment first. Nothing was posted.`,
    ],
    'a payment posts only after its commitment'
  );
  t.deepEqual(
    await refusal(
      run('discard_draft', {
        schemaName: ModelNameEnum.JournalEntry,
        name: other.grant.commitment,
      })
    ),
    [
      'GRANT_COMMITMENT_IN_USE',
      `${other.grant.commitment} can't be discarded: it is grant ${o}'s commitment, and ${hand.name} is linked to it. Discard or cancel those first. Nothing was deleted.`,
    ],
    'S4-1: words, not the database error'
  );

  // A reduction recorded with no entry: on a grant paid on approval only,
  // and not before the board's day.
  const recorded = async (grant: string, date: string) => {
    const d = await fyo.doc.getDoc(ModelNameEnum.Grant, grant, {
      skipDocumentCache: true,
    });
    await d.append('entries', {
      kind: 'reduction',
      journalEntry: null,
      amount: fyo.pesa(100),
      date,
    } as Any);
    await d.sync();
  };
  t.deepEqual(
    await refusal(recorded(g, '2026-06-01')),
    [
      'GRANT_RECORDED_REDUCTION',
      `Grant ${g} is booked as payable (${out.grant.commitment}), so a reduction of it is an entry: draft it with draft_grant_reduction. Nothing was saved.`,
    ],
    'not on a grant booked as payable'
  );
  const atOnce = await run(
    'draft_grant',
    grantArgs({
      grantee: CLINIC,
      purpose: 'Free dental clinic days, spring 2026',
      approvedOn: '2026-04-01',
      amount: '4000',
      bookPayable: false,
    })
  );
  t.deepEqual(
    await refusal(recorded(atOnce.grant.grant, '2026-03-31')),
    [
      'GRANT_RECORDED_REDUCTION',
      "A reduction recorded without an entry is for a grant paid on approval, for more than 0, dated on or after the board's approval (2026-04-01). Nothing was saved.",
    ],
    "not before the board's day"
  );
  t.end();
});

test('draft_grant: a refusal after the record is saved takes the record back too', async (t) => {
  const fyo = await company();
  const { run } = tools(fyo);
  const [payable] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountNumber: '2500' },
  })) as Any[];
  await fyo.db.update('Account', { name: payable.name, disabled: true });
  const grants = await count(fyo, ModelNameEnum.Grant);
  const refused = await refusal(run('draft_grant', grantArgs()));
  t.ok(
    refused,
    `the commitment can't be drafted on a disabled 2500: ${JSON.stringify(
      refused
    )}`
  );
  t.equal(
    await count(fyo, ModelNameEnum.Grant),
    grants,
    'and no grant is left without its commitment'
  );
  t.end();
});

test('cleanup', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
