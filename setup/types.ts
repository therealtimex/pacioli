export interface SetupWizardOptions {
  logo: string | null;
  companyName: string;
  country: string;
  fullname: string;
  email: string;
  bankName: string;
  currency: string;
  fiscalYearStart: string;
  fiscalYearEnd: string;
  chartOfAccounts: string;
  /** #84: an IANA time zone, checked; unset: the country's (if it has one). */
  timeZone?: string;
  /**
   * #107/#98: the organization's type, checked (models/organizationType.ts);
   * null: the country has none, or the chart has no type.
   */
  organizationType?: string | null;
}
