"""One private mailbox operation per process. No message or secret in argv."""
import imaplib
import json
import os
import re
import smtplib
import ssl
import sys
from email import policy
from email.message import EmailMessage
from email.parser import BytesParser
from email.utils import formatdate, make_msgid
from html.parser import HTMLParser

TLS = ssl.create_default_context()
MAX_BODY = 5 * 1024 * 1024


class VisibleText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.hidden = 0

    def handle_starttag(self, tag, attrs):
        if tag in ('style', 'head', 'script'):
            self.hidden += 1
        if tag in ('p', 'br', 'div', 'li', 'tr'):
            self.parts.append('\n')

    def handle_endtag(self, tag):
        if tag in ('style', 'head', 'script'):
            self.hidden = max(0, self.hidden - 1)

    def handle_data(self, value):
        if not self.hidden:
            self.parts.append(value)


def addresses(message, fields):
    return [addr.addr_spec for field in fields for header in message.get_all(field, [])
            for addr in header.addresses]


def parse(raw, key, full):
    message = BytesParser(policy=policy.default).parsebytes(raw)
    senders = addresses(message, ['from'])
    targets = addresses(message, ['reply-to']) if 'reply-to' in message else senders
    result = dict(key=key, sender=senders[0] if len(senders) == 1 else '',
                  recipient=targets[0] if len(targets) == 1 else '',
                  delivered=addresses(message, ['to', 'cc']),
                  subject=str(message.get('subject', ''))[:400],
                  date=str(message.get('date', ''))[:100],
                  messageId=str(message.get('message-id', ''))[:400])
    if full:
        part = message.get_body(preferencelist=('plain', 'html'))
        text = part.get_content() if part else ''
        if part and part.get_content_subtype() == 'html':
            parser = VisibleText()
            parser.feed(text)
            parser.close()
            text = ''.join(parser.parts).strip()
        result.update(text=text[:80000], truncated=len(text) > 80000,
                      attachments=sum(1 for _ in message.iter_attachments()))
    return result


def connect():
    client = imaplib.IMAP4_SSL(os.environ['IMAP'], 993, ssl_context=TLS, timeout=12)
    client.login(os.environ['USER'], os.environ['PASSWORD'])
    return client


def receive(request):
    with connect() as client:
        if client.select('INBOX', readonly=True)[0] != 'OK':
            raise ValueError()
        validity = str(int(client.response('UIDVALIDITY')[1][0]))
        prefix = validity + '-'
        if request['action'] == 'read':
            epoch, uid = request['key'].split('-')
            if epoch != validity or not re.fullmatch('[0-9]{1,10}', uid):
                raise ValueError()
            # A partial FETCH bounds the amount read, including attachments.
            status, parts = client.uid('fetch', uid, '(UID BODY.PEEK[]<0.%d>)' % (MAX_BODY+1))
            raw = next(item[1] for item in parts if isinstance(item, tuple))
            if status != 'OK' or len(raw) > MAX_BODY:
                raise ValueError()
            return parse(raw, prefix + uid, True)
        start = int(request.get('offset', 0))
        status, data = client.uid('search', None, 'ALL')
        if status != 'OK':
            raise ValueError()
        uids = list(reversed(data[0].split()))
        batch = uids[start:start+25]
        rows = {}
        if batch:
            status, parts = client.uid('fetch', b','.join(batch),
                '(UID BODY.PEEK[HEADER.FIELDS (FROM TO CC REPLY-TO SUBJECT DATE MESSAGE-ID)]<0.16384>)')
            if status != 'OK':
                raise ValueError()
            for index, item in enumerate(parts):
                if isinstance(item, tuple):
                    # Servers can put the UID after the literal header bytes.
                    extra = parts[index+1] if index+1 < len(parts) else b''
                    metadata = item[0] + (extra if isinstance(extra, bytes) else b'')
                    match = re.search(rb'\bUID (\d+)\b', metadata)
                    if match:
                        uid = match[1]
                        try:
                            rows[uid] = parse(item[1], prefix + uid.decode('ascii'), False)
                        except (ValueError, LookupError, AttributeError, IndexError):
                            continue
        return dict(messages=[rows[u] for u in batch if u in rows], more=len(uids)>start+25,
                    omitted=len(batch)-len(rows))


def submit(data):
    message = EmailMessage(policy=policy.SMTP)
    message['From'] = data['from']
    message['To'] = data['to']
    message['Subject'] = data['subject']
    message['Date'] = formatdate(localtime=False)
    message['Message-ID'] = make_msgid(domain='sanko.africa')
    if data['parent']:
        message['In-Reply-To'] = data['parent']
        message['References'] = data['parent']
    message.set_content(data['text'])
    raw = message.as_bytes()
    with smtplib.SMTP_SSL(os.environ['SMTP'], 465, context=TLS, timeout=12) as client:
        client.login(os.environ['USER'], os.environ['PASSWORD'])
        client.sendmail(data['from'], [data['to']], raw)
    folder = os.environ.get('SENT')
    if folder:
        try:
            with connect() as client:
                if client.append('"' + folder + '"', '(\\Seen)', None, raw)[0] != 'OK':
                    return dict(accepted=True, copyFailed=True)
        except Exception:
            return dict(accepted=True, copyFailed=True)
    return dict(accepted=True)


if __name__ == '__main__':
    try:
        request = json.load(sys.stdin)
        result = submit(request['reply']) if request['action'] == 'send' else receive(request)
        print(json.dumps(result))
    except Exception:
        # Provider errors can contain message addresses and authentication data.
        sys.exit(1)
