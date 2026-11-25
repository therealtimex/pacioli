/**
 * A synthetic Vietnamese company for import tests (Spike 04): VND, calendar
 * year 2025, the standard chart plus TT133-style coded accounts. Every code,
 * name and amount here is made up (shared rule 9: no real company data).
 *
 * Until core-dev's Vietnam pack lands, the coded accounts are created under
 * the standard chart's groups; an account's code is the start of its name
 * (agent-tools/imports/accounts.ts).
 */
import { Fyo } from 'fyo';
import { getTestSetupWizardOptions } from 'tests/helpers';
import setupInstance from 'src/setup/setupInstance';
import test from 'tape';
import path from 'path';

export const VN_ACCOUNTS: [
  code: string,
  label: string,
  group: string,
  rootType: string
][] = [
  ['1111', 'Tiền mặt VND', 'Cash In Hand', 'Asset'],
  ['1121-02', 'Tiền gửi ngân hàng B (VND)', 'Bank Accounts', 'Asset'],
  ['1122-03', 'Tiền gửi ngân hàng B (USD)', 'Bank Accounts', 'Asset'],
  ['131', 'Phải thu khách hàng', 'Accounts Receivable', 'Asset'],
  ['1331', 'Thuế GTGT được khấu trừ', 'Tax Assets', 'Asset'],
  ['242-05', 'Chi phí trả trước', 'Loans and Advances (Assets)', 'Asset'],
  ['2141', 'Hao mòn TSCĐ hữu hình', 'Fixed Assets', 'Asset'],
  ['331', 'Phải trả người bán', 'Accounts Payable', 'Liability'],
  ['33311', 'Thuế GTGT đầu ra', 'Duties and Taxes', 'Liability'],
  ['3335', 'Thuế thu nhập cá nhân', 'Duties and Taxes', 'Liability'],
  ['3339', 'Phí, lệ phí', 'Duties and Taxes', 'Liability'],
  ['3341', 'Phải trả người lao động', 'Accounts Payable', 'Liability'],
  ['3388-05', 'Phải trả khác', 'Accounts Payable', 'Liability'],
  ['4212', 'Lợi nhuận chưa phân phối năm nay', 'Capital Stock', 'Equity'],
  ['5113-05', 'Doanh thu dịch vụ', 'Direct Income', 'Income'],
  ['515-05', 'Doanh thu hoạt động tài chính', 'Indirect Income', 'Income'],
  ['635-05', 'Chi phí tài chính', 'Indirect Expenses', 'Expense'],
  ['64224', 'Khấu hao TSCĐ', 'Indirect Expenses', 'Expense'],
  ['64225', 'Thuế, phí, lệ phí', 'Indirect Expenses', 'Expense'],
  ['64227', 'Dịch vụ mua ngoài', 'Indirect Expenses', 'Expense'],
  ['642290', 'Chi phí bằng tiền khác', 'Indirect Expenses', 'Expense'],
];

export const accountName = (code: string) => {
  const a = VN_ACCOUNTS.find((x) => x[0] === code);
  if (!a) throw new Error(`no synthetic account ${code}`);
  return `${a[0]} ${a[1]}`;
};

export function setupVnTestFyo(
  fyo: Fyo,
  filename: string,
  options: { accounts?: boolean } = {}
) {
  const name = path.basename(filename, '.spec.ts');
  return test(`setup: ${name} (synthetic VND company)`, async () => {
    await setupInstance(
      ':memory:',
      {
        ...getTestSetupWizardOptions(),
        companyName: 'Công ty Thử nghiệm',
        country: 'Vietnam',
        currency: 'VND',
        fiscalYearStart: '2025-01-01',
        fiscalYearEnd: '2025-12-31',
        chartOfAccounts: 'Standard Chart of Accounts',
      },
      fyo
    );
    if (options.accounts === false) return;
    for (const [code, label, group, rootType] of VN_ACCOUNTS) {
      await fyo.doc
        .getNewDoc('Account', {
          name: `${code} ${label}`,
          parentAccount: group,
          rootType,
          isGroup: false,
        })
        .sync();
    }
  });
}
