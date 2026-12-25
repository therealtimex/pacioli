### Fixed

- **An approval held by a rule on payments says what it counted** (Refs #385). On a journal entry that moves money on a bank or cash account, the rule's box showed `rules.request.counted.moneyOut` where it should say what the rule counted. It now says "Counted: what it takes from the bank and cash accounts", or what it brings into them, with the amount, in English, Vietnamese and Polish. On the rules page, "What the rules don't do" no longer says that an older Pacioli doesn't know the rules: one too old for them doesn't open the company.
