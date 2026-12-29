/**
 * core2 r175 (#111 P0; Product/UX words-core2-r175): the Vietnamese returns
 * on a company that keeps its books in another currency (Circular 99 Art. 4
 * allows USD), and on a company not in Vietnam. Each return says what it is
 * and why it gives nothing; payroll keeps its own sentence.
 *
 * Synthetic companies only (rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const usd = getTestFyo();
setupVnTestFyo(usd, `${__filename}-usd.spec.ts`, {
  fiscalYear: 2026,
  currency: 'USD',
});
const us = getTestFyo();

const EMPLOYEE = { code: 'NV001', grossPay: '40000000', dependants: 0 };
const CONTRACTOR = {
  party: 'Foreign Supplier (synthetic)',
  vatGroup: 'services',
  citLine: 'services',
  priceIncludesTax: true,
  treatyCitReliefPercent: 0,
};

/** Each return: its tool, a valid input, and its name as its page says. */
const RETURNS: [string, Record<string, unknown>, string][] = [
  ['get_vat_return', { period: '2026-07' }, 'The VAT return 01/GTGT'],
  ['get_cit_return', { year: 2026 }, 'The CIT return (03/TNDN)'],
  ['get_cit_quarters', { year: 2026 }, 'The provisional CIT by quarter'],
  [
    'get_pit_return',
    {
      period: '2026-Q3',
      runs: [
        {
          period: '2026-07',
          payrollDate: '2026-07-31',
          region: 'I',
          employees: [EMPLOYEE],
        },
      ],
    },
    'The PIT return 05/KK-TNCN',
  ],
  [
    'get_pit_finalisation',
    {
      year: 2026,
      runs: [
        {
          period: '2026-07',
          payrollDate: '2026-07-31',
          region: 'I',
          employees: [EMPLOYEE],
        },
      ],
    },
    'The PIT finalization 05/QTT-TNCN',
  ],
  [
    'get_fct_return',
    { period: '2026-07', contractors: [CONTRACTOR] },
    'The foreign contractor tax return 01/NTNN',
  ],
];

async function refusal(
  fyo: typeof usd,
  tool: string,
  input: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await invokeAgentTool(fyo, tool, input);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error(`${tool}: expected a refusal`);
}

test('USD books: every Vietnamese return says it is in VND and gives nothing yet', async (t) => {
  for (const [tool, input, name] of RETURNS.filter(
    ([tool]) =>
      ![
        'get_vat_return',
        'get_pit_return',
        'get_pit_finalisation',
        'get_fct_return',
        'get_cit_return',
        'get_cit_quarters',
      ].includes(tool)
  )) {
    const e = await refusal(usd, tool, input);
    t.deepEqual(
      [e.code, e.message],
      [
        'BUSINESS_RULE_VIOLATION',
        // The shared refusal is on `region` (fieldError's "region: "); the
        // VAT return's own is on `period`, without a prefix.
        `${
          tool === 'get_vat_return' ? '' : 'region: '
        }${name} is in VND, and this company keeps its books in USD. Pacioli doesn't prepare it from USD books yet: that needs each document's amount in VND.`,
      ],
      tool
    );
  }
  const vat = (
    await invokeAgentTool(usd, 'get_vat_return', { period: '2026-07' })
  ).result as Any;
  t.deepEqual(
    [vat.currency, vat.ledger.currency, vat.ledger.ties],
    ['VND', 'USD', true],
    'VAT now reads VND on USD books'
  );
  t.end();
});

test('USD books: payroll calculation and zero-tax PIT stay in VND with a USD check', async (t) => {
  const employee = { ...EMPLOYEE, grossPay: '10000000' };
  const run = {
    period: '2026-07',
    payrollDate: '2026-07-31',
    region: 'I',
    employees: [employee],
  };
  const payroll = (await invokeAgentTool(usd, 'calculate_vn_payroll', run))
    .result as Any;
  t.equal(payroll.currency, 'VND');
  for (const [tool, input] of [
    ['get_pit_return', { period: '2026-Q3', runs: [run] }],
    ['get_pit_finalisation', { year: 2026, runs: [run] }],
  ] as const) {
    const answer = (await invokeAgentTool(usd, tool, input)).result as Any;
    t.deepEqual(
      [answer.currency, answer.ledger.currency, answer.ledger.ties],
      ['VND', 'USD', true],
      tool
    );
  }
  t.end();
});

test('USD books: an empty FCT preview stays VND with a USD ledger check', async (t) => {
  const r = (
    await invokeAgentTool(usd, 'get_fct_return', { period: '2026-07' })
  ).result as Any;
  t.deepEqual(
    [r.currency, r.ledger.currency, r.ledger.ties],
    ['VND', 'USD', true]
  );
  t.end();
});

test('USD books: empty annual and quarterly CIT are VND with a USD check', async (t) => {
  for (const tool of ['get_cit_return', 'get_cit_quarters']) {
    const r = (await invokeAgentTool(usd, tool, { year: 2026 })).result as Any;
    t.deepEqual(
      [r.currency, r.ledger.currency, r.ledger.ties],
      ['VND', 'USD', true],
      tool
    );
  }
  t.end();
});

test('setup: a US company', async (t) => {
  const options = await resolveSetupWizardOptions(us, {
    country: 'United States',
    companyName: 'Not In Vietnam Test Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, us);
  t.end();
});

test('not in Vietnam: each return (but the VAT return) says it is for a company in Vietnam', async (t) => {
  for (const [tool, input, name] of RETURNS.slice(1)) {
    const e = await refusal(us, tool, input);
    t.equal(
      e.message,
      `region: ${name} is for a company in Vietnam; this company is in United States.`,
      tool
    );
  }
  t.end();
});

closeTestFyo(usd, __filename);
closeTestFyo(us, `${__filename}-us`);
