### Added

- **Returns at the till of sales paid with loyalty points** (Refs #201). The till took no returns of such sales before. Now it does, except in Singapore.
  - **First the figures.** Pacioli works out what to pay back and how many points the customer gets back, and shows them, for example "Pay back $105.00 (Cash), and give back 5 points". The return is recorded only on those figures. If they changed in the meantime, nothing is recorded, and the new figures are shown to check again.
  - **The receipt** shows the points given back. The session's close counts them, and after posting it checks them against the books: in money on the loyalty account, and in points on the customer's point entries.
  - **Several returns of one sale in one session** each give back what is left, as other till returns do. If an earlier one is discarded, a later one can give back other points even when its money is the same: the session's page, the discard and the close say so, and it is recorded again before the session closes, so its receipt and the customer's points agree.
  - **Two tills, one sale:** while one till session holds a return of the sale that isn't posted yet, another till refuses a return of it, before anything is paid back. Post that session first, then return the rest. A draft credit note at the desk doesn't stop the till; it can't post while the till holds its return.
