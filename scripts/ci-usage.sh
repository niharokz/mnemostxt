#!/bin/sh

#
#       ███╗   ██╗██╗██╗  ██╗ █████╗ ██████╗ ███████╗
#       ████╗  ██║██║██║  ██║██╔══██╗██╔══██╗██╔════╝
#       ██╔██╗ ██║██║███████║███████║██████╔╝███████╗
#       ██║╚██╗██║██║██╔══██║██╔══██║██╔══██╗╚════██║
#       ██║ ╚████║██║██║  ██║██║  ██║██║  ██║███████║
#       ╚═╝  ╚═══╝╚═╝╚═╝  ╚═╝╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝
#       DRAFTED BY [https://nih.ar] ON 23-12-2026
#       SOURCE [ci-usage.sh] LAST MODIFIED ON 29-12-2026
#

# Where GitLab's shared-runner compute minutes went this month (or since a
# date): per job, per pipeline, and in total. Prints only; writes nothing.
#
#   sh scripts/ci-usage.sh              this month
#   sh scripts/ci-usage.sh 2026-11-01   since that day
#
# Free tier: 400 minutes a month, reset on the 1st. A job on GitLab's shared
# runners counts duration × cost factor (1 for the default small Linux
# runner); jobs on your own runner (mnemostxt-app) count nothing.
# Needs GITLAB_TOKEN (read_api) in ~/.config/mnemostxt/release.env.
set -eu
cd "$(dirname "$0")/.."
. scripts/release.conf
PRIVATE_ENV=${MNEMOSTXT_RELEASE_ENV:-$HOME/.config/mnemostxt/release.env}
[ -f "$PRIVATE_ENV" ] && . "$PRIVATE_ENV"
[ -n "${GITLAB_TOKEN:-}" ] || { echo "no GITLAB_TOKEN in $PRIVATE_ENV"; exit 1; }
SINCE=${1:-$(date +%Y-%m-01)}
API="$GITLAB_URL/api/v4/projects/$(printf '%s' "$GITLAB_PROJECT" | sed 's|/|%2F|g')"

GITLAB_TOKEN=$GITLAB_TOKEN API=$API SINCE=$SINCE python3 - <<'PY'
import json, os, sys, urllib.request
from collections import defaultdict

api, token, since = os.environ["API"], os.environ["GITLAB_TOKEN"], os.environ["SINCE"]

def get(path):
    out, page = [], 1
    while True:
        sep = "&" if "?" in path else "?"
        req = urllib.request.Request(f"{api}{path}{sep}per_page=100&page={page}", headers={"PRIVATE-TOKEN": token})
        with urllib.request.urlopen(req, timeout=30) as r:
            batch = json.load(r)
            nxt = r.headers.get("X-Next-Page")
        out += batch
        if not nxt:
            return out
        page = int(nxt)

pipes = [p for p in get(f"/pipelines?updated_after={since}T00:00:00Z") if p["created_at"][:10] >= since]
by_job, by_pipe, by_kind = defaultdict(float), [], defaultdict(float)
own = 0.0
for p in sorted(pipes, key=lambda p: p["id"]):
    jobs = get(f"/pipelines/{p['id']}/jobs?include_retried=true")
    shared = sum((j.get("duration") or 0) for j in jobs if (j.get("runner") or {}).get("is_shared"))
    own += sum((j.get("duration") or 0) for j in jobs if j.get("runner") and not j["runner"].get("is_shared"))
    for j in jobs:
        if (j.get("runner") or {}).get("is_shared"):
            by_job[j["name"]] += (j.get("duration") or 0) / 60
    kind = "tag" if p.get("tag") else "branch"
    by_kind[kind] += shared / 60
    by_pipe.append((p["created_at"][:16].replace("T", " "), p["ref"], p["sha"][:8], p["status"], shared / 60, len(jobs)))

total = sum(by_job.values())
print(f"Shared-runner minutes since {since}: {total:.1f}  (in {len(pipes)} pipelines; your own runner: {own / 60:.1f} min, not counted)\n")
print("By job:")
for name, m in sorted(by_job.items(), key=lambda x: -x[1]):
    print(f"  {name:16} {m:7.1f} min  {100 * m / total if total else 0:5.1f} %")
print("\nBy kind:  " + "  ".join(f"{k} pipelines {v:.1f} min" for k, v in by_kind.items()))
print("\nBy pipeline (newest last):")
for when, ref, sha, st, m, n in by_pipe:
    print(f"  {when}  {ref:10} {sha}  {st:9} {m:5.1f} min  {n} jobs")
PY
