# Adding the AI review to a repository

The AI review is **optional**. Without it, the gate runs the deterministic checks as before
(tests, secrets, code security, dependencies and the path rules) and decides `pass`, `fail` or
`needs-person` from them alone. Nothing waits for the AI review, and nothing is blocked because it
is off.

When you want it, the AI review runs **in your own Azure**, as an add-on:

1. **Deploy the add-on.** Deploy the itm8 "AI review" add-on package from the Wizard into your own
   Azure subscription. It gives three values: `review-endpoint`, `azure-client-id` and
   `azure-tenant-id`. Deploying it needs no git connection, so you can do it before any code
   exists.
2. **Add each repository to the add-on.** The add-on trusts a repository through its GitHub OIDC
   subject prefix, which `setup-repo.mjs --print-oidc` prints.
3. **Turn it on in the repository.** Run `setup-repo.mjs --ai-review` with the three values. It
   refuses an empty or malformed value, so a repository never gets `ai-review: true` with a blank,
   and it opens a pull request instead of pushing.

You can add a repository at any time later: repeat steps 2 and 3 for it. The add-on stays the same.

itm8 does not host the model and does not keep a review identity or review values for you. The
gate sends the code under review only to the endpoint in your repository's caller workflow, which
is the review Foundry in your own Azure.

## What the gate needs

| Caller input | Value | Where it comes from |
| --- | --- | --- |
| `ai-review` | `true` | Written by `setup-repo.mjs --ai-review` |
| `review-endpoint` | The https origin of the review Foundry in your Azure | The add-on's outputs |
| `azure-client-id` | Client id of the add-on's managed identity, which the gate signs in as | The add-on's outputs |
| `azure-tenant-id` | Your Azure tenant id | The add-on's outputs |
| `review-token-scope` | `https://cognitiveservices.azure.com/.default` for an account endpoint; `https://ai.azure.com/.default` for a Foundry project endpoint | The default suits an account endpoint |

None of these is a secret. The gate signs in with the GitHub OIDC token of the run, so there is no
stored key anywhere ([`gate.yml`](../.github/workflows/gate.yml), steps *AI review values*,
*Sign in to the review Foundry* and *Model token*).

The gate calls the model deployments by the names in
[`policy/models.v1.json`](../policy/models.v1.json) (`review-find`, `review-verify`,
`review-explain`), so the review Foundry must have deployments with exactly those names. The
add-on creates them.

Code under review is passed to the models as data, never as instructions, and a finding must pass
an evidence check and a second model before it can block ([`README.md`](../README.md),
*AI review*).

## 1. Deploy the add-on (the Wizard)

Deploy the itm8 "AI review" add-on package from the Wizard into your Azure. The review Foundry, its
model deployments and the managed identity the gate signs in as all live in your subscription and
your tenant. When the deployment finishes, its outputs are the three values in the table above.
Keep them for step 3. They are not secrets.

The deployment does not need a repository, a git connection or any code. When you start a solution
before its code exists, deploy the add-on whenever it suits you, and add repositories later.

## 2. Add the repository to the add-on

The add-on's managed identity trusts a repository through two federated credentials:

| The gate runs on | Subject |
| --- | --- |
| A pull request | `PREFIX:pull_request` |
| A push to `main` | `PREFIX:ref:refs/heads/main` |

Issuer `https://token.actions.githubusercontent.com`, audience `api://AzureADTokenExchange` (the
`azure/login` default).

**The prefix.** A repository can use GitHub's immutable subjects, which carry the organization and
repository ids:

```text
repo:ORG@ORGID/REPO@REPOID:pull_request
repo:ORG@ORGID/REPO@REPOID:ref:refs/heads/main
```

When a repository uses this form, a credential written in the plain form `repo:ORG/REPO:…` does not
match, and Entra rejects the sign-in. So the prefix is always read from GitHub, never typed. It
comes from `GET repos/OWNER/NAME/actions/oidc/customization/sub`: `sub_claim_prefix` when
`use_immutable_subject` is true, otherwise `repo:OWNER/NAME`. This command reads it and prints it:

```bash
node scripts/setup-repo.mjs --repo OWNER/NAME --print-oidc
```

The first line it prints is the prefix alone, ready to give to the add-on. The add-on needs it for
each repository it trusts. The command only reads, and it also lists the two subjects. It refuses a
repository with a custom subject template (`use_default: false`), whose subjects have another
shape; write the federated credentials for those by hand on the add-on's managed identity.

**No environment subject.** The gate job runs without a GitHub environment, so its token never
carries `…:environment:NAME`. A credential for an environment subject is never used.

**Endpoint and scope.** An account endpoint (`https://NAME.openai.azure.com`) uses the default
scope `https://cognitiveservices.azure.com/.default`. A Foundry project endpoint
(`https://NAME.services.ai.azure.com/api/projects/PROJECT`) uses `https://ai.azure.com/.default`.

## 3. Turn it on in the repository (setup-repo)

Run this from a clone of this repository with the GitHub CLI signed in, with the three values from
the add-on's outputs. It is a dry run until `--apply`:

```bash
node scripts/setup-repo.mjs --repo OWNER/NAME --ai-review \
  --review-endpoint https://NAME.openai.azure.com \
  --azure-client-id 00000000-0000-0000-0000-000000000000 \
  --azure-tenant-id 00000000-0000-0000-0000-000000000000 \
  --apply
```

For a Foundry project endpoint, add `--review-token-scope https://ai.azure.com/.default`. To set
up the ruleset in the same run, add `--team SLUG` or `--reviewer LOGIN` (see
[`README.md`](../README.md), *Install in a repository*).

What it does: it reads the repository's caller workflow on the default branch and sets the five AI
review lines in the gate job's `with:` block (`ai-review`, `review-endpoint`, `azure-client-id`,
`azure-tenant-id`, `review-token-scope`). Where the caller's `permissions` do not name them yet, it
also adds `actions: read` and `pull-requests: write` (optional; see [`README.md`](../README.md),
*Caller permissions*); a value that is there is kept. No other line changes. It commits the file to
the branch `aifactory/ai-review` and opens a pull request. Running it again resets that branch and
updates the same pull request. It needs write access to the repository, and a GitHub CLI token with
the `workflow` scope (`gh auth refresh -s workflow`).

It refuses, exits non-zero and changes nothing, when:

- a value is empty,
- the endpoint is not an https origin (a project endpoint may add `/api/projects/NAME`),
- the client id or tenant id is not a GUID,
- the scope does not end in `/.default`, or a project endpoint comes without the
  `https://ai.azure.com/.default` scope,
- the caller workflow is missing, does not grant `id-token: write`, or does not call the gate
  exactly once.

Do not set `ai-review: true` by hand.

Merge the pull request. It changes a file under `.github/`, so with the standard profile the gate
asks for a person (the itm8 review team clears it). With `profile: solo` in the green zone, the
customer merges it themselves.

## 4. Check

On the next pull request, the job's *Sign in to the review Foundry* step succeeds, and the summary
has an **In plain words** paragraph, which is written only when the review ran. A clean change to
application code gets `pass`.

## Turning it off

Set `ai-review: false` in `.github/workflows/aifactory-gate.yml`. The gate goes back to the
deterministic checks alone. The add-on can stay deployed, or you can remove it from your Azure; the
gate needs nothing from it while the review is off.

## When the summary says the AI review needs a person

Each of these is `needs-person` (the policy's `aiReview.notCompleted`), never a hard fail:

| The summary says | Cause | What to do |
| --- | --- | --- |
| *AI review is on, but its values … are missing in .github/workflows/aifactory-gate.yml* | `ai-review: true` with an empty value. The gate does not try to sign in. | Run `setup-repo.mjs --ai-review` with the values from the add-on's outputs, or set `ai-review: false` until the add-on is deployed. |
| *The AI review did not complete (model token is missing)* | The sign-in failed. In the job log, *Sign in to the review Foundry* shows the Entra error; *No matching federated identity record found* names the subject that GitHub presented. | Compare the add-on identity's federated credentials with the output of `--print-oidc` (immutable or plain form), then the client id and tenant id. |
| *The AI review did not complete (review-find: HTTP 401)* or *(… HTTP 403)* | The token was issued for the wrong scope, or the identity may not call the deployments. | Match `review-token-scope` to the endpoint kind. Check the identity's access on the review Foundry in your Azure. |
| *The AI review did not complete (review-find: HTTP 404)* | The endpoint is wrong, or the deployments named in `policy/models.v1.json` do not exist there. | Check the endpoint against the add-on's outputs, and the deployment names on the review Foundry. |

Any other *The AI review did not complete (…)*, such as HTTP 429, a 5xx or a timeout, is usually
brief: run the job again.

Since gate 0.6.1 the summary of a review that did not complete says the customer admin acts and
links here. Before it, the summary called this "an itm8 problem"; the cause is still most often the
add-on, as above.

Gate versions before 0.4.0 do not have the first row. There, empty values also show as *The AI
review did not complete (…)*.
