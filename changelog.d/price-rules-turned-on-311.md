### Fixed

- **Turning on price rules no longer stops Pacioli on older sales** (Refs #311). When a sale was saved while price rules were off, and a rule covered one of its items later, Pacioli stopped answering as soon as that sale was saved, sent for approval, posted, paid or cancelled, and had to be restarted. Nothing wrong was written. Such a sale now keeps its price through all of these. A saved draft asks for the rules again only when its lines or coupons change.
