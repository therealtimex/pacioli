/**
 * Issue 414: what the owner's password reads. `VIEWS` in ownerPasswordMay.ts
 * opens every page of /api/view by its address, so a new one would be open
 * without anybody deciding it. Each is listed here: a new one fails this until
 * somebody has asked whether it gives out a key, a password or a passphrase,
 * which only the approver key may do. And each is read once: none answers one.
 * Made-up names only (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { startServer } from 'server/app';
import test from 'tape';
import { Router } from '../http';
import { OWNER_PASSWORD_READS, ownerPasswordMay } from '../ownerPasswordMay';
import { registerRoutes } from '../routes';

/** Under /api/view/. None of them has a key in its answer. */
const VIEWS = `
1099-totals accounting-book accounting-book.pdf accounting-books accounts
agent-actions allocations assessment-schedules backups balance-sheet bank
bank/lines batch books-check budget-variance budgets card-clearing cash-bridge
cash-flow changed-invoices changes-in-equity cit-quarters cit-return
cit-return-choices collections collections-party company contacts
contractor-goods control-findings coop-members cooperative-revenue-tax
coupon-codes csv-imports customer-loyalty/:party customs delinquent-units
deposit-schedule dimensions document/:schemaName/:name donor-check
donor-restrictions donors einvoices expense-claims fct-return
fixed-asset-matches fixed-assets foreign-contractors foreign-sale-points
form-1065-summary form-1120-summary form-1120h-preview form-1120s-summary
form-940 form-941 form-990-summary form-990pf-distribution
form-990pf-excise-tax form-990pf-summary funds general-ledger grants
group-account-references gst-f5 gst-register gstr-1 household
household-methods income-distribution investment-values
invoicenow-older-identity item-batches item-serials landlord leads leads/:name
ledger link-candidates/:schemaName loyalty-programs member-business
micro-revenue-tax micro-size micro-untaken number-series number-series-history
old-books order/:name orders organization-types overdue party-gst-correction
party-statement party-statement.pdf pay-by-bank payroll-liabilities
payroll-mappings period-close pit-finalisation pit-return price-lists
price-lists/:name pricing-rules print/:schemaName/:name profit-and-loss
project-comparison property-units purchase-vat quotes quotes/:name
received-not-billed recurring recurring-open related-parties
related-party-year reserve-components sales-tax schedule-c-summary
schedule-se-preview serial settings source-file/:sha256
sources/:schemaName/:name statutory-form statutory-form.pdf statutory-forms
stock-balance stock-ledger stock-value-tie tax-filing tax-templates till-items
till-receipt/:invoice till-return-source till-sessions till-sessions/:name
tills trial-balance unit-ledger units vat-filed vat-invoices vat-return
vnd-rates vnd-statement-rates w2-totals why
`;

const reads = () => {
  const router = new Router();
  registerRoutes(router);
  return [
    ...new Set(
      router.routes
        .filter((r) => r.method === 'GET' && ownerPasswordMay('GET', r.pattern))
        .map((r) => r.pattern)
    ),
  ].sort();
};

test('414: every page that the password reads is listed', (t) => {
  t.deepEqual(
    reads().filter((p) => !OWNER_PASSWORD_READS.has(p)),
    VIEWS.trim()
      .split(/\s+/)
      .map((v) => `/api/view/${v}`)
      .sort(),
    'a new one: ask whether it gives out a key, then list it'
  );
  t.end();
});

test('414: none of them answers with a key', async (t) => {
  const KEY = 'owner-reads-414-approver-key-0123456789abcdef';
  const AGENT = 'owner-reads-414-agent-key-0123456789abcdefgh';
  const PASSWORD = 'river under seven bridges';
  const NAME = 'Sample Owner';
  const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
  const saved = VARS.map((k) => [k, process.env[k]] as const);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-reads414-'));
  process.env.PACIOLI_APPROVER_TOKEN = KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  const running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'pacioli.books.db'),
    newCompany: { companyName: 'Synthetic Reads Co', country: 'Vietnam' },
  });
  const call = async (
    method: string,
    p: string,
    key: string,
    body?: object
  ) => {
    const res = await fetch(`${running.url}${p}`, {
      method,
      headers: {
        ...(key ? { authorization: `Bearer ${key}` } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, text: await res.text() };
  };
  try {
    const act = {
      approverId: NAME,
      approverKind: 'human',
      reason: 'synthetic',
    };
    const { ticket } = JSON.parse(
      (
        await call('POST', '/api/owner-account/prepare', KEY, {
          password: PASSWORD,
          fullName: NAME,
        })
      ).text
    ) as { ticket: string };
    await call('POST', '/api/owner-account', KEY, {
      ...act,
      ticket,
      fullName: NAME,
    });
    const { token } = JSON.parse(
      (
        await call('POST', '/api/sign-in', '', {
          name: NAME,
          password: PASSWORD,
        })
      ).text
    ) as { token: string };
    // Somebody who waits with a passphrase, so that there is one to give out.
    const made = JSON.parse(
      (
        await call('POST', '/api/users', token, {
          ...act,
          kind: 'viewer',
          fullName: 'Vy Sample',
        })
      ).text
    ) as { passphrase: string };
    t.ok(token && made.passphrase, 'signed in, and somebody waits');
    const secrets = [KEY, AGENT, PASSWORD, token, made.passphrase];
    const wrong: string[] = [];
    let answered = 0;
    for (const pattern of reads()) {
      const at = pattern.replace(/:\w+/g, 'none');
      const { status, text } = await call('GET', at, token);
      if (status === 200) answered++;
      if (
        secrets.some((s) => text.includes(s)) ||
        /pacioli-[a-z]+-[0-9a-f]{16}/.test(text)
      )
        wrong.push(pattern);
    }
    t.deepEqual(wrong, [], `${answered} pages answered, none with a key`);
    t.ok(answered > 50, 'most of them did answer');
  } finally {
    await running.close();
    for (const [k, v] of saved)
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
