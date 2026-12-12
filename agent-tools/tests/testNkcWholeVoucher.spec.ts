import { parseCsv } from 'models/bank/csv';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { parseNkc } from '../imports/nkc';
import { invokeAgentTool } from '../invoke';
import { setupVnTestFyo } from './vnFixture';

const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename);
let sequence = 0;

interface JournalResult {
  created: number;
  existing: number;
  refusedCount: number;
  refused: { voucherNo: string; rows: number[]; message: string }[];
  badRows: { row: number }[];
  documents: { rows: number[] }[];
}

async function journal(
  lines: string[],
  dryRun = false
): Promise<JournalResult> {
  return (
    await invokeAgentTool(fyo, 'import_journal', {
      agentId: 'journal-test',
      reason: 'synthetic journal',
      idempotencyKey: `whole-voucher-${++sequence}`,
      layout: 'nkc',
      content: lines.join('\n'),
      dryRun,
    })
  ).result as JournalResult;
}

const date = '2025-01-05';
function pair(no: string, amount = '100', doc = '', description = 'Test') {
  const prefix = [date, no, doc, '', description, '', '', ''];
  return [
    [...prefix, '64227', '1111', amount, ''].join(','),
    [...prefix, '1111', '64227', '', amount].join(','),
  ];
}

function broken(no: string, when = '31/02/2025') {
  return [when, no, '', '', 'Test', '', '', '', '64227', '1111', '50', ''].join(
    ','
  );
}

test('a balanced subset never becomes a separate draft on correction', async (t) => {
  const [dr, cr] = pair('J1');
  const damaged = [dr, pair('J1', 'oops')[0], cr];
  const preview = await journal(damaged, true);
  const imported = await journal(damaged);
  t.equal(imported.created, 0, 'no draft for the good pair');
  t.equal(await fyo.db.count('JournalEntry'), 0);
  t.deepEqual(preview.refused, imported.refused);
  t.equal(imported.refusedCount, 1);
  t.equal(imported.refused[0]?.voucherNo, 'J1');
  t.deepEqual(imported.refused[0]?.rows, [1, 2, 3]);
  t.ok(/row 2.*oops/i.test(imported.refused[0]?.message));
  t.equal(imported.badRows[0].row, 2);
  const fixed = [dr, cr, ...pair('J1', '50')];
  t.equal((await journal(fixed)).created, 1);
  t.equal((await journal(fixed)).existing, 1);
  t.equal(await fyo.db.count('JournalEntry'), 1, 'only the corrected voucher');
  t.equal(await fyo.db.count('AccountingLedgerEntry'), 0);
});

test('a uniquely numbered adjacent voucher owns the broken date', async (t) => {
  const lines = [broken('J2'), ...pair('J2'), broken('J2', ''), ...pair('J3')];
  const preview = await journal(lines, true);
  const out = await journal(lines);
  t.deepEqual(preview.refused, out.refused);
  t.equal(out.created, 1);
  t.deepEqual(
    out.documents.map((d) => d.rows),
    [[5, 6]]
  );
  t.deepEqual(out.refused[0]?.rows, [1, 2, 3, 4]);
  t.equal(out.refused[0]?.voucherNo, 'J2');
  t.ok(/row 1.*row 4/i.test(out.refused[0]?.message));
});

test('a damaged document date inside a voucher refuses it whole; the corrected file drafts once', async (t) => {
  const before = await fyo.db.count('JournalEntry');
  const ledger = await fyo.db.count('AccountingLedgerEntry');
  const [dr, cr] = pair('J12', '100', '05/01/2025');
  const [dr50, cr50] = pair('J12', '50', '05/01/2025');
  const damaged = [dr, cr, dr50.replace('05/01/2025', '31/02/2025'), cr50];
  const preview = await journal(damaged, true);
  const imported = await journal(damaged);
  t.deepEqual(preview.refused, imported.refused);
  t.equal(preview.created, 0);
  t.equal(imported.created, 0, 'no draft for the balanced rows 1-2');
  t.deepEqual(imported.refused[0]?.rows, [1, 2, 3, 4]);
  t.ok(/J12.*row 3.*31\/02\/2025/.test(imported.refused[0]?.message));
  t.equal(await fyo.db.count('JournalEntry'), before);
  const fixed = [dr, cr, dr50, cr50];
  t.equal((await journal(fixed)).created, 1);
  t.equal((await journal(fixed)).existing, 1, 'the replay drafts nothing');
  t.equal(await fyo.db.count('JournalEntry'), before + 1);
  t.equal(await fyo.db.count('AccountingLedgerEntry'), ledger);
});

test('unassigned voucher dates stop preview and import before any draft', async (t) => {
  const before = await fyo.db.count('JournalEntry');
  for (const lines of [
    [...pair('J4'), broken('')],
    [...pair('J4'), broken('J5')],
    [...pair('J4'), broken('J4'), ...pair('J4', '50', '', 'Other')],
    [...pair('J4'), broken('J5'), ...pair('J6'), ...pair('J5')],
    [...pair('J4'), broken('J4'), ...pair('J6'), ...pair('J4')],
  ]) {
    for (const dry of [true, false]) {
      try {
        await journal(lines, dry);
        t.fail(
          'a broken date without a unique adjacent voucher must stop the file'
        );
      } catch (error) {
        t.ok(
          error instanceof AgentToolError &&
            error.code === 'VALIDATION_ERROR' &&
            /row 3/i.test(error.message) &&
            /31\/02\/2025/.test(error.message),
          String(error)
        );
      }
    }
  }
  t.equal(await fyo.db.count('JournalEntry'), before);
});

test('grouping retains raw damaged document dates and only counts intact occurrences', (t) => {
  const read = (lines: string[]) =>
    parseNkc(parseCsv(lines.join('\n'))).vouchers;
  const good = pair('J7');
  const damaged = [...good, pair('J7', 'oops')[0]];
  const groups = read([...damaged, ...pair('J8'), ...good]);
  t.deepEqual(
    groups.map((v) => v.refusal?.rows),
    [[1, 2, 3], undefined, undefined]
  );
  t.equal(groups[2]?.sourceKey, read(good)[0].sourceKey);
  const docs = parseNkc(
    parseCsv(
      [
        ...pair('J7', '100', '31/02/2025'),
        ...pair('J7', '100', '32/02/2025'),
      ].join('\n')
    )
  );
  t.deepEqual(
    [docs.vouchers.length, docs.unassignedRows.map((r) => r.row)],
    [0, [1, 2, 3, 4]],
    'damaged document dates with no unique numbered voucher stop the file'
  );
  const [dr, cr] = pair('');
  const between = read([dr, broken('', date).replace('50,', '50,50'), cr]);
  t.deepEqual(
    between[0].refusal?.rows,
    [1, 2, 3],
    'an unnumbered dated row still uses the grouping fields'
  );
  const split = read([
    dr,
    broken('', date).replace('50,', '50,50').replace('Test', 'Other'),
    cr,
  ]);
  t.deepEqual(
    split.map((v) => v.refusal?.rows),
    [[1], [2], [3]],
    'a bad row of another voucher separates the runs'
  );
  t.end();
});

test('all damaged lines are reported before any write', async (t) => {
  const before = await fyo.db.count('JournalEntry');
  const lines = [...pair('J8'), broken('J9'), broken('J10')];
  try {
    await journal(lines);
    t.fail('ambiguous file');
  } catch (error) {
    t.ok(
      error instanceof AgentToolError &&
        /row 3.*row 4/i.test(error.message) &&
        /ngày ghi sổ/i.test(error.message)
    );
  }
  t.equal(await fyo.db.count('JournalEntry'), before);
  const onlyBad = await journal(pair('J11', 'oops'));
  t.equal(onlyBad.created, 0);
  t.equal(onlyBad.refused[0]?.voucherNo, 'J11');
  t.deepEqual(onlyBad.refused[0]?.rows, [1, 2]);
  t.ok(/J11.*Chứng từ.*row 1.*row 2/.test(onlyBad.refused[0]?.message));
});

closeTestFyo(fyo, __filename);
