/**
 * Issue 269 (task co1): every statement a Vietnamese cooperative is given,
 * for years from 2025, says that it follows Circular 133 and not Circular
 * 71/2024: in the answer, the CSV and the PDF. No figure moves, and no other
 * company reads it. Synthetic companies only (rule 9).
 */
import { createHash } from 'crypto';
import { companyTodaySync } from 'models/companyTimeZone';
import test from 'tape';
import type { Fyo } from 'fyo';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { COOPERATIVE_STATEMENT_NOTE } from '../cooperativeStatements';
import { invokeAgentTool } from '../invoke';
import { taxIdLabel } from '../print/language';
import { packPrintModel, renderPack } from '../print/packPdf';
import { AGENT_TOOLS } from '../registry';
import { getBalanceSheetTool } from '../tools/statements';
import { handleViewRequest } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const { en, vi } = COOPERATIVE_STATEMENT_NOTE;
const opened: Fyo[] = [];

async function company(
  organizationType: string,
  year = 2026,
  start = `${year}-01-01`
) {
  const fyo = getTestFyo({});
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `HTX Báo Cáo ${opened.length} (synthetic)`,
    bankName: 'NH Mẫu',
    country: 'Vietnam',
    organizationType,
    fiscalYearStart: start,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return {
    fyo,
    read: async (tool: string, input: Record<string, unknown>) =>
      (await invokeAgentTool(fyo, tool, input)).result as Any,
  };
}

const range = (y: number) => ({ fromDate: `${y}-01-01`, toDate: `${y}-12-31` });
const asOf = (y: number) => `${y}-12-31`;
/** Every tool that gives a statement, with its call for a year. */
const STATEMENTS: [string, (y: number) => Record<string, unknown>][] = [
  ['get_profit_and_loss', range],
  ['get_balance_sheet', (y) => ({ date: asOf(y) })],
  ['get_cash_flow_statement', range],
  ['get_changes_in_equity', range],
  ['get_trial_balance_tt133', range],
  ['list_statutory_forms', (y) => ({ asOf: asOf(y) })],
  ['get_statutory_form', (y) => ({ form: 'VN-B01a-DNN', asOf: asOf(y) })],
  ['print_statutory_form', (y) => ({ form: 'VN-B01a-DNN', asOf: asOf(y) })],
  ['get_lender_pack', (y) => ({ testDate: asOf(y) })],
];

test('a cooperative: each statement says the rule it follows; no one else’s does', async (t) => {
  const coop = await company('cooperative');
  const firm = await company('tt133');
  const earlier = await company('cooperative', 2024);
  for (const [tool, call] of STATEMENTS) {
    const said = await coop.read(tool, call(2026));
    t.equal(said.cooperativeNote, en, `${tool}: said`);
    t.notOk(
      'cooperativeNote' in (await firm.read(tool, call(2026))),
      `${tool}: nothing to a company`
    );
    t.notOk(
      'cooperativeNote' in (await earlier.read(tool, call(2024))),
      `${tool}: nor for 2024`
    );
    t.ok(
      AGENT_TOOLS[tool].description.includes('`cooperativeNote`'),
      `${tool}: its description says so`
    );
    t.equal(
      AGENT_TOOLS[tool].description.includes('In a CSV it is the last line'),
      /profit|balance_sheet|cash_flow|equity|get_statutory/.test(tool),
      `${tool}: and where a CSV has it`
    );
  }
  t.equal(
    (await earlier.read('get_balance_sheet', { date: '2025-12-31' }))
      .cooperativeNote,
    en,
    'the same company from 2025 on'
  );
});

test('the files: a CSV’s last line and the PDF; the figures are the same', async (t) => {
  const { fyo, read } = await company('cooperative');
  const line = `"${vi} / ${en}"\n`;
  for (const [tool, call] of STATEMENTS) {
    if (/^(list|print)_|lender/.test(tool)) continue;
    const { csv } = await read(tool, { ...call(2026), format: 'csv' });
    t.equal(
      String(csv).endsWith(`\n${line}`),
      tool !== 'get_trial_balance_tt133',
      `${tool}: ${tool.includes('tt133') ? 'left as it is read back' : 'said'}`
    );
  }
  const pdf = await read('print_statutory_form', {
    form: 'VN-B02-DNN',
    ...range(2026),
  });
  t.equal(pdf.model.notes[0], vi, 'on the page itself, in its language');

  const input = { date: '2026-12-31' };
  const { cooperativeNote, ...rest } = await read('get_balance_sheet', input);
  t.ok(cooperativeNote);
  t.deepEqual(
    rest,
    await getBalanceSheetTool.run({ fyo } as Any, input),
    'everything else as the tool gives it'
  );

  const answer = await read('get_lender_pack', { testDate: '2026-12-31' });
  const paper = (cooperativeStatements: unknown) =>
    JSON.stringify(
      packPrintModel(
        'lender',
        { ...answer, cooperativeStatements },
        {
          language: 'vi',
          taxIdLabel: 'MST',
          taxId: null,
          today: '2027-01-10',
        }
      ).blocks
    );
  t.ok(
    paper(COOPERATIVE_STATEMENT_NOTE).includes(JSON.stringify(vi)),
    'the lender pack’s paper, at its statements'
  );
  t.notOk(paper(null).includes(JSON.stringify(vi)), 'and only then');
  // The tool puts it there itself: its bytes are those of the page drawn here.
  const drawn = async (cooperativeStatements: unknown) =>
    createHash('sha256')
      .update(
        Buffer.from(
          (
            await renderPack(
              packPrintModel(
                'lender',
                { ...answer, cooperativeStatements },
                {
                  language: 'vi',
                  taxIdLabel: taxIdLabel(answer.country, 'vi'),
                  taxId: null,
                  today: companyTodaySync(fyo),
                }
              )
            )
          ).bytes
        )
      )
      .digest('hex');
  const printed = await read('print_pack', {
    pack: 'lender',
    testDate: '2026-12-31',
  });
  t.equal(printed.sha256, await drawn(COOPERATIVE_STATEMENT_NOTE));
  t.notEqual(printed.sha256, await drawn(null), 'print_pack prints it');
});

test('a fiscal year from July: from the year that starts in 2025', async (t) => {
  const { read } = await company('cooperative', 2024, '2024-07-01');
  const said = async (date: string) =>
    'cooperativeNote' in (await read('get_balance_sheet', { date }));
  t.notOk(await said('2025-06-30'), 'the year that began in 2024: nothing');
  t.ok(await said('2025-07-01'), 'the next one: said');
  t.end();
});

test('the pages’ views carry it, their CSV too', async (t) => {
  const TOKEN = 'test-approver-token-coop-statements-269-012345';
  const before = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  try {
    const coop = await company('cooperative');
    const firm = await company('tt133');
    const period = { from: '2026-01-01', to: '2026-12-31' };
    for (const [route, query] of [
      ['profit-and-loss', period],
      ['balance-sheet', { date: '2026-12-31' }],
      ['cash-flow', period],
      ['changes-in-equity', period],
      ['statutory-form', { form: 'VN-B02-DNN', ...period }],
    ] as [string, Record<string, string>][])
      for (const { fyo } of [coop, firm]) {
        const view = async (q: Record<string, string>) => {
          const { status, payload } = (await handleViewRequest(
            {
              method: 'GET',
              route: route as Any,
              params: {},
              query: q,
              headers: { authorization: `Bearer ${TOKEN}` },
            },
            { getFyo: () => fyo }
          )) as { status: number; payload: Any };
          t.equal(status, 200, `${route}: read`);
          return Object.values(payload).find(
            (v: Any) => v && typeof v === 'object'
          ) as Any;
        };
        const said = fyo === coop.fyo;
        const who = said ? 'a cooperative' : 'a company';
        t.equal(
          (await view(query)).cooperativeNote,
          said ? en : undefined,
          `${route}: ${who}`
        );
        t.equal(
          String((await view({ ...query, format: 'csv' })).csv).includes(vi),
          said,
          `${route}, CSV: ${who}`
        );
      }
  } finally {
    if (before === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = before;
  }
});

test('teardown', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
