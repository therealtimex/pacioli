### Fixed

- **The VAT return counts sales on your own tax templates** (Vietnam; Refs #289). A sale on a template you made yourself is now on the line for its rate when the template has one row, at 10%, 8% or 5%, on account 33311. Before, it was on no line. At 0%, with two rows, at another rate, or at 8% on a day that rate didn't apply, the return still leaves it out, names it and asks. The page VAT lists shows such a sale at its rate, with your template's name under it.
