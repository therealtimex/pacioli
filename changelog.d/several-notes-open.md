### Fixed

- **Some company files never finished opening, or hung when a credit note was read:** Pacioli kept loading and used more and more memory. This could happen where an invoice had a discount before tax and what was left of it was given back with a second or later credit or debit note: in files from Frappe Books, and in files with such notes from Pacioli v0.4.21 or older. It started with v0.4.26. These files open now, and the notes can be read. If yours was one of them, update; there is nothing else to do. No total changes (Refs #192, #133).
