### Fixed

- **Importing a general journal (Sổ Nhật ký chung) now names the rows it can't use instead of passing over some of them.** Before, a row with an account but no amount, or one whose date and amount were both unreadable, was skipped without a word. A document date that isn't a real date, such as 31/02/2025, was dropped, so its row could join another voucher. Now each such row is named in the report and left out, and the vouchers that can be read are still drafted.
