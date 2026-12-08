"""OCR one page range of a PDF into structured lines (Khmer + Latin digits/math).

Usage:  python rag/ocr_worker.py <book_id> <pdf_path> <first_page_0based> <last_exclusive> <out.jsonl>
"""
import json
import sys
import time
from pathlib import Path

import pymupdf
import tesserocr
from PIL import Image, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parent))
from config import TESSDATA, OCR_DPI, OCR_LANG


def preprocess(img: Image.Image) -> Image.Image:
    """Grayscale + autocontrast. No binarisation: Khmer diacritics survive better."""
    img = img.convert("L")
    hist = img.histogram()
    dark = sum(hist[:100])
    light = sum(hist[155:])
    if light > 0 and dark > light * 3:          # inverted / very dark page
        img = ImageOps.invert(img)
    return ImageOps.autocontrast(img, cutoff=1)


def ocr_pdf(path: str, first: int, last: int, api, dpi: int = OCR_DPI):
    doc = pymupdf.open(path)
    last = min(last, doc.page_count)
    pages = []
    for pno in range(first, last):
        t0 = time.time()
        page = doc[pno]
        pix = page.get_pixmap(dpi=dpi, colorspace=pymupdf.csGRAY)
        img = preprocess(Image.frombytes("L", (pix.width, pix.height), pix.samples))
        api.SetVariable("user_defined_dpi", str(dpi))
        api.SetImage(img)
        api.Recognize()

        lines = []
        it = api.GetIterator()
        if it:
            for r in tesserocr.iterate_level(it, tesserocr.RIL.TEXTLINE):
                txt = (r.GetUTF8Text(tesserocr.RIL.TEXTLINE) or "").strip()
                if not txt:
                    continue
                try:
                    conf = float(r.Confidence(tesserocr.RIL.TEXTLINE))
                except Exception:
                    conf = -1.0
                try:
                    bb = list(r.BoundingBox(tesserocr.RIL.TEXTLINE))
                except Exception:
                    bb = [0, 0, 0, 0]
                lines.append({"t": txt, "c": round(conf, 1), "b": bb})
        pages.append({
            "p": pno + 1,
            "w": pix.width,
            "h": pix.height,
            "dpi": dpi,
            "conf": round(api.MeanTextConf(), 1),
            "lines": lines,
            "secs": round(time.time() - t0, 2),
        })
    doc.close()
    return pages


def main():
    book_id, pdf, first, last, outfile = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
    api = tesserocr.PyTessBaseAPI(path=str(TESSDATA), lang=OCR_LANG,
                                  oem=tesserocr.OEM.LSTM_ONLY, psm=tesserocr.PSM.AUTO)
    api.SetVariable("tessedit_parallelize", "0")   # one thread per process: faster overall
    pages = ocr_pdf(pdf, first, last, api)
    api.End()
    Path(outfile).parent.mkdir(parents=True, exist_ok=True)
    with open(outfile, "w", encoding="utf-8") as f:
        for p in pages:
            f.write(json.dumps(p, ensure_ascii=False) + "\n")
    print(f"{book_id}: {len(pages)} pages -> {outfile}", flush=True)


if __name__ == "__main__":
    main()
