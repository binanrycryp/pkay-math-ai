"""Upload the dataset to Cloudflare R2 using only a Cloudflare API token.

An API token cannot mint R2 S3 keys (that needs a dashboard-generated Access Key pair),
so this script deploys a short-lived Worker with an R2 binding, uses it as an upload
endpoint, and deletes the Worker again afterwards. The objects stay in R2.

Usage:
  CF_API_TOKEN=... python rag/r2_worker_upload.py --bucket math-rag --prefix rag/v1
"""
import argparse
import json
import os
import secrets
import sys
import time
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
from config import DATA_DIR
from upload_r2 import cf, resolve_account  # noqa: E402

WORKER_NAME = "math-rag-writer"
MIME = {".jsonl": "application/x-ndjson", ".json": "application/json",
        ".txt": "text/plain; charset=utf-8", ".md": "text/markdown; charset=utf-8"}

WORKER_SRC = r"""
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") return new Response("ok");
    if (request.headers.get("x-upload-key") !== env.UPLOAD_SECRET)
      return new Response("forbidden", { status: 403 });
    if (request.method === "GET" && url.searchParams.has("list")) {
      const all = [];
      let cursor;
      do {
        const page = await env.BUCKET.list({ limit: 1000, cursor });
        for (const o of page.objects) all.push({ key: o.key, size: o.size });
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
      return Response.json(all);
    }
    const key = decodeURIComponent(url.pathname.slice(1));
    if (!key) return new Response("missing key", { status: 400 });
    if (request.method === "PUT") {
      const obj = await env.BUCKET.put(key, request.body, {
        httpMetadata: { contentType: request.headers.get("content-type") || "application/octet-stream" },
      });
      return Response.json({ ok: true, key, size: obj.size, etag: obj.httpEtag });
    }
    if (request.method === "GET") {
      const obj = await env.BUCKET.get(key);
      if (!obj) return new Response("not found", { status: 404 });
      return new Response(obj.body, { headers: { "content-type": obj.httpMetadata?.contentType || "application/octet-stream" } });
    }
    if (request.method === "DELETE") {
      await env.BUCKET.delete(key);
      return Response.json({ ok: true });
    }
    return new Response("method not allowed", { status: 405 });
  },
};
"""


def deploy_worker(token, account, bucket, secret):
    meta = {
        "main_module": "worker.js",
        "compatibility_date": "2024-11-01",
        "bindings": [
            {"type": "r2_bucket", "name": "BUCKET", "bucket_name": bucket},
            {"type": "plain_text", "name": "UPLOAD_SECRET", "text": secret},
        ],
    }
    files = {
        "metadata": (None, json.dumps(meta), "application/json"),
        "worker.js": ("worker.js", WORKER_SRC.encode(), "application/javascript+module"),
    }
    r = requests.put(
        f"https://api.cloudflare.com/client/v4/accounts/{account}/workers/scripts/{WORKER_NAME}",
        headers={"Authorization": f"Bearer {token}"},
        files=files,
        timeout=120,
    )
    if r.status_code >= 300:
        raise RuntimeError(f"worker deploy failed {r.status_code}: {r.text[:400]}")
    r = requests.put(
        f"https://api.cloudflare.com/client/v4/accounts/{account}/workers/scripts/{WORKER_NAME}/subdomain",
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        json={"enabled": True, "previews_enabled": False},
        timeout=60,
    )
    # An API token cannot manage workers.dev (405); a custom route is used instead.
    return r.status_code < 300


def worker_url(token, account, host):
    """Route the script on a proxied hostname (workers.dev cannot be enabled with an API token)."""
    if host:
        return f"https://{host}"
    res = cf(f"/accounts/{account}/workers/subdomain", token)
    return f"https://{WORKER_NAME}.{res['result']['subdomain']}.workers.dev"


def attach_route(token, zone_id, host):
    """Create a proxied DNS record + Workers route for the temporary endpoint."""
    rec = requests.post(
        f"https://api.cloudflare.com/client/v4/zones/{zone_id}/dns_records",
        headers={"Authorization": f"Bearer {token}"},
        json={"type": "AAAA", "name": host, "content": "100::", "proxied": True, "ttl": 60,
              "comment": "temporary R2 loader for the math-rag dataset"}, timeout=60)
    if rec.status_code >= 300:
        raise RuntimeError(f"dns record failed {rec.status_code}: {rec.text[:300]}")
    rid = rec.json()["result"]["id"]
    rt = requests.post(
        f"https://api.cloudflare.com/client/v4/zones/{zone_id}/workers/routes",
        headers={"Authorization": f"Bearer {token}"},
        json={"pattern": f"{host}/*", "script": WORKER_NAME}, timeout=60)
    if rt.status_code >= 300:
        raise RuntimeError(f"worker route failed {rt.status_code}: {rt.text[:300]}")
    return rid, rt.json()["result"]["id"]


def detach_route(token, zone_id, record_id, route_id):
    for url in (f"https://api.cloudflare.com/client/v4/zones/{zone_id}/workers/routes/{route_id}",
                f"https://api.cloudflare.com/client/v4/zones/{zone_id}/dns_records/{record_id}"):
        requests.delete(url, headers={"Authorization": f"Bearer {token}"}, timeout=60)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bucket", default=os.environ.get("R2_BUCKET", "math-rag"))
    ap.add_argument("--prefix", default="rag/v1")
    ap.add_argument("--keep-worker", action="store_true")
    ap.add_argument("--host", default=os.environ.get("R2_WORKER_HOST", ""),
                    help="proxied hostname to route the temporary worker on")
    ap.add_argument("--zone", default=os.environ.get("CF_ZONE_ID", ""),
                    help="zone id owning --host (needed for automatic cleanup)")
    args = ap.parse_args()

    token = os.environ.get("CF_API_TOKEN")
    if not token:
        sys.exit("CF_API_TOKEN is not set")
    account = resolve_account(token)

    files = sorted(p for p in DATA_DIR.rglob("*") if p.is_file())
    if not files:
        sys.exit("no dataset files; run rag/build_dataset.py first")

    secret = secrets.token_urlsafe(32)
    print(f"deploying temporary upload worker for bucket {args.bucket} …")
    deploy_worker(token, account, args.bucket, secret)
    record_id = route_id = None
    if args.host and args.zone:
        record_id, route_id = attach_route(token, args.zone, args.host)
    base = worker_url(token, account, args.host)

    ok = False
    for attempt in range(20):
        try:
            if requests.get(f"{base}/health", timeout=15).text == "ok":
                ok = True
                break
        except Exception:
            pass
        time.sleep(3)
    if not ok:
        sys.exit(f"worker did not become healthy at {base}")

    total, sent = 0, 0
    for p in files:
        rel = p.relative_to(DATA_DIR).as_posix()
        key = f"{args.prefix}/{rel}"
        r = requests.put(f"{base}/{key}", data=p.read_bytes(),
                         headers={"x-upload-key": secret,
                                  "content-type": MIME.get(p.suffix, "application/octet-stream")},
                         timeout=300)
        if r.status_code >= 300:
            print(f"  FAIL {key}: {r.status_code} {r.text[:200]}")
            continue
        size = p.stat().st_size
        total += size
        sent += 1
        print(f"  put {key}  ({size/1024:.1f} KiB)")

    listing = requests.get(f"{base}/?list=1", headers={"x-upload-key": secret}, timeout=60).json()
    print(f"uploaded {sent} objects, {total/1024/1024:.2f} MiB; bucket now holds {len(listing)} objects")

    if not args.keep_worker:
        cf(f"/accounts/{account}/workers/scripts/{WORKER_NAME}", token, method="DELETE")
        if record_id and route_id:
            detach_route(token, args.zone, record_id, route_id)
        print("temporary upload worker" + (" and route" if record_id else "") + " deleted")


if __name__ == "__main__":
    main()
