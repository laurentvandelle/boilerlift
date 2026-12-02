#!/usr/bin/env python3
"""Read and write boilerlift product cards: issues in the repo, items in GitHub project 3.

Every command that sets a card's board Status (create, update, status) also sets the issue's native
GitHub status to match: board Ready is native Todo, any other Status is the native status of the same
name. A native update GitHub refuses leaves the board Status set and adds a "warnings" entry.

Subcommands:
  context                          check gh auth, print the project's Card type and Status options
  read   --issue N                 print an issue and its Type/Status in the project
  search --query Q [--limit N]     read-only: product cards (Card type set in project 3) matching Q, open and
                                   closed, newest first, at most 20; each with number, title, type, status,
                                   state, close reason and body
  create --type T --title X --body-file F [--parent N] [--dry-run]
                                   create the issue, add it to the project, Card type=T, Status=Ready;
                                   with --parent, attach it as a sub-issue of issue N
  update --issue N --type T --title X --body-file F [--dry-run]
                                   rewrite an existing card in place, add it to the project if missing,
                                   Card type=T, Status=Ready only when Status is empty or Backlog
  link   --parent N --issue M [--dry-run]
                                   attach issue M as a sub-issue of issue N (finishes a create that failed there)
  block  --issue M --blocked-by N[,K] [--dry-run]
                                   mark issue M as blocked by issues N and K (GitHub shows M as blocking on their side);
                                   links that already exist are skipped
  triage --issue N --cards 35,36 [--dry-run]
                                   comment the cards on parent issue N, then archive its board item
  close  --issue N --reason "not planned"|duplicate [--duplicate-of M] --comment-file F [--dry-run]
                                   close an issue that gets no card, with a one-line reason; first adds the
                                   label duplicate (reason duplicate) or wontfix (reason not planned)
  status --issue N --status S [--only-from A,B] [--settle] [--dry-run]
                                   set the card's Status; skipped when the current Status is not in --only-from
                                   (the native status is still set from the current Status); with --settle,
                                   read it again and set it again each time a board rule moved it, and
                                   exit 7 when it never stays put (--only-from is checked once, before, and
                                   a card already at S is settled, not skipped)
  sync-native [--dry-run]          set the native status of every open product card whose native status
                                   differs from its board Status; changes nothing else
  setup-type-field [--dry-run]     create the single-select field "Card type" (run only after the user agrees)

--issue, --parent, --cards, --blocked-by and --duplicate-of take a number, #N, or an issue URL of the repository.
A card's kind is its Card type field, never a label: create and update leave labels alone.
close adds its label only when it exists in the repository: a missing one is skipped, the issue is
still closed, and the JSON carries "warnings" (for example "label wontfix missing").

Examples:
  card.py context
  card.py search --query "deploy diff"
  card.py create --type story --title "Add lift diff command" --body-file /tmp/card1.md

stdout: one JSON object.  stderr: a single "error:" line on failure.
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import re
import sys
import time
from pathlib import Path

OWNER = "laurentvandelle"
PROJECT = 3
REPO = "laurentvandelle/boilerlift"
TYPES = ["story", "tech story", "bug", "investigation"]
READY = "Ready"  # a created card has passed the Definition of Ready
BACKLOG = "Backlog"
# board Status -> native issue status, by lowercase name; a Status missing here keeps its own name
NATIVE_BY_BOARD = {"ready": "Todo"}
# GitHub reserves the field name "Type" (issue types), so the project field is "Card type"
TYPE_FIELD = "Card type"
CLOSE_REASONS = ["not planned", "duplicate"]
# native GitHub label added to an issue closed with no card
CLOSE_LABELS = {"not planned": "wontfix", "duplicate": "duplicate"}
# search: issues read from GitHub before keeping only cards, and the most cards returned
SEARCH_FETCH, SEARCH_MAX = 100, 20
# board rules move a Status asynchronously ("Item added to project" sets Backlog on a fresh card,
# "Pull request linked to issue" sets In review once a PR opens), so the Status is checked again
SETTLE_TRIES, SETTLE_DELAY = 3, 3.0

EXIT_CODES = """\
exit 0  success (or a dry-run)
exit 2  usage error, or gh missing
exit 3  gh not authenticated, or token lacks the project scope
exit 4  not found: issue, project, Card type field, a Card type option or the Ready status option
exit 5  an open issue already has this title (create only)
exit 6  a gh call failed (a create that fails after the issue exists names its URL and the command to finish it)
exit 7  status --settle: the Status never stayed put (a board rule kept moving it)"""


class Fail(Exception):
    def __init__(self, code: int, message: str):
        super().__init__(message)
        self.code = code


def gh(*args: str, parse: bool = True):
    proc = subprocess.run(["gh", *args], capture_output=True, text=True)
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout).strip().removeprefix("error: ").replace("\n", " ")
        if "auth login" in err or "not logged" in err.lower():
            raise Fail(3, f"{err} -- run: gh auth login, then gh auth refresh -s project")
        if "missing required scopes" in err or "required scopes" in err:
            raise Fail(3, "gh token lacks the project scope -- run: gh auth refresh -s project")
        if "Could not resolve to an Issue" in err:
            raise Fail(4, f"issue not found in {REPO}")
        raise Fail(6, f"gh {' '.join(args[:3])} failed: {err}")
    return json.loads(proc.stdout) if parse and proc.stdout.strip() else proc.stdout


def project() -> dict:
    view = gh("project", "view", str(PROJECT), "--owner", OWNER, "--format", "json")
    fields = gh("project", "field-list", str(PROJECT), "--owner", OWNER, "--format", "json", "--limit", "50")
    by_name = {f["name"]: f for f in fields.get("fields", [])}

    def options(name: str):
        f = by_name.get(name)
        if not f:
            return None
        # match option names case-insensitively, so "Story" set by hand in the UI still works
        return {"id": f["id"], "options": {o["name"].lower(): o["id"] for o in f.get("options", [])}}

    return {"id": view["id"], "url": view.get("url"), "title": view.get("title"),
            "type": options(TYPE_FIELD), "status": options("Status")}


def check(p: dict, card_type: str | None = None) -> None:
    if p["type"] is None:
        raise Fail(4, f'project has no "{TYPE_FIELD}" field -- ask the user, then run setup-type-field')
    missing = [t for t in TYPES if t not in p["type"]["options"]]
    if p["status"] is None or READY.lower() not in p["status"]["options"]:
        avail = sorted(p["status"]["options"]) if p["status"] else []
        raise Fail(4, f'Status option "{READY}" missing; available: {avail} -- the user adds it in the project settings')
    if missing:
        raise Fail(4, f'Type options missing: {missing} -- the user adds them in the project settings')


def issue_number(ref: str) -> int:
    """12, #12 or https://github.com/<REPO>/issues/12 -> 12."""
    ref = ref.strip()
    m = re.fullmatch(r"#?(\d+)", ref) or re.fullmatch(
        rf"https://github\.com/{re.escape(REPO)}/issues/(\d+)/?(?:[?#].*)?", ref)
    if not m:
        raise Fail(2, f"not an issue of {REPO}: {ref!r} -- pass a number, #N or its URL")
    return int(m.group(1))


def status_allowed(current: str | None, only_from: list[str]) -> bool:
    """A card with no Status yet can always be set; otherwise its Status must be listed."""
    if not only_from or not current:
        return True
    return current.lower() in {s.lower() for s in only_from}


def blockers_to_add(issue: int, wanted: list[int], existing: list[int]) -> list[int]:
    """The blockers of `issue` still to link, in the given order, without repeats or existing links."""
    if not wanted:
        raise Fail(2, "--blocked-by needs at least one issue")
    if issue in wanted:
        raise Fail(2, f"issue #{issue} cannot block itself")
    todo: list[int] = []
    for n in wanted:
        if n not in existing and n not in todo:
            todo.append(n)
    return todo


def triage_comment(cards: list[int]) -> str:
    lines = "\n".join(f"- #{n}" for n in cards)
    noun = "card" if len(cards) == 1 else "cards"
    return (f"Triaged into product {noun}:\n\n{lines}\n\n"
            "This issue closes on its own once every card above is closed.")


def close_label(reason: str) -> str:
    return CLOSE_LABELS[reason]


def present_labels(wanted: list[str], existing: list[str]) -> tuple[list[str], list[str]]:
    """(labels that exist in the repository, one warning per label that does not)."""
    have = {l.lower() for l in existing}
    keep = [l for l in wanted if l.lower() in have]
    return keep, [f"label {l} missing" for l in wanted if l.lower() not in have]


def repo_labels() -> list[str]:
    return [l["name"] for l in gh("label", "list", "--repo", REPO, "--json", "name", "--limit", "200")]


ITEM_QUERY = """
query($owner:String!,$name:String!,$num:Int!){repository(owner:$owner,name:$name){issue(number:$num){
 id number databaseId title body url state stateReason author{login} labels(first:30){nodes{name}}
 status{name}
 parent{number url}
 blockedBy(first:50){nodes{number}}
 closedByPullRequestsReferences(first:10,includeClosedPrs:false){nodes{url state headRefName}}
 projectItems(first:20){nodes{id project{number owner{... on User{login}}}
  fieldValues(first:30){nodes{... on ProjectV2ItemFieldSingleSelectValue{name field{... on ProjectV2SingleSelectField{name}}}}}}}}}}
"""


def read_issue(num: int) -> dict:
    owner, name = REPO.split("/")
    data = gh("api", "graphql", "-f", f"query={ITEM_QUERY}", "-f", f"owner={owner}", "-f", f"name={name}", "-F", f"num={num}")
    issue = ((data.get("data") or {}).get("repository") or {}).get("issue")
    if not issue:
        raise Fail(4, f"issue #{num} not found in {REPO}")
    item = None
    for node in issue["projectItems"]["nodes"]:
        if node["project"]["number"] == PROJECT and (node["project"]["owner"] or {}).get("login") == OWNER:
            values = {v["field"]["name"]: v["name"] for v in node["fieldValues"]["nodes"] if v.get("field")}
            item = {"id": node["id"], "type": values.get(TYPE_FIELD), "status": values.get("Status")}
    prs = [{"url": n["url"], "branch": n["headRefName"]}
           for n in issue["closedByPullRequestsReferences"]["nodes"] if n["state"] == "OPEN"]
    return {"number": issue["number"], "node_id": issue["id"], "database_id": issue["databaseId"], "title": issue["title"],
            "body": issue["body"], "url": issue["url"], "state": issue["state"],
            "author": (issue["author"] or {}).get("login"), "labels": [l["name"] for l in issue["labels"]["nodes"]],
            "parent": issue["parent"], "blocked_by": [n["number"] for n in issue["blockedBy"]["nodes"]],
            "native_status": (issue.get("status") or {}).get("name"), "open_prs": prs, "project_item": item}


SEARCH_QUERY = """
query($q:String!,$n:Int!){search(query:$q,type:ISSUE,first:$n){nodes{... on Issue{
 number title body url state stateReason createdAt
 projectItems(first:20){nodes{project{number owner{... on User{login}}}
  fieldValues(first:30){nodes{... on ProjectV2ItemFieldSingleSelectValue{name field{... on ProjectV2SingleSelectField{name}}}}}}}}}}}
"""


def search_query(text: str) -> str:
    """The GitHub search string: issues of REPO matching `text`, open and closed, newest first."""
    text = " ".join(text.split())
    if not text:
        raise Fail(2, "--query needs at least one word")
    return f"repo:{REPO} is:issue sort:created-desc {text}"


def close_reason(state: str, reason: str | None) -> str | None:
    """COMPLETED -> "completed", NOT_PLANNED -> "not planned"; None while the issue is open."""
    if state != "CLOSED" or not reason:
        return None
    return reason.lower().replace("_", " ")


def search_cards(nodes: list[dict], limit: int) -> list[dict]:
    """Keep the search results that are cards of project 3, newest first, at most `limit`."""
    cards = []
    for n in nodes:
        if "number" not in (n or {}):
            continue  # a pull request or an empty node
        values = None
        for item in (n.get("projectItems") or {}).get("nodes") or []:
            if item["project"]["number"] == PROJECT and (item["project"]["owner"] or {}).get("login") == OWNER:
                values = {v["field"]["name"]: v["name"] for v in item["fieldValues"]["nodes"] if v.get("field")}
        if not values or not values.get(TYPE_FIELD):
            continue  # untriaged issue, or not on the board
        cards.append({"number": n["number"], "title": n["title"], "url": n["url"], "type": values[TYPE_FIELD],
                      "status": values.get("Status"), "state": n["state"],
                      "close_reason": close_reason(n["state"], n.get("stateReason")),
                      "created_at": n.get("createdAt"), "body": n.get("body") or ""})
    cards.sort(key=lambda c: c["created_at"] or "", reverse=True)
    return cards[:limit]


def set_field(p: dict, item_id: str, field: dict, option: str) -> None:
    gh("project", "item-edit", "--id", item_id, "--project-id", p["id"], "--field-id", field["id"],
       "--single-select-option-id", field["options"][option.lower()], parse=False)


def add_to_project(url: str) -> str:
    # item-add returns the existing item when the issue is already in the project
    return gh("project", "item-add", str(PROJECT), "--owner", OWNER, "--url", url, "--format", "json")["id"]


def settle(wanted: str, read, write, tries: int = SETTLE_TRIES, delay: float = SETTLE_DELAY,
           sleep=time.sleep) -> str | None:
    """Wait, read the Status, and write `wanted` again each time something moved it, up to `tries` times.

    `read()` returns the current Status (or None); `write()` sets `wanted`. After the last write the
    Status is read once more. Returns the last Status read: `wanted` (any case) when it stayed put.
    """
    current = None
    for attempt in range(tries + 1):
        sleep(delay)
        current = read()
        if (current or "").lower() == wanted.lower() or attempt == tries:
            return current
        write()
    return current


def settle_status(p: dict, num: int, wanted: str) -> str | None:
    """Undo the board rules that move a card's Status after a write; returns the final Status."""
    def read():
        return (read_issue(num)["project_item"] or {}).get("status")

    def write():
        item = read_issue(num)["project_item"]
        set_field(p, item["id"] if item else add_to_project(read_issue(num)["url"]), p["status"], wanted)

    return settle(wanted, read, write)


def settled(wanted: str, final: str | None) -> bool:
    return (final or "").lower() == wanted.lower()


def native_for(board: str) -> str:
    """The native issue status that matches a board Status."""
    return NATIVE_BY_BOARD.get(board.lower(), board)


NATIVE_QUERY = """
query($owner:String!,$name:String!){repository(owner:$owner,name:$name){planningStatuses(first:50){nodes{id name}}}}
"""

SET_NATIVE = """
mutation($issue:ID!,$status:ID!){setIssueStatus(input:{issueId:$issue,statusId:$status}){clientMutationId}}
"""

_native_options: dict[str, str] | None = None


def native_options() -> dict[str, str]:
    """The repository's native issue statuses, lowercase name -> id, read once per run."""
    global _native_options
    if _native_options is None:
        owner, name = REPO.split("/")
        data = gh("api", "graphql", "-f", f"query={NATIVE_QUERY}", "-f", f"owner={owner}", "-f", f"name={name}")
        nodes = ((((data.get("data") or {}).get("repository") or {}).get("planningStatuses") or {}).get("nodes")) or []
        _native_options = {n["name"].lower(): n["id"] for n in nodes}
    return _native_options


def native_warning(num: int, want: str, why: str) -> str:
    return f'#{num}: native status not set ({why}) -- set it to "{want}" by hand'


def set_native(num: int, node_id: str, board: str) -> list[str]:
    """Set the issue's native status from its board Status; a refusal becomes a warning, never a failure."""
    want = native_for(board)
    try:
        status_id = native_options().get(want.lower())
        if not status_id:
            return [native_warning(num, want, f'no native status "{want}" in {REPO}')]
        gh("api", "graphql", "-f", f"query={SET_NATIVE}", "-f", f"issue={node_id}", "-f", f"status={status_id}", parse=False)
    except Fail as e:
        return [native_warning(num, want, str(e))]
    return []


def native_drift(items: list[dict]) -> list[dict]:
    """Open product cards of REPO whose native status differs from the one their board Status maps to.

    Each item: {"repo", "state", "type", "board", "native", "number", "url", "node_id"}.
    """
    out = []
    for i in items:
        if i["repo"] != REPO or i["state"] != "OPEN" or not i["type"] or not i["board"]:
            continue
        want = native_for(i["board"])
        if (i["native"] or "").lower() != want.lower():
            out.append({"number": i["number"], "url": i["url"], "node_id": i["node_id"],
                        "board": i["board"], "native": i["native"], "set": want})
    return out


def attach(parent: int, child: int) -> None:
    child_id = read_issue(child)["database_id"]
    gh("api", "-X", "POST", f"repos/{REPO}/issues/{parent}/sub_issues", "-F", f"sub_issue_id={child_id}", parse=False)


def body_of(path: str) -> str:
    f = Path(path)
    if not f.is_file() or not f.read_text().strip():
        raise Fail(2, f"--body-file {path} is missing or empty")
    return f.read_text()


def cmd_context(_a) -> dict:
    p = project()
    check(p)
    return {"repo": REPO, "project": {"url": p["url"], "title": p["title"]},
            "types": sorted(p["type"]["options"]), "statuses": sorted(p["status"]["options"])}


def cmd_read(a) -> dict:
    return read_issue(issue_number(a.issue))


def cmd_search(a) -> dict:
    if not 1 <= a.limit <= SEARCH_MAX:
        raise Fail(2, f"--limit must be between 1 and {SEARCH_MAX}")
    q = search_query(a.query)
    data = gh("api", "graphql", "-f", f"query={SEARCH_QUERY}", "-f", f"q={q}", "-F", f"n={SEARCH_FETCH}")
    nodes = (((data.get("data") or {}).get("search") or {}).get("nodes")) or []
    cards = search_cards(nodes, a.limit)
    return {"query": a.query, "count": len(cards), "cards": cards}


def cmd_create(a) -> dict:
    body = body_of(a.body_file)
    p = project()
    check(p, a.type)
    parent = issue_number(a.parent) if a.parent else None
    if parent:
        read_issue(parent)  # exit 4 before anything is created
    dupes = gh("issue", "list", "--repo", REPO, "--state", "open", "--search", f'"{a.title}" in:title',
               "--json", "number,title,url")
    same = [d for d in dupes if d["title"].strip().lower() == a.title.strip().lower()]
    if same:
        raise Fail(5, f"open issue already titled this way: {same[0]['url']}")
    if a.dry_run:
        return {"dry_run": True, "would_create": {"title": a.title, "type": a.type, "status": READY,
                                                  "native_status": native_for(READY), "parent": parent,
                                                  "body_chars": len(body)}}
    url = gh("issue", "create", "--repo", REPO, "--title", a.title, "--body-file", a.body_file, parse=False).strip().splitlines()[-1]
    num = int(url.rsplit("/", 1)[-1])
    try:
        item = add_to_project(url)
        set_field(p, item, p["type"], a.type)
        set_field(p, item, p["status"], READY)
        settle_status(p, num, READY)
    except Fail as e:
        # the issue exists: finish it with update, not a second create (which would hit exit 5)
        then = f" then: link --parent {parent} --issue {num}" if parent else ""
        raise Fail(e.code, f"issue created at {url} but project fields failed ({e}) -- rerun with: update --issue {num}{then}")
    try:
        warnings = set_native(num, read_issue(num)["node_id"], READY)
    except Fail as e:
        warnings = [native_warning(num, native_for(READY), str(e))]
    if parent:
        try:
            attach(parent, num)
        except Fail as e:
            raise Fail(e.code, f"issue created at {url} but not attached to #{parent} ({e}) -- rerun with: link --parent {parent} --issue {num}")
    return {"created": url, "type": a.type, "status": READY, "native_status": native_for(READY), "parent": parent,
            "warnings": warnings}


def cmd_update(a) -> dict:
    body_of(a.body_file)
    p = project()
    check(p, a.type)
    num = issue_number(a.issue)
    issue = read_issue(num)
    status = (issue["project_item"] or {}).get("status")
    if status and status.lower() == BACKLOG.lower():
        status = None  # a card in Backlog has now passed the Definition of Ready: it moves to Ready
    if a.dry_run:
        return {"dry_run": True, "would_update": issue["url"], "title": a.title, "type": a.type,
                "status": status or READY, "native_status": native_for(status or READY)}
    gh("issue", "edit", str(num), "--repo", REPO, "--title", a.title, "--body-file", a.body_file, parse=False)
    item = add_to_project(issue["url"])
    set_field(p, item, p["type"], a.type)
    if not status:
        set_field(p, item, p["status"], READY)
        status = READY
    warnings = set_native(num, issue["node_id"], status)
    return {"updated": issue["url"], "type": a.type, "status": status, "native_status": native_for(status),
            "warnings": warnings}


def cmd_link(a) -> dict:
    parent, child = issue_number(a.parent), issue_number(a.issue)
    current = read_issue(child)["parent"]
    if current and current["number"] == parent:
        return {"linked": True, "already": True, "parent": parent, "issue": child}
    if a.dry_run:
        return {"dry_run": True, "would_link": {"parent": parent, "issue": child}}
    attach(parent, child)
    return {"linked": True, "parent": parent, "issue": child}


ADD_BLOCKED_BY = """
mutation($issue:ID!,$blocker:ID!){addBlockedBy(input:{issueId:$issue,blockingIssueId:$blocker}){issue{number}}}
"""


def cmd_block(a) -> dict:
    num = issue_number(a.issue)
    wanted = [issue_number(b) for b in a.blocked_by.split(",") if b.strip()]
    issue = read_issue(num)
    todo = blockers_to_add(num, wanted, issue["blocked_by"])
    blockers = {n: read_issue(n) for n in todo}  # exit 4 before any link is written
    if a.dry_run:
        return {"dry_run": True, "issue": issue["url"], "would_add_blocked_by": todo,
                "already": [n for n in wanted if n in issue["blocked_by"]]}
    added: list[int] = []
    for n in todo:
        try:
            gh("api", "graphql", "-f", f"query={ADD_BLOCKED_BY}", "-f", f"issue={issue['node_id']}",
               "-f", f"blocker={blockers[n]['node_id']}", parse=False)
        except Fail as e:
            rest = ",".join(str(m) for m in todo if m not in added)
            raise Fail(e.code, f"#{num} not marked blocked by #{n} ({e}) -- rerun with: block --issue {num} --blocked-by {rest}")
        added.append(n)
    return {"issue": issue["url"], "blocked_by": issue["blocked_by"] + added, "added": added}


def cmd_triage(a) -> dict:
    num = issue_number(a.issue)
    cards = [issue_number(c) for c in a.cards.split(",") if c.strip()]
    if not cards:
        raise Fail(2, "--cards needs at least one issue")
    issue = read_issue(num)
    item = issue["project_item"]
    if a.dry_run:
        return {"dry_run": True, "would_comment": issue["url"], "comment": triage_comment(cards),
                "would_archive": bool(item)}
    gh("issue", "comment", str(num), "--repo", REPO, "--body", triage_comment(cards), parse=False)
    if item:
        gh("project", "item-archive", str(PROJECT), "--owner", OWNER, "--id", item["id"], parse=False)
    return {"triaged": issue["url"], "cards": cards, "archived": bool(item)}


def cmd_close(a) -> dict:
    num = issue_number(a.issue)
    comment = body_of(a.comment_file).strip()
    dup = issue_number(a.duplicate_of) if a.duplicate_of else None
    if (a.reason == "duplicate") != (dup is not None):
        raise Fail(2, "--reason duplicate goes with --duplicate-of, and only with it")
    issue = read_issue(num)
    if issue["state"] != "OPEN":
        raise Fail(4, f"issue #{num} is already closed")
    add, warnings = present_labels([close_label(a.reason)], repo_labels())
    if a.dry_run:
        return {"dry_run": True, "would_close": issue["url"], "reason": a.reason, "duplicate_of": dup,
                "add_labels": add, "comment": comment, "warnings": warnings}
    for l in add:
        gh("issue", "edit", str(num), "--repo", REPO, "--add-label", l, parse=False)
    args = ["issue", "close", str(num), "--repo", REPO, "--comment", comment]
    args += ["--duplicate-of", str(dup)] if dup else ["--reason", a.reason]
    gh(*args, parse=False)
    return {"closed": issue["url"], "reason": a.reason, "duplicate_of": dup, "labels_added": add, "warnings": warnings}


def cmd_status(a) -> dict:
    num = issue_number(a.issue)
    p = project()
    if p["status"] is None or a.status.lower() not in p["status"]["options"]:
        avail = sorted(p["status"]["options"]) if p["status"] else []
        raise Fail(4, f'Status option "{a.status}" missing; available: {avail}')
    issue = read_issue(num)
    current = (issue["project_item"] or {}).get("status")
    only_from = [s.strip() for s in (a.only_from or "").split(",") if s.strip()]
    if a.settle and only_from:
        only_from.append(a.status)  # a card already there still gets settled against a later move
    if not status_allowed(current, only_from):
        # the board stays as it is, but the native status still follows it
        native = native_for(current)
        if a.dry_run:
            return {"dry_run": True, "skipped": True, "issue": issue["url"], "status": current,
                    "reason": f"not in {only_from}", "would_set_native": native}
        return {"skipped": True, "issue": issue["url"], "status": current, "reason": f"not in {only_from}",
                "native_status": native, "warnings": set_native(num, issue["node_id"], current)}
    if a.dry_run:
        return {"dry_run": True, "would_set": issue["url"], "from": current, "status": a.status,
                "native_status": native_for(a.status), "settle": a.settle}
    item = (issue["project_item"] or {}).get("id") or add_to_project(issue["url"])
    set_field(p, item, p["status"], a.status)
    if not a.settle:
        return {"issue": issue["url"], "from": current, "status": a.status, "native_status": native_for(a.status),
                "warnings": set_native(num, issue["node_id"], a.status)}
    # --only-from is checked once, above: the settle loop undoes any later move, board rules included
    final = settle_status(p, num, a.status)
    if not settled(a.status, final):
        # the native status follows the board as it is left, then the run fails
        if final:
            set_native(num, issue["node_id"], final)
        raise Fail(7, f'#{num}: Status did not stay "{a.status}" (now "{final}" after {SETTLE_TRIES} tries) '
                      f'-- a board workflow keeps moving it; set it on the board')
    return {"issue": issue["url"], "from": current, "status": a.status, "native_status": native_for(a.status),
            "settled": True, "warnings": set_native(num, issue["node_id"], a.status)}


ITEMS_QUERY = """
query($owner:String!,$num:Int!,$after:String){user(login:$owner){projectV2(number:$num){
 items(first:100,after:$after){pageInfo{hasNextPage endCursor} nodes{
  content{... on Issue{id number url state status{name} repository{nameWithOwner}}}
  fieldValues(first:30){nodes{... on ProjectV2ItemFieldSingleSelectValue{name field{... on ProjectV2SingleSelectField{name}}}}}}}}}}
"""


def project_cards() -> list[dict]:
    """Every issue item of project 3, with its Card type, board Status and native status."""
    out, after = [], None
    while True:
        args = ["api", "graphql", "-f", f"query={ITEMS_QUERY}", "-f", f"owner={OWNER}", "-F", f"num={PROJECT}"]
        if after:
            args += ["-f", f"after={after}"]
        page = (((gh(*args).get("data") or {}).get("user") or {}).get("projectV2") or {}).get("items")
        if page is None:
            raise Fail(4, f"project {PROJECT} of {OWNER} not found")
        for node in page["nodes"]:
            c = node.get("content") or {}
            if "number" not in c:
                continue  # a draft item or a pull request
            values = {v["field"]["name"]: v["name"] for v in node["fieldValues"]["nodes"] if v.get("field")}
            out.append({"repo": c["repository"]["nameWithOwner"], "state": c["state"], "number": c["number"],
                        "url": c["url"], "node_id": c["id"], "native": (c.get("status") or {}).get("name"),
                        "type": values.get(TYPE_FIELD), "board": values.get("Status")})
        if not page["pageInfo"]["hasNextPage"]:
            return out
        after = page["pageInfo"]["endCursor"]


def cmd_sync_native(a) -> dict:
    drift = native_drift(project_cards())
    if a.dry_run:
        return {"dry_run": True, "would_set": [{k: d[k] for k in ("url", "board", "native", "set")} for d in drift]}
    done, warnings = [], []
    for d in drift:
        w = set_native(d["number"], d["node_id"], d["board"])
        warnings += w
        if not w:
            done.append({k: d[k] for k in ("url", "board", "native", "set")})
    return {"set": done, "warnings": warnings}


def cmd_setup(a) -> dict:
    p = project()
    if p["type"] is not None:
        return {"exists": True, "options": sorted(p["type"]["options"])}
    if a.dry_run:
        return {"dry_run": True, "would_create_field": TYPE_FIELD, "options": TYPES}
    gh("project", "field-create", str(PROJECT), "--owner", OWNER, "--name", TYPE_FIELD,
       "--data-type", "SINGLE_SELECT", "--single-select-options", ",".join(TYPES), parse=False)
    return {"created_field": TYPE_FIELD, "options": TYPES}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, epilog=EXIT_CODES, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("context").set_defaults(fn=cmd_context)
    r = sub.add_parser("read"); r.add_argument("--issue", required=True); r.set_defaults(fn=cmd_read)
    se = sub.add_parser("search"); se.add_argument("--query", required=True)
    se.add_argument("--limit", type=int, default=SEARCH_MAX); se.set_defaults(fn=cmd_search)
    for name, fn in (("create", cmd_create), ("update", cmd_update)):
        s = sub.add_parser(name)
        if name == "update":
            s.add_argument("--issue", required=True)
        else:
            s.add_argument("--parent")
        s.add_argument("--type", required=True, choices=TYPES)
        s.add_argument("--title", required=True)
        s.add_argument("--body-file", required=True)
        s.add_argument("--dry-run", action="store_true")
        s.set_defaults(fn=fn)
    ln = sub.add_parser("link"); ln.add_argument("--parent", required=True); ln.add_argument("--issue", required=True)
    ln.add_argument("--dry-run", action="store_true"); ln.set_defaults(fn=cmd_link)
    bl = sub.add_parser("block"); bl.add_argument("--issue", required=True); bl.add_argument("--blocked-by", required=True)
    bl.add_argument("--dry-run", action="store_true"); bl.set_defaults(fn=cmd_block)
    tr = sub.add_parser("triage"); tr.add_argument("--issue", required=True); tr.add_argument("--cards", required=True)
    tr.add_argument("--dry-run", action="store_true"); tr.set_defaults(fn=cmd_triage)
    cl = sub.add_parser("close"); cl.add_argument("--issue", required=True)
    cl.add_argument("--reason", required=True, choices=CLOSE_REASONS); cl.add_argument("--duplicate-of")
    cl.add_argument("--comment-file", required=True); cl.add_argument("--dry-run", action="store_true"); cl.set_defaults(fn=cmd_close)
    stt = sub.add_parser("status"); stt.add_argument("--issue", required=True); stt.add_argument("--status", required=True)
    stt.add_argument("--only-from"); stt.add_argument("--settle", action="store_true")
    stt.add_argument("--dry-run", action="store_true"); stt.set_defaults(fn=cmd_status)
    sn = sub.add_parser("sync-native"); sn.add_argument("--dry-run", action="store_true"); sn.set_defaults(fn=cmd_sync_native)
    st = sub.add_parser("setup-type-field"); st.add_argument("--dry-run", action="store_true"); st.set_defaults(fn=cmd_setup)
    a = ap.parse_args()
    if not shutil.which("gh"):
        print("error: gh CLI not found -- install it from https://cli.github.com", file=sys.stderr)
        return 2
    try:
        print(json.dumps(a.fn(a), indent=2))
        return 0
    except Fail as e:
        print(f"error: {e}", file=sys.stderr)
        return e.code


if __name__ == "__main__":
    sys.exit(main())
