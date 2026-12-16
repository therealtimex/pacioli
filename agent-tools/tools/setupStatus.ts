/**
 * get_setup_status (#25): whether the company exists, read-only. Agents
 * never create the company: the Human does, on the setup page (POST
 * /api/setup/company needs the approver token). With no company yet, the
 * server answers this tool from its setup state (agent-tools/http.ts
 * `setupStatus`); every other tool is unavailable until then.
 */
import { companyCurrency } from '../helpers';
import { withdrawnCurrency } from 'utils/currency';
import { storedOrganizationType } from 'models/organizationType';
import { s } from '../spec';
import { ReadTool } from '../types';

export const SETUP_STATUS_TOOL = 'get_setup_status';

export const SETUP_PENDING_STATUS = (claimDone: boolean) => ({
  setupNeeded: true,
  claimDone,
  message:
    'No company yet. The Human creates it on the setup page; agents cannot (it needs the approver token). Every other tool answers SERVICE_UNAVAILABLE until then.',
});

const iso = (d: unknown) =>
  d instanceof Date
    ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`
    : typeof d === 'string'
    ? d.slice(0, 10)
    : null;

export const getSetupStatusTool: ReadTool = {
  name: SETUP_STATUS_TOOL,
  kind: 'read',
  description:
    'Whether the company exists. With one: setupNeeded false and the company (name, country, currency, currencyWithdrawn: #168, {code, country, replacedBy, since, euro} when the currency is no longer in use (e.g. BGN), else null, fiscal year start and end, date format, organizationType: #107/#98, the type of organization, else null). With none yet (a server started for the setup page): setupNeeded true and whether the approver token has been shown (claimDone); the Human creates the company on the setup page, which agents cannot do, and every other tool answers SERVICE_UNAVAILABLE until then. Read-only.',
  input: s.object({}),
  async run(ctx) {
    const { fyo } = ctx;
    const settings = fyo.singles.AccountingSettings;
    return {
      setupNeeded: false,
      company: {
        name: (settings?.companyName as string) ?? null,
        country: (settings?.country as string) ?? null,
        currency: companyCurrency(fyo),
        // #168 (task cur2): set when the currency is no longer in use.
        currencyWithdrawn: withdrawnCurrency(companyCurrency(fyo)),
        fiscalYearStart: iso(settings?.fiscalYearStart),
        fiscalYearEnd: iso(settings?.fiscalYearEnd),
        dateFormat: (fyo.singles.SystemSettings?.dateFormat as string) ?? null,
        // #107/#98 (core r95): the organization's type, else null.
        organizationType: await storedOrganizationType(fyo),
      },
    };
  },
};
