### Fixed

- **Approving many entries in another currency is much faster** (Refs #378). In a made-up company, 100 journal entries paying out from a bank account in euros with 10,000 earlier entries took 26 seconds to ask approval for, 34 seconds to approve and 15 seconds to post; now they take 3, 5 and 4 seconds. The amounts are the same as before, to the last digit.
