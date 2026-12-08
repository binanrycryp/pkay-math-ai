"""Sanity checks for the built RAG dataset."""
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from config import DATA_DIR

REQUIRED = ["id", "book_id", "grade", "page_start", "page_end", "chunk_type", "char_count",
            "token_estimate", "text", "checksum"]


def main():
    path = DATA_DIR / "chunks.jsonl"
    chunks = [json.loads(l) for l in path.read_text(encoding="utf-8").splitlines() if l.strip()]
    problems = []
    per_book = defaultdict(list)
    for c in chunks:
        for k in REQUIRED:
            if k not in c:
                problems.append(f"{c.get('id')}: missing {k}")
        if len(c["text"]) < 80:
            problems.append(f"{c['id']}: very short text ({len(c['text'])})")
        if c["id"] in {x["id"] for x in per_book[c["book_id"]]}:
            problems.append(f"duplicate id {c['id']}")
        per_book[c["book_id"]].append(c)

    checks = Counter(c["checksum"] for c in chunks)
    dup_groups = {k: v for k, v in checks.items() if v > 1}

    print(f"chunks           : {len(chunks)}")
    print(f"books            : {len(per_book)}")
    print(f"chars total      : {sum(c['char_count'] for c in chunks):,}")
    print(f"tokens (estimate): {sum(c['token_estimate'] for c in chunks):,}")
    print(f"duplicate texts  : {len(dup_groups)} groups")
    print(f"problems         : {len(problems)}")
    for p in problems[:15]:
        print("   -", p)

    print("\nbook                 pages  chunks  chars   avg_chars  tokens  conf  khmer%")
    for bid, cs in sorted(per_book.items()):
        chars = sum(c["char_count"] for c in cs)
        kh = sum(sum(1 for ch in c["text"] if "\u1780" <= ch <= "\u17ff") for c in cs)
        tot = sum(len(c["text"]) for c in cs)
        print(f"{bid:20s} {max(c['page_end'] for c in cs):6d} {len(cs):7d} {chars:7d} "
              f"{chars//len(cs):9d} {sum(c['token_estimate'] for c in cs):7d} "
              f"{sum(c['ocr_conf'] for c in cs)/len(cs):5.1f} {100*kh/max(1,tot):5.1f}%")

    print("\ntypes:", dict(Counter(c["chunk_type"] for c in chunks).most_common()))
    print("\nsample chunk:")
    c = chunks[len(chunks) // 2]
    print(json.dumps({k: v for k, v in c.items() if k != "text"}, ensure_ascii=False, indent=2))
    print(c["text"][:400])


if __name__ == "__main__":
    main()
