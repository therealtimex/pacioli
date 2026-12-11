/**
 * A synthetic Vietnamese company for import tests (Spike 04): VND, calendar
 * year 2025, core's TT133 pack, and a few sub-accounts made with core's
 * createSubAccount. Every sub-account code, name and amount here is made up
 * (shared rule 9: no real company data).
 */
import { Fyo } from 'fyo';
import {
  createSubAccount,
  getAccountByCode,
} from 'models/baseModels/Account/accountCode';
import path from 'path';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestSetupWizardOptions } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';

/** Sub-accounts the synthetic journals use: [code, parent code, name]. */
export const VN_SUB_ACCOUNTS: [code: string, parent: string, name: string][] = [
  ['1121-02', '1121', 'Ngân hàng B (VND)'],
  ['1122-03', '1122', 'Ngân hàng B (USD)'],
  ['242-05', '242', 'Chi phí trả trước phần mềm'],
  ['3388-05', '3388', 'Phải trả khác (thử nghiệm)'],
  ['5113-05', '5113', 'Doanh thu dịch vụ (thử nghiệm)'],
  ['515-05', '515', 'Lãi tỷ giá (thử nghiệm)'],
  ['635-05', '635', 'Lỗ tỷ giá (thử nghiệm)'],
  ['64224', '6422', 'Khấu hao TSCĐ'],
  ['64225', '6422', 'Thuế, phí, lệ phí'],
  ['64227', '6422', 'Dịch vụ mua ngoài'],
  ['642290', '6422', 'Chi phí bằng tiền khác (thử nghiệm)'],
];

const names = new Map<string, string>();

/** The account name for a code (pack account or synthetic sub-account). */
export function accountName(code: string): string {
  const name = names.get(code);
  if (!name) throw new Error(`account ${code} not set up`);
  return name;
}

export function setupVnTestFyo(
  fyo: Fyo,
  filename: string,
  options: {
    subAccounts?: boolean;
    fiscalYear?: number;
    currency?: string;
  } = {}
) {
  const name = path.basename(filename, '.spec.ts');
  const year = options.fiscalYear ?? 2025;
  // core2 r175 (#111): `currency` for a synthetic company keeping its books
  // in another currency (USD); VND by default.
  const currency = options.currency ?? 'VND';
  return test(`setup: ${name} (synthetic ${currency} company, TT133)`, async () => {
    await setupInstance(
      ':memory:',
      {
        ...getTestSetupWizardOptions(),
        companyName: 'Công ty TNHH Mẫu Thử',
        country: 'Vietnam',
        currency,
        bankName: 'Ngân hàng Mẫu',
        fiscalYearStart: `${year}-01-01`,
        fiscalYearEnd: `${year}-12-31`,
        chartOfAccounts: VN_CHART,
      },
      fyo
    );
    names.clear();
    const rows = (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'accountNumber'],
    })) as { name: string; accountNumber: string | null }[];
    for (const r of rows)
      if (r.accountNumber) names.set(r.accountNumber, r.name);
    if (options.subAccounts === false) return;
    for (const [code, parent, label] of VN_SUB_ACCOUNTS) {
      const out = await createSubAccount(fyo, { parent, code, name: label });
      names.set(code, out.name);
    }
    // Sanity: the lookup the imports use finds them.
    if (!(await getAccountByCode(fyo, '1122-03')))
      throw new Error('sub-account lookup failed');
  });
}
