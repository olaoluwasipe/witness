#!/usr/bin/env bash
# Run a Witness suite from CI: post the cases, wait for the result, save a Markdown summary.
#
#   WITNESS_URL=https://witness.example WITNESS_TOKEN=wit_… WITNESS_PRODUCT_ID=… \
#     scripts/witness-suite.sh witness-cases.csv
#
# Optional: WITNESS_BASE_URL (app under test for this suite), WITNESS_RETRIES (0–2, default 1),
# WITNESS_TIMEOUT (seconds, default 900), WITNESS_SUMMARY (file, default witness-summary.md),
# WITNESS_SHARE_DAYS (1, 7, or 30: add a "watch" link and screenshot for each failed or flaky
# case; anyone with the comment can open those runs until the links expire, so leave it unset
# on public repositories). WITNESS_THUMBNAILS=all (with WITNESS_SHARE_DAYS): a screenshot of
# every case, in a collapsed gallery.
# Exit: 0 passed, 1 failed or stopped, 2 could not run or timed out.
# Needs curl and jq (both on GitHub-hosted runners).
set -euo pipefail

cases_file="${1:-witness-cases.csv}"
: "${WITNESS_URL:?Set WITNESS_URL}"
: "${WITNESS_PRODUCT_ID:?Set WITNESS_PRODUCT_ID}"
api="${WITNESS_URL%/}/api"
summary="${WITNESS_SUMMARY:-witness-summary.md}"
timeout="${WITNESS_TIMEOUT:-900}"
summary_query="format=markdown"
[[ -n "${WITNESS_SHARE_DAYS:-}" ]] && summary_query+="&share=${WITNESS_SHARE_DAYS}"
[[ -n "${WITNESS_SHARE_DAYS:-}" && "${WITNESS_THUMBNAILS:-}" == "all" ]] && summary_query+="&thumbnails=all"

auth=()
if [[ -n "${WITNESS_TOKEN:-}" ]]; then
  auth=(-H "Authorization: Bearer ${WITNESS_TOKEN}")
fi

query=()
[[ -n "${WITNESS_BASE_URL:-}" ]] && query+=("baseUrl=$(jq -rn --arg v "$WITNESS_BASE_URL" '$v|@uri')")
[[ -n "${WITNESS_RETRIES:-}" ]] && query+=("retries=${WITNESS_RETRIES}")
qs=""
if ((${#query[@]})); then
  qs="?$(IFS='&'; echo "${query[*]}")"
fi

idempotency="${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-1}-$(date +%s)"
response=$(curl -sS -X POST "${api}/targets/${WITNESS_PRODUCT_ID}/suite-runs${qs}" \
  ${auth[@]+"${auth[@]}"} \
  -H "Content-Type: text/csv" \
  -H "Idempotency-Key: ${idempotency}" \
  --data-binary @"${cases_file}") || { echo "Could not reach Witness at ${WITNESS_URL}" >&2; exit 2; }

suite_id=$(jq -r '.id // empty' <<<"$response")
if [[ -z "$suite_id" ]]; then
  echo "Witness refused the suite: $(jq -r '.error // .' <<<"$response")" >&2
  exit 2
fi
echo "Witness suite ${suite_id} started"

deadline=$((SECONDS + timeout))
status="queued"
while [[ "$status" == "queued" || "$status" == "running" ]]; do
  if ((SECONDS >= deadline)); then
    echo "Timed out after ${timeout}s waiting for suite ${suite_id}" >&2
    curl -sS ${auth[@]+"${auth[@]}"} "${api}/suite-runs/${suite_id}?${summary_query}" >"$summary" || true
    exit 2
  fi
  sleep 5
  status=$(curl -sS ${auth[@]+"${auth[@]}"} "${api}/suite-runs/${suite_id}" | jq -r '.status // "queued"')
done

curl -sS ${auth[@]+"${auth[@]}"} "${api}/suite-runs/${suite_id}?${summary_query}" >"$summary"
echo "Witness suite ${suite_id}: ${status} (summary in ${summary})"
[[ -n "${GITHUB_STEP_SUMMARY:-}" ]] && cat "$summary" >>"$GITHUB_STEP_SUMMARY"
[[ "$status" == "passed" ]]
