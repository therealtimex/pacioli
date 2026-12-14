### Fixed

- Bank and document imports now stop if a CSV row has extra data beyond the header, including Vietcombank statements read with the vcb layout (Refs #141). PayPal, Venmo and Eventbrite exports are checked too, and more strictly: one cell more than the header stops the import, even an empty one, because these exports end their rows in empty columns. An unquoted amount such as 2,345.67 splits into two cells and used to book a credit of 2. The message gives the line and cell counts so you can quote amounts such as "1,234.50" and import again.
