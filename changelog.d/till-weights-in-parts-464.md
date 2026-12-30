### Fixed

- **The till: goods sold by weight can come back in parts, whatever they weigh** (Refs #464, #456). After a part had come back, the page could show a rest such as "0.19999999999999998" and refuse every quantity, also when the item was on one line. It happened when the subtraction leaves such a number: 0.3 less 0.1 kg, 0.8 less 0.1, 1.1 less 0.4, and about half of all weights with one or two decimals. The notes of v0.4.89 and v0.4.90 said that this works again; for these weights it didn't.
