### Fixed

- **Vietnam: Pacioli could ask for the same VAT in [37] twice** (Refs #403). It happened when you took VAT on an import back in [37] of a later return, and then also recorded a supplementary return for the import's own month without that VAT. Now it is named once.
  - **If you entered it twice because of this,** and all these returns are recorded in Pacioli, it now names the second [37] and the amount, and asks your accountant about [38].
  - **If the supplementary return had more tax to pay as well,** the VAT was paid twice, and Pacioli now says so.
  - **What a later return has put right** is no longer named every month in two sentences that cancel each other out. This was so for bills and sales too.
