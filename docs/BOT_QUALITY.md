# Sanko bot feedback and daily review

The WhatsApp practitioner agent and private simulator share these changes.
The public website example is scripted. It cannot reach the Vault.

## Try it with fictional records

1. Open the protected `/simulator` on your server and choose Help.
2. Use `/recent` to see the last three Vault references and dates. Choose a
   reference to see its condition and local plant names. These requests use the
   existing owner-scoped tools and audit log. Neither shortcut authorises edits.
3. Choose Report a problem or send `/feedback`. Select `/feedback voice`,
   `/feedback plant` or `/feedback reply`. A report leaves the record alone.
   To correct a saved entry, send the reference and the change separately.
4. Open Bot feedback in the model section of `/admin`. Report a second voice
   issue in the same channel and look for case 58. A single issue in each
   channel stays separate. Repeat reports can come from the same person.

The shortcuts are English and require a single text or interactive message.
A voice note or image caption goes through the normal media path. Shortcuts
need the bot and its database running and can wait behind a queued turn.
They make no inference call and do not enter the model's conversation history.
Normal conversations still use the configured language and provider.

## Run on a home server

From the repository root with its regular server environment loaded, use
`npm run bot:review` to inspect counts without inference. Run the following to
test selected cases immediately and again 24 hours after each run completes.

```sh
npm run bot:review -- --run --watch
```

Keep the process running under your existing service manager to resume after a
restart. Omit `--watch` for one run or when using a daily scheduler. A failure
exits nonzero in one-shot mode. Watch mode logs failures and retries the next
day. Stop it with Ctrl+C. This process is separate from the webhook so a test
does not run inside a WhatsApp request. It can still compete for local GPU time.

Use a local Ollama model and a numeric loopback URL. The runner checks the
model descriptor and refuses remote models and hosted providers. It reads
quality counts from the configured Supabase instance. For a home-only database
use the [local processing configuration](LOCAL_AI.md). The simulator writes to
the configured Vault, so use a separate test account and fictional content.
Test replays use a fresh in-memory store per scenario. No chat, audio, photo
or saved formulation supplies the test input.

## What changes over time

Each issue occurring at least twice in one channel during the last seven days
selects a built-in scenario for the next run. Selection is recalculated daily
and on dashboard load. Only one copy of each selected scenario runs per cycle.
A voice report tests the conversation after an uncertain transcription.
Measure audio accuracy separately with `npm run speech:compare` on approved clips.
The scenarios expose classes of mistakes. They cannot reconstruct a particular
incident from a category alone.

A targeted check fails on tool errors counted by the scorer, hallucinated plant
names detected by the scorer, missing required buttons, a score below 0.8,
interrupted turns or intercepted actions. Local results go to the process log.
They stay separate from full evaluation results. Review a failure, add a
fictional regression case, patch the prompt, tool or speech route and rerun
the check. Compare the next week with the prior week alongside turn volumes.
A lower count alone does not establish better accuracy. Test reviewed examples
with speakers before approving a model. The runner cannot retrain, promote,
change a plant mapping or modify the practitioner review gate.

## Data boundaries and limits

The default `SANKO_BOT_QUALITY=true` writes fixed category codes, event kind and
channel into the existing events table with a null practitioner reference.
The database adds a timestamp and row ID. No new migration is needed. A
timestamp can still correlate with other logs. These events inherit the
database's retention settings and have no owner link for account deletion.
Set `SANKO_BOT_QUALITY=false` and restart the service to stop new collection.
That setting leaves existing events, ordinary message processing, audit logs
and existing cost telemetry unchanged.

The dashboard reads up to the latest 1,000 events over 14 days. It warns if
the window is incomplete. Counts measure events, not distinct people. Model
turn counts exclude shortcuts, standard refusal buttons and account deletion.
A turn may have several issues. The simulator and WhatsApp have separate counts.

A successful lookup in the preceding exchange is required for a formulation
edit. The standard negative buttons skip the model. Interpreting other replies
and obtaining agreement still depend on the model. Receipt screening covers
common English phrases with a record code. Repeated equivalent formulation
writes are blocked within one turn. A new message, a differently worded
record or a connection loss before the database confirms a write can still
require checking the Vault. Use `/recent` before sending a record again.
