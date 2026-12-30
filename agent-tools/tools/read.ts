/**
 * Read-only agent tools. They never write and need no idempotency key.
 */
import { ratesOfOne } from '../ratesOfOne';
import { newlyCoveredOf } from '../ruleSettings';
import { passkeysBrief, rulesBrief } from '../ruleJudgement';
import { agentKeyNeed } from '../agentKeyAlways';
import { tillTaxItems } from '../till/tillTaxItems';
import { vatCutBrief } from '../vatCutStatus';
import { ownerAccounts, SOLE_PROPRIETOR } from 'models/soleProprietor/accounts';
import { reportingPack } from 'models/statements/packWords';
import { storedOrganizationType } from 'models/organizationType';
import { heldOrganizationTypeChange } from '../organizationType';
import { getPeriodLock } from 'models/closing/periodLock';
import { booksStartDate } from 'reports/statements/ledger';
import {
  companyCountryTimeZones,
  companyTimeZone,
} from 'models/companyTimeZone';
import { Doc } from 'fyo/model/doc';
import {
  foreignInvoicePosition,
  isForeignCurrencyDoc,
  rateString,
} from 'models/baseModels/Invoice/foreignInvoice';
import { Money } from 'pesa';
import { fieldError } from '../errors';
import {
  PURCHASE_INVOICE,
  SALES_INVOICE,
  companyCurrency,
  docStatus,
} from '../helpers';
import { getCurrencyMinorUnit, withdrawnCurrency } from 'utils/currency';
import { dateToISO, moneyToString, sumMoney } from '../money';
import { InferShape, s } from '../spec';
import { ReadTool, ToolContext } from '../types';
import { vndRateView } from '../vndRate';
import { OLD_CASHIERS_UNTIL } from '../cashierRow';
import { cashiersToMakeNew } from '../cashierSignIns';
import { markedAsCopy, wasCopy } from '../companyCopy';
import { deferredAccounts } from '../deferredLine';
import { fixedAssetChoices } from '../lineAccount';
import { prepaidAccounts } from '../prepaidLine';
import { amountsShownWrong, balancesInDoubt } from '../openAmountsList';

const describeSchemaInput = s.object({
  schemaName: s.string({
    max: 100,
    description: 'Record type, e.g. "SalesInvoice", "Payment", "Party", "Item".',
  }),
});

function describeFields(ctx: ToolContext, schemaName: string, depth: number) {
  const schema = ctx.fyo.schemaMap[schemaName]!;
  return schema.fields.map((f) => {
    const field = f as typeof f & {
      target?: string;
      options?: { value: string; label?: string }[];
      computed?: boolean;
      readOnly?: boolean;
      hidden?: boolean;
      meta?: boolean;
      default?: unknown;
    };
    const out: Record<string, unknown> = {
      fieldname: field.fieldname,
      label: field.label,
      fieldtype: field.fieldtype,
      required: Boolean(field.required),
      readOnly: Boolean(field.readOnly || field.computed),
    };

    if (field.fieldtype === 'Currency') out.money = true;
    if (field.meta) out.meta = true;
    if (field.default !== undefined) out.default = field.default;
    if (field.target) out.target = field.target;
    if (field.fieldtype === 'Select' && Array.isArray(field.options)) {
      out.options = field.options.map((o) => o.value);
    }

    if (field.fieldtype === 'Table' && field.target && depth > 0) {
      out.childFields = describeFields(ctx, field.target, depth - 1);
    }

    return out;
  });
}

export const describeSchema: ReadTool = {
  name: 'describe_schema',
  kind: 'read',
  description:
    'Describe a record type: its fields, types, required flags, link targets and select options, with child-table fields inlined. Use before writing so you do not guess field names.',
  input: describeSchemaInput,
  run(ctx, input: InferShape<typeof describeSchemaInput.shape>) {
    const schema = ctx.fyo.schemaMap[input.schemaName];
    if (!schema || schema.isChild) {
      const available = Object.values(ctx.fyo.schemaMap)
        .filter((sc) => sc && !sc.isChild && !sc.isAbstract)
        .map((sc) => sc!.name)
        .sort();
      return Promise.reject(
        fieldError(
          'schemaName',
          `unknown record type "${input.schemaName}"`,
          'NOT_FOUND',
          { available }
        )
      );
    }

    return Promise.resolve({
      name: schema.name,
      label: schema.label,
      isSubmittable: Boolean(schema.isSubmittable),
      isSingle: Boolean(schema.isSingle),
      naming: schema.naming ?? null,
      fields: describeFields(ctx, schema.name, 1),
      conventions: {
        money: 'Currency fields are exchanged as decimal strings, e.g. "1250.00".',
        dates: 'Dates are exchanged as YYYY-MM-DD.',
      },
    });
  },
};

const companyContextInput = s.object({});

export const getCompanyContext: ReadTool = {
  name: 'get_company_context',
  kind: 'read',
  description:
    'Company currency (with its minor unit: currencyDecimals; #168: currencyWithdrawn {code, country, replacedBy, since (YYYY-MM), euro} when the currency is no longer in use, e.g. BGN since Bulgaria joined the euro on 1 January 2026, else null: Pacioli can\'t change a company\'s currency, so tell the owner to set up a company in the new one and ask their accountant how to carry the books), fiscal year, reportingPack (#89: "us-nonprofit" when the company was set up with the US nonprofit chart: its statements are the Statement of Activities and of Financial Position, in net assets; else null), organizationType (#107/#98: Vietnam tt133, tt99, micro, household or cooperative; the United States sole-proprietor, partnership, s-corp, c-corp or nonprofit; null for other countries, or a chart with no type. Set at setup; only an approver changes it; #116: organizationTypeChange {value, effectiveFrom} only while a change into or out of micro waits for that day, a fiscal year start: until then organizationType stays; issue 170: a sole proprietor\'s ownerAccounts {capital, draws}, the names of Owner\'s Capital and Owner\'s Draws, null while not made: set_up_owner_accounts), time zone, relevant settings, leaf accounts that take new drafts (with root and account type; disabled ones are left out, see get_chart_of_accounts), tax templates and payment methods. Use it to pick valid account, tax and payment-method names. fixedAssetAccounts (issue 381, Vietnam only, while there are some): the accounts a purchase line\'s `account` may name for a fixed asset, the company\'s own too, each with `kind`: owned, leased (an asset held under a finance lease; the lessor\'s monthly invoices don\'t go there, so ask the accountant) or inProgress (241: it only collects the cost). #84: timeZone is the company\'s IANA zone for times (an approval decided at, a till closed at); timeZoneSource says whether the owner set it ("set"), it comes from the country ("country"), or the country has several zones and none was chosen, or has none ("fallback": UTC; ask the owner). countryTimeZones lists the zones of the company\'s country, to offer first. Posting, due and other calendar dates have no time zone. vatCut (issue 258, Vietnam, only while something is on it): the last day of the 8% VAT rate and how many items, recurring documents, orders, quotes and drafts still use it; tell the Human, then get_vat_cut_status. vatNotDeclared (issue 462, Vietnam, to the end of January 2027, and to the end of May while a sale since has no VAT declared): goods that may be fuel, on which VAT is due again from 1 January 2027; ask the Human once, then get_vat_cut_status. tillItemsOnPurchaseTax (issue 261, Vietnam and Singapore, only where a till is used and while there are some): items the till refuses to sell, as their tax is for purchases, each with `takes` (null: choose from `fits`); tell the Human before a customer finds out, and set each with update_item. lockDate: nothing dated on or before it posts (null: no lock). booksStart: the first day anything is posted (null: nothing posted yet). agentKeyRequired, keptOn: as get_setup_status gives them. approvalRules (issue 359, only in a company that has some): who has to approve what. Each rule applies to its `kinds` `above` an amount in the company currency (null: any amount), and needs one of its `approvers`; `together`: documents of one party, bank account or item within so many days are added up for it (0: each by itself); somebody has to be in every rule that applies. Issue 375: each rule\'s `covers` says what its kinds hold, in words: "Payment made" and "Payment received" go by the money, so a journal entry that takes money from or brings it to a bank or cash account counts too, and a kind with `isReturn` is the credit or debit notes of an invoice kind; entries add up by the bank or cash account, payments by the party. `newlyCovered` (only after this version first counted money, until the owner saves the rules again): what the rules hold now that they didn\'t, with the requests waiting under them; tell the owner once. `state` "unverified": nothing is approved or posted until the owner confirms the rules; tell the owner `why`. `confirmedHere` false: the owner hasn\'t confirmed them on this computer yet. `approvedWithoutRules`: how many approvals and batches were approved without them since the company has rules, by a Pacioli from before them. `signInsChanged`: approvers these `rules` name whose sign-in isn\'t the one the rules know, so they can\'t approve until the owner makes them a new one and names it. Tell the owner each of these three once, and that the approval rules page has it; don\'t judge it. "notJudged": in a what-if copy. Never ask for the rules to be changed unless the owner says so. A rule with `passkey` is met only on the approver\'s own device (`deviceBound`: with a passkey that stays on one device). passkeys (issue 360, only in a company that has some): the owner\'s own changes to approvals, sign-ins and settings wait for the owner\'s passkey, on their own device at `approveOn` (null: the owner hasn\'t set the address). Never tell the owner that a passkey isn\'t needed. wasCopy (issue 376, only in a file that was marked as a copy until the owner made it the books): `until` when, and how many documents were `posted` meanwhile, up to `lastDate`; they may only have been tried, so tell the owner before you rely on the figures. oldCashierSignIns (issue 398, only while there are some): the cashiers whose till sign-in the owner\'s key hasn\'t signed, most often because it was made before Pacioli signed them. `cashiers` { id, fullName }[] says whose; `stillOpenTheTill` whether these still open the till: true in this version, and false means that they are refused there. `until` is the day before which no version refuses them; nothing locks on that day by itself. Tell the owner once, calmly: on the Users page, "Make a new one", after the cashier\'s session is closed, approved and posted. Never ask for, hold or pass on a cashier\'s sign-in.',
  input: companyContextInput,
  async run(ctx) {
    const { fyo } = ctx;
    const acc = fyo.singles.AccountingSettings!;
    const accounts = await fyo.db.getAllRaw('Account', {
      fields: ['name', 'rootType', 'accountType', 'parentAccount', 'disabled'],
      filters: { isGroup: false },
      orderBy: 'name',
      order: 'asc',
    });
    const taxes = await fyo.db.getAllRaw('Tax', { fields: ['name'], orderBy: 'name', order: 'asc' });
    const taxDetails = await fyo.db.getAllRaw('TaxDetail', {
      fields: ['parent', 'account', 'rate'],
    });
    const paymentMethods = await fyo.db.getAllRaw('PaymentMethod', {
      fields: ['name', 'type', 'account'],
    });

    const tillItems = await tillTaxItems(fyo);
    const key = await agentKeyNeed(fyo);
    const currency = companyCurrency(fyo);
    // The minor unit invoices are rounded to (WP1.1): ISO 4217 exponent, with
    // countryInfo fraction units as the fallback. Null: no rounding applies.
    const minorUnit = getCurrencyMinorUnit(currency);

    const brief = await rulesBrief(fyo);
    // Issue 375: the owner's one-time notice, for as long as the page shows it.
    const newlyCovered =
      brief?.state === 'inForce' ? await newlyCoveredOf(fyo) : null;
    const approvalRules = newlyCovered ? { ...brief, newlyCovered } : brief;
    const passkeys = await passkeysBrief(fyo);
    const copyOnce = await wasCopy(fyo);
    const usable = (names: Set<string>) =>
      [...names]
        .filter((name) => accounts.some((a) => a.name === name && !a.disabled))
        .sort();
    const assets = await fixedAssetChoices(fyo);
    const prepaid = usable(await prepaidAccounts(fyo));
    const deferred = usable(await deferredAccounts(fyo));
    const cashiers = await cashiersToMakeNew(fyo);
    return {
      companyName: acc.companyName ?? null,
      // Issue 363: whether every call needs the agent key.
      agentKeyRequired: key.agentKeyRequired,
      keptOn: key.keptOn,
      country: acc.country ?? null,
      currency,
      currencyFractionUnits: minorUnit?.fractionUnits ?? null,
      currencyDecimals: minorUnit?.decimals ?? null,
      // #168 (task cur2): the company's currency is no longer in use
      // (BGN since the euro, 2026; HRK, MRO, …): { code, country,
      // replacedBy, since, euro }, else null. Pacioli can't change it.
      currencyWithdrawn: withdrawnCurrency(currency),
      fiscalYearStart: dateToISO(acc.fiscalYearStart),
      fiscalYearEnd: dateToISO(acc.fiscalYearEnd),
      chartOfAccounts: (acc.chartOfAccounts as string | undefined) || null,
      // Spike 08 r3 (#35): nothing dated on or before it posts.
      lockDate: (await getPeriodLock(fyo)).lockDate,
      // Task hm6: the first posted day (the earliest live ledger line),
      // null with nothing posted. Read only: Home counts a month "behind"
      // from it while the books have no lock.
      booksStart: await booksStartDate(fyo),
      // #89: the reporting pack chosen at setup ("us-nonprofit"), else null.
      reportingPack: await reportingPack(fyo),
      // #107/#98 (core r95): the organization's type, else null.
      organizationType: await storedOrganizationType(fyo),
      // Issue 359: only in a company with approval rules. No tool writes them.
      ...(approvalRules ? { approvalRules } : {}),
      ...(passkeys ? { passkeys } : {}),
      // Issue 376: only a file that was a copy before it became the books.
      ...(copyOnce ? { wasCopy: copyOnce } : {}),
      ...(await markedAsCopy(fyo)),
      // Issue 398: only while some live cashier's sign-in isn't signed.
      ...(cashiers.length
        ? { oldCashierSignIns: { cashiers, stillOpenTheTill: true, until: OLD_CASHIERS_UNTIL } }
        : {}),
      // tools r144 (#116): a change waiting for a fiscal year's start.
      ...(await heldOrganizationTypeChange(fyo)),
      // Issue 170: a sole proprietor's Owner's Capital and Owner's Draws,
      // by their links (null: not made yet; set_up_owner_accounts).
      ...((await storedOrganizationType(fyo)) === SOLE_PROPRIETOR
        ? { ownerAccounts: await ownerAccounts(fyo) }
        : {}),
      // #84: the zone times are shown in (never applied to calendar dates).
      ...(await companyTimeZone(fyo)),
      // #84 (lead core2 r105 item 2): the country's own zones, its own first.
      countryTimeZones: await companyCountryTimeZones(fyo),
      settings: {
        enablePartialPayment: Boolean(acc.enablePartialPayment),
        enableInventory: Boolean(acc.enableInventory),
        enableDiscounting: Boolean(acc.enableDiscounting),
        enablePriceList: Boolean(acc.enablePriceList),
        enablePricingRule: Boolean(acc.enablePricingRule),
        writeOffAccount: acc.writeOffAccount ?? null,
      },
      // A disabled account (set_account_disabled) takes no new drafts.
      accounts: accounts.filter((a) => !a.disabled).map((a) => ({
        name: a.name,
        rootType: a.rootType,
        accountType: a.accountType || null,
        parentAccount: a.parentAccount || null,
      })),
      // Issue 319: those a bill's line may name for a cost paid in advance.
      // Issue 381: those it may name for a fixed asset, in Vietnam.
      ...(assets.length ? { fixedAssetAccounts: assets } : {}),
      ...(prepaid.length ? { prepaidAccounts: prepaid } : {}),
      ...(deferred.length ? { deferredAccounts: deferred } : {}),
      taxTemplates: taxes.map((t) => ({
        name: t.name,
        details: taxDetails
          .filter((d) => d.parent === t.name)
          .map((d) => ({ account: d.account, rate: Number(d.rate) })),
      })),
      // Issue 261: only while a till would refuse one.
      ...(tillItems.length ? { tillItemsOnPurchaseTax: tillItems } : {}),
      // Issue 258: only a Vietnamese company with something at 8 %.
      ...(await vatCutBrief(fyo)),
      paymentMethods: paymentMethods.map((p) => ({
        name: p.name,
        type: p.type,
        account: p.account || null,
      })),
    };
  },
};

/** Every invoice counts here, whatever its date. */
const LAST_DAY = '9999-12-31';

const outstandingInput = s.object({
  party: s.optional(s.string({ max: 200, description: 'Only invoices for this party.' })),
});

function outstandingTool(schemaName: typeof SALES_INVOICE | typeof PURCHASE_INVOICE): ReadTool {
  const sales = schemaName === SALES_INVOICE;
  return {
    name: sales ? 'list_outstanding_invoices' : 'list_outstanding_purchase_invoices',
    kind: 'read',
    description: sales
      ? 'Submitted, uncancelled sales invoices with a non-zero outstanding amount (unpaid or partly paid; money customers owe), oldest first, with the total outstanding. A credit note with a refund still due (`isReturn`, status RefundDue) is listed too, below zero: money to pay back with create_draft_payment, or to tie to a refund already posted with create_draft_settlement { refund }. In a company file from Frappe Books there can be more: `shownWrong` (issue 416) names each one whose amount here is wrong, with what is `owed`, also one that shows nothing open and so isn’t listed; `openAmountsInDoubt` and `notesInDoubt` (issue 413) name those that ask the owner something first. Read their words before anybody is asked for money or paid. `ratesOfOne` (issue 436), only when there are any: every posted invoice in another currency at an exchange rate of 1, also a paid one that isn’t listed: its `total` in `currency` is right only if the two currencies always have the same value. Tell the person; they pay or collect what the other side’s own invoice or the agreement says.'
      : 'Submitted, uncancelled purchase invoices with a non-zero outstanding amount (unpaid or partly paid; money owed to suppliers), oldest first, with the total outstanding. A debit note with a refund still due (`isReturn`, status RefundDue) is listed too, below zero: money to get back, recorded with create_draft_payment, or to tie to a refund already posted with create_draft_settlement { refund }. In a company file from Frappe Books there can be more: `shownWrong` (issue 416) names each one whose amount here is wrong, with what is `owed`, also one that shows nothing open and so isn’t listed; `openAmountsInDoubt` and `notesInDoubt` (issue 413) name those that ask the owner something first. Read their words before anybody is asked for money or paid. `ratesOfOne` (issue 436), only when there are any: every posted invoice in another currency at an exchange rate of 1, also a paid one that isn’t listed: its `total` in `currency` is right only if the two currencies always have the same value. Tell the person; they pay or collect what the other side’s own invoice or the agreement says.',
    input: outstandingInput,
    async run(ctx, input: InferShape<typeof outstandingInput.shape>) {
      const { fyo } = ctx;
      const filters: Record<string, unknown> = { submitted: true, cancelled: false };
      if (input.party) filters.party = input.party;

      const rows = (await fyo.db.getAll(schemaName, {
        fields: ['name', 'party', 'date', 'currency', 'exchangeRate', 'grandTotal', 'baseGrandTotal', 'outstandingAmount', 'submitted', 'cancelled', 'returnAgainst'],
        filters: filters as never,
        orderBy: 'date',
        order: 'asc',
      })) as Record<string, unknown>[];

      const open = rows.filter((r) => {
        const outstanding = r.outstandingAmount as Money | undefined;
        return outstanding && !outstanding.isZero();
      });

      open.sort((a, b) => {
        const d = +(a.date as Date) - +(b.date as Date);
        return d !== 0 ? d : String(a.name).localeCompare(String(b.name));
      });

      // Issue #5: a foreign-currency invoice also gives what it still owes in
      // its own currency; foreignOutstanding totals those per currency.
      const foreign = new Map<string, Record<string, string>>();
      const foreignTotals: Record<string, Money> = {};
      for (const r of open) {
        if (!isForeignCurrencyDoc(fyo, r.currency) || r.returnAgainst) continue;
        const position = await foreignInvoicePosition(fyo, schemaName, r.name as string);
        if (!position) continue;
        foreign.set(r.name as string, {
          currency: position.currency,
          exchangeRate: rateString(r.exchangeRate),
          ...vndRateView(fyo, r.currency, r.exchangeRate),
          grandTotal: moneyToString(r.grandTotal),
          outstanding: moneyToString(position.foreign),
        });
        foreignTotals[position.currency] = (foreignTotals[position.currency] ?? fyo.pesa(0)).add(position.foreign);
      }

      const atOne = (await ratesOfOne(fyo)).filter(
        (r) =>
          r.schemaName === schemaName && (!input.party || r.party === input.party)
      );
      return {
        schemaName,
        currency: companyCurrency(fyo),
        foreignOutstanding: Object.fromEntries(
          Object.entries(foreignTotals).map(([c, v]) => [c, moneyToString(v)])
        ),
        count: open.length,
        totalOutstanding: moneyToString(
          sumMoney(fyo, open.map((r) => r.outstandingAmount as Money))
        ),
        invoices: open.map((r) => ({
          name: r.name,
          party: r.party,
          date: dateToISO(r.date),
          grandTotal: moneyToString(r.baseGrandTotal ?? r.grandTotal),
          outstandingAmount: moneyToString(r.outstandingAmount),
          // Only what still owes any is listed, so never `Refunded`.
          status: docStatus(r as unknown as Doc),
          isReturn: Boolean(r.returnAgainst),
          ...(foreign.has(r.name as string) ? { foreign: foreign.get(r.name as string) } : {}),
        })),
        // Issue 436: posted at a rate of 1, the paid ones too.
        ...(atOne.length ? { ratesOfOne: atOne } : {}),
        // Issue 416: those that show a wrong amount, or a wrong 0.00.
        ...(await amountsShownWrong(fyo, schemaName, input.party)),
        // Issues 413, 416: those that ask the owner something first.
        ...(await balancesInDoubt(fyo, LAST_DAY, input.party, sales ? 'receivable' : 'payable')),
      };
    },
  };
}

export const listOutstandingInvoices = outstandingTool(SALES_INVOICE);
export const listOutstandingPurchaseInvoices = outstandingTool(PURCHASE_INVOICE);

const agentActionsInput = s.object({
  agentId: s.optional(s.string({ max: 200 })),
  tool: s.optional(s.string({ max: 100 })),
  referenceType: s.optional(
    s.string({
      max: 100,
      description: 'Document type, e.g. "SalesInvoice" or "JournalEntry".',
    })
  ),
  referenceName: s.optional(
    s.string({ max: 200, description: 'Document name, e.g. "SINV-1001" or "PAY-1003".' })
  ),
  idempotencyKey: s.optional(s.string({ max: 200 })),
  status: s.optional(s.enum(['pending', 'completed', 'failed'] as const)),
  includePayload: s.optional(
    s.boolean('Include the stored request and response bodies (default false).')
  ),
  limit: s.optional(s.int({ min: 1, max: 1000, description: 'Default 100.' })),
  before: s.optional(
    s.string({
      max: 500,
      description: 'The next page: nextBefore from the previous result.',
    })
  ),
});

export const listAgentActions: ReadTool = {
  name: 'list_agent_actions',
  kind: 'read',
  description:
    'Audit trail of agent writes: who (agentId), why (reason), which tool, which document, status and attempts; newest first. Filter by agent, tool, document (type and/or name), key or status. Paged: nextBefore (null on the last page) is passed as before for the next page.',
  input: agentActionsInput,
  async run(ctx, input: InferShape<typeof agentActionsInput.shape>) {
    const { records, nextBefore } = await ctx.store.page({
      agentId: input.agentId,
      tool: input.tool,
      referenceType: input.referenceType,
      referenceName: input.referenceName,
      idempotencyKey: input.idempotencyKey,
      status: input.status,
      limit: input.limit ?? 100,
      before: input.before,
    });

    return {
      count: records.length,
      nextBefore,
      actions: records.map((r) => {
        const { request, response, requestHash, bootId, ...rest } = r;
        void requestHash;
        void bootId;
        return input.includePayload ? { ...rest, request, response } : rest;
      }),
    };
  },
};
