"""Upload the RAG dataset to Cloudflare R2.

Auth: a Cloudflare API token in the CF_API_TOKEN environment variable. The token is
exchanged for short-lived R2 S3 credentials (temp-access-credentials), so no permanent
R2 keys are stored anywhere.

Usage:
  CF_API_TOKEN=... python rag/upload_r2.py [--bucket math-rag] [--prefix rag/v1]
"""
import argparse
import json
import os
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from config import DATA_DIR

API = "https://api.cloudflare.com/client/v4"
MIME = {".jsonl": "application/x-ndjson", ".json": "application/json",
        ".txt": "text/plain; charset=utf-8", ".md": "text/markdown; charset=utf-8"}


def cf(path, token, method="GET", body=None):
    url = f"{API}{path}"
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Authorization", f"Bearer {token}")
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        detail = e.read().decode()[:400]
        raise RuntimeError(f"Cloudflare API {method} {path} -> {e.code}: {detail}")


def resolve_account(token):
    acc = os.environ.get("CF_ACCOUNT_ID")
    if acc:
        return acc
    res = cf("/accounts", token)
    if not res.get("success") or not res.get("result"):
        raise RuntimeError("could not list accounts: " + json.dumps(res.get("errors"))[:300])
    return res["result"][0]["id"]


def ensure_bucket(token, account, bucket):
    res = cf(f"/accounts/{account}/r2/buckets", token)
    names = {b["name"] for b in (res.get("result", {}).get("buckets") or [])}
    if bucket in names:
        return False
    cf(f"/accounts/{account}/r2/buckets/{bucket}", token, method="PUT")
    return True


def temp_creds(token, account, bucket, ttl=7200):
    body = {"ttl_seconds": ttl, "bucket": bucket,
            "parent_access_allow": ["read", "write", "list"]}
    res = cf(f"/accounts/{account}/r2/temp-access-credentials", token, "POST", body)
    if not res.get("success"):
        raise RuntimeError("temp-access-credentials failed: " + json.dumps(res.get("errors"))[:400])
    return res["result"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bucket", default=os.environ.get("R2_BUCKET", "math-rag"))
    ap.add_argument("--prefix", default="rag/v1")
    args = ap.parse_args()

    token = os.environ.get("CF_API_TOKEN")
    if not token:
        sys.exit("CF_API_TOKEN is not set")

    account = resolve_account(token)
    created = ensure_bucket(token, account, args.bucket)
    print(f"account {account[:6]}…  bucket {args.bucket} ({'created' if created else 'exists'})")

    creds = temp_creds(token, account, args.bucket)

    import boto3
    from botocore.config import Config
    s3 = boto3.client(
        "s3",
        endpoint_url=f"https://{account}.r2.cloudflarestorage.com",
        aws_access_key_id=creds["accessKeyId"],
        aws_secret_access_key=creds["secretAccessKey"],
        aws_session_token=creds["sessionToken"],
        region_name="auto",
        config=Config(signature_version="s3v4", retries={"max_attempts": 3}),
    )

    files = sorted(p for p in DATA_DIR.rglob("*") if p.is_file())
    if not files:
        sys.exit("no dataset files; run rag/build_dataset.py first")

    total = 0
    for p in files:
        rel = p.relative_to(DATA_DIR).as_posix()
        key = f"{args.prefix}/{rel}"
        extra = {"ContentType": MIME.get(p.suffix, "application/octet-stream")}
        s3.upload_file(str(p), args.bucket, key, ExtraArgs=extra)
        size = p.stat().st_size
        total += size
        print(f"  put s3://{args.bucket}/{key}  ({size/1024:.1f} KiB)")
    print(f"uploaded {len(files)} objects, {total/1024/1024:.2f} MiB")


if __name__ == "__main__":
    main()
