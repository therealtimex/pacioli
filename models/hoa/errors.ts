import { ValidationError } from 'fyo/utils/errors';

/**
 * Pacioli (#104 P3a): a homeowners' association's refusal, with its code
 * (agent-tools/errors.ts gives it to the caller as `reason`, on `field`).
 */
export type HoaErrorCode =
  | 'NOT_AN_ASSOCIATION'
  | 'SHARE_OUT_OF_RANGE'
  | 'OWNERS_OUT_OF_ORDER'
  | 'UNIT_NO_OWNER'
  | 'UNIT_OWNER_MISMATCH'
  // #104 P1b: lines on the interfund accounts.
  | 'INTERFUND_ACCOUNT_MANAGED'
  | 'INTERFUND_OPENING_UNEQUAL';

export class HoaError extends ValidationError {
  code: HoaErrorCode;
  field: string;
  constructor(code: HoaErrorCode, message: string, field: string) {
    super(message);
    this.code = code;
    this.field = field;
  }
}
