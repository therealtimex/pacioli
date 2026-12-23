### Changed

- **A large batch is approved and posted faster** (Refs #303). In our tests, 1,200 documents took 17 seconds to approve and 21 to post, instead of 35 each; 5,000 took about two minutes for each, instead of about seven. Pacioli still reads the whole batch again at each of its documents, and stops when anything in it has changed. It now does the slow part of that check only when a value is not the one it last found in order. Pacioli still answers nothing else while a batch is approved or posted.
