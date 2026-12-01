#!/usr/bin/env python3
# The Extensions panel's (over9k-extensions) only link to the agents' CLIs
# (claude, codex): it lists their skills, plugins and MCP servers and runs the
# panel's install / remove / sign-in buttons.
#   extensions.py skills [--cwd <dir>]
#   extensions.py plugins [--query <text>] [--limit <n>] [--refresh]
#   extensions.py mcp [--cwd <dir>]
#   extensions.py do [--cwd <dir>] [--dry] <claude|codex> <args...>
#   extensions.py run [--cwd <dir>] <claude|codex> <args...>
# Each prints one JSON object keyed by agent (an agent whose CLI isn't found is
# null), except do ({ok, code, out, err}) and run (meant for a terminal tab: it
# runs a sign-in or install attached to the terminal and waits for Enter).
# Python 3.8+, standard library only; Linux, macOS and Windows.
import glob, json, os, re, shlex, shutil, subprocess, sys, textwrap, time
from concurrent.futures import ThreadPoolExecutor

HOME = os.path.expanduser("~")
CODEX_HOME = os.environ.get("CODEX_HOME") or os.path.join(HOME, ".codex")
CACHE = os.path.join(HOME, ".cache", "over9k", "extensions")
CACHE_AGE = 600  # seconds the plugin catalog is reused
# Where CLIs live when a GUI app's PATH doesn't have them.
EXTRA_DIRS = [os.path.join(HOME, *p) for p in ((".local", "bin"), (".claude", "local"), (".npm-global", "bin"), (".bun", "bin"), (".cargo", "bin"))] + ["/opt/homebrew/bin", "/usr/local/bin"]
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")
SOURCE_ORDER = {"project": 0, "personal": 1, "plugin": 2}


# ---- running the CLIs ----

def find_cli(name):
    exe = shutil.which(name)
    if exe:
        return exe
    for d in EXTRA_DIRS:
        exe = shutil.which(name, path=d)  # also finds name.cmd / name.exe on Windows
        if exe:
            return exe
    return None


def cli_env(exe):
    # The CLI's own folder and the usual ones on PATH (claude needs node next to it), no colours.
    env = dict(os.environ)
    dirs = [os.path.dirname(exe)] + EXTRA_DIRS
    env["PATH"] = os.pathsep.join(dirs + [env.get("PATH", "")])
    env["NO_COLOR"] = "1"
    env["FORCE_COLOR"] = "0"
    return env


def call(exe, args, cwd=None, timeout=60):
    # (exit code, stdout, stderr); code None when it couldn't run or timed out.
    try:
        p = subprocess.run([exe] + list(args), cwd=cwd or HOME, env=cli_env(exe), stdin=subprocess.DEVNULL,
                           capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)
        return p.returncode, ANSI.sub("", p.stdout or ""), ANSI.sub("", p.stderr or "")
    except subprocess.TimeoutExpired:
        return None, "", f"timed out after {timeout} s"
    except Exception as e:
        return None, "", str(e)


def call_json(exe, args, cwd=None, timeout=60):
    # (parsed JSON, None) or (None, a short sentence saying what went wrong).
    name = os.path.splitext(os.path.basename(exe))[0]
    code, out, err = call(exe, args, cwd, timeout)
    if code is None:
        return None, f"`{name} {' '.join(args)}` {err}."
    if code != 0:
        return None, f"`{name} {' '.join(args)}` failed (exit {code}): {last_line(err or out)}"
    try:
        return json.loads(out), None
    except ValueError:
        return None, f"`{name} {' '.join(args)}` didn't print JSON."


def last_line(text):
    lines = [l.strip() for l in (text or "").splitlines() if l.strip()]
    return lines[-1][:200] if lines else "no output"


# ---- small file helpers ----

def read_json(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return None


def under(path, folder):
    try:
        path, folder = os.path.normcase(os.path.realpath(path)), os.path.normcase(os.path.realpath(folder))
        return path == folder or path.startswith(folder.rstrip(os.sep) + os.sep)
    except Exception:
        return False


def newest_dir(folder):
    # A plugin's cache folder holds one folder per version; the newest is the one in use.
    try:
        dirs = [os.path.join(folder, d) for d in os.listdir(folder) if not d.startswith(".") and os.path.isdir(os.path.join(folder, d))]
        return max(dirs, key=os.path.getmtime) if dirs else None
    except OSError:
        return None


# ---- skills ----

def unquote(v):
    v = v.strip()
    if len(v) >= 2 and v[0] == v[-1] == '"':
        try:
            return json.loads(v)
        except ValueError:
            return v[1:-1]
    if len(v) >= 2 and v[0] == v[-1] == "'":
        return v[1:-1].replace("''", "'")
    return v


def front_matter(path):
    # The top-level keys of a SKILL.md's front matter, by hand (no PyYAML): plain or
    # quoted values, `>` / `|` blocks and indented continuation lines.
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            lines = f.read().lstrip("\ufeff").splitlines()
    except OSError:
        return {}
    if not lines or lines[0].strip() != "---":
        return {}
    out, key, block, rest = {}, None, None, []

    def finish():
        if key is None:
            return
        if block and block.startswith("|"):
            out[key] = textwrap.dedent("\n".join(rest)).strip()
        elif block:
            out[key] = " ".join(l.strip() for l in rest if l.strip())
        else:
            out[key] = unquote(" ".join([out.get(key, "")] + [l.strip() for l in rest if l.strip()]))

    for line in lines[1:]:
        if line.strip() in ("---", "..."):
            break
        m = re.match(r"^([A-Za-z0-9_-]+):(?:\s+(.*))?$", line)
        if m and not line[0].isspace():
            finish()
            key, value, rest = m.group(1), (m.group(2) or "").strip(), []
            block = value if value[:1] in (">", "|") else None
            out[key] = "" if block else value
        elif key is not None and (line[:1].isspace() or not line.strip()):
            rest.append(line)
    finish()
    return out


def skills_in(folder, source, frm):
    # Every <folder>/*/SKILL.md as a SKILL (folders without one are skipped).
    found = []
    for path in sorted(glob.glob(os.path.join(glob.escape(folder), "*", "SKILL.md"))):
        if not os.path.isfile(path):
            continue
        fm = front_matter(path)
        d = os.path.dirname(os.path.abspath(path))
        found.append({"name": str(fm.get("name") or os.path.basename(d)), "description": str(fm.get("description") or ""),
                      "source": source, "from": frm, "path": os.path.abspath(path), "dir": d})
    return found


def claude_installed_plugins(exe, cwd):
    # [{id, enabled, installPath, ...}] from `claude plugin list --json`; if that fails, from
    # Claude Code's own files (installed_plugins.json and enabledPlugins in settings.json).
    data, err = call_json(exe, ["plugin", "list", "--json"], cwd, 30)
    items = plugin_items(data)
    if err is None and items is not None:
        return items, None
    found = []
    enabled = (read_json(os.path.join(HOME, ".claude", "settings.json")) or {}).get("enabledPlugins") or {}
    for pid, installs in ((read_json(os.path.join(HOME, ".claude", "plugins", "installed_plugins.json")) or {}).get("plugins") or {}).items():
        for i in installs if isinstance(installs, list) else []:
            if not isinstance(i, dict):
                continue
            if i.get("projectPath") and os.path.normcase(os.path.abspath(i["projectPath"])) != os.path.normcase(os.path.abspath(cwd or HOME)):
                continue  # installed for another project
            found.append(dict(i, id=pid, enabled=bool(enabled.get(pid))))
    return found, err


def plugin_items(data):
    # The installed list in `claude plugin list --json`: a list, or under "installed"/"plugins".
    if isinstance(data, dict):
        data = data.get("installed", data.get("plugins"))
    if isinstance(data, list):
        return [p for p in data if isinstance(p, dict)]
    return None


def claude_skills(exe, cwd):
    found = skills_in(os.path.join(HOME, ".claude", "skills"), "personal", "Personal")
    if cwd:
        found += skills_in(os.path.join(cwd, ".claude", "skills"), "project", os.path.basename(os.path.normpath(cwd)))
    plugins, _ = claude_installed_plugins(exe, cwd)
    for p in plugins:
        if p.get("enabled", True) and p.get("installPath"):
            found += skills_in(os.path.join(p["installPath"], "skills"), "plugin", str(p.get("id") or "").split("@")[0])
    return found


def codex_enabled_plugins():
    # ["name@marketplace"] switched on in ~/.codex/config.toml ([plugins."x@y"] enabled = true).
    # Only those tables are read, so a tiny line parser does (tomllib is 3.11+).
    found, current = [], None
    try:
        with open(os.path.join(CODEX_HOME, "config.toml"), encoding="utf-8", errors="replace") as f:
            for line in f:
                line = line.strip()
                m = re.match(r'^\[plugins\.(?:"([^"]+)"|([^\]\s.]+))\]$', line)
                if m:
                    current = m.group(1) or m.group(2)
                elif line.startswith("["):
                    current = None
                elif current and re.match(r"^enabled\s*=\s*true\b", line):
                    found.append(current)
    except OSError:
        pass
    return found


def repo_dirs(cwd):
    # cwd and its parents up to the git repo's root (cwd alone outside a repo).
    dirs, d = [], os.path.abspath(cwd)
    while True:
        dirs.append(d)
        if os.path.exists(os.path.join(d, ".git")):
            return dirs
        parent = os.path.dirname(d)
        if parent == d:
            return [os.path.abspath(cwd)]
        d = parent


def codex_skills(cwd):
    # What the installed Codex reads (its binary names these roots): $CODEX_HOME/skills,
    # its bundled $CODEX_HOME/skills/.system, ~/.agents/skills, a project's .agents/skills
    # (and .codex/skills), and the skills of enabled plugins in $CODEX_HOME/plugins/cache.
    found = skills_in(os.path.join(CODEX_HOME, "skills"), "personal", "Personal")
    found += skills_in(os.path.join(CODEX_HOME, "skills", ".system"), "personal", "System")
    found += skills_in(os.path.join(HOME, ".agents", "skills"), "personal", "Personal")
    if cwd:
        name = os.path.basename(os.path.normpath(cwd))
        found += skills_in(os.path.join(cwd, ".codex", "skills"), "project", name)
        for d in repo_dirs(cwd):
            if os.path.normcase(d) != os.path.normcase(HOME):
                found += skills_in(os.path.join(d, ".agents", "skills"), "project", name)
    for pid in codex_enabled_plugins():
        name, _, market = pid.partition("@")
        path = newest_dir(os.path.join(CODEX_HOME, "plugins", "cache", market, name))
        if path:
            found += skills_in(os.path.join(path, "skills"), "plugin", name)
    return found


def sort_skills(found):
    return sorted(found, key=lambda s: (SOURCE_ORDER.get(s["source"], 9), s["name"].lower(), s["path"]))


def claude_skill_catalog(exe, cwd):
    # The skills in the marketplaces' plugins not installed yet, for the Skills
    # tab's Browse: read from the marketplaces Claude Code keeps on disk
    # (~/.claude/plugins/marketplaces/<name>), where a plugin's files sit when its
    # source is a path in the marketplace. Plugins hosted elsewhere (a url or
    # another repo) aren't on disk until installed: counted as `elsewhere`.
    installed = {str(p.get("id") or "") for p in claude_installed_plugins(exe, cwd)[0]}
    found, elsewhere = [], 0
    root = os.path.join(HOME, ".claude", "plugins", "marketplaces")
    for mdir in sorted(glob.glob(os.path.join(glob.escape(root), "*"))):
        mj = next((f for f in (os.path.join(mdir, ".claude-plugin", "marketplace.json"), os.path.join(mdir, ".cursor-plugin", "marketplace.json")) if os.path.isfile(f)), None)
        data = read_json(mj) if mj else None
        if not isinstance(data, dict):
            continue
        market = str(data.get("name") or os.path.basename(mdir))
        for p in data.get("plugins") or []:
            if not isinstance(p, dict) or not p.get("name"):
                continue
            pid = f"{p['name']}@{market}"
            if pid in installed:
                continue
            src = p.get("source")
            if not isinstance(src, str):
                elsewhere += 1
                continue
            pdir = os.path.normpath(os.path.join(mdir, src))
            if not under(pdir, mdir):
                continue
            for sk in skills_in(os.path.join(pdir, "skills"), "catalog", str(p["name"])):
                sk.update({"plugin": pid, "marketplace": market, "pluginDescription": str(p.get("description") or "")})
                found.append(sk)
    return sorted(found, key=lambda x: (x["name"].lower(), x["plugin"])), elsewhere


def cmd_skills(opts):
    cwd = opts.get("cwd")
    claude, codex = find_cli("claude"), find_cli("codex")
    catalog, elsewhere = claude_skill_catalog(claude, cwd) if claude else ([], 0)
    mine = sort_skills(claude_skills(claude, cwd)) if claude else []
    off = skill_overrides()
    for sk in mine:
        sk["key"] = skill_key(sk)
        sk["off"] = off.get(sk["key"]) == "off" or off.get(sk["name"]) == "off"
    return {"claude": {"skills": mine, "catalog": catalog, "elsewhere": elsewhere} if claude else None,
            "codex": {"skills": sort_skills(codex_skills(cwd))} if codex else None}


# ---- plugins ----

def cache_path(agent):
    return os.path.join(CACHE, f"{agent}-plugins.json")


def read_cache(agent):
    # The cached catalog when it's younger than CACHE_AGE.
    try:
        if time.time() - os.path.getmtime(cache_path(agent)) < CACHE_AGE:
            return read_json(cache_path(agent))
    except OSError:
        pass
    return None


def write_cache(agent, data):
    try:
        os.makedirs(CACHE, exist_ok=True)
        tmp = cache_path(agent) + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f)
        os.replace(tmp, cache_path(agent))
    except OSError:
        pass


def drop_caches():
    try:
        os.remove(cache_path("claude"))
    except OSError:
        pass


def has_counts(path, manifest):
    # What's in a plugin's install folder: skills, commands, agents, MCP servers, hooks.
    def count(pattern):
        return len([p for p in glob.glob(os.path.join(glob.escape(path), *pattern)) if os.path.isfile(p)])

    servers = set()
    mcp = read_json(os.path.join(path, ".mcp.json"))
    if isinstance(mcp, dict):
        servers |= set((mcp.get("mcpServers") if isinstance(mcp.get("mcpServers"), dict) else mcp).keys())
    inline = manifest.get("mcpServers")
    if isinstance(inline, str):
        inline = read_json(os.path.join(path, inline))
        inline = inline.get("mcpServers", inline) if isinstance(inline, dict) else None
    if isinstance(inline, dict):
        servers |= set(inline.keys())
    return {"skills": count(("skills", "*", "SKILL.md")), "commands": count(("commands", "*.md")), "agents": count(("agents", "*.md")),
            "mcp": len(servers), "hooks": os.path.isdir(os.path.join(path, "hooks")) or bool(manifest.get("hooks"))}


def split_id(pid):
    name, _, market = str(pid or "").rpartition("@")
    return (name, market) if name else (market, "")


def as_int(v):
    try:
        return int(v) if v is not None and not isinstance(v, bool) else None
    except (TypeError, ValueError):
        return None


def describe(p):
    i = p.get("interface") if isinstance(p.get("interface"), dict) else {}
    return str(p.get("description") or i.get("shortDescription") or i.get("longDescription") or "")


def installed_entry(p, manifest_dir, catalog_desc, default_path=None):
    # An INSTALLED from one entry of a CLI's installed list.
    pid = str(p.get("id") or p.get("pluginId") or "")
    name, market = split_id(pid)
    name = str(p.get("name") or name)
    market = str(p.get("marketplaceName") or p.get("marketplace") or market)
    pid = pid if "@" in pid else f"{name}@{market}" if market else name
    path = p.get("installPath") or p.get("installedPath")
    if not path and default_path:
        path = default_path(name, market)
    manifest = (read_json(os.path.join(path, manifest_dir, "plugin.json")) if path else None) or {}
    manifest = manifest if isinstance(manifest, dict) else {}
    return {"id": pid, "name": name, "marketplace": market, "version": str(p.get("version") or p.get("localVersion") or manifest.get("version") or ""),
            "scope": str(p.get("scope") or ""), "enabled": bool(p.get("enabled", True)),
            "description": str(manifest.get("description") or describe(p) or catalog_desc.get(pid, "")),
            "has": has_counts(path, manifest) if path and os.path.isdir(path) else {"skills": 0, "commands": 0, "agents": 0, "mcp": 0, "hooks": False}}


def available_entry(p, market=""):
    pid = str(p.get("pluginId") or p.get("id") or "")
    name, m = split_id(pid)
    name = str(p.get("name") or name)
    market = str(p.get("marketplaceName") or p.get("marketplace") or market or m)
    return {"id": pid if "@" in pid else f"{name}@{market}" if market else name, "name": name, "marketplace": market,
            "description": describe(p), "installs": as_int(p.get("installCount", p.get("installs"))),
            "version": str(p["version"]) if p.get("version") is not None else None}


def pick(available, installed_ids, query, limit):
    # Not installed, every query word in the name or description, most installed first.
    words = (query or "").lower().split()
    hits = [a for a in available if a["id"] not in installed_ids and all(w in (a["name"] + " " + a["description"]).lower() for w in words)]
    hits.sort(key=lambda a: (-(a["installs"] or 0), a["name"].lower(), a["id"]))
    return hits[:limit], len(hits)


def markets(data):
    # MARKET entries from a `plugin marketplace list --json`: a list, a {"marketplaces": [...]}
    # or a {name: {...}} map; "source" may be a string or a {source, repo, url} object.
    if isinstance(data, dict):
        data = data.get("marketplaces", data)
    if isinstance(data, dict):
        data = [dict(v, name=k) if isinstance(v, dict) else {"name": k} for k, v in data.items()]
    out = []
    for m in data if isinstance(data, list) else []:
        if not isinstance(m, dict):
            continue
        src = m.get("source")
        repo = m.get("repo") or m.get("url")
        if isinstance(src, dict):
            repo = repo or src.get("repo") or src.get("url")
            src = src.get("source") or src.get("type")
        out.append({"name": str(m.get("name") or ""), "source": str(src or m.get("sourceType") or m.get("path") or m.get("root") or ""),
                    "repo": str(repo) if repo else None})
    return out


def claude_plugins(exe, query, limit, refresh):
    cached = None if refresh else read_cache("claude")
    errors, fresh_installed = [], None
    if cached is None:
        with ThreadPoolExecutor(2) as pool:
            cat = pool.submit(call_json, exe, ["plugin", "list", "--available", "--json"], None, 120)
            mk = pool.submit(call_json, exe, ["plugin", "marketplace", "list", "--json"], None, 30)
            (catalog, err), (mlist, merr) = cat.result(), mk.result()
        errors += [e for e in (err, merr) if e]
        if err is None:
            fresh_installed = plugin_items(catalog)  # None: not in this answer, asked for below
            write_cache("claude", {"catalog": catalog, "marketplaces": mlist if merr is None else None})
    else:
        catalog, mlist = cached.get("catalog"), cached.get("marketplaces")
        if mlist is None:
            mlist, merr = call_json(exe, ["plugin", "marketplace", "list", "--json"], None, 30)
            errors += [merr] if merr else []
    if fresh_installed is None and catalog is not None:
        data, err = call_json(exe, ["plugin", "list", "--json"], None, 30)  # installed: always fresh
        errors += [err] if err else []
        fresh_installed = plugin_items(data) or []
    raw = (catalog or {}).get("available") if isinstance(catalog, dict) else None
    available = [available_entry(p) for p in raw or [] if isinstance(p, dict)]
    desc = {a["id"]: a["description"] for a in available}
    installed = [installed_entry(p, ".claude-plugin", desc) for p in fresh_installed or []]
    hits, total = pick(available, {i["id"] for i in installed}, query, limit)
    out = {"installed": installed, "available": hits, "total": total, "marketplaces": markets(mlist), "manage": True}
    if errors:
        out["error"] = errors[0]
    return out


def codex_items(data, installed_only):
    # Plugin entries from `codex plugin list [--available] --json`, whatever its shape: a list,
    # {plugins|installed|available: [...]} or {marketplaces: [{name, plugins: [...]}]}.
    # Each comes back as (entry, marketplace, installed?).
    out = []

    def take(items, market, installed):
        for p in items if isinstance(items, list) else []:
            if isinstance(p, dict):
                flag = p.get("installed")
                out.append((p, market, flag if isinstance(flag, bool) else installed))

    if isinstance(data, list):
        take(data, "", installed_only or None)
    elif isinstance(data, dict):
        take(data.get("plugins"), "", installed_only or None)
        take(data.get("installed"), "", True)
        take(data.get("available"), "", None)
        for m in data.get("marketplaces") or []:
            if isinstance(m, dict):
                take(m.get("plugins"), str(m.get("name") or ""), installed_only or None)
    else:
        return None
    return out


def codex_cache_dir(name, market):
    return newest_dir(os.path.join(CODEX_HOME, "plugins", "cache", market, name))


def codex_plugins(exe):
    # Codex's installed plugins and its marketplaces. Its catalog isn't listed: `codex plugin
    # list --available --json` takes about two minutes, has no descriptions or install counts,
    # and holds up the other listings while it runs. Codex's own /plugins browses and installs,
    # so "manage" is False: the panel shows these and offers no buttons. Null when this Codex
    # can't list plugins as JSON (an older one without the command).
    mine, ierr = call_json(exe, ["plugin", "list", "--json"], None, 30)
    if mine is None and "timed out" not in (ierr or ""):
        return None
    mlist, merr = call_json(exe, ["plugin", "marketplace", "list", "--json"], None, 30)
    installed = [installed_entry(dict(p, marketplaceName=p.get("marketplaceName") or m), ".codex-plugin", {}, codex_cache_dir)
                 for p, m, inst in codex_items(mine, True) or [] if inst is not False]
    out = {"installed": installed, "available": [], "total": 0, "marketplaces": markets(mlist), "manage": False}
    errors = [e for e in (ierr, merr) if e]
    if errors:
        out["error"] = errors[0]
    return out


def cmd_plugins(opts):
    try:
        limit = max(0, int(opts.get("limit") or 40))
    except ValueError:
        limit = 40
    query, refresh = opts.get("query") or "", bool(opts.get("refresh"))
    claude, codex = find_cli("claude"), find_cli("codex")
    with ThreadPoolExecutor(2) as pool:
        a = pool.submit(claude_plugins, claude, query, limit, refresh) if claude else None
        b = pool.submit(codex_plugins, codex) if codex else None
        return {"claude": a.result() if a else None, "codex": b.result() if b else None}


# ---- MCP servers ----

def claude_mcp_sources(cwd):
    # Which config file names each server: project (.mcp.json), local (~/.claude.json's
    # projects[cwd]), user (~/.claude.json's top level).
    sources = {}
    cfg = read_json(os.path.join(HOME, ".claude.json")) or {}
    for name in (cfg.get("mcpServers") or {}) if isinstance(cfg.get("mcpServers"), dict) else {}:
        sources[name] = "user"
    if cwd:
        projects = cfg.get("projects") if isinstance(cfg.get("projects"), dict) else {}
        for key in {os.path.abspath(cwd), os.path.realpath(cwd), cwd.rstrip("/\\") or cwd}:
            for name in ((projects.get(key) or {}).get("mcpServers") or {}):
                sources[name] = "local"
        for name in ((read_json(os.path.join(cwd, ".mcp.json")) or {}).get("mcpServers") or {}):
            sources[name] = "project"
    return sources


def claude_status(text):
    t = text.lower()
    if "disabled" in t:
        return "disabled"
    if "needs auth" in t or "authenticat" in t:
        return "needs-auth"
    if "failed" in t or "error" in t:
        return "failed"
    if "pending" in t:
        return "pending"
    if "connected" in t:
        return "connected"
    return "unknown"


def parse_claude_mcp(text, sources):
    # One SERVER per `name: target - <symbol> status` line of `claude mcp list`.
    servers = []
    for line in text.splitlines():
        line = line.strip()
        if ": " not in line or " - " not in line:
            continue
        name, rest = line.split(": ", 1)
        if " - " not in rest:
            continue
        target, status = rest.rsplit(" - ", 1)
        target, transport = target.strip(), ""
        m = re.search(r"\s*\((HTTP|SSE)\)$", target, re.I)
        if m:
            target, transport = target[:m.start()], m.group(1).lower()
        transport = transport or ("http" if target.startswith("http") else "stdio")
        note = re.sub(r"^[^A-Za-z0-9]+", "", status).strip()
        state = claude_status(note)
        if name.startswith("claude.ai "):
            source = "claude.ai"
        elif name.startswith("plugin:"):
            source = "plugin"
        else:
            source = sources.get(name, "")
        web = transport in ("http", "sse")
        servers.append({"name": name, "target": target, "transport": transport, "status": state, "note": note, "source": source,
                        "login": web or source == "claude.ai", "logout": web and state == "connected" and source != "claude.ai",
                        "remove": source in ("user", "local", "project")})
    return servers


def claude_mcp(exe, cwd):
    code, out, err = call(exe, ["mcp", "list"], cwd, 60)
    if code is None or code != 0:
        why = f"{err}." if code is None else f"failed (exit {code}): {last_line(err or out)}"
        return {"servers": [], "error": f"`claude mcp list` {why}"}
    servers = parse_claude_mcp(out, claude_mcp_sources(cwd))
    off = set(mcp_disabled(cwd))
    for sv in servers:
        sv["off"] = sv.get("name") in off
        sv["switch"] = bool(cwd)
    return {"servers": servers}


CLAUDE_JSON = os.path.join(HOME, ".claude.json")


def mcp_disabled(cwd):
    # The servers switched off in a folder, as Claude Code's /mcp keeps them:
    # ~/.claude.json projects[<folder>].disabledMcpServers.
    data = read_json(CLAUDE_JSON)
    proj = ((data or {}).get("projects") or {}).get(os.path.normpath(cwd)) if cwd else None
    v = (proj or {}).get("disabledMcpServers")
    return [x for x in v if isinstance(x, str)] if isinstance(v, list) else []


def set_mcp(cwd, name, on):
    # Switches a server on or off in a folder, as /mcp does: only that folder's
    # disabledMcpServers changes. The file is read right before and replaced in one
    # go, its mode kept; then read again, since a running session can write it too.
    if not cwd:
        return {"ok": False, "code": 1, "out": "", "err": "No folder: servers switch off per project."}
    key = os.path.normpath(cwd)
    try:
        with open(CLAUDE_JSON, encoding="utf-8") as f:
            data = json.load(f)
        mode = os.stat(CLAUDE_JSON).st_mode & 0o777
    except (OSError, ValueError) as e:
        return {"ok": False, "code": 1, "out": "", "err": f"Can't read {CLAUDE_JSON}: {e}"}
    proj = data.setdefault("projects", {}).setdefault(key, {})
    off = [x for x in proj.get("disabledMcpServers") or [] if isinstance(x, str)]
    off = [x for x in off if x != name] if on else (off if name in off else off + [name])
    proj["disabledMcpServers"] = off
    tmp = CLAUDE_JSON + ".over9k-tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    os.chmod(tmp, mode)
    os.replace(tmp, CLAUDE_JSON)
    time.sleep(1.5)
    if (name in mcp_disabled(cwd)) == on:
        return {"ok": False, "code": 1, "out": "", "err": "A running Claude Code wrote over it: use /mcp in the session to switch it."}
    return {"ok": True, "code": 0, "out": f"{name}: {'on' if on else 'off'} in {key}", "err": ""}


def system_dirs():
    # Folders apps install into (the ChatGPT app's bundled servers live there), not package managers' bin folders.
    if os.name == "nt":
        dirs = [os.environ[k] for k in ("ProgramFiles", "ProgramFiles(x86)", "ProgramW6432") if os.environ.get(k)]
        if os.environ.get("LOCALAPPDATA"):
            dirs.append(os.path.join(os.environ["LOCALAPPDATA"], "Programs"))
        return dirs
    return ["/usr/lib", "/usr/libexec", "/usr/share", "/opt", "/Applications", "/System", "/Library", "/snap"]


def bundled(path):
    if not path or not os.path.isabs(path):
        return False
    if under(path, "/opt/homebrew") or under(path, "/opt/local"):
        return False
    return under(path, os.path.join(CODEX_HOME, "plugins")) or any(under(path, d) for d in system_dirs())


def codex_server(s):
    t = s.get("transport") if isinstance(s.get("transport"), dict) else {}
    kind = str(t.get("type") or "").lower()
    transport = "stdio" if kind == "stdio" else "sse" if "sse" in kind else "http" if "http" in kind else ""
    target = t.get("url") or " ".join([str(t.get("command") or "")] + [str(a) for a in t.get("args") or []]).strip()
    auth = re.sub(r"[^a-z]", "", str(s.get("auth_status") or "").lower())  # not_logged_in -> notloggedin, o_auth -> oauth
    words = {"unsupported": "No sign-in needed", "notloggedin": "Not logged in", "oauth": "Logged in (OAuth)", "bearertoken": "Bearer token"}
    if not s.get("enabled", True):
        status, note = "disabled", str(s.get("disabled_reason") or "Disabled")
    elif auth == "notloggedin":
        status, note = "needs-auth", words[auth]
    else:
        status, note = "unknown", words.get(auth, str(s.get("auth_status") or ""))
    plugin = bundled(t.get("command")) or bundled(t.get("cwd"))
    return {"name": str(s.get("name") or ""), "target": str(target), "transport": transport, "status": status, "note": note,
            "source": "plugin" if plugin else "user", "login": bool(auth) and auth != "unsupported", "logout": auth == "oauth", "remove": not plugin}


def codex_mcp(exe, cwd):
    data, err = call_json(exe, ["mcp", "list", "--json"], cwd, 30)
    if err:
        return {"servers": [], "error": err}
    data = data.get("servers", data.get("mcp_servers")) if isinstance(data, dict) else data
    return {"servers": [codex_server(s) for s in data or [] if isinstance(s, dict)]}


def cmd_mcp(opts):
    cwd = opts.get("cwd")
    claude, codex = find_cli("claude"), find_cli("codex")
    with ThreadPoolExecutor(2) as pool:
        a = pool.submit(claude_mcp, claude, cwd) if claude else None
        b = pool.submit(codex_mcp, codex, cwd) if codex else None
        return {"claude": a.result() if a else None, "codex": b.result() if b else None}


# ---- do / run: the panel's buttons ----

def one_arg(rest):
    return len(rest) == 1 and rest[0] and not rest[0].startswith("-")


def allowed_do(agent, args):
    # The only commands `do` runs.
    if agent == "claude" and args[:1] == ["plugin"]:
        if args[1:2] and args[1] in ("install", "uninstall", "enable", "disable", "update"):
            return one_arg(args[2:])
        if args[1:2] == ["marketplace"] and args[2:3] and args[2] in ("add", "remove", "update"):
            return not args[3:] or one_arg(args[3:])
        return False
    if agent in ("claude", "codex") and args[:1] == ["mcp"]:
        if args[1:2] == ["add"]:
            return len(args) > 2
        return args[1:2] in (["remove"], ["logout"]) and one_arg(args[2:])
    return False


def allowed_run(agent, args):
    # The only commands `run` runs: a sign-in, or a plugin install that `do` couldn't finish.
    if agent not in ("claude", "codex"):
        return False
    if args[:2] == ["mcp", "login"]:
        rest = [a for a in args[2:] if a != "--no-browser"]
        return one_arg(rest) and args[2:].count("--no-browser") <= 1
    return agent == "claude" and args[:2] == ["plugin", "install"] and one_arg(args[2:])


def take_options(argv, names, flags=()):
    # Leading --name value / --flag options, then the rest.
    opts, i = {}, 0
    while i < len(argv) and argv[i].startswith("--") and (argv[i][2:] in names or argv[i][2:] in flags):
        key = argv[i][2:]
        if key in flags:
            opts[key], i = True, i + 1
        else:
            opts[key], i = (argv[i + 1] if i + 1 < len(argv) else ""), i + 2
    return opts, argv[i:]


def trim(text):
    return (text or "").strip()[-2000:]


SETTINGS = os.path.join(HOME, ".claude", "settings.json")


def skill_key(sk):
    # A skill's name in Claude Code's skillOverrides: a plugin's as "plugin:skill".
    return f"{sk['from']}:{sk['name']}" if sk.get("source") == "plugin" and sk.get("from") else sk["name"]


def skill_overrides():
    data = read_json(SETTINGS)
    o = data.get("skillOverrides") if isinstance(data, dict) else None
    return o if isinstance(o, dict) else {}


def set_skill(name, on):
    # Turns a skill off ("off" under skillOverrides in ~/.claude/settings.json) or
    # back on (the entry goes). Nothing else in the file changes.
    try:
        with open(SETTINGS, encoding="utf-8") as f:
            data = json.load(f)
    except FileNotFoundError:
        data = {}
    except (OSError, ValueError) as e:
        return {"ok": False, "code": 1, "out": "", "err": f"Can't read {SETTINGS}: {e}"}
    o = data.get("skillOverrides") if isinstance(data.get("skillOverrides"), dict) else {}
    if on:
        o.pop(name, None)
    else:
        o[name] = "off"
    if o:
        data["skillOverrides"] = o
    else:
        data.pop("skillOverrides", None)
    os.makedirs(os.path.dirname(SETTINGS), exist_ok=True)
    with open(SETTINGS + ".over9k-tmp", "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")
    os.replace(SETTINGS + ".over9k-tmp", SETTINGS)
    return {"ok": True, "code": 0, "out": f"{name}: {'on' if on else 'off'}", "err": ""}


def cmd_do(argv):
    opts, rest = take_options(argv, ("cwd",), ("dry",))
    agent, args = (rest[0] if rest else ""), rest[1:]

    def refuse(why):
        return {"ok": False, "code": -1, "out": "", "err": why}

    # MCP servers on and off in a folder: as /mcp, no CLI command for it.
    if agent == "claude" and len(args) == 4 and args[:2] == ["mcp", "switch"] and args[2] in ("on", "off") and args[3]:
        return set_mcp(opts.get("cwd"), args[3], args[2] == "on")
    # Claude Code's skills on and off: a setting, no CLI command for it.
    if agent == "claude" and len(args) == 3 and args[0] == "skill" and args[1] in ("on", "off") and args[2]:
        return set_skill(args[2], args[1] == "on")

    if agent not in ("claude", "codex"):
        return refuse(f"Unknown agent {agent!r}: only claude or codex.")
    if not allowed_do(agent, args):
        return refuse(f"Not allowed: {agent} {' '.join(args)}")
    exe = find_cli(agent)
    if not exe:
        return refuse(f"{agent} isn't installed (not found on PATH or in the usual folders).")
    cwd = opts.get("cwd") or None
    if cwd and not os.path.isdir(cwd):
        return refuse(f"No such folder: {cwd}")
    if opts.get("dry"):
        line = subprocess.list2cmdline([exe] + args) if os.name == "nt" else shlex.join([exe] + args)
        return {"ok": True, "code": 0, "out": line, "err": ""}
    code, out, err = call(exe, args, cwd, 180)
    if code is None:
        return {"ok": False, "code": -1, "out": trim(out), "err": trim(f"{agent} {' '.join(args)}: {err}")}
    if code == 0 and args[:1] == ["plugin"]:
        drop_caches()
    return {"ok": code == 0, "code": code, "out": trim(out), "err": trim(err)}


def cmd_run(argv):
    # Attached to the terminal it runs in; prints no JSON.
    opts, rest = take_options(argv, ("cwd",))
    agent, args = (rest[0] if rest else ""), rest[1:]
    exe = find_cli(agent) if agent in ("claude", "codex") else None
    code = 1
    if not allowed_run(agent, args):
        print(f"Not allowed: {' '.join(rest)}")
    elif not exe:
        print(f"{agent} isn't installed (not found on PATH or in the usual folders).")
    else:
        cwd = opts.get("cwd") if opts.get("cwd") and os.path.isdir(opts["cwd"]) else HOME
        sys.stdout.flush()
        try:
            code = subprocess.call([exe] + args, cwd=cwd, env=cli_env(exe), timeout=3600)
        except subprocess.TimeoutExpired:
            print("\nGave up after an hour.")
            code = 1
        except KeyboardInterrupt:
            code = 130
        except Exception as e:
            print(f"Couldn't run {agent}: {e}")
            code = 1
        if code == 0 and args[:1] == ["plugin"]:
            drop_caches()
    print()
    print("Done." if code == 0 else f"Failed (exit {code}).")
    print("Press Enter to close.")
    sys.stdout.flush()
    try:
        input()
    except (EOFError, KeyboardInterrupt):
        pass


# ---- main ----

def main(argv):
    command, rest = (argv[0] if argv else ""), argv[1:]
    if command == "run":
        cmd_run(rest)
        return None
    if command == "do":
        return cmd_do(rest)
    if command == "skills":
        return cmd_skills(take_options(rest, ("cwd",))[0])
    if command == "plugins":
        return cmd_plugins(take_options(rest, ("query", "limit"), ("refresh",))[0])
    if command == "mcp":
        return cmd_mcp(take_options(rest, ("cwd",))[0])
    return {"error": f"Unknown command {command!r}: skills, plugins, mcp, do or run."}


if __name__ == "__main__":
    try:
        result = main(sys.argv[1:])
    except Exception as e:  # never a traceback: the panel reads JSON
        result = {"ok": False, "code": -1, "out": "", "err": f"extensions.py: {e}"} if sys.argv[1:2] == ["do"] else {"error": f"extensions.py: {e}"}
    if result is not None:
        sys.stdout.write(json.dumps(result) + "\n")
