import { companyTodayDate } from 'models/companyTimeZone';
import { Fyo, t } from 'fyo';
import { DocValue } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import {
  Action,
  ChangeArg,
  DefaultMap,
  FiltersMap,
  FormulaMap,
  HiddenMap,
  ListViewSettings,
  ValidationMap,
} from 'fyo/model/types';
import { NotFoundError, ValidationError } from 'fyo/utils/errors';
import {
  getDocStatusListColumn,
  getLedgerLinkAction,
  getNumberSeries,
} from 'models/helpers';
import { LedgerPosting } from 'models/Transactional/LedgerPosting';
import { Transactional } from 'models/Transactional/Transactional';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { QueryFilter } from 'utils/db/types';
import { AccountTypeEnum } from '../Account/types';
import { Invoice } from '../Invoice/Invoice';
import { Party } from '../Party/Party';
import { PaymentFor } from '../PaymentFor/PaymentFor';
import { PaymentType, PaymentTypeEnum } from './types';
import { PartyRoleEnum } from '../Party/types';
import { TaxSummary } from '../TaxSummary/TaxSummary';
import { HeldTaxMove, heldTaxMovesOf, heldTaxParts } from '../Invoice/heldTax';
import { PaymentMethod } from '../PaymentMethod/PaymentMethod';
import { cashSideOfAccounts, writeOffCashSide } from './writeOff';
import { assertNotForeignInvoice } from '../Invoice/foreignInvoice';
import {
  assertReferencesWithinOutstanding,
  isStoredAsSubmitted,
} from './paymentReferences';
import { assertPaymentExact } from './moneyPrecision';
import { mostThatPays, paysInFull, roundingOf } from './paidInFull';
import { needVersion, WHOLE_CENT_NEED } from 'models/needVersion';
import { assertRefundNotTied } from '../JournalEntry/journalRefunds';

type AccountTypeMap = Record<AccountTypeEnum, string[] | undefined>;

export class Payment extends Transactional {
  taxes?: TaxSummary[];
  party?: string;
  amount?: Money;
  writeoff?: Money;
  /** Issue 420: `amount` less its rows, where that is only their rounding. */
  roundOff?: Money;
  /** The most that pays its invoices (`amount`'s validation). */
  mostAmount?: Money;
  paymentType?: PaymentType;
  paymentMethod?: string;
  referenceType?: ModelNameEnum.SalesInvoice | ModelNameEnum.PurchaseInvoice;
  for?: PaymentFor[];
  _accountsMap?: AccountTypeMap;
  initialAmount?: Money;

  async paymentMethodDoc() {
    return (await this.loadAndGetLink('paymentMethod')) as PaymentMethod;
  }

  async change({ changed }: ChangeArg) {
    if (changed === 'for') {
      this.updateAmountOnReferenceUpdate();
      await this.updateDetailsOnReferenceUpdate();
    }

    if (changed === 'amount') {
      await this.updateReferenceOnAmountUpdate();
    }
  }

  async updateDetailsOnReferenceUpdate() {
    const forReferences = (this.for ?? []) as Doc[];

    const { referenceType, referenceName } = forReferences[0] ?? {};
    if (
      forReferences.length !== 1 ||
      this.party ||
      this.paymentType ||
      !referenceName ||
      !referenceType
    ) {
      return;
    }

    const schemaName = referenceType as string;
    const doc = (await this.fyo.doc.getDoc(
      schemaName,
      referenceName as string
    )) as Invoice;

    let paymentType: PaymentType;
    if (doc.isSales) {
      paymentType = 'Receive';
    } else {
      paymentType = 'Pay';
    }

    this.party = doc.party as string;
    this.paymentType = paymentType;
  }

  updateAmountOnReferenceUpdate() {
    this.amount = this.fyo.pesa(0);
    for (const paymentReference of (this.for ?? []) as Doc[]) {
      this.amount = this.amount.add(paymentReference.amount as Money);
    }
  }

  async updateReferenceOnAmountUpdate() {
    const forReferences = (this.for ?? []) as Doc[];
    if (forReferences.length !== 1) {
      return;
    }

    // Issue 420: a whole amount that pays the invoice in full settles exactly
    // what is open on it (./paidInFull.ts).
    const [row] = forReferences;
    const open =
      row.referenceType && row.referenceName
        ? (
            (await this.fyo.getValue(
              row.referenceType as string,
              row.referenceName as string,
              'outstandingAmount'
            )) as Money | undefined
          )?.abs()
        : undefined;
    row.amount =
      open?.isPositive() && paysInFull(this.fyo, this.amount as Money, open)
        ? open
        : this.amount;
  }

  /** Issue 420: what it moves more or less than its rows, only by rounding. */
  _rounding(): Money {
    return roundingOf(
      this.fyo,
      this.amount as Money,
      (this.for ?? []).map((row) => (row.amount as Money) ?? this.fyo.pesa(0))
    );
  }

  async validate() {
    await super.validate();
    // Pacioli (#5): a payment records no foreign amount, so it cannot settle
    // an invoice in another currency (a journal entry does). Not re-checked
    // on a posted payment (cancel).
    if (!(await isStoredAsSubmitted(this))) {
      for (const row of this.for ?? []) {
        if (row.referenceType && row.referenceName) {
          await assertNotForeignInvoice(
            this.fyo,
            row.referenceType,
            row.referenceName,
            this.name ?? 'The payment'
          );
        }
      }
    }
    if (this.submitted) {
      // Pacioli (Spike 06 core-task r2): at submit, while still stored as a
      // draft, each invoice's live outstanding is checked again
      // (./paymentReferences.ts).
      if (!(await isStoredAsSubmitted(this))) {
        // Issue 245 round 3 (task dw3): its amount, write-off and rows are
        // whole minor units of the company currency, or it would post
        // other amounts than the approval signed (./moneyPrecision.ts).
        // Before the outstanding, so a finer amount is named as such.
        await assertPaymentExact(this);
        await assertReferencesWithinOutstanding(this);
      }
      return;
    }

    await this.validateFor();
    this.validateAccounts();
    this.validateTotalReferenceAmount();
    await this.validateReferences();
    await this.validateReferencesAreSet();
    await this.validateCashTendered();
  }

  /**
   * Pacioli (#21, lead r13 item 2): the cash a customer handed over at a
   * till, stored on the session's cash payment so a reprinted receipt shows
   * the change. Not in the posting content and never posted: the payment
   * posts its amount (the cash kept), and the change is `cashChange`,
   * computed. Set by the one-sale route; a value is refused on anything but
   * a till session's cash receipt, and below the payment's amount.
   */
  async validateCashTendered() {
    const tendered = this.cashTendered as Money | undefined;
    if (!tendered || tendered.isZero()) {
      return;
    }

    const name = this.name ?? 'The payment';
    if (!this.tillSession) {
      throw new ValidationError(
        t`${name}: cash tendered is recorded on a till session's cash payment only.`
      );
    }

    if (this.paymentType !== PaymentTypeEnum.Receive) {
      throw new ValidationError(t`${name}: a refund has no cash tendered.`);
    }

    const type = this.paymentMethod
      ? await this.fyo.getValue(
          ModelNameEnum.PaymentMethod,
          this.paymentMethod,
          'type'
        )
      : null;
    if (type !== 'Cash') {
      throw new ValidationError(
        t`${name}: cash tendered is recorded on a cash payment only; ${
          this.paymentMethod ?? 'no payment method'
        } is not cash.`
      );
    }

    if (tendered.lt(this.amount as Money)) {
      throw new ValidationError(
        t`${name}: the cash tendered, ${this.fyo.format(
          tendered,
          'Currency'
        )}, is less than the payment's ${this.fyo.format(
          this.amount as Money,
          'Currency'
        )}.`
      );
    }
  }

  async validateFor() {
    for (const childDoc of this.for ?? []) {
      const referenceName = childDoc.referenceName;
      const referenceType = childDoc.referenceType;

      const refDoc = (await this.fyo.doc.getDoc(
        childDoc.referenceType!,
        childDoc.referenceName
      )) as Invoice;

      if (referenceName && referenceType && !refDoc) {
        throw new ValidationError(
          t`${referenceType} of type ${
            this.fyo.schemaMap?.[referenceType]?.label ?? referenceType
          } does not exist`
        );
      }

      if (!refDoc) {
        continue;
      }

      if (refDoc?.party !== this.party) {
        throw new ValidationError(
          t`${refDoc.name!} party ${refDoc.party!} is different from ${this
            .party!}`
        );
      }
    }
  }

  validateAccounts() {
    if (this.paymentAccount !== this.account || !this.account) {
      return;
    }

    throw new this.fyo.errors.ValidationError(
      t`To Account and From Account can't be the same: ${
        this.account as string
      }`
    );
  }

  validateTotalReferenceAmount() {
    const forReferences = (this.for ?? []) as Doc[];
    if (forReferences.length === 0) {
      return;
    }

    const referenceAmountTotal = forReferences
      .map(({ amount }) => amount as Money)
      .reduce((a, b) => a.add(b), this.fyo.pesa(0));

    // Pacioli (Spike 05 / WP1.2): the write-off is part of `amount` (the
    // money is amountPaid = amount − writeoff; see ./writeOff.ts), and the
    // party's account moves by `amount`. References beyond `amount` would
    // take more off the invoices than off the party's account, so they are
    // refused whatever the write-off. Upstream allowed amount + writeoff.
    // Issue 420: less by its rounding only is right.
    if (
      (this.amount as Money).sub(this._rounding()).gte(referenceAmountTotal)
    ) {
      return;
    }

    const writeoff = this.fyo.format(this.writeoff!, 'Currency');
    const payment = this.fyo.format(this.amount!, 'Currency');
    const refAmount = this.fyo.format(referenceAmountTotal, 'Currency');

    if ((this.writeoff as Money).gt(0)) {
      throw new ValidationError(
        this.fyo.t`Amount: ${payment} (write-off ${writeoff} included)
          is less than the total amount allocated to
          references: ${refAmount}.`
      );
    }

    throw new ValidationError(
      this.fyo.t`Amount: ${payment} is less than the total
        amount allocated to references: ${refAmount}.`
    );
  }

  async validateWriteOffAccount() {
    if ((this.writeoff as Money).isZero()) {
      return;
    }

    // Pacioli (Spike 05 / WP1.2): the write-off is part of the amount.
    const writeoff = this.writeoff as Money;
    if (writeoff.isNegative() || writeoff.gt(this.amount as Money)) {
      throw new ValidationError(
        this.fyo.t`Write Off: ${this.fyo.format(
          writeoff,
          'Currency'
        )} must be between 0 and the payment amount: ${this.fyo.format(
          this.amount!,
          'Currency'
        )}.`
      );
    }

    const writeOffAccount = this.fyo.singles.AccountingSettings!
      .writeOffAccount as string | null | undefined;

    if (!writeOffAccount) {
      throw new NotFoundError(
        t`Write Off Account not set.
          Please set Write Off Account in General Settings`,
        false
      );
    }

    const exists = await this.fyo.db.exists(
      ModelNameEnum.Account,
      writeOffAccount
    );

    if (exists) {
      return;
    }

    throw new NotFoundError(
      t`Write Off Account ${writeOffAccount} does not exist.
          Please set Write Off Account in General Settings`,
      false
    );
  }

  async validateReferencesAreSet() {
    const type = (await this.paymentMethodDoc()).type;

    if (type !== 'Bank') {
      return;
    }

    if (!this.clearanceDate) {
      throw new ValidationError(t`Clearance Date not set.`);
    }

    if (!this.referenceId) {
      throw new ValidationError(t`Reference Id not set.`);
    }
  }

  /** `amount` rounded half away from zero to the company currency's minor unit. */
  roundToCompanyMinorUnit(amount: Money): Money {
    const currency = this.fyo.singles.SystemSettings?.currency;
    const decimals = getCurrencyMinorUnit(currency)?.decimals;
    return decimals === undefined
      ? amount
      : roundHalfAwayFromZero(amount, decimals);
  }

  /**
   * Issue 191: what paying `refDoc` in full moves, per (payment account,
   * tax account): the tax the invoice posted on that account, its rows as
   * its posting credits them (in the company currency), not the template's
   * items summed and rounded again. The two differ when a row was adjusted:
   * a stated VAT and its foreign basis, a completed return's remainder, or
   * a Vietnam company's one row per rate, each rounded (8% and 10% on one
   * account). Pacioli (tools #8) had moved the items' sum, rounded once
   * (upstream: unrounded), so a cent or a dong could stay on the account.
   *
   * An account whose items go to more than one place (some to a payment
   * account and some staying, or to two payment accounts) has its posted
   * tax split in proportion to its items' amounts, rounded; when all of it
   * moves, the last part takes the rest, so the parts are what was posted.
   */
  async heldTaxMoves(refDoc: Invoice): Promise<HeldTaxMove[]> {
    return await heldTaxMovesOf(this.fyo, refDoc);
  }

  async getTaxSummary() {
    // Issue 229: one row per invoice, payment account and tax account,
    // naming its invoice, so the invoice's last settlement can take exactly
    // what is left (models/baseModels/Invoice/heldTax.ts).
    const taxes = new Map<
      string,
      {
        account: string;
        from_account: string;
        rate: number;
        amount: Money;
        heldTaxOfType: string;
        heldTaxOf: string;
      }
    >();

    for (const childDoc of this.for ?? []) {
      const referenceName = childDoc.referenceName;
      const referenceType = childDoc.referenceType;

      const refDoc = (await this.fyo.doc.getDoc(
        childDoc.referenceType!,
        childDoc.referenceName
      )) as Invoice;

      if (referenceName && referenceType && !refDoc) {
        throw new ValidationError(
          t`${referenceType} of type ${
            this.fyo.schemaMap?.[referenceType]?.label ?? referenceType
          } does not exist`
        );
      }

      if (!refDoc) {
        continue;
      }

      // Issue 191: what the invoice's paid tax moves, per payment account
      // and tax account: the tax it posted (heldTaxMoves), not its items
      // summed again. Pacioli (core-task r7, verifier-2 r8 P3): this
      // payment's part of it, cumulatively over every settlement of the
      // invoice, payments and journal entries alike (issue 229), so they
      // add up to its tax exactly. The formula is not re-run once the
      // payment is stored as submitted: see `formulas.taxes`.
      const parts = await heldTaxParts(
        this.fyo,
        refDoc,
        await this.heldTaxMoves(refDoc),
        (childDoc.amount as Money) ?? this.fyo.pesa(0),
        { schemaName: this.schemaName, name: this.name }
      );

      for (const part of parts) {
        const key = [
          refDoc.schemaName,
          refDoc.name,
          part.payment_account,
          part.account,
        ].join('\u0000');
        const row = taxes.get(key) ?? {
          account: part.payment_account,
          from_account: part.account,
          rate: part.rate,
          amount: this.fyo.pesa(0),
          heldTaxOfType: refDoc.schemaName,
          heldTaxOf: refDoc.name!,
        };
        row.amount = row.amount.add(part.amount);
        taxes.set(key, row);
      }
    }

    return [...taxes.values()]
      .filter((tax) => !tax.amount.isZero())
      .map((tax, idx) => ({ ...tax, idx }));
  }

  async buildPosting() {
    /**
     * account        : From Account
     * paymentAccount : To Account
     *
     * if Receive
     * -        account : Debtors, etc
     * - paymentAccount : Cash, Bank, etc
     *
     * if Pay
     * -        account : Cash, Bank, etc
     * - paymentAccount : Creditors, etc
     */
    await this.validateWriteOffAccount();
    const posting: LedgerPosting = new LedgerPosting(this, this.fyo);

    const paymentAccount = this.paymentAccount as string;
    const account = this.account as string;
    const amount = this.amount as Money;

    // Issue 420: the bank by what it moved, the party by what is settled, and
    // the rounding difference to the round-off account.
    const roundOff = this.roundOff ?? this.fyo.pesa(0);
    const settled = amount.sub(roundOff);
    const cash = roundOff.isZero()
      ? 'paymentAccount'
      : await writeOffCashSide(this.fyo, {
          account,
          paymentAccount,
          paymentType: this.paymentType,
        });
    await posting.debit(
      paymentAccount,
      cash === 'paymentAccount' ? amount : settled
    );
    await posting.credit(account, cash === 'account' ? amount : settled);
    if (!roundOff.isZero()) await posting.makeRoundOffEntry();

    // Pacioli (core-task r7, verifier-2 r8 P4): the transfer's direction
    // comes from the document, with the signed amount (a note's tax is
    // negative), not from paymentType: a refund of a credit note is a Pay
    // payment and must undo a receipt's transfer, not repeat it. A sales
    // document moves its tax from the tax account to the payment account
    // (Dr from_account, Cr account); a purchase document the other way.
    // Amounts go on the side their sign gives, never as negatives.
    const referenceType =
      this.for?.find((row) => row.referenceType)?.referenceType ??
      this.referenceType;
    const sales = referenceType === ModelNameEnum.SalesInvoice;
    for (const tax of this.taxes ?? []) {
      const amount = tax.amount!;
      if (amount.isZero()) {
        continue;
      }
      const forward = amount.isPositive() === sales;
      const magnitude = amount.abs();
      if (forward) {
        await posting.debit(tax.from_account!, magnitude);
        await posting.credit(tax.account!, magnitude);
      } else {
        await posting.credit(tax.from_account!, magnitude);
        await posting.debit(tax.account!, magnitude);
      }
    }

    await this.applyWriteOffPosting(posting);
    return posting;
  }

  async applyWriteOffPosting(posting: LedgerPosting) {
    const writeoff = this.writeoff as Money;
    if (writeoff.isZero()) {
      return posting;
    }

    const account = this.account as string;
    const paymentAccount = this.paymentAccount as string;
    const writeOffAccount = this.fyo.singles.AccountingSettings!
      .writeOffAccount as string;

    // Pacioli (Spike 05 / WP1.2): the write-off comes off the cash side
    // (./writeOff.ts); the party's account keeps the full amount. Issue 263:
    // off the cash row itself, so cash moves once, by what moved.
    const cash = await writeOffCashSide(this.fyo, {
      account,
      paymentAccount,
      paymentType: this.paymentType,
    });
    if (cash === 'paymentAccount') {
      await posting.takeOff('debit', paymentAccount, writeoff);
      await posting.debit(writeOffAccount, writeoff);
    } else {
      await posting.takeOff('credit', account, writeoff);
      await posting.credit(writeOffAccount, writeoff);
    }
  }

  async validateReferences() {
    const forReferences = this.for ?? [];
    if (forReferences.length === 0) {
      return;
    }

    for (const row of forReferences) {
      this.validateReferenceType(row);
    }

    await this.validateReferenceOutstanding();
  }

  validateReferenceType(row: PaymentFor) {
    const referenceType = row.referenceType;
    if (
      ![ModelNameEnum.SalesInvoice, ModelNameEnum.PurchaseInvoice].includes(
        referenceType!
      )
    ) {
      throw new ValidationError(t`Please select a valid reference type.`);
    }
  }

  async validateReferenceOutstanding() {
    let outstandingAmount = this.fyo.pesa(0);
    for (const row of this.for ?? []) {
      const referenceDoc = (await this.fyo.doc.getDoc(
        row.referenceType as string,
        row.referenceName as string
      )) as Invoice;

      outstandingAmount = outstandingAmount.add(
        referenceDoc.outstandingAmount?.abs() ?? 0
      );
    }

    const amount = this.amount as Money;

    if (amount.gt(0) && amount.sub(this._rounding()).lte(outstandingAmount)) {
      return;
    }

    let message = this.fyo.t`Payment amount: ${this.fyo.format(
      this.amount!,
      'Currency'
    )} should be less than Outstanding amount: ${this.fyo.format(
      outstandingAmount,
      'Currency'
    )}.`;

    if (amount.lte(0)) {
      const amt = this.fyo.format(this.amount!, 'Currency');
      message = this.fyo.t`Payment amount: ${amt} should be greater than 0.`;
    }

    throw new ValidationError(message);
  }

  async afterSubmit() {
    await super.afterSubmit();
    await this.updateReferenceDocOutstanding();
    await this.updatePartyOutstanding();
    if (this.roundOff && !this.roundOff.isZero())
      await needVersion(this.fyo, WHOLE_CENT_NEED);
  }

  async updateReferenceDocOutstanding() {
    for (const row of this.for ?? []) {
      const referenceDoc = await this.fyo.doc.getDoc(
        row.referenceType!,
        row.referenceName
      );

      const previousOutstandingAmount = referenceDoc.outstandingAmount as Money;
      const isReturnInvoice = (referenceDoc as Invoice).isReturn;

      let outstandingAmount: Money;

      if (isReturnInvoice) {
        // Pacioli (Spike 03 / WP1.1): a return's outstanding amount is <= 0
        // (owed to the party); a refund moves it toward 0. Upstream dropped
        // the sign, so a partial refund turned it positive.
        const paymentAmount = row.amount!.abs();
        const previous = previousOutstandingAmount.abs();

        outstandingAmount = previous.sub(paymentAmount).neg();
      } else {
        outstandingAmount = previousOutstandingAmount.sub(row.amount!);
      }
      await referenceDoc.setAndSync({ outstandingAmount });
    }
  }

  async beforeSync(): Promise<void> {
    await super.beforeSync();
    // Pacioli (Spike 05 / WP1.3): the partial-payment rule is for a new
    // payment, not for cancelling a posted one.
    if (this.submitted) {
      return;
    }
    // Pacioli (#21, lead r12; verifier-2 r39 note 1): a till session's
    // payment is judged at its session's batch request (tillPaymentProblems,
    // with draft returns applied as posting applies them, and split tender
    // judged together) and again at posting (the gate). This rule compares
    // with the referenced document's stored outstanding, which for a draft
    // return is the draft formula's, so it refused correcting a refund to
    // what the return will owe.
    if (this.tillSession) {
      return;
    }

    for (const row of this.for ?? []) {
      if (!this.fyo.singles.AccountingSettings?.enablePartialPayment) {
        const amount = (this.writeoff as Money).isZero()
          ? (this.amount as Money).sub(this._rounding())
          : (this.amountPaid as Money);

        const totalAmount = this.totalAmount as Money;
        if (amount.lt(totalAmount)) {
          if (this.writeoff?.isZero()) {
            this.amount = totalAmount;
            row.amountPaid = this.fyo.pesa(0);
            throw new ValidationError(
              this.fyo.t`Enable Partial payment to pay partial amount`
            );
          }
        }
      }
    }
  }

  // Issue 317: not a refund that a journal entry ties to its note.
  async beforeCancel() {
    await super.beforeCancel();
    await assertRefundNotTied(this);
  }

  async afterCancel() {
    await super.afterCancel();
    await this.revertOutstandingAmount();
  }

  async revertOutstandingAmount() {
    await this._revertReferenceOutstanding();
    await this.updatePartyOutstanding();
  }

  async _revertReferenceOutstanding() {
    for (const ref of this.for ?? []) {
      const refDoc = await this.fyo.doc.getDoc(
        ref.referenceType!,
        ref.referenceName
      );
      const isReturnInvoice = (refDoc as Invoice).isReturn;
      // Pacioli (Spike 03 / WP1.1): cancelling a refund moves a return's
      // outstanding amount back away from 0 (see updateReferenceDocOutstanding).
      const outstandingAmount = isReturnInvoice
        ? (refDoc.outstandingAmount as Money).abs().add(ref.amount!.abs()).neg()
        : (refDoc.outstandingAmount as Money).add(ref.amount!);
      await refDoc.setAndSync({ outstandingAmount });
    }
  }

  async updatePartyOutstanding() {
    const partyDoc = (await this.fyo.doc.getDoc(
      ModelNameEnum.Party,
      this.party
    )) as Party;
    await partyDoc.updateOutstandingAmount();
  }

  static defaults: DefaultMap = {
    numberSeries: (doc) => getNumberSeries(doc.schemaName, doc.fyo),
    date: (doc) => companyTodayDate(doc.fyo),
  };

  async getTotalTax() {
    const taxArr = await this.getTaxSummary();

    return taxArr
      .map(({ amount }) => amount)
      .reduce((a, b) => a.add(b), this.fyo.pesa(0));
  }

  /**
   * Issue 271: which way the money goes, by the first of these that says:
   *
   * 1. the invoices it settles: a sale is received and a purchase paid, and
   *    the refund of a return goes the other way;
   * 2. its two accounts: into cash or the bank is received, out of it paid
   *    (what it posts, buildPosting);
   * 3. the party's role, when it has only one;
   * 4. the type given. With none, nothing is guessed: it's a required field.
   *
   * Upstream asked the party's role first, so a purchase from a party that is
   * both a customer and a supplier was "Receive", and so was a refund paid to
   * a customer. A posted payment keeps the type it was signed with.
   */
  async getDirection(): Promise<PaymentType | undefined> {
    if (!this.party || (this.submitted && (await isStoredAsSubmitted(this)))) {
      return undefined;
    }

    const byInvoices = await this._directionOfInvoices();
    if (byInvoices) {
      return byInvoices;
    }

    const cash = await cashSideOfAccounts(this.fyo, {
      account: this.account as string | undefined,
      paymentAccount: this.paymentAccount as string | undefined,
    });
    if (cash) {
      return cash === 'paymentAccount'
        ? PaymentTypeEnum.Receive
        : PaymentTypeEnum.Pay;
    }

    const party = (await this.loadAndGetLink('party')) as Party | null;
    if (party?.role === PartyRoleEnum.Supplier) {
      return PaymentTypeEnum.Pay;
    }
    if (party?.role === PartyRoleEnum.Customer) {
      return PaymentTypeEnum.Receive;
    }
    return undefined;
  }

  /** The direction its invoices give; null with none, or when they differ. */
  async _directionOfInvoices(): Promise<PaymentType | null> {
    const directions = new Set<PaymentType>();
    for (const { referenceType, referenceName } of this.for ?? []) {
      if (!referenceType || !referenceName) {
        continue;
      }
      const invoice = (await this.fyo.doc.getDoc(
        referenceType,
        referenceName
      )) as Invoice;
      directions.add(
        invoice.isSales === invoice.isReturn
          ? PaymentTypeEnum.Pay
          : PaymentTypeEnum.Receive
      );
    }
    return directions.size === 1 ? [...directions][0] : null;
  }

  async _getAccountsMap(): Promise<AccountTypeMap> {
    if (this._accountsMap) {
      return this._accountsMap;
    }

    const accounts = (await this.fyo.db.getAll(ModelNameEnum.Account, {
      fields: ['name', 'accountType'],
      filters: {
        accountType: [
          'in',
          [
            AccountTypeEnum.Bank,
            AccountTypeEnum.Cash,
            AccountTypeEnum.Payable,
            AccountTypeEnum.Receivable,
          ],
        ],
        // Pacioli (lead r9 item 1): a default is never a group. Frappe
        // Books took the first account of the type, so a cash payment
        // defaulted to the group "Cash In Hand" (Vietnam: 111), which
        // nothing may post into now.
        isGroup: false,
      },
    })) as { name: string; accountType: AccountTypeEnum }[];

    return (this._accountsMap = accounts.reduce((acc, ac) => {
      acc[ac.accountType] ??= [];
      acc[ac.accountType]!.push(ac.name);
      return acc;
    }, {} as AccountTypeMap));
  }

  async _getReferenceAccount() {
    const account = await this._getAccountFromParty();
    if (!account) {
      return await this._getAccountFromFor();
    }

    return account;
  }

  async _getAccountFromParty() {
    const party = (await this.loadAndGetLink('party')) as Party | null;
    if (!party || party.role === 'Both') {
      return null;
    }

    return party.defaultAccount ?? null;
  }

  async _getAccountFromFor() {
    const reference = this?.for?.[0];
    if (!reference) {
      return null;
    }

    const refDoc = (await reference.loadAndGetLink(
      'referenceName'
    )) as Invoice | null;

    if (
      refDoc &&
      refDoc.schema.name === ModelNameEnum.SalesInvoice &&
      refDoc.isReturned
    ) {
      const accountsMap = await this._getAccountsMap();
      return accountsMap[AccountTypeEnum.Cash]?.[0];
    }

    return refDoc?.account ?? null;
  }

  formulas: FormulaMap = {
    account: {
      formula: async () => {
        const accountsMap = await this._getAccountsMap();
        if (this.paymentType === 'Receive') {
          return (
            (await this._getReferenceAccount()) ??
            accountsMap[AccountTypeEnum.Receivable]?.[0] ??
            null
          );
        }

        const paymentMethodDoc = await this.paymentMethodDoc();

        if (paymentMethodDoc.type === 'Cash') {
          return accountsMap[AccountTypeEnum.Cash]?.[0] ?? null;
        }

        return accountsMap[AccountTypeEnum.Bank]?.[0] ?? null;
      },
      dependsOn: ['paymentMethod', 'paymentType', 'party'],
    },
    paymentAccount: {
      formula: async () => {
        const accountsMap = await this._getAccountsMap();
        if (this.paymentType === 'Pay') {
          return (
            (await this._getReferenceAccount()) ??
            accountsMap[AccountTypeEnum.Payable]?.[0] ??
            null
          );
        }

        const paymentMethodDoc = await this.paymentMethodDoc();

        if (paymentMethodDoc.account) {
          return paymentMethodDoc.get('account');
        }

        if (paymentMethodDoc.type === 'Cash') {
          return accountsMap[AccountTypeEnum.Cash]?.[0] ?? null;
        }

        return accountsMap[AccountTypeEnum.Bank]?.[0] ?? null;
      },
      dependsOn: ['paymentMethod', 'paymentType', 'party'],
    },
    paymentType: {
      formula: async () => await this.getDirection(),
    },
    amount: {
      formula: () => this.getSum('for', 'amount', false),
      dependsOn: ['for'],
    },
    amountPaid: {
      formula: () => this.amount!.sub(this.writeoff!),
      dependsOn: ['amount', 'writeoff', 'for'],
    },
    roundOff: {
      formula: async () =>
        (await isStoredAsSubmitted(this)) ? undefined : this._rounding(),
      dependsOn: ['amount', 'for'],
    },
    // Pacioli (#21, lead r13 item 2): the change given at the till, never
    // stored or posted.
    cashChange: {
      formula: () => {
        const tendered = this.cashTendered as Money | undefined;
        if (!tendered || tendered.isZero() || !this.amount) {
          return undefined;
        }
        return tendered.sub(this.amount);
      },
      dependsOn: ['cashTendered', 'amount'],
    },
    referenceType: {
      formula: () => {
        return this.referenceType || undefined;
      },
      dependsOn: ['for'],
    },
    // Pacioli (core-task r7): a posted payment keeps the transfer it posted.
    // The share it moves depends on the invoice's outstanding amount before
    // it, which its own posting changes; re-running the formula on a later
    // sync (a cancel) would recompute it from the wrong figure.
    taxes: {
      formula: async () =>
        (await isStoredAsSubmitted(this))
          ? undefined
          : await this.getTaxSummary(),
    },
  };

  validations: ValidationMap = {
    amount: async (value: DocValue) => {
      if ((value as Money).isNegative()) {
        throw new ValidationError(
          this.fyo.t`Payment amount cannot be less than zero.`
        );
      }

      if (((this.for ?? []) as Doc[]).length === 0) {
        return;
      }

      // Pacioli (Spike 05 / WP1.3, Spike 03 risk 2): the bound below is for
      // a new payment. A posted one is already counted in the invoice's
      // current outstanding, so on cancel it would be refused whenever it
      // is larger than what is left (e.g. every full payment). Its amount
      // cannot change once submitted.
      if (this.submitted) {
        return;
      }

      if (!this.totalAmount) {
        this.totalAmount = this.fyo.pesa(0);
        const open: Money[] = [];
        for (const row of this.for ?? []) {
          const referenceDoc = (await this.fyo.doc.getDoc(
            row.referenceType as string,
            row.referenceName as string
          )) as Invoice;

          open.push(referenceDoc.outstandingAmount?.abs() ?? this.fyo.pesa(0));
          this.totalAmount = (this.totalAmount as Money).add(
            open[open.length - 1]
          );
        }
        // Issue 420: the bank may move the whole amount above it.
        this.mostAmount = mostThatPays(this.fyo, open);
      }

      if ((value as Money).gt(this.mostAmount ?? (this.totalAmount as Money))) {
        this.amount = this.initialAmount;
        throw new ValidationError(
          this.fyo.t`Payment amount cannot exceed ${this.fyo.format(
            this.totalAmount,
            'Currency'
          )}.`
        );
      } else if ((value as Money).isZero()) {
        throw new ValidationError(
          this.fyo.t`Payment amount cannot be ${this.fyo.format(
            value as Money,
            'Currency'
          )}.`
        );
      }
    },
  };

  hidden: HiddenMap = {
    roundOff: () => this.roundOff?.isZero() ?? true,
    amountPaid: () => this.writeoff?.isZero() ?? true,
    attachment: () =>
      !(this.attachment || !(this.isSubmitted || this.isCancelled)),
    for: () => !!((this.isSubmitted || this.isCancelled) && !this.for?.length),
    taxes: () => !this.taxes?.length,
  };

  static filters: FiltersMap = {
    party: (doc: Doc) => {
      const paymentType = (doc as Payment).paymentType;
      if (paymentType === 'Pay') {
        return { role: ['in', ['Supplier', 'Both']] } as QueryFilter;
      }

      if (paymentType === 'Receive') {
        return { role: ['in', ['Customer', 'Both']] } as QueryFilter;
      }

      return {};
    },
    numberSeries: () => {
      return { referenceType: 'Payment' };
    },
    account: (doc: Doc) => {
      const paymentType = doc.paymentType as PaymentType;
      const paymentMethod = doc.paymentMethod as PaymentMethod;

      if (paymentType === 'Receive') {
        return { accountType: 'Receivable', isGroup: false };
      }

      if (paymentMethod.name === 'Cash') {
        return { accountType: 'Cash', isGroup: false };
      } else {
        return { accountType: ['in', ['Bank', 'Cash']], isGroup: false };
      }
    },
    paymentAccount: (doc: Doc) => {
      const paymentType = doc.paymentType as PaymentType;
      const paymentMethod = doc.paymentMethod as PaymentMethod;

      if (paymentType === 'Pay') {
        return { accountType: 'Payable', isGroup: false };
      }

      if (paymentMethod.name === 'Cash') {
        return { accountType: 'Cash', isGroup: false };
      } else {
        return { accountType: ['in', ['Bank', 'Cash']], isGroup: false };
      }
    },
  };

  static getActions(fyo: Fyo): Action[] {
    return [getLedgerLinkAction(fyo)];
  }

  static getListViewSettings(): ListViewSettings {
    return {
      columns: ['name', getDocStatusListColumn(), 'party', 'date', 'amount'],
    };
  }
}
