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

/** The VAT category and side of a template name, or null. */
export function parseVatTemplateName(
  name: string
): { category: VatCategory; side: 'OUT' | 'IN' } | null {
  const match = /^VAT-(10|8|5|0|KCT|KKKNT)-(OUT|IN)$/.exec(name);
  if (!match) {
    return null;
  }

  return { category: match[1] as VatCategory, side: match[2] as 'OUT' | 'IN' };
}

export function categoryRate(category: VatCategory): number {
  const rate = Number(category);
  return Number.isNaN(rate) ? 0 : rate;
}

/**
 * Issue 256: the categories that belong to the goods, so that an item's
 * template for one side may stand for the other side's
 * (models/baseModels/Tax/counterpartTax.ts). 0 and KKKNT belong to the deal
 * (goods exported at 0% were normally bought with VAT). KCT isn't here:
 * goods can be KCT for one seller and not for another; adding 'KCT' to this
 * line is all it takes once an accountant says it carries.
 */
export const VAT_CATEGORIES_OF_GOODS: readonly VatCategory[] = ['10', '8', '5'];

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
