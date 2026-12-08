"""Structure detection for Khmer math textbooks (chapters, lessons, sections, block types)."""
import re

KH_DIGITS = str.maketrans("០១២៣៤៥៦៧៨៩", "0123456789")

FRONT_MATTER_PAGES = 12   # pages before the first lesson that count as front matter

RE_CHAPTER = re.compile(r"^\s*ជំពូក\s*([0-9IVXivx០-៩]+)")
RE_LESSON = re.compile(r"^\s*មេរៀន(?:ទី)?\s*([0-9០-៩]+)\s*[:៖.]?")
RE_SECTION = re.compile(r"^\s*(\d{1,2}(?:\.\d{1,2}){1,3})\s*[.:៖]?\s+\S")
RE_SECTION1 = re.compile(r"^\s*(\d{1,2})\.\s+\S")
RE_LABEL = re.compile(r"^\s*(?:[-–—•*·»]\s*)?")

# block-type markers (Khmer), first match wins
TYPE_MARKERS = [
    ("objectives", ["វត្ថុបំណង", "គោលបំណង", "ចំណុចគន្លឹះ"]),
    ("contents",   ["តារាងមាតិកា", "មាតិកា"]),
    ("summary",    ["សេចក្តីសង្ខេប", "សេចក្ដីសង្ខេប", "សង្ខេបមេរៀន", "រំលឹកមេរៀន"]),
    ("example",    ["ឧទាហរណ៍", "ឧទាហរណ"]),
    ("exercise",   ["លំហាត់អនុវត្ត", "លំហាត់", "សកម្មភាព", "អនុវត្ត"]),
    ("answer",     ["ចម្លើយ", "ដំណោះស្រាយ"]),
    ("solution",   ["ដោះស្រាយ"]),
    ("question",   ["សំណួរ", "ចូរគណនា", "គណនា"]),
    ("definition", ["និយមន័យ"]),
    ("theorem",    ["ទ្រឹស្តីបទ", "ទ្រឹស្ដីបទ", "លក្ខណៈ", "ទ្រឹស្តី"]),
    ("note",       ["ចំណាំ", "ចំណាំ៖", "ចំណាំ:"]),
    ("topic",      ["ប្រធានបទ", "បញ្ហា", "ចំណោទ"]),
]


def kh_num(s: str) -> str:
    return s.translate(KH_DIGITS)


def classify_block(text: str) -> str:
    t = text.strip()
    for kind, keys in TYPE_MARKERS:
        for k in keys:
            if t.startswith(k):
                return kind
    return "content"


def heading_level(text: str):
    """Return (level, label) if the block looks like a structural heading."""
    t = text.strip()
    if len(t) > 130:
        return None
    m = RE_CHAPTER.match(t)
    if m:
        return ("chapter", "ជំពូក " + kh_num(m.group(1)))
    m = RE_LESSON.match(t)
    if m:
        return ("lesson", "មេរៀនទី " + kh_num(m.group(1)))
    m = RE_SECTION.match(t) or RE_SECTION1.match(t)
    if m:
        return ("section", kh_num(m.group(1)))
    for kind, keys in TYPE_MARKERS:
        for k in keys:
            if t.startswith(k) and len(t) < 90:
                return ("marker", kind)
    return None


def annotate(blocks):
    """Walk the block stream and attach chapter/lesson/section/type context.

    blocks: iterable of {'page': int, 'text': str, 'conf': float}
    returns list of dicts with added keys.
    """
    chapter = lesson = section = None
    started = False
    out = []
    for b in blocks:
        text = b["text"]
        h = heading_level(text)
        if h:
            level, label = h
            if level == "chapter":
                chapter, lesson, section = label, None, None
                started = True
            elif level == "lesson":
                lesson, section = label, None
                started = True
            elif level == "section":
                section = label
        btype = classify_block(text)
        if btype == "content" and h and h[0] in ("chapter", "lesson", "section"):
            btype = "heading"
        elif btype == "content" and h and h[0] == "marker":
            btype = h[1]
        if not started and btype == "content" and b["page"] <= FRONT_MATTER_PAGES:
            btype = "front_matter"      # title page, credits, preface, table of contents
        out.append({
            **b,
            "chapter": chapter,
            "lesson": lesson,
            "section": section,
            "chunk_type": btype,
            "is_heading": bool(h),
        })
    return out
