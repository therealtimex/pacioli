### Fixed

- Drafting a journal entry and opening its approval no longer get very slow in large books where most documents use the same few accounts. You notice it from about 10,000 documents: with 30,000 on the same two accounts, a draft took 6.6 seconds in our test and now takes 0.3; with 100,000 it takes about 2.4. The warnings on a draft are the same as before (#237).
