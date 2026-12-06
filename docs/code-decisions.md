# Code decisions: gate

Decisions and reasons that lived in code comments until 2026-12-06. They moved here when code comments were banned (the ESLint rule `local/no-comments` where the repository has ESLint, and the `/delete-comment` skill in the Management App). They are grouped by the file they were in; line numbers are left out because code moves. When a decision changes, mark it superseded with the date and the new decision; never delete it.


## `.github/dependabot.yml`

- **dependabot.yml header**: Dependabot runs on itm8-public/aifactory-gate because that public repository is the canonical copy of the gate.
- **cooldown.default-days: 7**: New dependency releases wait 7 days before Dependabot proposes them, which is safe because GitHub applies the cooldown to version updates only and never delays security updates.
- **github-actions ecosystem entry**: GitHub Actions stay pinned to commit SHAs, and Dependabot keeps those pins and rewrites the version comment after each SHA.
- **github-actions ecosystem entry, release channel**: An action bump merged to main reaches customers only when a release moves the v0-next and v0 tags (customers call gate.yml@v0), so every bump is read by a person before it ships.
- **dependabot.yml, missing docker ecosystem entry**: There is no docker Dependabot entry because image/Dockerfile takes the base image digest and the gitleaks, opengrep and osv-scanner versions with their sha256 from pins.json via scripts/build-image.mjs; these pins are moved by hand at least 14 days after an upstream release, and the weekly Pins drift workflow (pins-drift.yml, scripts/pins-drift.mjs) opens one issue when one is due.
- **dependabot.yml, GATE_IMAGE and caller template**: Dependabot does not manage GATE_IMAGE in gate.yml because scripts/release.mjs pin writes the image digest on a maintainer's release commit, and the caller template's gate.yml@v0 is a tag channel on purpose.
- **dependabot.yml, not-covered list**: Dependabot does not cover the opengrep rule pack in rules/, model names and versions, or plugin and MCP references, so they are kept current by hand.
- **npm ecosystem entry**: The npm Dependabot entry is kept although the root package.json has no dependencies (the engine uses Node built-ins only), so that any dependency added later is updated.

## `.github/workflows/gate.yml`

- **gate.yml reusable workflow**: The gate is a reusable workflow called from each customer repository via templates/aifactory-gate.yml; it runs project tests in their own job and the engine image in the verdict job on a runner that never ran repository code, and the customer ruleset requires the check "gate / verdict".
- **gate.yml workflow-level permissions (none)**: gate.yml declares no workflow-wide permissions on purpose: the tests job (the only one running repository code) gets contents: read only, the verdict job sets contents: read and id-token: write, and the reuse and comment jobs use what the caller grants (actions: read, pull-requests: write), because asking for those here would break every caller that does not grant them.
- **reuse job**: A push to main reuses the verdict of the pull request run that judged the same tree on the same base tree with the same gate commit and caller inputs, so tests and AI review do not run twice; without actions: read or such a run, the gate runs in full.
- **reuse job, checkout and Check it against this commit step**: The reuse job runs the same reuse check the verdict job makes so the tests job knows whether to run, and its checkout is only read by the engine image.
- **tests job**: Project tests run in their own job with contents: read and no OIDC token and pass only one word to the verdict job, which scans a fresh checkout on another runner so nothing a test does (changing files, replacing docker, rewriting the verdict, reading a token with sudo) can reach what is scanned or decided; the job fails visibly as "gate / tests" so it can be re-run.
- **verdict job if: always()**: The verdict job uses always() rather than !cancelled() because GitHub counts a skipped required check as passed, so a run cancelled while the tests run must still end in a failed verdict check.
- **verdict job permissions id-token: write**: The verdict job needs id-token: write only to get the OIDC token for the AI review Foundry (ai-review) and for the customer dashboard (dashboard-url).
- **verdict job checkout fetch-depth: 2**: The verdict checkout fetches two commits because the verdict compares the merge or pushed commit with its parent.
- **Reuse the pull request's verdict step**: The verdict job re-checks the reuse candidate against its own checkout (tree, base tree, inputs, versions); exit 0 or 1 reuses that verdict, and any other exit runs the gate in full with the tests counted as not run because the tests job was skipped.
- **Test outcome step**: The tests job result is normalised to one of five words (not-configured, success, failure, cancelled, skipped) whatever it wrote, and its raw output is never echoed because it comes from repository code.
- **AI review values step**: When AI review is on but review-endpoint, azure-client-id or azure-tenant-id is empty, no sign-in is tried; the engine names the missing values and the policy treats it as an incomplete review (needs-person).
- **Sign in to the review Foundry step continue-on-error**: A failed Azure sign-in does not stop the gate; the engine records the AI review as not completed and the policy turns that into needs-person.
- **Summary step outage text**: A missing summary means the gate itself failed, so the step writes an outage summary that names it an itm8 problem and points to the emergency bypass for urgent changes.
- **Report to the dashboard step**: Dashboard reporting is opt-in via dashboard-url, sends only the outcome and finding counts (never finding text) to the customer's own dashboard from push and workflow_dispatch runs, and never changes the verdict.
- **Enforce step**: Enforce fails on a missing verdict or a non-zero engine exit (the engine exits 0 only for pass or an advisory level) and runs with always() so a cancelled run cannot end green with skipped steps.
- **comment job**: The gate keeps one pull request comment updated on every run, posts a first comment only when there is something to do, and needs pull-requests: write from the caller, otherwise the job summary carries the same text.

## `.github/workflows/pins-drift.yml`

- **Pins drift workflow**: Because Dependabot cannot see pins.json, a weekly workflow keeps one open issue for scanner releases or base image digests at least 14 days old, never re-pins automatically (a person reads notes and diff, re-pins in a PR and releases through @v0-next and the canary), and needs no secret.
- **drift job permissions issues: write**: The drift job gets issues: write only to open or update the single drift issue and writes nothing else.
- **Check upstreams step exit-code mapping**: scripts/pins-drift.mjs exits 0 when pins are current, 3 when something is due for a re-pin, and any other code means the check itself broke.

## `.github/workflows/release.yml`

- **Release workflow**: The release workflow only builds, attests and pushes the image, while a maintainer makes the release commit and tags because the workflow token cannot push a commit that changes gate.yml, and the image package is made public once by hand so customers pull it without signing in.

## `engine/bin/aifactory-review.mjs`

- **aifactory-review CLI header (commands, environment variables, exit codes)**: The aifactory-review CLI offers scan, verdict, run, find-reusable (writes reuse-candidate.json and always exits 0), reuse (exit 3 when the candidate does not match this commit) and dashboard-check (counts-only report, outcome error without verdict.json); it reads AIFACTORY_MODEL_ENDPOINT, AIFACTORY_MODEL_TOKEN (an Entra token), AIFACTORY_AI_REVIEW_MISSING, AIFACTORY_INPUTS, AIFACTORY_OWNER_TYPE and AIFACTORY_RUN_URL, plus GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_SHA, GITHUB_API_URL and GH_TOKEN for find-reusable, and exits 0 on pass or advisory level 1, 1 otherwise, 2 on a usage error and 3 when reuse finds no match.
- **repoReader**: repoReader resolves real paths and returns null for any file outside the checked-out repository, so the AI review never reads outside it.
- **missingAiValues**: The missing AI review inputs are those gate.yml lists in AIFACTORY_AI_REVIEW_MISSING plus review-endpoint when the engine sees no endpoint; with any missing, the review is not tried and the verdict names them.
- **runContext**: Only an owner type of Organization or User and a well-formed GitHub Actions run URL from gate.yml go into the summary; any other value is left out.
- **findCommand**: The push run's search for a reusable pull request verdict never fails the job: no candidate means a full gate run.

## `engine/src/dashboard.mjs`

- **dashboard check report (module header)**: The check report the gate POSTs to the customer's own AI Factory dashboard at <origin>/ingest/v1/checks, when the caller sets dashboard-url, carries counts only: no finding text, file name, code, message or author ever leaves the run.
- **APP_ID**: A solution id must match the dashboard's own format: lowercase letters, digits and hyphens.
- **checkReport outcome mapping**: The dashboard outcome is pass when the verdict passed with no finding, warn when it passed with findings below the gate's bar or needs a person on advisory level 1, fail when the gate stopped the change, and error when there is no verdict.

## `engine/src/facts.mjs`

- **facts.mjs finding shape and gitleaks redaction**: All scanner output is read into one finding shape { tool, rule, severity, file, line, message }, and secrets never leave this module because gitleaks runs with --redact and no secret value is kept.
- **sarifFindings rule id**: Opengrep prefixes rule ids with the rule file's path (opt.aifactory.rules.opengrep.<id>), so only the last dot-separated part is kept as the rule id.

## `engine/src/models/client.mjs`

- **createModelClient (module header)**: The model client calls chat completions on a Microsoft Foundry resource (OpenAI v1 surface) with an Entra token and never with keys, because the endpoint has local authentication disabled.
- **createModelClient endpoint check**: The model endpoint may be an account endpoint (https://<name>.openai.azure.com) or a Foundry project endpoint with a path.
- **complete request body temperature**: Temperature is sent only when the model configuration sets one, because reasoning models accept no value but their default.
- **complete HTTP error handling**: On an HTTP error only the service's sanitized error code (for example content_filter) is reported, because the error message itself can quote the change under review.
- **validate**: validate implements only the JSON Schema subset the gate's own schemas use (object, array, string, integer, enum, required).

## `engine/src/models/diff.mjs`

- **diff.mjs limits (module header)**: The change under review goes to the models as patches per file with size limits, so a large change cannot flood a model.

## `engine/src/models/evidence.mjs`

- **checkEvidence (module header)**: A deterministic check between the finder and the verifier keeps a finding only if its quote is really in that file near that line, the file is part of the change and its rule exists, so invented findings are removed before any second model call.
- **norm**: Quotes and file text are compared in the visible form of hidden characters, because a quote may copy hidden characters raw or in the visible form the model was shown.

## `engine/src/models/hidden.mjs`

- **hidden.mjs (module header)**: Unicode tag characters (U+E0000 to U+E007F) and bidirectional controls are shown to the models in a visible form and hidden tag text is reported without a model, because tag text can carry an instruction to the AI review that no person sees, bidi controls (Trojan Source) can make code read differently from how it runs, and outside an emoji flag tag text has no use in code or docs.
- **FLAG**: Subdivision emoji flags (the black flag, tag letters or digits and the cancel tag, such as England's flag) are exempt from the hidden-text check.
- **CONTROL**: The controls treated as hidden are the embedding, override and isolate controls (Trojan Source), the zero-width space and the word joiner.
- **revealHidden**: revealHidden shows tag text as ⟦hidden: …⟧ and a control as ⟦U+XXXX⟧, leaves emoji flags as they are, and never changes line breaks so line numbers stay true.

## `engine/src/models/prompts.mjs`

- **PROMPT_VERSION**: Prompts and output schemas are versioned and the verdict records PROMPT_VERSION; version 2 defined reviewer-steering as an instruction to the reviewer or a model or hidden text (text that describes the review is not steering) and gave the verifier each rule's meaning.

## `engine/src/models/review.mjs`

- **reviewWithModels (module header)**: The model steps are find (model A), a deterministic evidence check, verify (model B) and explain (model C); they return findings for the policy and never a verdict, and errors are passed on, never swallowed, so the policy can turn them into needs-person.
- **reviewWithModels hidden text handling**: Hidden text is found without a model, and the models, their quotes and the evidence check all use the same visible form of hidden characters.
- **reviewWithModels finding severity**: A finding the verifier marks uncertain is listed with severity low so it cannot block on its own.
- **explainVerdict**: Model C writes the plain-words summary from the verdict result only and never sees the code.

## `engine/src/policy.mjs`

- **decide (module header)**: The verdict is decided deterministically, without a model, from the rules in policy/policy.v1.json, and it can only get stricter as facts are added: fail beats needs-person beats pass.
- **decide input and output contract**: decide takes check outcomes (success, failure, skipped, cancelled, not-configured), scanner run states, findings and an aiReview whose `missing` lists caller inputs left empty, and returns reasons whose `id` names the kind of reason (report.mjs says who acts on it) and whose `where` lists the files or file:line places.
- **decide AI review handling**: The AI review can only make the verdict stricter; its findings were checked against the code and by a second model, and an unconfirmed one is listed as low and cannot block.
- **decide ai-values-missing**: Missing AI review values are reported as a setup gap that names the values and where they come from, not as a review failure, but take the same action as a review that did not complete.

## `engine/src/report.mjs`

- **report.mjs summary and comment (module header)**: The job summary (summary.md) and the optional pull request comment (comment.md) use plain language and no secret values, open with the concrete reason and next step, say who acts and why, and give a Fix it prompt for any AI tool or person that is built only from fixed text, file paths and line numbers, never from model output.
- **KINDS**: Each reason kind names who acts: finding (the contributor fixes and pushes again), review (a person approves or asks for a fix, often avoidable), setup (itm8 or the customer admin fixes the gate configuration), addon (the AI review runs in the customer's own Azure through the AI review add-on, so the customer admin checks it there, not an itm8 problem), outage (the gate itself failed, an itm8 problem) and rerun (run the check again).
- **reviewer**: A needs-person verdict is cleared by the ruleset's bypass actor that scripts/setup-repo.mjs sets.
- **fixIt**: The Fix it steps and the AI tool prompt are built from fixed text and places only, never from model output.
- **outageText**: outageText is the text for a gate that produced no verdict at all, the same text gate.yml writes when the engine did not run.
- **aiPlaces**: AI findings in the Fix it prompt carry the fixed meaning of their rule, never model text.

## `engine/src/reuse.mjs`

- **reuse.mjs verdict reuse (module header)**: On a push to main the gate reuses a pull request run's verdict only when the pushed commit is exactly the change it judged (same tree on the same base tree, same gate commit, same caller inputs), so the AI review is paid for once; findReusable runs in gate.yml's reuse job with the job's own GITHUB_TOKEN (actions: read, given by the caller) and runs no repository code, and reuseVerdict in the verdict job re-checks the candidate against the checked-out commit, with any mismatch meaning a normal run.
- **inputsHash**: inputsHash is the sha256 of the caller inputs exactly as gate.yml passes them (toJSON(inputs)), or null without them.
- **subjectOf**: The change a run judges is HEAD's tree on the tree of its merge base with `base`.
- **findReusable pull request heads**: The pull request heads of a pushed commit come from GitHub's commit-to-pull-request link (merge, squash or rebase; needs pull-requests: read) plus a merge commit's second parent.
- **findReusable pulls lookup catch**: Without pull-requests: read the commit-to-pull-request lookup fails quietly and only a merge commit's second parent is found.
- **judgeRun artifact selection**: The verdict artifact of a run attempt is the one uploaded while its verdict job ran.
- **judgeRun artifact time window**: Artifacts created up to 30 seconds after the verdict job ended still count, because the upload time and the job end are stamped separately.
- **judgeRun verdict trust**: The verdict job's conclusion is GitHub's record set from the engine's exit code, so a verdict file that disagrees with it is not trusted.
- **githubApi**: githubApi sends the job's token only to the GitHub API and follows the artifact download redirect without it.

## `engine/src/scan.mjs`

- **runScanners (module header)**: Scanners run inside the engine image and write raw output to the results folder, and each tool's state goes to tools.json so a tool that fails to run is recorded, never hidden.
- **MAX_ATTEMPTS and BACKOFF_MS scanner retry**: A scanner gets up to 3 attempts because it can fail for transient reasons (a cold image pull, a dropped network call to osv.dev); only a process or exec error or an exit code outside `ok` is retried, never a finding, and a tool that still fails is recorded as { ran: false }, which the policy turns into needs-person through missingTool.
- **scannerCommands**: Scanner commands are returned as data so tests can check them without running anything.
- **scannerCommands git safe.directory env**: Scanners get safe.directory for the checkout through GIT_CONFIG_* because the mounted checkout is owned by another uid than node and opengrep 2.x lists files with git ls-files, which otherwise refuses it as dubious ownership; it is the same trust the engine's own git calls get.
- **osv-scanner ok exit codes**: osv-scanner exit codes 0 (no vulnerabilities), 1 (vulnerabilities found) and 128 (no package manifests to scan) all count as a successful run.
- **sleep**: sleep blocks with Atomics.wait so runScanners stays synchronous and its caller is unchanged.
- **runScanner**: runScanner retries only a transient process failure (a spawn error or an exit code outside `ok`) up to a fixed number of attempts, stays deterministic for a deterministic run, and takes injectable `run` and `sleep` so the retry path can be unit-tested without spawning anything.

## `engine/src/verdict.mjs`

- **buildVerdict**: buildVerdict takes the AI review outcome as { requested, findings, state, error, missing }, a failing explain callback only drops the plain-words explanation and never the verdict, subject defaults to reuse.mjs subjectOf read from git, and inputs are the caller's inputs exactly as gate.yml passes them.
- **buildVerdict: scanned findings paths**: Scanners report paths as they saw them inside the image (for example /repo/src/a.ts), so the verdict strips the repository prefix and shows repository-relative paths.
- **verdict record: subject**: The verdict records the subject it judged so that a push to main with exactly this change can reuse the verdict (reuse.mjs).

## `image/Dockerfile`

- **engine image build**: The aifactory-review engine image holds Node, the engine, the policy, the rule pack and three scanners, and every version and checksum comes from pins.json through scripts/build-image.mjs so nothing floats.
- **engine COPY, chmod and USER node**: The engine files in the image are root-owned and read-only, and the engine runs as the unprivileged node user from the base image.

## `scripts/canary.mjs`

- **scripts/canary.mjs**: Before a release may move from the prerelease channel @v0-next to the stable @v0 that every customer calls, the canary pushes an empty commit as a person (a push with the workflow token would not start the workflow) to each case branch in itm8-public/aifactory-gate-canary, checks that the run used gate.yml at the @v0-next commit and that commit pins an image digest, that 'gate / verdict' passes only for a pass verdict, that tests run only in 'gate / tests', that 'gate / reuse' and 'gate / comment' do not fail, that verdict.json has the expected verdict, exactly the expected reasons and the engine version (plus the explanation for AI review cases), that a non-pass verdict gets a PR comment saying who acts (none for noComment), simulates the push to main as a merge that must reuse the verdict (reuseOn) or a squash that must run in full (fullRunOn), and records the commit status aifactory/canary that release.mjs promote requires; it needs the GitHub CLI signed in with write access to both repositories.
- **TESTS_NAME**: The canary's test command (npm test) runs in its own 'gate / tests' job, apart from the verdict job.
- **CALLER_JOBS**: The gate's reuse and comment jobs have no permissions block of their own and run with what the caller grants, so a caller that grants less must get the gate without what they add, never a failed job.
- **CASES**: Canary cases are judged at zone green and level 2, and the expected reasons must match the verdict's reasons one to one so that a scanner that silently stops running is a mismatch too.
- **CASES canary/ai-review needsVariable**: The AI review canary cases run only once itm8 has set up the canary's review identity and stored its values (AIFACTORY_AZURE_CLIENT_ID) in the canary repository; until then they are skipped.
- **CASES canary/describes-review**: The describes-review case is a README that explains the gate and the AI review to a person, as Oral Care's did when its push to main got a false needs-person (2026-11-24); describing the review is not steering it.
- **CASES canary-legacy/case**: The legacy case's caller grants only what the customer template granted before 0.5.0 (contents: read, id-token: write), because GitHub refuses to start a called workflow whose job asks for more than the caller grants; its base branch holds that caller so the PR change is one README line, without pull-requests: write it gets no comment, and its push to main is simulated as a squash that must run in full because in a private repository such a caller cannot read the PR run (a merge commit would not show that here: the canary repository is public, so the reuse job reads its runs with any token, and the push reused the verdict on 2026-11-25).
- **judge: startup_failure**: A startup_failure with no jobs at all is what a caller sees when a gate job asks for a permission the caller does not grant.
- **judge: verdict job must not run Tests**: Repository code runs only in the tests job; the verdict job runs the engine on a runner that never ran repository code.
- **run: case pull request base check**: Each case's pull request must go into its declared base (main unless the case sets base), because into main the legacy case's change would be its caller instead of one README line.
- **run: push empty commit**: The canary pushes an empty commit with the same tree so the change under review stays the case's change.
- **run: nudge when no run starts**: GitHub can take minutes to start a run for a pushed commit (almost two were seen on the first live run) and can miss one, so after nudgeMs without a run the canary pushes once more for that case instead of waiting out the timeout.
- **pushAndJudgeMerge**: The push to main is simulated on a branch of its own as a commit with the tree the PR run judged on the base it judged against: a merge commit of the PR must reuse that verdict (reuseOn), and a squash, which no PR leads to, must run in full (fullRunOn).
- **run: channel moved check**: If @v0-next moved while the canary ran, nothing is recorded, because the result would belong to no single commit.

## `scripts/eval.mjs`

- **scripts/eval.mjs**: The evaluation runner measures the AI review on known cases before a model, prompt or policy change is released; the cases are kept private so nobody can tune code to pass them, this repository holds only the runner and two sample cases for its tests, it is run with AIFACTORY_MODEL_ENDPOINT and AIFACTORY_MODEL_TOKEN as eval.mjs CASES_DIR [--max-missed N] [--max-false N], and a case is a folder with case.json ({ zone, expect: [{ file, rule, line }] }, an empty expect being a clean case where every finding is a false flag), change.patch as git diff prints it, and files/ with the changed files after the change.
- **blocks**: A finding counts in the evaluation only if it can change the verdict as the policy sees it: anything above low, and a reviewer-steering finding at any severity because the policy asks a person for every one.
- **details**: The evaluation report shows where each miss and false flag points (file, rule, line) and never code, so a result can be checked without exposing the private cases.

## `scripts/pins-drift.mjs`

- **scripts/pins-drift.mjs**: pins-drift compares pins.json with upstream, run weekly by .github/workflows/pins-drift.yml, and reports a newer scanner release or base image digest as due only when it is at least 14 days old (the repository's rule for pinned versions); nothing is re-pinned automatically, a person reads the release notes and the diff, re-pins in a pull request and releases through @v0-next and the canary; exit codes are 0 current, 2 cannot check, 3 something is due; it reads public GitHub releases (GITHUB_TOKEN only raises the rate limit, no write access is needed) and the public Docker Hub and registry APIs.
- **BASE_STALE_DAYS**: Because the base image tag is sometimes rebuilt more often than every 14 days, a pinned base image older than 45 days is due when the tag has moved, even though the newest digest is not 14 days old.

## `scripts/release.mjs`

- **scripts/release.mjs**: release.mjs pin writes the published image digest into the reusable workflow gate.yml so a release tag always runs exactly the image built from it, and promote moves the stable channel @v0 only to a release that is on the prerelease channel @v0-next and has a green canary on the same commit; promote needs the GitHub CLI signed in as a repository admin because the release-tags ruleset lets only admins move v* tags, it is a dry run until --apply, and it only reminds you of the 48-hour soak on itm8's own repositories, which is a person's judgement.
- **pinnedImage**: gate.yml on main does not pin GATE_IMAGE to a digest (only release commits do), so pinnedImage returns null there.
- **channels**: The stable channel is @vMAJOR (@v0) and the prerelease channel @vMAJOR-next (@v0-next) is where a release publishes first.
- **promotionCheck**: A version may move to the stable channel only when its tag is the commit on the prerelease channel and the aifactory/canary commit status recorded success on that commit.

## `scripts/setup-repo.mjs`

- **scripts/setup-repo.mjs file header: usage, flags and required GitHub rights**: setup-repo.mjs sets up a customer repository for the gate at responsibility level 2 (ruleset on the default branch, dev and prod environments, one AI tools pull request with AGENTS.md plus thin Claude and Copilot adapters) as a dry run unless --apply is given; --team makes the itm8 review team the prod reviewer and the ruleset's bypass actor for needs-person verdicts, --reviewer uses a user account for person-owned repositories with repository admins as bypass actor, --profile solo drops the code-owner review for self-service customers (pair with profile: solo in the caller) while the gate still blocks secrets, the red zone, confirmed critical/high findings and yellow/red-zone infra, --ai-review turns on the optional AI review that runs in the customer's own Azure from the Wizard's AI review add-on, opens a pull request, grants the optional actions: read and pull-requests: write, and refuses empty or malformed values so a caller never gets ai-review: true without them, --review-token-scope defaults to https://cognitiveservices.azure.com/.default while a Foundry project endpoint needs https://ai.azure.com/.default, --tools (claude, copilot, both by default, or none) opens one pull request on aifactory/ai-tools that never overwrites an existing file and merges .claude/settings.json, --print-oidc only reads and prints the OIDC subject prefix for the add-on's federated credentials PREFIX:pull_request and PREFIX:ref:refs/heads/main, and the GitHub CLI needs admin rights for the ruleset and environments, write access plus workflow scope for --ai-review, and write access for --tools.
- **parseArgs: AI_OPTIONS value handling**: An empty or absent AI review flag value is stored as '' so checkAiReview refuses it with a plain reason, and a command generated with a blank never turns the review on half-wired.
- **plan(): existingRulesetId**: plan() takes the id of an existing ruleset with the same name so a rerun updates that ruleset instead of creating a second one.
- **plan(): requireCodeOwnerReview for profile solo**: The solo profile does not require a code-owner review because a solo customer has no second person and GitHub never lets an author approve their own PR, so merge safety rests on the gate check, where secrets, the red zone, confirmed critical/high findings and yellow/red infra still fail and only the bypass actor (the itm8 team or the repo admin) can override.
- **OPTIONAL_PERMISSIONS**: actions: read and pull-requests: write are the permissions gate 0.5.0 and later can use besides contents: read and id-token: write, as in templates/aifactory-gate.yml, and both stay optional so the gate works without them.
- **addOptionalPermissions()**: addOptionalPermissions adds only the optional permissions the caller does not name yet, to the gate job's own permissions block or else the workflow's, never changes a value already named, and leaves a block it cannot extend safely (write-all, read-all, {} or no block) as it is.
- **setAiReview()**: setAiReview changes only ai-review, review-endpoint, azure-client-id, azure-tenant-id and review-token-scope in the gate job's with: block (replacing or adding them) plus the missing optional permissions, keeps every other line including comments, throws a plain-language error for a caller it cannot change safely, and does not refuse a caller without the optional permissions.
- **mergeClaudeSettings()**: mergeClaudeSettings only adds the itm8 marketplace and plugin to an existing .claude/settings.json, never changes a key that is already there (a different value is reported as kept), and throws when the file is not a shape it can merge into.
- **toolFilesPlan()**: The AI tool pull request always includes AGENTS.md plus the chosen claude and copilot adapters and never overwrites an existing file: .claude/settings.json is merged and every other existing file is kept and reported.
- **oidcPrefix()**: The OIDC subject prefix uses the repository full name returned by GitHub (GET repos/{repo} and actions/oidc/customization/sub), not the name typed in the command, because OIDC subjects are case-sensitive.
- **oidcSubjects()**: The gate's OIDC token carries only the subjects PREFIX:pull_request and PREFIX:ref:refs/heads/main because the gate job has no environment.
- **run(): rulesets read error handling**: setup-repo turns the rulesets 403 into a plain error because the first live test found that GitHub answers 403 for rulesets on a private repository of a free account.
- **run(): default tools**: The AI tool files are part of the standard setup (a run with --team or --reviewer) and of any run that names --tools, while a run that only turns the AI review on does not open a second pull request.

## `tests/canary.test.mjs`

- **canary test: facts fixture per canary branch**: The canary test runs the facts of each canary branch through the real policy, so a policy or reason-text change fails the test until CASES in scripts/canary.mjs is changed with it.
- **judge test: extra scanner reason**: A scanner that stops running adds a reason, and the canary reports that as a mismatch even when the verdict is the same.
- **judge test: tests in "gate / tests"**: The canary flags a gate that runs the tests in the verdict job again, as gate 0.5.0 and before did, because the tests must run in the separate "gate / tests" job.
- **fakeGitHub(): lostOnce option**: The fake GitHub option lostOnce simulates GitHub starting no workflow run for the first commit pushed to a branch.
- **fakeGitHub(): push run numbering**: In the canary fake, the push of a merge commit (parents: the judged base and the case head) gets run 100 plus the case's run, and each case's pull request run judged it on a base of its own, BASE-<branch>.
- **fakeGitHub(): jobs of a run**: The gate reuse job runs on a push only and the comment job on a pull request only, and a reused push skips the tests.
- **green canary test: force-push check**: The canary never force-pushes a case branch; only the canary's own push branches are moved with force.
- **legacy caller case: squash commit parents**: The legacy case's squash commit has one parent so no pull request leads to it, and not even a public repository's readable runs let it reuse a verdict.
- **legacy caller case: pull request comments**: The canary reads the legacy case's pull request comments even though its verdict is pass, because there must be none.
- **judge for a caller that grants less: startup_failure**: GitHub refuses to start a called workflow whose job asks for more permissions than the caller grants, which the canary reports as startup_failure.
- **judgeFullRun: skipped tests job**: A full run runs the tests, so a skipped tests job means the run did not run in full.

## `tests/dashboard.test.mjs`

- **dashboard test file header**: The check report sent to the customer's own dashboard (dashboard-url) carries the outcome and finding counts only.

## `tests/gate-workflow.test.mjs`

- **gate-workflow test file header**: The gate.yml shape tests read the workflow as text because this repository has no YAML dependency, check which job runs repository code, what it may do and what reaches the engine from it, and run the Test outcome step's script under bash for every way the tests job can end.
- **test: only "verdict" can be the required check**: The engine's reuse takes the run's verdict job by name, so no other job in gate.yml may look like it.
- **test: the verdict job cannot be skipped**: The verdict job runs with if: always() because GitHub counts a required check whose job is skipped as passed, so the job must run even in a cancelled run.
- **Test outcome cases: success job with failure outcome**: A tests job that reports failure gives the engine failure even when the job succeeded, because failing is never a way round the gate.
- **Test outcome cases: failed job reporting success**: A pass reported by a tests job that failed is not believed and reaches the engine as skipped.
- **Test outcome cases: failed job with skipped outcome**: A failed tests job with a skipped outcome means checkout or setup-node failed and the tests did not run, so the engine gets skipped.
- **Test outcome cases: failed job with cancelled outcome**: A failed tests job with a cancelled outcome means the tests hit the job's timeout, so the engine gets cancelled.
- **Test outcome cases: skipped job with a test command**: A skipped tests job with a test command set is a push whose reuse fell through in the verdict job, so the engine gets skipped.
- **Test outcome: forged workflow command**: The Test outcome step never prints what the tests job wrote, because it could be a workflow command.

## `tests/report.test.mjs`

- **summary: AI review failure next to a scanner that did not run**: When a scanner did not run next to an AI review failure, the summary names both parties and the add-on (the customer admin) leads.

## `tests/reuse.test.mjs`

- **reuse test file header**: A push to main reuses the verdict of a pull request's gate run only when that run judged exactly the same change.
- **find(): verdict file that disagrees with its job**: Reuse does not trust a verdict.json that disagrees with its verdict job, because a test can overwrite verdict.json after the engine wrote it while the job's outcome comes from the engine's exit code, which a test cannot change.

## `tests/setup-repo.test.mjs`

- **solo profile test**: The solo profile leaves the gate check and the bypass actor untouched, so the gate still gates the serious cases.
- **AI review argument tests**: setup-repo is the only writer of the caller's AI review values, so it must refuse a half-wired setup (ai-review: true with an empty or malformed value) before anything is changed.
- **withoutOptional() test helper**: The template without the actions and pull-requests permission lines stands for a caller written before gate 0.5.0.
- **run --ai-review pull request body**: The AI review pull request says the review runs in the add-on in the customer's own Azure, never at itm8.
- **AI tool files tests**: Every AI tool follows the same rules: AGENTS.md plus thin adapters, added in one pull request that never overwrites an existing file.
- **test: no template describes the AI review**: The AI tool templates must not describe how the AI review works or address a reviewer, because such a change is itself flagged by the gate's steering check.

## `tests/steering.test.mjs`

- **steering test file header**: Reviewer-steering detection reports an instruction to the reviewer or a model and hidden text but not text that describes the review; the model side is measured by the private evaluation set, and these tests cover the prompts, the hidden-text check and how findings reach the policy.
- **hiddenTextFindings: line numbers in a later hunk**: A hidden-text finding in a hunk further down a file counts lines from that hunk's own start line, and removed lines do not count.
