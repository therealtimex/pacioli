/**
 * Issue 226: what the VAT return says of the days on which contractors' VAT was
 * paid (contractorTaxDays.ts). Loud only where the books have no payment: most
 * companies pay the tax the month after, and a notice every month isn't read.
 */
import type { TaxDay, TaxDays } from './contractorTaxDays';
import { above } from './contractorTaxPaid';
import { formatUnits, Units, ZERO } from './decimal';
import type { ContractorTaxDay, ContractorTaxDays } from './viewTypes';

const money = (v: Units) => formatUnits(v, 2);
const rowOf = ({ amount, ...x }: TaxDay): ContractorTaxDay => ({
  ...x,
  amount: money(amount),
});
const lineOf = (x: ContractorTaxDay) =>
  `${x.amount} for ${x.parties.join(', ')} on ${x.day} (${x.entry}${
    x.isRead
      ? ', which names no contractor: theirs as Pacioli reads the books'
      : ''
  })`;

export function contractorTaxSaid(
  { unpaid, unpaidOf, later, earlier }: TaxDays,
  f: Record<'v24' | 'v25' | 'v40a' | 'v40' | 'v41' | 'v43', Units>,
  /** Everybody whose VAT is on the return, where no entry names them. */
  onReturn: string[]
): ContractorTaxDays | null {
  if (unpaid === ZERO && !later.length && !earlier.length) return null;
  // Without it the tax is higher, or the credit lower, by as much.
  const x = f.v40a - f.v41 + unpaid;
  const without = {
    '24': money(f.v24 - unpaid),
    '25': money(f.v25 - unpaid),
    '40': money(above(x) - (f.v40a - f.v40)),
    '43': money(above(-x) - (f.v41 - f.v43)),
  };
  const parties = unpaidOf.length ? unpaidOf : onReturn;
  const out = {
    ...(unpaid > ZERO
      ? { unpaid: { parties, amount: money(unpaid), without } }
      : {}),
    ...(later.length ? { later: later.map(rowOf) } : {}),
    ...(earlier.length ? { earlier: earlier.map(rowOf) } : {}),
  };
  const isRead = [...later, ...earlier].some((r) => r.isRead);
  const message = [
    ...(out.unpaid
      ? [
          `[24] has ${money(unpaid)} of VAT withheld for ${parties.join(
            ', '
          )}, and the books have no payment of it to the State. Without the voucher for that payment it can't be deducted. Without it, [24] would be ${
            without['24']
          }, [25] ${without['25']}, [40] ${without['40']} and [43] ${
            without['43']
          }. Ask the Human whether it was paid. If it was, enter the payment. If not, it is paid and entered before this return is filed, or the accountant files without it and deducts it on the return for the period in which it is paid.`,
        ]
      : []),
    ...(out.later
      ? [
          `On this return, and paid to the State after its period: ${out.later
            .map(lineOf)
            .join(
              '; '
            )}. As we read the law, it can be deducted from the day of that payment on. No text we found names the month: the accountant says once which month the company uses.`,
        ]
      : []),
    ...(out.earlier
      ? [
          `Paid to the State in this period: ${out.earlier
            .map(lineOf)
            .join(
              '; '
            )}. Pacioli counts it on the return for the month in which the contractor was paid. Ask the Human whether that return was filed with it. If it was, don't add it here, or it is deducted twice. If it was filed without it, it isn't deducted yet: the accountant puts it in [24] of this return.`,
        ]
      : []),
    ...(isRead
      ? [
          'If a payment that names no contractor was for the company’s own VAT, link the contractor on the payment that was for theirs.',
        ]
      : []),
    'No figure is changed.',
  ].join(' ');
  return { ...out, message };
}
