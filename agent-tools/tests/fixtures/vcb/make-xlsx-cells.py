"""Regenerate the synthetic cell-type fixture using the existing workbook styles."""
from pathlib import Path
from zipfile import ZipFile

here = Path(__file__).parent
sheet = b'''<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetData>
  <row r="1">
    <c r="A1" t="d"><v>2026-08-31</v></c>
    <c r="B1" t="d" s="1"><v>2026-09-01T00:00:00</v></c>
    <c r="C1" t="d"><v>2026-09-02T18:45:06</v></c>
  </row>
  <row r="2">
    <c r="A2"><f>1+2</f><v></v></c>
    <c r="B2" s="1"><f>TODAY()</f><v></v></c>
    <c r="C2"><v>  </v></c>
    <c r="D2"><f>3-3</f><v>0</v></c>
    <c r="E2"><f>6*7</f><v>42</v></c>
    <c r="F2"><f>7*8</f></c>
    <c r="G2"><f>7*9</f><v/></c>
    <c r="H2" t="str"><v>done</v></c>
  </row>
</sheetData></worksheet>'''

with ZipFile(here / 'vcb-digibiz-long-synthetic.xlsx') as source, \
        ZipFile(here / 'cells-synthetic.xlsx', 'w') as target:
    for part in source.infolist():
        is_sheet = part.filename == 'xl/worksheets/sheet1.xml'
        target.writestr(part, sheet if is_sheet else source.read(part))
