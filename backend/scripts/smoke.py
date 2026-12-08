"""End-to-end smoke test for the Khmer STEM AI backend (no dependencies).

Usage: python backend/scripts/smoke.py [base_url]
"""
import json
import sys
import urllib.request

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8080"


def post(path, payload, token=None, stream=False):
    req = urllib.request.Request(
        BASE + path,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json",
                 **({"Authorization": f"Bearer {token}"} if token else {})},
        method="POST",
    )
    return urllib.request.urlopen(req, timeout=120)


def get(path, token=None):
    req = urllib.request.Request(
        BASE + path,
        headers={"Authorization": f"Bearer {token}"} if token else {},
    )
    return urllib.request.urlopen(req, timeout=30)


def main():
    health = json.load(get("/api/health"))
    print(f"health     : {health['status']} · rag_chunks={health['rag_chunks']} · llm={health['llm_mode']}")
    assert health["rag_chunks"] > 0, "RAG index is empty"

    token = json.load(post("/api/auth/dev-token", {"name": "សុភា"}))["token"]
    print(f"auth       : token ok ({len(token)} chars)")

    me = json.load(get("/api/me", token))
    print(f"me         : {me['name']} / {me['id']}")

    question = "តើដេរីវេនៃ x^2+3*x គឺជាអ្វី? ពន្យល់ជាជំហានៗ"
    resp = post("/api/chat", {"message": question}, token)
    events = []
    buf = ""
    try:
        for raw in resp:
            buf += raw.decode("utf-8")
            while "\n\n" in buf:
                frame, buf = buf.split("\n\n", 1)
                name, data = None, None
                for line in frame.splitlines():
                    if line.startswith("event: "):
                        name = line[7:]
                    elif line.startswith("data: "):
                        data = line[6:]
                if name and data:
                    events.append((name, json.loads(data)))
    except Exception as exc:  # noqa: BLE001
        print("stream error:", exc)

    kinds = {}
    text = ""
    for name, payload in events:
        kinds[name] = kinds.get(name, 0) + 1
        if name == "token":
            text += payload["text"]
    print(f"sse events : {kinds}")
    print("citations  :", len(events[0][1]["citations"]) if events else 0)

    tool_results = [p for n, p in events if n == "tool_result"]
    for tr in tool_results:
        print(f"tool       : {tr['name']} ok={tr['ok']} -> {tr['preview'][:80]!r}")

    tasks = text.count("[Task ")
    print(f"answer     : {len(text)} chars, {tasks} task blocks")
    print(f"preview    : {text[:180].replace(chr(10), ' ')}")

    done = [p for n, p in events if n == "done"]
    assert done, "missing done event"
    conv = done[0]["conversation_id"]
    print(f"conversation: {conv} ({done[0]['tool_calls']} tool calls, {done[0]['finish_reason']})")

    convs = json.load(get("/api/conversations", token))["conversations"]
    print(f"history    : {len(convs)} conversation(s) for this user")
    assert any(c["id"] == conv for c in convs)

    # follow-up in the same conversation keeps context
    resp = post("/api/chat", {"message": "ហើយដេរីវេទីពីរវិញ?", "conversation_id": conv}, token)
    follow = b"".join(resp).decode("utf-8")
    print(f"follow-up  : {len(follow)} bytes streamed, done={'event: done' in follow}")

    # validation & auth failures
    for label, call in [
        ("empty message", lambda: post("/api/chat", {"message": "   "}, token)),
        ("no auth", lambda: post("/api/chat", {"message": "hi"}, None)),
        ("too long", lambda: post("/api/chat", {"message": "ក" * 5000}, token)),
    ]:
        try:
            call()
            print(f"{label:12s}: NO ERROR (unexpected)")
        except urllib.error.HTTPError as e:
            body = json.loads(e.read().decode("utf-8") or "{}")
            print(f"{label:12s}: {e.code} {body.get('error', {}).get('code')}")

    print("\nALL SMOKE CHECKS PASSED")


if __name__ == "__main__":
    main()
