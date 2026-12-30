# Invoice discounts and payment write-offs: where they come from

Two kinds of document have been handled by Pacioli for a while, but until issue 245 nothing in Pacioli could make them:

- **A sales invoice with a discount off the whole invoice** (`discountAmount` or `discountPercent`). Issue 181 reads them: printed invoices, credit notes against them, and the tax on what is left.
- **A payment with part of it written off** (`writeoff`, posted to the company's write-off account). Issue 220 reads them for a US nonprofit's donors: the donor letter for that gift waits until the owner says whether the write-off was a fee or a forgiven amount.

## Where they come from

1. **From issue 245 on, the agent tools make them:**

   - `create_draft_sales_invoice` and `update_draft_invoice` take `discountAmount` or `discountPercent`. The discount is before tax: it comes off the lines, and tax is worked out on what is left.
   - `create_draft_payment` takes `writeoff`, part of `amount`.
   - `update_accounting_settings` sets the `writeOffAccount`.

   The owner's New invoice page has the same discount, by "Add discount" (issue 253): on a sale in every country, on a supplier's bill without goods in Vietnam. It sends what the tools take, and the same refusals apply.

   See `agent-tools/README.md` for each tool, and `agent-tools/JOURNAL_RECIPES.md` §9a for writing off what is owed when no money moves.

2. **Before that, from files made in Frappe Books.** Its invoice and payment forms had both fields, so books brought over from it can hold them. This includes discounts after tax (`discountAfterTax`).
3. **From the core's repairs of older documents** (issue 181's legacy notes). They are read as they are, never re-made.

## What the tools don't make yet

- **A discount after tax.** Refused (`DISCOUNT_AFTER_TAX_NOT_HERE`). Such invoices from older files are read, printed and credited (#133), except those that Frappe Books left without tax: from June 2025 it worked out none once "Apply Discount After Tax" was ticked, also without a discount.
- **A discount on a supplier's bill outside Vietnam** (`DISCOUNT_SALES_ONLY`), or on a foreign contractor's bill (`DISCOUNT_CONTRACTOR_BILL`). In Vietnam a bill takes one before tax (issue 253). A bill with goods takes it only when it was made from their goods receipt (`DISCOUNT_NEEDS_RECEIPT`), not from an order or typed in. A bill made from a goods receipt with an item at several prices takes none for only a part of the receipt at first in, first out, nor in another currency (`DISCOUNT_PAST_RECEIPT`).
- **A write-off on these payments:**
  - a payment drafted as a journal entry (a foreign-currency invoice, a VND account on other books, a foreign contractor's tax voucher): `WRITE_OFF_NOT_HERE`;
  - a payment drafted from a bank line;
  - a payment across several invoices.
- **Saying what a write-off was when it is entered.** That is still done afterwards, on the Donors page.
