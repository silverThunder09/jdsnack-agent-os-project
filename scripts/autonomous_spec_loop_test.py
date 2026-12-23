#!/usr/bin/env python3
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / "scripts/autonomous_spec_loop.py"


class AutonomousSpecLoopTest(unittest.TestCase):
    def setUp(self):
        self.temp = Path(tempfile.mkdtemp(prefix="jdsnack-autonomous-loop-"))
        (self.temp / ".agent-os/standards").mkdir(parents=True)
        (self.temp / ".agent-os/product").mkdir(parents=True)
        (self.temp / ".agent-os/specs/current").mkdir(parents=True)
        (self.temp / ".agent-os/standards/index.yml").write_text(
            "active_specs:\n  - .agent-os/specs/current\n", encoding="utf-8"
        )
        (self.temp / ".agent-os/specs/current/plan.md").write_text(
            "# Plan\n- 구현 상태: `completed`\n\n### T1. First\n- 상태: `completed`\n", encoding="utf-8"
        )
        queue = {
            "version": 1,
            "candidates": [
                self.active_candidate("current"),
                {
                    "id": "next-feature",
                    "slug": "next-feature",
                    "title": "Next feature",
                    "priority": 1,
                    "status": "candidate",
                    "auto_promote": True,
                    "start_condition": {"type": "feature_completed", "feature": "current"},
                },
                {
                    "id": "later-feature",
                    "slug": "later-feature",
                    "title": "Later feature",
                    "priority": 2,
                    "status": "candidate",
                    "auto_promote": True,
                    "start_condition": {"type": "issue_label", "label": "product-signal:later"},
                },
            ],
        }
        (self.temp / ".agent-os/product/spec-queue.json").write_text(
            json.dumps(queue), encoding="utf-8"
        )

    def tearDown(self):
        shutil.rmtree(self.temp)

    @staticmethod
    def active_candidate(slug):
        return {"id": slug, "slug": slug, "title": slug, "priority": 0, "status": "active",
                "auto_promote": True, "start_condition": {"type": "always"},
                "spec_path": f".agent-os/specs/{slug}"}

    def set_active(self, *slugs):
        index = "active_specs:\n" + "".join(f"  - .agent-os/specs/{slug}\n" for slug in slugs)
        (self.temp / ".agent-os/standards/index.yml").write_text(index, encoding="utf-8")
        queue_path = self.temp / ".agent-os/product/spec-queue.json"
        queue = json.loads(queue_path.read_text(encoding="utf-8"))
        queue["candidates"] = [item for item in queue["candidates"]
                               if item["status"] != "active" and item["id"] not in slugs]
        queue["candidates"].extend(self.active_candidate(slug) for slug in slugs)
        queue_path.write_text(json.dumps(queue), encoding="utf-8")

    def set_plan(self, slug, tickets):
        spec = self.temp / ".agent-os/specs" / slug
        spec.mkdir(parents=True, exist_ok=True)
        (spec / "plan.md").write_text(f"# Plan\n- 구현 상태: `active`\n\n{tickets}", encoding="utf-8")

    def run_engine(self, *args):
        return subprocess.run(
            [sys.executable, str(ENGINE), *args, "--repo", str(self.temp)],
            check=False,
            text=True,
            encoding="utf-8",
            capture_output=True,
        )

    def test_completed_feature_selects_next_candidate(self):
        result = self.run_engine("decide", "--event", "push", "--event-key", "merge:123")
        self.assertEqual(result.returncode, 0, result.stderr)
        payload = json.loads(result.stdout)
        self.assertEqual(payload["status"], "promote_spec")
        self.assertEqual(payload["candidate"]["id"], "next-feature")

    def test_archiving_completed_spec_repairs_markdown_before_readiness(self):
        self.set_active("current", "retained")
        self.set_plan("retained", "### T1. First\n- 상태: `ready`\n")
        archive = ".agent-os/archive/specs/current"
        preserved = self.temp / ".agent-os/specs/retained/requirements.md"
        before = "[Plan](../current/plan.md#first) [Own plan](plan.md)\r\n"
        preserved.write_bytes(before.encode())
        source_plan = self.temp / ".agent-os/specs/current/plan.md"
        with source_plan.open("a", encoding="utf-8") as document:
            document.write("\n[Self](../../../.agent-os/specs/current/plan.md)\n")
        (self.temp / "README.md").write_text("[Plan](.agent-os/specs/current/plan.md)\n", encoding="utf-8")
        (self.temp / ".agent-os/ai-readiness.yml").write_text("exclude:\n  - .agent-os/archive\n", encoding="utf-8")
        (self.temp / "docs").mkdir()
        (self.temp / "docs/ai-readiness-score.json").write_text(
            '{"total": 100, "meta": {"scored_at": "fixture", "git_branch": "main"}}', encoding="utf-8"
        )
        (self.temp / "evals").mkdir()
        (self.temp / "evals/context-tasks.json").write_text(json.dumps({"cases": [dict(
            id="promotion", prompt="Promote", expected_paths=["README.md"], required_checks=["links"],
            constraints=["preserve"], status="not-run"
        )]}), encoding="utf-8")
        subprocess.run(["git", "init", "-q"], cwd=self.temp, check=True)
        subprocess.run(["git", "update-index", "--add", "--info-only", "--", "README.md"], cwd=self.temp, check=True)
        candidate = {"id": "next-feature", "slug": "next-feature"}
        result = self.run_engine("promotion-plan", "--slots", "2", "--promotion", json.dumps(candidate))
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        plan = json.loads(result.stdout)
        self.assertIn("README.md", plan["paths"])
        self.assertEqual(plan["archive_target"], archive)

        archive_dir = self.temp / archive
        archive_dir.parent.mkdir(parents=True)
        source_plan.parent.rename(archive_dir)
        readiness = [sys.executable, str(ROOT / "scripts/check-ai-readiness.py")]
        env = {**os.environ, "JDSNACK_AI_READINESS_ROOT": str(self.temp)}
        broken = subprocess.run(readiness, cwd=self.temp, env=env, capture_output=True)
        self.assertEqual(broken.returncode, 1)
        self.assertIn(b"broken Markdown link:", broken.stdout)
        result = self.run_engine("rewrite-promotion-links", "--promotion", json.dumps(plan))
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        self.assertEqual(json.loads(result.stdout), ["README.md"])
        self.assertEqual(preserved.read_bytes(), before.replace("../current/", "../../archive/specs/current/").encode())
        self.assertIn(b"[Self](plan.md)", (archive_dir / "plan.md").read_bytes())
        healthy = subprocess.run(readiness, cwd=self.temp, env=env, capture_output=True)
        self.assertEqual(healthy.returncode, 0, healthy.stdout + healthy.stderr)

    def set_acceptance(self, final_checked=True):
        spec = self.temp / ".agent-os/specs/current"
        (spec / "acceptance-criteria.md").write_text(
            f"- [x] AC-01 First\n- [{'x' if final_checked else ' '}] AC-02 Final\n", encoding="utf-8"
        )
        (spec / "traceability.md").write_text(
            "| REQ-01 | AC-01 | TC-01 | api-spec.md | T1 |\n"
            "| REQ-02 | AC-02 | TC-02 | ui-spec.md | T2 |\n", encoding="utf-8"
        )

    def test_merged_final_ticket_reconciles_plan_and_unlocks_archive_promotion(self):
        self.set_acceptance()
        candidate = {"id": "next-feature", "slug": "next-feature"}
        for status in ("ready", "in-progress", "completed"):
            with self.subTest(status=status):
                self.set_plan("current", "### T1. First\n- 상태: `completed`\n\n"
                              f"### T2. Final\n- 상태: `{status}`\n- 의존성: T1\n")
                args = ("reconcile-ticket", "--spec-slug", "current", "--ticket-id", "T2")
                plan = self.temp / ".agent-os/specs/current/plan.md"
                original = plan.read_bytes()
                preview = self.run_engine(*args)
                self.assertEqual(preview.returncode, 0, preview.stderr)
                self.assertEqual(json.loads(preview.stdout)["status"], "reconcile_ticket")
                self.assertEqual(plan.read_bytes(), original)
                applied = self.run_engine(*args, "--apply")
                self.assertEqual(applied.returncode, 0, applied.stdout + applied.stderr)
                self.assertIn("구현 상태: `completed`", plan.read_text(encoding="utf-8"))
                self.assertIn("### T2. Final\n- 상태: `completed`", plan.read_text(encoding="utf-8"))
                updated = plan.read_bytes()
                replay = self.run_engine(*args, "--apply")
                self.assertEqual(json.loads(replay.stdout)["reason"], "ticket_plan_already_advanced")
                self.assertEqual(plan.read_bytes(), updated)
                next_decision = json.loads(self.run_engine("decide").stdout)
                self.assertEqual(next_decision["candidate"]["id"], candidate["id"])
                promotion = self.run_engine("promotion-plan", "--promotion", json.dumps(candidate))
                self.assertEqual(json.loads(promotion.stdout)["archive_source"], ".agent-os/specs/current")

    def test_merged_final_ticket_with_pending_browser_acceptance_is_blocked(self):
        for checked, blocker in ((False, ""), (True, "- 남은 완료 조건: TC-02 브라우저 검증\n")):
            with self.subTest(checked=checked):
                self.set_acceptance(final_checked=checked)
                self.set_plan("current", "### T1. First\n- 상태: `completed`\n\n"
                              "### T2. Final\n- 상태: `in-progress`\n- 의존성: T1\n" + blocker)
                plan = self.temp / ".agent-os/specs/current/plan.md"
                original = plan.read_bytes()
                result = self.run_engine("reconcile-ticket", "--spec-slug", "current", "--ticket-id", "T2", "--apply")
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(json.loads(result.stdout)["status"], "needs_human")
                self.assertEqual(plan.read_bytes(), original)

    def test_merged_intermediate_ticket_enables_only_the_next_ticket(self):
        self.set_acceptance(final_checked=False)
        self.set_plan("current", "### T1. First\n- 상태: `ready`\n\n"
                      "### T2. Second\n- 상태: `pending`\n- 의존성: T1\n\n"
                      "### T3. Third\n- 상태: `pending`\n- 의존성: T2\n")
        result = self.run_engine("reconcile-ticket", "--spec-slug", "current", "--ticket-id", "T1", "--apply")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(json.loads(result.stdout)["status"], "reconcile_ticket")
        plan = (self.temp / ".agent-os/specs/current/plan.md").read_text(encoding="utf-8")
        self.assertIn("구현 상태: `active`", plan)
        self.assertIn("### T3. Third\n- 상태: `pending`", plan)
        self.assertEqual(json.loads(self.run_engine("decide").stdout)["ticket_id"], "T2")

    def test_reconciliation_checks_the_plan_path_against_running_work(self):
        self.set_plan("current", "### T1. First\n- 상태: `ready`\n- paths: [scripts/first/]\n")
        occupied = json.dumps([{"issue": 5, "paths": [".agent-os/specs/"]}])
        result = self.run_engine("reconcile-ticket", "--spec-slug", "current", "--ticket-id", "T1",
                                 "--occupied", occupied)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(json.loads(result.stdout)["reason"], "work_item_paths_overlap")

    def test_no_signal_stops_instead_of_guessing(self):
        result = self.run_engine("decide", "--event", "push", "--event-key", "merge:123")
        payload = json.loads(result.stdout)
        self.assertNotEqual(payload["candidate"]["id"], "later-feature")

    def test_duplicate_event_is_idempotent(self):
        first = self.run_engine("record", "--event-key", "merge:123")
        self.assertEqual(first.returncode, 0, first.stderr)
        second = self.run_engine("decide", "--event", "push", "--event-key", "merge:123")
        payload = json.loads(second.stdout)
        self.assertEqual(payload["status"], "no_action")
        self.assertEqual(payload["reason"], "duplicate_event")

    def test_issue_signal_unlocks_candidate(self):
        result = self.run_engine(
            "decide", "--event", "issues", "--event-key", "issue:1", "--signal", "product-signal:later"
        )
        payload = json.loads(result.stdout)
        self.assertEqual(payload["status"], "promote_spec")
        self.assertEqual(payload["candidate"]["id"], "next-feature")

    def test_activated_spec_dispatches_first_ticket(self):
        self.set_active("next-feature")
        self.set_plan("next-feature",
            "### T1. First vertical slice\n- 상태: `ready`\n\n"
            "### T2. Follow-up\n- 상태: `pending`\n"
        )

        result = self.run_engine("decide", "--event", "push", "--event-key", "merge:next")
        payload = json.loads(result.stdout)
        self.assertEqual(payload["status"], "dispatch_codex")
        self.assertEqual(payload["spec_slug"], "next-feature")
        self.assertEqual(payload["ticket_id"], "T1")

    def test_tc02_ready_tickets_and_dependencies_are_evaluated_per_spec(self):
        self.set_active("current", "second")
        self.set_plan("second", "### T1. Second first\n- 상태: `ready`\n- paths: [scripts/second/]\n")
        first = "### T1. First\n- 상태: `{status}`\n- paths: [scripts/first/]\n"
        followup = "### T2. Follow-up\n- 상태: `{status}`\n- 의존성은 T1입니다.\n"
        occupied = json.dumps([{"issue": 8, "kind": "ticket", "spec_slug": "current", "paths": ["scripts/first/"]}])
        self.set_plan("current", first.format(status="ready") + followup.format(status="pending"))
        result = self.run_engine("decide", "--slots", "2", "--occupied", occupied)
        self.assertEqual(json.loads(result.stdout)["spec_slug"], "second")
        self.set_plan("current", first.format(status="pending") + followup.format(status="ready"))
        self.assertEqual(json.loads(self.run_engine("decide", "--slots", "2").stdout)["spec_slug"], "second")
        self.set_plan("current", first.format(status="completed") + followup.format(status="pending"))
        self.assertEqual(json.loads(self.run_engine("decide", "--slots", "2").stdout)["spec_slug"], "second")
        self.set_plan("current", first.format(status="completed") + followup.format(status="ready"))
        self.assertEqual(json.loads(self.run_engine("decide", "--slots", "2").stdout)["ticket_id"], "T2")

    def test_tc02_third_index_entry_and_third_queue_candidate_fail(self):
        self.set_active("current", "second", "third")
        queue_path = self.temp / ".agent-os/product/spec-queue.json"
        queue = json.loads(queue_path.read_text(encoding="utf-8"))
        result = self.run_engine("decide", "--slots", "2")
        self.assertEqual(result.returncode, 20)
        self.assertIn("more than two active candidates", result.stdout)
        queue["candidates"].pop()
        queue_path.write_text(json.dumps(queue), encoding="utf-8")
        result = self.run_engine("validate")
        self.assertEqual(result.returncode, 20)
        self.assertIn("invalid active spec list", result.stdout)

    def test_tc03_promotion_checks_capacity_and_running_promotion(self):
        self.set_plan("current", "### T1. First\n- 상태: `ready`\n- paths: [scripts/first/]\n")
        self.assertEqual(self.run_engine("ingest-issue", "--issue-number", "89", "--issue-title", "Feature").returncode, 0)
        current = {"issue": 8, "kind": "ticket", "spec_slug": "current", "paths": ["scripts/first/"]}
        result = self.run_engine("decide", "--slots", "2", "--occupied", json.dumps([current]))
        payload = json.loads(result.stdout)
        self.assertEqual(payload["status"], "promote_spec")
        self.assertIn(".agent-os/specs/issue-89/", payload["paths"])
        self.assertNotIn(".agent-os/specs/current/", payload["paths"])
        current["paths"] = [".agent-os/adr/adr-001.md", "docs/architecture/system-overview.md"]
        result = self.run_engine("decide", "--slots", "2", "--occupied", json.dumps([current]))
        self.assertEqual(json.loads(result.stdout)["status"], "promote_spec")
        current["paths"] = [".agent-os/product/spec-queue.json"]
        result = self.run_engine("decide", "--slots", "2", "--occupied", json.dumps([current]))
        self.assertEqual(json.loads(result.stdout)["reason"], "work_item_paths_overlap")
        result = self.run_engine("decide", "--slots", "2", "--exclude-spec", "current",
                                 "--occupied", '[{"issue":9,"kind":"spec"}]')
        self.assertEqual(json.loads(result.stdout)["reason"], "spec_promotion_in_progress")

    def test_tc04_archiving_promotion_conflicts_with_link_edits_in_both_orders(self):
        self.set_active("current", "second")
        self.set_plan("second", "### T1. First\n- 상태: `ready`\n- paths: [scripts/second/]\n")
        ticket = {"issue": 8, "kind": "ticket", "spec_slug": "second", "paths": ["scripts/second/"]}
        planned = self.run_engine("decide", "--slots", "2", "--occupied", json.dumps([ticket]))
        promotion = json.loads(planned.stdout)
        self.assertEqual(promotion["status"], "promote_spec")
        occupied_promotion = json.dumps([{"issue": 9, "kind": "spec", "paths": promotion["paths"]}])
        for path, scope in ((".agent-os/adr/adr-001.md", ".agent-os/"),
                            (".agent-os/product/decisions.md", ".agent-os/"),
                            ("docs/architecture/system-overview.md", "docs/")):
            with self.subTest(path=path):
                self.set_plan("second", f"### T1. First\n- 상태: `ready`\n- paths: [{path}]\n")
                ticket["paths"] = [path]
                result = self.run_engine("decide", "--slots", "2", "--occupied", json.dumps([ticket]))
                self.assertEqual(json.loads(result.stdout), {
                    "status": "no_action",
                    "reason": "work_item_paths_overlap",
                    "issue": 8,
                    "path": scope,
                    "active_path": path,
                })
                result = self.run_engine("decide", "--slots", "2", "--occupied", occupied_promotion)
                self.assertEqual(json.loads(result.stdout)["status"], "no_action")

    def test_tc04_paths_compare_by_component_and_malformed_paths_are_unknown(self):
        self.set_active("current", "second")
        self.set_plan("current", "### T1. First\n- 상태: `ready`\n- paths: [scripts/loop/state.json]\n")
        occupied = '[{"issue":8,"kind":"ticket","spec_slug":"current","paths":["scripts/loop/state.json"]}]'
        cases = [("[scripts/loop/]", "work_item_paths_overlap"),
                 ("[scripts/loop/state.json]", "work_item_paths_overlap"),
                 ("[scripts/loopback.sh]", "active_spec_has_ready_ticket"),
                 ("[../state.json]", "work_item_paths_unknown"), ("[]", "work_item_paths_unknown"),
                 ("", "work_item_paths_unknown")]
        for paths, reason in cases:
            with self.subTest(paths=paths):
                self.set_plan("second", f"### T1. First\n- 상태: `ready`\n- paths: {paths}\n")
                result = self.run_engine("decide", "--slots", "2", "--occupied", occupied)
                self.assertEqual(json.loads(result.stdout)["reason"], reason)

    def test_in_flight_claim_is_cleared_after_record(self):
        claimed = self.run_engine(
            "claim", "--event-key", "merge:claim", "--status", "dispatch_codex", "--branch", "codex/current-T1"
        )
        self.assertEqual(claimed.returncode, 0, claimed.stderr)
        state_path = self.temp / ".agent-os/runtime/autonomous-loop-state.json"
        self.assertEqual(json.loads(state_path.read_text())["in_flight"]["branch"], "codex/current-T1")

        recorded = self.run_engine("record", "--event-key", "merge:claim")
        self.assertEqual(recorded.returncode, 0, recorded.stderr)
        self.assertNotIn("in_flight", json.loads(state_path.read_text()))

    def test_issue_already_in_queue_is_not_promoted_again(self):
        queue = json.loads((self.temp / ".agent-os/product/spec-queue.json").read_text())
        for candidate in queue["candidates"]:
            candidate["status"] = "completed"
        queue["candidates"].append(
            {"id": "export", "slug": "export", "title": "Export", "priority": 3, "status": "completed",
             "auto_promote": True, "source_issue": "88", "start_condition": {"type": "issue"}}
        )
        (self.temp / ".agent-os/standards/index.yml").write_text("active_specs: []\n", encoding="utf-8")
        (self.temp / ".agent-os/product/spec-queue.json").write_text(json.dumps(queue), encoding="utf-8")
        ingested = self.run_engine("ingest-issue", "--issue-number", "88", "--issue-title", "[Feature] export")
        self.assertEqual(ingested.returncode, 0, ingested.stderr)
        fresh = self.run_engine("ingest-issue", "--issue-number", "89", "--issue-title", "[Feature] share")
        self.assertEqual(fresh.returncode, 0, fresh.stderr)

        result = self.run_engine("decide", "--event", "push", "--event-key", "merge:issues")
        payload = json.loads(result.stdout)
        self.assertEqual(payload["status"], "promote_spec")
        self.assertEqual(payload["candidate"]["id"], "issue-89")


if __name__ == "__main__":
    unittest.main()
