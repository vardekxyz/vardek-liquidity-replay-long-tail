# Replay coverage

The pull request merge commit, merge group and manual event each run one
Ubuntu 24.04 job at the event SHA. No branch or path filter applies. The
workflow reads only the pinned application, tests, manifests and support
files from the Git data API. It never checks out a repository or fetches
recordings from the candidate. A changed input tree or guest script requires
a new pin after review. The initial source inventory is 29796e61349cd4f55054d1ddc17d82b646be948e.

## Gates

1. Check 41 tests offline using only six test files and eleven source files.
   Require the exact TAP identities, exit status, counts and zero skips.
2. Prepare public tools and dependencies separately. The lockfile format is
   9.0. Neither retained manifests nor prior PR reports identify the pnpm
   producer. This workflow selects [pnpm 10.34.10](https://registry.npmjs.org/pnpm/10.34.10)
   explicitly, checks the registry SHA-512 before extraction and verifies
   the executable version. Public preparation gets only the pinned manifests
   and tools, with lifecycle scripts disabled. The guest installs from the
   resulting store with the lock frozen and networking disabled.
3. Accept only the seven public files from long-tail snapshot
   1115d1fbc358555ebe2ef470c3ee5366a151c06a. Match the root, fixture and
   child trees, exact blob sets, sizes and modes before downloading any
   content. Verify Git hashes again, reject duplicate JSON keys, sensitive
   fields, unexpected URLs and restriction markers. This is a conservative
   screen for these reviewed pins, not clearance for other data. A failure
   requires review. Never print a failing document or fall back to another
   repository. The anonymous step uses RAM and mounts the screened set
   read-only. No fixture caching, artifact upload, payload logging or tracing.
4. In a disposable unprivileged guest, require the six historical assertions
   separately, then build once, type-check the generated routes and run all
   72 Playwright identities (24 in each of desktop, mobile and desktop-dark).
   Use a fresh loopback server without retries, external network or keys.
   Fail on a missing case, duplicate, skip, unexpected outcome or timeout.
   The no-key route does not establish live price or provider correctness.

The pinned Node 22.24.0 linux/amd64 image comes from
[docker-library/repo-info](https://github.com/docker-library/repo-info/blob/7f1165c462a3f70cf20306bac824d671cde23511/repos/node/remote/22-bookworm-slim.md).
The Microsoft Playwright v1.66.1-noble linux/amd64 manifest and config
match the lockfile's Playwright version. Only temporary guest storage holds
build outputs and reports. The integration step returns a phase and status.

## Independent review

Recompute each SHA-256 from byte-sorted UTF-8 titles terminated by LF.
For browsers use project name, file relative to e2e and title separated
by tabs. Before release exercise changed pins, rejected metadata, a
sensitive marker, missing dependencies, a failing assertion, a skipped
browser case, duplicate results and cancellation. Verify guest removal,
empty RAM input directory after cleanup and absence of raw data in logs.
No live endpoint, external reporting service or release action is required.
