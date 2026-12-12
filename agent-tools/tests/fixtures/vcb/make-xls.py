#!/usr/bin/env python3
"""
Writes the synthetic Excel 97-2003 (.xls, BIFF8) statements used by
testXls.spec.ts, and their .xlsx twins. All data is made up (shared rule 9).

    python3 agent-tools/tests/fixtures/vcb/make-xls.py

- vcb-digibiz-synthetic.xls: vcb-digibiz-synthetic.csv as a workbook, as
  VCB DigiBiz exports it (text cells, the row number as a number). Its
  Workbook stream is under 4096 bytes, so it is stored in the mini stream.
- vcb-digibiz-long-synthetic.xls / .xlsx: a longer statement, so that the
  shared strings run over CONTINUE records, with row numbers as NUMBER, RK
  and MULRK cells and one date-formatted number.
- vcb-digibiz-eur-synthetic.xls: vcb-digibiz-eur-synthetic.csv, a EUR
  account's statement (Spike 05 / WP2.3, testBankForeign.spec.ts).

Standard library only for the .xls (a small compound-file and BIFF8
writer); the .xlsx needs openpyxl. If xlrd is installed, each .xls is read
back with it and compared cell by cell.
"""
import csv
import datetime
import os
import struct

HERE = os.path.dirname(os.path.abspath(__file__))

# --------------------------------------------------------------- BIFF8


def rec(op, data=b''):
    return struct.pack('<HH', op, len(data)) + data


def xl_string(s, length_bytes=2):
    """XLUnicodeString: length, flags, characters (compressed if Latin-1)."""
    try:
        body, flags = s.encode('latin-1'), 0
    except UnicodeEncodeError:
        body, flags = s.encode('utf-16-le'), 1
    head = struct.pack('<H' if length_bytes == 2 else '<B', len(s))
    return head + bytes([flags]) + body


def sst_records(strings, limit=8224):
    """SST and CONTINUE records. A string whose characters run past a record
    goes on in the next one, which starts with a flags byte again."""
    records, cur = [], bytearray(struct.pack('<II', len(strings), len(strings)))
    for s in strings:
        try:
            s.encode('latin-1')
            wide = False
        except UnicodeEncodeError:
            wide = True
        width = 2 if wide else 1
        header = struct.pack('<HB', len(s), 1 if wide else 0)
        if len(cur) + len(header) + width > limit:
            records.append(bytes(cur))
            cur = bytearray()
        cur += header
        i = 0
        while i < len(s):
            room = (limit - len(cur)) // width
            if room <= 0:
                records.append(bytes(cur))
                cur = bytearray([1 if wide else 0])
                continue
            part = s[i : i + room]
            cur += part.encode('utf-16-le' if wide else 'latin-1')
            i += len(part)
    records.append(bytes(cur))
    return rec(0x00FC, records[0]) + b''.join(rec(0x003C, r) for r in records[1:])


def rk_int(n):
    return (n << 2) | 2


def biff8(rows, date_cells=(), rk_rows=(), mulrk_row=None):
    """rows: list of lists of str | int | None. Ints are numbers (NUMBER, or
    RK / MULRK on the rows given); date_cells: {(r, c): date}."""
    strings, index = [], {}
    for row in rows:
        for v in row:
            if isinstance(v, str) and v and v not in index:
                index[v] = len(strings)
                strings.append(v)

    g = bytearray()
    g += rec(0x0809, struct.pack('<HHHHII', 0x0600, 0x0005, 0x0DBB, 0x07CC, 0, 6))
    g += rec(0x0042, struct.pack('<H', 1200))  # CODEPAGE: UTF-16
    g += rec(0x0022, struct.pack('<H', 0))  # DATEMODE: 1900
    font = struct.pack('<HHHHHBBBB', 200, 0, 0x7FFF, 400, 0, 0, 0, 0, 0) + xl_string('Arial', 1)
    for _ in range(4):
        g += rec(0x0031, font)
    g += rec(0x041E, struct.pack('<H', 164) + xl_string('dd/mm/yyyy'))

    def xf(fmt, style):
        typ = 0xFFF5 if style else 0x0001
        return rec(0x00E0, struct.pack('<HHHHHHIIH', 0, fmt, typ, 0x0020, 0, 0, 0, 0, 0x20C0))

    for _ in range(15):
        g += xf(0, True)
    g += xf(0, False)  # 15: default cell
    g += xf(164, False)  # 16: a date
    g += rec(0x0293, struct.pack('<HBB', 0x8000, 0, 0xFF))  # STYLE Normal
    boundsheet_at = len(g)
    g += rec(0x0085, struct.pack('<IBB', 0, 0, 0) + xl_string('Sheet1', 1))
    g += sst_records(strings)
    g += rec(0x000A)

    s = bytearray()
    s += rec(0x0809, struct.pack('<HHHHII', 0x0600, 0x0010, 0x0DBB, 0x07CC, 0, 6))
    width = max(len(r) for r in rows)
    s += rec(0x0200, struct.pack('<IIHHH', 0, len(rows), 0, width, 0))
    for r, row in enumerate(rows):
        if r == mulrk_row:
            nums = [(c, v) for c, v in enumerate(row) if isinstance(v, int)]
            first = nums[0][0]
            body = struct.pack('<HH', r, first)
            for c, v in nums:
                body += struct.pack('<HI', 15, rk_int(v))
            s += rec(0x00BD, body + struct.pack('<H', nums[-1][0]))
            row = [None if isinstance(v, int) else v for v in row]
        for c, v in enumerate(row):
            if (r, c) in date_cells:
                serial = (date_cells[(r, c)] - datetime.date(1899, 12, 30)).days
                s += rec(0x0203, struct.pack('<HHHd', r, c, 16, float(serial)))
            elif isinstance(v, int):
                if r in rk_rows:
                    s += rec(0x027E, struct.pack('<HHHI', r, c, 15, rk_int(v)))
                else:
                    s += rec(0x0203, struct.pack('<HHHd', r, c, 15, float(v)))
            elif v:
                s += rec(0x00FD, struct.pack('<HHHI', r, c, 15, index[v]))
            elif v == '':
                s += rec(0x0201, struct.pack('<HHH', r, c, 15))
    s += rec(0x000A)

    struct.pack_into('<I', g, boundsheet_at + 4, len(g))
    return bytes(g + s)


# --------------------------------------------------------------- compound file

SECTOR, MINI, CUTOFF = 512, 64, 4096
FREE, END, FATSECT = 0xFFFFFFFF, 0xFFFFFFFE, 0xFFFFFFFD


def dir_entry(name, kind, start, size, child=FREE):
    raw = name.encode('utf-16-le') + b'\0\0'
    return (
        raw.ljust(64, b'\0')
        + struct.pack('<HBBIII', len(raw), kind, 1, FREE, FREE, child)
        + b'\0' * 16
        + struct.pack('<I', 0)
        + b'\0' * 16
        + struct.pack('<IIi', start, size, 0)
    )


def compound(stream, name='Workbook'):
    """A version-3 compound file holding one stream (and the root)."""
    sectors, fat = [], []

    def add_chain(data, unit=SECTOR):
        start = len(sectors)
        n = max(1, -(-len(data) // unit))
        for i in range(n):
            sectors.append(data[i * unit : (i + 1) * unit].ljust(unit, b'\0'))
            fat.append(start + i + 1 if i < n - 1 else END)
        return start

    if len(stream) < CUTOFF:
        n_mini = -(-len(stream) // MINI)
        mini_data = stream.ljust(n_mini * MINI, b'\0')
        minifat = [i + 1 for i in range(n_mini - 1)] + [END]
        root_start = add_chain(mini_data)
        root_size = len(mini_data)
        minifat_start = add_chain(b''.join(struct.pack('<I', x) for x in minifat).ljust(SECTOR, b'\xff'))
        n_minifat = 1
        stream_start = 0
    else:
        stream_start = add_chain(stream)
        root_start, root_size, minifat_start, n_minifat = END, 0, END, 0
    entries = dir_entry('Root Entry', 5, root_start, root_size, child=1) + dir_entry(
        name, 2, stream_start, len(stream)
    )
    entries = entries.ljust(SECTOR, b'\0')
    for i in range(2, 4):  # unused directory entries
        entries = entries[: i * 128] + b'\0' * 64 + struct.pack('<HBBIII', 0, 0, 0, FREE, FREE, FREE) + entries[i * 128 + 80 :]
    dir_start = add_chain(entries)
    # FAT sectors at the end, marked FATSECT.
    n_fat = 1
    while (len(fat) + n_fat) > n_fat * (SECTOR // 4):
        n_fat += 1
    fat_start = len(fat)
    fat += [FATSECT] * n_fat
    fat_bytes = b''.join(struct.pack('<I', x) for x in fat).ljust(n_fat * SECTOR, b'\xff')
    for i in range(n_fat):
        sectors.append(fat_bytes[i * SECTOR : (i + 1) * SECTOR])
    difat = [fat_start + i for i in range(n_fat)] + [FREE] * (109 - n_fat)
    header = (
        bytes.fromhex('D0CF11E0A1B11AE1')
        + b'\0' * 16
        + struct.pack('<HHHHH', 0x3E, 3, 0xFFFE, 9, 6)
        + b'\0' * 6
        + struct.pack('<IIIIIIIII', 0, n_fat, dir_start, 0, CUTOFF, minifat_start, n_minifat, END, 0)
        + b''.join(struct.pack('<I', x) for x in difat)
    )
    assert len(header) == 512
    return header + b''.join(sectors)


# --------------------------------------------------------------- fixtures


def as_cells(rows):
    """CSV cells: the row number (first column, digits) as a number."""
    out = []
    for row in rows:
        cells = list(row)
        if cells and cells[0].isdigit():
            cells[0] = int(cells[0])
        out.append(cells)
    return out


def long_statement():
    rows = [
        ['', '', '', 'SAO KÊ TÀI KHOẢN\nSTATEMENT OF ACCOUNT', '', '', ''],
        [''] * 7,
        ['Chủ tài khoản/ Account name:', '', 'CTY TNHH MAU THU', '', 'Ngày thực hiện/ Date:', 'DATE', ''],
        ['Số tài khoản/ Account number:', '', '0011223344557', '', 'Kênh giao dịch/ Trans.Channel:', 'VCB DigiBiz', ''],
        ['Loại tiền/ Currency:', '', 'VND', '', '', '', ''],
        ['Từ/ From:', '', '01/08/2026', '', 'Đến/ To:', '31/08/2026', ''],
    ]
    balance = 50000003
    lines, debit_total, credit_total = [], 0, 0
    for i in range(1, 181):
        day = 1 + (i * 30) // 181
        amount = 100003 + i * 7919
        doc = f'{5213 + i % 7} - {1029380000 + i * 13}'
        date = f'{day:02d}/08/2026'
        if i % 3:
            balance -= amount
            debit_total += amount
            lines.append([i, f'{date} / {doc}', date, f'{amount:,}', '', f'{balance:,}', f'CK den NCC so {i} thanh toan hoa don {1000 + i} (mau)'])
        else:
            balance += amount
            credit_total += amount
            lines.append([i, f'{date} / {doc}', date, '', f'{amount:,}', f'{balance:,}', f'KH so {i} chuyen tien hop dong {2000 + i} (mau)'])
    rows.append(['Số dư đầu kỳ/ Opening balance:', '', '50,000,003 VND', '', '', '', ''])
    rows.append([''] * 7)
    rows.append(['STT\nNo.', 'Ngày GD/\nTNX Date/ Số CT/ Doc No', 'Ngày hiệu lực2/\nEffective date', 'Số tiền ghi nợ/\nDebit', 'Số tiền ghi có/\nCredit', 'Số dư/\nBalance', 'Nội dung chi tiết/\nTransactions in detail'])
    header_rows = len(rows)
    rows += lines
    rows.append([''] * 7)
    rows.append(['Tổng số/ Total:', '', '', f'{debit_total:,}', f'{credit_total:,}', '', ''])
    rows.append(['Số dư cuối kỳ/ Closing balance:', '', f'{balance:,} VND', '', '', '', ''])
    rows.append(['Ghi chú/ Note: sao kê mẫu', '', '', '', '', '', ''])
    return rows, header_rows


def write_xlsx(rows, path, date_cells):
    import openpyxl

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'Sheet1'
    for r, row in enumerate(rows):
        for c, v in enumerate(row):
            if (r, c) in date_cells:
                cell = ws.cell(row=r + 1, column=c + 1, value=date_cells[(r, c)])
                cell.number_format = 'dd/mm/yyyy'
            elif v not in (None, ''):
                ws.cell(row=r + 1, column=c + 1, value=v)
    wb.save(path)


def write_sparse_xlsx(source, target):
    """Same short statement, with row 13 explicit and rows 16–17 implicit."""
    import re
    import zipfile

    with zipfile.ZipFile(source) as src, zipfile.ZipFile(target, 'w') as out:
        for part in src.infolist():
            data = src.read(part)
            if part.filename == 'xl/worksheets/sheet1.xml':
                data = data.replace(b'<row r="14">', b'<row r="13"/><row r="14">')
                # Row 16 has no cell references either. Keep its blank debit cell.
                data = data.replace(b'<c r="E16"', b'<c/><c r="E16"')
                data = re.sub(rb' r="[A-Z]*16"', b'', data)
                data = data.replace(b'<row r="17">', b'<row>')
            out.writestr(part, data)


def check_with_xlrd(path, rows, date_cells):
    try:
        import xlrd
    except ImportError:
        return 'xlrd not installed, not checked'
    sh = xlrd.open_workbook(path).sheet_by_index(0)
    for r, row in enumerate(rows):
        for c, v in enumerate(row):
            got = sh.cell_value(r, c) if r < sh.nrows and c < sh.ncols else ''
            if (r, c) in date_cells:
                want = float((date_cells[(r, c)] - datetime.date(1899, 12, 30)).days)
            elif isinstance(v, int):
                want = float(v)
            else:
                want = v or ''
            assert got == want, (path, r, c, got, want)
    return 'xlrd reads it back cell for cell'


def main():
    with open(os.path.join(HERE, 'vcb-digibiz-synthetic.csv'), encoding='utf-8') as f:
        short = as_cells(list(csv.reader(f)))
    path = os.path.join(HERE, 'vcb-digibiz-synthetic.xls')
    data = compound(biff8(short))
    open(path, 'wb').write(data)
    print(path, len(data), 'bytes;', check_with_xlrd(path, short, {}))

    rows, first = long_statement()
    dates = {(2, 5): datetime.date(2026, 9, 2)}
    rows[2][5] = None
    path = os.path.join(HERE, 'vcb-digibiz-long-synthetic.xls')
    data = compound(biff8(rows, dates, rk_rows=range(first, first + 60), mulrk_row=first + 60))
    open(path, 'wb').write(data)
    print(path, len(data), 'bytes;', check_with_xlrd(path, rows, dates))
    with open(os.path.join(HERE, 'vcb-digibiz-eur-synthetic.csv'), encoding='utf-8') as f:
        eur = as_cells(list(csv.reader(f)))
    path = os.path.join(HERE, 'vcb-digibiz-eur-synthetic.xls')
    data = compound(biff8(eur))
    open(path, 'wb').write(data)
    print(path, len(data), 'bytes;', check_with_xlrd(path, eur, {}))
    write_xlsx(rows, os.path.join(HERE, 'vcb-digibiz-long-synthetic.xlsx'), dates)
    short_path = os.path.join(HERE, 'vcb-digibiz-synthetic.xlsx')
    write_xlsx(short, short_path, {})
    write_sparse_xlsx(short_path, os.path.join(HERE, 'vcb-digibiz-sparse-synthetic.xlsx'))


if __name__ == '__main__':
    main()
