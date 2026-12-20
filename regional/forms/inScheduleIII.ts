/**
 * Pacioli (#33): India's Schedule III to the Companies Act, 2013, Division I
 * (companies not on Ind AS): the balance sheet and the statement of profit
 * and loss, as statutory forms on the form engine (#32).
 *
 * Mapped from the India chart of accounts (fixtures/verified/in.json), which
 * has no account codes: lines choose accounts by the chart's group names
 * (`groups`), so an account a company adds under "Bank Accounts" or
 * "Indirect Expenses" lands on the line its group does. Accounts that can be
 * on either side are split: a receivable's customers who owe are trade
 * receivables, those who paid in advance other current liabilities; a tax
 * account in credit is a statutory due, in debit a tax credit; a bank in
 * credit is a short-term borrowing.
 *
 * PREVIEW, needs local review (an Indian accountant): the chart does not say
 * what is long-term or short-term, so these choices are the mapping's, not
 * the books':
 * - "Secured Loans", "Unsecured Loans" and any other loan account are
 *   long-term borrowings; "Bank Overdraft Account" a short-term one;
 * - "Securities and Deposits" are long-term loans and advances;
 * - finance costs are accounts named "Interest Expense" or "Finance Costs",
 *   and current tax "Income Tax Expense" or "Current Tax" (the chart has
 *   none: create them under Indirect Expenses);
 * - cost of goods sold (perpetual inventory) is shown as purchases of
 *   stock-in-trade, with no separate change in inventories.
 *
 * verifier-2 r16 notes, lead r11: trade payables are every account under
 * "Accounts Payable" but "Payroll Payable", per party (a payable account a
 * company adds there is a trade payable, its debit side an advance to the
 * supplier), as trade receivables are; and "Exchange Gain/Loss" and
 * "Gain/Loss on Asset Disposal", which the chart puts under Indirect
 * Expenses, count by the side of the period's movement: a net gain is other
 * income (II), a net loss other expenses (IV.g).
 */
import type { AccountTerm, FormDefinition, FormLine } from './types';

const PREVIEW_NOTE =
  'Preview, needs local review: mapped from the India chart of accounts by group, not yet reviewed by an Indian accountant. The chart does not record maturity, so long-term and short-term follow the mapping (see the line notes).';

const L = (en: string) => ({ local: en, en });

const balance = (
  t: Omit<AccountTerm, 'measure' | 'side'> & { side?: AccountTerm['side'] }
): AccountTerm => ({ measure: 'balance', side: 'net', ...t });
const moved = (
  t: Omit<AccountTerm, 'measure' | 'side'> & { side?: AccountTerm['side'] }
): AccountTerm => ({ measure: 'movement', side: 'net', ...t });

const acc = (
  code: string,
  label: string,
  terms: AccountTerm[],
  extra: Partial<FormLine> = {}
): FormLine => ({
  code,
  label: L(label),
  level: 2,
  source: { kind: 'accounts', terms },
  ...extra,
});
const sum = (
  code: string,
  label: string,
  expression: string,
  extra: Partial<FormLine> = {}
): FormLine => ({
  code,
  label: L(label),
  level: 1,
  source: { kind: 'formula', expression },
  ...extra,
});
const none = (
  code: string,
  label: string,
  reason: string,
  extra: Partial<FormLine> = {}
): FormLine => ({
  code,
  label: L(label),
  level: 2,
  source: { kind: 'none', reason },
  ...extra,
});

/**
 * Trade payables: every account under "Accounts Payable" but "Payroll
 * Payable" (verifier-2 r16 note 1), per party.
 */
const TRADE_PAYABLES = {
  groups: ['Accounts Payable'],
  excludeAccounts: ['Payroll Payable'],
  byParty: true,
};
/** The current-liability accounts that are neither trade payables nor loans. */
const OTHER_CURRENT = {
  groups: ['Current Liabilities'],
  excludeAccounts: ['Accounts Payable', 'Loans (Liabilities)'],
};
/** Payroll Payable, under Accounts Payable but not a trade payable. */
const PAYROLL = { accounts: ['Payroll Payable'] };
/** Current assets other than the groups with lines of their own. */
const OTHER_CURRENT_ASSETS = {
  groups: ['Current Assets'],
  excludeAccounts: [
    'Accounts Receivable',
    'Bank Accounts',
    'Cash In Hand',
    'Loans and Advances (Assets)',
    'Securities and Deposits',
    'Stock Assets',
  ],
};

export const IN_SCHEDULE_III_BS: FormDefinition = {
  id: 'IN-SCH3-BS',
  country: 'India',
  name: L('Balance Sheet (Schedule III, Division I)'),
  basis: 'Companies Act, 2013, Schedule III, Division I (Part I)',
  status: 'preview',
  statusNote: PREVIEW_NOTE,
  kind: 'position',
  columns: ['current', 'opening'],
  columnLabels: {
    current: L('Figures as at the end of the current reporting period'),
    opening: L('Figures as at the end of the previous reporting period'),
  },
  csvHeaders: { label: 'Particulars', code: 'Code', note: 'Note No.' },
  coverage: {
    rootTypes: ['Asset', 'Liability', 'Equity', 'Income', 'Expense'],
  },
  appliesTo: {
    country: 'India',
    accountNames: [
      'Application of Funds (Assets)',
      'Source of Funds (Liabilities)',
    ],
  },
  lines: [
    // I. EQUITY AND LIABILITIES
    // Issue 243 piece 3: the Equity group the owner adds to a company set
    // up before names its share capital in Schedule III's words.
    acc('I.1.a', 'Share capital', [
      balance({
        accounts: ['Shareholders Funds', 'Equity Share Capital'],
        sign: -1,
      }),
    ]),
    acc(
      'I.1.b',
      'Reserves and surplus',
      [
        balance({
          groups: ['Capital Account'],
          excludeAccounts: ['Shareholders Funds'],
          sign: -1,
        }),
        // Issue 243: a company set up since has Capital Account as its own
        // Equity root, one set up before under Liabilities; either way it
        // counts once, by the group above.
        balance({
          rootTypes: ['Equity'],
          excludeAccounts: ['Capital Account', 'Equity Share Capital'],
          sign: -1,
        }),
        // The profit not yet closed (until the year's closing entries).
        balance({ rootTypes: ['Income', 'Expense'], sign: -1 }),
      ],
      {
        note: 'Includes the surplus in the statement of profit and loss not yet closed.',
      }
    ),
    none(
      'I.1.c',
      'Money received against share warrants',
      'not in the India chart of accounts'
    ),
    sum('I.1', "Shareholders' funds", 'I.1.a + I.1.b + I.1.c'),
    none(
      'I.2',
      'Share application money pending allotment',
      'not in the India chart of accounts',
      { level: 1 }
    ),
    acc(
      'I.3.a',
      'Long-term borrowings',
      [
        balance({
          groups: ['Loans (Liabilities)'],
          excludeAccounts: ['Bank Overdraft Account'],
          sign: -1,
        }),
      ],
      { note: 'Mapping: every loan account except the bank overdraft.' }
    ),
    none(
      'I.3.b',
      'Deferred tax liabilities (Net)',
      'no deferred tax account in the India chart'
    ),
    none('I.3.c', 'Other long-term liabilities', 'none in the India chart'),
    none('I.3.d', 'Long-term provisions', 'none in the India chart'),
    sum('I.3', 'Non-current liabilities', 'I.3.a + I.3.b + I.3.c + I.3.d'),
    acc('I.4.a', 'Short-term borrowings', [
      balance({ accounts: ['Bank Overdraft Account'], sign: -1 }),
      balance({ groups: ['Bank Accounts', 'Cash In Hand'], side: 'credit' }),
    ]),
    acc(
      'I.4.b',
      'Trade payables',
      [balance({ ...TRADE_PAYABLES, side: 'credit' })],
      {
        note: 'Every account under "Accounts Payable" but "Payroll Payable", per party, in credit.',
      }
    ),
    acc(
      'I.4.c',
      'Other current liabilities',
      [
        balance({ ...OTHER_CURRENT, side: 'credit' }),
        balance({ ...PAYROLL, side: 'credit' }),
        balance({
          groups: ['Accounts Receivable'],
          side: 'credit',
          byParty: true,
        }),
        balance({ groups: ['Temporary Accounts'], side: 'credit' }),
        balance({ ...OTHER_CURRENT_ASSETS, side: 'credit' }),
        balance({ groups: ['Loans and Advances (Assets)'], side: 'credit' }),
      ],
      {
        note: 'Statutory dues (GST, TDS) in credit, payroll payable, advances from customers.',
      }
    ),
    none('I.4.d', 'Short-term provisions', 'none in the India chart'),
    sum('I.4', 'Current liabilities', 'I.4.a + I.4.b + I.4.c + I.4.d'),
    sum('I.T', 'TOTAL (equity and liabilities)', 'I.1 + I.2 + I.3 + I.4', {
      level: 0,
      top: true,
    }),
    // II. ASSETS
    acc(
      'II.1.a.i',
      'Property, Plant and Equipment',
      [balance({ groups: ['Fixed Assets'] })],
      { level: 3, note: 'Net of accumulated depreciation.' }
    ),
    none('II.1.a.ii', 'Intangible assets', 'none in the India chart', {
      level: 3,
    }),
    none('II.1.a.iii', 'Capital work-in-progress', 'none in the India chart', {
      level: 3,
    }),
    none(
      'II.1.a.iv',
      'Intangible assets under development',
      'none in the India chart',
      { level: 3 }
    ),
    sum(
      'II.1.a',
      'Property, Plant and Equipment and Intangible assets',
      'II.1.a.i + II.1.a.ii + II.1.a.iii + II.1.a.iv',
      { level: 2 }
    ),
    acc('II.1.b', 'Non-current investments', [
      balance({ groups: ['Investments'] }),
    ]),
    none(
      'II.1.c',
      'Deferred tax assets (net)',
      'no deferred tax account in the India chart'
    ),
    acc(
      'II.1.d',
      'Long-term loans and advances',
      [balance({ groups: ['Securities and Deposits'] })],
      { note: 'Mapping: security deposits.' }
    ),
    none('II.1.e', 'Other non-current assets', 'none in the India chart'),
    sum(
      'II.1',
      'Non-current assets',
      'II.1.a + II.1.b + II.1.c + II.1.d + II.1.e'
    ),
    none('II.2.a', 'Current investments', 'none in the India chart'),
    acc('II.2.b', 'Inventories', [balance({ groups: ['Stock Assets'] })]),
    acc('II.2.c', 'Trade receivables', [
      balance({
        groups: ['Accounts Receivable'],
        side: 'debit',
        byParty: true,
      }),
    ]),
    acc('II.2.d', 'Cash and cash equivalents', [
      balance({ groups: ['Bank Accounts', 'Cash In Hand'], side: 'debit' }),
    ]),
    acc(
      'II.2.e',
      'Short-term loans and advances',
      [
        balance({ groups: ['Loans and Advances (Assets)'], side: 'debit' }),
        balance({ ...TRADE_PAYABLES, side: 'debit' }),
      ],
      { note: 'Includes advances to suppliers.' }
    ),
    acc(
      'II.2.f',
      'Other current assets',
      [
        balance({ ...OTHER_CURRENT_ASSETS, side: 'debit' }),
        balance({ ...OTHER_CURRENT, side: 'debit' }),
        balance({ ...PAYROLL, side: 'debit' }),
        balance({ groups: ['Temporary Accounts'], side: 'debit' }),
      ],
      { note: 'Includes GST input credit (tax accounts in debit).' }
    ),
    sum(
      'II.2',
      'Current assets',
      'II.2.a + II.2.b + II.2.c + II.2.d + II.2.e + II.2.f'
    ),
    sum('II.T', 'TOTAL (assets)', 'II.1 + II.2', { level: 0, top: true }),
  ],
  checks: [
    {
      id: 'equity-liabilities-equal-assets',
      label: L('Total equity and liabilities = total assets (I.T = II.T)'),
      lines: ['I.T', 'II.T'],
    },
  ],
};

/**
 * Accounts the chart puts under Indirect Expenses that hold gains as well as
 * losses (verifier-2 r16 note 2): by the side of the period's movement, a
 * gain is other income (II), a loss other expenses (IV.g).
 */
const GAIN_LOSS = ['Exchange Gain/Loss', 'Gain/Loss on Asset Disposal'];

const OTHER_EXPENSE_EXCLUDES = [
  'Direct Expenses',
  ...GAIN_LOSS,
  'Salary',
  'Depreciation',
  'Interest Expense',
  'Finance Costs',
  'Income Tax Expense',
  'Current Tax',
  'Deferred Tax',
];

export const IN_SCHEDULE_III_PL: FormDefinition = {
  id: 'IN-SCH3-PL',
  country: 'India',
  name: L('Statement of Profit and Loss (Schedule III, Division I)'),
  basis: 'Companies Act, 2013, Schedule III, Division I (Part II)',
  status: 'preview',
  statusNote: PREVIEW_NOTE,
  kind: 'period',
  columns: ['current', 'comparative'],
  columnLabels: {
    current: L('Figures for the current reporting period'),
    comparative: L('Figures for the previous reporting period'),
  },
  excludeClosingEntries: true,
  csvHeaders: { label: 'Particulars', code: 'Code', note: 'Note No.' },
  coverage: { rootTypes: ['Income', 'Expense'] },
  appliesTo: {
    country: 'India',
    accountNames: [
      'Application of Funds (Assets)',
      'Source of Funds (Liabilities)',
    ],
  },
  lines: [
    acc(
      'I',
      'Revenue from operations',
      [moved({ groups: ['Direct Income'], sign: -1 })],
      {
        level: 1,
      }
    ),
    acc(
      'II',
      'Other income',
      [
        moved({
          groups: ['Income'],
          excludeAccounts: ['Direct Income'],
          sign: -1,
        }),
        moved({ accounts: GAIN_LOSS, side: 'credit' }),
      ],
      {
        level: 1,
        note: 'Includes a net gain on "Exchange Gain/Loss" and "Gain/Loss on Asset Disposal".',
      }
    ),
    sum('III', 'Total Income (I + II)', 'I + II', { level: 0 }),
    none(
      'IV.a',
      'Cost of materials consumed',
      'no manufacturing accounts in the India chart; cost of goods sold is shown as purchases of stock-in-trade'
    ),
    acc(
      'IV.b',
      'Purchases of Stock-in-Trade',
      [moved({ groups: ['Direct Expenses'] })],
      {
        note: 'Cost of goods sold under perpetual inventory: purchases and the change in inventories together.',
      }
    ),
    none(
      'IV.c',
      'Changes in inventories of finished goods, work-in-progress and Stock-in-Trade',
      'included in purchases of stock-in-trade (cost of goods sold, perpetual inventory)'
    ),
    acc('IV.d', 'Employee benefits expense', [moved({ accounts: ['Salary'] })]),
    acc(
      'IV.e',
      'Finance costs',
      [moved({ accounts: ['Interest Expense', 'Finance Costs'] })],
      { note: 'Mapping: accounts named "Interest Expense" or "Finance Costs".' }
    ),
    acc('IV.f', 'Depreciation and amortization expense', [
      moved({ accounts: ['Depreciation'] }),
    ]),
    acc(
      'IV.g',
      'Other expenses',
      [
        moved({
          groups: ['Expenses'],
          excludeAccounts: OTHER_EXPENSE_EXCLUDES,
        }),
        moved({ accounts: GAIN_LOSS, side: 'debit' }),
      ],
      {
        note: 'Includes a net loss on "Exchange Gain/Loss" and "Gain/Loss on Asset Disposal".',
      }
    ),
    sum(
      'IV',
      'Total expenses (IV)',
      'IV.a + IV.b + IV.c + IV.d + IV.e + IV.f + IV.g',
      {
        level: 0,
      }
    ),
    sum(
      'V',
      'Profit before exceptional and extraordinary items and tax (III - IV)',
      'III - IV',
      { level: 0 }
    ),
    none('VI', 'Exceptional items', 'not identified in the books', {
      level: 1,
    }),
    sum('VII', 'Profit before extraordinary items and tax (V - VI)', 'V - VI', {
      level: 0,
    }),
    none('VIII', 'Extraordinary items', 'not identified in the books', {
      level: 1,
    }),
    sum('IX', 'Profit before tax (VII - VIII)', 'VII - VIII', { level: 0 }),
    acc(
      'X.1',
      'Current tax',
      [moved({ accounts: ['Income Tax Expense', 'Current Tax'] })],
      { note: 'Mapping: accounts named "Income Tax Expense" or "Current Tax".' }
    ),
    acc('X.2', 'Deferred tax', [moved({ accounts: ['Deferred Tax'] })]),
    sum('X', 'Tax expense', 'X.1 + X.2'),
    sum(
      'XI',
      'Profit (Loss) for the period from continuing operations (IX - X)',
      'IX - X',
      { level: 0 }
    ),
    none(
      'XIV',
      'Profit/(loss) from discontinued operations (after tax) (XII - XIII)',
      'discontinued operations are not identified in the books',
      { level: 1 }
    ),
    sum('XV', 'Profit (Loss) for the period (XI + XIV)', 'XI + XIV', {
      level: 0,
      top: true,
    }),
    {
      code: 'PL',
      label: L(
        'Net profit per the statement of profit and loss (get_profit_and_loss)'
      ),
      level: 1,
      memo: true,
      source: {
        kind: 'statement',
        statement: 'profitAndLoss',
        path: 'netProfit.total',
      },
    },
    none(
      'XVI',
      'Earnings per equity share (basic and diluted)',
      'the number of shares is not in the books',
      { level: 1, memo: true }
    ),
  ],
  checks: [
    {
      id: 'profit-equals-statement',
      label: L(
        'Profit for the period = the statement of profit and loss (XV = PL)'
      ),
      lines: ['XV', 'PL'],
    },
  ],
};
