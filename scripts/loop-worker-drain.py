#!/usr/bin/env python3
"""Stop JDSnack pollers and let their existing worker cycles finish.

Covers loop-run.mjs (node, ADR-048) and the removed loop-worker.sh, in case an
old bash worker still runs during the switch (ADR-050).
A loop-run process stops taking work on SIGTERM and exits once its running
items finish, so it only needs the signal and a wait.
"""

import argparse
import os
from pathlib import Path
import signal
import time

POLL_MODES = {"--loop", "--loop-bootstrap", "--loop-internal"}
POLL_COPIES = {"loop-runner.sh", "loop-bootstrap.sh"}
WORKER_SCRIPTS = POLL_COPIES | {"loop-worker.sh"}


def polls(arguments):
    mode = "--once"
    options = iter(arguments)
    for option in options:
        if option == "--repo":
            next(options, None)
        elif option == "--once" or option in POLL_MODES:
            mode = option
    return mode in POLL_MODES


def is_jdsnack_worker(script):
    try:
        if not script.is_file():
            return False
        with script.open("rb") as source:
            header = source.read(8192)
    except OSError:
        return False
    # These declarations are also present in legacy bootstrap and runner copies.
    return (
        b'\nLOOP_HOME="${JDSNACK_LOOP_HOME:-' in header
        and b'\nREPO="${JDSNACK_LOOP_REPO:-' in header
    )


def matches_loop_home(process, loop_home):
    if loop_home is None:
        return True
    # The test harness supplies its unique home. A fixture drain must never
    # signal the owner's separately installed worker or another fixture.
    try:
        values = (process / "environ").read_bytes().split(b"\0")
    except (ProcessLookupError, FileNotFoundError, PermissionError):
        return False
    return os.fsencode(f"JDSNACK_LOOP_HOME={loop_home}") in values


def workers(loop_home=None):
    for cmdline in Path("/proc").glob("[0-9]*/cmdline"):
        try:
            args = os.fsdecode(cmdline.read_bytes()).rstrip("\0").split("\0")
        except (ProcessLookupError, FileNotFoundError, PermissionError):
            continue
        if len(args) < 2 or Path(args[0]).name not in {"bash", "sh"}:
            continue
        script = Path(args[1])
        if script.name not in WORKER_SCRIPTS:
            continue
        process = cmdline.parent
        if not matches_loop_home(process, loop_home):
            continue
        if script.is_absolute():
            source = process / "root" / script.relative_to(script.anchor)
        else:
            source = process / "cwd" / script
        if is_jdsnack_worker(source):
            yield int(process.name), script, script.name in POLL_COPIES or polls(args[2:])


RUNNER_ID = b"RUNNER_ID = 'jdsnack-loop-run'"


def node_runners(loop_home=None):
    for cmdline in Path("/proc").glob("[0-9]*/cmdline"):
        try:
            args = os.fsdecode(cmdline.read_bytes()).rstrip("\0").split("\0")
        except (ProcessLookupError, FileNotFoundError, PermissionError):
            continue
        if len(args) < 2 or not Path(args[0]).name.startswith("node"):
            continue
        script = Path(args[1])
        if script.name != "loop-run.mjs":
            continue
        process = cmdline.parent
        if not matches_loop_home(process, loop_home):
            continue
        if script.is_absolute():
            source = process / "root" / script.relative_to(script.anchor)
        else:
            source = process / "cwd" / script
        try:
            if RUNNER_ID in source.read_bytes():
                yield int(process.name)
        except OSError:
            continue


def drain(loop_home=None):
    paused = set()
    signaled = set()
    announced_wait = False
    try:
        while True:
            runners = list(node_runners(loop_home))
            for pid in set(runners) - signaled:
                if send(pid, signal.SIGTERM):
                    print(f"Stopping loop runner {pid}; it finishes running items first", flush=True)
                signaled.add(pid)
            active = list(workers(loop_home))
            if not active:
                if not runners:
                    break
                if not announced_wait:
                    print("Waiting for existing worker cycles to finish before reinstalling.", flush=True)
                    announced_wait = True
                time.sleep(0.2)
                continue
            pollers = {pid: script for pid, script, is_poller in active if is_poller}
            paused.intersection_update(pollers)
            if pollers.keys() - paused:
                for pid in pollers.keys() - paused:
                    if send(pid, signal.SIGSTOP):
                        paused.add(pid)
                # Rescan after pausing in case a poller just launched a cycle.
            elif any(not is_poller for _, _, is_poller in active):
                if not announced_wait:
                    print("Waiting for existing worker cycles to finish before reinstalling.", flush=True)
                    announced_wait = True
            # A cycle could have forked between the first scan and SIGSTOP.
            elif all(is_stopped(pid) for pid in pollers) and not any(pid not in pollers for pid, _, _ in workers(loop_home)):
                for pid, script in pollers.items():
                    print(f"Stopping worker poller {pid} ({script})", flush=True)
                    send(pid, signal.SIGTERM)
                    send(pid, signal.SIGCONT)
                    paused.discard(pid)
            # Confirm the pollers exited before returning to Task Scheduler.
            time.sleep(0.2)
    finally:
        for pid, _, is_poller in workers(loop_home):
            if is_poller and pid in paused:
                send(pid, signal.SIGCONT)


def is_stopped(pid):
    try:
        stat = Path(f"/proc/{pid}/stat").read_text()
    except (ProcessLookupError, FileNotFoundError):
        return False
    return stat.rsplit(")", 1)[1].split()[0] in {"T", "t"}


def send(pid, sig):
    try:
        os.kill(pid, sig)
    except ProcessLookupError:
        return False
    return True


def interrupted(signum, _frame):
    raise SystemExit(128 + signum)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--loop-home", help="drain only processes launched with this JDSNACK_LOOP_HOME")
    args = parser.parse_args()
    signal.signal(signal.SIGTERM, interrupted)
    signal.signal(signal.SIGHUP, interrupted)
    drain(args.loop_home)
