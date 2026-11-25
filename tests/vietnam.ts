/**
 * Pacioli (Spike 04): a synthetic Vietnamese company on the TT133 pack, for
 * tests. Rule 9: no real company data; names and figures here are made up.
 */
import type { Fyo } from 'fyo';
import setupInstance from 'src/setup/setupInstance';
import { getTestSetupWizardOptions } from './helpers';

export const VN_CHART = 'Vietnam - Hệ thống tài khoản TT133';

export async function setupVietnam(fyo: Fyo, dbPath = ':memory:') {
  await setupInstance(
    dbPath,
    {
      ...getTestSetupWizardOptions(),
      companyName: 'Công ty TNHH Mẫu Thử',
      country: 'Vietnam',
      currency: 'VND',
      bankName: 'Ngân hàng Mẫu',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: VN_CHART,
    },
    fyo
  );
}
