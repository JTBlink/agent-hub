#!/usr/bin/env python3
"""Private protocol fixture for the companion CLI. Never performs SSH."""
import base64
import json
from pathlib import Path
import sys
import subprocess

if sys.argv[1:] == ['--version']:
    print('hc 0.1.23')
    sys.exit()
if sys.argv[1:3] == ['--json', 'machine']:
    args = sys.argv[3:]
    assert args in (['update', '--', 'build'],
                    ['add', '--name', 'lab', '--temp', '--via', 'custom transport'],
                    ['add', '--temp', '--', 'fixture.invalid'])
    (Path(__file__).parent / 'management').write_text(json.dumps(args))
    print('{}')
    sys.exit()
assert sys.argv[1:] == ['connect']
stream = sys.stdin.buffer
assert json.loads(stream.readline())['method'] == 'hello'
print(json.dumps(dict(result=dict(generation=1, methods=[
    'terminal.' + verb for verb in ('list', 'get', 'run', 'read', 'attach')
]))), flush=True)
state = Path(__file__).parent / 'fixture-state'
while header := stream.read(9):
    req = json.loads(stream.read(int.from_bytes(header[5:], 'little')))
    method = req['method']
    with (Path(__file__).parent / 'calls').open('a') as file:
        print(method, file=file)
    reply = dict(id=req['id'])
    params = req['params']
    added = json.loads(state.read_text()) if state.exists() else None
    if method == 'machine.list':
        reply['result'] = dict(machines=[
            dict(id='key1', name='build', state='connected', target='build-box',
                 version='1', why='private-diagnostic'),
            dict(id='key2', name='test', state='needs_login', target='private-address',
                 version='1')])
        if (state.parent / 'reassigned').exists():
            reply['result']['machines'][0]['id'] = 'replacement'
        if added:
            reply['result']['machines'].append(added)
    elif method == 'machine.exec':
        assert params['on'] == 'build'
        stderr = b''
        timed_out = False
        if params['argv'][:2] == ['sh', '-c'] and '/bin/.version' in params['argv'][2]:
            if (state.parent / 'replace-on-probe').exists():
                (state.parent / 'reassigned').touch()
            text = subprocess.check_output(params['argv'], text=True)
            code = 0
        elif Path(params['argv'][0]).parent == state.parent / 'Remote Tools':
            if params['argv'][1:] == ['--json', 'automations', '--help']:
                text, code = subprocess.check_output(params['argv'], text=True), 0
            else:
                assert params['timeout'] == 42
                text, code = json.dumps(params['argv'][1:]), 0
        elif params['argv'][0] == 'fixture-timeout':
            assert params['argv'][1:] == ['--json', 'automations', 'run', 'task']
            text, code, timed_out = '', None, True
        elif params['argv'][0] == 'fixture-error':
            text, code, stderr = '', 7, b'{"ok":false}'
        elif params['argv'][:2] == ['sh', '-c']:
            text = '4\n10 80.5 8 /opt/demo' if 'ps ' in params['argv'][2] else 'os=Darwin\ncpu=35\ndisk_total=1000\ndisk_available=740'
            code = 0
        else:
            assert params['cwd'] == 'C:/My Project' and params['timeout'] == 42
            text, code = json.dumps(params['argv']), 7
        reply['result'] = dict(code=code, timed_out=timed_out,
                               stdout=base64.b64encode(text.encode()).decode(),
                               stderr=base64.b64encode(stderr).decode())
    elif method == 'terminal.run':
        assert params['on'] == 'build' and params['argv'] == ['cargo', 'test']
        assert params['no_parent'] and params['no_notify']
        reply['result'] = dict(address='build/t42')
    elif method == 'terminal.get':
        assert params['terminal'] == 'build/t42'
        reply['result'] = dict(address='build/t42', state='finished', code=0)
    elif method == 'terminal.read':
        assert params == dict(terminal='build/t42', lines=25)
        reply['result'] = dict(text='passed')
    elif method == 'machine.add':
        assert params['target'] == 'fixture.invalid' and params['session'] == 'dev'
        added = dict(id='key3', name=params['name'], state='offline',
                     version='1', session=params['session'], target=params['target'])
        reply['result'] = {}
    elif added and params.get('machine') == added['name']:
        if method == 'machine.rename':
            added['name'] = params['new_name']
        elif method == 'machine.connect':
            added['state'] = 'connected'
        elif method == 'machine.rm':
            added = None
        else:
            raise AssertionError(method)
        reply['result'] = {}
    else:
        reply['error'] = dict(message='private-diagnostic')
    state.write_text(json.dumps(added))
    raw = json.dumps(reply).encode()
    sys.stdout.buffer.write(bytes(5) + len(raw).to_bytes(4, 'little') + raw)
    sys.stdout.buffer.flush()
    # Drop the inventory connection only after acknowledging the removal.
    if method == "machine.rm" and (state.parent / "fail-refresh").exists():
        break
