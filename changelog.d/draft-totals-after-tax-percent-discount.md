### Fixed

- **A draft with a percentage discount shows the right totals when it is first saved** (Refs #145). A percentage off a line after tax, or a percentage off the whole invoice (before or after tax), was left out of the draft's net total, tax and grand total until the draft was saved again, so its print, preview, list figures and outstanding amount were too high. Posted invoices were already right and are unchanged.
