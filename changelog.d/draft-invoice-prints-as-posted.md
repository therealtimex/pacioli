### Fixed

- **A draft invoice or credit note prints what it will post** (Refs #167, #120). A print read a draft as last saved. After discounting was switched off, a draft printed "GST 9% on 200.00 = 16.20" where it posts 18.00. A credit note that completes its invoice after tax printed its whole lines, and GST on them: GST 9% on -200.00 and -214.70 in all, where it posts -163.30 and -178.00. It now prints its figures as posting would work them out; nothing is saved. A till sale or refund still prints as saved: it was paid at those totals.
  - **Not yet:** a credit note completing an invoice after tax whose lines also carry a discount still prints the invoice's whole discount in its Discount row, not what is left of it.
  - **A discount that doesn't post prints no Discount row**: on an invoice posted, or drafted, with discounting off, rather than the field as entered or 0.00.
