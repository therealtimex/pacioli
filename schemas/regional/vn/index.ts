import { SchemaStub } from '../../types';
import AccountingSettings from './AccountingSettings.json';
import AnnualFiling from './AnnualFiling.json';
import CitReturnChoice from './CitReturnChoice.json';
import CooperativeAgreement from './CooperativeAgreement.json';
import CooperativeMark from './CooperativeMark.json';
import CooperativeRevenueChoice from './CooperativeRevenueChoice.json';
import CooperativeYearStatement from './CooperativeYearStatement.json';
import CustomsBooking from './CustomsBooking.json';
import CustomsDeclaration from './CustomsDeclaration.json';
import CustomsDeclarationLine from './CustomsDeclarationLine.json';
import CustomsSlip from './CustomsSlip.json';
import FctReturnChoice from './FctReturnChoice.json';
import FixedAsset from './FixedAsset.json';
import HouseholdOwnerAnswer from './HouseholdOwnerAnswer.json';
import Invoice from './Invoice.json';
import JournalEntry from './JournalEntry.json';
import JournalEntryAccount from './JournalEntryAccount.json';
import Party from './Party.json';
import PurchasePaymentAnswer from './PurchasePaymentAnswer.json';
import PurchaseInvoiceItem from './PurchaseInvoiceItem.json';
import SalesInvoice from './SalesInvoice.json';
import SalesInvoiceItem from './SalesInvoiceItem.json';
import VatMethod from './VatMethod.json';
import VatReturnFiling from './VatReturnFiling.json';
import VndRate from './VndRate.json';
import VndStatementRate from './VndStatementRate.json';
import TaxFilingChoice from './TaxFilingChoice.json';

/**
 * Pacioli (Spike 04): e-invoice references (ký hiệu, số, ngày hóa đơn).
 * #114: the company's tax code and its e-invoice settings (off until
 * einvoiceFrom is set).
 * #114 round 2: a sales invoice's e-invoice snapshot, signed by its approval
 * (models/einvoice/einvoiceBlock.ts).
 * #111 P2: a party's related-party relationship (Decree 255/2026 Art. 5(2)).
 * #111 P5 (core2 r185): a profit remittance's year and notice date on a
 * journal entry, and the year's filings (AnnualFiling, a whole schema only
 * a Vietnamese company has).
 * #113 C3: a cooperative's indivisible assets and where they came from.
 * #128 (task v128): a document's VND rate (VndRate), for the Vietnamese
 * returns of a company keeping its books in another currency.
 * #130 (task set2): the CIT return's choices the owner saved on the CIT
 * page (CitReturnChoice, append-only; the latest per choice and year).
 * #128 (task fc1): the foreign contractor choices the owner saved on the VAT
 * return and CIT quarters pages (FctReturnChoice, append-only).
 * #138 (task vn9): whether an entry is a household owner's own money, as the
 * owner or a named approver answered (HouseholdOwnerAnswer, append-only).
 * #111 C (task vn11): the rates a fiscal year's statements in VND are
 * presented at, as the owner saved them (VndStatementRate, append-only; the
 * latest per year, rate and day or account).
 * #235 round 4 (task vn12): the VAT filing frequency the owner saved on the
 * VAT return page (TaxFilingChoice, append-only; the latest is in force).
 * #265 (task co1): what the owner states for a cooperative's year, such as
 * which entry was its distribution (CooperativeYearStatement); what a line
 * was for, on the line of a draft (`cooperativePurpose`) or decided for a
 * posted one (CooperativeMark); and each member's written agreement
 * (CooperativeAgreement).
 * #293 (task dm1): how a purchase bill was paid, or when it was due, as the
 * owner, a named approver or a Delegate answered (PurchasePaymentAnswer,
 * append-only; the latest per bill, or per bill and payment, counts).
 * #403 (task ot1): each VAT return as the owner filed it (VatReturnFiling,
 * append-only; which row counts: agent-tools/vat/filedReturns.ts). An import's
 * customs declaration, the entry that booked its VAT and the slips that paid it
 * (CustomsDeclaration, CustomsBooking, CustomsSlip). They post nothing.
 */
export default [
  Invoice,
  AccountingSettings,
  SalesInvoice,
  SalesInvoiceItem,
  PurchaseInvoiceItem,
  Party,
  JournalEntry,
  JournalEntryAccount,
  AnnualFiling,
  CitReturnChoice,
  CooperativeAgreement,
  CooperativeMark,
  VatMethod,
  CooperativeRevenueChoice,
  CooperativeYearStatement,
  FctReturnChoice,
  HouseholdOwnerAnswer,
  PurchasePaymentAnswer,
  FixedAsset,
  VndRate,
  VndStatementRate,
  TaxFilingChoice,
  VatReturnFiling,
  CustomsDeclaration,
  CustomsDeclarationLine,
  CustomsBooking,
  CustomsSlip,
] as SchemaStub[];
