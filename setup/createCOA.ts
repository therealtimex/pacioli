import { Fyo } from 'fyo';
import {
  AccountRootType,
  COAChildAccount,
  COARootAccount,
  COATree,
} from 'models/baseModels/Account/types';
import { getCOAList } from 'models/baseModels/SetupWizard/SetupWizard';
import { getStandardCOA } from './standardCOA';

const accountFields = ['accountType', 'accountNumber', 'rootType', 'isGroup'];

/**
 * A chart of accounts pack (`fixtures/verified/<code>.json`).
 *
 * Pacioli (Spike 04 / WP1.1):
 * - `accountNameFormat: 'number-first'` names accounts `<number> - <name>`
 *   (Vietnam: `1121 - Tiền Việt Nam`); the default is upstream's
 *   `<name> - <number>`.
 * - `createBankAccount: false` skips the bank account setup otherwise adds
 *   under the first bank group (Vietnam: 1121 is itself the bank account;
 *   banks are sub-accounts such as 1121-01).
 * - Every account keeps its number in `Account.accountNumber`.
 */
export interface COAPack {
  tree: COATree;
  /**
   * #89: the reporting pack the chart belongs to ("us-nonprofit"); setup
   * stores it on the company (AccountingSettings.reportingPack).
   */
  reportingPack?: string;
  /**
   * #89: setup's default accounts by account number, for a chart without
   * the Standard names ("Write Off", "Round Off", "Indirect Income").
   */
  defaults?: Partial<
    Record<'writeOffAccount' | 'roundOffAccount' | 'discountAccount', string>
  >;
  /**
   * #89 v2 (Product/UX S4 3): the number setup's bank account takes, under
   * the chart's bank group, so it sits in the chart's plan ("1021 - Bank").
   */
  bankAccountNumber?: string;
  /**
   * #89 v2 (Product/UX S4 3): the till's over/short accounts by number
   * (POSSettings), for a chart that has its own: setup then makes no
   * "Cash Over/Short" outside the chart's groups.
   */
  tillDefaults?: Partial<
    Record<'cashSurplusAccount' | 'cashShortageAccount', string>
  >;
  accountNameFormat?: 'number-first' | 'name-first';
  createBankAccount?: boolean;
}

export class CreateCOA {
  fyo: Fyo;
  chartOfAccounts: string;
  numberFirst = false;

  constructor(chartOfAccounts: string, fyo: Fyo) {
    this.chartOfAccounts = chartOfAccounts;
    this.fyo = fyo;
  }

  async run() {
    const pack = await getCOAPack(this.chartOfAccounts);
    this.numberFirst = pack.accountNameFormat === 'number-first';
    await this.createCOAAccounts(pack.tree, null, '', true);
    return pack;
  }

  async createCOAAccounts(
    children: COATree | COARootAccount | COAChildAccount,
    parentAccount: string | null,
    rootType: AccountRootType | '',
    rootAccount: boolean
  ) {
    for (const rootName in children) {
      if (accountFields.includes(rootName)) {
        continue;
      }

      const child = children[rootName];

      if (rootAccount) {
        rootType = (child as COARootAccount).rootType;
      }

      const accountType = (child as COAChildAccount).accountType ?? '';
      const accountNumber = (child as COAChildAccount).accountNumber;
      // Pacioli (#1, verifier-2 r31 note 2): some packs' names have leading
      // or trailing whitespace (ca " Escomptes de volume sur ventes", hu
      // "454. Szállítók ", an ae name ending in a newline). The tools trim a
      // name, so no agent could name such an account; a new company gets
      // them trimmed (no pack has two names that differ only so).
      const accountName = getAccountName(
        rootName.trim(),
        accountNumber,
        this.numberFirst
      );

      const isGroup = identifyIsGroup(
        child as COAChildAccount | COARootAccount
      );

      const doc = this.fyo.doc.getNewDoc('Account', {
        name: accountName,
        parentAccount,
        isGroup,
        rootType,
        accountType,
        accountNumber: accountNumber ?? null,
      });

      await doc.sync();
      await this.createCOAAccounts(
        child as COAChildAccount,
        accountName,
        rootType,
        false
      );
    }
  }
}

function identifyIsGroup(child: COARootAccount | COAChildAccount): boolean {
  if (child.isGroup !== undefined) {
    return child.isGroup as boolean;
  }

  const keys = Object.keys(child);
  const children = keys.filter((key) => !accountFields.includes(key));

  if (children.length) {
    return true;
  }

  return false;
}

export async function getCOAPack(chartOfAccounts: string): Promise<COAPack> {
  const coaList = getCOAList();
  const coa = coaList.find(({ name }) => name === chartOfAccounts);

  const conCode = coa?.pack ?? coa?.countryCode;
  if (!conCode) {
    return { tree: getStandardCOA() };
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
    const countryCoa = (await import(`../fixtures/verified/${conCode}.json`))
      .default as COAPack;
    return countryCoa;
  } catch (e) {
    return { tree: getStandardCOA() };
  }
}

export function getAccountName(
  accountName: string,
  accountNumber?: string,
  numberFirst = false
) {
  if (!accountNumber) {
    return accountName;
  }

  return numberFirst
    ? `${accountNumber} - ${accountName}`
    : `${accountName} - ${accountNumber}`;
}
