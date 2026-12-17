# Branch review · 17 December 2026

Snapshot before consolidation: 16 branches, 8 open pull requests.
Keep `main` as the release line. Use `codex/knowledge-lives-on` for review.
The integration commit keeps the original parents of the selected work.
No old branch or PR has been deleted or closed by this review.

## Branch decisions

Each name below has the prefix `claude/`. Counts are commits ahead/behind
`main` at cc52463, not a count of unique features.

| Branch | Tip | +/- | Action |
| --- | --- | --- | --- |
| determined-noether-fp9c4t | 27e5bf5 | 0/21 | Already in main |
| happy-pasteur-kbu21a | fba140c | 0/5 | Already in main |
| happy-pasteur-kbu21a-deps | 49ddcc7 | 0/19 | Already in main |
| happy-pasteur-kbu21a-ci | 5864110 | 2/14 | #12 squashed. The only changed file, ci.yml, matches main |
| trusting-allen-c2mw1f | 86fb8d5 | 1/4 | Integrated #18 test access example |
| elegant-mendel-sxcj2a | f71aa42 | 3/0 | Integrated #19 public plant web and suggested languages |
| bold-wright-185e1l | 269c0aa | 2/0 | Integrated #20 disposable DB roles |
| sweet-albattani-ly46o3 | f2c4992 | 1/0 | Integrated #21 reference-only sources |
| admiring-keller-prd2cs | 6c31159 | 1/0 | Integrated #22 triage fix |
| magical-gauss-i82gvz | 5bada0a | 7/0 | Integrated #24 literature tools. Unverified studies stay unpublished |
| amazing-turing-bdqlhh | 54380db | 1/0 | Hold #23. Conflicting migration 027, alternate staff visibility |
| inspiring-babbage-xucco6 | 7f7ab9a | 2/0 | #25 integrated 8540fd6 (sign-ups). Hold analytics until account, API and privacy checks |
| epic-cray-uehpp0 | e4417d1 | 2/20 | Ported pilot checklist without the phone number. Retain until reviewed |
| upbeat-shannon-3orx28 | 86730fd | 2/10 | Closed #13. Survey work ported via #14 and #16. Review residual changes before retiring |
| adoring-galileo-xk7jyc | 062d756 | 5/10 | Earlier plant work, including language and location fixes. Compare remaining importer and resolver changes, avoid overwriting newer sources |

## Release and cleanup

1. Check the production migration ledger before deployment. #22 keeps a length constraint and suppresses acceptance reasons from the ordinary request view. #23 uses a different checksum for the same filename. If either has run, compare checksums before applying anything. Preserve applied SQL and reconcile differences in a new migration. Never run both versions or change a ledger entry to suppress a mismatch.
2. Review the combined diff, especially admin permissions and database grants. Run the checks in AGENTS.md and the PostgreSQL suites. Verify the deployed project and directory. A GitHub branch is not proof of deployment.
3. Merge with history preserved if approved. Close redundant PRs only after checking the actual merged commits. Do not merge #23 or all of #25 on top of this branch.
4. Fetch again and list ancestor candidates with `git fetch origin --prune` and `git branch -r --merged origin/main`. Before retiring any branch compare its current SHA with this table, confirm no dependent PR or deployment, and check `git merge-base --is-ancestor <tip> origin/main`. Exclude main, HEAD and active work. Review squashes and ports individually. Keep every unverified tip. Deletion is a separate operation after review.
