### Fixed

- **Month end no longer asks for a correction that is already in the books (#366).** Two receipts are off by the same amount on 3389, and the entry for the second one names only the first one's correction, for example "same as JV-1001". The second receipt's line now shows that entry and asks whether it is the correction. Before, it told you to make another one. Refs #366
