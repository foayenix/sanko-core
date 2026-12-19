# Human review in Sanko

AI can prepare a draft. The person responsible for the record checks it, can correct it and makes the decision. Earlier decisions are evidence for the next review. Confidence, repetition, a previous approval and a general “yes” never grant permission.

## Who decides

- In the Library, the named owner checks the original, title, department and explanation before the Custodian files it. An approved phrase can suggest a destination. Conflicting examples leave the choice open. Keep aliases for later retrieval.
- In the Plant Atlas, expand a research result and choose **Copy Atlas citation**. In the home Control Room open **Plants**, paste it, choose **Check citation** and load the draft. The server checks the DOI and full table row against the installed public snapshot. Compare the printed label and voucher with the proposed full name. A missing label needs human research. Keep the botanical field blank until resolved. Submission creates a pending proposal.
- In **Approvals**, the named owner sees up to five decisions for the same local name, language and region, or three for the same field of one Vault record. Return with a reason and revise as a new proposal. Approving a correction records a judgement. Only the practitioner can change their Vault. Taxonomic adjudication, catalogue publication and any model promotion remain separate.
- In WhatsApp and the simulator, only the practitioner in that channel can accept the current draft. Review the exact values and index suggestions. Choose **Use local** to prepare a new draft with every botanical match removed. Verify the revised draft before saving. Tap **Approve** or **Return** with the displayed code within ten minutes. To explain a plant decision, type e.g. `Return A1B2C3D4E5 | Check the spelling against the voucher` using the actual code. Leave out personal details. Then describe the correction and check the next draft. Ordinary new conversation replaces a pending draft. Read-only shortcuts remain available.
- The bot can show up to three earlier reasons for the same set of plant labels, language and region for this practitioner and channel. Spelling marks matter. These notes stay outside model prompts. They cannot update a species mapping. This is retrieval of human examples, with no model training.
- Profile changes, specimen labels, account downloads, enabled patient tools and evidence intake also require review. The exact typed account deletion command remains a separate user action. Consent belongs to the patient. Evidence authorisation, independent review and release stay in their own workflows. Growth Desk copy remains a draft for manual use.

## Operating limits

Raw messages, original media, private drafts and operational logs can be stored before classification. Approval controls changes proposed by the agent. The server consumes the code once before attempting the operation. A decision is permission, not proof of completion. Check the receipt or /recent after an interruption. Never replay a failed side effect automatically. A changed record needs fresh review. Pending payloads are cleared when consumed, superseded or expired on the next review interaction. Conversation history has its own retention. Account deletion cascades review rows.

## Rollout

1. Back up the private database. Run `npm run migrate` through migration 032 and check `npm run migrate:status` before restarting the home server with the matching code. Keep the service role on the server. Missing review storage blocks model writes.
2. Use the named owner account and the existing private server connection in OWNER_CONTROL_ROOM.md. The hosted walkthrough cannot access home records. Deploy the Atlas assets from the same revision. No private endpoint or login is linked from the Atlas.
3. Test with fictional records in the simulator. Check a returned name, a revised spelling, a stale edit and a repeated code. Repeat on a test WhatsApp number before pilot use. The synthetic evaluation driver exercises expected approvals only in its fake store.
4. Keep contributor terms and existing release gates unchanged. Admin formulation corrections also need an approved owner decision before the separate classification, consent and ledger checks for export. Never export reasons as training prompts.
