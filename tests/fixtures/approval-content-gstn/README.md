# Synthetic signed Singapore approvals before task gstn

`sg.books.db` was generated before implementation in the task-gstn worktree at base `dd2b627904d89afc33a33a93356ccbffbfacba5a`, with Node 24.22.2. The generator creates a new synthetic Singapore company (GST registered), one customer with a GST registration number and a UEN, one item, and two sales with genuine human-kind signed approvals through `request_approval` and `decideApproval`:

- `posted` (SINV-1001): an SRCA-S sale, approved and posted through the real approval gate. Its signed content has no customer GST number.
- `draft` (SINV-1002): an SR sale, approved and not posted.

All names, figures and the fixture approver token are synthetic and public.

`sg.json` holds each document's original canonical posting content and its SHA-256. `agent-tools/tests/testInvoiceNowGstApprovals120.spec.ts` copies the database, upgrades it, and checks that the posted document's content is byte-identical and its approval still verifies, and that the approved draft goes stale once (its snapshot gains the GST number, as the lead accepted for gstn).

To regenerate, copy `generate.ts` into a checkout of that base and run `IS_TEST=true ./scripts/runner.sh <generator>` there. The generator refuses to overwrite existing fixture files. Do not regenerate against current code and describe the result as pre-change fixtures.
