## What this changes

<!-- One or two lines, and the issue: "Refs #NN" or "Closes #NN". -->

## Checklist

- [ ] **Synthetic data only:** no real company, party, amount, token or `.books.db` anywhere in this change (`.github/CONTRIBUTING.md`, "The one rule").
- [ ] **Tests:** `yarn test` passes; new behaviour has a test.

**If this changes the approval UI (`ui/`)**, from `docs/design.md` (Review checklist):

- [ ] **Gallery:** a new component lands with its gallery entry (`ui/gallery/entries/`), its states and its sample data, in this change.
- [ ] **States:** default, loading, empty, error and long content.
- [ ] **Dark and light,** at 1920, 1280, 1024 (sidebar open), 560 and 390 px: nothing overflows sideways.
- [ ] **Keyboard only:** every control reachable; focus lands where the next step is.
- [ ] **The gate:** deciding still needs the approver token entered by a person; what the page shows is the stored snapshot.
