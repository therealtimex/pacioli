### Fixed

- **At the till, a return at a second till of a sale another till is returning too posts the first time** (Refs #222). A till that records a return of a sale while another till holds an earlier return of it, not posted yet, now counts that one, as it posts first. Before, the second till worked out what to give back without it, so its close was always refused as changed, and the return had to be discarded and recorded again.
