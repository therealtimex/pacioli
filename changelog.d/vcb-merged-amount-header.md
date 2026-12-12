### Fixed

- **Bank statements with a two-row amount heading keep both withdrawals and deposits.** When the amount heading spanned debit and credit columns, the VCB importer could treat a withdrawal as a deposit and skip the actual deposit.
