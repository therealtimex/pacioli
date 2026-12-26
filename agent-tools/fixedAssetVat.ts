import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { cannotDeductVatOn } from 'models/baseModels/Invoice/vatInCost';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import {
  fixedAssetTemplates,
  onFixedAsset,
} from 'models/baseModels/Tax/counterpartTax';
import {
  FIXED_ASSET_VAT_ACCOUNT,
  FIXED_ASSET_VAT_CATEGORIES,
  fixedAssetVatTemplateName,
  parseVatTemplateName,
  VatCategory,
  vatTemplateName,
} from 'regional/vn';

/**
 * Issue 291: whether to tell a Vietnamese company of the templates for input
 * VAT on fixed assets: its chart has 1332, and no tax template is on it. Not
 * one known not to deduct its VAT on the day: that is in the asset's cost.
 */
export async function offersFixedAssetVat(
  fyo: Fyo,
  today: string
): Promise<boolean> {
  if (!isVietnamCompany(fyo) || (await cannotDeductVatOn(fyo, today)))
    return false;
  const account = await getAccountByCode(fyo, FIXED_ASSET_VAT_ACCOUNT);
  if (!account) return false;
  for (const field of ['account', 'payment_account'])
    if (
      (
        await fyo.db.getAllRaw('TaxDetail', {
          fields: ['name'],
          filters: { [field]: account.name },
          limit: 1,
        })
      ).length
    )
      return false;
  return true;
}

/**
 * The template a drafted line takes for a VAT category: 1332's where the line
 * is booked to a fixed asset (211, 212, 213, 217, 241) and the company has it at
 * that rate, else the everyday one.
 */
export async function vatTemplateFor(
  fyo: Fyo,
  side: 'OUT' | 'IN',
  account: string
): Promise<(category: VatCategory) => string> {
  const has =
    side === 'IN' && (await onFixedAsset(fyo, account))
      ? await fixedAssetTemplates(fyo)
      : new Set<string>();
  return (category) => {
    const asset = fixedAssetVatTemplateName(category);
    return has.has(asset) ? asset : vatTemplateName(category, side);
  };
}

/** Purchase VAT of a fixed asset that an import put on 1331. */
export interface FixedAssetOn1331 {
  /** The templates that would have taken it, which the company hasn't. */
  templates: string[];
  message: string;
}

/**
 * Issue 291 (agent-dev): said of an imported draft on a fixed asset whose VAT
 * went to 1331, because the company has no template on 1332 at its rate. The
 * way out is run to the end in testFixedAssetVatImport291.spec.ts. Nothing
 * for a company that can't deduct the VAT: it is in the cost.
 */
export async function fixedAssetOn1331Field(
  fyo: Fyo,
  side: 'OUT' | 'IN',
  account: string,
  date: string,
  categories: VatCategory[]
): Promise<{ fixedAssetOn1331?: FixedAssetOn1331 }> {
  if (side !== 'IN' || !(await onFixedAsset(fyo, account))) return {};
  const templates: string[] = [];
  for (const c of FIXED_ASSET_VAT_CATEGORIES) {
    const asset = fixedAssetVatTemplateName(c);
    // One of that name in another shape can't be added again.
    if (categories.includes(c) && !(await fyo.db.exists('Tax', asset)))
      templates.push(asset);
  }
  if (
    !templates.length ||
    !(await getAccountByCode(fyo, FIXED_ASSET_VAT_ACCOUNT)) ||
    (await cannotDeductVatOn(fyo, date))
  )
    return {};
  const names = templates.join(' and ');
  return {
    fixedAssetOn1331: {
      templates,
      message: `This bill is booked to a fixed asset, and its VAT is on 1331: the company has no ${names}, which puts it on 1332. The VAT return counts both alike. To have it on 1332: discard_draft this draft, add ${names} with create_tax_template, then import the invoice again.`,
    },
  };
}

/**
 * Issue 381: the templates on 1332 that a draft's fixed asset lines could
 * have had and don't, whether or not the company has added them yet.
 */
export async function fixedAssetTemplatesLeftOut(
  fyo: Fyo,
  date: string,
  lines: { account: string; tax: unknown }[]
): Promise<string[]> {
  const out = new Set<string>();
  for (const { account, tax } of lines) {
    const category = parseVatTemplateName(String(tax ?? ''))?.category;
    if (
      category &&
      FIXED_ASSET_VAT_CATEGORIES.includes(category) &&
      tax !== fixedAssetVatTemplateName(category) &&
      (await onFixedAsset(fyo, account))
    )
      out.add(fixedAssetVatTemplateName(category));
  }
  if (
    !out.size ||
    !(await getAccountByCode(fyo, FIXED_ASSET_VAT_ACCOUNT)) ||
    (await cannotDeductVatOn(fyo, date))
  )
    return [];
  return [...out];
}
