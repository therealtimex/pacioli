/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 309: Pacioli's side of the comparison from real books, and what makes
 * a comparison out of date. Made-up companies (shared rule 9).
 */
import type { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { ZERO, formatUnits, parseUnits } from '../decimal';
import { invokeAgentTool } from '../invoke';
import { chartOf, movedSince, openingBooks, stampOf } from '../oldBooks/books';
import { compareOpening } from '../oldBooks/compareOpening';
import { readOldFile } from '../oldBooks/file';

const DAY = '2027-01-01';
const opened: Fyo[] = [];
let seq = 0;

async function company(organizationType: string) {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Sổ Cũ Mẫu (synthetic)',
    country: 'Vietnam',
    organizationType,
    fiscalYearStart: DAY,
    fiscalYearEnd: '2027-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}
const write = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `old-books-${++seq}`,
      agentId: 'old-books',
      reason: 'test',
      ...input,
    })
  ).result as any;
const post = async (fyo: Fyo, name: string) =>
  await (await fyo.doc.getDoc('JournalEntry', name)).submit();
const cancel = async (fyo: Fyo, name: string) =>
  await (await fyo.doc.getDoc('JournalEntry', name)).cancel();
const entry = async (fyo: Fyo, date: string, amount = 5) => {
  const { name } = await write(fyo, 'create_draft_journal_entry', {
    date,
    lines: [
      { account: '1111', debit: String(amount) },
      { account: '331', credit: String(amount) },
    ],
  });
  await post(fyo, name);
  return name;
};
/** Closing balances: they stood there all year. */
const sheet = (balances: Record<string, string>) =>
  Object.entries(balances)
    .map(([code, n]) => {
      const sides = n.startsWith('-') ? ['', n.slice(1)] : [n, ''];
      return [code, `Cũ ${code}`, ...sides, '', '', ...sides].join(',');
    })
    .join('\n');
const compare = async (fyo: Fyo, content: string) => {
  const books = await openingBooks(fyo, DAY);
  const result = compareOpening({
    file: readOldFile(content, await chartOf(fyo)),
    pacioli: books.balances,
    moves: books.moves,
    decimals: 0,
    isYearStart: true,
  });
  return {
    ...result,
    books,
    lines: result.differences.map((l) => `${l.code} ${formatUnits(l.rest, 0)}`),
  };
};

const OLD = sheet({
  1111: '700.4',
  131: '300',
  4111: '-900',
  4212: '-100.4',
});

test('309: from the draft of the opening entry to the balances', async (t) => {
  const fyo = await company('tt133');
  t.deepEqual((await openingBooks(fyo, DAY)).entries, [], 'nothing yet');
  const { document } = await write(fyo, 'import_opening_balances', {
    date: DAY,
    content: OLD,
  });
  const draft = await compare(fyo, OLD);
  t.deepEqual(draft.books.entries, [{ name: document, isPosted: false }]);
  t.equal(draft.outcome, 'DOES_NOT_MATCH', 'a draft isn’t in the books');
  await post(fyo, document);
  const c = await compare(fyo, OLD);
  t.equal(
    c.outcome,
    'MATCHES_APART_FROM_ROUNDING',
    `posted ${c.lines.join('; ')}`
  );
  t.equal(c.books.before, null);
  t.deepEqual(c.books.moves, []);

  const was = await stampOf(fyo, DAY);
  t.deepEqual(movedSince(was, await stampOf(fyo, DAY)), [], 'nothing since');
  t.equal(was.debit, '1000.00', 'the exact debit');
  const later = await entry(fyo, '2027-01-02');
  t.deepEqual(movedSince(was, await stampOf(fyo, DAY)), [], 'the day after');
  await cancel(fyo, later);
  t.deepEqual(movedSince(was, await stampOf(fyo, DAY)), [], 'nor its cancel');

  // Movements of the opening day aren't in the opening.
  await entry(fyo, DAY);
  t.deepEqual(movedSince(was, await stampOf(fyo, DAY)), ['posted']);
  t.equal((await compare(fyo, OLD)).outcome, 'MATCHES_APART_FROM_ROUNDING');

  const then = await stampOf(fyo, DAY);
  await cancel(fyo, document);
  t.deepEqual(movedSince(then, await stampOf(fyo, DAY)), ['cancelled']);
  t.deepEqual((await openingBooks(fyo, DAY)).entries, [], 'none any more');
  const again = await write(fyo, 'import_opening_balances', {
    date: DAY,
    content: OLD.replaceAll('300', '200').replaceAll('900', '800'),
  });
  await post(fyo, again.document);
  t.deepEqual(
    movedSince(then, await stampOf(fyo, DAY)),
    ['cancelled', 'posted'],
    'cancelled and imported again on the opening day'
  );
  const other = await compare(fyo, OLD);
  t.equal(other.outcome, 'DOES_NOT_MATCH');
  t.deepEqual(other.lines, ['131 -100', '4111 100']);

  const before = await stampOf(fyo, DAY);
  await createSubAccount(fyo, { parent: '242', code: '242-01', name: 'Mới' });
  t.deepEqual(movedSince(before, await stampOf(fyo, DAY)), ['accounts']);
  t.end();
});

test('309: the exact debit, and accounts without a number', async (t) => {
  const fyo = await company('tt133');
  const amounts = ['12345678901234.56', '0.0000001', '0.0000001', '7.45'];
  const [a, b] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false },
    limit: 2,
  })) as { name: string }[];
  for (const amount of amounts) {
    const doc = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: new Date(2026, 11, 31),
      accounts: [
        { account: a.name, debit: fyo.pesa(amount), credit: fyo.pesa(0) },
        { account: b.name, debit: fyo.pesa(0), credit: fyo.pesa(amount) },
      ],
    });
    await doc.sync();
    await doc.submit();
  }
  const was = await stampOf(fyo, DAY);
  const sum = amounts.reduce((n, x) => n + parseUnits(x)!, ZERO);
  t.equal(was.debit, formatUnits(sum), 'to the last digit');
  t.equal(was.debit, '12345678901242.0100002');

  const [root] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountNumber: null },
    limit: 1,
  })) as { name: string }[];
  await fyo.db.rename('Account', root.name, `${root.name} (mới)`);
  t.deepEqual(
    movedSince(was, await stampOf(fyo, DAY)),
    ['accounts'],
    'one without a number has another name'
  );
  t.end();
});

test('309: something posted before the opening day', async (t) => {
  const fyo = await company('tt133');
  const { document } = await write(fyo, 'import_opening_balances', {
    date: DAY,
    content: OLD,
  });
  await post(fyo, document);
  await entry(fyo, '2026-12-20', 7);
  const c = await compare(fyo, OLD);
  t.deepEqual(c.books.before, { rows: 2, first: '2026-12-20' });
  t.deepEqual(c.lines, ['1111 7', '331 -7'], 'only that is too much');
  t.end();
});

test('309: from Circular 200, by the mapping of its import', async (t) => {
  const fyo = await company('tt99');
  const old = {
    1111: '700',
    1388: '300',
    4111: '-600',
    441: '-300',
    4212: '-100',
  };
  const out = await write(fyo, 'create_draft_opening_from_tt200', {
    date: DAY,
    balances: Object.entries(old).map(([account, n]) => ({
      account,
      ...(n.startsWith('-') ? { credit: n.slice(1) } : { debit: n }),
    })),
    accountMap: [{ from: '4111', to: '41111' }],
    answers: { bccCapital: [{ from: '1388', amount: '120' }] },
  });
  await post(fyo, out.document);
  const c = await compare(fyo, sheet(old));
  t.equal(c.outcome, 'MATCHES', `on other codes ${c.lines.join('; ')}`);
  t.ok(
    c.moves.some((m) => m.from === '441' && m.to === '4118'),
    'and it says what is where'
  );
  // The kept answer is gone, not the opening.
  const [call] = (await fyo.db.getAllRaw('AgentToolCall', {
    fields: ['name'],
    filters: { tool: 'create_draft_opening_from_tt200' },
  })) as { name: string }[];
  await fyo.db.delete('AgentToolCall', call.name);
  t.ok((await openingBooks(fyo, DAY)).movesLost, 'then it can’t be compared');
  t.end();
});

test('309: from Circular 132, cost and depreciation apart', async (t) => {
  const fyo = await company('micro');
  const out = await write(fyo, 'create_draft_opening_from_tt132', {
    date: DAY,
    balances: [
      { tt132: '1111', amount: '700' },
      { tt132: '211', amount: '300', accumulatedDepreciation: '80' },
      { tt132: '4111', amount: '1000' },
    ],
  });
  await post(fyo, out.name);
  const c = await compare(
    fyo,
    sheet({ 1111: '700', 211: '300', 4111: '-1000' })
  );
  t.equal(
    c.outcome,
    'MATCHES',
    `211 and its depreciation ${c.lines.join('; ')}`
  );
  t.end();
});

test('309: a kept comparison can’t be changed or deleted', async (t) => {
  const fyo = opened[0];
  const name = 'OBC-test';
  await fyo.doc
    .getNewDoc(
      'OldBooksComparison',
      {
        name,
        kind: 'opening',
        day: new Date(2027, 0, 1),
        fileName: 'cdsps.csv',
        fingerprint: 'f'.repeat(64),
        outcome: 'MATCHES',
        given: '{}',
        result: '{}',
        stamp: '{}',
        comparedBy: 'old-books',
        callKey: 'k',
      },
      false
    )
    .sync();
  const doc = await fyo.doc.getDoc('OldBooksComparison', name);
  for (const [what, change] of [
    ['changed', () => doc.setAndSync('outcome', 'DOES_NOT_MATCH')],
    ['deleted', () => fyo.db.delete('OldBooksComparison', name)],
  ] as const)
    try {
      await change();
      t.fail(what);
    } catch (e) {
      t.equal((e as any).code, 'CONTROL_RECORD_IMMUTABLE', what);
    }
  const [row] = (await fyo.db.getAllRaw('OldBooksComparison', {
    fields: ['outcome'],
  })) as { outcome: string }[];
  t.equal(row.outcome, 'MATCHES', 'as it was');
  t.end();
});

test('close', async () => {
  for (const fyo of opened) await fyo.close();
});
