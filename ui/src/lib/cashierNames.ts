/**
 * #65 P2 (lead r80 item 5, r82): a cashier's session's batch is drafted by
 * `cashier:<id>` (and requested by `till:cashier:<id>`). The approval pages
 * name the cashier from GET /api/till/cashiers, which lists revoked ones
 * too (a cashier is never deleted); "a cashier" when the id isn't listed or
 * the list can't be read. Read when a page first shows such an id, and
 * again for an id it didn't list (a cashier added since), once per id.
 * Names only: the list never carries a token or a digest.
 */
import { reactive } from 'vue';
import { cashierIdOf } from './cashiers';
import type { Cashier } from './cashiers';
import { session, t } from './session';
import { samePerson } from './till';
import { api } from './useApi';

const read = reactive({
  /** The sign-in the list was read with (another company, another list). */
  token: '',
  byId: {} as Record<string, Cashier>,
  /** Ids read for and not listed: not read for again with this sign-in. */
  unlisted: [] as string[],
});
let reading: Promise<void> | null = null;

/** Issue 199: names the page's own record gives, by sign-in id. */
const given = reactive({ token: '', byId: {} as Record<string, string> });

/**
 * Issue 199: a till batch carries its cashier's name. An approver other than
 * the owner can't read the list, and must still see whose session it was.
 */
export function giveCashierName(who: string | null | undefined, name: string) {
  const id = cashierIdOf(who);
  if (!id || !name) return;
  if (given.token !== (session.token ?? '')) given.byId = {};
  given.token = session.token ?? '';
  given.byId[id] = name;
}

/** Reads the list for `id` unless it is there, or was read for already. */
function readFor(tk: string, id: string) {
  if (reading) return;
  if (read.token === tk && (read.byId[id] || read.unlisted.includes(id)))
    return;
  reading = api
    .cashiers(tk)
    .then(({ cashiers }) => {
      read.byId = Object.fromEntries(cashiers.map((c) => [c.id, c]));
    })
    .catch(() => {
      read.byId = {};
    })
    .finally(() => {
      if (read.token !== tk) read.unlisted = [];
      read.token = tk;
      if (!read.byId[id]) read.unlisted.push(id);
      reading = null;
    });
}

/** Whether `who` (a batch's draftedBy or requestedBy) is a cashier's. */
export const isCashierWho = (who: string | null | undefined) =>
  cashierIdOf(who) !== null;

/**
 * A cashier's name for `who`, or "a cashier" while unknown; null when `who`
 * isn't a cashier's (the page shows it as before).
 */
export function cashierName(who: string | null | undefined): string | null {
  const id = cashierIdOf(who);
  if (!id) return null;
  // Only the approver reads the list (a cashier never sees approval pages).
  if (session.token && session.role === 'approver') readFor(session.token, id);
  return (
    read.byId[id]?.fullName ??
    (given.token === (session.token ?? '') ? given.byId[id] : undefined) ??
    t('cashiers.someone')
  );
}

/**
 * "Drafted in the approval UI by …", or at the till: by a cashier (their
 * sign-in), or (Product/UX r173 S4 2) by the owner who ran the till.
 */
export function draftedByText(
  draftedBy: string,
  atTill = false,
  /** Issue 182: a till batch's second maker, who asked again. */
  second?: string | null,
  /** Issue 199: the approver who counted and closed a cashier's session. */
  countedBy?: string | null
): string {
  if (countedBy) {
    const name = requesterText(draftedBy);
    return second && !samePerson(second, countedBy)
      ? t('own.countedForCashierAsked', { name, counted: countedBy, second })
      : t('own.countedForCashier', { name, counted: countedBy });
  }
  if (second)
    return t('own.draftedAtTillByTwo', {
      name: requesterText(draftedBy),
      second,
    });
  const name = cashierName(draftedBy);
  if (name !== null) return t('own.draftedByCashier', { name });
  return atTill
    ? t('own.draftedAtTillBy', { name: requesterText(draftedBy) })
    : t('own.draftedBy', { name: draftedBy });
}

/**
 * A requester as shown: a cashier's name for `till:cashier:<id>`; an owner's
 * till batch without the raw `till:` (Product/UX r173 S4 2).
 */
export const requesterText = (who: string) =>
  cashierName(who) ?? who.replace(/^till:/, '');
