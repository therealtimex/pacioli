/**
 * Issue 138 (task vn9; Q-111-b): a household business has no year start
 * (4212 to 4211).
 *
 * - The close drafts none, get_period_close_check doesn't miss one, and
 *   asking for it alone is refused in words.
 * - One drafted before this (by an older version) is named with its way
 *   out, on the approval and in the check: not posted, and not stuck.
 * - A household that becomes an enterprise moves 4212's whole balance at
 *   the first year start after, and B01 reads the owner's withdrawals with
 *   their capital.
 * - An enterprise (TT133) is as before.
 *
 * Synthetic names and amounts only (rule 9).
 */
import { Fyo } from 'fyo';
import { yearStartTransfer } from 'models/closing/yearEnd';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { decideApproval, describeApproval, getApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { approvalsPostingGate } from '../postingGate';
import { approvedEarlier } from './approvedEarlier';

pinClock('2028-06-30T10:00:00+07:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-vn9ys-0123456789';
process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
const approve = {
  decision: 'approve' as const,
  approverId: 'chu',
  approverKind: 'human' as const,
  reason: 'ok',
};
let seq = 0;

async function company(name: string, organizationType: string) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: name,
      bankName: 'NH Thử',
      country: 'Vietnam',
      currency: 'VND',
      organizationType,
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as Any),
    fyo
  );
  return fyo;
}
const read = async (fyo: Fyo, tool: string, input: Any) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (fyo: Fyo, tool: string, input: Any) =>
  read(fyo, tool, {
    idempotencyKey: `vn9-ys-${++seq}`,
    agentId: 'agent',
    reason: 'year start test',
    ...input,
  });
const refused = async (fn: () => Promise<unknown>): Promise<Any> => {
  try {
    await fn();
  } catch (e) {
    return e;
  }
  return null;
};
async function post(fyo: Fyo, names: string[]) {
  const req = await write(fyo, 'request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  await decideBatch(fyo, req.batch.id, approve, TOKEN);
  const out = await write(fyo, 'submit_batch', { batchId: req.batch.id });
  if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
}
async function je(fyo: Fyo, date: string, lines: [string, number][]) {
  const d = await write(fyo, 'create_draft_journal_entry', {
    date,
    userRemark: 'thử',
    lines: lines.map(([account, v]) => ({
      account,
      ...(v > 0 ? { debit: `${v}` } : { credit: `${-v}` }),
    })),
  });
  await post(fyo, [d.name]);
}
const sell = (fyo: Fyo, year: number, profit: number) =>
  je(fyo, `${year}-03-10`, [
    ['1121', profit],
    ['5111', -profit],
  ]);
const close = async (fyo: Fyo, year: number) => {
  const c = await write(fyo, 'create_draft_closing_entries', {
    toDate: `${year}-12-31`,
  });
  await post(
    fyo,
    c.drafts.map((d: Any) => d.name)
  );
  return c;
};
/** The draft an older version made: 4212 to 4211, on the first day. */
async function oldYearStart(fyo: Fyo, date: string, amount: number) {
  const name = (n: string) =>
    fyo.db
      .getAllRaw('Account', {
        fields: ['name'],
        filters: { accountNumber: n },
      })
      .then((r) => (r as Any[])[0].name as string);
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Closing Entry',
    date: dateFromISO(date),
    userRemark: `Kết chuyển lãi chưa phân phối, đầu năm ${date}`,
    accounts: [
      {
        account: await name('4212'),
        debit: fyo.pesa(amount),
        credit: fyo.pesa(0),
      },
      {
        account: await name('4211'),
        debit: fyo.pesa(0),
        credit: fyo.pesa(amount),
      },
    ],
  } as Any);
  await doc.sync();
  return doc.name as string;
}
const check = (fyo: Fyo, year: number) =>
  read(fyo, 'get_period_close_check', {
    fromDate: `${year}-01-01`,
    toDate: `${year}-12-31`,
  });

test('a household: no year start, not missed, refused when asked for', async (t) => {
  const fyo = await company('Hộ Thử YS', 'household');
  await sell(fyo, 2026, 600);
  const c = await close(fyo, 2026);
  t.notOk(c.yearStart, 'the close has none');
  t.notOk(
    c.entries.some((e: Any) => e.purpose === 'yearStart'),
    'nor drafts one'
  );
  t.deepEqual(
    (await check(fyo, 2026)).yearStart,
    { missing: [] },
    'none is missed'
  );
  t.equal(
    await yearStartTransfer(fyo, 2027),
    null,
    'no transfer to read for 2027'
  );
  const no = await refused(() =>
    write(fyo, 'create_draft_closing_entries', {
      toDate: '2026-12-31',
      yearStartOnly: true,
    })
  );
  t.equal(no?.details?.closingCode, 'CLOSING_YEAR_START_HOUSEHOLD');
  t.ok(
    /a household has no year start/.test(String(no?.message)),
    'refused in words'
  );
  await fyo.close();
  t.end();
});

test('a household’s year start draft from before: named, refused, discarded', async (t) => {
  const fyo = await company('Hộ Thử Chờ', 'household');
  await sell(fyo, 2026, 600);
  await close(fyo, 2026);

  // Waiting for approval.
  const waiting = await oldYearStart(fyo, '2027-01-01', 600);
  const ys = (await check(fyo, 2026)).yearStart;
  t.deepEqual(
    ys.notNeeded.map((n: Any) => [n.name, n.date]),
    [[waiting, '2027-01-01']],
    'the close check names it'
  );
  t.ok(/discard_draft/.test(ys.notNeeded[0].words), 'with its way out');
  const ask = () =>
    write(fyo, 'request_approval', {
      schemaName: 'JournalEntry',
      name: waiting,
    });
  t.match(
    String((await refused(ask))?.message),
    /a household has no year start/,
    'asked for now: refused, with the reason'
  );
  const req = await approvedEarlier(ask);
  const id = req.approval?.id ?? req.id;
  const view = (await describeApproval(fyo, (await getApproval(fyo, id))!, {
    checkPosting: true,
  })) as Any;
  t.equal(
    view.closingStale?.code,
    'CLOSING_YEAR_START_HOUSEHOLD',
    'the approval says it won’t post'
  );
  const decision = await refused(() => decideApproval(fyo, id, approve, TOKEN));
  t.ok(
    /a household has no year start/.test(String(decision?.message)),
    'it can’t be approved by mistake'
  );
  t.ok(
    String(decision?.message).endsWith(
      `Once ${id} is rejected, the agent discards ${waiting}.`
    ),
    `nothing is drafted in its place: ${String(decision?.message)}`
  );
  const held = await refused(() =>
    write(fyo, 'discard_draft', { schemaName: 'JournalEntry', name: waiting })
  );
  t.equal(
    held?.details?.draftCode,
    'DRAFT_IN_APPROVAL',
    'a waiting one is rejected first'
  );
  await decideApproval(fyo, id, { ...approve, decision: 'reject' }, TOKEN);
  await write(fyo, 'discard_draft', {
    schemaName: 'JournalEntry',
    name: waiting,
  });
  t.notOk(await fyo.db.exists('JournalEntry', waiting), 'discarded');
  t.deepEqual((await check(fyo, 2026)).yearStart, { missing: [] }, 'and gone');
  await fyo.close();
  t.end();
});

const typeChange = (fyo: Fyo, on: string, fromType: string, toType: string) =>
  fyo.doc
    .getNewDoc('OrganizationTypeChange', {
      effectiveFrom: on,
      fromType,
      toType,
      approverId: 'chu',
      reason: 'thử',
    } as Any)
    .sync()
    .then(() =>
      fyo.singles.AccountingSettings!.setAndSync('organizationType', toType)
    );

test('one already approved: the rest of its batch posts, it doesn’t, and it can be discarded', async (t) => {
  // Approved while the company had a year start; a household when it posts.
  const fyo = await company('Hộ Thử Đã Duyệt', 'tt133');
  await sell(fyo, 2026, 600);
  const c = await write(fyo, 'create_draft_closing_entries', {
    toDate: '2026-12-31',
  });
  const names = c.drafts.map((d: Any) => d.name) as string[];
  const req = await write(fyo, 'request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  await decideBatch(fyo, req.batch.id, approve, TOKEN);
  await typeChange(fyo, '2027-01-01', 'tt133', 'household');
  const out = await write(fyo, 'submit_batch', { batchId: req.batch.id });
  const ys = names[names.length - 1];
  t.equal(out.posted, names.length - 1, 'the closing entries post');
  t.ok(
    /a household has no year start/.test(JSON.stringify(out.stoppedAt)) &&
      JSON.stringify(out.stoppedAt).includes(ys),
    'the year start stops, saying why'
  );
  await write(fyo, 'discard_draft', { schemaName: 'JournalEntry', name: ys });
  t.notOk(await fyo.db.exists('JournalEntry', ys), 'and is discarded');
  await fyo.close();
  t.end();
});

test('a batch waiting when the company became a household: the year start goes, the rest is asked for again', async (t) => {
  const fyo = await company('Hộ Thử Lô Chờ', 'tt133');
  await sell(fyo, 2026, 600);
  const c = await write(fyo, 'create_draft_closing_entries', {
    toDate: '2026-12-31',
  });
  const names = c.drafts.map((d: Any) => d.name) as string[];
  const ys = names[names.length - 1];
  const ask = async (list: string[]) =>
    (
      await write(fyo, 'request_batch_approval', {
        documents: list.map((name) => ({ schemaName: 'JournalEntry', name })),
      })
    ).batch.id as string;
  const id = await ask(names);
  await typeChange(fyo, '2027-01-01', 'tt133', 'household');
  const no = await refused(() => decideBatch(fyo, id, approve, TOKEN));
  t.equal(no?.code, 'APPROVAL_STALE', 'it can’t be approved');
  t.equal(
    no?.details?.documents,
    names.length,
    'the page is told the batch holds others'
  );
  t.ok(
    String(no?.message).endsWith(
      `Once batch ${id} is rejected, the agent discards ${ys} and requests a new batch with the rest.`
    ),
    String(no?.message)
  );
  // Those words work.
  await decideBatch(fyo, id, { ...approve, decision: 'reject' }, TOKEN);
  await write(fyo, 'discard_draft', { schemaName: 'JournalEntry', name: ys });
  await post(fyo, names.slice(0, -1));
  // On its own in a batch: only the discard.
  const alone = await oldYearStart(fyo, '2027-01-01', 600);
  const one = await ask([alone]);
  const last = await refused(() => decideBatch(fyo, one, approve, TOKEN));
  t.ok(
    String(last?.message).endsWith(
      `Once batch ${one} is rejected, the agent discards ${alone}.`
    ),
    String(last?.message)
  );
  await fyo.close();
  t.end();
});

test('a household that becomes an enterprise: the whole balance moves, and B01', async (t) => {
  const fyo = await company('Hộ Thử Lên DN', 'household');
  await sell(fyo, 2026, 600);
  for (const [kind, amount] of [
    ['putIn', '50'],
    ['takenOut', '30'],
  ])
    await post(fyo, [
      (
        await write(fyo, 'create_draft_household_owner_money', {
          kind,
          amount,
          date: '2026-05-01',
          account: '1121',
        })
      ).journalEntry.name,
    ]);
  await close(fyo, 2026);
  await typeChange(fyo, '2027-07-01', 'household', 'tt133');
  t.deepEqual(
    (await check(fyo, 2026)).yearStart.missing,
    [],
    'the year start while it was a household is not missed'
  );
  await sell(fyo, 2027, 100);
  const c = await write(fyo, 'create_draft_closing_entries', {
    toDate: '2027-12-31',
  });
  t.deepEqual(
    [c.yearStart?.date, c.yearStart?.amount],
    ['2028-01-01', '700.00'],
    'the first one after moves both years’ results'
  );
  await post(
    fyo,
    c.drafts.map((d: Any) => d.name)
  );
  const b = await read(fyo, 'get_statutory_form', {
    form: 'VN-B01a-DNN',
    asOf: '2028-06-30',
  });
  const row = (code: string) =>
    b.lines.find((r: Any) => r.code === code)?.amounts.current;
  t.deepEqual(
    [row('411'), row('417'), row('400')],
    ['20.00', '700.00', '720.00'],
    'capital 411 is 50 put in less 30 taken out, once; 417 the results'
  );
  t.ok(
    b.checks.every((x: Any) => x.ties),
    'B01 ties'
  );
  const trial = await read(fyo, 'get_trial_balance', {
    fromDate: '2028-01-01',
    toDate: '2028-06-30',
  });
  t.ok(trial.balanced, 'the trial balance balances');
  // L-5: no form reads 4111-01 twice, or apart from 4111.
  const form = async (id: string) =>
    (
      await read(fyo, 'get_statutory_form', {
        form: id,
        fromDate: '2027-01-01',
        toDate: '2027-12-31',
      })
    ).lines as Any[];
  t.equal(
    (await form('VN-B09-DNN-V13')).find((l) => l.code === '1').amounts
      .periodOpening,
    '20.00',
    'the equity note opens at the same 20'
  );
  const b03 = await form('VN-B03-DNN');
  t.deepEqual(
    ['31', '35'].map((c) => b03.find((l) => l.code === c).amounts.comparative),
    ['50.00', '-30.00'],
    'last year’s cash flow: capital received, and paid to the owner'
  );
  await fyo.close();
  t.end();
});

test('an enterprise keeps its year start', async (t) => {
  const fyo = await company('DN Thử YS', 'tt133');
  await sell(fyo, 2026, 600);
  const c = await write(fyo, 'create_draft_closing_entries', {
    toDate: '2026-12-31',
  });
  t.deepEqual(
    [c.yearStart?.date, c.yearStart?.amount],
    ['2027-01-01', '600.00'],
    'drafted with the close'
  );
  await fyo.close();
  t.end();
});
