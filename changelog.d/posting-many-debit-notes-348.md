### Fixed

- **Vietnam: posting stays quick for a goods receipt with many debit notes** (Refs #348). The more debit notes a receipt had, the longer the next posting on it took: with 20 of them, taking goods back from a customer could take ten seconds and more, and Month end several. Pacioli now reads each of them once. What it posts and shows is the same as before.
