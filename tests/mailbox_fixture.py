import os
import sys
from email import policy
from email.parser import BytesParser
from pathlib import Path
from unittest.mock import MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src' / 'mail'))
import mailbox as mail

raw = b"""From: Test <sender@example.org>
To: Hello <hello@sanko.africa>
Reply-To: editor@example.org
Subject: Meeting
Message-ID: <id@example.org>
Content-Type: text/html

<head><style>Hidden</style></head><p>Hello &amp; welcome.</p><img src="https://example.org/a"><script>never()</script>
"""
msg = mail.parse(raw, '42-5', True)
assert msg['delivered'] == ['hello@sanko.africa']
assert msg['recipient'] == 'editor@example.org'
assert msg['text'] == 'Hello & welcome.'
client = MagicMock()
client.select.return_value = ('OK', [b'1'])
client.response.return_value = ('UIDVALIDITY', [b'42'])
client.uid.side_effect = [('OK', [b'5']), ('OK', [(b'1 (UID 5 BODY', raw), b')']),
                          ('OK', [(b'1 (UID 5 BODY', raw), b')'])]
with patch.object(mail, 'connect') as conn:
    conn.return_value.__enter__.return_value = client
    assert mail.receive({'action': 'list'})['messages'][0]['key'] == '42-5'
    assert mail.receive({'action': 'read', 'key': '42-5'}) == msg
    try:
        mail.receive({'action': 'read', 'key': '41-5'})
        raise AssertionError()
    except ValueError:
        pass
with patch.dict(os.environ, {'SMTP': 'fixture.invalid', 'USER': 'test', 'PASSWORD': 'fixture', 'SENT': ''}), \
        patch.object(mail.smtplib, 'SMTP_SSL') as mock:
    result = mail.submit({'from': 'hello@sanko.africa', 'to': msg['recipient'], 'subject': 'Re: Meeting',
                          'text': 'Thank you', 'parent': msg['messageId']})
    assert result['accepted']
    sender, targets, body = mock.return_value.__enter__.return_value.sendmail.call_args.args
    assert sender == 'hello@sanko.africa' and targets == ['editor@example.org']
    reply = BytesParser(policy=policy.default).parsebytes(body)
    assert reply['In-Reply-To'] == '<id@example.org>'
    assert reply.get_content().strip() == 'Thank you'
