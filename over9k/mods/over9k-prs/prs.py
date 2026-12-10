#!/usr/bin/env python3
# The pull requests a Claude Code agent opened, with how each is doing now.
#   prs.py <terminal>   e.g. t11
# The terminal's process (hc get) -> its Claude Code session (<config>/sessions/<pid>.json,
# in ~/.claude or any ~/.claude-*) -> its transcript and its subagents' -> every PR URL
# returned by a call that created one (gh pr create, a create-PR API/MCP call) -> gh pr view.
# Prints one JSON object. Python 3, standard library; needs hc and gh.
import concurrent.futures, glob, json, os, re, shutil, subprocess, sys

HOME = os.path.expanduser("~")
URL = re.compile(r"https://github\.com/([\w.-]+/[\w.-]+)/pull/(\d+)")
CREATE = re.compile(r"gh pr create|create_pull_request|createPullRequest|repos/[^\s\"']+/pulls\b[^\n]*(-X|--method)\s*POST|(-X|--method)\s*POST[^\n]*repos/[^\s\"']+/pulls\b")
PATH = os.pathsep.join([os.environ.get("PATH", ""), "/opt/homebrew/bin", "/usr/local/bin", f"{HOME}/.local/bin"])
FIELDS = "number,title,url,state,isDraft,reviewDecision,mergeStateStatus,statusCheckRollup,headRefName,updatedAt,createdAt"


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
                return home, s.get("sessionId")
    return None, None


def transcripts(home, sid):
    main = glob.glob(os.path.join(glob.escape(home), "projects", "*", f"{sid}.jsonl"))
    subs = glob.glob(os.path.join(glob.escape(home), "projects", "*", sid, "subagents", "*.jsonl"))
    return main + subs


def created(paths):
    calls, found = set(), {}
    for path in paths:
        with open(path, "rb") as h:
            for raw in h:
                # Only lines that can matter are parsed: a create call, or a result with a PR URL.
                if b"/pull/" not in raw and not CREATE.search(raw.decode("utf-8", "replace")):
                    continue
                try:
                    j = json.loads(raw)
                except ValueError:
                    continue
                content = (j.get("message") or {}).get("content")
                if not isinstance(content, list):
                    continue
                for b in content:
                    if not isinstance(b, dict):
                        continue
                    if b.get("type") == "tool_use" and CREATE.search(json.dumps(b.get("input"))):
                        calls.add(b.get("id"))
                    elif b.get("type") == "tool_result" and b.get("tool_use_id") in calls:
                        for repo, n in URL.findall(json.dumps(b.get("content"))):
                            found.setdefault((repo, int(n)), j.get("timestamp"))
    return found


def checks(rollup):
    out = {"pass": 0, "fail": 0, "pending": 0}
    for c in rollup or []:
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
            "merge": p.get("mergeStateStatus"), "branch": p.get("headRefName"), "updatedAt": p.get("updatedAt"), "openedAt": p.get("createdAt") or at,
            "checks": checks(p.get("statusCheckRollup"))}


def main():
    terminal = sys.argv[1]
    out = {"terminal": terminal, "session": None, "prs": [], "note": None}
    try:
        home, sid = session_of(terminal)
    except Exception as e:
        out["note"] = f"Couldn't read terminal {terminal}: {e}"
        return out
    if not sid:
        out["note"] = "Not a Claude Code session"
        return out
    out["session"] = sid
    found = created(transcripts(home, sid))
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        prs = list(pool.map(lambda kv: view(kv[0][0], kv[0][1], kv[1]), found.items()))
    # Open first; newest opened first within each group (sort is stable).
    prs.sort(key=lambda p: p.get("openedAt") or "", reverse=True)  # GitHub's createdAt when known
    prs.sort(key=lambda p: p.get("state") != "OPEN")
    out["prs"] = prs
    return out


if __name__ == "__main__":
    print(json.dumps(main()))
