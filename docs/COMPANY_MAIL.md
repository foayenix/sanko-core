# Company inbox

One named owner, one dedicated Sanko business mailbox, two addresses. The provider receives mail even while the home server is offline. The private Control Room reads the mailbox on demand. This feature is disabled by default and requires Python 3.10+ with its standard library on the home server. Enabling it allows the server to contact the configured mail hosts independently of local model settings.

## Connect

1. Set up a dedicated mailbox for felix@sanko.africa and a send-and-receive alias for hello@sanko.africa. Keep unrelated personal mail and patient information out of this account. The provider must allow password or app-password sign-in over IMAP with implicit TLS on port 993 and SMTP with implicit TLS on port 465. OAuth-only accounts require another adapter.
2. Check existing mail routing before changing it. Use your provider’s domain-specific MX, SPF and DKIM instructions. Preserve the website records. Check both identities in webmail and enable third-party mail clients. For Namecheap Private Email, consult the [mail client settings](https://www.namecheap.com/support/knowledgebase/article.aspx/1179/2175/general-private-email-configuration-for-mail-clients-and-mobile-devices/) and [alias settings](https://www.namecheap.com/support/knowledgebase/article.aspx/10791/2215/how-to-create-an-alias-for-namecheap-private-email/).
3. Use the named owner account in OWNER_CONTROL_ROOM.md. Put the following in the private home server environment only. Supply SANKO_MAIL_PASSWORD through the server’s local secrets configuration. Never put credentials in the website, repository or chat.

```dotenv
SANKO_MAIL_ENABLED=true
SANKO_MAIL_USER=felix@sanko.africa
SANKO_MAIL_IMAP_HOST=mail.privateemail.com
SANKO_MAIL_SMTP_HOST=mail.privateemail.com
```

4. Restart the backend. Open Company inbox under the private server links or visit `/admin/mail/` on the home server. Test both addresses from a separate test account, including a reply. Verify the actual From address and check the provider's Sent folder. If the provider does not automatically file sent mail, set SANKO_MAIL_SENT_FOLDER to the exact IMAP folder name and restart. Leaving it blank disables Sanko’s extra copy.
5. To disconnect, turn SANKO_MAIL_ENABLED off, restart, and revoke any dedicated app password. This leaves the provider mailbox intact.

## Scope

The inbox shows 25 messages per page, refreshed on request. Only messages visibly addressed to the two configured identities in To or Cc are shown. Use webmail for Bcc, forwarding, attachments, larger messages (over 5 MiB), truncated text, unsupported addresses, Sent and search. HTML is converted to inert text. Sender headers can be misleading. Verify unexpected requests independently.

Reply goes to one address, preferring Reply-To. Check it against the sender in the message view. Review shows the final From, To, subject and text. Approve and send consumes one short-lived preview. Only a new review can authorise an edited reply. Restarting clears previews. Use one private backend process or sticky routing. No automatic sends, background mailbox ingestion, model access or cross-posting to the Library. SMTP acceptance does not confirm delivery. Check webmail before retrying an uncertain send.
