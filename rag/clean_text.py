"""Cleaning rules for Khmer textbook OCR output.

Everything here is deliberately conservative: we remove noise that cannot carry meaning
(running headers, page numbers, OCR confetti) and repair a small set of *systematic*
Khmer OCR confusions. We never rewrite content words.
"""
import re
import unicodedata

KHMER = r"\u1780-\u17ff\u19e0-\u19ff"
ZWSP = "\u200b"

# --- systematic Tesseract (khm) confusions ------------------------------------------
# KHMER SIGN CAMNUC PJAAH (៖) is only ever a colon-like mark after a heading; the model
# frequently emits it where the source has KHMER SIGN REAHMUK (ះ) inside a word, e.g.
#   ដោ៖ស្រាយ -> ដោះស្រាយ ,  នោ៖ -> នោះ ,  ដូចនេ៖ -> ដូចនេះ .
# Rule: ៖ immediately followed by a Khmer letter is a REAHMUK; otherwise keep it.
RE_CAMNUC = re.compile(r"(?<=[" + KHMER + r"])៖(?=[" + KHMER + r"])")

# Tesseract sometimes emits the same Khmer sign twice (ឧទាហរណ៍៍, លំហាត់់).
RE_DOUBLE_SIGN = re.compile(r"([\u17cb-\u17d3\u17dd])\1+")

# In these books the riel sign (៛) usually OCRs as ៖ right after an amount.
RE_RIEL = re.compile("(?<=[0-9\u17e0-\u17e9])៖")

# A block needs this share of letters/digits to be kept (drops ruled-table confetti).
MIN_ALNUM_RATIO = 0.45

# Common whole-word confusions seen consistently across these scans.
WORD_FIXES = {
    "ដោ៖ស្រាយ": "ដោះស្រាយ",
    "តៃម្ល": "តម្លៃ",
    "តម្លេ": "តម្លៃ",
    "តម្ញៃ": "តម្លៃ",
    "ចម្ចាយ": "ចម្លើយ",
    "ចម្វាយ": "ចម្លើយ",
    "ចម្លាយ": "ចម្លើយ",
    "ចំន្គួន": "ចំនួន",
    "ចំនុន": "ចំនួន",
    "លំហាត់គរ្នូ": "លំហាត់អនុវត្ត",
    "មេវៀន": "មេរៀន",
    "ឧទាហរណ": "ឧទាហរណ៍",
    "នេ៖": "នេះ",
    "នោ៖": "នោះ",
    "ដួចនេ៖": "ដូចនេះ",
    "សៀវភៅនេ៖": "សៀវភៅនេះ",
    "ដោ៖": "ដោះ",
}

SENTENCE_END = tuple("។.!?:;」")
BULLET_START = re.compile(r"^\s*(?:[-–—•+*·»]|\(?\d{1,2}[.)]|[ក-អ][.)]|\([ក-អ]\))\s+")
NUMBER_ONLY = re.compile(r"^[\d\u17e0-\u17e9\s.,:;–—-]+$")


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFC", text)
    text = text.replace(ZWSP, " ")
    text = text.replace("\ufeff", "").replace("\xad", "")
    text = RE_CAMNUC.sub("ះ", text)
    text = RE_DOUBLE_SIGN.sub(r"\1", text)
    text = RE_RIEL.sub("៛", text)
    text = re.sub(r"(?<=\d) ៛", "៛", text)
    text = re.sub(r"[ \t]+", " ", text)
    return text.strip()


def khmer_run_mean(text: str) -> float:
    """Mean length of unbroken Khmer clusters. Garbled OCR leaves isolated single letters."""
    runs = [len(m) for m in re.findall(r"[ក-៿]+", text)]
    return sum(runs) / len(runs) if runs else 0.0


def alnum_ratio(text: str) -> float:
    if not text:
        return 0.0
    ok = sum(1 for c in text if c.isalnum() or "\u1780" <= c <= "\u17ff")
    return ok / len(text)


def khmer_ratio(text: str) -> float:
    if not text:
        return 0.0
    n = sum(1 for c in text if "\u1780" <= c <= "\u17ff")
    return n / len(text)


def is_noise(line: dict, page_h: int, seen_headers: set) -> bool:
    """line = {'t': text, 'c': conf, 'b': [x0,y0,x1,y1]}"""
    t = line["t"].strip()
    c = line.get("c", 0)
    if not t:
        return True
    # OCR confetti: very low confidence AND almost no Khmer content
    if c < 45 and khmer_ratio(t) < 0.25 and len(t) <= 12 and not re.search(r"\d", t):
        return True
    # isolated punctuation / single latin letter left over from table rules
    if len(t) <= 2 and not t.isdigit() and khmer_ratio(t) == 0:
        return True
    # page numbers in the top/bottom 8% of the page
    y0, y1 = line["b"][1], line["b"][3]
    if NUMBER_ONLY.match(t) and (y1 < page_h * 0.09 or y0 > page_h * 0.91):
        return True
    if t in seen_headers:
        return True
    return False


def fix_words(text: str) -> str:
    for bad, good in WORD_FIXES.items():
        text = text.replace(bad, good)
    return text


def join_lines(texts) -> str:
    """Join OCR lines into a paragraph without breaking Khmer clusters."""
    out = ""
    for t in texts:
        t = t.strip()
        if not t:
            continue
        if not out:
            out = t
        elif out.endswith(SENTENCE_END) or BULLET_START.match(t) or t.startswith("("):
            out += " " + t
        elif khmer_ratio(t) > 0.3:
            out += "" if out.endswith("-") else " " + t
        else:
            out += " " + t
    return re.sub(r"\s+", " ", out).replace(" -", "-").strip()


def clean_pages(raw_pages):
    """raw_pages: list of OCR page records -> list of {page, blocks:[{text,conf,y}]}"""
    from collections import Counter

    # running headers/footers: identical short lines on many pages
    cnt = Counter()
    for pg in raw_pages:
        for l in pg["lines"]:
            t = normalize(l["t"])
            if 3 <= len(t) <= 40 and khmer_ratio(t) < 0.9:
                cnt[t] += 1
    n_pages = max(1, len(raw_pages))
    headers = {t for t, c in cnt.items() if c >= max(8, n_pages * 0.25)}

    cleaned = []
    for pg in raw_pages:
        page_h = pg["h"]
        keep = [l for l in pg["lines"] if not is_noise({**l, "t": normalize(l["t"])}, page_h, headers)]
        # group into blocks by vertical proximity
        blocks, cur, prev_bottom = [], [], None
        for l in keep:
            y0, y1 = l["b"][1], l["b"][3]
            h = max(1, y1 - y0)
            if prev_bottom is not None and (y0 - prev_bottom) > 0.85 * h:
                if cur:
                    blocks.append(cur)
                cur = []
            cur.append(l)
            prev_bottom = y1
        if cur:
            blocks.append(cur)

        out_blocks = []
        for b in blocks:
            txt = join_lines([normalize(l["t"]) for l in b])
            txt = fix_words(txt)
            if len(txt) < 2 or alnum_ratio(txt) < MIN_ALNUM_RATIO:
                continue
            conf = sum(l.get("c", 0) for l in b) / len(b)
            # confetti guard: low confidence AND chopped-up Khmer -> not real text
            if conf < 42 and khmer_run_mean(txt) < 4.5:
                continue
            out_blocks.append({
                "text": txt,
                "conf": round(conf, 1),
                "y": b[0]["b"][1],
                "x": b[0]["b"][0],
            })
        cleaned.append({"page": pg["p"], "blocks": out_blocks, "conf": pg["conf"]})
    return cleaned
