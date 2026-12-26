/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
/**
 * Issue 309: the two tools. What a comparison says, what it refuses, what it
 * keeps, and that it changes nothing in the books. Made-up companies (rule 9).
 */
import fs from 'fs';
import type { Fyo } from 'fyo';
import os from 'os';
import path from 'path';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import {
  compareAgain,
  getComparison,
  keepComparison,
} from '../oldBooks/comparisons';
import {
  keptSourcesDir,
  putBackSources,
  setSourcesDir,
} from '../sources/store';

const DAY = '2027-01-01';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-old-books-'));
const opened: Fyo[] = [];
let seq = 0;

async function company(organizationType = 'tt133') {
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
  setSourcesDir(path.join(root, `c${opened.length}`, 'sources'));
  return fyo;
}
const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as any;
const write = (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  read(fyo, tool, {
    idempotencyKey: `old-books-${++seq}`,
    agentId: 'old-books',
    reason: 'test',
    ...input,
  });
const post = async (fyo: Fyo, name: string) =>
  await (await fyo.doc.getDoc('JournalEntry', name)).submit();
const compare = (fyo: Fyo, trialBalance: string, more = {}) =>
  write(fyo, 'compare_old_trial_balance', {
    openingDay: DAY,
    trialBalance,
    fileName: 'CDSPS 2026.csv',
    ...more,
  });
async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const x = e as any;
    return String(x.details?.reason ?? x.details?.field ?? x.code);
  }
  return 'not refused';
}
const count = async (fyo: Fyo, table: string) =>
  (await fyo.db.getAllRaw(table, { fields: ['name'] })).length;

const sheet = (balances: Record<string, string>) =>
  Object.entries(balances)
    .map(([code, n]) => {
      const sides = n.startsWith('-') ? ['', n.slice(1)] : [n, ''];
      return [code, `Cũ ${code}`, ...sides, '', '', ...sides].join(',');
    })
    .join('\n');
const HEAD = 'Bảng cân đối số phát sinh\nTừ 01/01/2026 đến 31/12/2026\n';
const OLD = HEAD + sheet({ 1111: '700', 131: '300', 4111: '-1000' });

test('309: compared, kept and read again', async (t) => {
  const fyo = await company();
  t.deepEqual(
    await read(fyo, 'get_old_trial_balance_comparison', {}),
    { comparison: null, comparisons: [] },
    'none yet'
  );
  t.equal(await refusal(compare(fyo, OLD)), 'NO_OPENING');
  const { document } = await write(fyo, 'import_opening_balances', {
    date: DAY,
    content: OLD,
  });
  t.equal(await refusal(compare(fyo, OLD)), 'OPENING_NOT_POSTED');
  t.equal(await count(fyo, 'OldBooksComparison'), 0, 'neither is kept');
  await post(fyo, document);

  const books = [
    await count(fyo, 'JournalEntry'),
    await count(fyo, 'AccountingLedgerEntry'),
  ];
  const key = { idempotencyKey: 'old-books-once' };
  const c = await compare(fyo, OLD, key);
  t.equal(c.outcome, 'MATCHES');
  t.deepEqual(c.differences, []);
  t.deepEqual(c.openingEntries, [document]);
  t.deepEqual(c.heading.length, 2, 'the title rows');
  t.equal(c.fileTotals.closingDebit, '1000.00', 'for whoever has the paper');
  t.equal(c.fileTotals.closingCredit, '1000.00');
  t.equal(c.notProven.length, 7, 'what it doesn’t prove');
  t.deepEqual(c.changedSince, []);
  t.equal(c.file.givenBy, 'old-books');
  t.ok(c.file.isKept, 'with the file');
  t.deepEqual(
    [
      await count(fyo, 'JournalEntry'),
      await count(fyo, 'AccountingLedgerEntry'),
    ],
    books,
    'nothing in the books changed'
  );
  await compare(fyo, OLD, key);
  t.equal(await count(fyo, 'OldBooksComparison'), 1, 'the same call once');

  const [call] = (await fyo.db.getAllRaw('AgentToolCall', {
    fields: ['request'],
    filters: { tool: 'compare_old_trial_balance', status: 'completed' },
  })) as { request: string }[];
  t.ok(call.request.includes(`sha256:${c.file.sha256}`), 'its hash in the log');
  t.notOk(call.request.includes('Cũ 1111'), 'not the file');

  const { name } = await write(fyo, 'create_draft_journal_entry', {
    date: '2026-12-30',
    lines: [
      { account: '1111', debit: '5' },
      { account: '331', credit: '5' },
    ],
  });
  await post(fyo, name);
  const was = await read(fyo, 'get_old_trial_balance_comparison', {});
  t.equal(was.comparison.outcome, 'MATCHES', 'what was found that day');
  t.deepEqual(was.comparison.changedSince, ['posted'], 'and that it is old');

  const id = await compareAgain(fyo, {
    comparison: c.comparison,
    by: 'Chủ DN Mẫu',
    callKey: 'again-1',
  });
  const now = await getComparison(fyo, id);
  t.equal(now.outcome, 'DOES_NOT_MATCH');
  if (now.kind !== 'opening') throw new Error('another kind');
  t.deepEqual(
    now.differences.map((d) => [d.code, d.old, d.pacioli, d.unexplained]),
    [
      ['1111', '700.00', '705.00', '5.00'],
      ['331', null, '-5.00', '-5.00'],
    ]
  );
  t.deepEqual(now.postedBefore, { rows: 2, first: '2026-12-30' });
  t.equal(now.comparedBy, 'Chủ DN Mẫu');
  t.equal(now.file.givenBy, 'old-books', 'who gave the file stays');
  t.equal(
    await keepComparison(fyo, {
      day: DAY,
      fileName: 'x.csv',
      content: OLD,
      given: { delimiter: ',', foreignBalances: [], headingConfirmed: false },
      by: 'x',
      callKey: 'again-1',
    }),
    id,
    'a call that was cut short and is sent again finds what it kept'
  );
  const all = await read(fyo, 'get_old_trial_balance_comparison', {
    comparison: c.comparison,
  });
  t.equal(all.comparison.comparison, c.comparison, 'the one asked for');
  t.deepEqual(
    all.comparisons.map((x: any) => [x.outcome, x.changedSince.length]),
    [
      ['DOES_NOT_MATCH', 0],
      ['MATCHES', 1],
    ],
    'both, the newest first'
  );

  // Someone changes the file in the company's folder.
  const dir = path.join(root, 'c1', 'sources');
  const stored = path.join(dir, (await getComparison(fyo, id)).file.sha256);
  const bytes = fs.readFileSync(stored);
  fs.appendFileSync(stored, '\n1388,Phải thu khác,1,,,,1,');
  t.equal(
    await refusal(
      compareAgain(fyo, { comparison: id, by: 'x', callKey: 'again-3' })
    ),
    'FILE_MISSING',
    'never another file than the one it was compared with'
  );
  fs.writeFileSync(stored, bytes);

  // The company file comes back from a backup, its folder doesn't.
  const kept = keptSourcesDir(fyo);
  fs.mkdirSync(path.dirname(kept), { recursive: true });
  fs.renameSync(dir, kept);
  t.equal((await getComparison(fyo, id)).file.isKept, false);
  t.equal(
    await refusal(
      compareAgain(fyo, { comparison: id, by: 'x', callKey: 'again-2' })
    ),
    'FILE_MISSING'
  );
  t.deepEqual((await putBackSources(fyo)).putBack, [c.file.sha256]);
  t.ok((await getComparison(fyo, id)).file.isKept, 'and the file with it');
  t.end();
});

test('309: a file that isn’t whole, or isn’t this one', async (t) => {
  const fyo = await company();
  const { document } = await write(fyo, 'import_opening_balances', {
    date: DAY,
    content: OLD,
  });
  await post(fyo, document);
  const rows = OLD.split('\n');

  const short = await compare(
    fyo,
    rows.filter((r) => !/^131/.test(r)).join('\n')
  );
  t.equal(short.outcome, 'DOES_NOT_MATCH');
  t.deepEqual(
    short.fileProblems.map((p: any) => [p.kind, p.part, p.by]),
    [
      ['sides', 'opening', '-300.00'],
      ['sides', 'closing', '-300.00'],
    ],
    'by how much'
  );
  t.deepEqual(
    short.differences.map((d: any) => [d.code, d.old, d.unexplained]),
    [['131', null, '300.00']],
    'and what Pacioli has'
  );

  const broken = await compare(
    fyo,
    OLD.replace('131,Cũ 131,300', '131,Cũ 131,3oo')
  );
  t.equal(broken.outcome, 'DOES_NOT_MATCH');
  t.ok(
    broken.fileProblems.some(
      (p: any) => p.kind === 'unreadable' && p.code === '131'
    ),
    'the row is named'
  );

  // Closing before the movements.
  const other =
    'x\n1111,Tiền,500,,700,,200,\n131,Phải thu,100,,300,,200,\n4111,Vốn,,600,,1000,,400';
  t.equal(await refusal(compare(fyo, other)), 'OTHER_LAYOUT');
  t.equal(await refusal(compare(fyo, 'nothing,here')), 'trialBalance');

  const lastYear = OLD.replace(/2026/g, '2025');
  t.equal(await refusal(compare(fyo, lastYear)), 'ASK_FIRST', 'another year');
  t.equal(
    await refusal(compare(fyo, `Đơn vị: nghìn đồng\n${OLD}`)),
    'ASK_FIRST',
    'in thousands'
  );
  const noDay = OLD.replace(/Từ .*\n/, 'Kỳ này\n');
  t.equal(await refusal(compare(fyo, noDay)), 'ASK_FIRST', 'it names no day');
  const opening = OLD.replace(/Từ .*\n/, 'Tại ngày 01/01/2027\n');
  t.equal(
    await refusal(compare(fyo, opening)),
    'ASK_FIRST',
    'the opening day itself: these may be another day’s balances'
  );
  const sure = await compare(fyo, lastYear, { headingConfirmed: true });
  t.equal(sure.outcome, 'MATCHES', 'after the Human said so');
  t.ok(sure.file.headingConfirmed, 'which it keeps');
  t.equal(
    await refusal(compare(fyo, OLD, { openingDay: '2027-02-01' })),
    'ASK_FIRST'
  );
  t.equal(
    await refusal(compare(fyo, OLD, { fileName: '../x.csv' })),
    'fileName'
  );
  t.equal(await count(fyo, 'OldBooksComparison'), 3, 'only the results');
  t.end();
});

test('309: foreign currency', async (t) => {
  const fyo = await company();
  const old = sheet({ 1111: '700', '1122-01': '2500', 4111: '-3200' });
  await write(fyo, 'import_chart_from_trial_balance', {
    content: old,
    currencies: [{ code: '1122-01', currency: 'USD' }],
  });
  const usd = (foreign: string, code = '1122-01', currency = 'USD') => ({
    foreignBalances: [{ code, currency, foreign }],
  });
  const { document } = await write(fyo, 'import_opening_balances', {
    date: DAY,
    content: old,
    ...usd('0.1'),
  });
  await post(fyo, document);

  const without = await compare(fyo, old);
  t.equal(without.outcome, 'MATCHES', 'the đồng do');
  t.deepEqual(
    without.foreign,
    {
      compared: [],
      notCompared: [{ code: '1122-01', currency: 'USD', pacioli: '0.10' }],
    },
    'and it says that the dollars weren’t compared'
  );
  const right = await compare(fyo, old, usd('0.1'));
  t.equal(right.outcome, 'MATCHES');
  t.deepEqual(right.foreign.notCompared, []);
  const wrong = await compare(fyo, old, usd('0.2'));
  t.equal(wrong.outcome, 'DOES_NOT_MATCH');
  t.equal(wrong.foreign.compared[0].difference, '-0.10');
  t.deepEqual(wrong.differences, [], 'the đồng still agree');
  const nowhere = await compare(fyo, old, usd('3', '1112'));
  t.equal(nowhere.outcome, 'DOES_NOT_MATCH', 'Pacioli has none there');
  t.equal(
    await refusal(compare(fyo, old, usd('0.1', '1122-01', 'EUR'))),
    'foreignBalances'
  );
  t.end();
});

test('309: moved from Circular 200', async (t) => {
  const fyo = await company('tt99');
  const out = await write(fyo, 'create_draft_opening_from_tt200', {
    date: DAY,
    balances: [
      { account: '1111', debit: '400' },
      { account: '441', credit: '300' },
      { account: '4212', credit: '100' },
    ],
  });
  await post(fyo, out.document);
  const old = sheet({ 1111: '400', 441: '-300', 4212: '-100' });
  const c = await compare(fyo, old);
  t.equal(c.outcome, 'MATCHES');
  t.ok(
    c.otherCodes.some((m: any) => m.from === '441' && m.to === '4118'),
    'where it is now'
  );
  const [call] = (await fyo.db.getAllRaw('AgentToolCall', {
    fields: ['name'],
    filters: { tool: 'create_draft_opening_from_tt200' },
  })) as { name: string }[];
  await fyo.db.delete('AgentToolCall', call.name);
  t.equal(await refusal(compare(fyo, old)), 'CODES_CHANGED', 'never guessed');
  t.end();
});

test('close', async () => {
  setSourcesDir(null);
  for (const fyo of opened) await fyo.close();
  fs.rmSync(root, { recursive: true, force: true });
});
