# RAG dataset pipeline — Khmer maths textbooks

Turns the Khmer-language mathematics textbooks in `Book/` (grades 7–12, Cambodian
secondary curriculum) into the retrieval corpus the backend searches:
**1,337 chunks across 7 books, 4.42 MiB, `data/rag/chunks.jsonl`**, mirrored to the
private Cloudflare R2 bucket `math-rag` under `rag/v1/`.

## Why OCR and not the PDF text layer?

The source PDFs were produced with Khmer legacy fonts (`PhnomPenh95`, `KampongThomKS`,
`AksarJharKS`, `KhmerVTPhnomPenh95`, `Khmer OS`) whose `/ToUnicode` maps are broken: the
text layer extracts as Latin gibberish (`ºCéöVk‹ºQ°Z°d`) and cannot be repaired without
the original font code tables. Every page is therefore rasterised at 300 dpi with PyMuPDF
and OCR'd with Tesseract 5 (`tessdata_best` `khm`, LSTM) through `tesserocr` (in-process,
no subprocess per page).

Three books (`math-book-8`, `math-book-11-high`, `math-book-11-normal`) are pure scans
with no usable text at all, so the same path handles them uniformly.

## Files

| file | job |
|---|---|
| `config.py` | book registry (`book_id` → PDF, grade, edition), paths, OCR settings |
| `run_ocr.py` | parallel OCR driver: 6 workers, 6 pages per task, resumable |
| `ocr_worker.py` | one page range → JSONL of lines (text, confidence, bbox), with page preprocessing |
| `clean_text.py` | Unicode NFC, ZWSP removal, `៖`→`ះ` repair, noise/header/page-number removal, paragraph re-assembly from line geometry |
| `structure.py` | chapter / lesson / section detection, block typing |
| `chunker.py` | structure-aware chunking with overlap and quality scoring |
| `build_dataset.py` | runs cleaning → structure → chunking, writes `data/rag/` + `manifest.json` |
| `validate.py` | sanity report over the produced dataset |
| `upload_r2.py` | publish to R2 with S3 credentials (Cloudflare API token → temporary keys) |
| `r2_worker_upload.py` | publish through a temporary upload Worker (used for the first upload) |

## Requirements

```bash
pip install pymupdf pillow tesserocr boto3
# tesseract 5 + the best Khmer model, extracted to work/tessdata
#   https://github.com/tesseract-ocr/tessdata_best  ->  work/tessdata/khm.traineddata
```

`tesserocr` needs the Tesseract development libraries, not just the binary.
`config.py` resolves `TESSDATA` to `work/tessdata`; nothing reads the system tessdata.

## Pipeline

```
Book/*.pdf
   │  rag/run_ocr.py        parallel, 6 workers, task = 6 pages
   ▼
work/ocr/<book_id>.jsonl      per page: lines with text, confidence, bbox
   │  rag/clean_text.py      NFC, ZWSP removal, ៖→ះ repair, drop noise/headers/page numbers,
   │                         paragraph re-assembly from line geometry
   │  rag/structure.py       chapter / lesson / section detection + block typing
   │  rag/chunker.py         structure-aware chunking with 1-block overlap
   ▼
data/rag/                     chunks.jsonl, books/*.jsonl, text/*.txt, manifest.json
   │  rag/upload_r2.py       Cloudflare API token → temporary R2 credentials → S3 PUT
   ▼
Cloudflare R2  s3://math-rag/rag/v1/…
```

Rebuild everything:

```bash
python rag/run_ocr.py            # ~35 min on 6 workers; resumable (skips finished tasks)
python rag/build_dataset.py      # seconds
python rag/validate.py           # sanity report
```

Publish to R2 (17 objects, ~11.7 MiB under `rag/v1/`):

```bash
# A) with R2 S3 credentials (normal path, recommended for repeat uploads)
CF_API_TOKEN=… python rag/upload_r2.py --bucket math-rag --prefix rag/v1

# B) with only a Cloudflare API token: deploy a temporary upload Worker,
#    push the files, then delete the Worker/route/DNS record again.
CF_API_TOKEN=… CF_ZONE_ID=… python rag/r2_worker_upload.py \
    --bucket math-rag --prefix rag/v1 \
    --host math-rag-upload.khmergateway.fun --zone $CF_ZONE_ID
```

Path A needs `R2_API_TOKEN_ID`/`R2_API_TOKEN_SECRET` from
*R2 → Manage R2 API Tokens → Create API token (Object Read & Write)*, because a
Cloudflare API token cannot mint S3 keys. Path B was used for the initial upload;
`--keep-worker` skips the teardown when debugging.

## R2 layout

```
s3://math-rag/rag/v1/
  chunks.jsonl                 all 1337 chunks (4.42 MiB)
  manifest.json                stats + schema
  README.md
  books/km-math-<grade>[-basic|-advanced].jsonl
  text/km-math-<grade>[-basic|-advanced>.txt
```

## Output files (`data/rag/`)

| file | content |
|---|---|
| `chunks.jsonl` | all chunks, one JSON object per line — this is the retrieval unit |
| `books/<book_id>.jsonl` | same objects for one book |
| `text/<book_id>.txt` | cleaned plain text with `=== [page N] ===` markers |
| `manifest.json` | schema, per-book stats, extraction and chunking settings |

## Chunk schema

```json
{
  "id": "km-math-7-0042-013",
  "book_id": "km-math-7",
  "grade": 7,
  "edition": "standard",
  "language": "km",
  "page_start": 42,
  "page_end": 43,
  "chapter": null,
  "lesson": "មេរៀនទី 3",
  "section": "2.1",
  "chunk_type": "content",
  "char_count": 1180,
  "token_estimate": 1040,
  "n_blocks": 9,
  "ocr_conf": 71.4,
  "quality": "high",
  "text": "…",
  "prev_id": "km-math-7-0041-012",
  "next_id": "km-math-7-0043-014",
  "checksum": "5f2c9a1b7d0e3c48"
}
```

Chunking defaults (recorded in `manifest.json`): minimum 700 chars, target 1,100,
maximum 1,600, 180 chars of overlap, block boundaries never split.

`chunk_type` ∈ `content | definition | theorem | example | exercise | question | answer |
solution | summary | objectives | topic | front_matter`. In the current dataset
`content` dominates (1,092), then `answer` (85), `example` (76), `exercise` (28),
`front_matter` (27) and `question` (16).

### Book distribution

| book | chunks |
|---|---|
| `km-math-11-basic` | 376 |
| `km-math-7` | 201 |
| `km-math-8` | 188 |
| `km-math-10` | 176 |
| `km-math-11-advanced` | 171 |
| `km-math-9` | 166 |
| `km-math-12` | 59 |

### Retrieval recipes

* **Context expansion** – fetch `prev_id` / `next_id` when a hit ends mid-explanation.
* **Filter by syllabus** – `grade = 9 AND chunk_type = "exercise"` for practice sets,
  `chunk_type IN ("content","definition","theorem")` for explanations.
* **Cite** – `book_id` + `page_start`–`page_end` give an exact citation in the printed book.
* **Quality gate** – `quality` is `high` (724 chunks), `medium` (563) or `low` (50) from
  `ocr_conf`; filter or down-weight `low` when precision matters, or re-OCR those pages at
  450 dpi. Nothing below `ocr_conf` 42 survives cleaning.
* **Skip the front matter** – `chunk_type != "front_matter"` drops title pages, credits and
  tables of contents.

## Known limitations

* OCR of subscripts, fractions and matrices is unreliable; the surrounding prose is
  correct, the symbolic line often is not. Treat formulas as hints, not ground truth.
* `tesseract khm` occasionally drops or doubles a diacritic; `clean_text.py` repairs the
  systematic cases (`៖`↔`ះ`, doubled signs) and a short list of recurring words.
* Pages that are pure figures/diagrams produce little or no text — they are simply
  absent from the corpus rather than represented by noise.
* Only page numbers are used for citations; the printed page numbers may be offset by a
  few pages because of front matter.

## Licensing note

The PDFs are copyrighted school textbooks. Keep the R2 bucket private and use the data
for internal/educational retrieval, not redistribution.
