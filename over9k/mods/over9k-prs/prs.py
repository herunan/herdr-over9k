#!/usr/bin/env python3
# The pull requests a Claude Code agent opened, with how each is doing now.
#   prs.py <terminal>   e.g. t11
#   prs.py merge <owner/repo> <number> <head sha>   merges it, if its head is still that commit
# The terminal's process (hc get) -> its Claude Code session (<config>/sessions/<pid>.json,
# in ~/.claude or any ~/.claude-*) -> its transcript and its subagents' -> the PRs it opened
# -> gh pr view.
# "Opened" doesn't depend on how: gh pr create, make pr, a script, a skill, an MCP call, a
# subagent, in the background. A PR counts if its link came back in this session's tool output
# (or a background task's output file) within BORN of GitHub creating it: the session saw it
# born. A PR only mentioned later (one it reviews, reads or links) doesn't. A known create
# call (gh pr create, a create-PR API/MCP call) counts whenever its link came back.
# A transcript is read once: what it held is kept per session in ~/.cache/over9k/prs
# (how far each file was read, the links seen, GitHub's createdAt, merged PRs as last
# read), so the next run reads only what was added and asks gh only about PRs still open
# or closed.
# Prints one JSON object. Python 3, standard library; needs hc and gh.
import concurrent.futures, datetime, glob, hashlib, json, os, re, shutil, subprocess, sys

HOME = os.path.expanduser("~")
URL = re.compile(r"https://github\.com/([\w.-]+/[\w.-]+)/pull/(\d+)")
CREATE = re.compile(r"gh pr create|create_pull_request|createPullRequest|repos/[^\s\"']+/pulls\b[^\n]*(-X|--method)\s*POST|(-X|--method)\s*POST[^\n]*repos/[^\s\"']+/pulls\b")
PATH = os.pathsep.join([os.environ.get("PATH", ""), "/opt/homebrew/bin", "/usr/local/bin", f"{HOME}/.local/bin"])
BORN = (-120, 900)  # seconds from GitHub's createdAt to the link coming back
FIELDS = "number,title,url,state,isDraft,reviewDecision,mergeStateStatus,statusCheckRollup,headRefName,headRefOid,updatedAt,createdAt"
CACHE = os.path.join(os.environ.get("XDG_CACHE_HOME") or f"{HOME}/.cache", "over9k", "prs")
VERSION = 1  # bump when what is kept changes, so older files are read afresh
KEEP = 20  # sightings kept per PR: the earliest, which are the ones near its creation


def tool(name):
    return shutil.which(name, path=PATH) or name


def run(args, timeout=20):
    # Windows: no console window flashing up for each call.
    return subprocess.run(args, capture_output=True, text=True, encoding="utf-8", timeout=timeout, env={**os.environ, "PATH": PATH},
                          creationflags=0x08000000 if os.name == "nt" else 0)


def session_of(terminal):
    t = json.loads(run([tool("hc"), "get", "--json", terminal]).stdout)
    pids = [p for p in [(t.get("foreground") or {}).get("pid"), t.get("pid")] if p]
    homes = [os.environ.get("CLAUDE_CONFIG_DIR"), f"{HOME}/.claude", *glob.glob(f"{HOME}/.claude-*")]
    for home in dict.fromkeys(h for h in homes if h and os.path.isdir(h)):
        for pid in pids:
            f = os.path.join(home, "sessions", f"{pid}.json")
            if os.path.exists(f):
                s = json.load(open(f))
                return home, s.get("sessionId"), s.get("name")
    return None, None, None


def transcripts(home, sid):
    main = glob.glob(os.path.join(glob.escape(home), "projects", "*", f"{sid}.jsonl"))
    subs = glob.glob(os.path.join(glob.escape(home), "projects", "*", sid, "subagents", "*.jsonl"))
    return main + subs


# Where a background command's output goes: its launch result and its completion notice say.
OUTPUT = re.compile(r"Output is being written to: (\S+?\.output)|<output-file>([^<]+)</output-file>")


def when(iso):
    try:
        return datetime.datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp()
    except (AttributeError, ValueError):
        return None


def name(key):
    return f"{key[0]}#{key[1]}"


def key_of(text):
    repo, n = text.rsplit("#", 1)
    return repo, int(n)


def remembered(home, sid):
    # What earlier runs kept for this session, and where it is kept.
    path = os.path.join(CACHE, hashlib.sha1(f"{home}\n{sid}".encode()).hexdigest()[:16] + ".json")
    fresh = {"v": VERSION, "files": {}, "seen": {}, "created": [], "calls": [], "outputs": {}, "born": {}, "merged": {}}
    try:
        with open(path, encoding="utf-8") as h:
            kept = json.load(h)
        if kept.get("v") == VERSION:
            return path, {**fresh, **kept}
    except (OSError, ValueError, AttributeError):
        pass
    return path, fresh


def remember(path, kept):
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        tmp = f"{path}.{os.getpid()}.tmp"
        with open(tmp, "w", encoding="utf-8") as h:
            json.dump(kept, h)
        os.replace(tmp, path)
    except OSError:
        pass


def sightings(paths, kept):
    # (repo, n) -> every time its link came back to the session; and the PRs a known create
    # call returned. Only tool output counts (and background output files): not what the
    # agent or the user wrote. Each transcript is read from where the last run stopped
    # (they only grow); one that got shorter was replaced, so everything is read again.
    if any(os.path.getsize(p) < kept["files"].get(p, 0) for p in paths if os.path.exists(p)):
        kept.update(files={}, seen={}, created=[], calls=[], outputs={})
    seen, outputs = kept["seen"], kept["outputs"]
    created, calls = set(kept["created"]), set(kept["calls"])
    for path in paths:
        try:
            h = open(path, "rb")
        except OSError:
            continue
        with h:
            h.seek(kept["files"].get(path, 0))
            for raw in h:
                if not raw.endswith(b"\n"):
                    break  # still being written: next time
                kept["files"][path] = kept["files"].get(path, 0) + len(raw)
                if b"/pull/" not in raw and b".output" not in raw and not CREATE.search(raw.decode("utf-8", "replace")):
                    continue
                try:
                    j = json.loads(raw)
                except ValueError:
                    continue
                at = j.get("timestamp")
                content = (j.get("message") or {}).get("content")
                if isinstance(content, str):  # a background task's completion notice
                    for a, b in OUTPUT.findall(content):
                        outputs.setdefault(a or b, []).append(at)
                    continue
                if not isinstance(content, list):
                    continue
                for b in content:
                    if not isinstance(b, dict):
                        continue
                    if b.get("type") == "tool_use" and CREATE.search(json.dumps(b.get("input"))):
                        calls.add(b.get("id"))
                    elif b.get("type") == "tool_result":
                        body = json.dumps(b.get("content"))
                        for a, o in OUTPUT.findall(body):
                            outputs.setdefault(a or o, []).append(at)
                        for repo, n in URL.findall(body):
                            ats = seen.setdefault(name((repo, int(n))), [])
                            if len(ats) < KEEP:
                                ats.append(at)
                            if b.get("tool_use_id") in calls:
                                created.add(name((repo, int(n))))
    kept["created"], kept["calls"] = sorted(created), sorted(c for c in calls if c)
    for out in outputs:
        outputs[out] = outputs[out][:KEEP]
    # Background output files are read every time: they may still be written to.
    found = {key_of(k): list(v) for k, v in seen.items()}
    for out, ats in outputs.items():
        try:
            with open(out, encoding="utf-8", errors="replace") as h:
                for repo, n in URL.findall(h.read()):
                    found.setdefault((repo, int(n)), []).extend(ats)
        except OSError:
            pass
    return found, {key_of(k) for k in created}


def born(keys):
    # GitHub's createdAt for many PRs: one GraphQL call per 40.
    out, keys = {}, list(keys)
    for i in range(0, len(keys), 40):
        chunk = keys[i:i + 40]
        q = " ".join(f'p{k}: repository(owner: "{r.split("/")[0]}", name: "{r.split("/")[1]}") {{ pullRequest(number: {n}) {{ createdAt }} }}'
                     for k, (r, n) in enumerate(chunk))
        r = run([tool("gh"), "api", "graphql", "-f", f"query={{ {q} }}"], timeout=30)
        try:
            data = json.loads(r.stdout).get("data") or {}
        except ValueError:
            continue
        for k, key in enumerate(chunk):
            pr = (data.get(f"p{k}") or {}).get("pullRequest") or {}
            if pr.get("createdAt"):
                out[key] = pr["createdAt"]
    return out


def opened(paths, kept):
    seen, created = sightings(paths, kept)
    # GitHub's createdAt never changes: asked once per PR.
    kept["born"].update({name(k): v for k, v in born([k for k in seen if name(k) not in kept["born"]]).items()})
    birth = {k: kept["born"][name(k)] for k in seen if name(k) in kept["born"]}
    found = {}
    for key, ats in seen.items():
        b = when(birth.get(key))
        if key in created or (b is not None and any(t is not None and BORN[0] <= t - b <= BORN[1] for t in map(when, ats))):
            found[key] = birth.get(key) or min((a for a in ats if a), default=None)
    return found


def checks(rollup):
    # Only each check's latest run: a run replaced by a newer one (cancelled when a push or an
    # edit started another) isn't a failure.
    latest = {}
    for c in rollup or []:
        key = (c.get("__typename"), c.get("workflowName"), c.get("name") or c.get("context"))
        if key not in latest or (c.get("startedAt") or "") >= (latest[key].get("startedAt") or ""):
            latest[key] = c
    out = {"pass": 0, "fail": 0, "pending": 0}
    for c in latest.values():
        v = (c.get("conclusion") or c.get("state") or c.get("status") or "").upper()
        if v in ("FAILURE", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE", "ERROR"):
            out["fail"] += 1
        elif v in ("SUCCESS", "NEUTRAL", "SKIPPED"):
            out["pass"] += 1
        else:
            out["pending"] += 1
    return out


def view(repo, n, at):
    r = run([tool("gh"), "pr", "view", str(n), "-R", repo, "--json", FIELDS])
    base = {"repo": repo, "number": n, "openedAt": at, "url": f"https://github.com/{repo}/pull/{n}"}
    if r.returncode != 0:
        return {**base, "error": (r.stderr.strip().splitlines() or ["gh failed"])[-1]}
    p = json.loads(r.stdout)
    return {**base, "title": p["title"], "state": p["state"], "draft": p["isDraft"], "review": p.get("reviewDecision") or None,
            "merge": p.get("mergeStateStatus"), "branch": p.get("headRefName"), "head": p.get("headRefOid"), "updatedAt": p.get("updatedAt"), "openedAt": p.get("createdAt") or at,
            "checks": checks(p.get("statusCheckRollup"))}


def merge(repo, n, head):
    # The repo's own merge method: squash if it allows it, else a merge commit, else rebase.
    # --match-head-commit: nothing pushed since the panel last read it gets merged unseen.
    r = run([tool("gh"), "repo", "view", repo, "--json", "squashMergeAllowed,mergeCommitAllowed,rebaseMergeAllowed"])
    allowed = json.loads(r.stdout) if r.returncode == 0 else {}
    method = next((m for k, m in [("squashMergeAllowed", "--squash"), ("mergeCommitAllowed", "--merge"), ("rebaseMergeAllowed", "--rebase")]
                   if allowed.get(k)), "--squash")
    r = run([tool("gh"), "pr", "merge", str(n), "-R", repo, method, "--match-head-commit", head], timeout=60)
    if r.returncode != 0:
        return {"ok": False, "error": (r.stderr.strip().splitlines() or ["gh failed"])[-1]}
    return {"ok": True, "method": method[2:]}


def main():
    if sys.argv[1] == "merge":
        return merge(sys.argv[2], int(sys.argv[3]), sys.argv[4])
    terminal = sys.argv[1]
    out = {"terminal": terminal, "session": None, "name": None, "prs": [], "note": None}
    try:
        home, sid, out["name"] = session_of(terminal)
    except Exception as e:
        out["note"] = f"Couldn't read terminal {terminal}: {e}"
        return out
    if not sid:
        out["note"] = "Not a Claude Code session"
        return out
    out["session"] = sid
    cache, kept = remembered(home, sid)
    found = opened(transcripts(home, sid), kept)
    # A merged PR stays as it was last read; the others are asked about again.
    merged = kept["merged"]
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        prs = list(pool.map(lambda kv: merged.get(name(kv[0])) or view(kv[0][0], kv[0][1], kv[1]), found.items()))
    merged.update({name((p["repo"], p["number"])): p for p in prs if p.get("state") == "MERGED"})
    remember(cache, kept)
    # Open first; newest opened first within each group (sort is stable).
    prs.sort(key=lambda p: p.get("openedAt") or "", reverse=True)  # GitHub's createdAt when known
    prs.sort(key=lambda p: p.get("state") != "OPEN")
    out["prs"] = prs
    return out


if __name__ == "__main__":
    print(json.dumps(main()))
