/**
 * Pacioli (#31): a US supplier as a 1099 payee.
 *
 * `Party.is1099Payee`, `form1099`, `box1099` and `tin` (schemas/regional/us)
 * say whether the company reports a supplier's payments on Form 1099-NEC or
 * 1099-MISC, in which box, and under which taxpayer identification number.
 * The boxes are those of the IRS's Instructions for Forms 1099-MISC and
 * 1099-NEC, revision 12/2026 (https://www.irs.gov/instructions/i1099mec):
 * 1099-NEC box 1a; 1099-MISC boxes 1, 2, 3, 6 and 10.
 *
 * The TIN is a secret: it is checked here as 9 digits, and no message names
 * it. Agents only ever see its last four (agent-tools/tools/us1099.ts,
 * agent-tools/secretInputs.ts).
 */
import { ValidationError } from 'fyo/utils/errors';

export type Form1099 = 'NEC' | 'MISC';

/** Each form's boxes Pacioli totals, with the IRS's words for them. */
export const BOXES_1099: Record<Form1099, Record<string, string>> = {
  NEC: { '1a': 'Nonemployee compensation' },
  MISC: {
    '1': 'Rents',
    '2': 'Royalties',
    '3': 'Other income',
    '6': 'Medical and health care payments',
    '10': 'Gross proceeds paid to an attorney',
  },
};

export interface Payee1099 {
  is1099Payee: boolean;
  form1099: string | null;
  box1099: string | null;
  tin: string | null;
  role: string | null;
}

/** The TIN as stored: 9 digits, no dashes. */
export const TIN_PATTERN = /^\d{9}$/;

/**
 * What is wrong with a party's 1099 fields, as [field, message], or null.
 * The messages never repeat the TIN.
 */
export function payee1099Problem(p: Payee1099): [string, string] | null {
  if (p.tin && !TIN_PATTERN.test(p.tin)) {
    return [
      'tin',
      'a TIN is 9 digits (an SSN, EIN or ITIN, stored without dashes)',
    ];
  }
  if (p.form1099 && !(p.form1099 in BOXES_1099)) {
    return ['form1099', 'the 1099 form is NEC or MISC'];
  }
  if (p.box1099) {
    const form = p.form1099 as Form1099 | null;
    if (!form) return ['form1099', 'a 1099 box needs its form'];
    if (!(p.box1099 in BOXES_1099[form])) {
      return [
        'box1099',
        `1099-${form} box ${
          p.box1099
        } is not one Pacioli totals; use ${Object.keys(BOXES_1099[form]).join(
          ', '
        )}`,
      ];
    }
  }
  if (!p.is1099Payee) return null;
  if (p.role !== 'Supplier' && p.role !== 'Both') {
    return [
      'is1099Payee',
      'a 1099 payee is a supplier (role Supplier or Both)',
    ];
  }
  if (!p.form1099) return ['form1099', 'a 1099 payee needs its form'];
  if (!p.box1099) return ['box1099', 'a 1099 payee needs its box'];
  return null;
}

export function assertPayee1099(p: Payee1099) {
  const problem = payee1099Problem(p);
  if (problem) throw new ValidationError(`${problem[0]}: ${problem[1]}`);
}
