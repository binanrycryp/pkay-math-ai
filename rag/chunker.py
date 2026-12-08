"""Structure-aware chunking for RAG.

Chunks never split inside a block (OCR paragraph). A chunk starts at a natural
boundary (heading, new lesson/section, type change such as theory -> exercise) and is
closed once it reaches its character budget. One block of overlap is carried across so
retrieval does not lose the sentence that straddles a boundary.
"""
import hashlib

MIN_CHARS = 700
TARGET_CHARS = 1100
MAX_CHARS = 1600
OVERLAP_CHARS = 180

# chunk_type precedence when a chunk mixes block types
TYPE_PRIORITY = ["exercise", "answer", "solution", "example", "definition", "theorem",
                 "question", "summary", "objectives", "contents", "note", "topic",
                 "heading", "content"]


def tokens_estimate(text: str) -> int:
    """Rough token count. Khmer clusters cost ~1 token, latin ~4 chars/token."""
    khmer = sum(1 for c in text if "\u1780" <= c <= "\u17ff")
    return int(khmer / 1.0 + (len(text) - khmer) / 4.0) + 1


STRUCTURAL = ("content", "heading", "front_matter")


def _quality(conf):
    """Coarse retrieval-quality flag derived from OCR confidence."""
    if conf >= 60:
        return "high"
    if conf >= 50:
        return "medium"
    return "low"


def _dominant_type(blocks):
    """Chunk type: the label the chunk opens with, else the label carrying real weight."""
    opening = next((b for b in blocks if not b.get("_ov")), blocks[0])
    first = opening["chunk_type"]
    if first not in STRUCTURAL:
        return first
    weight = {}
    for b in blocks:
        weight[b["chunk_type"]] = weight.get(b["chunk_type"], 0) + len(b["text"])
    total = sum(weight.values()) or 1
    for t in TYPE_PRIORITY:
        if t in STRUCTURAL:
            continue
        if weight.get(t, 0) / total >= 0.3:
            return t
    if weight.get("front_matter", 0) / total > 0.6:
        return "front_matter"
    if weight.get("heading", 0) / total > 0.7:
        return "heading"
    return "content"


def _make_chunk(book_meta, blocks, idx):
    text = "\n".join(b["text"] for b in blocks if b["text"].strip())
    pages = [b["page"] for b in blocks]
    first_head = next((b for b in blocks if b["is_heading"]), blocks[0])
    return {
        "id": f'{book_meta["book_id"]}-{pages[0]:04d}-{idx:03d}',
        "book_id": book_meta["book_id"],
        "grade": book_meta["grade"],
        "edition": book_meta["edition"],
        "language": "km",
        "page_start": min(pages),
        "page_end": max(pages),
        "chapter": first_head.get("chapter"),
        "lesson": first_head.get("lesson"),
        "section": first_head.get("section"),
        "chunk_type": _dominant_type(blocks),
        "char_count": len(text),
        "token_estimate": tokens_estimate(text),
        "n_blocks": len(blocks),
        "ocr_conf": round(sum(b.get("conf", 0) for b in blocks) / max(1, len(blocks)), 1),
        "quality": _quality(sum(b.get("conf", 0) for b in blocks) / max(1, len(blocks))),
        "text": text,
    }


def chunk_book(book_meta, blocks):
    chunks, buf, idx = [], [], 0
    for b in blocks:
        boundary = False
        if buf:
            n = sum(len(x["text"]) for x in buf)
            if b["is_heading"] and n >= MIN_CHARS:
                boundary = True
            elif b["chunk_type"] != buf[-1]["chunk_type"] and n >= MIN_CHARS and (
                    b["chunk_type"] in ("exercise", "answer", "example", "summary", "objectives", "contents")):
                boundary = True
            elif n >= MAX_CHARS:
                boundary = True
            elif b["page"] != buf[-1]["page"] and n >= TARGET_CHARS:
                boundary = True
        if boundary:
            chunks.append(_make_chunk(book_meta, buf, idx))
            idx += 1
            # carry overlap
            tail, acc = [], 0
            for x in reversed(buf):
                tail.insert(0, {**x, "_ov": True})
                acc += len(x["text"])
                if acc >= OVERLAP_CHARS:
                    break
            buf = tail
        buf.append({**b, "_ov": b.get("_ov", False)})
        # hard safety: close if a single block is huge
        if sum(len(x["text"]) for x in buf) > MAX_CHARS * 1.4:
            chunks.append(_make_chunk(book_meta, buf, idx))
            idx += 1
            buf = []
    if buf:
        chunks.append(_make_chunk(book_meta, buf, idx))
    # link neighbours
    for i, c in enumerate(chunks):
        c["prev_id"] = chunks[i - 1]["id"] if i > 0 else None
        c["next_id"] = chunks[i + 1]["id"] if i + 1 < len(chunks) else None
        c["checksum"] = hashlib.sha1(c["text"].encode("utf-8")).hexdigest()[:16]
    return chunks
