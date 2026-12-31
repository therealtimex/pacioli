### Fixed

- **Vietnam: a further bill of the same supplier invoice needs the invoice's printed total** (#425). An agent could enter a second bill with the number of an invoice that didn't have those goods, and the invoice was owed twice. Pacioli now refuses a further bill until the agent gives the total printed on the invoice, and refuses more than that. The same goes for a draft that becomes more while another bill has the invoice. The first bill needs no total. Bills already in the books stay as they are.
