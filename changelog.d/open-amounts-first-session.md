### Fixed

- **Approved payments right after an update** (Refs #416). With a company file from Frappe Books, updated from v0.4.75 or earlier, an approved payment could post in the first session although it was more than what is open on its invoice. It is now refused at once; Pacioli needs no second start for it.
