### Fixed

- Imports that use a CSV mapping (import_csv, and bank statements imported with a mapping) now stop if a row has extra data beyond the header. The message gives the line and cell counts so you can quote amounts such as "1,234.50" and import again. Statements read with a bank layout aren't checked yet: quote amounts that contain commas.
