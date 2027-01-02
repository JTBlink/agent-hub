"""Read one completed public answer on the paired host. No transcript leaves it."""
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import sys

LIMIT = 16 * 1024 * 1024
WINDOW = 60_000


def millis(stamp):
    parsed = dt.datetime.fromisoformat(stamp.replace("Z", "+00:00"))
    if not parsed.tzinfo:
        raise ValueError("missing time zone")
    return int(parsed.timestamp() * 1000)


def matches(text, expected):
    if "tagged" in expected:
        return text.startswith("[AgentHub:" + expected["tagged"] + "]\n")
    legacy = expected["legacy"]
    _, sep, body = text.partition("\n\nRequest:\n")
    return (text.startswith("Agent: " + legacy["name"] + "\n\n") and sep
            and hashlib.sha256(body.encode()).hexdigest() == legacy["request_digest"])


def completed(stream, query):
    active = None
    answer = None
    usage = None
    found = False
    for line in stream:
        event = json.loads(line)
        if event.get("type") != "event_msg":
            continue
        payload = event["payload"]
        kind = payload.get("type")
        turn = payload.get("turn_id")
        if kind in ("task_started", "turn_aborted"):
            active = None
        if kind == "token_count" and active and (not turn or turn == active):
            info = payload.get("info") or {}
            used = (info.get("last_token_usage") or {}).get("total_tokens")
            limit = info.get("model_context_window")
            if isinstance(used, int) and isinstance(limit, int) and used > 0 and limit > 0:
                usage = {"used": used, "limit": limit}
        if kind == "item_completed" and payload["item"]["type"] == "UserMessage":
            text = "\n".join(p["text"] for p in payload["item"]["content"]
                             if p.get("type") in ("Text", "text"))
        elif kind == "user_message":
            text = payload["message"]
        elif kind == "task_complete" and active and active == turn:
            answer = payload.get("last_agent_message")
            active = None
            continue
        else:
            continue
        if not turn or not matches(text, query["expected"]):
            active = None
            continue
        when = millis(event["timestamp"])
        if abs(when - query["sent"]) > WINDOW or when > query["finished"]:
            active = None
            continue
        if found and active != turn:
            raise ValueError("ambiguous request")
        active = turn
        found = True
    return found, {"answer": answer[:32768], "contextUsage": usage} if isinstance(answer, str) else None


def lookup(query):
    root = (Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex") / "sessions").resolve()
    start = query["created"]
    cwd = Path(query["cwd"]).resolve()
    prefixes = set()
    for offset in (-WINDOW, 0, WINDOW):
        instant = dt.datetime.fromtimestamp((start + offset) / 1000, dt.timezone.utc)
        for clock in (instant, instant.astimezone()):
            prefixes.add((clock.strftime("%Y/%m/%d"), clock.strftime("rollout-%Y-%m-%dT%H-%M-")))
    seen = 0
    budget = LIMIT
    found = False
    answer = None
    for day in {p[0] for p in prefixes}:
        folder = root / day
        if not folder.is_dir() or folder.resolve() != folder:
            continue
        for path in folder.iterdir():
            seen += 1
            if seen > 10000:
                return None
            if not (path.suffix == ".jsonl" and any(d == day and path.name.startswith(p)
                                                    for d, p in prefixes)):
                continue
            if path.is_symlink() or not path.is_file():
                continue
            with path.open("rb") as stream:
                header = stream.readline(512 * 1024)
                budget -= len(header)
                if budget < 0:
                    return None
                event = json.loads(header)
                meta = event["payload"]
                if (event.get("type") != "session_meta"
                        or abs(millis(meta["timestamp"]) - start) > WINDOW
                        or Path(meta["cwd"]).resolve() != cwd):
                    continue
                data = stream.read(budget + 1)
                budget -= len(data)
                if budget < 0:
                    return None
                matched, result = completed(data.splitlines(), query)
                if matched:
                    if found:
                        return None
                    found, answer = True, result
    return answer


if __name__ == "__main__":
    try:
        print(json.dumps(lookup(json.load(sys.stdin)), ensure_ascii=False))
    except (OSError, ValueError, KeyError, TypeError, OverflowError):
        print("null")
