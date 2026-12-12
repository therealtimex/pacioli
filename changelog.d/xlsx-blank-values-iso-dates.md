### Fixed

- **Excel imports keep blank cells empty and read ISO dates.** A formula without a saved result could turn into zero or a date in 1899. Dates stored as ISO text in Excel date cells now appear as dates in the CSV.
