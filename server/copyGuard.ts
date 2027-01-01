/**
 * Issue 376: what still works in a company file that is read only, because it
 * is a copy or nobody has decided yet (agent-tools/companyCopy.ts).
 *
 * Every write route is here with its answer. What a `read` copy signs is
 * signed with the books' keys, so what the books would believe is refused.
 * One that isn't here is refused, and a test reads the router itself and
 * names the ones that aren't (testCompanyCopy376).
 */
import { companyCopy, refuseReadOnlyCopy } from '../agent-tools/companyCopy';
import { serialized } from '../agent-tools/invoke';
import type { Answer } from '../agent-tools/passkeyChanges';
import type { Fyo } from 'fyo';
import { refusalOf } from './passkeyGuard';

const FIGURES = 'It drafts, decides or posts, or changes what figures go by.';
const SIGNED = 'It is signed with a key of the books, which would believe it.';
const LETS_IN = 'A sign-in made here would count in the books too.';
const ASKS = 'Nobody is ever asked from a copy.';
const TAKES_AWAY = 'It only takes away.';
const READS = 'It keeps nothing.';
const COPY = 'The mark itself.';
const KEYS = 'Keys of this copy: they only set it apart.';
const COMPANIES = 'Another company, or the list of them.';
const ITSELF = 'It refuses by itself what a copy must not do.';
const COMPARES =
  'It keeps a comparison with the file, as compare_old_trial_balance does: that belongs in the books.';
const RECORD =
  'The record of the ledger rows goes on in the books, not in a copy.';

export interface InCopy {
  works: boolean;
  why: string;
}
const works = (why: string): InCopy => ({ works: true, why });
const refused = (why: string): InCopy => ({ works: false, why });

export const IN_READ_ONLY_COPY: Record<string, InCopy> = {
  'POST /api/company-copy/mark': works(COPY),
  'POST /api/company-copy/change': works(COPY),
  'POST /api/company-copy/keep': works(COPY),
  'POST /api/company-copy/books': works(COPY),
  'POST /api/company-copy/new-keys': works(KEYS),

  'POST /api/books-check/run': works('It only compares.'),
  'POST /api/books-check/on': refused(RECORD),
  'POST /api/books-check/documents': refused(RECORD),
  'POST /api/books-check/off': refused(RECORD),
  'POST /api/books-check/again': refused(RECORD),
  'POST /api/books-check/accept': works(
    'Only the note beside this file, which a copy has of its own.'
  ),

  /* Decisions, and what is signed. */
  'POST /api/approvals/:id/decide': refused(FIGURES),
  'POST /api/approvals/:id/withdraw': refused(FIGURES),
  'POST /api/approvals/:id/money': refused(FIGURES),
  'POST /api/approvals/:id/post': refused(FIGURES),
  'POST /api/approvals/request': refused(FIGURES),
  'POST /api/approvals/changes/discard': works(TAKES_AWAY),
  'POST /api/approvals/rules': refused(SIGNED),
  'POST /api/approvals/rules/confirm': refused(SIGNED),
  'POST /api/approvals/rules/confirm-here': refused(SIGNED),
  'POST /api/approvals/rules/older-file': refused(SIGNED),
  'POST /api/approvals/rules/preview': works(READS),
  'POST /api/approvals/credentials': refused(LETS_IN),
  'POST /api/approvals/credentials/:id/revoke': works(TAKES_AWAY),
  // Issue 414: nobody signs in to a copy with a password.
  'POST /api/sign-in': works(ITSELF),
  'POST /api/owner-account/prepare': refused(LETS_IN),
  'POST /api/owner-account': refused(LETS_IN),
  'POST /api/owner-account/confirm': refused(LETS_IN),
  'POST /api/owner-account/change-password': refused(LETS_IN),
  'POST /api/owner-account/browsers/end': works(TAKES_AWAY),
  'POST /api/owner-account/sign-out': works(TAKES_AWAY),
  'POST /api/users': refused(LETS_IN),
  'POST /api/users/:id/passphrase': refused(LETS_IN),
  'POST /api/users/:id/confirm': refused(LETS_IN),
  // Issue 414 U3.2b: the owner's passkey behind a person's password.
  'POST /api/users/:id/passkey-confirm': refused(LETS_IN),
  'POST /api/users/:id/tap-yes': refused(LETS_IN),
  'POST /api/users/:id/tap-no': works(TAKES_AWAY),
  'POST /api/users/:id/end-old-key': works(TAKES_AWAY),
  'POST /api/users/:id/remove': works(TAKES_AWAY),
  'POST /api/my-sign-in/change-password': refused(LETS_IN),
  'POST /api/my-sign-in/sign-out': works(TAKES_AWAY),
  'POST /api/my-sign-in/waiting/sign-out': works(TAKES_AWAY),
  'POST /api/till/cashiers': refused(LETS_IN),
  'POST /api/till/cashiers/:id/revoke': works(TAKES_AWAY),

  /* Issue 310: nobody is asked from a copy. */
  'POST /api/asking/enter': refused(ASKS),
  'POST /api/asking/approve': refused(ASKS),
  'POST /api/asking/limits': refused(ASKS),
  'POST /api/asking/start': refused(ASKS),
  'POST /api/asking/go-on': refused(ASKS),
  'POST /api/asking/settle': refused(ASKS),
  'POST /api/asking/answer': refused(ASKS),
  'POST /api/asking/no-reminder': refused(ASKS),
  'POST /api/asking/remove': works(TAKES_AWAY),
  'POST /api/asking/remove-answer': works(TAKES_AWAY),
  'POST /api/asking/stop': works(TAKES_AWAY),

  /* What figures go by. */
  'POST /api/approvals/settings': refused(FIGURES),
  'POST /api/approvals/period-lock': refused(FIGURES),
  'POST /api/approvals/card-clearing': refused(FIGURES),
  'POST /api/approvals/contribution-value': refused(FIGURES),
  'POST /api/approvals/control-finding-answer': refused(FIGURES),
  'POST /api/note-totals/answer': refused(FIGURES),
  'POST /api/open-amounts/answer': refused(FIGURES),
  'POST /api/approvals/control-signoff': refused(FIGURES),
  'POST /api/approvals/donor-letter': refused(FIGURES),
  'POST /api/approvals/donor-restrictions': refused(FIGURES),
  'POST /api/approvals/donor-settlement-purpose': refused(FIGURES),
  'POST /api/approvals/fixed-asset-match': refused(FIGURES),
  'POST /api/approvals/household-owner-answer': refused(FIGURES),
  'POST /api/approvals/loyalty-points-correction': refused(FIGURES),
  'POST /api/approvals/property-units': refused(FIGURES),
  'POST /api/approvals/purchase-payment-answer': refused(FIGURES),
  'POST /api/approvals/put-lines-back': refused(FIGURES),
  'POST /api/approvals/recurring-period-answer': refused(FIGURES),
  'POST /api/approvals/old-books-again': refused(COMPARES),
  'POST /api/card-clearing/payout': refused(FIGURES),
  'POST /api/till/sessions': refused(FIGURES),
  'POST /api/till/sessions/:name/:what': refused(FIGURES),
  'POST /api/till/sessions/:name/sales/:invoice/discard': refused(FIGURES),
  'POST /api/ui/drafts/fund-transfer': refused(FIGURES),
  'POST /api/ui/drafts/journal-entry': refused(FIGURES),
  'POST /api/ui/drafts/journal-entry-links': refused(FIGURES),
  'POST /api/ui/drafts/payment': refused(FIGURES),
  'POST /api/ui/drafts/purchase-invoice': refused(FIGURES),
  'POST /api/ui/drafts/restriction-release': refused(FIGURES),
  'POST /api/ui/drafts/sales-invoice': refused(FIGURES),
  'POST /api/ui/drafts/source-attach': refused(FIGURES),
  'POST /api/ui/drafts/source-detach': refused(FIGURES),
  'POST /api/ui/drafts/source-put-back': refused(FIGURES),
  'POST /api/ui/records/source-put-back': refused(FIGURES),

  /* Reads that take their question in the body. */
  'POST /api/view/fct-return': works(READS),
  'POST /api/view/pit-finalisation': works(READS),
  'POST /api/view/pit-return': works(READS),

  /* The agent: its tools that write are refused one by one (invoke.ts). */
  'POST /api/agent-tools/:tool': works(ITSELF),
  'POST /api/agent-tools/attach_source': works(ITSELF),
  'POST /api/agent-tools/create_draft_expense_claim': works(ITSELF),
  'POST /api/agent-tools/finance/budget-variance': works(READS),
  'POST /api/agent-tools/finance/cash-bridge': works(READS),
  'POST /api/agent-tools/finance/cash-forecast': works(READS),
  'POST /api/agent-tools/finance/chase-list': works(READS),
  'POST /api/agent-tools/finance/explain-change': works(READS),
  'POST /api/agent-tools/finance/kpis': works(READS),
  'POST /api/agent-tools/finance/payment-behaviour': works(READS),
  'POST /api/agent-tools/finance/tax-calendar': works(READS),
  'POST /api/agent-token': works(KEYS),
  'POST /api/agent-access/always': works(KEYS),
  'POST /api/agent-access/dismiss': works(TAKES_AWAY),
  'POST /api/einvoices/:invoice/retry': works(ITSELF),

  'POST /api/companies': works(COMPANIES),
  'PATCH /api/companies/:id': works(COMPANIES),
  'POST /api/companies/:id/agent-token': works(COMPANIES),
  'POST /api/companies/:id/agent-token/replace': works(COMPANIES),
  'POST /api/companies/:id/approver-token': works(COMPANIES),
  'POST /api/companies/:id/archive': works(COMPANIES),
  'POST /api/companies/:id/unarchive': works(COMPANIES),
  'POST /api/companies/:id/workspace': works(COMPANIES),
  'POST /api/companies/:id/workspace/unbind': works(COMPANIES),
  'POST /api/setup/claim': works('Before there is a company.'),
  'POST /api/setup/company': works('Before there is a company.'),

  /* The person's own device: a change it signs runs by its own route. */
  'POST /api/device/ceremonies': works(ITSELF),
  'POST /api/device/ceremonies/:id/typed': works(ITSELF),
  'POST /api/device/ceremonies/:id/created': works(ITSELF),
  'POST /api/device/ceremonies/:id/let-in': works(ITSELF),
  'POST /api/device/ceremonies/:id/signed': works(ITSELF),
  'POST /api/device/changes/:id/start': works(ITSELF),
  'POST /api/device/changes/signed/:ceremony': works(ITSELF),
  'POST /api/device/put-back': works(ITSELF),
  'POST /api/device/approvals/:id/start': refused(FIGURES),
  'POST /api/device/approvals/signed/:ceremony': refused(FIGURES),
  'POST /api/device/withdrawals/:id/start': refused(FIGURES),
  'POST /api/device/withdrawals/signed/:ceremony': refused(FIGURES),
  'POST /api/device/withdrawn-money/:id/start': refused(FIGURES),
  'POST /api/device/withdrawn-money/signed/:ceremony': refused(FIGURES),
};

/** The answer in the route's place, or null: it works in this file now. */
export async function refuseInCopy(
  method: string,
  pattern: string,
  fyo: Fyo
): Promise<Answer | null> {
  if (IN_READ_ONLY_COPY[`${method} ${pattern}`]?.works) return null;
  try {
    refuseReadOnlyCopy(await serialized(() => companyCopy(fyo)), 'page');
    return null;
  } catch (error) {
    return refusalOf(error);
  }
}
