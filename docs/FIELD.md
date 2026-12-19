# Sanko Field rehearsal

Two invented visits share a local plant label. They belong to separate people. This is a practice exercise. Never enter real personal or practitioner information. No model, WhatsApp, Vault, Atlas, consent registry, evidence or training connection is enabled.

## Single-browser walkthrough

On the signed-in website open Control Room → Sanko Field (#field). All roles are deliberately selectable in the same tab. The tab uses session storage to replay fictional actions and recover incomplete answers on reload. The local rehearsal is independent from the home-server exercise. Reset clears the tab's rehearsal.

1. Open Adunni's visit as Tunde. Switch to the practitioner to permit notes, then continue as Tunde.
2. Select Ewe A, Leaves, Fresh and Further details withheld. Send for read-back. For a correction exercise deliberately choose Dried instead and ask for a correction at read-back.
3. Check the version as the practitioner. Request a correction or confirm and send to Felix.
4. In the Control Room, provide a reason for approval or return. The agent revises returned notes. The practitioner must confirm each new version before another decision. Review the changed fields and history.
5. Switch to the practitioner to test withdrawal. Try declining the second visit. A decision note documents the explanation for this case only. No reuse is authorised.

## Separate devices on the home server

Use the configured named owner account (ADMIN_ACCOUNTS and SANKO_OWNER_REF) over a trusted private HTTPS connection. Open /admin/field/ from the Control Room. The Field queue is separate from live approvals. This exercise runs in a single server process. Restarting it clears all records and grants.

1. Select a visit and open Manage practice access. Generate one code for the field agent and a separate code for the simulated practitioner. Deliver them separately for the exercise. Never share the admin password.
2. Each participant opens /field/ in a separate tab or device and enters only their own code. Use Refresh to pick up the other person's actions. Only the owner can review and decide. Test revocation before submission.
3. A bearer code lasts 30 minutes for exactly one fictional visit and one role. Reissue invalidates the previous code. Exit clears the tab's code. Revoke both to invalidate the codes on the server. Restart visit clears one case and revokes both codes.
4. Only issued codes authenticate guests. They do not prove real identity or authority. Revocation blocks subsequent server requests. Previously displayed information cannot be recalled remotely.

## Before a live pilot

Qualify identity and independent assisted confirmation, consultation and versioned permissions, privacy, retention, access control and incident response. Validate translations with practitioners. Design encrypted disconnected capture, idempotent sync, revocation and device erasure. Review any research, rights, reuse and benefit-sharing arrangements independently. Keep live integration off until separately approved.

Run `node --require ./tests/helpers/offline.js --test tests/field.test.js` from the repository root.
