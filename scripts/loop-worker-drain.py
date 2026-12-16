#!/usr/bin/env python3
"""Stop JDSnack pollers and let their existing worker cycles finish."""

import os
from pathlib import Path
import signal
import time

POLL_MODES = {"--loop", "--loop-bootstrap", "--loop-internal"}


def polls(arguments):
    mode = "--once"
    options = iter(arguments)
    for option in options:
        if option == "--repo":
            next(options, None)
        elif option == "--once" or option in POLL_MODES:
            mode = option
    return mode in POLL_MODES


def workers():
    for cmdline in Path("/proc").glob("[0-9]*/cmdline"):
        try:
            args = os.fsdecode(cmdline.read_bytes()).rstrip("\0").split("\0")
        except (ProcessLookupError, FileNotFoundError, PermissionError):
            continue
        if len(args) < 2 or Path(args[0]).name not in {"bash", "sh"}:
            continue
        script = Path(args[1])
        if script.name in {"loop-runner.sh", "loop-bootstrap.sh"}:
            yield int(cmdline.parent.name), script, True
        elif script.name == "loop-worker.sh":
            yield int(cmdline.parent.name), script, polls(args[2:])


def drain():
    paused = set()
    announced_wait = False
    try:
        while active := list(workers()):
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
            elif all(is_stopped(pid) for pid in pollers) and not any(pid not in pollers for pid, _, _ in workers()):
                for pid, script in pollers.items():
                    print(f"Stopping worker poller {pid} ({script})", flush=True)
                    send(pid, signal.SIGTERM)
                    send(pid, signal.SIGCONT)
                    paused.discard(pid)
            # Confirm the pollers exited before returning to Task Scheduler.
            time.sleep(0.2)
    finally:
        for pid, _, is_poller in workers():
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
    signal.signal(signal.SIGTERM, interrupted)
    signal.signal(signal.SIGHUP, interrupted)
    drain()
