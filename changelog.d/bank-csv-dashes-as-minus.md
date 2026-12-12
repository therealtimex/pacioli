### Fixed

- **Bank CSV imports read a dash before an amount as a minus.** A withdrawal written with an en dash, em dash or fullwidth minus (`–42`, `—42`, `－42`), as some spreadsheets write it, was refused; it now imports as money out. A dash alone in a money-in or money-out column is an empty cell, as `-` is.
