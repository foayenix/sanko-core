# Owner Control Room

## First run

Use `npm run preview:admin` and open `http://127.0.0.1:4174/admin` on the same
machine. The preview uses fictional data. Approvals in the preview last only
until the process stops. Do not enter real records or expose the preview server.

For the private backend, back up the database, check `npm run migrate:status`
and apply pending migrations with `npm run migrate`. Migration 031 requires
PostgreSQL 15 or later and queues existing admin formulation suggestions.
The existing deployment still works without the new inbox if 031 is missing.

1. Generate a named account with `npm run admin:account -- felix OP-4C21`,
   replacing the example reference with your unique operator reference.
2. Put the generated entry in `ADMIN_ACCOUNTS`. Set `SANKO_OWNER_REF` to just
   that reference. Omit the legacy shared password. Duplicate references,
   blank configuration and legacy logins cannot access the new owner routes.
3. Restart the backend and sign in at `/admin` on your private server. Keep
   HTTP Basic Auth behind a private connection with TLS. Never put operator
   credentials or a service key in the public landing site.
4. Verify the displayed account reference, the Approvals panel, the database
   backup status and the demo workflow using fictional records before a pilot.

The owner gate applies to editorial decisions, proposals in Plants and
detailed Vault comparisons. Existing operator permissions for summary access,
sign-ups, source readings and submitting suggestions through Review remain.
If you alone should review those areas, configure only your named account.
This is not a general staff permission system.

## Connect the website to your server

The website only opens links. Saving an address does not start a service, check
its identity or send it the website password. With no address saved, the links
are inactive. Keep the two sign-ins separate.

When another app already uses port 3000, choose a free port such as 7319.
On the server, set `PORT=7319` in the private, untracked `.env` for Sanko and
restart the configured backend. Keep `SANKO_LOCAL_ONLY=true` for a fully local
setup with the required local dependencies. Update any existing local proxy
upstream and enabled service origins that depend on the old port.

In the Control Room on that same machine, expand **Server address**, choose
**Use port 7319** or enter the correct `http://127.0.0.1:PORT`, then choose
**Save on this browser**. Verify it is the Sanko process before signing in.
On another device, use the private HTTPS origin without a path or credentials.
**Reset** removes the saved connection and disables the links.

## Daily work

- **Today** links to approvals, test applications, unanswered enquiries and
  pending readings among the newest 50 sources. Flagged items are diagnostic
  signals, including up to 50 recent events. An editorial decision keeps the
  original flag and model confidence intact.
- **Vault** displays up to 100 active records. Open **View & propose** to
  compare a field, enter a suggestion and give its source. Details are read
  on demand and require a database audit entry. A change before submission
  requires reopening the form. A change before approval blocks approval.
- **Plants** accepts a single private proposal. Use public citations and
  non-identifying evidence only. A blank botanical field can be returned
  for research. Duplicate pending names with the same botanical name,
  language and region are rejected. CSV selection only previews file details.
- **Approvals** shows the oldest 50 waiting proposals and the latest 50
  decisions. The owner may approve a suggestion they submitted. Inspect
  the source, record a reason, then approve or return. Returned items can
  be revised as new submissions. The authenticated reference and date are
  attached server-side. A second decision on the same proposal is refused.
  Correction decisions are removed with the source correction on erasure.
- **Readings** corrects a transcript and retains the earlier reading. Check
  any affected records separately. **Sign-ups** records pilot decisions and
  enquiry responses. Access lists and outgoing communication remain separate.
- **Quality** shows bot feedback and evaluation status. **System** shows
  configuration, usage and backup information. Configuration labels are
  not live uptime checks.

Editorial approval does not change a practitioner's Vault, notify anyone,
publish a plant, certify a botanical identification, classify data for
training, grant contributor consent or release a model. Existing research,
governance, publication and release checks remain independent.

See [Sanko Library](LIBRARY.md) for company documents, owner access and local filing.
