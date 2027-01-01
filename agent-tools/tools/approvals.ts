/**
 * Agent-side approval tools. Agents can ask for an approval and read
 * approvals; they cannot decide one. Decisions are made only on the approver
 * surface (/api/approvals/:id/decide with PACIOLI_APPROVER_TOKEN).
 *
 * #53 (lead r109): a purchase order's `confirm` approval, the Human's
 * sign-off above the threshold. request_approval takes it (schemaName
 * "PurchaseOrder", action "confirm") and gives `order` and `signOff`; the
 * reads give a confirm approval's `order` (what was signed: party,
 * currency, totals, companyTotal, and the order's status now).
 */
import type { Order } from 'models/baseModels/Order/Order';
import { ModelNameEnum } from 'models/types';
import {
  APPROVAL_ACTIONS,
  POSTABLE_SCHEMAS,
  describeApproval,
  getApproval,
  listApprovalRecords,
  requestApproval as requestApprovalRecord,
} from '../approvals';
import { withLoyaltyPoints } from '../approvalPointsBack';
import { withBeforeItsBill } from '../beforeItsBill';
import { withCostsNothing } from '../costsNothing';
import { withKeepsCost } from '../keepsCost';
import { withClosedOrder } from '../closedOrder';
import { withCreditedBeforeSent } from '../creditedBeforeSent';
import { withRestStays } from '../restStays';
import { withDiscountGoes } from '../discountGoes';
import { withDateGoes } from '../dateGoes';
import { withDepreciationLeftOut } from '../depreciationLeftOut';
import { withCashCost } from '../notByBank';
import { withWriteOffOnto } from '../writeOffOnto';
import { withCountsAsPaid } from '../countsAsPaid';
import { withOpensOnlyIn } from '../opensOnlyIn';
import { withForeignPaidBefore } from '../foreignPaidBefore';
import { withHeldTaxNotes } from '../heldTaxNotes';
import { withTaxRates } from '../approvalTaxRates';
import { withForeignLines } from '../foreignLines';
import { withRateCheck } from '../rateCheck';
import { withTaxChosen } from '../taxChosen';
import { approvalFixedAssetWarnings } from '../fixedAssetDraftWarnings';
import { AgentToolError, fieldError } from '../errors';
import { CUSTOMS_PAPERS, isCustomsPaper } from '../vat/customsApproval';
import { signOffOf } from './orders';
import { InferShape, s, writeFields } from '../spec';
import { withNotesShown } from '../notesShown';
import { withPayrollMonth } from '../payroll/olderRules';
import { ReadTool, WriteTool } from '../types';

/** #53: what an approval can be for: a postable document, or an order (confirm). */
const APPROVABLE_SCHEMAS = [...POSTABLE_SCHEMAS, ModelNameEnum.SalesOrder, ModelNameEnum.PurchaseOrder, 'Budget', ...CUSTOMS_PAPERS] as const;
const ORDER_SCHEMAS: readonly string[] = [ModelNameEnum.SalesOrder, ModelNameEnum.PurchaseOrder];

/** Post nothing: a draft is confirmed, never submitted. */
const isConfirmed = (schemaName: string) => schemaName === 'Budget' || isCustomsPaper(schemaName);

const requestInput = s.object({
  ...writeFields,
  schemaName: s.enum(
    APPROVABLE_SCHEMAS,
    'Type of the draft to be posted; "PurchaseOrder" for a confirm (#53); "Budget" for a draft budget to be made official (issue 233); "CustomsDeclaration", "CustomsBooking" or "CustomsSlip" for customs papers (issue 403, Vietnam: a declaration takes its draft booking and slips along). A SalesOrder is never approved (CONFLICT).'
  ),
  name: s.string({
    max: 200,
    description: 'Document name, e.g. "SINV-1001", "PINV-1001", "PAY-1001", "PO-1001" for a confirm, or a budget\'s name.',
  }),
  action: s.optional(
    s.enum(
      APPROVAL_ACTIONS,
      '"submit" (default): post a draft. "cancel": reverse a posted document. "confirm" (#53): a draft purchase order above the sign-off threshold, before confirm_order; a draft budget to be made official (issue 233; the default for a Budget); draft customs papers (issue 403; their default too: a person decides, and approving is all, nothing follows). "cancel" takes approved customs papers back. Customs papers are refused (details.reason) while an entry they name isn’t posted (CUSTOMS_ENTRY_NOT_POSTED), for a declaration that isn’t approved (CUSTOMS_DECLARATION_NOT_APPROVED), in a closed period whose return isn’t recorded as filed (CUSTOMS_PERIOD_CLOSED: the owner records it), or by their own rules (CUSTOMS_WOULD_REFUSE). At the decision also CUSTOMS_CHANGED (ask again) and CUSTOMS_NEEDS_PERSON (a Delegate can’t).'
    )
  ),
  // #70 (lead r128): the document that replaces a cancelled one.
  replacement: s.optional(
    s.object({
      schemaName: s.enum(
        APPROVABLE_SCHEMAS,
        "The replacement's type: the cancelled document's."
      ),
      name: s.string({ max: 200, description: 'The replacement, e.g. "SINV-1013".' }),
    })
  ),
  // Issue 328: read the rejection before asking for the cancel again.
  rejected: s.optional(
    s.string({
      max: 50,
      description:
        'Only to ask again for a cancel that was rejected: the newest rejection, e.g. "APR-0008" (details.rejected of the refusal). `reason` then says what is different now.',
    })
  ),
});

export const requestApproval: WriteTool = {
  name: 'request_approval',
  kind: 'write',
  description:
    'Ask an approver to approve posting a draft exactly as it is now (action "submit", the default), or cancelling a posted document (action "cancel"). Creates a pending approval bound to the hash of the content and the action (its `reason` is shown to the approver). A submit approval also stores what the draft posts (`posting`: debit and credit per account and party), signed with the decision; if something outside the draft (master data such as the write-off account) changes what it posts, the approval is stale and you request again. If an open approval for the same content that still posts the same exists it is returned instead (alreadyRequested: true). A stock draft that valuation would refuse at posting (#63: an outflow dated before later outflows that already took its stock, under FIFO) is refused here, BUSINESS_RULE_VIOLATION in the core\'s words, and nothing is requested; its draft says so in `warnings` (NOT_POSTABLE). An invoice posting would refuse is refused here too: details.coreCode DISCOUNT_ACCOUNT_MISSING (a discount and no discount account: set one with update_accounting_settings), RETURN_PAST_INVOICE (more than is still unreturned) or INVOICE_SOURCE_GONE (its receipt or shipment was cancelled). Issue 259: whatever else posting would refuse is refused here too, in posting\'s words (BUSINESS_RULE_VIOLATION; details.reason is posting\'s code, else POSTING_WOULD_REFUSE). A draft that waits for another draft (a payment whose invoice or credit note isn\'t posted, a year-end\'s second entry) is refused when asked for alone, and posting\'s words don\'t say so: details.waitsFor names the drafts it may be waiting for, where they can be read from it. Don\'t change its amounts for that: post the other one first, or ask for both with request_batch_approval, in posting order. Issue 328: a cancel is tried too, here as far as the approval is asked for and in full when it is approved, so one that is accepted here can still be refused then. Refused: details.action "cancel", details.postingRefused.message (why it can\'t be cancelled; nothing was posted or tried as a posting), and details.inTheWay [{ schemaName, name, status }], the documents to clear first: discard_draft for a draft, request_approval { action: "cancel" } for a posted one. Leave a waiting request waiting while you do that. A cancel that was rejected (APPROVAL_REJECTED, details { rejected, count, askAgainFrom, next }) can be asked for again, but only when the reason for the rejection is gone, never to get another answer. Tell the owner first. details.next "name_rejection": pass `rejected` (the newest rejection, details.rejected) and a `reason` that says what is different now; the reason of a rejected request, or a rejection\'s own words, is refused (VALIDATION_ERROR on reason; case, spaces and punctuation aside). Pacioli doesn\'t judge the reason otherwise: the owner reads it, so say truthfully what changed, never "nothing changed". "wait": after two rejections it waits 24 hours from the last one, after three or more 3 days; `askAgainFrom` means not before then, whatever `next` says, and never that you should ask then. While it is rejected, don\'t undo the document another way (a credit note, a return, an entry the other way round); if the owner had that done, never ask for the cancel as well. `rejected` anywhere else is refused (VALIDATION_ERROR on rejected); with a request already open, that one is returned. The answer then has `rejectedBefore` { count, last: [{ id, at, by, byKind, reason, asked }] } (the newest five), which the approver sees too, and `needsPerson: true` when a person rejected it: only a person can approve it then, not a Delegate, so tell the owner. Issue 407, United States: an answer with `exemptionMoved` { kind, words, needsPerson } is for a sale whose customer now has another sales tax exemption than the sale has: tell the Human `words` before you ask for a decision. With `needsPerson` only a person can approve it, not a Delegate. `taxLeftOut` { customer, certificate, lines [{ line, item, tax, since? }] }, here and in get_approval: an exempt sale leaves out these items\' usual tax (`since`: set after the request). Only a person can approve it (TAX_LEFT_OUT_NEEDS_PERSON): tell the Human the lines, and that the certificate has to cover those goods. Issue 321, Vietnam: a sale whose answer carries `vatOnDirectSale` adds VAT in a company that pays it as a percentage of revenue: act on its `steps` first. Issue 287, Vietnam: a journal entry whose answer carries `vatNotDeducted` puts VAT on 133 that this company can\'t deduct: read its message first, since an approved one can\'t simply be discarded. A bill\'s `vatInCost` with something in `left` leaves an amount on goods received not yet invoiced (3389): clear that first. Issue 298: `contractorVat`, VAT on a foreign contractor\'s bill or debit note: tell the Human its `words`. Issue 382: `fctGoods`, the tax on a payment to a foreign contractor whose goods and services may be priced separately: do as its `message` says. Issue 281: the cancel of a stock document, or of a purchase invoice whose VAT or discount went into its goods\' cost, is refused (details.reason GOODS_USED_LATER) while later documents whose cost counted it can be made again: cancel each of details.cancelFirst in that order, each on its own approval, one after the other, then ask for this one again, then make them again, the earliest first, each on its own date (these can go in one batch). Vietnam, issue 287: a purchase invoice can be among them, as its VAT was put where one of them says the goods went; so a sale, a stock movement or a return can itself be refused while such a bill stands (reason BILL_STANDS): the same way out. `keepsCost`: later documents that keep their cost; tell the Human `keepsCostNote` before they decide, and never offer a journal entry for it. Issue 335: `discountGoes` { bill, why?, note } on the cancel of a supplier\'s bill with a discount before tax that can\'t be entered again as it is. Act on its `note` before you go on. Issue 345: `dateGoes` { entry, date, accounts, replacement, note } on the cancel of a journal entry in another currency: later entries on its account keep it from being entered again on its date. Tell the Human its `note` before they decide. Issue 245: `writeOffOnto` { account, kind, amount, tooHigh, note } on a payment whose write-off posts onto a cash, bank, customer\'s or supplier\'s account: tell the Human before they decide, and do what `note` says. Issue 379: `opensOnlyIn` { needs, note } on a bill, a debit note or a goods return: once it is posted, an older Pacioli doesn’t open the company file any more. No reason to reject: tell the Human its `note` before they decide, and that Pacioli has to be updated first wherever else they open the file. Issue 420: `countsAsPaid` { invoices, amount, more, account, tax, date, earlierMonth, needs, note } on a payment or an entry that pays an invoice of an old file with the nearest whole amount: the difference goes to the round-off account, an entry without money can move tax too, and after such a payment has posted only the Pacioli in `needs` or a later one opens the file. Tell the Human its `note` before they decide. Issue 432: `foreignPaidBefore` { tooMuch, leftOut } on an entry about a foreign invoice with a payment that Frappe Books recorded without the foreign amount: it pays more than about what is left, or the year-end rates leave the invoice out. Tell the Human each `note` before they decide. Issue 420: `heldTaxNotes` { back, unknown, note } on a payment or an entry that settles an invoice whose tax waits for the payment: it moves tax back that earlier payments moved too much, or Pacioli cannot tell how much still waits. Tell the Human its `note` before they decide. Issue 250: `depreciationLeftOut` { month, date, assets, count, note } on a month\'s depreciation that leaves out assets which need some: the same. Each of `assets` (the first 100) is { asset, name, kind, amount, disposal?, entries?, nextYear? }: `amount` is what is due (null with disposalDrafted), and `kind` is missing, soldLater (missing, and its disposal is posted later), disposalDrafted (its disposal is a draft) draftedLater (a later draft has it) or heldLater (posted entries dated later have it); `nextYear`: those are in the next fiscal year, so both years\' costs are wrong. Neither is a refusal. Issue 293: `cashCost` { bills, vat, cost, household, paidBefore, note } on a draft of a company in Vietnam that pays a supplier\'s bills in cash when that supplier\'s bills of one day come to 5 million đồng or more: the VAT and cost that may not be deductible. Never a refusal; tell the Human its `note` before they decide. Agents cannot approve; poll get_approval until it is approved, then call submit_document (or cancel_document). #53: action "confirm" with schemaName "PurchaseOrder" asks a Human to sign off a draft purchase order above the threshold (get_order signOff.required); the approval signs the order\'s content and its companyTotal, and the result gives `order` (what is signed) and `signOff` (required, threshold, companyTotal); then confirm_order uses it. Refused: a purchase order that needs no sign-off (its total not above the threshold, or none set: CONFLICT, details.reason SIGN_OFF_NOT_NEEDED, naming the total and the threshold; confirm it with confirm_order); a sales order, an order that isn\'t a draft, or any other action on an order (CONFLICT); a foreign purchase order with no rate while a threshold is set (VALIDATION_ERROR on exchangeRate, RATE_REQUIRED; a rate of 1 counts as none). An order changed after approval (update_draft_order) makes it stale. Issue 233: schemaName \"Budget\" (action \"confirm\", the default for it) asks a person to make a draft budget official: the approval signs the budget\'s dates, description, `revises` and lines, and the result gives `budget` (what changes against the budget it revises, per account with its changed months; the income and expense totals; `officialBeside`: the year\'s budgets already in force when it revises nothing, as it would be official beside them). Approving it makes it official at once (and the budget it revises superseded); nothing else is called. Only a person approves it: a Delegate may only reject. Refused: a budget that isn\'t a draft (CONFLICT), one with no lines, and one whose base was superseded since (CONFLICT, BUDGET_BASE_SUPERSEDED). A draft changed after the request (set_budget) makes it stale; discard_budget_draft lapses it. #70: a cancel may name its `replacement` { schemaName, name }, the document that stands instead (same type, same party, not cancelled; else VALIDATION_ERROR on replacement). The approver sees it as yours, apart from what is approved: it is not signed. Asking again for a pending cancel with another replacement changes it. Task fa3 (#246): `fixedAssetWarnings` (read live at each call; not signed, never stale, never a refusal), for a journal entry draft that books depreciation: UNLINKED_DEPRECIATION, entries naming no asset on the asset\'s accumulated account (`posted`; `partial` when a match took part; `secondTime` false when the asset\'s basis changed, as the draft may already count one), and DEPRECIATION_BASIS_CHANGED, a depreciation draft whose amount for an asset is no longer what drafting the month would give now (`drafted`, `schedule`, `bookedOrDrafted`: booked or drafted for it dated up to the draft\'s date outside the draft, `heldLater`: how much of the rest entries dated later already hold, `due`: what is left, `reason`: why drafting would skip the asset); on both, `laterDrafts` and `laterPosted`, later-dated depreciation naming the asset, a later valid match included in laterPosted with `match: true` (the month drafted again takes them into account; the later drafts are discarded too only when entries naming no asset must be matched first, as an open draft blocks a match; when `heldLater` is above 0 the later entries are checked first, as one of them may book too much: repeat the words); `fixedAssetWarningsUnavailable` { code } when it couldn\'t be checked: then say it couldn\'t be checked, never that there is no warning. Repeat the current `words` to the owner, and read get_approval again immediately before any decision is made on it: the warning can change after the request. Entries naming no asset (`UNLINKED_DEPRECIATION` with `secondTime` true) are checked first, by the Human or their accountant, never by you alone: if none is that asset\'s depreciation, the warning is no reason to reject. Otherwise the way out is: reject, have the draft discarded, settle the entries, draft the month again. On a payment with a write-off, `overview.payment` (also `byType[].payment` and a document\'s `payment`) is { paymentType, moved, writtenOff, settled }: `total` is the debt settled; say `moved`, never `total`, as what was received or paid. Issue 265: for a Vietnamese cooperative\'s income distribution the answer has `distributionSplit`, as get_approval: tell the Human its `note`. Issue 273: for a return of a sale paid with loyalty points, `pointsBack` { sale, money, points, value, ... } is what it gives back, as approved and as it posts (`value`: what the points were worth on the sale). `pointsBack.drafted` { money, points, value } is there when that isn\'t what the draft holds, as other returns of the sale posted since: the draft still shows its own, so tell the Human the approval\'s, and what changed. `pointsBack.now` is there when another return of the sale posted, or was cancelled, after the request: this one can\'t post as asked for; call request_approval again, which makes a new request with the new figures. Issue 359: where the company has approval rules, `rulesApply` lists those that apply (`counted`: the amount held against them) and `whoCanApprove` who can approve it: tell the owner who has to. When the company requires a second approver, `whoCanApprove` leaves out whoever made it (they are in `madeIt`; nobody left: tell the owner to name someone else in the rule or turn the second approver off). A rule with `together` applies only because this document is added up with those before it of the same party, bank account or item (`by`, `of`; `documents`, `sum`, within `days`; a document\'s `why` as `counted.why`): name them too. A document with `state` cancelled paid out and was cancelled since: it still counts, as its money went out. Never ask for the rules to be changed unless the owner says so. With `rulesUnverified`, nothing is approved or posted until the owner confirms the rules. Issue 378, a document in another currency: `rateCheck`, one for each currency, has its `own` rate beside the `books` rate and the `document` that one comes from (null: none yet; `counts: false`: none counts for these rules yet, and this is the highest that a person approved; `approved: false`: no approval by a person was found for any, and this is the highest that is posted), and `warning` RATE_FAR_FROM_BOOKS when they are more than 5 percent apart (`direction` below or above). `rateCheckUnavailable`: it couldn\'t be compared, so ask the Human to check the rate. `counted.why` BOOKS_RATE: it is counted at the books\' rate (`counted.booksRate`), as what it gives or posts is over 5 percent less; NO_BOOKS_RATE: no document gives one that counts, so it is above every limit. Tell the Human both rates and where the books\' one comes from; change a rate only to the one on the contract, the declaration or the bank\'s document. `exchangeGain` or `exchangeLoss`: what the entry books as one, in the company\'s currency; tell the Human that too. Issue 384: `returnNote` { kind, schemaName, invoice, returns?, words } on a return: `charged` where its invoice\'s lines were changed and can\'t be put back (what was charged for these goods), `sums` where it takes all that is left and the returns together give back another amount, or where it counts an accountant\'s journal entry, or makes up for a wrong return before it, and by how much. Display only, never a refusal: tell the Human its words before they decide. Issue 383: the latest decision about a draft counts, so a rejection takes back every earlier approval of it, alone or in a batch. Asking again then makes a new request, with `overruled` { approval, by, words }. Do it only after you have told the Human why it was rejected. `needsPerson`: a person rejected this draft and it is still the same (date, party, lines and posting, or it can\'t be told), or has the same party and total less than 7 days later, so a Delegate can\'t approve it. That also holds for another draft of the same type, party and total, and for one discarded and made again (`rejectedBefore.last[].as`: the rejected one): make one again only when the Human says nothing in it is wrong. The same holds for a draft that undoes a document whose cancel a person rejected (`rejectedBefore.last[].undoes`: that document): tell the Human before going on. `notesShown` while it waits: a mark of its notes; whoever approves with it is refused (NOTES_CHANGED) once the notes are others, and reads it again. It is no note itself: never tell the Human it, nor take an empty `own` as a sign that nothing stands beside it; tell the Human the notes.',
  input: requestInput,
  async run(ctx, input: InferShape<typeof requestInput.shape>, call) {
    const { fyo } = ctx;
    // Issue 233: a budget is only ever made official (confirm).
    const action = input.action ?? (isConfirmed(input.schemaName) ? 'confirm' : 'submit');
    if (input.schemaName === 'Budget' && action !== 'confirm') {
      throw new AgentToolError(
        'CONFLICT',
        `action: Budget ${input.name} posts nothing, so it is never approved for ${action}; a draft budget is made official with action "confirm". Nothing was requested.`,
        { field: 'action', action }
      );
    }
    // #53: an order is never posted or cancelled; only a purchase order's
    // confirm is approved (the core refuses a sales order's, CONFLICT).
    if (ORDER_SCHEMAS.includes(input.schemaName) && action !== 'confirm') {
      throw new AgentToolError(
        'CONFLICT',
        `action: ${input.schemaName} ${input.name} is an order: it posts nothing, so it is never approved for ${action}. A purchase order above the sign-off threshold takes action "confirm". Nothing was requested.`,
        { field: 'action', action }
      );
    }
    let out: Awaited<ReturnType<typeof requestApprovalRecord>>;
    try {
      out = await requestApprovalRecord(fyo, {
        schemaName: input.schemaName as Parameters<typeof requestApprovalRecord>[1]['schemaName'],
        name: input.name,
        action,
        agentId: input.agentId,
        reason: input.reason,
        key: call.key,
        replacement: input.replacement ?? null,
        rejected: input.rejected ?? null,
      });
    } catch (err) {
      // #53 (lead r109): a foreign purchase order with no rate while a
      // threshold is set is fixed on its rate (update_draft_order): vndRate in
      // đồng on books kept in another currency (issue 276).
      if (err instanceof AgentToolError && err.details?.coreCode === 'RATE_REQUIRED')
        throw new AgentToolError('VALIDATION_ERROR', err.message, { ...err.details, field: err.details.fix ?? 'exchangeRate' });
      throw err;
    }

    await call.attach('AgentApproval', out.record.id);
    const approval = {
      ...(await describeApproval(fyo, out.record)),
      ...(await withTaxRates(fyo, out.record)),
      ...withForeignLines(fyo, out.record),
      // Issue 378: its rate beside the books'; display only.
      ...(await withRateCheck(fyo, out.record)),
      ...(await withTaxChosen(fyo, out.record)),
      // Issues 201, 197: what it does to loyalty points, likewise.
      ...(await withLoyaltyPoints(fyo, out.record)),
      ...(await withCostsNothing(fyo, out.record)),
      // Issue 326: a bill entered earlier and dated later; not signed.
      ...(await withBeforeItsBill(fyo, out.record)),
      // Issue 281: the later documents a cancel leaves at their cost.
      ...(await withKeepsCost(fyo, out.record)),
      ...(await withRestStays(fyo, out.record)),
      ...(await withClosedOrder(fyo, out.record)),
      // Issue 472: units that a credit or debit note took off.
      ...(await withCreditedBeforeSent(fyo, out.record)),
      // Issue 335: a bill's discount that can't be entered again.
      ...(await withDiscountGoes(fyo, out.record)),
      // Issue 345: its date is taken once it is cancelled.
      ...(await withDateGoes(fyo, out.record)),
      // Issue 293: bills it pays in cash; read live, not signed.
      ...(await withCashCost(fyo, out.record)),
      // Issues 245, 250: likewise.
      ...(await withWriteOffOnto(fyo, out.record)),
      ...(await withCountsAsPaid(fyo, out.record)),
      ...(await withOpensOnlyIn(fyo, out.record)),
      ...(await withForeignPaidBefore(fyo, out.record)),
      ...(await withHeldTaxNotes(fyo, out.record)),
      ...(await withDepreciationLeftOut(fyo, out.record)),
      ...(await withPayrollMonth(fyo, out.record)),
      // Task fa3 (#246): depreciation booked twice; read live, not signed.
      ...(await approvalFixedAssetWarnings(fyo, out.record)),
      ...(await withNotesShown(fyo, out.record.id)),
    };
    return {
      result: {
        approval,
        alreadyRequested: !out.created,
        superseded: out.superseded,
        ...(out.overruled ? { overruled: out.overruled } : {}),
        // #53: what the Human signs off, and whether it is needed now.
        // Issue 233: what the person approves for a budget.
        ...(out.record.schemaName === 'Budget'
          ? { budget: (approval as { budget?: unknown }).budget ?? null }
          : isCustomsPaper(out.record.schemaName)
          ? { customs: (approval as { customs?: unknown }).customs ?? null }
          : out.record.action === 'confirm'
          ? {
              order: (approval as { order?: unknown }).order ?? null,
              signOff: await signOffOf(
                fyo,
                (await fyo.doc.getDoc(out.record.schemaName, out.record.name, {
                  skipDocumentCache: true,
                })) as Order
              ),
            }
          : {}),
      },
      reference: { schemaName: 'AgentApproval', name: out.record.id },
    };
  },
};

const getInput = s.object({
  id: s.string({ max: 50, description: 'Approval id, e.g. "APR-0001".' }),
});

export const getApprovalTool: ReadTool = {
  name: 'get_approval',
  kind: 'read',
  description:
    'One approval: status (pending, approved, rejected, superseded), effectiveStatus (adds stale, posted, invalid, lapsed and unused: approved but never used, its document posted under another approval, cancelled or discarded; `unused` says which and names the approval used; and unverifiable: approved with an approver key replaced since, so it posts nothing until approval is requested again and the new request approved), whether it still matches the document (current), `cantPost` (why posting it would be refused now, when goods it needs went elsewhere since or would be left worth less than nothing, or, with a `code`, an invoice with a discount and no discount account (DISCOUNT_ACCOUNT_MISSING), a return past its invoice (RETURN_PAST_INVOICE) or one whose receipt or shipment is gone (INVOICE_SOURCE_GONE); absent once it can post again), the decision with approver and reason (and `signatureCheck`: valid, invalid, earlierKey, noKey, rulesDropped or browserDropped: an older Pacioli opened the file and dropped the approval rules or the signed-in browser from it; that isn\'t forged), the approved content snapshot, `posting` (what a submit approval posts, per account and party; null for a cancel and for approvals stored before), `taxRates`, only when a signed tax row\'s lines are at different rates (the row\'s own `rate` is then one line\'s): one entry per signed tax row, with its `rates` [{ rate, base, amount }] read from the document while it still has the tax that was signed, else null (not signed), `afterTaxDiscount` (issue 133; not signed), only with a discount after tax, and absent once the document\'s tax differs from what was signed: `tax` less, full or none, as create_draft_credit_note says it, and `rest: true` on a note that takes what was left, whose discount fields are then the invoice\'s, `foreignLines` (issue 318; a journal entry with lines on an account in another currency; read from what was signed, never signed itself): per line `account`, `currency`, `amount` (minus for a credit), `rate` { perOne, in, of } (perOne `in` for 1 `of`: 25400 VND for 1 USD), `worked` (the amount at the rate, in the books\' currency) or, without a rate, `entered`, and `posted` only when another amount posts; once for the entry, `exchange` { kind: gain, loss or rounding, amount }, or null. `takenBack` (issue 453): what a payment dated no later than posted period-end rates takes back of them, { kind, amount, account } per account, apart from its own gain or loss. `posted` differs when a balance is taken off at the rate it has in the books, or for a draft that keeps an earlier figure (#276): it isn\'t a mistake, so don\'t change the rate for it. Compare amount and rate with the bank\'s paper, `taxChosen` (issue 256: per line of an invoice drafted from a receipt or a shipment, a tax Pacioli chose because the item\'s own template is for the other side, with `note`: tell the Human, who checks it; not signed), `postsDifferently` (the first line where the draft now posts differently: the approval is then stale), `submitRefusals` (tries to post or cancel under it that a core or tool rule refused, with their codes) `lapsed` (its draft was discarded after such a refusal, or its `code` says why: APPROVER_REVOKED, the sign-in it was given with was revoked; APPROVER_BROWSER_ENDED, the owner ended the browser it was given in, so you ask again only when the owner says that the document is right; APPROVER_SIGN_IN_UNVERIFIED, the owner\'s key hasn\'t signed that sign-in, so the owner makes that person a new one or revokes it, and only then you ask again; APPROVER_CONFIRMATION_ENDED, the owner\'s passkey that confirmed that person was revoked, or the owner gave them a new passphrase while passkeys are on, so you ask again only when the owner says that the document is right, as confirming them again doesn\'t bring it back: it posts nothing; the decision itself is unchanged), `exemptionMoved` (issue 407, as request_approval says it; with `staleCause` CUSTOMER_EXEMPTION_CHANGED and `staleCustomer` { customer, before, now, sale } (each { certificate }, or null for not exempt; `unnoted`: the request is from before v0.4.73, so `before` is the sale\'s) the exemption changed since the request, so it can\'t be approved and doesn\'t post: ask the Human which one held on the day of the sale, then ask for approval again; EXEMPTION_ASKED_AGAIN: only the newer request, `staleCustomer.newerRequest`, counts), `order` (#53, a confirm approval: what was signed and the order\'s status now), and `postsToDisabled` [{ schemaName, name, accounts }] when the current draft of a pending or approved submit would post to a disabled account (Post would be refused until it is enabled again or the line moved; the approval is not stale), and `closingStale` { code, since } when a pending or approved year-end close would be refused as stale (posted or cancelled entries in its year, or a partnership\'s split changed since it was drafted): it reads stale, and approving it is refused; reject it, then the agent discards the close and drafts it again. A Vietnamese close (core2 r167) adds `facts` { entry, fromDate, toDate, accounts?: [{ number, name, now, moved }], result?: { now, moved, from, to } } (whole đồng as decimal strings, on the account\'s usual side; a result\'s positive is a profit), and its way out discards the year\'s other closing drafts and the year start too. core2 r170: a Vietnamese close is one unit: an entry that is itself current reads stale when another draft of its close isn\'t (`otherEntry` { name, entry }, the first in the close\'s order; `since` and `facts` are that draft\'s), Approve is refused ("can\'t be approved on its own"), and `closeApprovals` [{ id, name, entry }] lists every pending approval of the close, this one included, in order: reject them all, then discard the year\'s closing drafts and draft the close again. A batch and posting still judge each entry alone. core2 r170b: that unit is for a pending approval; an approved one reads only its own staleness, as posting judges it, so an approved, current entry posts. Except the year start, pending or approved: while its result draft is out of date it reads stale with `otherEntry` the result (entry "result") and `closeApprovals` the close\'s pending ones, and posting it is refused (CLOSING_YEAR_START_STALE: "Year-end close JV-… won\'t post. It moves the result of JV-…, which is out of date: …"); while the result is current but not posted, posting it is refused ("can\'t be posted yet: … Post JV-… first, then JV-…."). Task fa3 (#246): `fixedAssetWarnings` (read live at each call; not signed, never stale, never a refusal), for a journal entry draft that books depreciation: UNLINKED_DEPRECIATION, entries naming no asset on the asset\'s accumulated account (`posted`; `partial` when a match took part; `secondTime` false when the asset\'s basis changed, as the draft may already count one), and DEPRECIATION_BASIS_CHANGED, a depreciation draft whose amount for an asset is no longer what drafting the month would give now (`drafted`, `schedule`, `bookedOrDrafted`: booked or drafted for it dated up to the draft\'s date outside the draft, `heldLater`: how much of the rest entries dated later already hold, `due`: what is left, `reason`: why drafting would skip the asset); on both, `laterDrafts` and `laterPosted`, later-dated depreciation naming the asset, a later valid match included in laterPosted with `match: true` (the month drafted again takes them into account; the later drafts are discarded too only when entries naming no asset must be matched first, as an open draft blocks a match; when `heldLater` is above 0 the later entries are checked first, as one of them may book too much: repeat the words); `fixedAssetWarningsUnavailable` { code } when it couldn\'t be checked: then say it couldn\'t be checked, never that there is no warning. Repeat the current `words` to the owner, and read get_approval again immediately before any decision is made on it: the warning can change after the request. Entries naming no asset (`UNLINKED_DEPRECIATION` with `secondTime` true) are checked first, by the Human or their accountant, never by you alone: if none is that asset\'s depreciation, the warning is no reason to reject. Otherwise the way out is: reject, have the draft discarded, settle the entries, draft the month again. On a payment with a write-off, `overview.payment` (also `byType[].payment` and a document\'s `payment`) is { paymentType, moved, writtenOff, settled }: `total` is the debt settled; say `moved`, never `total`, as what was received or paid. On a return to a supplier, `total` is what the supplier credits. `supplierCredit: true` when the return posts more than that: the rest goes to the cost of goods sold, or to the account the goods were used on; the approval page shows how much and where. Nothing signed changed. For approvals from before v0.4.68 the amount shown can be lower than it was. Issue 281: `keepsCost` on the cancel of a stock document, or of a purchase invoice whose VAT or discount went into its goods\' cost, read live, not signed: the later documents that keep a cost that counted it, and `why` (the first 100; `keepsCostCount` when there are more). Tell the Human `keepsCostNote`; never offer a journal entry for it. Issue 440: `restStays` on a customer\'s return, and on the cancel of a sale, as get_period_close_check gives it: tell the Human its `lines` and `words` before they decide. `usedStays`, the same on the cancel of a stock issue or of a movement that made other goods. Issue 335: `discountGoes` { bill, why?, note } on the cancel of a supplier\'s bill with a discount before tax that can\'t be entered again as it is; read live, not signed: act on its `note` before you go on. Issue 345: `dateGoes` { entry, date, accounts, replacement, note } on the cancel of a journal entry in another currency that can\'t be entered again on its date; the same: tell the Human its `note`. Issue 328: `rejectedBefore` { count, askAgainFrom, last } on a cancel that was rejected before this request, `needsPerson` when only a person can approve it because of that, and `overruled` { by, why } on an approved cancel that cancels nothing because it was rejected later (REJECTED_LATER) or a person had rejected it and only a Delegate approved it (NEEDS_PERSON): tell the owner. Issues 245, 250, 420: `writeOffOnto`, `depreciationLeftOut` and `countsAsPaid`, issue 432’s `foreignPaidBefore` and issue 420’s `heldTaxNotes`, as request_approval gives them. Issue 379: `opensOnlyIn`, likewise. Issue 293: `cashCost` { bills, vat, cost, household, paidBefore, note } on a draft that pays bills of 5 million đồng or more in cash (Vietnam); the same. Issue 265: `distributionSplit` (a Vietnamese cooperative\'s income distribution not posted yet; not signed, never a refusal): its `note` says an accountant must check the split between members and others before anyone approves. Tell the Human the note before asking for a decision, and never approve or post past it on your own. When it is already approved, ask the Human whether the accountant has checked the split before submit_document; if the split is wrong, leave the draft unposted (an approved one can\'t be discarded). Issue 263: `postsDifferently.moved` { account, way, whole, back, now }: a payment with a write-off asked for before Pacioli posted only the money that moved. Nothing else changed, and the balance is the same: request approval again. `roundedApart` { difference }: the payment\'s rows are that far apart by rounding alone, which the server proved. It isn\'t a fault, and the books keep the exact amounts, which balance. Issue 273: for a return of a sale paid with loyalty points, `pointsBack` { sale, money, points, value, ... } is what it gives back, as approved and as it posts (`value`: what the points were worth on the sale). `pointsBack.drafted` { money, points, value } is there when that isn\'t what the draft holds, as other returns of the sale posted since: the draft still shows its own, so tell the Human the approval\'s, and what changed. `pointsBack.now` is there when another return of the sale posted, or was cancelled, after the request: this one can\'t post as asked for; call request_approval again, which makes a new request with the new figures. Issue 359: `rulesApply`, `counted` and `whoCanApprove` as request_approval gives them, except that `whoCanApprove` leaves out whoever made it when the company requires a second approver (they are in `madeIt`; nobody left: tell the owner to name someone else in the rule or turn the second approver off); `rulesNotMet`: approved, but posting would refuse it under the approval rules as they are now, so call request_approval again. Issue 378: `rateCheck`, `counted.why`, `exchangeGain` and `exchangeLoss` as request_approval gives them; `rateCheck` only while it can still post. Issue 384: `returnNote` { kind, schemaName, invoice, returns?, words } on a return: `charged` where its invoice\'s lines were changed and can\'t be put back (what was charged for these goods), `sums` where it takes all that is left and the returns together give back another amount, or where it counts an accountant\'s journal entry, or makes up for a wrong return before it, and by how much. Display only, never a refusal: tell the Human its words before they decide. Issue 319: `prepaidLines` on a bill with lines on an account for costs paid in advance (account, lines, amount before VAT, `words`), and `allocationMonths` on an entry that books months of a schedule, one for each: `words` (which month, of what total, to which account, from which bill), `above` when the bill\'s schedules together spread more than it has, `earlierYear` when part belongs to an earlier year, closed or still open, and `sourceApproval`, who approved the bill and the reason it was asked for with. Read live, not signed: tell the Human the words, and that they compare the months with the contract. `deferredLines` is the same on an invoice with income in advance (account, lines, amount, `words`); its `unpaid` { amount, words } (Vietnam) is the part the customer hasn\'t paid: the Human asks the accountant, and you never record a payment or move the line to make it go away. `taxOnRevenue`, there and in `allocationMonths`, is what the owner asks the accountant about tax; no figure changes. `deferredLines` also stands on a journal entry that puts income on such an account where tax goes by revenue, or nobody has said how it is paid. `returnedMonths` on a return whose invoice or bill has months booked already, one for each schedule left with more booked than is left: its `words` say how much; tell the Human before they decide. What is still to correct is known only after the return posts, so propose no cancelling before. One with `entry` is another case: that journal entry, linked to the invoice or bill, moved its income or cost to an account in advance, and its schedule goes on after the return. Its `words` say how much, `first.words` what to do before the approval: tell the Human both, and cancel the entry only when they ask and `first.by` is agent (else it\'s for the accountant). Issue 383: `overruled` { by, why, batch, at, approver, reason, words }: approved, but a rejection of the same document counts instead (`by`; `batch`: a batch that held it), so it posts, confirms or cancels nothing. `why`: REJECTED_LATER, or NEEDS_PERSON (a Delegate approved what a person had rejected; `as`: that was this other draft, of the same type, party and total). Tell the Human its reason before you ask again. `rejectedBefore.last[].changed`: what of the draft changed since each rejection (null: it can\'t be told; `invoiceDate.was` null: that request showed no date printed on the invoice; `exemption.was` null: it didn\'t show the US sale as tax-exempt); `as`: this other draft was rejected, of the same type, party and total. `undoes` { schemaName, name } (issue 389): that rejection was of the cancel of this document, which the draft takes back, adjusts, or settles other than with money in an account from before the rejection; then without `changed`, never together with `as`, and only a person can approve it. Issue 295: `snapshot.foreignRest`, on a return in another currency that brings back the last goods of an account: it also takes what rounding left on the invoice, by row, so its amounts in the company’s currency, and its total, differ from the rate by up to `largest`. That is right as it is: tell the Human `largest` with the total, and never correct it by an entry. While it waits, `notesShown` is a mark of its notes: whoever approves with it is refused (NOTES_CHANGED) once the notes are others, and reads it again. It is no note itself: never tell the Human it, nor take an empty `own` as a sign that nothing stands beside it; tell the Human the notes. Issue 403 (Vietnam): on customs papers `customs` { declarationNo, status, vat, vatPaid, entries: [{ name, status }], … }, what the person sees; on a journal entry `forCustoms` [{ declarationNo, part: "entry" or "payment" }], the customs papers that name it: they need an approval of their own, after it is posted. Issue 414: `waitsForOwner` { approver, since, why } when it was approved by an approver signed in with a password whom the owner has to confirm first (why `tap`: a new password the owner hasn\'t confirmed yet; `noPassword`: they have none now, after the owner\'s No or in a copy; `peopleConfirmed`: passkeys are on): it hasn\'t lapsed and posts nothing until then, and posting it is refused (APPROVAL_WAITS_FOR_OWNER). With `tap`: tell the owner once that Settings, Users shows how that person\'s sign-in stands and that it can be taken back there; don\'t ask for approval again or discard the draft, and never ask for, pass on or confirm a number on anybody\'s screen. With `noPassword`: tell the owner once that it posts after that person gets a new passphrase and is confirmed, or that taking it back on Settings, Users lets it be asked for again. With `peopleConfirmed` (they sign in with a password the owner\'s passkey hasn\'t confirmed as they are now): it hasn\'t lapsed, and it can be considered for posting after the owner confirms that person with their passkey ("Confirm with your passkey" on Settings, Users); the other posting checks still apply. Tell the owner once; don\'t ask for approval again or discard the draft. If it shouldn\'t post, the owner ends that person\'s browser there, or takes it back if it signed out. Issue 268: `withdrawn`: a person withdrew this approval before it posted (who, when, why, `then` of each document, `newRequest`, `mayDecide`): nothing posts on it, tell the Human. `afterWithdrawal`: asked for after that, so only `mayDecide` or the owner can approve it. With `money` (there or in `withdrawnNearby`), its money may have left already (`unknown`), or did in another amount or to another payee (`sentOther`), or did as approved (`sent`, on the day `on`: the approval is for the books; make no new payment and no payment order for it; `dated`: this request has another date, so it is to be rejected and entered with `on`; `inBooks`: posted already as these, so this would be one more; `otherDay`: as much is posted as these, on another day or before the withdrawal, and nobody said yet whether that is this money: the Human finds out before they approve; `changed`: this asks for something else than what was sent; `earlier`: said of an earlier withdrawal of the same draft): tell the Human before they approve. `documents[].later` is what a person said of the money since; it stands instead of `money`.',
  input: getInput,
  async run(ctx, input: InferShape<typeof getInput.shape>) {
    const record = await getApproval(ctx.fyo, input.id);
    if (!record) {
      throw fieldError('id', `Approval "${input.id}" does not exist`, 'NOT_FOUND');
    }
    return {
      ...(await describeApproval(ctx.fyo, record)),
      ...(await withTaxRates(ctx.fyo, record)),
      ...withForeignLines(ctx.fyo, record),
      // Issue 378: its rate beside the books'; display only.
      ...(await withRateCheck(ctx.fyo, record)),
      // Issue 256: a tax Pacioli chose, from the recorded call.
      ...(await withTaxChosen(ctx.fyo, record)),
      // Issues 201, 197: what it does to loyalty points, likewise.
      ...(await withLoyaltyPoints(ctx.fyo, record)),
      ...(await withCostsNothing(ctx.fyo, record)),
      // Issue 326: a bill entered earlier and dated later; not signed.
      ...(await withBeforeItsBill(ctx.fyo, record)),
      // Issue 281: the later documents a cancel leaves at their cost.
      ...(await withKeepsCost(ctx.fyo, record)),
      ...(await withRestStays(ctx.fyo, record)),
      ...(await withClosedOrder(ctx.fyo, record)),
      // Issue 335: a bill's discount that can't be entered again.
      ...(await withDiscountGoes(ctx.fyo, record)),
      // Issue 345: its date is taken once it is cancelled.
      ...(await withDateGoes(ctx.fyo, record)),
      // Issue 293: bills it pays in cash; read live, not signed.
      ...(await withCashCost(ctx.fyo, record)),
      // Issues 245, 250: likewise.
      ...(await withWriteOffOnto(ctx.fyo, record)),
      ...(await withCountsAsPaid(ctx.fyo, record)),
      ...(await withOpensOnlyIn(ctx.fyo, record)),
      ...(await withForeignPaidBefore(ctx.fyo, record)),
      ...(await withHeldTaxNotes(ctx.fyo, record)),
      ...(await withDepreciationLeftOut(ctx.fyo, record)),
      ...(await withPayrollMonth(ctx.fyo, record)),
      // Task fa3 (#246): depreciation booked twice; read live, not signed.
      ...(await approvalFixedAssetWarnings(ctx.fyo, record)),
      ...(await withNotesShown(ctx.fyo, record.id)),
    };
  },
};

const listInput = s.object({
  schemaName: s.optional(s.enum([...POSTABLE_SCHEMAS, ModelNameEnum.PurchaseOrder, 'Budget', ...CUSTOMS_PAPERS] as const)),
  name: s.optional(s.string({ max: 200, description: 'Document name.' })),
  status: s.optional(s.enum(['pending', 'approved', 'rejected', 'superseded'] as const)),
  action: s.optional(s.enum(APPROVAL_ACTIONS)),
  includeSnapshot: s.optional(s.boolean('Include the approved content snapshot (default false).')),
  limit: s.optional(s.int({ min: 1, max: 1000, description: 'Default 100.' })),
});

export const listApprovals: ReadTool = {
  name: 'list_approvals',
  kind: 'read',
  description:
    'Approvals and their decisions, newest first: who requested (agent, reason), who decided (approverId, approverKind human|delegate, reason), whether still current, and whether posted. Filter by document type, name, status or action. #53: a confirm approval (a purchase order\'s sign-off) carries `order`: what was signed (party, date, currency, exchangeRate, line count, netTotal, grandTotal, companyTotal) and the order\'s status now. The list does not re-check what each draft posts (`postingChecked: false`, `postsDifferently: null`); get_approval does.',
  input: listInput,
  async run(ctx, input: InferShape<typeof listInput.shape>) {
    const records = await listApprovalRecords(ctx.fyo, {
      schemaName: input.schemaName,
      name: input.name,
      status: input.status,
      action: input.action,
      limit: input.limit ?? 100,
    });

    const approvals = [];
    for (const r of records) {
      // agent-dev r13 note 1: the list skips the posting check (get_approval does it).
      const d = await describeApproval(ctx.fyo, r, { checkPosting: false });
      if (input.includeSnapshot) {
        approvals.push(d);
      } else {
        const { snapshot, ...rest } = d;
        void snapshot;
        approvals.push(rest);
      }
    }
    return { count: approvals.length, approvals };
  },
};
