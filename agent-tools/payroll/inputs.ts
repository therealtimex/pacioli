/**
 * The inputs that the payroll tools and the PIT returns share. They stand in a
 * file of their own, without the tools' imports: a tool's inputs are read while
 * its file loads, and through a circle of imports they could still be unset
 * (testLoadOrder.spec.ts).
 */
import { s } from '../spec';
import { EMPLOYEE_CODE_HINT, EMPLOYEE_CODE_PATTERN } from './vnPayroll';

export const employeeSpec = s.object({
  code: s.string({
    min: 1,
    max: 40,
    pattern: EMPLOYEE_CODE_PATTERN,
    patternHint: EMPLOYEE_CODE_HINT,
    description:
      'An anonymous employee code, e.g. "NV001": letters, digits, "-" and "_", no spaces, no run of 9 or more digits (even with "-" or "_" between them, so not 012-345-678-901). Never a name, personal ID or bank detail.',
  }),
  grossPay: s.money({
    description: 'Gross pay for the month, whole đồng (lương + phụ cấp).',
  }),
  insuranceSalary: s.optional(
    s.money({
      description:
        'The salary insurance is paid on (tiền lương tháng đóng BHXH), whole đồng; default grossPay. Capped by the rules.',
    })
  ),
  taxExemptPay: s.optional(
    s.money({
      description:
        'The part of grossPay exempt from income tax (e.g. a meal allowance within its limit), whole đồng; default 0.',
    })
  ),
  dependants: s.int({
    min: 0,
    max: 20,
    description: 'Registered dependants (người phụ thuộc).',
  }),
  resident: s.optional(
    s.boolean(
      'Tax resident (cá nhân cư trú); default true. false: a non-resident, taxed at the flat non-resident rate on the taxable income with no family deduction (the dependants are ignored).'
    )
  ),
  // What the employer paid this resident in the same calendar month already.
  paidEarlier: s.optional(
    s.object({
      taxablePay: s.money({
        description:
          'Issue 445: other pay that this employer paid the person in the SAME calendar month as this run (e.g. the salary, for a bonus); the tax is then that of both together, less what was withheld. Its gross pay without the exempt part, whole đồng. Needs insuranceSalary.',
      }),
      employeeInsurance: s.money({
        description:
          'What was deducted from it for BHXH, BHYT and BHTN, whole đồng.',
      }),
      taxWithheld: s.money({
        description: 'The income tax withheld from it, whole đồng.',
      }),
      insuranceSalary: s.optional(
        s.money({
          description:
            'The insurance salary counted already for the SAME `period`, whole đồng, so the caps count once; leave out if that pay was for another period.',
        })
      ),
    })
  ),
});

export const runFields = {
  period: s.string({
    min: 7,
    max: 7,
    description: 'The payroll month, YYYY-MM.',
  }),
  payrollDate: s.optional(
    s.date(
      "The day the pay is paid: its income tax rules apply, and it is the draft's date; default the period's last day. For a salary of December paid in January leave it out, or the wages become a cost of the new year (issue 446), and tell the Human that the accountant needs the day. Insurance goes by `period`."
    )
  ),
  region: s.enum(
    ['I', 'II', 'III', 'IV'] as const,
    "The company's minimum-wage region (vùng): the BHTN cap is 20 × its minimum wage."
  ),
  tradeUnionFee: s.optional(
    s.boolean(
      'The employer pays the trade union fee (KPCĐ, 2% of the BHXH base); default false.'
    )
  ),
};
