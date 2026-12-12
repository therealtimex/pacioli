/**
 * v121 (#124, lead's decision 12-12), on synthetic companies only:
 * get_period_close_check keeps `ready` operational (drafts, approvals, bank
 * lines, balanced) and says apart what the period's statements leave out.
 *
 * - A Circular 133 company, October 2026: a sale on 5111 and a purchase on
 *   611, nothing open: ready, and one warning for 611 with B02-DNN's
 *   leftOut amount; B02-DNN's 60 less the books' income less expenses is
 *   611's amount (the B01/B02 gap it explains). The words say the way out,
 *   in Vietnamese and English.
 * - 611 allocated (a journal entry moving it to 632): no warning, still
 *   ready.
 * - A company outside Vietnam: no statementCompleteness key.
 * - The review's October scenario (scenario.mjs, 2026-10, the default
 *   seed), over HTTP, on a fresh Vietnam company: the warning for 611 is
 *   B02-DNN's leftOut for 611, and the gap between B02-DNN's 60 and the
 *   books' profit.
 *
 * All names and figures are made up (shared rule 9).
 */
import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Fyo } from 'fyo';
import { startServer, RunningServer } from 'server/app';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { promisify } from 'util';
import {
  closeTestFyo,
  getTestFyo,
  getTestSetupWizardOptions,
} from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const run = promisify(execFile);
const APPROVER_TOKEN = 'test-approver-token-close124-0123456789';
const AGENT_TOKEN = 'test-agent-token-close124-0123456789ab';
const OCT = { fromDate: '2026-10-01', toDate: '2026-10-31' };
const approve = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};

function helpers(fyo: Fyo, prefix: string) {
  let seq = 0;
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `${prefix}-${tool}-${++seq}`,
      agentId: 'close-124-agent',
      reason: 'close check statements test',
      ...input,
    });
  const post = async (date: string, ref: string, lines: Any[]) => {
    const name = (
      await write('create_draft_journal_entry', {
        date,
        referenceNumber: ref,
        userRemark: `synthetic ${ref}`,
        lines,
      })
    ).name as string;
    const req = await write('request_batch_approval', {
      documents: [{ schemaName: 'JournalEntry', name }],
    });
    await decideBatch(fyo, req.batch.id, approve, APPROVER_TOKEN);
    const out = await write('submit_batch', { batchId: req.batch.id });
    if (out.posted !== 1) throw new Error(JSON.stringify(out.stoppedAt));
    return name;
  };
  return { read, write, post };
}

const vn = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(vn, __filename, { fiscalYear: 2026 });
const V = helpers(vn, 'vn124');

const line = (form: Any, code: string) =>
  form.lines.find((l: Any) => l.code === code)?.amounts.current;

test('TT133, October: sales on 5111, purchases on 611, nothing open: ready, and a warning for 611 with B02-DNN’s leftOut', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  await V.post('2026-10-05', 'SALE-OCT', [
    { account: '1111', debit: '481033' },
    { account: '5111', credit: '481033' },
  ]);
  await V.post('2026-10-12', 'PURCH-611', [
    { account: '611', debit: '560525' },
    { account: '331', credit: '560525' },
  ]);
  const check = await V.read('get_period_close_check', OCT);
  const b02 = await V.read('get_statutory_form', {
    form: 'VN-B02-DNN',
    ...OCT,
  });
  const pl = await V.read('get_profit_and_loss', {
    ...OCT,
    periodicity: 'yearly',
  });
  const sc = check.statementCompleteness;
  const w611 = sc.warnings.find((w: Any) => w.account === '611');
  t.deepEqual(
    [
      check.ready,
      sc.forms,
      sc.complete,
      sc.warnings.map((w: Any) => [
        w.form,
        w.account,
        w.amount,
        w.profitEffect,
      ]),
      b02.leftOut
        .filter((l: Any) => l.column === 'current')
        .map((l: Any) => l.balance),
      Number(line(b02, '60')) - Number(pl.netProfit.total),
    ],
    [
      true,
      [
        { form: 'VN-B02-DNN', ...OCT },
        { form: 'VN-B01a-DNN', asOf: OCT.toDate },
      ],
      false,
      [['VN-B02-DNN', '611', '560525.00', '560525.00']],
      ['560525.00'],
      560525,
    ],
    'ready (nothing open); one warning: 611, B02-DNN’s leftOut, the gap between B02’s 60 and the books’ profit'
  );
  t.ok(
    w611.words.en.startsWith(
      `VN-B02-DNN leaves out ${
        w611.label.startsWith('611') ? w611.label : `611 (${w611.label})`
      }, `
    ) &&
      // The number once: a stored name already carries it.
      !w611.words.en.includes('611 (611') &&
      !w611.words.local.includes('611 (611') &&
      w611.words.en.includes(
        '560,525 VND in this period, so its profit is 560,525 VND higher'
      ) &&
      w611.words.en.includes('VN-B01a-DNN') &&
      w611.words.en.endsWith(
        'Allocate or close 611 before relying on the profit.'
      ) &&
      w611.words.local.includes(
        '560.525 VND trong kỳ, nên lợi nhuận cao hơn 560.525 VND'
      ) &&
      w611.words.local.endsWith(
        'Hãy phân bổ hoặc kết chuyển tài khoản 611 trước khi dựa vào số lợi nhuận.'
      ) &&
      !/#\d|null|undefined|\{/.test(w611.words.en + w611.words.local),
    `the words, en and vi: ${w611.words.en} | ${w611.words.local}`
  );
  t.end();
});

test('611 allocated to 632: the warning clears; still ready', async (t) => {
  await V.post('2026-10-31', 'K/C 611', [
    { account: '632', debit: '560525' },
    { account: '611', credit: '560525' },
  ]);
  const check = await V.read('get_period_close_check', OCT);
  t.deepEqual(
    [
      check.ready,
      check.statementCompleteness.complete,
      check.statementCompleteness.warnings,
      'unread' in check.statementCompleteness,
    ],
    [true, true, [], false],
    'complete, no warning, ready'
  );
  t.end();
});

test('611 a year earlier (B02’s comparative column) is not this period’s: still complete', async (t) => {
  await V.post('2025-10-15', 'PN 611 2025', [
    { account: '611', debit: '1000' },
    { account: '331', credit: '1000' },
  ]);
  await V.post('2025-11-10', 'K/C 611 2025', [
    { account: '632', debit: '1000' },
    { account: '611', credit: '1000' },
  ]);
  const b02 = await V.read('get_statutory_form', {
    form: 'VN-B02-DNN',
    ...OCT,
  });
  const check = await V.read('get_period_close_check', OCT);
  t.deepEqual(
    [
      b02.leftOut
        .filter((l: Any) => l.column !== 'current')
        .map((l: Any) => l.balance),
      check.statementCompleteness.complete,
      check.statementCompleteness.warnings,
    ],
    [['1000.00'], true, []],
    'the comparative leaves out 611 (1,000); the check reads the period only'
  );
  t.end();
});

test('close', async () => {
  await closeTestFyo(vn, __filename);
});

const us = getTestFyo({ postingGate: approvalsPostingGate });
test('a company outside Vietnam: no statementCompleteness key', async (t) => {
  await setupInstance(
    ':memory:',
    { ...getTestSetupWizardOptions(), country: 'United States' },
    us
  );
  const check = (await invokeAgentTool(us, 'get_period_close_check', OCT))
    .result as Any;
  t.deepEqual(
    ['statementCompleteness' in check, check.ready],
    [false, true],
    'absent; the answer as before'
  );
  await closeTestFyo(us, __filename);
  t.end();
});

/* The review's October scenario, over HTTP. */
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-close124-'));
const dbPath = path.join(tmpDir, 'close124.books.db');
const root = path.resolve(__dirname, '..', '..');
const scenario = path.join(root, 'agent-tools', 'scenario.mjs');
let server: RunningServer | undefined;
const tool = async (name: string, input: Record<string, unknown>) => {
  const res = await fetch(`${server!.url}/api/agent-tools/${name}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${AGENT_TOKEN}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  return ((await res.json()) as Any).result;
};

test('the review’s October scenario (scenario.mjs 2026-10, default seed, a fresh Vietnam company): the warning is B02-DNN’s leftOut for 611 and the B02 gap', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  server = await startServer({
    port: 0,
    dbPath,
    newCompany: {
      companyName: 'Công ty TNHH Kịch Bản Tháng Mười',
      country: 'Vietnam',
    },
  });
  try {
    await run(
      process.execPath,
      [scenario, '--base-url', server.url, '--month', '2026-10', '--quiet'],
      {
        maxBuffer: 16 * 1024 * 1024,
        env: {
          ...process.env,
          PACIOLI_APPROVER_TOKEN: APPROVER_TOKEN,
          PACIOLI_AGENT_TOOL_TOKEN: AGENT_TOKEN,
        },
      }
    );
    const check = await tool('get_period_close_check', OCT);
    const b02 = await tool('get_statutory_form', {
      form: 'VN-B02-DNN',
      ...OCT,
    });
    const pl = await tool('get_profit_and_loss', {
      ...OCT,
      periodicity: 'yearly',
    });
    const left611 = b02.leftOut.find(
      (l: Any) => l.column === 'current' && /^611/.test(l.account)
    );
    const sc = check.statementCompleteness;
    const w = sc.warnings.find((x: Any) => x.account === '611');
    const gap = Math.round(
      (Number(line(b02, '60')) - Number(pl.netProfit.total)) * 100
    );
    t.ok(
      left611 && Number(left611.balance) > 0,
      `611 left out: ${left611?.balance}`
    );
    t.deepEqual(
      [
        sc.complete,
        sc.warnings.filter((x: Any) => x.form === 'VN-B02-DNN').length,
        [w.form, w.amount, w.profitEffect],
        gap,
      ],
      [
        false,
        b02.leftOut.filter((l: Any) => l.column === 'current').length,
        ['VN-B02-DNN', left611.balance, left611.balance],
        Math.round(Number(left611.balance) * 100),
      ],
      'one B02 warning per leftOut account; 611’s amount is B02’s leftOut and the gap between its 60 and the books’ profit'
    );
  } finally {
    await server.close();
    server = undefined;
  }
  t.end();
});
