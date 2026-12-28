### Fixed

- **Open amounts from Frappe Books: a settlement that waits is named** (Refs #416). While the entry or payment for the rest of an invoice waited for approval, the page asked its old question again, and the answer could lead to the same money being entered twice. Now it names the draft and asks nothing until it is posted or discarded. Where the page asks only whether an entry on account is for the invoice, the older question and its buttons are under "It isn't for this invoice".
