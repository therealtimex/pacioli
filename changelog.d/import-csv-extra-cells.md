### Fixed

- Bank and document imports now stop if a CSV row has extra data beyond the header, including statements read with a bank layout (Refs #141). An unquoted amount such as 2,345.67 splits into two cells and used to book a credit of 2. The message gives the line and cell counts so you can quote amounts such as "1,234.50" and import again.
