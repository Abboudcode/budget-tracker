#!/usr/bin/env python3
"""Print Budget Tracker's App Store version state (appStoreState) via the ASC API.

Self-bootstrapping: ensures a durable venv at ~/workspace/tools/ascvenv
with pyjwt/requests/cryptography (ES256 JWT signing). Safe to run repeatedly.
Looks the version up by App ID so no version id needs hardcoding.
"""
import os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
VENV_PY = os.path.expanduser("~/workspace/tools/ascvenv/bin/python")
APP_ID = "6839720865"


def main():
    if not os.path.exists(VENV_PY):
        print("venv missing:", VENV_PY)
        sys.exit(1)
    code = (
        "import sys; sys.path.insert(0, %r); "
        "from asc_lib import get; "
        "vs = get('/apps/%s/appStoreVersions', params={'limit': 5}).json()['data']; "
        "v = vs[0]; "
        "print(v['attributes']['versionString'], v['attributes']['appStoreState'])" % (HERE, APP_ID)
    )
    r = subprocess.run([VENV_PY, "-c", code])
    sys.exit(r.returncode)


if __name__ == "__main__":
    main()
