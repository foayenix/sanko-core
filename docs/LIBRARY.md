# Sanko Library and the Custodian

One folder of incoming **company documents**, one named owner. The website
provides a launch button and a sample exercise. Real files go from the owner's
browser to the private Sanko service and then to Paperless-ngx on that computer.
The service does not need Meta, the practitioner database or a cloud model.

## First run on your Mac

Use Node 24, Git and a running Docker installation with Compose v2. Use a
private OS account on an encrypted drive. Reserve ports 7319 for Sanko and
7320 for Paperless. This setup leaves port 3000 alone.

To keep another working checkout intact, use a fresh folder.

```sh
git clone --single-branch --branch codex/knowledge-lives-on https://github.com/foayenix/sanko-core.git sanko-library
cd sanko-library
npm ci
npm run library
```

1. Choose a separate local password of at least 12 characters. Typing is hidden.
   The standalone username is **owner**. Do not enter your public site password.
2. The launcher creates a dedicated Compose project called `sanko-library`.
   Allow time for the first image downloads, conversions and database migrations.
   Keep the terminal open. On subsequent launches use `npm run library` from the same folder.
3. Open [the local Library](http://127.0.0.1:7319/admin/library/) on the same Mac.
   In [Control Room → Sanko Library](https://www.sanko.africa/control-room#library)
   choose **Set address** or **Change address**, save `http://127.0.0.1:7319`
   and choose **Open Library**. This override is specific to this browser and
   leaves other tools alone. If the private Control Room already uses 7319,
   start with `SANKO_LIBRARY_PORT=7321 npm run library` and save port 7321 instead.
   A loopback address on a phone refers to the phone itself. For remote access
   use the integrated server behind your private HTTPS connection.
4. Run the test below before trusting the archive. Do not delete source copies.
   Stop the local web app with Ctrl+C. To stop the background containers without
   removing data run `npm run library -- --stop`. Never use Compose down with -v.

## Two-minute check

Create a disposable plain-text file called `scan_001.txt` containing the lines
“Workshop invoice” and “Amount due”. Drop it into the local Library.

- Wait for **Filed** and open **Finance**. Download the original and compare it.
- Drop the same bytes again with a new name. Expect one receipt and a duplicate notice.
- Drop a second text file containing “Notes for discussion”. Choose **Review**,
  open the file, change the title and choose Strategy. Save and reload.
- Try a fictional scanned PDF and a small DOCX. Verify OCR, title and department
  manually. Check any mixed-language documents carefully. The bundled OCR uses English.
- Restart and verify both the catalogue and downloads. A visible receipt alone
  does not prove the original is recoverable.

## What happens to each file

Each upload is capped at 25 MiB. Accepted formats are PDF, JPEG, PNG, UTF-8 TXT,
DOCX, XLSX and PPTX. The upload checks extensions and basic signatures. Use
trusted files only. The check is not a malware scanner.

Paperless holds the file, original filename and extracted text. A SHA-256
receipt prevents resending identical bytes already in this catalogue. The
worker checks the Paperless v10 task ID, the Library tag and the original bytes
before applying a department tag. It preserves unrelated tags. Files remain
private. A generic scan name can pick up a title from the first short line.
A new version with different bytes gets a new receipt. No automatic merging,
deletion, outbound sharing, grants or updates to Growth Desk.

The twelve departments are Corporate, Finance, Legal, Research, Product, Funding,
Partnerships, Brand, Operations, People, Governance and Strategy. The Custodian
uses English rules on the filename and extracted text. Unclear results,
possible duplicates and some sensitive terms require owner review. These flags
are advisory and occur after intake. Keep patient data, practitioner knowledge,
raw interviews, passwords and secret formulations out of this archive.

To add suggestions for ambiguous items, set `SANKO_LIBRARY_MODEL` to an installed
local Ollama model when starting. The optional service checks the model on
127.0.0.1 port 11434, then submits a filename and up to 4,500 extracted characters.
Use a trusted offline model and service. The model can suggest one of the twelve
shelves. It cannot approve or share. Corrections change that document and its
history. They do not train a model.

## Operations and recovery

- Use a **single writer** and a dedicated Paperless instance per private OS
  account. Do not run standalone and integrated workers on the same archive.
  The standalone launcher reads exported environment variables, not the
  repository's .env. With a preconfigured `ADMIN_ACCOUNTS` and `SANKO_OWNER_REF`
  it uses the existing owner account. Otherwise it creates its own local login.
- To integrate an existing dedicated Paperless v3.6.2 instance, configure
  `SANKO_PAPERLESS_URL` (loopback only) and `SANKO_PAPERLESS_TOKEN` in the
  private backend environment. Use a service account with document add, view
  and change, tag add and view, and Paperless task view. Enable local OCR and
  Tika/Gotenberg for Office documents. Use the named owner in
  [Owner Control Room](OWNER_CONTROL_ROOM.md) and open /admin/library/.
  This connection manages only documents deposited through Sanko. Existing
  unrelated Paperless files are not indexed. Never put tokens on Vercel.
- The standalone installer creates a restricted service user. On a fresh
  database the maintenance account `sanko-admin` has no usable password.
  For local maintenance you can assign one interactively with
  `docker compose --env-file ~/.sanko/library/compose.env -f ops/library.compose.yml exec webserver python3 manage.py changepassword sanko-admin`
  and sign in at http://127.0.0.1:7320. Keep the Paperless web port private.
- Keep the server running until tasks finish. **Check task** means the
  original could not be verified, the task timed out or Paperless was
  unavailable. Check Paperless tasks and the connection before resuming.
  If a submission was interrupted before a receipt appeared, check Paperless
  before uploading again. Never assume an uncertain transfer failed.
- Company data is stored in Docker volumes and private receipt metadata,
  filenames, filing history, account hash and settings in `~/.sanko/library`.
  Protect both with encrypted storage. Before real use make a consistent,
  encrypted backup of both, including database, media, data and queue volumes.
  Stop writes and verify recovery on a separate machine with fictional files
  first. The Vault backup and Growth Desk export do not include this library.
  Browser Basic Auth may stay signed in until your browser is closed.
- The launcher binds to the local machine only. Do not publish its ports or
  bypass authentication. If using the full server, provide TLS on the private
  connection and enforce access controls separately from the website login.
