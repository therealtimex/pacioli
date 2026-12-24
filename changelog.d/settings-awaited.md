### Fixed

- **Settings are saved only once they are written.** A save that adds a setting for the first time answered before the write was done, and an error in that write stopped Pacioli instead of being shown. In very rare cases (about one new company in three million) two settings also got the same internal name, which is such an error; their names are longer now.
