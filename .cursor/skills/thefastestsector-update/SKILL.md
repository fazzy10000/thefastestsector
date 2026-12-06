---
name: thefastestsector-update
description: Mandatory workflow for every The Fastest Sector (thefastestsector) code change — sync latest main, plan with an intelligent model at most medium reasoning, wait for approval, implement on a new branch, open a PR, and deploy to staging. Use whenever the user asks to update, fix, add, change, build, ship, or deploy anything in thefastestsector / The Fastest Sector.
---

# The Fastest Sector — Update Workflow

Follow this skill for **every** update to this repo. Do not skip steps. Do not implement before the user approves the plan.

## Hard rules

1. Always start from the latest `main`.
2. Always plan first. Never code, commit, or open a PR until the user approves the plan.
3. After approval, always work on a **new branch** and open a **PR** into `main`.
4. Always deploy to **staging** when the work is ready, unless the user says otherwise.
5. **Never** deploy to production (`npm run deploy` / non-staging Wrangler) unless the user explicitly asks for production.

Also obey `.cursor/rules/verification-harness.mdc` for route parity, Worker/D1 tests, and `npm run verify` before calling multi-file work done.

## Step 1 — Sync latest main

From the `thefastestsector` repo root:

```bash
git fetch origin main
git checkout main
git pull origin main
```

Confirm a clean working tree on `main` before planning. If local dirty files exist that are unrelated to the request, stop and tell the user — do not mix their work into this update.

## Step 2 — Plan first (intelligent model, ≤ medium reasoning)

Before any implementation:

1. Launch a **planning-only** Task subagent with an intelligent model (prefer Claude Opus, Claude Sonnet, or GPT-class) and reasoning set to **at most `medium`** (allowed: `none`, `low`, or `medium` — never higher).
2. Give that subagent the user’s request plus relevant repo context. Instruct it to produce a plan only — no code edits.
3. Present the plan to the user in chat. Include:
   - Goal in one sentence
   - Files / areas likely to change
   - Implementation steps
   - Tests / verification to run (`npm run verify` when the change is multi-file UI, routing, or Worker)
   - Staging deploy note (`npm run deploy:staging` unless they opted out)
   - Risks or questions that could change the approach
4. **Stop and wait** for explicit approval (e.g. “looks good”, “approved”, “go ahead”). If they request plan changes, revise the plan and wait again.

Do not create a branch, edit files, commit, open a PR, or deploy during this step.

## Step 3 — Implement on a new branch (only after approval)

1. Create a descriptive branch from updated `main`, e.g. `feat/…`, `fix/…`, or `chore/…`.
2. Implement exactly what was approved. Prefer small, focused commits with clear messages.
3. Keep frontend contracts in `src/lib/contracts.ts` aligned with Worker responses when APIs change.
4. When routes change, update `e2e/route-manifest.ts` and Playwright coverage per the verification harness.
5. Before finishing: run the checks required by the harness (`npm run verify` for multi-file frontend / Worker / schema work; narrower targeted tests only when the approved plan scoped a tiny change).

## Step 4 — Open a PR

1. Push the branch to `origin`.
2. Open a PR into `main` with a clear title and body: what changed, how to test, and that staging deploy is included or skipped by request.
3. Do not merge the PR unless the user asks you to.

## Step 5 — Deploy staging (default on)

Unless the user said not to deploy:

```bash
npm run deploy:staging
```

That builds with `CLOUDFLARE_ENV=staging` and deploys the staging Worker. Report the result (success or error output) in chat.

If the user said not to deploy, skip this step and say staging was skipped per their request.

**Production is opt-in only.** Never run `npm run deploy` or otherwise target production unless the user explicitly requests production.

## Quick checklist

```
- [ ] Fetched and pulled latest origin/main
- [ ] Plan produced with intelligent model at ≤ medium reasoning
- [ ] User approved the plan
- [ ] New branch created from main
- [ ] Implementation matches the approved plan
- [ ] Verification / tests run as required
- [ ] PR opened into main
- [ ] Staging deployed (or skipped because user said so)
- [ ] Production left untouched
```
