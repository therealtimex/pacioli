/**
 * The question on Vietnam's income tax: was the company first registered in
 * the last three years? Micro, small and medium companies are exempt for their
 * first three years: Resolution 198/2025/QH15 Art. 10(4); Decree
 * 20/2026/NĐ-CP Art. 7(3), 7(5), 16(2); from 2027 Art. 4(14b) of the CIT law.
 *
 * Pacioli can't tell, so it only asks: it never says that a company is exempt
 * and never takes the tax to zero. Asked for a first registration in Y−3 or
 * later, as no way of counting the three years reaches Y from before that.
 * The words are finance-architect's.
 */
export const FIRST_YEARS_CODE = 'CIT_FIRST_THREE_YEARS';
/** The earliest year of a first registration that can still matter for it. */
export const registeredFromFor = (year: number) => year - 3;

export function firstYearsIssue(year: number) {
  const from = registeredFromFor(year);
  return {
    code: FIRST_YEARS_CODE,
    year,
    registeredFrom: from,
    message: `Was the company first registered in ${from} or later? Then it may not have to pay this tax for ${year}: micro, small and medium companies are exempt for their first three years (Resolution 198/2025/QH15 Art. 10(4); Decree 20/2026/NĐ-CP Art. 7(3), 7(5) and 16(2); from 2027 Art. 4(14b) of the CIT law). Not every new company is, and Pacioli can't tell. Two kinds are left out: a new company from a merger, consolidation, division, split, change of owner or change of type; and one whose legal representative (unless that person holds no capital), general partner or largest contributor already was one of these in another enterprise that still operates, or that was dissolved less than 12 months before. Ask the Human, and tell them to ask their accountant before they pay. The tax here is shown as if it were due: never say that the company is exempt.`,
  };
}

/** One line beside an amount of this tax that is still to pay. */
export const firstYearsAsk = (year: number) =>
  `First registered in ${registeredFromFor(
    year
  )} or later? The company may be exempt for ${year}: ask your accountant before you pay.`;
