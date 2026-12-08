"""Project configuration for the Khmer math textbook RAG pipeline."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BOOK_DIR = ROOT / "Book"
WORK = ROOT / "work"
OCR_DIR = WORK / "ocr"
DATA_DIR = ROOT / "data" / "rag"
TESSDATA = WORK / "tessdata"

# book_id -> source file, grade, edition label
BOOKS = {
    "km-math-7":         dict(file="math-book-7.pdf",         grade=7,  edition="standard"),
    "km-math-8":         dict(file="math-book-8.pdf",         grade=8,  edition="standard"),
    "km-math-9":         dict(file="math-book-9.pdf",         grade=9,  edition="standard"),
    "km-math-10":        dict(file="math-book-10.pdf",        grade=10, edition="standard"),
    "km-math-11-basic":  dict(file="math-book-11-normal.pdf", grade=11, edition="basic"),
    "km-math-11-advanced": dict(file="math-book-11-high.pdf", grade=11, edition="advanced"),
    "km-math-12":        dict(file="math-book-12.pdf",        grade=12, edition="standard"),
}

OCR_DPI = 300
OCR_LANG = "khm"   # khm-only is 4x faster and keeps more Khmer text + digits than khm+eng
