# Running Sanko on a home server

## Start with a fictional account

Use a private Mac with Node 24, ffmpeg, a local Supabase stack (including its private sanko-media bucket), an installed Ollama model with tools, and local Whisper. Start on the 64 GB machine for the existing 32B model. Measure processing time and memory before choosing a permanent host. These controls are opt-in. Nothing downloads weights, migrates existing hosted data, trains on records or enables patient tracking.

Install dependencies with `npm ci`. Copy .env.example to a private .env if needed and supply local keys, database settings and an admin password. Keep the existing operational settings in the [README](../README.md). Example overrides for a single host follow.

```dotenv
SANKO_LOCAL_ONLY=true
SANKO_HANDOVER=true
SUPABASE_URL=http://127.0.0.1:54321
LLM_PROVIDER=ollama
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen2.5:32b-instruct-q4_K_M
VISION_BACKEND=off
WHISPER_BACKEND=cli
WHISPER_CLI_MODEL=medium
WHISPER_LANGUAGE_MODE=auto
SANKO_SPEECH_ROUTES={}
ALERT_WEBHOOK_URL=
AGENT_TOOLS=vault
```

Preinstall weights before handling private data. Disable cloud features on the **Ollama daemon** with [OLLAMA_NO_CLOUD=1](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features) and restart that daemon. Restrict outbound access for the local model services, Supabase and speech adapters. Sanko checks the immediate destination, disables inference redirects and proxies, checks Ollama metadata before sending prompts and rejects remote model tags. A local relay, CLI binary or storage backend can still contact other machines. Audit those separately.

The app binds to 127.0.0.1. Meta WhatsApp still carries messages externally. Test in the simulator before exposing any webhook. Keep admin, simulator, database and model ports private. For WhatsApp expose only the required signed webhook route over HTTPS, with production signature verification. Do not describe this deployment as fully offline.

Check the target of **SUPABASE_DB_URL** separately before running database utilities. Use only a local database. Back up existing installations first. Verify the encrypted database restore with `npm run backup:verify` and independently back up and restore Storage objects, configuration and models/local. Keep the encryption key separately. Resolve any [027 migration conflict](BRANCH_REVIEW.md) before applying changes.

```sh
npm run migrate:status
npm run migrate -- --dry-run
npm run migrate
npm run model:lab -- check
npm run doctor
npm start
```

Check that migration 030 was applied. In /admin → Quality, Model Lab shows policy settings, next-start selection, previous model, language routes and the latest local comparison. Settings alone cannot verify service isolation.

## Pick up a conversation

Recent turns use the existing 40-message, 24-hour history. At the end of each enabled registered turn the last message can hold a versioned checkpoint. It contains only the code of the last successful formulation read, save or edit and an optional question category. Other final actions or incomplete turns leave no hint. A later blank checkpoint supersedes earlier ones. This does not recover an unsaved draft or a crashed turn.

When recent history is empty, the next model can see that practitioner's latest hint for up to 30 days. The agent is instructed to confirm the record and ask before editing. The existing read-before-write guard requires a real read. A hint grants no write permission. Question detection is heuristic and unfamiliar wording gets a generic review prompt. The 30-day limit controls reuse, not physical retention. Clearing messages or deleting the account removes the hints with the messages. Set SANKO_HANDOVER=false and restart to disable reads and writes.

## Compare and roll back chat models

Use distinct, immutable local model tags. Never replace weights behind a scored tag. Keep the old model installed. Run both against the same reviewed suite and tool profile, substituting your model names and operator reference.

```sh
npm run model:lab -- status
npm run eval -- --validate-only
npm run eval:bakeoff -- current-name,candidate-name --reviewed-only --require-count 100
npm run model:lab -- promote candidate-name OP-4C21
npm run model:lab -- check
```

Promotion requires two complete Ollama results on the current reviewed cases, at least 100 practitioner approvals, no errors, no candidate plant hallucinations and no score regression. An editorial review does not qualify. Review failures manually as well. If the threshold is unmet, keep the incumbent. No automatic changes follow a comparison.

The selection is written atomically to the private models/local/active.json and overrides OLLAMA_MODEL on the next local start. Drain in-flight work, restart the app and any WhatsApp worker, then confirm the running model in Quality. Test a read, a correction and a voice note with fictional data. To revert once, run `npm run model:lab -- rollback current-name OP-4C21` with the exact previous tag and restart both. This changes model selection only. Protect local scorecards and the state directory from modification by other users.

## Compare speech engines

Use approved, non-patient recordings and speaker-checked references outside Git. Keep a test set separate from training. Include multiple speakers, dialects, background noise and code-switching. Start with yo, ig, ha, pcm, en and mixed. Use the same clips for all engines. The following file illustrates the format. Only mark an actual recording approved after permission and review.

```json
{
  "cases": [
    {"file":"sample.wav","language":"mixed","approved":true,"reference":"Èfírín sample 2 g","terms":["Èfírín","2 g"]}
  ],
  "candidates": [
    {"url":"http://127.0.0.1:8091/v1","model":"example-local-asr-v1"}
  ]
}
```

Run `npm run speech:compare -- /private/bench/manifest.json`. The configured Whisper baseline and local candidates receive mono 16 kHz WAV. Supply a trusted local server accepting multipart POST /v1/audio/transcriptions with file, model and response_format=json. It must return a text string in JSON and may return language. The example name is a placeholder. No adapter receives an OpenAI key. A failed comparison leaves the previous report intact.

The private speech.json report contains aggregates per model and language. Word error rate preserves diacritics. Missed terms count missing whole token sequences. Number errors flag differences in the ordered digit strings, including added numbers. They do not compare spoken number words or assess meaning. Inspect false additions and units with speakers. Never infer safety or dialect support from a small sample.

After review, set this in .env and restart the app and worker.

```dotenv
SANKO_SPEECH_ROUTES='{"yo":{"url":"http://127.0.0.1:8091/v1","model":"example-local-asr-v1"}}'
```

A stated preference selects an engine without forcing its decoder. A default route is optional. Unmapped preferences use the baseline. A selected service failure stops transcription. Each successful voice recording stores its engine and model with the transcript. Custom engines are unscored and the assistant is prompted to check names and quantities. To undo, restore the previous routes or use {} and restart.
