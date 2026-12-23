/**
 * Task lp1 (follow-ups 28 and 29): approving a payment, or a journal line
 * against an invoice, that takes more than its invoice still owes is refused
 * (`details.reason` SETTLED_SINCE, agent-tools/settledSince.ts). The server's
 * sentence is English: the page words it from the details, in its language,
 * so whoever approves reads what was settled and what to do next. Null for
 * another refusal, or when a detail is missing (an older server): then the
 * server's sentence is shown.
 */
import type { ApiError } from './api';
import { documentTypeName } from './docTypes';
import { amt } from './format';

type T = (key: string, params?: Record<string, string | number>) => string;

export function settledRefusalWords(err: ApiError, t: T): string | null {
  const d = (err.details ?? {}) as Record<string, unknown>;
  // `at`: what the decision was on; the request's refusals have none.
  if (d.reason !== 'SETTLED_SINCE' || (d.at !== 'single' && d.at !== 'batch'))
    return null;
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  const [name, invoice] = [text(d.name), text(d.invoice)];
  const type = text(d.schemaName);
  if (!name || !invoice || !type) return null;
  const paid = { paymentType: d.paymentType };
  const document = `${documentTypeName(t, type, paid)} ${name}`;
  const currency = text(d.currency);
  const money = (v: unknown) =>
    text(v) && currency ? `${amt(v, currency)} ${currency}` : '';
  const [amount, owes] = [money(d.takes), money(d.left)];
  const cancelled = d.cancelled === true;
  const nothing = cancelled || d.nothingLeft === true;
  if (!cancelled && (!amount || !owes)) return null;

  // Issue 317: a tie whose refund went, and a refund of a credit or debit
  // note, in words of their own.
  const tie = d.refund === true;
  const own = tie ? 'settled.tie' : d.isReturn ? 'settled.refund' : 'settled';
  const why = cancelled
    ? `${tie ? own : 'settled'}.cancelled`
    : `${own}.${nothing ? 'nothing' : 'only'}${
        d.afterOthers && !tie ? 'After' : ''
      }`;
  const then = d.part
    ? nothing
      ? 'settled.without'
      : 'settled.part'
    : nothing
    ? 'settled.discard'
    : 'settled.again';
  const batch = d.at === 'batch';
  return [
    t(why, { document, amount, invoice, owes }),
    t(batch ? 'settled.rejectBatch' : 'settled.reject'),
    t(then, { name, invoice, owes }),
    ...(batch && Number(d.documents) > 1 ? [t('settled.rest')] : []),
  ].join(' ');
}
