### Fixed

- **Vietnam: the documents of one receipt give the same books in whatever order you enter them,** unless one is dated before a bill or debit note that you entered earlier (#326), or after a bill but before goods it already counted (#333) (Refs #312, #323, #324). It is about a supplier's bill with VAT you can't deduct. Entered in another order, the bill, its debit note, the goods you send back and a sale could leave a wrong amount on the cost of sales, the stock or goods received not yet invoiced (3389).
  - **A debit note for goods still in your stock** no longer changes what they are worth there. They keep their value until they go back to the supplier, and 3389 shows the same amount until then. A sale in between now goes out at the right cost.
  - **A bill or a debit note entered after the goods went back** counts them as gone, whatever its date.
  - **Goods a customer sends back** come back with the VAT their bill added, also when the bill was entered after the sale, or a debit note between the sale and the customer's return.
  - **At the year end:** if goods you sent back in January are on a December bill, their VAT is on 3389 at 31 December, not in stock. Profit is the same.
  - **A debit note for goods you keep and then sell:** 3389 holds their value, with the VAT, until the supplier bills them again. If the supplier won't, ask your accountant.
  - **What is posted stays as it is.** If you entered such documents in another order before this version, see [issue 323](https://github.com/therealtimex/pacioli/issues/323) for what to look at, and ask your accountant.
  - **A debit note that waits for your approval** and would post something else now is refused: your agent asks for your approval again.
  - **To cancel a sale entered before a debit note** for the same goods, Pacioli now says what to cancel first: the goods you sent back (or their draft), then the debit note. It said that it found no steps.
  - **Still wrong:** a sale, or goods you send back, dated before a bill or debit note that you entered earlier (#326). Enter the documents of one receipt in the order of their dates, and the goods you send back right after their debit note.
  - **Refused since this version:** goods you send back on a day before their bill's day, entered after the bill and its debit note, when none are left in stock. Date the return on the bill's day or later.
