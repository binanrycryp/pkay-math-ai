"""Run Khmer OCR over every book in parallel and merge the per-task output.

Usage: python rag/run_ocr.py [book_id ...]
"""
import json
import os
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import pymupdf

sys.path.insert(0, str(Path(__file__).resolve().parent))
from config import BOOKS, BOOK_DIR, OCR_DIR, ROOT

PAGES_PER_TASK = 6
WORKERS = 6


def build_tasks(book_ids):
    tasks = []
    for bid in book_ids:
        meta = BOOKS[bid]
        pdf = BOOK_DIR / meta["file"]
        n = pymupdf.open(pdf).page_count
        tdir = OCR_DIR / bid / "tasks"
        tdir.mkdir(parents=True, exist_ok=True)
        for first in range(0, n, PAGES_PER_TASK):
            last = min(first + PAGES_PER_TASK, n)
            out = tdir / f"{first:04d}-{last:04d}.jsonl"
            if out.exists() and out.stat().st_size > 0:
                continue
            tasks.append((bid, str(pdf), first, last, str(out)))
    return tasks


def run_task(t):
    bid, pdf, first, last, out = t
    cmd = [sys.executable, str(ROOT / "rag" / "ocr_worker.py"), bid, pdf, str(first), str(last), out]
    t0 = time.time()
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        return (bid, first, last, False, r.stderr[-800:], time.time() - t0)
    return (bid, first, last, True, "", time.time() - t0)


def merge(book_ids):
    for bid in book_ids:
        tdir = OCR_DIR / bid / "tasks"
        pages = {}
        for f in sorted(tdir.glob("*.jsonl")):
            for line in f.read_text(encoding="utf-8").splitlines():
                if line.strip():
                    rec = json.loads(line)
                    pages[rec["p"]] = rec
        out = OCR_DIR / f"{bid}.jsonl"
        with open(out, "w", encoding="utf-8") as fh:
            for p in sorted(pages):
                fh.write(json.dumps(pages[p], ensure_ascii=False) + "\n")
        print(f"merged {bid}: {len(pages)} pages -> {out}", flush=True)


def main():
    book_ids = sys.argv[1:] or list(BOOKS)
    tasks = build_tasks(book_ids)
    print(f"{len(tasks)} OCR tasks, {WORKERS} workers", flush=True)
    done = 0
    t0 = time.time()
    with ThreadPoolExecutor(max_workers=WORKERS) as ex:
        futs = {ex.submit(run_task, t): t for t in tasks}
        for fut in as_completed(futs):
            bid, first, last, ok, err, el = fut.result()
            done += 1
            status = "ok" if ok else "FAIL"
            print(f"[{done}/{len(tasks)}] {bid} p{first+1}-{last} {status} {el:.0f}s {err}", flush=True)
    merge(book_ids)
    print(f"ALL DONE in {(time.time()-t0)/60:.1f} min", flush=True)


if __name__ == "__main__":
    main()
