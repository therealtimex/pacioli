/**
 * Issue 382: what is said to the approver of a drafted payment to a foreign
 * contractor whose bill has goods, or whose owner answered whether goods and
 * services are priced separately:
 *
 * - `changed`: it withholds another tax than one drafted now would, as after
 *   an answer given while it waits;
 * - `ask`: nobody has answered, and the tax would be `less` with a yes;
 * - `unticked`: the answer is yes, and no line of the bill is marked as
 *   imported goods, so all of it is taxed as services.
 *
 * Read live, for display only: neither hashed nor signed, nothing is refused.
 */
import type { Doc } from 'fyo/model/doc';
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { ModelNameEnum } from 'models/types';
import {
  abs,
  formatUnits,
  parseUnits,
  roundHalfAwayFromZero as roundUnits,
  Units,
  ZERO,
} from '../decimal';
import { companyCurrency } from '../helpers';
import { dateToISO, moneyToString } from '../money';
import { companyDecimals } from '../tools/imports';
import type { FctGoodsNoteView } from '../viewTypes';
import { fctPlanFor } from './fctVoucher';

type Row = Record<string, unknown>;
const ONE = parseUnits('1')!;
const u = (v: unknown): Units => parseUnits(String(v ?? 0)) ?? ZERO;
const money = (v: unknown): Units =>
  v ? parseUnits(moneyToString(v as Money))! : ZERO;

export async function fctGoodsNote(
  doc: Doc,
  /** A rejection sends the whole batch back. */
  inBatch = false
): Promise<FctGoodsNoteView | null> {
  const fyo: Fyo = doc.fyo;
  if (
    doc.schemaName !== ModelNameEnum.JournalEntry ||
    doc.submitted ||
    doc.cancelled ||
    fyo.singles.SystemSettings?.countryCode !== 'vn'
  )
    return null;
  const lines = ((doc.accounts as Doc[]) ?? []).map((l) => ({
    account: String(l.account),
    party: l.party ? String(l.party) : null,
    bill:
      l.referenceType === ModelNameEnum.PurchaseInvoice && l.referenceName
        ? String(l.referenceName)
        : null,
    net: money(l.debit) - money(l.credit),
    foreign: u(l.foreignDebit) - u(l.foreignCredit),
    exchange: Boolean(l.isExchangeDifference),
  }));
  // Pacioli drafts one bill's payment to one contractor. Another entry is
  // somebody's own, and what it withholds is theirs to say.
  const theirs = lines.filter((l) => l.party);
  const [first] = theirs;
  if (
    !first?.bill ||
    theirs.some((l) => l.party !== first.party || l.bill !== first.bill)
  )
    return null;
  const accounts = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name', 'accountType', 'accountNumber'],
        filters: { name: ['in', lines.map((l) => l.account)] },
      })) as Row[]
    ).map((a) => [String(a.name), a])
  );
  const isTax = (account: string) =>
    ['3331', '33311', '3334'].includes(
      String(accounts.get(account)?.accountNumber)
    );
  const cash = lines.find(
    (l) =>
      l.net < ZERO &&
      ['Bank', 'Cash'].includes(String(accounts.get(l.account)?.accountType))
  );
  const total = (all: typeof lines) => all.reduce((n, l) => n + l.net, ZERO);
  const drafted = -total(lines.filter((l) => isTax(l.account)));
  if (!cash || drafted <= ZERO) return null;

  const paid = total(theirs);
  const foreign = theirs.reduce((n, l) => n + l.foreign, ZERO);
  const amount = foreign > ZERO ? foreign : paid;
  // On books kept in another currency: the đồng of one unit, as on the advice.
  const inVnd = companyCurrency(fyo) !== 'VND';
  const rate = inVnd ? parseUnits(String(doc.vndRate ?? '')) : null;
  if (inVnd && !rate) return null;
  const settled = !rate
    ? paid + total(lines.filter((l) => l.exchange))
    : foreign > ZERO
    ? foreign
    : roundUnits((paid * rate) / ONE, 0);
  const plan = await fctPlanFor(fyo, {
    party: first.party!,
    date: dateToISO(doc.date)!,
    settled,
    pays: { bill: first.bill, amount, voucher: String(doc.name) },
    cashAccount: cash.account,
    cashCurrency: 'VND',
    inVnd,
  });
  if (!plan?.drafted || !plan.goods) return null;
  const inBooks = (vnd: Units) =>
    rate ? roundUnits((vnd * ONE) / rate, companyDecimals(fyo)) : vnd;
  const now = inBooks(plan.tax);
  const less = plan.goods.less ? inBooks(plan.goods.less) : ZERO;
  // Another payment of the bill, posted since, can move a đồng (or a cent)
  // of its goods here, and with it the taxes' last figure.
  const step = rate ? ONE / 10n ** BigInt(companyDecimals(fyo)) : ONE;
  const figure = (x: Units) => formatUnits(x);
  const of = { party: plan.party, bill: first.bill, drafted: figure(drafted) };
  const unit = companyCurrency(fyo);
  const reject = inBatch
    ? 'reject the batch (all of it goes back), then draft it again'
    : 'reject it, then draft the payment again';
  if (abs(drafted - now) > 4n * step)
    return {
      ...of,
      kind: 'changed',
      now: figure(now),
      message: `This draft withholds ${figure(
        drafted
      )} ${unit} of foreign contractor tax. With what is saved for ${
        plan.party
      } now, it would be ${figure(now)}. Tell the Human to ${reject}.`,
    };
  if (less > ZERO)
    return {
      ...of,
      kind: 'ask',
      less: figure(less),
      message: `${first.bill} has imported goods, and nobody has said whether ${
        plan.party
      }'s goods and services are priced separately. If they are, the foreign contractor tax is ${figure(
        less
      )} ${unit} less. Tell the Human that the owner answers it on the Foreign contractors page, before anybody approves. After a yes: ${reject}.`,
    };
  if (plan.goods.unticked)
    return {
      ...of,
      kind: 'unticked',
      message: `${plan.party}'s goods and services are priced separately, and no line of ${first.bill} is marked as imported goods, so this whole payment is taxed as services. Ask the Human whether the bill has imported goods. If it has none, nothing is left to do. If it has, only the owner can tick them, on the Foreign contractors page, before anybody approves. After that: ${reject}.`,
    };
  return null;
}
