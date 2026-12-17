/**
 * issue 109 F (task vn11): by when a Vietnamese return and its tax are due,
 * as the server's dated table gives it (regional/vnTaxDeadlines.ts), and the
 * 80% of the corporate tax in words. No date is worked out here.
 */
export interface TaxDeadline {
  /** The last day, a weekend already moved to Monday. */
  dueOn: string;
  lawDay: string;
  /** 30 April or 1 May: due the first working day after them, not dated. */
  onHoliday: boolean;
  source: string;
  note: string;
}

type Words = (key: string, vars?: Record<string, string | number>) => string;

/** "The form and any tax to pay are both due by …". */
export function taxDueWords(
  d: TaxDeadline,
  today: string,
  t: Words,
  day: (iso: string) => string
): string {
  if (d.onHoliday) return t('taxDue.holiday', { year: d.dueOn.slice(0, 4) });
  return t(today > d.dueOn ? 'taxDue.was' : 'taxDue.both', {
    date: day(d.dueOn),
  });
}

/** The 80% not reached: what is still due by the day, or was short on it. */
export function provisionalShortWords(
  i: { [k: string]: unknown },
  today: string,
  t: Words,
  day: (iso: string) => string,
  money: (v: string) => string
): string {
  const due = String(i.dueOn);
  const of = i.against === 'annualFinalised' ? 'Finalised' : 'Estimate';
  const passed = today > due;
  const next = due.slice(0, 4);
  const year = String(Number(next) - 1);
  const parts = [
    t(`citQuarters.issue.${passed ? 'short' : 'open'}${of}`, {
      date: day(due),
      paid: money(String(i.paid)),
      required: money(String(i.required)),
      shortfall: money(String(i.shortfall)),
    }),
  ];
  // A payment dated after the day isn't "since" until the day has passed.
  const late = passed && Number(i.paidLate) > 0;
  // Paid late and in full: nothing is owed now, so it isn't said.
  const unknown = i.stillShort === null;
  const covered = late && !unknown && Number(i.stillShort) <= 0;
  if (passed && of === 'Finalised' && !covered)
    parts.push(t('citQuarters.issue.interest'));
  if (late)
    parts.push(
      t(
        unknown
          ? 'citQuarters.issue.paidSetAside'
          : covered
          ? 'citQuarters.issue.paidAll'
          : 'citQuarters.issue.paidSince',
        {
          late: money(String(i.paidLate)),
          still: unknown ? '' : money(String(i.stillShort)),
          year,
        }
      )
    );
  // Paid in the next year, for what the books can't say from here.
  if (unknown)
    parts.push(
      t('citQuarters.issue.otherPaid', {
        other: money(String(i.otherPaid)),
        year,
        next,
      })
    );
  return parts.join(' ');
}
