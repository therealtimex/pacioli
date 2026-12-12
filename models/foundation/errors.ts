import { ValidationError } from 'fyo/utils/errors';

/**
 * Pacioli (#105 105-2a): a private foundation's grant refusal, with its code
 * (agent-tools/errors.ts gives it to the caller as `reason`, on `field`).
 * Product/UX words-105-2a.
 */
export type GrantErrorCode =
  | 'NOT_A_FOUNDATION'
  | 'GRANT_PURPOSE_VAGUE'
  | 'GRANT_CONDITIONAL'
  | 'GRANT_AMOUNT'
  | 'GRANT_STATUS_UNKNOWN'
  | 'GRANT_COMMITMENT_TWICE'
  | 'GRANT_ENTRY_MISMATCH'
  | 'GRANT_OVERPAID'
  | 'GRANT_REDUCTION_OVER'
  // core-verify r114.
  | 'GRANT_ENTRY_TAKEN'
  | 'GRANT_COMMITMENT_IN_USE'
  | 'GRANT_COMMITMENT_DATE'
  // 105-2b (Product/UX words-105-2b; core-verify r115).
  | 'GRANT_COMMITMENT_NOT_POSTED'
  | 'GRANT_RECORDED_REDUCTION'
  | 'GRANT_IN_USE';

export class GrantError extends ValidationError {
  code: GrantErrorCode;
  field: string;
  constructor(code: GrantErrorCode, message: string, field: string) {
    super(message);
    this.code = code;
    this.field = field;
  }
}
