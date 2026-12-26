/**
 * Pacioli (issue 381, task wo1): the account an invoice line posts to when it
 * isn't its item's.
 *
 * - A purchase line may name a fixed asset account in Vietnam (211, 212, 213,
 *   217, 241, or under one of them), and in any country one for costs paid in
 *   advance (issue 319, prepaidLine.ts); no other. An item can't have one, and
 *   only import_purchase_invoices put a line there.
 * - An update writes the lines anew. A line whose item is on another account
 *   on the draft has to say which it means, whichever account and side it is
 *   (an import also puts lines on 242 or 6422): left out, it would go to the
 *   item's account and nobody would be told.
 *
 * What posts is as before: the core posts to whatever account a line has.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Money } from 'pesa';
import { AccountRootTypeEnum } from 'models/baseModels/Account/types';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { ModelNameEnum } from 'models/types';
import { FIXED_ASSET_ACCOUNTS } from 'regional/vn';
import { accountsBelow } from './accountsBelow';
import { AgentToolError, FieldIssue } from './errors';
import { fixedAssetTemplatesLeftOut } from './fixedAssetVat';
import { resolveAccountRef } from './imports/accounts';
import { dateToISO } from './money';
import { prepaidAccounts } from './prepaidLine';
import { s } from './spec';

/** The accounts a purchase line may name; none outside Vietnam. */
export async function fixedAssetAccounts(fyo: Fyo): Promise<Set<string>> {
  if (!isVietnamCompany(fyo)) return new Set();
  return accountsBelow(fyo, FIXED_ASSET_ACCOUNTS, {
    rootType: AccountRootTypeEnum.Asset,
  });
}

const DESCRIPTION =
  "Issues 381 and 319, a purchase line: the account this line posts to when it isn't the item's, by code or name. Omitted: the item's account. Two kinds, no other. (1) Vietnam, a fixed asset account, e.g. \"2111\" for a car (211, 212, 213, 217, 241 or an account under them): only when the document, the Human or their accountant says that the purchase is a fixed asset, never to change a result or a tax: its price then isn't a cost all at once. 212 (2112 under Circular 133), a leased asset, isn't for the lessor's invoices: the accountant says how those are booked. (2) An account for costs paid in advance, e.g. \"242\" in Vietnam or \"Prepaid expenses\", for a cost of several months such as a year's insurance or rent: only when the document, the Human or their accountant says that the cost is for later months, never to move a cost out of a month or a year. The VAT stays in the bill's month. Then ask the Human for the months, the first month and the cost account, from the contract, never your own guess; give them in request_approval's reason, and after posting create_allocation_schedule with exactly those (the answer's `prepaidLines` says so). Refused with a code: LINE_ACCOUNT_NOT_ALLOWED (`allowed`: the kinds this line may name), LINE_ACCOUNT_NOT_USABLE (unknown, a group, disabled), LINE_ACCOUNT_STOCK_ITEM, LINE_ACCOUNT_FROM_RECEIPT, LINE_ACCOUNT_NOT_HERE (a sale, or a company with no such account), and PREPAID_LINE_DISCOUNT for a bill with a prepaid line and a discount that posts to an account of its own.";

const input = (description: string) => ({
  account: s.optional(s.nullable(s.string({ max: 200, description }))),
});
export const lineAccountInput = input(DESCRIPTION);
export const lineAccountUpdateInput = input(
  `${DESCRIPTION} On either side and in any country: where the draft has this item on an account other than the item's (items[].account in the draft's answer), give that account again to keep it, or null for the item's account. If you didn't name that account yourself, tell the Human both and do as they say. Left out, the update is refused (LINE_ACCOUNT_LEFT_OUT).`
);

export interface LineOnDraft {
  item: string;
  account: string;
}

/** Each line's account, checked and set to its name; the refusals. */
export async function lineAccountIssues(
  fyo: Fyo,
  about: {
    schemaName: string;
    items: { item: string; account?: string | null }[];
    /** An update: the draft's lines as they are, and its receipt. */
    onDraft?: LineOnDraft[];
    receipt?: string | null;
  }
): Promise<FieldIssue[]> {
  const issues: FieldIssue[] = [];
  const isBill = about.schemaName === ModelNameEnum.PurchaseInvoice;
  let may: { assets: Set<string>; prepaid: Set<string> } | undefined;
  for (const [i, line] of about.items.entries()) {
    if (line.account === undefined && !about.onDraft) continue;
    const refuse = (
      code: string,
      message: string,
      more: Pick<FieldIssue, 'allowed'> = {}
    ) => issues.push({ field: `items[${i}].account`, code, message, ...more });
    const [item] = (await fyo.db.getAllRaw(ModelNameEnum.Item, {
      fields: ['trackItem', 'expenseAccount', 'incomeAccount'],
      filters: { name: line.item },
      limit: 1,
    })) as {
      trackItem?: unknown;
      expenseAccount?: string | null;
      incomeAccount?: string | null;
    }[];
    // An item that doesn't exist is refused by its own name.
    if (!item) continue;
    const usual = (isBill ? item.expenseAccount : item.incomeAccount) ?? '';
    const onDraft = new Set(
      (about.onDraft ?? [])
        .filter((l) => l.item === line.item && l.account)
        .map((l) => l.account)
    );
    onDraft.delete(usual);
    if (line.account === undefined) {
      if (onDraft.size)
        refuse(
          'LINE_ACCOUNT_LEFT_OUT',
          `on this draft, "${line.item}" posts to ${[...onDraft]
            .map((a) => `"${a}"`)
            .join(
              ' and '
            )}, not to the item's account "${usual}". Give account again to keep it, or account: null for the item's account`
        );
      continue;
    }
    if (line.account === null) continue;
    const found = await resolveAccountRef(fyo, line.account);
    if (found.ok && onDraft.has(found.name)) {
      line.account = found.name;
      continue;
    }
    if (isBill)
      may ??= {
        assets: await fixedAssetAccounts(fyo),
        prepaid: await prepaidAccounts(fyo),
      };
    if (!may || !(may.assets.size || may.prepaid.size)) {
      refuse(
        'LINE_ACCOUNT_NOT_HERE',
        `${
          isBill
            ? "this company has no account that a bill's line can name: one for costs paid in advance"
            : "only a purchase invoice's line can name its account"
        }. Leave it out: the line posts to the item's account`
      );
      continue;
    }
    if (item.trackItem) {
      refuse(
        'LINE_ACCOUNT_STOCK_ITEM',
        `"${line.item}" is a stock item: its bill clears what its receipt put in stock. For a fixed asset or a cost paid in advance, use an item that isn't tracked in stock (create_item)`
      );
      continue;
    }
    if (about.receipt) {
      refuse(
        'LINE_ACCOUNT_FROM_RECEIPT',
        `this bill was made from receipt ${about.receipt}, for goods in stock. Draft another bill for a fixed asset or a cost paid in advance`
      );
      continue;
    }
    if (!found.ok) {
      refuse('LINE_ACCOUNT_NOT_USABLE', found.message);
      continue;
    }
    if (!may.assets.has(found.name) && !may.prepaid.has(found.name)) {
      const prepaid = [...may.prepaid].sort();
      refuse(
        'LINE_ACCOUNT_NOT_ALLOWED',
        `"${found.name}" can't be named on a bill's line. ${[
          ...(may.assets.size
            ? [`a fixed asset account (${FIXED_ASSET_ACCOUNTS.join(', ')})`]
            : []),
          ...(prepaid.length
            ? [
                `an account for costs paid in advance (${prepaid
                  .slice(0, 5)
                  .map((a) => `"${a}"`)
                  .join(', ')}${prepaid.length > 5 ? ', …' : ''})`,
              ]
            : []),
        ]
          .join(' or ')
          .replace(
            /^a/,
            'A'
          )} can. For another account, use an item that posts to it (create_item)`,
        {
          allowed: [
            ...(may.assets.size ? ['fixedAsset'] : []),
            ...(prepaid.length ? ['prepaid'] : []),
          ],
        }
      );
      continue;
    }
    line.account = found.name;
  }
  return issues;
}

/**
 * Each line's account as a new document's input gives it: undefined for the
 * item's own. Refused when a new document can't name it.
 */
export async function accountsToCopy(
  fyo: Fyo,
  doc: Doc
): Promise<(string | undefined)[]> {
  const isBill = doc.schemaName === ModelNameEnum.PurchaseInvoice;
  const allowed = isBill ? await fixedAssetAccounts(fyo) : new Set<string>();
  const out: (string | undefined)[] = [];
  for (const [i, row] of ((doc.items ?? []) as Doc[]).entries()) {
    const account = String(row.account ?? '');
    const usual = String(
      (await fyo.getValue(
        ModelNameEnum.Item,
        String(row.item),
        isBill ? 'expenseAccount' : 'incomeAccount'
      )) ?? ''
    );
    if (account && account !== usual && !allowed.has(account))
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `line ${i + 1} of ${String(
          doc.name
        )} posts to "${account}", not to the account of its item "${String(
          row.item
        )}" ("${usual}"), where a copy would post. Either the line was put there on its own, or its item's account was changed since. Ask the Human which account is meant, then give body instead, with an item that posts there`,
        { field: 'fromDocument.name', reason: 'LINE_ACCOUNT_NOT_COPIED' }
      );
    out.push(account && account !== usual ? account : undefined);
  }
  return out;
}

export interface FixedAssetLines {
  /** `byItem`: nobody named the account; the line's item has it. */
  lines: { line: number; account: string; byItem: boolean }[];
  /** The templates on 1332 that these lines could have had. */
  on1331?: string[];
  message: string;
}

/** What to tell of a draft bill with lines on fixed asset accounts. */
export async function fixedAssetLinesField(
  doc: Doc
): Promise<{ fixedAssetLines?: FixedAssetLines }> {
  const { fyo } = doc;
  if (doc.schemaName !== ModelNameEnum.PurchaseInvoice) return {};
  const accounts = await fixedAssetAccounts(fyo);
  const rows = ((doc.items ?? []) as Doc[]).flatMap((row, i) =>
    accounts.has(String(row.account)) ? [{ row, line: i + 1 }] : []
  );
  if (!rows.length) return {};
  const lines: FixedAssetLines['lines'] = [];
  for (const { row, line } of rows)
    lines.push({
      line,
      account: String(row.account),
      byItem:
        row.account ===
        (await fyo.getValue(
          ModelNameEnum.Item,
          String(row.item),
          'expenseAccount'
        )),
    });
  const on1331 = await fixedAssetTemplatesLeftOut(
    fyo,
    dateToISO(doc.date) ?? '',
    rows.map(({ row }) => ({ account: String(row.account), tax: row.tax }))
  );
  // An import's VAT is stated for the account it is on, so another template
  // can't take it (STATED_VAT_NO_ROW).
  const isStated = ((doc.taxes ?? []) as Doc[]).some(
    (t) => t.statedAmount && !(t.statedAmount as Money).isZero()
  );
  const names = on1331.join(' and ');
  const isRegistered = await accountsBelow(fyo, ['211', '212', '213']);
  const collecting = await accountsBelow(fyo, ['241']);
  return {
    fixedAssetLines: {
      lines,
      ...(on1331.length ? { on1331 } : {}),
      message: [
        `Tell the Human before request_approval: ${lines
          .map(
            (l) =>
              `line ${l.line} posts to "${l.account}"${
                l.byItem ? ', because its item does' : ''
              }`
          )
          .join('; ')}.`,
        ...(lines.some((l) => !collecting.has(l.account))
          ? ["A fixed asset's price isn't a cost all at once."]
          : []),
        ...(lines.some((l) => collecting.has(l.account))
          ? [
              '241 only collects the cost until the asset is ready or the repair is finished. Then ask the accountant where it goes.',
            ]
          : []),
        ...(lines.some((l) => isRegistered.has(l.account))
          ? [
              "The bill doesn't put it in the fixed asset register, and nothing is depreciated until it is there: that is create_fixed_asset, once the bill has posted and the Human says so.",
            ]
          : []),
        ...(on1331.length
          ? [
              `Its VAT is on 1331; ${names} would put it on 1332. The VAT return counts both alike. If the Human or the accountant wants it on 1332: add ${names} with create_tax_template if the company doesn't have it, then ${
                isStated
                  ? 'discard_draft this draft and import the invoice again'
                  : "change the line's tax with update_draft_invoice"
              }.`,
            ]
          : []),
      ].join(' '),
    },
  };
}
