import type { TaxDeadline } from '../../src/lib/taxDue';

/** A return's last day, as the server gives it. */
export const deadlineOn = (dueOn: string, onHoliday = false): TaxDeadline => ({
  dueOn,
  lawDay: dueOn,
  onHoliday,
  source: 'Decree 252/2026/NĐ-CP Art. 10(3)',
  note: 'A Saturday or Sunday is already moved to Monday here …',
});
