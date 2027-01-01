### Fixed

- **Pacioli says that an invoice or bill can't be cancelled before it names a payment to cancel** (Refs #495). In a closed partnership year, for a Singapore sale whose InvoiceNow file is prepared, or when one of several payments is in a closed period, Pacioli could tell your agent to cancel a payment first. Only then did it say that the invoice or bill can't be cancelled. It now gives that reason first and asks for no payment to be cancelled. The update doesn’t restore payments already cancelled.
