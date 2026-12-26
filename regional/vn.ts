/**
 * Pacioli (Spike 04 / WP1.1): Vietnam (TT133) regional records.
 *
 * - VAT templates. Upstream's Tax template has one account per tax line, used
 *   by sales and purchases alike, so there are two sets: `VAT-<rate>-OUT`
 *   posts output VAT to 33311 (sales), `VAT-<rate>-IN` input VAT to 1331
 *   (purchases). KCT (not subject to VAT) and KKKNT (not declared, not paid)
 *   have rate 0 and are told apart by name.
 * - Default accounts by TT133 code: round off and write off 811, exchange
 *   gain 515, loss 635, revaluation 4131.
 */
import { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';

export const VAT_CATEGORIES = ['10', '8', '5', '0', 'KCT', 'KKKNT'] as const;
export type VatCategory = typeof VAT_CATEGORIES[number];

export const OUTPUT_VAT_ACCOUNT = '33311';
export const INPUT_VAT_ACCOUNT = '1331';

export function vatTemplateName(category: VatCategory, side: 'OUT' | 'IN') {
  return `VAT-${category}-${side}`;
}

/**
 * Input VAT on fixed assets (TSCĐ, the chart's word for 1332), issue 291:
 * templates a company adds when it needs them, never setup's own. Named and
 * worded by finance-architect, 2026-12-22.
 */
export const FIXED_ASSET_VAT_ACCOUNT = '1332';
export const FIXED_ASSET_VAT_CATEGORIES: readonly VatCategory[] = [
  '10',
  '8',
  '5',
];
/**
 * What a line must be booked to before such a template is proposed, and what
 * a purchase line may name (issue 381).
 */
export const FIXED_ASSET_ACCOUNTS = ['211', '212', '213', '217', '241'];

export const isFixedAssetCode = (accountNumber: unknown): boolean =>
  FIXED_ASSET_ACCOUNTS.some((c) => String(accountNumber ?? '').startsWith(c));

export const fixedAssetVatTemplateName = (category: VatCategory) =>
  `VAT-${category}-IN-TSCD`;

export interface VatTemplateName {
  category: VatCategory;
  side: 'OUT' | 'IN';
  /** On 1332, for fixed assets; left out otherwise. */
  fixedAssets?: true;
}

/** The VAT category and side of a template name, or null. */
export function parseVatTemplateName(name: string): VatTemplateName | null {
  const match = /^VAT-(10|8|5|0|KCT|KKKNT)-(OUT|IN)(-TSCD)?$/.exec(name);
  if (!match) return null;
  const category = match[1] as VatCategory;
  const side = match[2] as 'OUT' | 'IN';
  if (!match[3]) return { category, side };
  return side === 'IN' && FIXED_ASSET_VAT_CATEGORIES.includes(category)
    ? { category, side, fixedAssets: true }
    : null;
}

export function categoryRate(category: VatCategory): number {
  const rate = Number(category);
  return Number.isNaN(rate) ? 0 : rate;
}

/**
 * Issue 256: the categories an item's template for one side may carry to the
 * other (models/baseModels/Tax/counterpartTax.ts): the ones that don't depend
 * on who sells or buys. Read by finance-architect on 2026-12-21, to be
 * confirmed by an accountant (VAT Law, consolidated 12/VBHN-VPQH):
 * - 10: everything not listed at another rate (Art. 9(3)).
 * - 8: the cut applies alike at import, production and trade (Decree
 *   174/2025 Art. 1(1)(c)), on the days it is in force.
 * - Not 5 or KCT: the same farm produce is KCT from the grower and not
 *   declared between companies (Art. 5(1)), and 5% to others (Art.
 *   9(2)(d)). A template can't tell rice from medicine.
 * - Not 0 or KKKNT: they belong to the deal.
 */
export const VAT_CATEGORIES_OF_GOODS: readonly VatCategory[] = ['10', '8'];

export const VN_DATE_FORMAT = 'dd/MM/yyyy';

export async function createVietnamRecords(fyo: Fyo) {
  // core-verify r1 R2: upstream never applies countryInfo's date_format, so
  // Vietnam's day-first format is set here, whatever the chart.
  await fyo.doc
    .getDoc(ModelNameEnum.SystemSettings)
    .then((s) => s.setAndSync({ dateFormat: VN_DATE_FORMAT }));

  if (!(await getAccountByCode(fyo, OUTPUT_VAT_ACCOUNT))) {
    // Vietnam with another chart (e.g. the standard one): no TT133 records.
    return;
  }

  await createVatTemplates(fyo);
  await setDefaultAccounts(fyo);
}

async function accountName(fyo: Fyo, code: string): Promise<string> {
  const account = await getAccountByCode(fyo, code);
  if (!account) {
    throw new Error(`Vietnam pack: account ${code} is missing.`);
  }

  return account.name;
}

async function createVatTemplates(fyo: Fyo) {
  const sides = [
    ['OUT', OUTPUT_VAT_ACCOUNT],
    ['IN', INPUT_VAT_ACCOUNT],
  ] as const;
  for (const [side, code] of sides) {
    const account = await accountName(fyo, code);
    for (const category of VAT_CATEGORIES) {
      const name = vatTemplateName(category, side);
      if (await fyo.db.exists(ModelNameEnum.Tax, name)) {
        continue;
      }

      await fyo.doc
        .getNewDoc(ModelNameEnum.Tax, {
          name,
          details: [{ account, rate: categoryRate(category) }],
        })
        .sync();
    }
  }
}

async function setDefaultAccounts(fyo: Fyo) {
  const defaults: Record<string, string> = {
    roundOffAccount: '811',
    writeOffAccount: '811',
    exchangeGainAccount: '515',
    exchangeLossAccount: '635',
    exchangeRevaluationAccount: '4131',
  };
  const settings = fyo.singles.AccountingSettings!;
  for (const [field, code] of Object.entries(defaults)) {
    await settings.set(field, await accountName(fyo, code));
  }

  await settings.sync();
}
