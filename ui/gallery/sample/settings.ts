/**
 * G3 S7: the Settings Screen's sample (invented companies and values only),
 * in the settings audit's order (D4): Company; Tax; Owners and members;
 * Approvals; Selling; Stock; Accounts Pacioli posts to; Your agent, and
 * people; Approver actions. A group that doesn't apply to the company isn't
 * there (Tax for a US company, Owners and members for a limited company,
 * Stock while it is off). The words are the sample's; Settings brings its
 * own, translated, when it moves onto these rows.
 */

export interface SampleSetting {
  kind: 'change' | 'agent' | 'fixed' | 'open';
  /** Unique on the page (a-z, 0-9, -). */
  id: string;
  label: string;
  value: string;
  help?: string;
  /** fixed: why it can't change. */
  why?: string;
  /** agent and open: where the link goes, and its words. */
  to?: string;
  linkLabel?: string;
  /** change: the field's label, and its choices for a list (else text). */
  field?: { label: string; choices?: string[] };
}

export interface SampleSettingsGroup {
  id: string;
  title: string;
  rows: SampleSetting[];
}

export interface SampleLogLine {
  when: string;
  who: string;
  what: string;
  why: string;
}

export type SampleCompanyKind = 'vn-coop' | 'vn' | 'us';

/** The invented names, by sample. */
export const SAMPLE_NAMES: Record<SampleCompanyKind, string> = {
  'vn-coop': 'Hợp tác xã Nông nghiệp Mẫu Phú An (sample)',
  vn: 'Công ty TNHH Mẫu Thuế (sample)',
  us: 'Larkspur Coffee Roasters (sample)',
};

const company = (k: SampleCompanyKind): SampleSettingsGroup => ({
  id: 'company',
  title: 'Company',
  rows: [
    {
      kind: 'change',
      id: 'name',
      label: 'Name',
      value: SAMPLE_NAMES[k],
      help: 'On invoices, reports and every page’s header.',
      field: { label: 'Company name' },
    },
    k === 'us'
      ? {
          kind: 'change',
          id: 'tax-code',
          label: 'EIN',
          value: '00-0000000',
          help: 'On the tax forms Pacioli prepares.',
          field: { label: 'EIN' },
        }
      : {
          kind: 'change',
          id: 'tax-code',
          label: 'Tax code (MST)',
          value: k === 'vn-coop' ? '0300000001' : '0300000002',
          help: 'On invoices and the tax returns Pacioli prepares.',
          field: { label: 'Tax code (MST)' },
        },
    {
      kind: 'change',
      id: 'contact',
      label: 'Address, email and phone',
      value:
        k === 'us'
          ? '100 Sample Avenue, Springfield · books@larkspur.example · (555) 010-0000'
          : '12 Đường Mẫu, Phường 1, Thành phố Hồ Chí Minh · ketoan@mau.example · 028 0000 0000',
      help: 'Printed on invoices and documents you send.',
      field: { label: 'Address, email and phone' },
    },
    {
      kind: 'fixed',
      id: 'basis',
      label: 'Country, currency, fiscal year and chart',
      value:
        k === 'us'
          ? 'United States · USD · January to December · US GAAP small business'
          : k === 'vn-coop'
          ? 'Vietnam · VND · January to December · Cooperative chart (Circular 71)'
          : 'Vietnam · VND · January to December · Circular 133',
      why: 'Set when the company was made: the books are kept in them.',
    },
    {
      kind: 'change',
      id: 'zone',
      label: 'Time zone',
      value: k === 'us' ? 'America/Chicago' : 'Asia/Ho_Chi_Minh',
      help: 'Decides which day a document falls on.',
      field: {
        label: 'Time zone',
        choices:
          k === 'us'
            ? [
                'America/Chicago',
                'America/New_York',
                'America/Denver',
                'America/Los_Angeles',
              ]
            : ['Asia/Ho_Chi_Minh'],
      },
    },
    {
      kind: 'change',
      id: 'org-type',
      label: 'Organization type',
      value:
        k === 'us'
          ? 'C corporation'
          : k === 'vn-coop'
          ? 'Cooperative'
          : 'Limited company',
      help: 'It decides the chart of accounts and which owners’ registers the company keeps.',
      field: {
        label: 'Type',
        choices:
          k === 'us'
            ? [
                'C corporation',
                'S corporation',
                'Partnership',
                'Sole proprietor',
                'Nonprofit',
                'Homeowners association',
              ]
            : [
                'Limited company',
                'Joint stock company',
                'Cooperative',
                'Household business',
              ],
      },
    },
  ],
});

const tax = (k: SampleCompanyKind): SampleSettingsGroup[] =>
  k === 'us'
    ? []
    : [
        {
          id: 'tax',
          title: 'Tax',
          rows: [
            ...(k === 'vn'
              ? [
                  {
                    kind: 'change' as const,
                    id: 'micro',
                    label: 'Tax group',
                    value: 'Micro enterprise, from 2026-01-01',
                    help: 'Decides the CIT rate and which reports the company files.',
                    field: {
                      label: 'Tax group',
                      choices: [
                        'Micro enterprise, from 2026-01-01',
                        'Not a micro enterprise',
                      ],
                    },
                  },
                ]
              : []),
            {
              kind: 'open',
              id: 'cit',
              label: 'CIT return choices',
              value: 'Rate 20%, quarterly prepayments on',
              to: '/cit-return',
              linkLabel: 'CIT return',
            },
          ],
        },
      ];

const owners = (k: SampleCompanyKind): SampleSettingsGroup[] =>
  k === 'vn-coop'
    ? [
        {
          id: 'owners',
          title: 'Owners and members',
          rows: [
            {
              kind: 'change',
              id: 'charter',
              label: 'Charter',
              value:
                'In force from 2026-01-01: 70% of surplus by use, the rest by capital',
              help: 'How the year’s surplus goes to the funds and the members.',
              field: {
                label: 'Share of surplus by use',
                choices: ['70%', '60%', '50%'],
              },
            },
            {
              kind: 'open',
              id: 'members',
              label: 'Members',
              value: '24 members, capital 1,200,000,000 VND',
              to: '/members',
            },
          ],
        },
      ]
    : [];

const approvals = (k: SampleCompanyKind): SampleSettingsGroup => ({
  id: 'approvals',
  title: 'Approvals',
  rows: [
    {
      kind: 'open',
      id: 'who',
      label: 'Who approves',
      value: k === 'us' ? 'You and 1 approver' : 'You and 2 approvers',
      to: '/settings/sign-ins',
      linkLabel: 'Sign-ins',
    },
    {
      kind: 'change',
      id: 'second',
      label: 'Second approver',
      value: 'Off',
      help: 'When on, a request needs a second approver’s yes before it posts.',
      field: { label: 'Second approver', choices: ['Off', 'On'] },
    },
    {
      kind: 'change',
      id: 'drafts-for',
      label: 'Whom the agent drafts for',
      value: 'Any approver',
      help: 'Who sees the agent’s drafts first and approves them.',
      field: {
        label: 'Drafts go to',
        choices: ['Any approver', 'The owner only'],
      },
    },
    {
      kind: 'change',
      id: 'po-threshold',
      label: 'Purchase order sign-off above',
      value: k === 'us' ? '5,000.00 USD' : '50,000,000 VND',
      help: 'A purchase order above this waits for your approval before it is sent.',
      field: { label: 'Amount' },
    },
    {
      kind: 'open',
      id: 'closed',
      label: 'Books closed up to',
      value: '2026-10-31',
      to: '/month-end',
      linkLabel: 'Month end',
    },
  ],
});

const selling = (k: SampleCompanyKind): SampleSettingsGroup => ({
  id: 'selling',
  title: 'Selling',
  rows: [
    {
      kind: 'agent',
      id: 'terms',
      label: 'Part payments, payment terms and document numbers',
      value:
        k === 'us'
          ? 'Part payments on · Net 30 · SINV-0001 next'
          : 'Part payments on · 30 days · HD-0001 next',
    },
    {
      kind: 'agent',
      id: 'pricing',
      label: 'Discounts and pricing',
      value: 'Line discounts on · Prices without tax',
    },
    {
      kind: 'change',
      id: 'card',
      label: 'Card clearing',
      value: k === 'us' ? 'Card settlements, 2 days' : 'Off',
      help: 'Where card sales wait until the bank pays them out.',
      field: {
        label: 'Card clearing',
        choices:
          k === 'us'
            ? ['Card settlements, 2 days', 'Off']
            : ['Off', 'Card settlements, 2 days'],
      },
    },
    ...(k === 'us'
      ? [
          {
            kind: 'open' as const,
            id: 'till',
            label: 'Till',
            value: '1 till, 3 cashiers',
            to: '/till/cashiers',
            linkLabel: 'Cashiers',
          },
        ]
      : [
          {
            kind: 'change' as const,
            id: 'einvoice',
            label: 'E-invoices: template and series',
            value: '1C26TAA',
            help: 'The template and series on each e-invoice you issue.',
            field: {
              label: 'Template and series',
              choices: ['1C26TAA', '1C26TBB'],
            },
          },
        ]),
  ],
});

const stock = (k: SampleCompanyKind): SampleSettingsGroup => ({
  id: 'stock',
  title: 'Stock',
  rows: [
    {
      kind: 'fixed',
      id: 'valuation',
      label: 'Valuation',
      value: k === 'us' ? 'Moving average' : 'Weighted average',
      why: 'Fixed once stock has posted.',
    },
    {
      kind: 'agent',
      id: 'location',
      label: 'Default location',
      value: k === 'us' ? 'Roastery' : 'Kho chính',
    },
    {
      kind: 'agent',
      id: 'stock-accounts',
      label: 'Stock accounts',
      value:
        k === 'us'
          ? '1400 Inventory · 5000 Cost of goods sold'
          : '156 Hàng hóa · 632 Giá vốn hàng bán',
    },
  ],
});

const accounts = (k: SampleCompanyKind): SampleSettingsGroup => ({
  id: 'accounts',
  title: 'Accounts Pacioli posts to',
  rows:
    k === 'us'
      ? [
          {
            kind: 'agent',
            id: 'fx',
            label: 'Exchange gain, loss and revaluation',
            value: '7100 Exchange gain · 7200 Exchange loss',
          },
          {
            kind: 'agent',
            id: 'discount',
            label: 'Discounts',
            value: '4900 Sales discounts',
          },
          {
            kind: 'agent',
            id: 'write-off',
            label: 'Write-off and round-off',
            value: '6900 Bad debts · 6950 Rounding',
          },
          {
            kind: 'agent',
            id: 'payroll',
            label: 'Payroll',
            value: 'Mapped: wages, taxes and benefits',
          },
        ]
      : [
          {
            kind: 'agent',
            id: 'fx',
            label: 'Exchange gain, loss and revaluation',
            value: '515 Doanh thu tài chính · 635 Chi phí tài chính',
          },
          {
            kind: 'agent',
            id: 'discount',
            label: 'Discounts',
            value: '5211 Chiết khấu thương mại',
          },
          {
            kind: 'agent',
            id: 'write-off',
            label: 'Write-off and round-off',
            value: '811 Chi phí khác · 711 Thu nhập khác',
          },
        ],
});

const people = (k: SampleCompanyKind): SampleSettingsGroup => ({
  id: 'people',
  title: 'Your agent, and people',
  rows: [
    {
      kind: 'open',
      id: 'agent-key',
      label: 'Agent key',
      value: 'Set 2026-11-02',
      help: 'How your agent signs in to these books.',
      to: '/agent-key',
    },
    {
      kind: 'open',
      id: 'sign-ins',
      label: 'Sign-ins',
      value:
        k === 'us'
          ? '2 people: 1 approver, 1 viewer'
          : '3 people: 2 approvers, 1 viewer',
      help: 'Who else can sign in, and what each can do.',
      to: '/settings/sign-ins',
    },
    ...(k === 'us'
      ? [
          {
            kind: 'open' as const,
            id: 'cashiers',
            label: 'Cashiers',
            value: '3 cashiers',
            to: '/till/cashiers',
          },
        ]
      : []),
  ],
});

/** The groups for a sample company, in the audit's order. */
export function sampleSettings(k: SampleCompanyKind): SampleSettingsGroup[] {
  return [
    company(k),
    ...tax(k),
    ...owners(k),
    approvals(k),
    selling(k),
    stock(k),
    accounts(k),
    people(k),
  ];
}

/** The last approver actions, newest first. */
export const SAMPLE_LOG: SampleLogLine[] = [
  {
    when: '2026-12-08 09:14',
    who: 'You',
    what: 'Purchase order sign-off above: 20,000,000 → 50,000,000',
    why: 'Most supplier orders are above the old limit.',
  },
  {
    when: '2026-11-30 16:02',
    who: 'You',
    what: 'Books closed up to 2026-10-31',
    why: 'October reconciled and reviewed.',
  },
  {
    when: '2026-11-03 08:40',
    who: 'You',
    what: 'Second approver: On → Off',
    why: 'Only one approver this month.',
  },
];
