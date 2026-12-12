### Fixed

- CSV imports now stop if text follows a closing quote, so an amount such as `"10"0` cannot turn into 100. Check the quotes or missing delimiter on the reported line. Khi nhập CSV, nếu có ký tự thừa sau dấu ngoặc kép đóng, hệ thống sẽ dừng nhập. Hãy kiểm tra dấu ngoặc kép hoặc dấu phân cách trên dòng báo lỗi.
