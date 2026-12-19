# Pull-request comments

## What it does

After a suite run finishes, CI posts one comment on the pull request: the result, each failure with its failing step, cases that passed only on retry (flaky), a table of every case with its attempts, and a link to the videos in Witness. Later pushes update the same comment instead of adding new ones.

Witness stores no GitHub credentials. `GET /api/suite-runs/{id}?format=markdown` returns the comment text (with a hidden `<!-- witness-suite:{productId} -->` marker), and the workflow posts it with its own `GITHUB_TOKEN`.

## Who uses it

Teams running suite runs from GitHub Actions who want results on the pull request rather than in a CI log.

## How to try it

1. Copy [`scripts/witness-suite.sh`](../../scripts/witness-suite.sh) into the app repo (or fetch it in the job). It posts the cases, waits, writes `witness-summary.md`, adds it to the job summary, and exits 0 when the suite passed, 1 when it failed or was stopped, and 2 when it could not run or timed out.
2. Add secrets `WITNESS_URL`, `WITNESS_TOKEN` (Members → API tokens), and `WITNESS_PRODUCT_ID`.
3. Add a job like this after the app is deployed somewhere the worker can reach:

```yaml
witness:
  runs-on: ubuntu-latest
  permissions:
    contents: read
    pull-requests: write
  steps:
    - uses: actions/checkout@v7
    - name: Run Witness suite
      id: suite
      continue-on-error: true
      env:
        WITNESS_URL: ${{ secrets.WITNESS_URL }}
        WITNESS_TOKEN: ${{ secrets.WITNESS_TOKEN }}
        WITNESS_PRODUCT_ID: ${{ secrets.WITNESS_PRODUCT_ID }}
        WITNESS_BASE_URL: https://pr-${{ github.event.number }}.preview.example.com
      run: scripts/witness-suite.sh witness-cases.csv
    - name: Comment on the pull request
      if: github.event_name == 'pull_request' && hashFiles('witness-summary.md') != ''
      uses: actions/github-script@v7
      with:
        script: |
          const body = require("fs").readFileSync("witness-summary.md", "utf8");
          const marker = body.split("\n")[0];
          const { owner, repo } = context.repo;
          const issue_number = context.issue.number;
          const comments = await github.paginate(github.rest.issues.listComments, { owner, repo, issue_number });
          const mine = comments.find((c) => c.user?.type === "Bot" && c.body?.startsWith(marker));
          if (mine) {
            await github.rest.issues.updateComment({ owner, repo, comment_id: mine.id, body });
          } else {
            await github.rest.issues.createComment({ owner, repo, issue_number, body });
          }
    - name: Fail the job when the suite failed
      if: steps.suite.outcome == 'failure'
      run: exit 1
```

To add a "watch" link and a screenshot for each failed or flaky case, set `WITNESS_SHARE_DAYS: 7` (or 1 or 30) on the suite step. Those runs open for anyone who can read the comment until the links expire, so leave it off on public repositories. See [share-links](share-links.md).

Pull requests from forks get a read-only token, so the comment step fails there; the job summary still has the result.

## Checks

`pnpm test` covers the Markdown (`packages/schema/src/suite-summary.test.ts`). The script was run against a local Witness: a failing suite exits 1 and writes the summary; an unknown product or unreachable host exits 2.

## Known gaps

- Without `WITNESS_SHARE_DAYS`, the link opens the product, not the failing run.
- No Slack alert yet.
