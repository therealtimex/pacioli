/**
 * Issue 423: tax on a bill that the supplier isn't paid, on an account that
 * isn't for VAT by its number: VAT that the company owes itself on an account
 * without a number, tax it withholds (3335), or money kept back (338). The
 * price before tax doesn't get lower by it. On 33311 and 33312 the list has
 * that already.
 *
 * Line by line. On an account that may be for VAT, it stands first against tax
 * that the list doesn't read on that line: of such tax only what the supplier
 * is paid is in the price (BILLS_OWE_UNKNOWN_VAT). A row below zero on an
 * income or cost account can be a lower price, so it stays as it is.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { mayBeVat } from 'models/baseModels/Tax/taxSide';
import { ModelNameEnum } from 'models/types';

export interface NotPaid {
  /** By account: how much of its rows below zero is a part of the price. */
  back: Map<string, number>;
  /** And how much of them can be VAT that the return deducts. */
  mayOwe: Map<string, number>;
  /** By account: how much of the tax not read here the supplier is paid. */
  paid: Map<string, number>;
  /** Such rows by line, as they aren't VAT of that line. */
  aside: Map<number, Set<string>>;
}

interface Side {
  /** Whether the list reads VAT from this account. */
  isInput: (account: string) => Promise<boolean>;
  /** Whether what is below zero there is back in the price already. */
  isOwed: (account: string) => boolean;
}

/** `part` of `all`, 0 to 1; exactly 1 when they are the same amount. */
const share = (part: number, all: number): number =>
  !all ? 0 : Math.abs(all - part) < all * 1e-9 ? 1 : part / all;

export function taxNotPaidOf(fyo: Fyo) {
  const kinds = new Map<string, { mayBe: boolean; inPrice: boolean }>();
  const kindOf = async (account: string) => {
    const known = kinds.get(account);
    if (known) return known;
    const root = await fyo.getValue(ModelNameEnum.Account, account, 'rootType');
    const kind = {
      mayBe: await mayBeVat(fyo, account),
      inPrice: root === 'Asset' || root === 'Liability',
    };
    kinds.set(account, kind);
    return kind;
  };

  /** Null: the bill has no such tax. */
  return async (
    invoice: Invoice,
    { isInput, isOwed }: Side
  ): Promise<NotPaid | null> => {
    const isLeft = async (account: string, later?: string | null) =>
      !isOwed(account) &&
      !(await isInput(account)) &&
      !(later && (await isInput(later)));
    let has = false;
    for (const row of (invoice.taxes ?? []) as Doc[])
      if (Number(row.rate) < 0 && (await isLeft(String(row.account))))
        has = true;
    if (!has) return null;

    const all = new Map<string, number>();
    const sums = {
      back: new Map<string, number>(),
      mayOwe: new Map<string, number>(),
      paid: new Map<string, number>(),
    };
    const add = (to: Map<string, number>, account: string, n: number) =>
      to.set(account, (to.get(account) ?? 0) + n);
    const aside = new Map<number, Set<string>>();
    const taxItems = await invoice.getTaxItems();
    let next = 0;
    for (const [line, item] of ((invoice.items ?? []) as Doc[]).entries()) {
      if (!item.tax) continue;
      const { details } = (await invoice.getTax(item.tax as string)) as Doc;
      const count = (details as Doc[] | undefined)?.length ?? 0;
      const below: { account: string; amount: number; mayBe: boolean }[] = [];
      const unread: { account: string; amount: number }[] = [];
      let deducted = 0;
      for (const row of taxItems.slice(next, (next += count))) {
        const { account, rate, payment_account: later } = row.details;
        const amount = Math.abs(row.taxAmount.float);
        if (rate < 0) {
          // What it owes itself on 33311 has a note of its own.
          if (isOwed(account)) deducted -= amount;
          else if (await isLeft(account, later)) {
            const { mayBe, inPrice } = await kindOf(account);
            if (mayBe || inPrice) below.push({ account, amount, mayBe });
          }
        } else if (rate > 0) {
          if (!(await isLeft(account, later))) deducted += amount;
          else if ((await kindOf(account)).mayBe)
            unread.push({ account, amount });
        }
      }
      const sum = (of: { amount: number }[]) =>
        of.reduce((n, r) => n + r.amount, 0);
      const other = sum(below.filter((r) => r.mayBe));
      const against = Math.min(other, sum(unread));
      for (const { account, amount } of unread) {
        add(all, `+${account}`, amount);
        add(sums.paid, account, amount * (1 - share(against, sum(unread))));
      }
      let left = Math.max(deducted, 0);
      for (const { account, amount, mayBe } of below) {
        add(all, account, amount);
        const inPrice = (await kindOf(account)).inPrice;
        const back = !inPrice
          ? 0
          : mayBe
          ? amount * (1 - share(against, other))
          : amount;
        if (!back) continue;
        add(sums.back, account, back);
        aside.set(line, (aside.get(line) ?? new Set<string>()).add(account));
        if (!mayBe) continue;
        const owes = Math.min(left, back);
        left -= owes;
        add(sums.mayOwe, account, owes);
      }
    }
    const sharesOf = (of: Map<string, number>, sign = '') =>
      new Map(
        [...of].map(([account, n]) => [
          account,
          share(n, all.get(`${sign}${account}`) ?? 0),
        ])
      );
    return {
      back: sharesOf(sums.back),
      mayOwe: sharesOf(sums.mayOwe),
      paid: sharesOf(sums.paid, '+'),
      aside,
    };
  };
}
