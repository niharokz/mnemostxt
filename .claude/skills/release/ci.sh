#!/bin/sh

#
#       ███╗   ██╗██╗██╗  ██╗ █████╗ ██████╗ ███████╗
#       ████╗  ██║██║██║  ██║██╔══██╗██╔══██╗██╔════╝
#       ██╔██╗ ██║██║███████║███████║██████╔╝███████╗
#       ██║╚██╗██║██║██╔══██║██╔══██║██╔══██╗╚════██║
#       ██║ ╚████║██║██║  ██║██║  ██║██║  ██║███████║
#       ╚═╝  ╚═══╝╚═╝╚═╝  ╚═╝╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝
#       DRAFTED BY [https://nih.ar] ON 24-12-2026
#       SOURCE [ci.sh] LAST MODIFIED ON 29-12-2026
#

# Reads GitLab pipelines so failures need no copy-paste. Changes nothing.
#
#   ci.sh status [REF]          jobs of the pipeline for a branch or tag
#   ci.sh wait [REF]            waits up to 9 min: 0 passed, 1 failed, 2 still running
#   ci.sh log JOB_ID [LINES]    the end of a job's log (default 80 lines)
#
# REF is the current branch if left out. Uses the settings and the read_api
# token of release.sh; the token is never printed.
set -eu
cd "$(dirname "$0")/../../.."
die() { echo "✗ $*" >&2; exit 3; }

. ./scripts/release.conf
PRIVATE_ENV=${MNEMOSTXT_RELEASE_ENV:-$HOME/.config/mnemostxt/release.env}
[ -f "$PRIVATE_ENV" ] && . "$PRIVATE_ENV"
[ -n "${GITLAB_TOKEN:-}" ] || die "no GITLAB_TOKEN in $PRIVATE_ENV (docs/RELEASING.md)"
API="$GITLAB_URL/api/v4/projects/$(printf '%s' "$GITLAB_PROJECT" | sed 's|/|%2F|g')"
WAIT_MIN=${CI_WAIT_MIN:-9}
POLL=${CI_POLL_SECONDS:-20}

# token through stdin, so it does not show in the process list
api() { printf 'header = "PRIVATE-TOKEN: %s"\n' "$GITLAB_TOKEN" | curl -gfsS --retry 2 -K - "$API$1"; }
json() { python3 -c "import json,sys; j=json.load(sys.stdin); v=($1); print('' if v is None else v)"; }

find_pipeline() { # sets id and st; both empty when there is no pipeline yet
  sha=$(git rev-parse -q --verify "$REF^{commit}") || die "no branch or tag '$REF' here"
  found=$(api "/pipelines?ref=$REF&sha=$sha&per_page=1") || die "GitLab did not answer (network or token)"
  id=$(printf '%s' "$found" | json "j[0]['id'] if j else None")
  st=$(printf '%s' "$found" | json "j[0]['status'] if j else None")
}
show_jobs() {
  echo "pipeline $id for $REF: $st"
  api "/pipelines/$id/jobs?per_page=100" | python3 -c '
import json, sys
for x in sorted(json.load(sys.stdin), key=lambda x: x["id"]):
    ok = " (allowed to fail)" if x["status"] == "failed" and x.get("allow_failure") else ""
    print("  %-14s %-10s job %s%s" % (x["name"], x["status"], x["id"], ok))'
}

cmd=${1:-status}
case "$cmd" in
  status|wait) REF=${2:-$(git rev-parse --abbrev-ref HEAD)} ;;
esac
case "$cmd" in
  status)
    find_pipeline
    [ -n "$id" ] || die "no pipeline for the latest commit of $REF (pushed?)"
    show_jobs ;;
  wait)
    end=$(( $(date +%s) + WAIT_MIN * 60 ))
    while :; do
      find_pipeline
      case "$st" in
        success) show_jobs; exit 0 ;;
        failed|canceled|skipped) show_jobs; exit 1 ;;
      esac
      if [ "$(date +%s)" -ge "$end" ]; then
        if [ -n "$id" ]; then show_jobs; else echo "no pipeline for $REF yet (pushed?)"; fi
        exit 2
      fi
      sleep "$POLL"
    done ;;
  log)
    case "${2:-}" in ''|*[!0-9]*) die "usage: ci.sh log JOB_ID [LINES]" ;; esac
    case "${3:-80}" in *[!0-9]*) die "LINES must be a number" ;; esac
    trace=$(api "/jobs/$2/trace") || die "no log for job $2"
    printf '%s\n' "$trace" | sed 's/\x1b\[[0-9;]*[A-Za-z]//g; s/\r$//; s/.*\r//' | grep -v '^section_' | tail -n "${3:-80}" ;;
  *) sed -n '14,22p' "$0"; exit 3 ;;
esac
