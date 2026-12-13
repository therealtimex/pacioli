# Synthetic signed approvals before InvoiceNow stored fields

`us.books.db` and `vn.books.db` were generated before implementation in the in2a worktree at base `bb61d560683bc87027081094e99d02d161958679`, with Node 24.22.2. The generator creates a new synthetic company, one customer, one service, one draft and a genuine human-kind signed approval through `request_approval` and `decideApproval`. It does not post the draft. All names, figures and the fixture approver token are synthetic and public.

The JSON files contain the original canonical posting content and its SHA-256. `testInvoiceNowLegacyApprovals120.spec.ts` copies each file, upgrades it, compares the complete canonical bytes and original hash, verifies the signed decision, then posts through the real approval gate. It does not project away any new fields to make the hashes match.

To regenerate, copy `generate.ts` into a checkout/archive of that base, provide dependencies built for Node 24.22.2, and run `IS_TEST=true ./scripts/runner.sh <generator>` there. The generator refuses to overwrite existing fixture files. Do not regenerate against current code and describe the resulting approvals as pre-change fixtures.
