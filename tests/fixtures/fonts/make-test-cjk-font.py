"""
#55: builds PacioliTestCJK.ttf, a tiny TrueType font made here (no third-party
outlines, so no licence to carry): one plain box glyph per character. A
fallback font draws the whole document, so it covers printable ASCII,
Latin-1, general punctuation and the currency signs as well as the CJK
characters the test prints. Used by agent-tools/tests/testPrintModel.spec.ts.

    python3 -m pip install fonttools==4.53.1
    python3 tests/fixtures/fonts/make-test-cjk-font.py
"""
import os

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

CJK = "見本商事"
CHARACTERS = (
    "".join(chr(c) for c in range(0x21, 0x7F))
    + "".join(chr(c) for c in range(0xA1, 0x100))
    + "".join(chr(c) for c in range(0x2010, 0x2028))
    + "".join(chr(c) for c in range(0x20A0, 0x20C0))
    + CJK
)
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "PacioliTestCJK.ttf")


def box(width, inset):
    pen = TTGlyphPen(None)
    pen.moveTo((inset, 0))
    pen.lineTo((inset, 800))
    pen.lineTo((width - inset, 800))
    pen.lineTo((width - inset, 0))
    pen.closePath()
    return pen.glyph()


def empty():
    return TTGlyphPen(None).glyph()


names = [".notdef", "space"] + ["cjk%04x" % ord(c) for c in CHARACTERS]
fb = FontBuilder(1000, isTTF=True)
fb.setupGlyphOrder(names)
cmap = {0x20: "space"}
cmap.update({ord(c): "cjk%04x" % ord(c) for c in CHARACTERS})
fb.setupCharacterMap(cmap)
glyphs = {".notdef": box(500, 50), "space": empty()}
glyphs.update({n: box(1000, 100) for n in names[2:]})
fb.setupGlyf(glyphs)
fb.setupHorizontalMetrics(
    {n: (500 if n in (".notdef", "space") else 1000, 0) for n in names}
)
fb.setupHorizontalHeader(ascent=880, descent=-120)
fb.setupNameTable(
    {
        "familyName": "Pacioli Test CJK",
        "styleName": "Regular",
        "uniqueFontIdentifier": "PacioliTestCJK-Regular",
        "fullName": "Pacioli Test CJK Regular",
        "psName": "PacioliTestCJK-Regular",
        "version": "Version 1.000",
    }
)
fb.setupOS2(sTypoAscender=880, sTypoDescender=-120, usWinAscent=880, usWinDescent=120)
fb.setupPost()
fb.save(OUT)
print(OUT, os.path.getsize(OUT), "bytes")
