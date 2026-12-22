#!/usr/bin/env python3
"""Deterministic decision engine for the JDSnack autonomous implementation loop.

The engine never invents product scope. It only validates the active spec,
selects an eligible queue candidate, and emits a dispatch decision for the
runner that owns Claude/Codex credentials.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

# Keep the shared worker checkout clean when importing a sibling script.
sys.dont_write_bytecode = True
# Windows embedded Python omits the invoking script's directory from sys.path.
if getattr(sys.flags, "safe_path", False):
    sys.path.append(str(Path(__file__).resolve().parent))
from spec_archive_links import PROMOTION_DOC_DIRS, link_repairs, markdown_paths


class LoopError(RuntimeError):
    pass


@dataclass(frozen=True)
class ActiveSpec:
    path: str
    slug: str
    complete: bool
    next_ticket: str | None
    paths: list[str]
    ticket_status: str | None = None


MAX_ACTIVE_SPECS = 2
FEATURE_STATUS = re.compile(r"^- 구현 상태:[ \t]*`([^`\r\n]+)`", re.MULTILINE)
TICKET_STATUS = re.compile(r"^- 상태:[ \t]*`([^`\r\n]+)`", re.MULTILINE)
PROMOTION_PATHS = [
    ".agent-os/standards/index.yml",
    ".agent-os/product/spec-queue.json",
    ".agent-os/product/spec-backlog.md",
]


def load_json(path: Path) -> dict[str, Any]:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as exc:
        raise LoopError(f"missing JSON: {path}") from exc
    except json.JSONDecodeError as exc:
        raise LoopError(f"invalid JSON: {path}: {exc}") from exc
    if not isinstance(value, dict):
        raise LoopError(f"JSON root must be an object: {path}")
    return value


def parse_active_specs(index_path: Path) -> list[str]:
    if not index_path.exists():
        raise LoopError(f"missing standards index: {index_path}")
    active = False
    specs: list[str] = []
    for raw in index_path.read_text(encoding="utf-8").splitlines():
        line = raw.rstrip()
        if line == "active_specs:":
            active = True
            continue
        if active and line and not line[0].isspace():
            break
        if active:
            match = re.match(r"^\s+-\s+(.+?)\s*$", line)
            if match:
                specs.append(match.group(1))
    return specs


def valid_paths(repo: Path, paths: Any) -> list[str]:
    if not isinstance(paths, list) or not paths:
        return []
    for path in paths:
        if not isinstance(path, str) or re.search(r'[\\:*?"<>|\[\]\x00-\x1f]', path):
            return []
        name = path.removesuffix("/")
        if any(part in ("", ".", "..") or part != part.strip() for part in name.split("/")):
            return []
        try:
            if (repo / name).resolve() != repo / name:
                return []
        except (OSError, RuntimeError):
            return []
    return paths


def ticket_paths(repo: Path, section: str) -> list[str]:
    lines = re.findall(r"^- paths:[ \t]*(.*)$", section, re.MULTILINE)
    paths = re.fullmatch(r"\[(.*)\]", lines[0].strip()) if len(lines) == 1 else None
    return valid_paths(repo, [entry.strip() for entry in paths[1].split(",")] if paths else [])


def parse_tickets(text: str, plan_path: Path) -> tuple[str, dict[str, tuple[str, str]]]:
    header, *sections = re.split(r"(?=^###\s+T\d+\.)", text, flags=re.MULTILINE)
    tickets = {}
    for section in sections:
        ticket = re.match(r"###\s+(T\d+)\.", section)[1]
        statuses = TICKET_STATUS.findall(section)
        if len(statuses) != 1 or ticket in tickets:
            raise LoopError(f"missing status or duplicate ticket {ticket}: {plan_path}")
        tickets[ticket] = (statuses[0], section)
    if not tickets:
        raise LoopError(f"plan has no tickets: {plan_path}")
    return header, tickets


def dependencies(section: str) -> set[str]:
    dependency = re.search(r"^- 의존성[^\n]*", section, re.MULTILINE)
    return set(re.findall(r"\bT\d+", dependency[0])) if dependency else set()


def parse_plan(repo: Path, path: str) -> ActiveSpec:
    spec_path = repo / path
    plan_path = spec_path / "plan.md"
    if not plan_path.exists():
        raise LoopError(f"active spec has no plan.md: {spec_path}")
    text = plan_path.read_text(encoding="utf-8")
    slug = spec_path.name
    header, tickets = parse_tickets(text, plan_path)
    feature_complete = bool(re.search(r"구현 상태:\s*`completed`", header))
    completed = {ticket for ticket, (status, _) in tickets.items() if status == "completed"}
    for ticket, (status, section) in tickets.items():
        if status == "completed":
            continue
        if status not in {"ready", "in-progress"} or not dependencies(section).issubset(completed):
            break
        paths = ticket_paths(repo, section) if status == "ready" else [f"{path}/plan.md"]
        return ActiveSpec(str(spec_path), slug, False, ticket, paths, status)
    if not feature_complete and len(completed) == len(tickets):
        return ActiveSpec(str(spec_path), slug, False, next(reversed(tickets)), [f"{path}/plan.md"], "completed")
    return ActiveSpec(str(spec_path), slug, feature_complete and len(completed) == len(tickets), None, [])


def active_specs(repo: Path, queue: dict[str, Any]) -> list[ActiveSpec]:
    validate_queue(queue)
    paths = parse_active_specs(repo / ".agent-os/standards/index.yml")
    if len(paths) > MAX_ACTIVE_SPECS or len(paths) != len(set(paths)):
        raise LoopError(f"invalid active spec list: {paths}")
    active_queue = [item.get("spec_path") for item in queue["candidates"] if item["status"] == "active"]
    if set(paths) != set(active_queue) or len(paths) != len(active_queue):
        raise LoopError("active spec index and queue do not match")
    if any(not valid_paths(repo, [path]) or not re.fullmatch(r"\.agent-os/specs/[^/]+", path) for path in paths):
        raise LoopError(f"invalid active spec path: {paths}")
    return [parse_plan(repo, path) for path in paths]


def acceptance_checks(spec_path: Path, ticket: str, final: bool) -> tuple[bool, list[str]]:
    criteria_path = spec_path / "acceptance-criteria.md"
    if not criteria_path.is_file():
        return False, []
    text = criteria_path.read_text(encoding="utf-8")
    ids = set(re.findall(r"\bAC-\d+\b", text))
    rows = re.findall(r"^- \[([ xX])\][ \t]+(AC-\d+)\b", text, re.MULTILINE)
    checks = {criterion: mark.lower() == "x" for mark, criterion in rows}
    if not ids or ids != checks.keys() or len(rows) != len(checks):
        return False, []
    required = ids
    if not final:
        traceability = spec_path / "traceability.md"
        if not traceability.is_file():
            return False, []
        required = set()
        for line in traceability.read_text(encoding="utf-8").splitlines():
            cells = line.strip().strip("|").split("|")
            if line.startswith("|") and len(cells) >= 5 and re.search(r"REQ-\d+", cells[0]):
                if ticket in re.findall(r"\bT\d+\b", cells[4]):
                    required.update(re.findall(r"\bAC-\d+\b", cells[1]))
        if not required or not required.issubset(ids):
            return False, []
    return True, sorted(criterion for criterion in required if not checks[criterion])


def reconcile_ticket(repo: Path, slug: str, ticket: str, occupied: list[dict[str, Any]],
                     apply: bool) -> dict[str, Any]:
    queue = load_json(repo / ".agent-os/product/spec-queue.json")
    spec = next((spec for spec in active_specs(repo, queue) if spec.slug == slug), None)
    context = {"spec_slug": slug, "ticket_id": ticket}
    if spec is None or spec.next_ticket != ticket:
        return {"status": "no_action", "reason": "ticket_plan_already_advanced", **context}
    spec_path = Path(spec.path)
    plan_path = spec_path / "plan.md"
    paths = [plan_path.relative_to(repo).as_posix()]
    conflict = path_conflict(repo, paths, occupied)
    if conflict:
        return {"status": "no_action", **conflict, **context}
    original = plan_path.read_bytes().decode("utf-8")
    text = original.replace("\r\n", "\n")
    header, tickets = parse_tickets(text, plan_path)
    _, section = tickets[ticket]
    completed = {key for key, (value, _) in tickets.items() if value == "completed"} | {ticket}
    final = len(completed) == len(tickets)
    evidence, unchecked = acceptance_checks(spec_path, ticket, final)
    if re.search(r"^- 남은 완료 조건:", text if final else section, re.MULTILINE) or unchecked:
        return {"status": "needs_human", "reason": "ticket_acceptance_incomplete", "unchecked": unchecked, **context}
    if not evidence:
        return {"status": "needs_human", "reason": "ticket_acceptance_unconfirmed", **context}

    if final and len(FEATURE_STATUS.findall(header)) != 1:
        raise LoopError(f"expected one feature status in {plan_path}")
    if final:
        header = FEATURE_STATUS.sub("- 구현 상태: `completed`", header)
    next_ticket = next((key for key in tickets if key not in completed), None)
    sections = [header]
    for key, (previous, body) in tickets.items():
        if key == ticket:
            body = TICKET_STATUS.sub("- 상태: `completed`", body)
        elif key == next_ticket and previous == "pending" and dependencies(body).issubset(completed):
            body = TICKET_STATUS.sub("- 상태: `ready`", body)
        sections.append(body)

    if apply:
        updated = "".join(sections)
        plan_path.write_bytes((updated.replace("\n", "\r\n") if "\r\n" in original else updated).encode("utf-8"))
    return {"status": "reconcile_ticket", "reason": "merged_ticket_plan_stale", **context,
            "paths": paths}


def path_conflict(repo: Path, paths: list[str], occupied: list[dict[str, Any]]) -> dict[str, Any] | None:
    for item in occupied:
        other = item.get("paths", [])
        if not paths or not valid_paths(repo, other):
            return {"reason": "work_item_paths_unknown", "issue": item["issue"]}
        for path in paths:
            left = path.casefold()
            for other_path in other:
                right = other_path.casefold()
                if (left.rstrip("/") == right.rstrip("/") or
                        (left.endswith("/") and right.startswith(left)) or
                        (right.endswith("/") and left.startswith(right))):
                    return {"reason": "work_item_paths_overlap", "issue": item["issue"],
                            "path": path, "active_path": other_path}
    return None


def state_file(repo: Path) -> Path:
    # loop-queue points this at a fresh file per run so ingested issues never
    # outlive the run, as on the former Actions checkout (ADR-050).
    override = os.environ.get("JDSNACK_LOOP_ENGINE_STATE")
    return Path(override) if override else repo / ".agent-os/runtime/autonomous-loop-state.json"


def load_state(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {"version": 1, "processed_events": [], "signals": []}
    return load_json(path)


def write_state(path: Path, state: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temp.replace(path)


def candidate_is_eligible(candidate: dict[str, Any], completed: set[str], signals: set[str]) -> bool:
    if candidate.get("status") != "candidate" or not candidate.get("auto_promote", False):
        return False
    prerequisites = set(candidate.get("requires", []))
    if not prerequisites.issubset(completed):
        return False
    condition = candidate.get("start_condition", {})
    condition_type = condition.get("type")
    if condition_type == "bootstrap":
        return True
    if condition_type == "always":
        return True
    if condition_type == "issue":
        return True
    if condition_type == "feature_completed":
        return condition.get("feature") in completed
    if condition_type == "issue_label":
        return condition.get("label") in signals
    return False


def choose_candidate(
    queue: dict[str, Any],
    completed: set[str],
    signals: set[str],
    extra_candidates: list[dict[str, Any]] | None = None,
) -> dict[str, Any] | None:
    candidates = queue.get("candidates")
    if not isinstance(candidates, list):
        raise LoopError("spec queue must contain candidates[]")
    all_candidates = candidates + (extra_candidates or [])
    eligible = [candidate for candidate in all_candidates if candidate_is_eligible(candidate, completed, signals)]
    eligible.sort(key=lambda item: (int(item.get("priority", 999999)), str(item.get("id", ""))))
    return eligible[0] if eligible else None


def promotion_scope(repo: Path, specs: list[ActiveSpec], candidate: dict[str, Any], slots: int) -> dict[str, Any]:
    slug = candidate.get("slug", "")
    target = candidate.get("spec_path") or f".agent-os/specs/{slug}"
    if not valid_paths(repo, [target]) or not re.fullmatch(r"\.agent-os/specs/[^/]+", target):
        raise LoopError(f"invalid promotion path: {target}")
    archived = next((spec for spec in specs if spec.complete), None)
    archive_source = Path(archived.path).relative_to(repo).as_posix() if archived else None
    archive_target = f".agent-os/archive/specs/{archived.slug}" if archived else None
    preserved = [Path(spec.path).relative_to(repo).as_posix() for spec in specs if spec != archived]
    unfinished = sum(not spec.complete for spec in specs)
    if (unfinished >= slots or len(preserved) >= MAX_ACTIVE_SPECS or
            (repo / target).exists() or (archive_target and (repo / archive_target).exists())):
        raise LoopError("promotion has no available active spec path")
    paths = [*PROMOTION_PATHS, f"{target}/"]
    if archived:
        external_docs = [doc for doc in markdown_paths(repo) if not doc.startswith(PROMOTION_DOC_DIRS)]
        linked_docs = [doc for doc, _ in link_repairs(repo, external_docs, archive_source, archive_target)]
        paths.extend([f"{archive_source}/", f"{archive_target}/", *PROMOTION_DOC_DIRS, *linked_docs])
    return {"target": target, "archive_source": archive_source, "archive_target": archive_target,
            "preserved": preserved, "paths": valid_paths(repo, paths)}


def rewrite_promotion_links(repo: Path, promotion: dict[str, Any]) -> list[str]:
    source, target = promotion["archive_source"], promotion["archive_target"]
    if not source:
        return []
    paths = set(promotion["paths"])
    documents = [doc for doc in markdown_paths(repo, include_untracked=True)
                 if doc.startswith(PROMOTION_DOC_DIRS) or doc in paths]
    rewritten_outside_doc_dirs = []
    for doc, content in link_repairs(repo, documents, source, target):
        (repo / doc).write_bytes(content)
        if not doc.startswith(PROMOTION_DOC_DIRS):
            rewritten_outside_doc_dirs.append(doc)
    return rewritten_outside_doc_dirs


def validate_promotion(repo: Path, promotion: dict[str, Any]) -> None:
    queue = load_json(repo / ".agent-os/product/spec-queue.json")
    specs = active_specs(repo, queue)
    paths = [Path(spec.path).relative_to(repo).as_posix() for spec in specs]
    if set(paths) != set([*promotion["preserved"], promotion["target"]]):
        raise LoopError("promotion changed unrelated active specs")
    if promotion["archive_source"] and ((repo / promotion["archive_source"]).exists() or
                                       not (repo / promotion["archive_target"] / "plan.md").is_file()):
        raise LoopError("completed spec was not archived")
    before = {item["id"]: item for item in promotion["candidates"]}
    after = {item["id"]: item for item in queue["candidates"]}
    candidate_id = promotion["candidate_id"]
    new_active = after.pop(candidate_id, {})
    if new_active.get("status") != "active" or new_active.get("spec_path") != promotion["target"]:
        raise LoopError("promotion did not activate the selected candidate")
    if (new_active.get("slug") != promotion["candidate_slug"] or
            str(new_active.get("source_issue")) != str(promotion["source_issue"])):
        raise LoopError("promotion changed the selected candidate identity")
    before.pop(candidate_id, None)
    for item in before.values():
        if item.get("spec_path") == promotion["archive_source"] and item["status"] == "active":
            item.update(status="completed", spec_path=promotion["archive_target"])
    if before != after:
        raise LoopError("promotion changed unrelated queue candidates")
    plan = (repo / promotion["target"] / "plan.md").read_text(encoding="utf-8")
    tickets = re.split(r"(?=^###\s+T\d+\.)", plan, flags=re.MULTILINE)[1:]
    if not re.match(r"###\s+T1\.", tickets[0]) or not re.search(r"^- 상태:[ \t]*`ready`", tickets[0], re.MULTILINE):
        raise LoopError("promoted spec must start with a ready T1")
    if any(not ticket_paths(repo, ticket) for ticket in tickets):
        raise LoopError("promoted spec tickets must declare valid paths")
    if any(not re.search(r"^- 상태:[ \t]*`pending`", ticket, re.MULTILINE) for ticket in tickets[1:]):
        raise LoopError("promoted spec follow-up tickets must be pending")


def decision(repo: Path, event: str, event_key: str, signals: set[str], slots: int,
             occupied: list[dict[str, Any]], excluded_specs: set[str],
             merge_checked: set[str] | None = None) -> dict[str, Any]:
    queue_path = repo / ".agent-os/product/spec-queue.json"
    state_path = state_file(repo)
    queue = load_json(queue_path)
    state = load_state(state_path)

    if event_key and event_key in set(state.get("processed_events", [])):
        return {"status": "no_action", "reason": "duplicate_event", "event_key": event_key}

    specs = active_specs(repo, queue)

    completed = {
        str(candidate.get("id"))
        for candidate in queue.get("candidates", [])
        if candidate.get("status") == "completed"
    }
    completed.update(state.get("completed_features", []))
    signals = set(signals) | set(state.get("signals", []))

    waiting = None
    merge_check = None
    unfinished = [spec for spec in specs if not spec.complete]
    for active in unfinished:
        if active.slug in excluded_specs:
            waiting = waiting or {"status": "no_action", "reason": "active_spec_ticket_unavailable"}
            continue
        same_spec = next((item for item in occupied if item.get("spec_slug") == active.slug), None)
        if same_spec:
            waiting = waiting or {"status": "no_action", "reason": "spec_ticket_in_progress", "issue": same_spec["issue"]}
            continue
        if active.next_ticket:
            conflict = path_conflict(repo, active.paths, occupied)
            if conflict:
                waiting = {"status": "no_action", **conflict}
                continue
            candidate_ticket = {"status": "dispatch_codex", "reason": "active_spec_has_ready_ticket", "event": event,
                    "event_key": event_key, "spec_path": active.path, "spec_slug": active.slug,
                    "ticket_id": active.next_ticket, "paths": active.paths}
            if active.ticket_status == "ready":
                return candidate_ticket
            if merge_checked is not None and active.slug not in merge_checked:
                merge_check = merge_check or {**candidate_ticket, "status": "check_ticket_merge",
                                               "reason": "active_spec_plan_may_be_stale"}
        waiting = waiting or {"status": "needs_human", "reason": "active_spec_has_no_ready_ticket",
                              "spec_path": active.path}

    if merge_check:
        return merge_check
    if len(unfinished) >= slots:
        return {**waiting, "event": event, "event_key": event_key}
    for active in specs:
        if active.complete:
            completed.add(active.slug)
            completed.update(item["id"] for item in queue["candidates"] if item["slug"] == active.slug)

    issue_candidates = state.get("issue_candidates", [])
    if not isinstance(issue_candidates, list):
        raise LoopError("runtime issue_candidates must be a list")
    # The dispatcher re-ingests every open codex-auto Feature issue on each run.
    # An issue that already became a queue candidate must not be promoted twice.
    promoted_issues = {
        str(candidate_item.get("source_issue"))
        for candidate_item in queue.get("candidates", [])
        if candidate_item.get("source_issue") not in (None, "")
    }
    issue_candidates = [
        candidate_item
        for candidate_item in issue_candidates
        if str(candidate_item.get("source_issue")) not in promoted_issues
    ]
    candidate = choose_candidate(queue, completed, signals, issue_candidates)
    if candidate:
        promotion_item = next((item for item in occupied if item.get("kind") == "spec"), None)
        if promotion_item:
            return {"status": "no_action", "reason": "spec_promotion_in_progress", "issue": promotion_item["issue"]}
        scope = promotion_scope(repo, specs, candidate, slots)
        conflict = path_conflict(repo, scope["paths"], occupied)
        if conflict:
            return {"status": "no_action", **conflict}
        return {
            "status": "promote_spec",
            "reason": "active_spec_slot_has_eligible_candidate" if unfinished else (
                "completed_feature_has_eligible_candidate" if specs else "no_active_spec_has_eligible_candidate"),
            "event": event,
            "event_key": event_key,
            "candidate": candidate,
            "completed_features": sorted(completed),
            "spec_slots": slots,
            "paths": scope["paths"],
        }

    if waiting:
        return {**waiting, "event": event, "event_key": event_key}

    remaining = [c for c in queue.get("candidates", []) if c.get("status") == "candidate"]
    remaining.extend(c for c in issue_candidates if c.get("status") == "candidate")
    if remaining:
        return {
            "status": "needs_human",
            "reason": "no_candidate_start_condition_satisfied",
            "event": event,
            "event_key": event_key,
            "remaining_candidates": [c.get("id") for c in remaining],
        }
    return {"status": "idle", "reason": "spec_queue_exhausted", "event": event, "event_key": event_key}


def record_event(
    repo: Path,
    event_key: str,
    signal: str | None = None,
    completed: str | None = None,
    promoted_candidate: str | None = None,
) -> None:
    state_path = state_file(repo)
    state = load_state(state_path)
    events = list(state.get("processed_events", []))
    if event_key and event_key not in events:
        events.append(event_key)
    state["processed_events"] = events[-100:]
    signals = set(state.get("signals", []))
    if signal:
        signals.add(signal)
    state["signals"] = sorted(signals)
    completed_features = set(state.get("completed_features", []))
    if completed:
        completed_features.add(completed)
    state["completed_features"] = sorted(completed_features)
    if promoted_candidate:
        state["issue_candidates"] = [
            candidate
            for candidate in state.get("issue_candidates", [])
            if str(candidate.get("id")) != promoted_candidate
        ]
    state.pop("in_flight", None)
    write_state(state_path, state)


def ingest_issue(repo: Path, issue_number: str, title: str) -> None:
    state_path = state_file(repo)
    state = load_state(state_path)
    candidates = list(state.get("issue_candidates", []))
    issue_id = f"issue-{issue_number}"
    if not any(str(candidate.get("id")) == issue_id for candidate in candidates):
        candidates.append(
            {
                "id": issue_id,
                "slug": issue_id,
                "title": title,
                "priority": 0,
                "status": "candidate",
                "auto_promote": True,
                "source_issue": issue_number,
                "start_condition": {"type": "issue"},
            }
        )
    state["issue_candidates"] = candidates
    write_state(state_path, state)


def claim_event(repo: Path, event_key: str, status: str, branch: str) -> None:
    state_path = state_file(repo)
    state = load_state(state_path)
    state["in_flight"] = {"event_key": event_key, "status": status, "branch": branch}
    write_state(state_path, state)


def validate_queue(queue: dict[str, Any]) -> int:
    candidates = queue.get("candidates")
    if not isinstance(candidates, list):
        raise LoopError("spec queue must contain candidates[]")
    ids = [candidate.get("id") for candidate in candidates]
    if len(ids) != len(set(ids)):
        raise LoopError("spec queue contains duplicate candidate ids")
    allowed_statuses = {"candidate", "active", "completed", "blocked"}
    required = {"id", "slug", "title", "priority", "status", "auto_promote", "start_condition"}
    active = []
    for candidate in candidates:
        missing = sorted(required - candidate.keys())
        if missing:
            raise LoopError(f"candidate {candidate.get('id')} missing fields: {', '.join(missing)}")
        if candidate["status"] not in allowed_statuses:
            raise LoopError(f"candidate {candidate['id']} has invalid status: {candidate['status']}")
        if not isinstance(candidate["priority"], int):
            raise LoopError(f"candidate {candidate['id']} priority must be an integer")
        if not isinstance(candidate["start_condition"], dict) or not candidate["start_condition"].get("type"):
            raise LoopError(f"candidate {candidate['id']} has invalid start_condition")
        if candidate["status"] == "active":
            active.append(candidate)
    if len(active) > MAX_ACTIVE_SPECS:
        raise LoopError("spec queue contains more than two active candidates")
    return len(candidates)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["decide", "record", "validate", "ingest-issue", "claim",
                                            "promotion-plan", "validate-promotion", "rewrite-promotion-links",
                                            "reconcile-ticket"])
    parser.add_argument("--repo", default=".")
    parser.add_argument("--event", default="manual")
    parser.add_argument("--event-key", default="")
    parser.add_argument("--signal", action="append", default=[])
    parser.add_argument("--completed")
    parser.add_argument("--promoted-candidate")
    parser.add_argument("--issue-number")
    parser.add_argument("--issue-title")
    parser.add_argument("--status")
    parser.add_argument("--branch")
    parser.add_argument("--slots", type=int, choices=[1, 2], default=1)
    parser.add_argument("--occupied", default="[]")
    parser.add_argument("--exclude-spec", action="append", default=[])
    parser.add_argument("--check-ticket-merges", action="store_true")
    parser.add_argument("--merge-checked", action="append", default=[])
    parser.add_argument("--promotion")
    parser.add_argument("--spec-slug")
    parser.add_argument("--ticket-id")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    repo = Path(args.repo).resolve()
    try:
        if args.command == "reconcile-ticket":
            if not args.spec_slug or not args.ticket_id:
                raise LoopError("reconcile-ticket requires a spec slug and ticket ID")
            print(json.dumps(reconcile_ticket(repo, args.spec_slug, args.ticket_id, json.loads(args.occupied),
                                              args.apply), ensure_ascii=False))
            return 0
        if args.command == "validate":
            queue = load_json(repo / ".agent-os/product/spec-queue.json")
            active_specs(repo, queue)
            print(json.dumps({"status": "valid", "candidate_count": len(queue["candidates"])}))
            return 0
        if args.command == "promotion-plan":
            queue = load_json(repo / ".agent-os/product/spec-queue.json")
            candidate = json.loads(args.promotion)
            specs = active_specs(repo, queue)
            existing = next((item for item in queue["candidates"] if item["id"] == candidate["id"]), None)
            if existing is not None and existing["status"] != "candidate":
                raise LoopError("promotion candidate is no longer available")
            selected = existing or candidate
            scope = promotion_scope(repo, specs, selected, args.slots)
            print(json.dumps({**scope, "candidate_id": selected["id"], "candidate_slug": selected["slug"],
                              "source_issue": selected.get("source_issue"), "candidates": queue["candidates"]}))
            return 0
        if args.command == "validate-promotion":
            validate_promotion(repo, json.loads(args.promotion))
            return 0
        if args.command == "rewrite-promotion-links":
            print(json.dumps(rewrite_promotion_links(repo, json.loads(args.promotion))))
            return 0
        if args.command == "ingest-issue":
            if not args.issue_number or not args.issue_title:
                raise LoopError("ingest-issue requires --issue-number and --issue-title")
            ingest_issue(repo, args.issue_number, args.issue_title)
            print(json.dumps({"status": "issue_queued", "issue_number": args.issue_number}, ensure_ascii=False))
            return 0
        if args.command == "claim":
            if not args.event_key or not args.status or not args.branch:
                raise LoopError("claim requires --event-key, --status, and --branch")
            claim_event(repo, args.event_key, args.status, args.branch)
            print(json.dumps({"status": "claimed", "event_key": args.event_key}, ensure_ascii=False))
            return 0
        if args.command == "record":
            record_event(
                repo,
                args.event_key,
                args.signal[0] if args.signal else None,
                args.completed,
                args.promoted_candidate,
            )
            print(json.dumps({"status": "recorded", "event_key": args.event_key}, ensure_ascii=False))
            return 0
        print(json.dumps(decision(repo, args.event, args.event_key, set(args.signal), args.slots,
                                  json.loads(args.occupied), set(args.exclude_spec),
                                  set(args.merge_checked) if args.check_ticket_merges else None),
                         ensure_ascii=False, indent=2))
        return 0
    except LoopError as exc:
        print(json.dumps({"status": "needs_human", "reason": "invalid_loop_state", "details": str(exc)}, ensure_ascii=False))
        return 20


if __name__ == "__main__":
    sys.exit(main())
