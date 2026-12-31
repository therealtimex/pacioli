### Fixed

- **Partly billed orders now count units still to be invoiced** (#472). You ordered 10 units, were billed for 7 and agreed to take 2 fewer. With none received, 8 were still due. After you changed the draft goods receipt to 8, the approval page could ask you to lower it again to 6. The same could happen on a shipment. The page now counts the units still to be invoiced and takes account of order reductions after the credit or debit note. If you reduced the order after invoicing but before the note, check whether the reduction covered the same units. Count each reduction only once.
