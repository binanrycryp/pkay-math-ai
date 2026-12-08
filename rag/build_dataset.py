"""Build the RAG dataset: OCR pages -> cleaned blocks -> structured chunks.

Outputs (data/rag/):
  chunks.jsonl                 all chunks, one JSON object per line
  books/<book_id>.jsonl        per-book chunks
  text/<book_id>.txt           cleaned plain text (for eyeballing / keyword search)
  manifest.json                schema, per-book stats, checksums
"""
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from config import BOOKS, OCR_DIR, DATA_DIR
from clean_text import clean_pages
from structure import annotate
from chunker import chunk_book


def flatten(cleaned):
    blocks = []
    for pg in cleaned:
        for b in pg["blocks"]:
            blocks.append({"page": pg["page"], "text": b["text"], "conf": b["conf"],
                           "y": b["y"], "x": b["x"]})
    blocks.sort(key=lambda b: (b["page"], b["y"], b["x"]))
    return blocks


def build_book(book_id, meta):
    ocr_file = OCR_DIR / f"{book_id}.jsonl"
    if not ocr_file.exists():
        return None
    raw = [json.loads(l) for l in ocr_file.read_text(encoding="utf-8").splitlines() if l.strip()]
    cleaned = clean_pages(raw)
    blocks = annotate(flatten(cleaned))
    book_meta = {"book_id": book_id, "grade": meta["grade"], "edition": meta["edition"],
                 "source_pdf": meta["file"]}
    chunks = chunk_book(book_meta, blocks)

    out_dir = DATA_DIR / "books"
    out_dir.mkdir(parents=True, exist_ok=True)
    with open(out_dir / f"{book_id}.jsonl", "w", encoding="utf-8") as f:
        for c in chunks:
            f.write(json.dumps(c, ensure_ascii=False) + "\n")

    text_dir = DATA_DIR / "text"
    text_dir.mkdir(parents=True, exist_ok=True)
    with open(text_dir / f"{book_id}.txt", "w", encoding="utf-8") as f:
        cur_page = None
        for b in blocks:
            if b["page"] != cur_page:
                f.write(f"\n\n=== [page {b['page']}] ===\n")
                cur_page = b["page"]
            f.write(b["text"] + "\n")

    stats = {
        "book_id": book_id,
        "grade": meta["grade"],
        "edition": meta["edition"],
        "source_pdf": meta["file"],
        "pages_ocr": len(raw),
        "blocks": len(blocks),
        "chunks": len(chunks),
        "chars": sum(c["char_count"] for c in chunks),
        "tokens_estimate": sum(c["token_estimate"] for c in chunks),
        "mean_ocr_conf": round(sum(p["conf"] for p in raw) / max(1, len(raw)), 1),
        "avg_chunk_chars": round(sum(c["char_count"] for c in chunks) / max(1, len(chunks))),
        "types": {},
    }
    for c in chunks:
        stats["types"][c["chunk_type"]] = stats["types"].get(c["chunk_type"], 0) + 1
    return stats, chunks


def main():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    all_stats, total = [], 0
    with open(DATA_DIR / "chunks.jsonl", "w", encoding="utf-8") as fh:
        for book_id, meta in BOOKS.items():
            res = build_book(book_id, meta)
            if not res:
                print(f"skip {book_id}: no OCR output yet")
                continue
            stats, chunks = res
            for c in chunks:
                fh.write(json.dumps(c, ensure_ascii=False) + "\n")
            total += len(chunks)
            all_stats.append(stats)
            print(f"{book_id}: {stats['pages_ocr']}p {stats['blocks']} blocks -> "
                  f"{stats['chunks']} chunks, {stats['chars']} chars, conf {stats['mean_ocr_conf']}")

    manifest = {
        "dataset": "khmer-math-textbooks-rag",
        "version": "1.0.0",
        "created_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "language": "km",
        "script": "Khmer",
        "source": "Book/*.pdf (Khmer-language secondary school mathematics textbooks, grades 7-12)",
        "extraction": {
            "engine": "tesseract 5 (tessdata_best khm, LSTM)",
            "dpi": 300,
            "renderer": "PyMuPDF",
            "note": "PDFs carry broken Khmer font ToUnicode maps, so the text layer is unusable; "
                    "pages are rasterised and OCR'd instead.",
        },
        "chunking": {
            "strategy": "structure-aware, block-preserving",
            "min_chars": 700, "target_chars": 1100, "max_chars": 1600, "overlap_chars": 180,
        },
        "schema": {
            "id": "stable chunk id: <book_id>-<page_start>-<index>",
            "book_id": "km-math-<grade>[-basic|-advanced]",
            "grade": "int 7..12",
            "edition": "standard | basic | advanced",
            "language": "km",
            "page_start/page_end": "1-based page numbers in the source PDF",
            "chapter/lesson/section": "detected Khmer labels, may be null",
            "chunk_type": "content|front_matter|heading|example|exercise|answer|solution|"
                          "definition|theorem|summary|objectives|contents|question|note|topic",
            "char_count": "chars in text",
            "token_estimate": "rough token count (Khmer ~1 token/char)",
            "ocr_conf": "mean tesseract confidence of the source blocks (0-100)",
            "quality": "high (>=60) | medium (50-60) | low (<50), from ocr_conf",
            "text": "cleaned Khmer text",
            "prev_id/next_id": "neighbour chunks for context expansion",
            "checksum": "sha1[:16] of text",
        },
        "totals": {"chunks": total, "books": len(all_stats)},
        "books": all_stats,
    }
    (DATA_DIR / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nTOTAL {total} chunks from {len(all_stats)} books")
    print("files:", [p.name for p in sorted(DATA_DIR.rglob('*')) if p.is_file()])


if __name__ == "__main__":
    main()
