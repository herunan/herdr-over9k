#!/usr/bin/env python3
# A conversation as chat, for the Chat view (over9k-chat):
#   chat.py <harness> <transcript | folder> [last] [limit] [media]
#   chat.py default <harness> <field> <value>   new sessions' default (mode)
#   chat.py commands <harness> [cwd]            the / commands it offers there
#   chat.py files <cwd>                          the folder's files, for @
# harness: which agent wrote it ("claude-code"; see ADAPTERS). A folder means its
# newest conversation. last ("<path>\t<size>", what was read before): when that's
# still the file and its size, it prints {"same": true} and reads nothing.
# limit: the most messages to return (the newest; default 300). media: a folder
# under Herdr's home where pictures go (pasted ones, screenshots a tool returned,
# SVGs it wrote), since a mod can only show images from there.
#
# Every harness comes out in the same shape, so the view draws them all alike:
#   {harness, path, size, context, earlier, meta, controls, messages: [message]}
#   message: {role: "user", at, text, images: [picture]}
#          | {role: "assistant", at, done, blocks: [block]}
#   block:   {kind: "text", text} | {kind: "thinking", text} | {kind: "note", text}
#          | {kind: "tool", id, name, title, detail, body, result, error, pending,
#             file?, link?, images?: [picture]}
#   file:    what it wrote or edited: {path, name, kind: markdown|html|image|code|text,
#             lang, lines, text (what it wrote), diff (an edit's -/+ lines), image}
#   link:    something it published or fetched: {url, title}
#   picture: {src: a path under Herdr's home, for image(), w, h (pixels, 0: unknown)}
#   meta:    the session as the agent's own app shows it, each field optional:
#             {model, effort, mode, branch, cwd, version, title, cache_until, context}
#   controls: how to change those from the chat, through the terminal:
#             {field: {send: "/model {}", options: [[value, label, description]]}
#                    | {keys: [...], options, default: true (picking it sets the default)}}
# A tool's title is one line in plain words ("Read main.js"), detail what it
# acted on (the command, the path), body what it sent (an edit's lines), result
# what came back; long text is cut. context: what the agent holds now (tokens),
# 0 when the harness doesn't say. earlier: messages left out by limit.
#
# Adding a harness: write read_<name>(path) returning (messages, context, meta,
# controls) in that shape, and put it in ADAPTERS under the name the view passes
# (an agent's `app`). save_image() and file_card() are there for any of them.
import base64, hashlib, json, os, pickle, re, shutil, sys, time

MEDIA = None  # (folder on disk, the same as image() wants it), from argv
IMAGE_EXT = {"png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"}
LANG = {"py": "python", "js": "javascript", "mjs": "javascript", "ts": "typescript", "tsx": "tsx", "jsx": "jsx",
        "rs": "rust", "go": "go", "sh": "bash", "zsh": "bash", "json": "json", "css": "css", "html": "html",
        "yml": "yaml", "yaml": "yaml", "toml": "toml", "swift": "swift", "kt": "kotlin", "java": "java",
        "rb": "ruby", "c": "c", "h": "c", "cpp": "cpp", "sql": "sql", "xml": "xml", "svg": "xml"}


def dims(data, ext):
    """An image's width and height from its header (0, 0 when unsure)."""
    import struct
    try:
        if data[:8] == b"\x89PNG\r\n\x1a\n":
            return struct.unpack(">II", data[16:24])
        if data[:6] in (b"GIF87a", b"GIF89a"):
            return struct.unpack("<HH", data[6:10])
        if data[:4] == b"RIFF" and data[8:12] == b"WEBP" and data[12:16] == b"VP8X":
            return (int.from_bytes(data[24:27], "little") + 1, int.from_bytes(data[27:30], "little") + 1)
        if data[:2] == b"\xff\xd8":
            i = 2
            while i < len(data) - 9:
                if data[i] != 0xFF:
                    i += 1
                    continue
                mark, size = data[i + 1], struct.unpack(">H", data[i + 2:i + 4])[0]
                if mark in (0xC0, 0xC1, 0xC2):
                    h, w = struct.unpack(">HH", data[i + 5:i + 9])
                    return w, h
                i += 2 + size
        if ext == "svg":
            head = data[:3000].decode("utf-8", "replace")
            vb = re.search(r'viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)', head)
            if vb:
                return float(vb.group(1)), float(vb.group(2))
            w, h = re.search(r'\bwidth="([\d.]+)', head), re.search(r'\bheight="([\d.]+)', head)
            if w and h:
                return float(w.group(1)), float(h.group(1))
    except (struct.error, IndexError, ValueError):
        pass
    return 0, 0


def save_image(data, ext):
    """Bytes (or base64 text) to the media folder, once: a picture for image()."""
    if not MEDIA:
        return None
    if isinstance(data, str):
        try:
            data = base64.b64decode(data)
        except ValueError:
            return None
    if not data or len(data) > 15_000_000:
        return None
    name = hashlib.sha1(data).hexdigest()[:20] + "." + ext
    disk = os.path.join(MEDIA[0], name)
    if os.path.exists(disk):
        used(disk)
    else:
        try:
            os.makedirs(MEDIA[0], exist_ok=True)
            with open(disk + ".tmp", "wb") as f:
                f.write(data)
            os.replace(disk + ".tmp", disk)
        except OSError:
            return None
    w, h = dims(data, ext)
    return {"src": MEDIA[1] + name, "w": w, "h": h}


def used(disk):
    """A picture a chat shows: marked so (at most once a day), so prune() leaves
    it. Pictures deleted and written back make the chat reload them, and jump."""
    try:
        if os.path.getmtime(disk) < time.time() - 86400:
            os.utime(disk)
    except OSError:
        pass


def image_block(b):
    """An Anthropic-style image block ({source: {type: base64, media_type, data}})."""
    src = b.get("source") or {}
    if src.get("type") != "base64":
        return None
    ext = (src.get("media_type") or "image/png").split("/")[-1].replace("jpeg", "jpg").split("+")[0]
    return save_image(src.get("data") or "", ext)


def file_card(path, text=None, diff=None):
    """What a written or edited file looks like in the chat."""
    path = str(path or "")
    ext = path.rsplit(".", 1)[-1].lower() if "." in base(path) else ""
    kind = "markdown" if ext in ("md", "markdown", "mdx") else "html" if ext in ("html", "htm") else "image" if ext in IMAGE_EXT else "code" if ext in LANG else "text"
    card = {"path": path, "name": base(path), "kind": kind, "lang": LANG.get(ext, ""), "lines": None, "text": None, "diff": None, "image": None}
    if text is not None:
        card["lines"] = text.count("\n") + (0 if text.endswith("\n") or not text else 1)
        card["text"] = cut(text, 20000)
        if ext == "svg":
            card["image"] = save_image(text.encode(), "svg")
    if diff is not None:
        card["diff"] = cut(diff, 12000)
    # A picture on disk: shown as it is now.
    if kind == "image" and not card["image"] and os.path.isfile(path) and os.path.getsize(path) < 15_000_000:
        try:
            with open(path, "rb") as f:
                card["image"] = save_image(f.read(), ext.replace("jpeg", "jpg"))
        except OSError:
            pass
    return card


def model_id(m):
    """A model as Claude Code names it in a transcript, as the catalog's id:
    'claude-opus-5-5[1m]' -> 'claude-opus-5-5'; an alias ('opus') through the
    catalog's alias targets."""
    if not m or m.startswith("<"):
        return None
    m = re.sub(r"\[1m\]$", "", m.strip(), flags=re.I)
    alias = (cc_catalog().get("aliases") or {}).get(m.lower())
    return alias or m


def model_name(m):
    """'claude-opus-5-5' -> 'Opus 5.5', as Claude Code shows it: the catalog's own
    name; else read off the id ('claude-sonnet-4-5-20250929' -> 'Sonnet 4.5',
    'us.anthropic.claude-opus-4-8-v1:0' -> 'Opus 4.8')."""
    mid = model_id(m)
    if not mid:
        return None
    known = (cc_catalog().get("models") or {}).get(mid)
    if known and known.get("name"):
        return known["name"]
    g = re.search(r"claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)", mid)
    if g:
        return g.group(1).capitalize() + " " + g.group(2) + (f".{g.group(3)}" if g.group(3) else "")
    return mid


_CATALOG = None


def cc_catalog():
    """Claude Code's own model list, as its /model shows it: the catalog it keeps
    from the server (~/.claude/cache/model-catalog/<org>-<id>-cc.json, refreshed
    while it runs). {models: {id: model}, order: [ids, main then overflow],
    aliases: {alias: id}}; empty when there's none (API keys, Bedrock...)."""
    global _CATALOG
    if _CATALOG is not None:
        return _CATALOG
    _CATALOG = {}
    import glob
    root = os.path.expanduser("~/.claude/cache/model-catalog")
    files = [f for f in glob.glob(os.path.join(root, "*-cc.json"))]
    try:
        with open(os.path.expanduser("~/.claude.json"), encoding="utf-8") as f:
            org = (json.load(f).get("oauthAccount") or {}).get("organizationUuid") or ""
    except (OSError, ValueError):
        org = ""
    mine = [f for f in files if org and os.path.basename(f).startswith(org)] or files
    best = None
    for f in mine:
        try:
            with open(f, encoding="utf-8") as fh:
                d = json.load(fh)
            if best is None or (d.get("fetchedAt") or 0) > (best.get("fetchedAt") or 0):
                best = d
        except (OSError, ValueError):
            pass
    cfg = ((best or {}).get("catalog") or {}).get("config") or {}
    models = [m for m in cfg.get("models") or [] if isinstance(m, dict) and m.get("id")]
    order = [m["id"] for m in models if m.get("section") == "main"] + [m["id"] for m in models if m.get("section") != "main"]
    _CATALOG = {"models": {m["id"]: m for m in models}, "order": order,
                "aliases": {k: (v or {}).get("default") for k, v in (cfg.get("provider_alias_targets") or {}).items() if (v or {}).get("default")}}
    return _CATALOG


CUT = 4000  # characters kept of a tool's input or output


def cut(s, n=CUT):
    s = s if isinstance(s, str) else json.dumps(s, ensure_ascii=False, indent=1)
    return s if len(s) <= n else s[:n] + f"\n… ({len(s) - n:,} more characters)"


def base(p):
    return os.path.basename(str(p).rstrip("/")) or str(p)


# ---- Claude Code ---------------------------------------------------------------
# ~/.claude/projects/<folder>/<session>.jsonl: one JSON entry a line. Your prompts
# are "user" entries with text; an assistant message comes as one "assistant"
# entry per content block (text, thinking, tool_use), sharing message.id; a tool's
# output is a "user" entry holding a tool_result. Prompts sent while it works are
# "attachment" entries (queued_command).

CC_SKIP = ("<local-command", "<system-reminder", "<task-notification", "<bash-", "Caveat:", "<user-prompt-submit-hook")


def cc_title(name, i):
    """(title, detail, body) for a Claude Code tool call."""
    i = i if isinstance(i, dict) else {}
    s = lambda k: i.get(k) if isinstance(i.get(k), str) else ""
    if name == "Bash":
        return (s("description") or "Ran a command", s("command"), "")
    if name == "Read":
        return (f"Read {base(s('file_path'))}", s("file_path"), "")
    if name in ("Edit", "MultiEdit"):
        edits = i.get("edits") if isinstance(i.get("edits"), list) else [i]
        body = "\n".join(
            "\n".join(["- " + l for l in (e.get("old_string") or "").splitlines()] + ["+ " + l for l in (e.get("new_string") or "").splitlines()])
            for e in edits if isinstance(e, dict))
        return (f"Edited {base(s('file_path'))}", s("file_path"), cut(body))
    if name == "Write":
        return (f"Wrote {base(s('file_path'))}", s("file_path"), cut(s("content")))
    if name == "NotebookEdit":
        return (f"Edited {base(s('notebook_path'))}", s("notebook_path"), cut(s("new_source")))
    if name == "Grep":
        return (f"Searched for “{s('pattern')}”", s("path") or s("glob"), "")
    if name == "Glob":
        return (f"Listed {s('pattern')}", s("path"), "")
    if name == "WebFetch":
        return (f"Fetched {s('url').split('/')[2] if s('url').count('/') >= 2 else s('url')}", s("url"), s("prompt"))
    if name == "WebSearch":
        return (f"Searched the web for “{s('query')}”", "", "")
    if name in ("Agent", "Task"):
        return (f"Agent: {s('description') or s('subagent_type') or 'task'}", s("subagent_type"), cut(s("prompt")))
    if name == "TodoWrite":
        todos = i.get("todos") if isinstance(i.get("todos"), list) else []
        mark = {"completed": "☑", "in_progress": "◐"}
        return ("Updated the to-dos", "", "\n".join(f"{mark.get(t.get('status'), '☐')} {t.get('content', '')}" for t in todos if isinstance(t, dict)))
    if name == "ExitPlanMode":
        return ("Proposed a plan", "", "")
    if name == "SendUserFile":
        files = i.get("files") if isinstance(i.get("files"), list) else []
        return (f"Sent you {len(files)} file{'s' if len(files) != 1 else ''}", s("caption"), "")
    if name == "AskUserQuestion":
        qs = [q for q in (i.get("questions") or []) if isinstance(q, dict)]
        body = "\n\n".join(q.get("question", "") + "".join(f"\n  • {o.get('label', '')}" + (f" — {o.get('description')}" if o.get("description") else "") for o in (q.get("options") or []) if isinstance(o, dict)) for q in qs)
        return ("Asked you" + (f": {qs[0].get('header') or ''}" if qs and qs[0].get("header") else ""), (qs[0].get("question", "") if qs else "")[:200], body)
    if name == "Artifact":
        act = s("action") or "publish"
        if act == "publish":
            return (f"Published {s('title') or base(s('root') or os.path.dirname(s('file_path')) or 'an artifact')}", s("file_path"), "")
        return (f"Artifact: {act}", s("url") or s("intent"), "")
    if name == "Workflow":
        return ("Ran a workflow", s("name") or (re.search(r"name:\s*'([^']+)'", s("script")) or [None, ""])[1], "")
    if name == "Skill":
        return (f"Used the {s('skill')} skill", s("args"), "")
    if name == "ToolSearch":
        return ("Loaded tools", s("query"), "")
    if name.startswith("mcp__"):
        parts = name.split("__")
        return (f"{parts[-1].replace('_', ' ')} · {parts[1] if len(parts) > 2 else 'MCP'}", "", cut(i) if i else "")
    first = next((v for v in i.values() if isinstance(v, str) and v.strip()), "")
    return (name, first.splitlines()[0][:200] if first else "", cut(i) if i else "")


def cc_enrich(tool, name, i):
    """Cards for what a tool made: files written or edited, things published."""
    if not isinstance(i, dict):
        return
    if name == "Write" and isinstance(i.get("content"), str):
        tool["file"] = file_card(i.get("file_path"), text=i["content"])
    elif name in ("Edit", "MultiEdit"):
        tool["file"] = file_card(i.get("file_path"), diff=tool.get("body") or "")
    elif name == "NotebookEdit":
        tool["file"] = file_card(i.get("notebook_path"), diff=tool.get("body") or "")
    elif name == "Read" and base(i.get("file_path", "")).rsplit(".", 1)[-1].lower() in IMAGE_EXT:
        tool["file"] = file_card(i.get("file_path"))
    if name == "ExitPlanMode" and isinstance(i.get("plan"), str):
        tool["plan"] = cut(i["plan"], 20000)
    if name == "SendUserFile" and isinstance(i.get("files"), list):
        tool["sent"] = {"caption": i.get("caption") or "", "files": [file_card(p) for p in i["files"] if isinstance(p, str)]}
    if "artifact" in name.lower() and i.get("action", "publish") == "publish" and (i.get("file_path") or i.get("url")):
        root = i.get("root") or os.path.dirname(i.get("file_path") or "")
        tool["link"] = {"url": i.get("url"), "title": i.get("title") or (base(root) if root else "Artifact"), "about": i.get("description") or ""}
        if i.get("file_path") and str(i["file_path"]).endswith((".html", ".htm", ".md")):
            tool["file"] = file_card(i["file_path"], text=open(i["file_path"], encoding="utf-8", errors="replace").read() if os.path.isfile(i["file_path"]) and os.path.getsize(i["file_path"]) < 2_000_000 else None)
    elif name == "WebFetch" and i.get("url"):
        tool["link"] = {"url": i["url"], "title": i["url"]}


URL = re.compile(r"https?://[^\s)\]\"'<>]+")


def cc_result(content):
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        out = []
        for b in content:
            if isinstance(b, dict) and b.get("type") == "text":
                out.append(b.get("text", ""))
            elif isinstance(b, dict) and b.get("type") == "image":
                out.append("[image]")
        return "\n".join(out)
    return ""


def cc_prompt(content):
    """(text, images) of a prompt, or None for a tool's output."""
    if isinstance(content, str):
        return content, []
    if isinstance(content, list):
        if any(isinstance(b, dict) and b.get("type") == "tool_result" for b in content):
            return None
        text = "\n".join(b.get("text", "") for b in content if isinstance(b, dict) and b.get("type") == "text")
        return text, [p for p in (image_block(b) for b in content if isinstance(b, dict) and b.get("type") == "image") if p]
    return None


def cc_slash(text):
    """'<command-name>/x</command-name><command-args>y</command-args>' as '/x y'."""
    n = re.search(r"<command-name>(.*?)</command-name>", text, re.S)
    if not n:
        return None
    a = re.search(r"<command-args>(.*?)</command-args>", text, re.S)
    return (n.group(1).strip() + (" " + a.group(1).strip() if a and a.group(1).strip() else "")).strip()


CC_MODES = {"auto": "Auto", "plan": "Plan", "acceptEdits": "Accept edits", "default": "Manual", "manual": "Manual",
            "bypassPermissions": "Bypass permissions", "dontAsk": "Don't ask"}
# As Shift+Tab cycles them, named as the footer names them ("⏸ manual mode on").
CC_MODE_OPTIONS = [["manual", "Manual"], ["acceptEdits", "Accept edits"], ["plan", "Plan"], ["auto", "Auto"]]


SLOGAN = {"opus": "Best for everyday, complex tasks", "sonnet": "Efficient for routine tasks",
          "haiku": "Fastest for quick answers", "fable": "Most capable for your hardest and longest-running tasks"}
EFFORT_NAMES = {"low": "Low", "medium": "Medium", "high": "High", "xhigh": "Extra high", "max": "Max"}


def cc_models():
    """Claude Code's /model list, row for row: its catalog's main models, then
    "More models". Each [value for /model, name with version, description, more?];
    the newest of a family goes by its alias ("opus"), the rest by id."""
    cat = cc_catalog()
    if not cat.get("order"):
        # No catalog: the aliases, named as well as the ids allow.
        return [["opus", "Opus", SLOGAN["opus"], False], ["sonnet", "Sonnet", SLOGAN["sonnet"], False], ["haiku", "Haiku", SLOGAN["haiku"], False]]
    rev = {v: k for k, v in cat["aliases"].items()}
    # First, as in Claude Code: "Default (recommended)", the model it picks for you
    # (/model default clears your pick; that model's own row is ticked meanwhile).
    dmid = cat["aliases"].get("opus")
    dm = cat["models"].get(dmid) or {}
    out = [["default", "Default (recommended)", " · ".join(x for x in (dm.get("name") or (dmid and model_name(dmid)), SLOGAN["opus"]) if x), False, None]]
    for mid in cat["order"]:
        m = cat["models"][mid]
        fam = (m.get("runtime") or {}).get("family") or (m.get("short_name") or "").lower()
        out.append([rev.get(mid, mid), m.get("name") or model_name(mid), m.get("description") or SLOGAN.get(fam, ""), m.get("section") != "main", mid])
    return out


def cc_efforts(mid):
    """The effort levels a model takes (the catalog's), as [value, label]."""
    m = (cc_catalog().get("models") or {}).get(mid or "") or {}
    levels = (m.get("runtime") or {}).get("effort_levels")
    if levels is None:
        levels = ["low", "medium", "high", "xhigh", "max"]
    return [[l, EFFORT_NAMES.get(l, l.capitalize())] for l in levels]


def cc_controls(mid=None):
    return {
        # /model X also saves X as new sessions' default, as Claude Code's picker does.
        "model": {"send": "/model {}", "options": cc_models(), "default": True},
        # Ultracode: dynamic workflows on every task, at any effort; this session only.
        "effort": {"send": "/effort {}", "options": cc_efforts(mid),
                   "toggle": {"name": "ultracode", "label": "Ultracode", "about": "Dynamic workflows on every task · this session",
                              "on": "/effort ultracode on", "off": "/effort ultracode off"}},
        # Picked by pressing Shift+Tab until the footer says it; the one picked
        # last is new sessions' default (settings.json's permissions.defaultMode).
        "mode": {"keys": ["shift+tab"], "options": CC_MODE_OPTIONS, "default": True},
    }


def cc_set_default(field, value):
    """The default for new Claude Code sessions, in ~/.claude/settings.json."""
    if field != "mode" or value not in [o[0] for o in CC_MODE_OPTIONS]:
        return False
    path = os.path.expanduser("~/.claude/settings.json")
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except FileNotFoundError:
        data = {}
    except (OSError, ValueError):
        return False  # not JSON we can read: left alone
    perms = data.setdefault("permissions", {})
    if perms.get("defaultMode") == value:
        return True
    perms["defaultMode"] = value
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".over9k-tmp", "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")
    os.replace(path + ".over9k-tmp", path)
    return True


def cc_local(out, meta):
    """/model, /effort and Ultracode, from what Claude Code answered them."""
    text = re.sub(r"</?local-command-std(?:out|err)>", "", out)
    text = re.sub(r"\x1b\[[0-9;]*m", "", text)
    m = re.search(r"(?:Set model to|Kept model as|Current model:)\s*\**`?([^`\n(*]+?)`?\**(?=\s+and saved|\s+for this session|\s*\(|\s*$)", text, re.M)
    if m:
        name = m.group(1).strip()
        by_name = {(v.get("name") or "").lower(): k for k, v in (cc_catalog().get("models") or {}).items()}
        mid = by_name.get(name.lower()) or model_id(name)
        meta["model_id"], meta["model"] = mid, (cc_catalog().get("models") or {}).get(mid, {}).get("name") or name
    m = re.search(r"(?:Set effort level to|Current effort level:|Effort level:)\s*([a-z]+)", text)
    if m:
        meta["effort"] = m.group(1)
    m = re.search(r"set to '([a-z]+)' instead", text)
    if m:
        meta["effort"] = m.group(1)
    if re.search(r"Effort level set to auto", text):
        meta.pop("effort", None)
    m = re.search(r"Ultracode o(n|ff)\b", text)
    if m:
        meta["ultracode"] = m.group(1) == "n"


def read_claude_code(path, resume=None):
    """The conversation, read on from where `resume` (this function's last state)
    stopped: a long session's transcript is hundreds of MB, read once."""
    st = resume or {"msgs": [], "cur": None, "tools": {}, "context": 0, "meta": {}, "offset": 0}
    msgs, cur, tools, context, meta, offset = st["msgs"], st["cur"], st["tools"], st["context"], st["meta"], st["offset"]

    def said(at, text, images=()):
        nonlocal cur
        # A message another agent sent through Herdr (hc send) comes wrapped in <hc from="t3">.
        m = re.match(r'^<hc\b[^>]*>(.*)</hc>\s*$', text, re.S)
        text = m.group(1).strip() if m else text
        # Pictures pasted in the terminal are marked "[Image #1]" in the text; they show as pictures.
        if images:
            text = re.sub(r"\s*\[Image #\d+\]\s*", " ", text).strip()
        # Files mentioned with @ (the chat's attachments, a file dropped on the
        # terminal, or typed): shown as attachments, not as their path. A path may
        # hold spaces ("Screenshot 2026-12-01 at 14.28.33.png"): the longest run of
        # words that's a file is it. One that's gone since (a temporary screenshot)
        # still shows, by its name.
        files, spans = [], []
        for mm in re.finditer(r"(?:^|(?<=\s))@(\S[^\n]*?)(?= @\S|\n|$)", text):
            words = re.split(r" (?=@\S)", mm.group(1))[0].split(" ")  # up to the next @mention
            hit = None
            for k in range(len(words), 0, -1):
                cand = " ".join(words[:k]).rstrip(".,;:)")
                p = os.path.expanduser(cand)
                p = p if os.path.isabs(p) else os.path.join(meta.get("cwd") or "", p)
                if os.path.exists(p):
                    hit = (cand, p)
                    break
            if not hit:
                # Gone: the longest run of words that looks like a file's path.
                for k in range(min(len(words), 12), 0, -1):
                    cand = " ".join(words[:k]).rstrip(".,;:)")
                    if cand.startswith(("/", "~", "./")) and re.search(r"\.[A-Za-z0-9]{1,5}$", cand):
                        hit = (cand, os.path.expanduser(cand))
                        break
            if hit:
                card = file_card(hit[1])
                card["missing"] = not os.path.exists(hit[1])
                files.append(card)
                spans.append((mm.start(), mm.start() + 1 + len(hit[0])))
        for a0, b0 in reversed(spans):
            text = text[:a0] + text[b0:]
        text = re.sub(r"[ \t]+\n", "\n", re.sub(r"(?<=\S) {2,}(?=\S)", " ", text)).strip()
        msgs.append({"role": "user", "at": at, "text": text, "images": list(images), "files": files})
        cur = None

    with open(path, "rb") as f:
        f.seek(offset)
        for raw in f:
            # A line still being written: read next time, whole.
            if not raw.endswith(b"\n"):
                break
            offset += len(raw)
            try:
                e = json.loads(raw.decode("utf-8", "replace"))
            except ValueError:
                continue
            if e.get("isSidechain"):
                continue
            kind, at = e.get("type"), e.get("timestamp")
            if kind == "system" and e.get("subtype") == "compact_boundary":
                msgs.append({"role": "assistant", "at": at, "done": at, "blocks": [{"kind": "note", "text": "Conversation compacted"}]})
                cur = None
            if kind == "permission-mode" and e.get("permissionMode"):
                meta["mode"] = CC_MODES.get(e["permissionMode"], e["permissionMode"])
            elif kind == "ai-title" and e.get("aiTitle"):
                meta["title"] = e["aiTitle"]
            for k, f in (("cwd", "cwd"), ("branch", "gitBranch"), ("version", "version")):
                if e.get(f):
                    meta[k] = e[f]
            if kind == "attachment":
                a = e.get("attachment") or {}
                if a.get("type") == "queued_command" and (a.get("origin") or {}).get("kind", "human") == "human" and isinstance(a.get("prompt"), str) and a["prompt"].strip():
                    said(at, a["prompt"].strip())
                continue
            # What /model and /effort said: the switch shows before the next reply.
            out = None
            if kind == "system" and e.get("subtype") == "local_command":
                out = e.get("content") if isinstance(e.get("content"), str) else None
            elif kind == "user" and isinstance((e.get("message") or {}).get("content"), str) and "local-command-stdout" in e["message"]["content"]:
                out = e["message"]["content"]
            if out:
                cc_local(out, meta)
            if kind == "user":
                m = e.get("message") or {}
                p = None if e.get("isMeta") else cc_prompt(m.get("content"))
                if p is not None:
                    text = p[0].strip()
                    if text.startswith("[Request interrupted"):
                        if cur:
                            cur["blocks"].append({"kind": "note", "text": "Interrupted"})
                        continue
                    slash = cc_slash(text) if text.startswith("<command-") else None
                    if slash:
                        said(at, slash)
                    elif (text or p[1]) and not text.startswith(CC_SKIP):
                        said(at, text, p[1])
                    continue
                # A tool's output: onto its call.
                for b in m.get("content") or []:
                    if isinstance(b, dict) and b.get("type") == "tool_result" and b.get("tool_use_id") in tools:
                        t = tools[b["tool_use_id"]]
                        t["result"] = cut(cc_result(b.get("content")).strip())
                        t["error"] = bool(b.get("is_error"))
                        t["pending"] = False
                        pics = [image_block(x) for x in b["content"] if isinstance(x, dict) and x.get("type") == "image"] if isinstance(b.get("content"), list) else []
                        if any(pics):
                            t["images"] = [p for p in pics if p]
                        if t.get("link") is not None and not t["link"].get("url"):
                            u = URL.search(t["result"])
                            t["link"]["url"] = u.group(0) if u else None
                if cur and at:
                    cur["done"] = at
                continue
            if kind != "assistant":
                continue
            m = e.get("message") or {}
            # A model's reply says which it is (an error's "<synthetic>" one doesn't).
            if m.get("model") and not m["model"].startswith("<"):
                meta["model_id"] = model_id(m["model"]) or model_id(e.get("requestedModel"))
                meta["model"] = model_name(meta["model_id"])
                if e.get("effort"):
                    meta["effort"] = e["effort"]
                elif not cc_efforts(meta["model_id"]):
                    meta.pop("effort", None)
            if (m.get("model") or "").startswith("<") or e.get("isApiErrorMessage"):
                continue
            if at:
                from datetime import datetime, timedelta
                try:
                    ttl = timedelta(hours=1) if e.get("promptCacheRequested") == "1h" else timedelta(minutes=5)
                    meta["cache_until"] = (datetime.fromisoformat(at.replace("Z", "+00:00")) + ttl).isoformat()
                except ValueError:
                    pass
            u = m.get("usage") or {}
            if u:
                context = (u.get("input_tokens") or 0) + (u.get("cache_read_input_tokens") or 0) + (u.get("cache_creation_input_tokens") or 0)
            if cur is None:
                cur = {"role": "assistant", "at": at, "done": at, "blocks": []}
                msgs.append(cur)
            if at:
                cur["done"] = at
            for b in m.get("content") or []:
                if not isinstance(b, dict):
                    continue
                t = b.get("type")
                if t == "text" and b.get("text", "").strip():
                    cur["blocks"].append({"kind": "text", "text": b["text"].strip()})
                elif t == "thinking" and (b.get("thinking") or "").strip():
                    cur["blocks"].append({"kind": "thinking", "text": cut(b["thinking"].strip())})
                elif t == "tool_use":
                    title, detail, body = cc_title(b.get("name") or "tool", b.get("input"))
                    tool = {"kind": "tool", "id": b.get("id"), "name": b.get("name"), "title": title, "detail": detail,
                            "body": body, "result": "", "error": False, "pending": True, "file": None, "link": None}
                    cc_enrich(tool, b.get("name") or "", b.get("input") or {})
                    tools[b.get("id")] = tool
                    cur["blocks"].append(tool)
    meta["context"] = context
    st.update(cur=cur, context=context, offset=offset)
    return msgs, context, meta, cc_controls(meta.get("model_id")), st


# ---- Commands, for the reply box's / list ----------------------------------------

CC_BUILTIN = [
    ("add-dir", "Add a working directory"), ("agents", "Manage agent configurations"), ("btw", "Ask a side question without interrupting"), ("clear", "Start a new conversation"),
    ("compact", "Summarise the conversation to free context"), ("config", "Open settings"), ("context", "Show what fills the context"),
    ("cost", "Show this session's cost"), ("doctor", "Check the installation"), ("effort", "Set the reasoning effort"),
    ("export", "Export the conversation"), ("help", "Show help"), ("hooks", "Manage hooks"), ("init", "Write a CLAUDE.md for this project"),
    ("login", "Sign in"), ("logout", "Sign out"), ("mcp", "Manage MCP servers"), ("memory", "Edit memory files"),
    ("model", "Choose the model"), ("permissions", "Manage tool permissions"), ("plugin", "Manage plugins"),
    ("release-notes", "What's new"), ("resume", "Resume an earlier conversation"), ("review", "Review a pull request"),
    ("rewind", "Go back to an earlier point"), ("security-review", "Review the pending changes for security"),
    ("status", "Show version, model and account"), ("statusline", "Set up the status line"), ("todos", "Show the to-do list"),
    ("usage", "Show plan usage limits"), ("vim", "Toggle vim editing"),
]


def front(path):
    """A Markdown file's front matter: {name, description}."""
    out = {}
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            text = f.read(6000)
    except OSError:
        return out
    m = re.match(r"^---\s*\n(.*?)\n---", text, re.S)
    for line in (m.group(1).splitlines() if m else []):
        k, _, v = line.partition(":")
        if k.strip() in ("name", "description") and v.strip():
            out[k.strip()] = v.strip().strip("\"'")
    if "description" not in out:
        body = text[m.end():] if m else text
        first = next((l.strip("# ").strip() for l in body.splitlines() if l.strip()), "")
        out["description"] = first[:140]
    return out


def cc_commands(cwd):
    """Every / command Claude Code offers here: built-in, yours, the project's, plugins'."""
    seen, out = set(), []

    def add(name, desc, source):
        if name and name not in seen:
            seen.add(name)
            out.append({"name": name, "description": (desc or "")[:160], "source": source})

    def scan(root, source, prefix=""):
        cmds, skills = os.path.join(root, "commands"), os.path.join(root, "skills")
        if os.path.isdir(cmds):
            for dirpath, _, files in os.walk(cmds):
                for f in sorted(files):
                    if f.endswith(".md"):
                        rel = os.path.relpath(os.path.join(dirpath, f), cmds)[:-3].replace(os.sep, ":")
                        add(prefix + rel, front(os.path.join(dirpath, f)).get("description"), source)
        if os.path.isdir(skills):
            for d in sorted(os.listdir(skills)):
                md = os.path.join(skills, d, "SKILL.md")
                if os.path.isfile(md):
                    fm = front(md)
                    add(prefix + (fm.get("name") or d), fm.get("description"), source)

    home = os.path.expanduser("~/.claude")
    if cwd:
        scan(os.path.join(cwd, ".claude"), "project")
    scan(home, "personal")
    try:
        with open(os.path.join(home, "settings.json"), encoding="utf-8") as f:
            enabled = {k for k, v in (json.load(f).get("enabledPlugins") or {}).items() if v}
        with open(os.path.join(home, "plugins", "installed_plugins.json"), encoding="utf-8") as f:
            installed = json.load(f).get("plugins") or {}
        for pid, installs in installed.items():
            if pid in enabled and installs:
                scan(installs[-1].get("installPath", ""), pid.split("@")[0], pid.split("@")[0] + ":")
    except (OSError, ValueError):
        pass
    for name, desc in CC_BUILTIN:
        add(name, desc, "built-in")
    return out


COMMANDS = {"claude-code": cc_commands}


def project_files(cwd, cap=20000):
    """A folder's files, for @ in the reply box: git's list (tracked and not
    ignored), else a walk that skips the usual heavy folders."""
    import subprocess
    try:
        r = subprocess.run(["git", "-C", cwd, "ls-files", "--cached", "--others", "--exclude-standard"], capture_output=True, text=True, timeout=10)
        if r.returncode == 0:
            return r.stdout.splitlines()[:cap]
    except (OSError, subprocess.SubprocessError):
        pass
    out, skip = [], {".git", "node_modules", ".venv", "venv", "__pycache__", "dist", "build", ".next", "target", "Library"}
    for dirpath, dirs, files in os.walk(cwd):
        dirs[:] = [d for d in dirs if d not in skip and not d.startswith(".")]
        for f in files:
            out.append(os.path.relpath(os.path.join(dirpath, f), cwd))
            if len(out) >= cap:
                return out
    return out

ADAPTERS = {"claude-code": read_claude_code}
# A harness's new-session defaults: chat.py default <harness> <field> <value>.
DEFAULTS = {"claude-code": cc_set_default}

EMPTY = {"messages": [], "context": 0, "size": 0, "path": None, "earlier": 0}


def main():
    if sys.argv[1] == "files":
        json.dump({"files": project_files(sys.argv[2]) if len(sys.argv) > 2 and os.path.isdir(sys.argv[2]) else []}, sys.stdout)
        return
    if sys.argv[1] == "commands":
        json.dump({"commands": COMMANDS.get(sys.argv[2], lambda _: [])(sys.argv[3] if len(sys.argv) > 3 else None)}, sys.stdout, ensure_ascii=False)
        return
    if sys.argv[1] == "default":
        ok = DEFAULTS.get(sys.argv[2], lambda *_: False)(sys.argv[3], sys.argv[4])
        print(json.dumps({"ok": bool(ok)}))
        return
    harness, path = sys.argv[1], sys.argv[2]
    last = sys.argv[3] if len(sys.argv) > 3 else ""
    limit = int(sys.argv[4]) if len(sys.argv) > 4 and sys.argv[4].isdigit() else 300
    global MEDIA
    if len(sys.argv) > 6 and sys.argv[5]:
        MEDIA = (sys.argv[5], sys.argv[6])
    read = ADAPTERS.get(harness)
    if read is None:
        json.dump({**EMPTY, "harness": harness, "error": "unsupported"}, sys.stdout)
        return
    if os.path.isdir(path):
        files = [os.path.join(path, f) for f in os.listdir(path) if f.endswith(".jsonl")]
        path = max(files, key=os.path.getmtime) if files else None
    if not path or not os.path.exists(path):
        json.dump({**EMPTY, "harness": harness}, sys.stdout)
        return
    size = os.path.getsize(path)
    if last == f"{path}\t{size}":
        print('{"same": true}')
        return
    msgs, context, meta, controls = read_cached(read, path, size)
    earlier = max(0, len(msgs) - limit)
    shown = msgs[earlier:]
    json.dump({"harness": harness, "path": path, "size": size, "context": context, "earlier": earlier,
               "meta": meta, "controls": controls, "messages": shown}, sys.stdout, ensure_ascii=False)
    sys.stdout.flush()
    # The pictures shown, marked in use (a read from where the last stopped
    # doesn't meet the earlier ones).
    if MEDIA:
        for src in re.findall(r'"src": "' + re.escape(MEDIA[1]) + r'([^"/]+)"', json.dumps(shown)):
            used(os.path.join(MEDIA[0], src))
    prune()


def read_cached(read, path, size):
    """read(path), from where the last read of this transcript stopped: its state
    is kept in ~/.cache/over9k/chat/. Read from the start when the transcript was
    rewritten (its start differs, or it's shorter), or this script changed."""
    folder = os.path.expanduser("~/.cache/over9k/chat")
    keep = os.path.join(folder, hashlib.sha1(path.encode()).hexdigest()[:20] + ".pickle")
    me = os.stat(os.path.abspath(__file__))
    try:
        with open(path, "rb") as f:
            head = hashlib.sha1(f.read(4096)).hexdigest()
    except OSError:
        head = None
    stamp = {"path": path, "head": head, "script": (me.st_mtime_ns, me.st_size), "media": MEDIA}
    resume = None
    try:
        with open(keep, "rb") as f:
            saved = pickle.load(f)
        if saved.get("stamp") == stamp and saved["state"]["offset"] <= size:
            resume = saved["state"]
    except Exception:
        resume = None
    msgs, context, meta, controls, state = read(path, resume)
    if resume is None or state["offset"] != resume.get("offset_saved"):
        try:
            os.makedirs(folder, exist_ok=True)
            state["offset_saved"] = state["offset"]
            with open(keep + ".tmp", "wb") as f:
                pickle.dump({"stamp": stamp, "state": state}, f, protocol=pickle.HIGHEST_PROTOCOL)
            os.replace(keep + ".tmp", keep)
            # Transcripts not read in a week: their state goes.
            for old in os.listdir(folder):
                q = os.path.join(folder, old)
                if old.endswith(".pickle") and os.path.getmtime(q) < time.time() - 7 * 86400:
                    os.remove(q)
        except OSError:
            pass
    return msgs, context, meta, controls


def prune(days=3):
    """The media folder keeps the pictures a chat has shown in the last few days
    (each read marks the ones it uses), however many: a count would delete the
    pictures of a session with more than it, and the chat would reload them."""
    if not MEDIA or not os.path.isdir(MEDIA[0]):
        return
    old = time.time() - days * 86400
    files = (os.path.join(MEDIA[0], f) for f in os.listdir(MEDIA[0]) if f.rsplit(".", 1)[-1].lower() in IMAGE_EXT)
    for f in [f for f in files if os.path.getmtime(f) < old]:
        try:
            os.remove(f)
        except OSError:
            pass


main()
