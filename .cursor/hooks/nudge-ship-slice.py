#!/usr/bin/env python3
"""Nudge the agent to commit a finished slice. Never runs git commit."""

from __future__ import annotations

import json
import subprocess
import sys


def main() -> None:
    payload: dict = {}
    try:
        raw = sys.stdin.read()
        if raw.strip():
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                payload = parsed
    except (json.JSONDecodeError, OSError):
        payload = {}

    status = str(payload.get("status") or "")
    loop_count = int(payload.get("loop_count") or 0)

    if status in {"aborted", "error"} or loop_count >= 1:
        print("{}")
        return

    result = subprocess.run(
        ["git", "status", "--porcelain"],
        capture_output=True,
        text=True,
        check=False,
    )

    if result.returncode != 0 or not result.stdout.strip():
        print("{}")
        return

    print(
        json.dumps(
            {
                "followup_message": (
                    "Working tree has uncommitted changes. If this slice is complete "
                    "and typechecked, follow .cursor/skills/ship-feature/SKILL.md: "
                    "commit with a HEREDOC message (why, Conventional Commits), "
                    "update CHANGELOG.md [Unreleased], and add docs/features/<slug>.md "
                    "for user-facing features. Skip Pest/php artisan; this repo uses "
                    "pnpm typecheck. If work is incomplete or the user asked not to "
                    "commit, do nothing. Never git commit from a hook."
                )
            }
        )
    )


if __name__ == "__main__":
    main()
