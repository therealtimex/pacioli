### Changed

- **Vietnam: an approval now covers the VAT invoice's series and number** (Refs #340). When a bill or a sales invoice has them, the owner sees both on the approval page and approves them with the rest. If either is set, changed or removed afterwards, the approval no longer counts and has to be asked for again. Until now they could change after the approval without the owner being told, except on a sale Pacioli issues the e-invoice for. Everything without a series or number stays approved, and posted invoices don't change. The code printed on an invoice with a series or number is a new one when it is printed again, and a batch that was interrupted before the update may say that such an invoice was posted elsewhere. **Once, after this update, ask again for:**
  - open approvals, single or in a batch, of drafts that have a series or number;
  - open approvals to cancel a posted invoice that has them.
