### Fixed

- **Vietnam: splitting a supplier invoice across bills now requires the printed total** (#425). A second bill could make Pacioli show twice what you owed. Your agent can still enter the first bill without giving the invoice total. To add another bill for that invoice, or to increase any draft while another bill for that invoice exists, the agent must give the total printed on the invoice. Pacioli refuses the change if the bills together would exceed that amount by more than rounding can explain. Existing bills stay unchanged.
