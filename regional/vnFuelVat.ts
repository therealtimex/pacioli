/**
 * Pacioli (issue 462): until the end of 31/12/2026 no VAT is declared on
 * petrol, diesel, kerosene, fuel oil and aviation fuel in Vietnam. From the
 * day after, they carry 10 % again. Resolution 19/2026/QH16 Art. 2, extended
 * by Resolution 43/2026/NQ-CP Art. 2 and 3.
 *
 * It ends by itself, whatever is recorded for the 8 % rate.
 */
export const VN_FUEL_VAT_RELIEF = {
  from: '2026-04-16',
  through: '2026-12-31',
  basis: '19/2026/QH16, 43/2026/NQ-CP',
  /** To this day an agent is told of it without asking. */
  askedThrough: '2027-01-31',
  /**
   * And to this day when a sale since has no VAT declared: the return for the
   * first quarter is due by then (30 April is a holiday).
   */
  toldThrough: '2027-05-31',
};

/** The templates of goods on which no VAT is declared, both sides. */
export const VN_VAT_NOT_DECLARED_TEMPLATES = [
  'VAT-KKKNT-OUT',
  'VAT-KKKNT-IN',
] as const;
