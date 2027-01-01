"""Verify real bundled scripts with fake Herdr responses; no agent or model is started."""
from pathlib import Path
from contextlib import redirect_stdout
import hashlib
import io
import json
import runpy
import subprocess
import sys
import time
import unittest
from unittest.mock import patch

SCRIPT = Path(sys.argv.pop()).resolve()
HERE = SCRIPT.parent
PROJECT = HERE.parent / 'selected-project'
PROJECT.mkdir(exist_ok=True)
TASK = HERE.parent if HERE.name == 'scripts' else HERE
PROMPT = TASK / 'prompts/prompt.md'
if not PROMPT.exists():
    PROMPT = TASK / 'prompt.md'
ORIGINAL = PROMPT.read_text(encoding='utf-8')
STATE = TASK / '.local/state/.herdr-run.json' if HERE.name == 'scripts' else HERE / '.herdr-run.json'
STATE.parent.mkdir(parents=True, exist_ok=True)
CONFIG = TASK / 'config/agent.json'
if not CONFIG.exists():
    CONFIG = TASK / 'agent.json'
ORIGINAL_CONFIG = CONFIG.read_text(encoding='utf-8')
REQUEST = dict(config_file=str(CONFIG), prompt_file=str(PROMPT), state_directory=str(STATE.parent),
               identity_directory=str(HERE), workdir=str(PROJECT))
OLD_NAME = 'ah-' + hashlib.sha256(str(HERE).encode()).hexdigest()[:8] + '-previous'


class HerdrChecks(unittest.TestCase):
    def setUp(self):
        STATE.unlink(missing_ok=True)
        (STATE.parent / '.terminal-run.json').unlink(missing_ok=True)
        self.calls = []
        self.config_calls = []
        self.output = io.StringIO()

    def tearDown(self):
        PROMPT.write_text(ORIGINAL, encoding='utf-8')
        CONFIG.write_text(ORIGINAL_CONFIG, encoding='utf-8')
        STATE.unlink(missing_ok=True)

    def execute(self, missing=False, running=True, status='done', previous='done', failure=None,
                output='Synthetic Herdr result', read_failure=None, config=None,
                missing_agent=False, pane_exists=False, lookup_failure=None,
                replacement_name=None, previous_after=None, pane_failure=None, progress=None, previous_completion=None,
                shell_busy=False, pane_cwd=None, start_failure=None, prompt_context=None, shell_initializing=0, launch=None, launch_failure=False, herdr_missing=False, terminal_phase="running", reconcile_only=False, continuation_prompt="", continuation_id="retry-1", recover_closed=False, recovery_pane="", hc_available=None, desktop_missing=False):
        if config is not None:
            CONFIG.write_text(json.dumps(config), encoding='utf-8')
        previous_name = json.loads(STATE.read_text()).get('agent_name', OLD_NAME) if STATE.exists() else OLD_NAME
        lookups = 0
        start_attempts = 0
        observed = iter(progress or ['working', status])

        def error(args, code):
            return subprocess.CompletedProcess(args, 1, '', json.dumps({'error': {'code': code, 'message': code}}))
        def run(args, **options):
            nonlocal lookups, start_attempts
            if args[0] == 'agent-hub-cli':
                self.config_calls.append((args, options))
                if args[1:5] == ['--json', 'agents', 'launch', 'environment']:
                    environment = {'herdr_path': None if herdr_missing else 'herdr'}
                    if hc_available is not None:
                        environment['hc_available'] = hc_available
                    return subprocess.CompletedProcess(args, 0, json.dumps(environment), '')
                if args[1:5] == ['--json', 'agents', 'launch', 'terminal']:
                    if desktop_missing:
                        return error(args, 'desktop_not_running')
                    receipt = {'id': 'native-launch', 'backend': 'embedded_terminal', 'phase': 'submitted', 'exit_code': None}
                    Path(args[args.index('--receipt-file') + 1]).write_text(json.dumps(receipt), encoding='utf-8')
                    return subprocess.CompletedProcess(args, 0, json.dumps(receipt), '')
                if args[1:5] == ['--json', 'agents', 'launch', 'terminal-status']:
                    return subprocess.CompletedProcess(args, 0, json.dumps({'id': 'native-launch', 'backend': 'terminal', 'phase': terminal_phase, 'exit_code': 0 if terminal_phase == 'exited' else None}), '')
                if args[1:5] == ['--json', 'agents', 'launch', 'start']:
                    return run(['herdr', '--session', args[args.index('--session')+1],
                                'agent', 'start', args[args.index('--name')+1],
                                '--kind', args[5], '--pane', args[args.index('--pane')+1],
                                '--timeout', '30000', '--', *json.loads(args[args.index('--arguments-json')+1])], **options)
                assert args[1:5] == ['--json', 'agents', 'launch', 'resolve'], args
                if launch_failure:
                    return subprocess.CompletedProcess(args, 1, '', '{"error":{"message":"launch settings invalid"}}')
                return subprocess.CompletedProcess(args, 0, json.dumps(launch or {
                    'kind': 'codex' if args[5] == 'default' else args[5],
                    'program': 'codex' if args[5] == 'default' else args[5],
                    'arguments': ['--dangerously-bypass-approvals-and-sandbox', '-c', 'check_for_update_on_startup=false'] if args[5] in ('codex', 'default') else [],
                }), '')
            self.calls.append((args, options))
            assert args[0] == 'herdr', args
            command = args[1:]
            if command[:2] == ['session', 'list']:
                payload = {'sessions': [{'name': 'default', 'running': running}]}
            else:
                assert command[:2] == ['--session', 'default'], command
                command = command[2:]
                if command[:2] == ['workspace', 'list']:
                    payload = {'result': {'workspaces': [{'workspace_id': 'w-test', 'worktree': {'checkout_path': str(PROJECT)}}]}}
                elif command[:2] == ['tab', 'create']:
                    payload = {'result': {'root_pane': {'pane_id': 'w-test:p-test', 'workspace_id': 'w-test', 'tab_id': 'w-test:t-task'}}}
                elif command[:2] == ['agent', 'start']:
                    start_attempts += 1
                    if start_attempts <= shell_initializing:
                        return error(args, 'agent_pane_busy')
                    if start_failure:
                        return error(args, start_failure)
                    payload = {'result': {'agent': {'agent_status': 'idle', 'completion_seq': 1}}}
                elif command[:2] == ['agent', 'prompt']:
                    if failure:
                        return subprocess.CompletedProcess(args, 1, '', json.dumps({'error': {'code': failure, 'message': 'delivery uncertain'}}))
                    payload = {'result': {'agent': {'agent_status': status}}}
                elif command[:2] == ['agent', 'get']:
                    if missing_agent and not start_attempts and command[2] == previous_name:
                        return error(args, 'agent_not_found')
                    if command[2].startswith('w-test:') and lookups < (2 if previous != 'unknown' else 1):
                        lookups += 1
                        if lookup_failure or missing_agent:
                            return error(args, lookup_failure or 'agent_not_found')
                        payload = {'result': {'agent': {'agent_status': previous_after if lookups > 1 and previous_after else previous, 'name': replacement_name or previous_name, 'cwd': str(PROJECT)}}}
                        if previous_completion is not None:
                            payload['result']['agent']['completion_seq'] = previous_completion
                    else:
                        current = next(observed)
                        payload = {'result': {'agent': {'agent_status': current, 'completion_seq': 2 if current == 'done' else 1, 'name': json.loads(STATE.read_text()).get('agent_name', OLD_NAME), 'cwd': str(PROJECT), 'agent': 'codex'}}}
                elif command[:2] == ['pane', 'get']:
                    if recovery_pane and command[2] == recovery_pane:
                        return subprocess.CompletedProcess(args, 0, json.dumps({'result':{'pane':{'pane_id':recovery_pane,'workspace_id':'w-test','tab_id':'w-test:t-owned','cwd':str(pane_cwd or PROJECT)}}}), '')
                    if not pane_exists:
                        return error(args, 'pane_not_found')
                    payload = {'result': {'pane': {'pane_id': 'w-test:p-test', 'workspace_id': 'w-test', 'tab_id': 'w-test:t-task', 'cwd': str(pane_cwd or PROJECT)}}}
                elif command[:2] == ['pane', 'process-info']:
                    payload = {'result': {'process_info': {'shell_pid': 201, 'foreground_processes': [{'pid': 202 if shell_busy else 201}]}}}
                elif command[:2] == ['pane', 'split']:
                    if pane_failure:
                        return error(args, pane_failure)
                    payload = {'result': {'pane': {'pane_id': 'w-test:p-next', 'workspace_id': 'w-test', 'tab_id': 'w-test:t-task'}}}
                elif command[:2] == ['pane', 'close']:
                    payload = {'result': {'type': 'ok'}}
                elif command[:2] == ['agent', 'read']:
                    if read_failure:
                        return subprocess.CompletedProcess(args, 1, '', json.dumps({'error': {'code': read_failure, 'message': 'read failed'}}))
                    return subprocess.CompletedProcess(args, 0, output, '')
                else:
                    raise AssertionError(command)
            return subprocess.CompletedProcess(args, 0, json.dumps(payload), '')
        with patch('pathlib.Path.home', return_value=PROJECT / 'isolated-home'), patch('shutil.which', side_effect=lambda name: None if missing or (herdr_missing and name == 'herdr') else name):
            with patch('subprocess.run', side_effect=run):
                with patch('pathlib.Path.cwd', return_value=PROJECT):
                    with self.assertRaises(SystemExit) as result, redirect_stdout(self.output), patch('time.sleep'):
                        if prompt_context is None:
                            runpy.run_path(str(SCRIPT), run_name='__main__', init_globals={'EXECUTION_REQUEST': {**REQUEST, 'reconcile_only': reconcile_only, 'continuation_prompt': continuation_prompt, 'continuation_id': continuation_id, 'recover_closed': recover_closed, 'recovery_pane': recovery_pane}})
                        else:
                            launcher = runpy.run_path(str(SCRIPT), init_globals={'EXECUTION_REQUEST': {**REQUEST, 'reconcile_only': reconcile_only, 'continuation_prompt': continuation_prompt, 'continuation_id': continuation_id, 'recover_closed': recover_closed, 'recovery_pane': recovery_pane}})
                            raise SystemExit(launcher['main'](prompt_context=prompt_context))
        return result.exception.code

    @unittest.skipIf(sys.platform == 'win32', 'Unix session worker')
    def test_native_task_reconciles_by_delivery_without_resending(self):
        runtime = runpy.run_path(str(SCRIPT), init_globals={'EXECUTION_REQUEST': dict(REQUEST)})
        calls = []

        def relay(args, **options):
            self.assertEqual(args, ['bridge', 'agent-session-request'])
            packet = json.loads(options['input'])
            calls.append(packet)
            reply = dict(delivery=packet['delivery'], result=dict(
                status='working' if len(calls) == 1 else 'done', session='test', seq=len(calls), answer='ok'))
            return subprocess.CompletedProcess(args, 0, json.dumps(reply), '')

        config = dict(execution=dict(wait_timeout_seconds=60, session_reuse_seconds=0),
                      launch=dict(arguments=[]))
        with patch('subprocess.run', side_effect=relay), redirect_stdout(self.output):
            run = runtime['native_task']
            self.assertEqual(run('bridge', config, 'codex', PROJECT, 'test', {}, ''), 0)
            runtime['REQUEST']['reconcile_only'] = True
            self.assertEqual(run('bridge', config, 'codex', PROJECT, 'test', json.loads(STATE.read_text()), ''), 0)
        self.assertEqual([c['action'] for c in calls], ['start', 'read', 'read'])
        self.assertEqual(len({c['delivery'] for c in calls}), 1)
        self.assertNotIn('prompt', calls[-1])
        self.assertEqual(json.loads(STATE.read_text())['phase'], 'completed')

    def test_launches_in_explicit_project_without_focus_and_passes_prompt_as_data(self):
        prompt = "Review\n$(touch NEVER) `quoted` 中文"
        PROMPT.write_text(prompt, encoding='utf-8')
        self.assertEqual(self.execute(), 0)
        calls = [args for args, _ in self.calls]
        tab = next(args for args in calls if 'create' in args)
        self.assertIn('--no-focus', tab)
        self.assertEqual(tab[tab.index('--cwd') + 1], str(PROJECT))
        submitted = next(args for args in calls if 'prompt' in args)
        self.assertEqual(submitted[submitted.index('prompt') + 2], prompt)
        self.assertTrue(all(not options.get('shell') for _, options in self.calls))
        self.assertEqual(json.loads(STATE.read_text())['phase'], 'completed')

    def test_execution_records_prompt_delivery_but_reconcile_does_not(self):
        for mode in ('execute', 'reconcile'):
            record = STATE.parent / mode
            record.mkdir()
            (record / 'agent-tracking').touch()
            with patch.dict('os.environ', AGENT_HUB_AUTOMATION_RUN_DIR=str(record)):
                self.assertEqual(self.execute(reconcile_only=mode == 'reconcile'), 0)
            expected = mode == 'execute'
            self.assertEqual((record / 'agent-attempted').exists(), expected)
            self.assertEqual((record / 'agent-triggered').exists(), expected)

    def test_missing_cli_or_inactive_session_never_launches(self):
        self.assertIsInstance(self.execute(missing=True), str)
        self.assertFalse(self.calls)
        self.assertIsInstance(self.execute(running=False), str)
        self.assertFalse(any('create' in args for args, _ in self.calls))

    def test_preflight_context_is_submitted_without_rewriting_saved_prompt(self):
        prompt = 'Saved review prompt'
        PROMPT.write_text(prompt, encoding='utf-8')
        context = 'Selected review: immutable head/base and report path'
        self.assertEqual(self.execute(prompt_context=context), 0)
        submitted = next(args for args, _ in self.calls if 'prompt' in args)
        self.assertEqual(submitted[submitted.index('prompt') + 2], prompt + '\n\n' + context)
        self.assertEqual(PROMPT.read_text(encoding='utf-8'), prompt)

    def test_working_or_blocked_prior_agent_is_not_prompted_again(self):
        for status in ['working', 'blocked', 'unknown']:
            STATE.write_text(json.dumps({'session': 'default', 'pane': 'w-test:p-test', 'cwd': str(PROJECT), 'phase': 'submitted'}))
            self.calls = []
            self.execute(previous=status)
            self.assertFalse(any('prompt' in args or 'create' in args for args, _ in self.calls))

    def test_working_prior_agent_skips_even_if_last_run_was_completed(self):
        for phase in ['submitted', 'completed', 'attention']:
            with self.subTest(phase=phase):
                state = {'session': 'default', 'pane': 'w-test:p-test',
                         'cwd': str(PROJECT), 'phase': phase}
                STATE.write_text(json.dumps(state))
                self.calls = []
                self.assertEqual(self.execute(previous='working'), 0)
                self.assertIn('跳过本次触发', self.output.getvalue())
                self.assertEqual(json.loads(STATE.read_text()), state)
                self.assertEqual([args[3:5] for args, _ in self.calls[1:]], [['agent', 'get']])

    def test_blocked_or_unknown_agent_is_preserved_even_after_completed_run(self):
        for status in ['blocked', 'unknown']:
            with self.subTest(status=status):
                STATE.write_text(json.dumps({'session': 'default', 'pane': 'w-test:p-test',
                                             'cwd': str(PROJECT), 'phase': 'completed'}))
                self.calls = []
                self.assertEqual(self.execute(previous=status), 1 if status == 'blocked' else 0)
                self.assertFalse(any('prompt' in args or 'create' in args for args, _ in self.calls))

    def test_terminal_output_is_preserved_as_plain_text(self):
        for output in ['检查完成。\n结果：无需处理。\n', '{"error": {"message": "quoted terminal content"}}', '']:
            with self.subTest(output=output):
                STATE.unlink(missing_ok=True)
                self.output = io.StringIO()
                self.assertEqual(self.execute(output=output), 0)
                self.assertIn(output, self.output.getvalue())
                self.assertEqual(json.loads(STATE.read_text())['phase'], 'completed')

    def test_read_failure_is_reported_without_resubmitting_prompt(self):
        result = self.execute(read_failure='agent_not_idle')
        self.assertIsInstance(result, str)
        self.assertIn('read failed', result)
        self.assertEqual(sum('prompt' in args for args, _ in self.calls), 1)

    def save_previous(self, phase='completed'):
        STATE.write_text(json.dumps({'session': 'default', 'pane': 'w-test:p-test',
                                     'cwd': str(PROJECT), 'workspace': 'w-test',
                                     'tab': 'w-test:t-task', 'agent_name': OLD_NAME,
                                     'phase': phase}))

    def test_closed_previous_pane_creates_one_replacement_tab(self):
        for phase in ['submitted', 'attention', 'completed']:
            with self.subTest(phase=phase):
                self.save_previous(phase)
                self.calls = []
                self.assertEqual(self.execute(missing_agent=True), 0)
                self.assertIn('已关闭', self.output.getvalue())
                calls = [args[3:5] for args, _ in self.calls[1:]]
                self.assertIn(['pane', 'get'], calls)
                self.assertEqual(calls.count(['tab', 'create']), 1)
                self.assertNotIn(['workspace', 'create'], calls)
                self.assertEqual(json.loads(STATE.read_text())['phase'], 'completed')

    def test_missing_agent_in_existing_pane_is_preserved(self):
        self.save_previous('attention')
        self.assertIsInstance(self.execute(missing_agent=True, pane_exists=True), str)
        self.assertFalse(any('create' in args or 'start' in args or 'close' in args for args, _ in self.calls))

    def test_startup_exit_resumes_in_the_existing_shell_without_new_layout(self):
        self.assertIsInstance(self.execute(start_failure='agent_not_ready'), str)
        state = json.loads(STATE.read_text())
        self.assertEqual(state['phase'], 'starting')
        self.assertFalse(state['prompt_attempted'])
        self.calls = []
        self.assertEqual(self.execute(missing_agent=True, pane_exists=True), 0)
        self.assertFalse(any('create' in args or 'split' in args or 'close' in args for args, _ in self.calls))
        self.assertEqual(sum('prompt' in args for args, _ in self.calls), 1)
        self.assertEqual(json.loads(STATE.read_text())['tab'], 'w-test:t-task')

    def test_completed_agent_exit_reuses_an_idle_shell_for_the_next_round(self):
        self.save_previous()
        self.assertEqual(self.execute(missing_agent=True, pane_exists=True), 0)
        self.assertFalse(any('create' in args or 'split' in args or 'close' in args for args, _ in self.calls))
        self.assertEqual(sum('start' in args for args, _ in self.calls), 1)

    def test_busy_shell_is_skipped_without_input_or_layout_changes(self):
        self.save_previous('starting')
        self.assertEqual(self.execute(missing_agent=True, pane_exists=True, shell_busy=True), 0)
        self.assertFalse(any('create' in args or 'start' in args or 'prompt' in args for args, _ in self.calls))
        self.assertEqual(json.loads(STATE.read_text())['phase'], 'starting')

    def test_shell_in_a_different_project_is_not_reused(self):
        self.save_previous('starting')
        self.assertIsInstance(self.execute(missing_agent=True, pane_exists=True, pane_cwd=HERE), str)
        self.assertFalse(any('create' in args or 'start' in args or 'prompt' in args for args, _ in self.calls))

    def test_unknown_startup_without_a_prompt_is_skipped_without_waiting_for_a_result(self):
        self.save_previous('starting')
        state = json.loads(STATE.read_text()); state['prompt_attempted'] = False
        STATE.write_text(json.dumps(state))
        self.assertEqual(self.execute(previous='unknown'), 0)
        self.assertFalse(any('read' in args or 'prompt' in args or 'start' in args for args, _ in self.calls))

    def test_only_codex_receives_the_unattended_update_override(self):
        for kind in ['codex', 'claude']:
            with self.subTest(kind=kind):
                STATE.unlink(missing_ok=True)
                self.calls = []
                self.config_calls = []
                config = {'runner': {'kind': kind, 'session': 'default', 'title': 'Test'},
                          'launch': {'arguments': []}, 'execution': {'wait_timeout_seconds': 1800}}
                launch = {'kind': kind, 'program': kind, 'arguments': ['--native-profile']}
                self.assertEqual(self.execute(config=config, launch=launch), 0)
                start = next(args for args, _ in self.config_calls
                             if args[1:5] == ['--json', 'agents', 'launch', 'start'])
                expected = ['-c', 'check_for_update_on_startup=false'] if kind == 'codex' else []
                self.assertEqual(json.loads(start[start.index('--arguments-json') + 1]),
                                 [*expected, '--native-profile'])

    def test_unavailable_server_does_not_mean_previous_pane_was_closed(self):
        self.save_previous()
        self.assertIsInstance(self.execute(lookup_failure='connection_failed'), str)
        self.assertFalse(any('create' in args or 'start' in args or 'close' in args for args, _ in self.calls))

    def test_completed_agent_is_replaced_in_same_tab_with_a_fresh_agent(self):
        self.save_previous()
        self.assertEqual(self.execute(), 0)
        calls = [args for args, _ in self.calls]
        split = next(args for args in calls if 'split' in args)
        self.assertIn('--no-focus', split)
        self.assertEqual(split[split.index('--cwd') + 1], str(PROJECT))
        closed = next(args for args in calls if 'close' in args)
        self.assertEqual(closed[-1], 'w-test:p-test')
        start = next(args for args in calls if 'start' in args)
        self.assertEqual(start[start.index('--pane') + 1], 'w-test:p-next')
        self.assertNotEqual(start[start.index('start') + 1], OLD_NAME)
        self.assertFalse(any('create' in args or 'send-keys' in args for args in calls))
        self.assertEqual(json.loads(STATE.read_text())['tab'], 'w-test:t-task')
        self.assertEqual(json.loads(STATE.read_text())['pane'], 'w-test:p-next')

    def reuse_config(self, seconds=21600):
        config = json.loads(ORIGINAL_CONFIG)
        config['execution']['session_reuse_seconds'] = seconds
        return config

    def save_started(self, phase='completed', started=None):
        self.save_previous(phase)
        if started is not None:
            state = json.loads(STATE.read_text())
            state['agent_started_at'] = started
            STATE.write_text(json.dumps(state))

    def test_completed_agent_continues_its_conversation_within_the_reuse_window(self):
        recorded = time.time() - 3600
        for label, started in [('recorded', recorded), ('legacy', None)]:
            with self.subTest(started=label):
                self.save_started(started=started)
                self.calls, self.output = [], io.StringIO()
                self.assertEqual(self.execute(config=self.reuse_config(), previous_completion=1), 0)
                calls = [args for args, _ in self.calls]
                self.assertFalse(any(word in args for args in calls
                                     for word in ('split', 'close', 'start', 'create')))
                sent = [args for args in calls if 'prompt' in args]
                self.assertEqual(len(sent), 1)
                self.assertEqual(sent[0][sent[0].index('prompt') + 1], OLD_NAME)
                state = json.loads(STATE.read_text())
                self.assertEqual((state['agent_name'], state['pane'], state['tab'], state['phase']),
                                 (OLD_NAME, 'w-test:p-test', 'w-test:t-task', 'completed'))
                self.assertEqual(state['completion_seq'], 1)
                if started is None:
                    self.assertAlmostEqual(state['agent_started_at'], time.time(), delta=60)
                else:
                    self.assertEqual(state['agent_started_at'], recorded)
                self.assertIn('原会话继续', self.output.getvalue())
                # The log must answer "where did this round run, and when will it rotate".
                self.assertIn('w-test:t-task', self.output.getvalue())
                self.assertIn('未新建标签页', self.output.getvalue())
                self.assertIn('换新时间', self.output.getvalue())

    def test_aged_or_unreliable_session_is_replaced_in_the_same_tab(self):
        now = time.time()
        for label, started, expected in [('expired', now - 21601, '达到复用上限'),
                                         ('future', now + 3600, '无法确认运行时长'),
                                         ('invalid', 'yesterday', '无法确认运行时长'),
                                         ('nameless', now - 60, '无法确认运行时长')]:
            with self.subTest(started=label):
                self.save_started(started=started)
                if label == 'nameless':
                    state = json.loads(STATE.read_text())
                    del state['agent_name']
                    STATE.write_text(json.dumps(state))
                self.calls, self.output = [], io.StringIO()
                self.assertEqual(self.execute(config=self.reuse_config()), 0)
                calls = [args for args, _ in self.calls]
                self.assertEqual(sum('split' in args for args in calls), 1)
                self.assertEqual(next(args for args in calls if 'close' in args)[-1], 'w-test:p-test')
                state = json.loads(STATE.read_text())
                self.assertNotEqual(state['agent_name'], OLD_NAME)
                self.assertEqual((state['pane'], state['tab']), ('w-test:p-next', 'w-test:t-task'))
                self.assertAlmostEqual(state['agent_started_at'], time.time(), delta=60)
                self.assertIn(expected, self.output.getvalue())
                self.assertIn('换新 Agent', self.output.getvalue())
                # Rotation stays inside the existing tab; the log must say so.
                self.assertIn('未新建标签页', self.output.getvalue())
                self.assertIn('w-test:t-task', self.output.getvalue())

    def test_session_reuse_never_prompts_busy_uncertain_or_reconciled_sessions(self):
        for phase, status, reconcile in [('completed', 'working', False), ('completed', 'blocked', False),
                                         ('attention', 'done', False), ('submitted', 'idle', False),
                                         ('completed', 'done', True)]:
            with self.subTest(phase=phase, status=status, reconcile=reconcile):
                self.save_started(phase, time.time())
                self.calls = []
                self.execute(config=self.reuse_config(), previous=status, reconcile_only=reconcile)
                self.assertFalse(any(word in args for args, _ in self.calls
                                     for word in ('prompt', 'split', 'close', 'start', 'create')))

    def test_replaced_or_newly_working_agent_is_never_closed(self):
        for options in [{'replacement_name': 'user-agent'}, {'previous_after': 'working'}]:
            with self.subTest(options=options):
                self.save_previous()
                self.calls = []
                self.assertIsInstance(self.execute(**options), str)
                self.assertFalse(any('close' in args or 'start' in args or 'prompt' in args for args, _ in self.calls))

    def test_pending_old_agent_replacement_cannot_start_a_second_agent_on_retry(self):
        self.save_previous()
        self.assertIsInstance(self.execute(previous_after='working'), str)
        state = json.loads(STATE.read_text())
        self.assertEqual(state['replacement_pending'], 'w-test:p-test')
        self.calls = []
        self.assertIsInstance(self.execute(missing_agent=True, pane_exists=True), str)
        self.assertFalse(any('start' in args or 'prompt' in args for args, _ in self.calls))

    def test_failed_pane_replacement_is_not_repeated(self):
        self.save_previous()
        self.assertIsInstance(self.execute(pane_failure='timeout'), str)
        self.assertEqual(json.loads(STATE.read_text())['phase'], 'attention')
        self.calls = []
        self.assertEqual(self.execute(), 1)
        self.assertFalse(any('split' in args or 'close' in args or 'start' in args for args, _ in self.calls))

    def test_arguments_follow_defaults_and_remain_literal_data(self):
        self.assertEqual(self.execute(config={
            'runner': {'kind': 'codex', 'session': 'default', 'title': 'Test'},
            'launch': {'arguments': ['-m', 'model-id', '-c', 'name="value with spaces"', '--literal', '$(touch NEVER)']},
            'execution': {'wait_timeout_seconds': 1800},
        }), 0)
        start = next(args for args, _ in self.calls if 'start' in args)
        self.assertEqual(start[start.index('--') + 1:], [
            '--dangerously-bypass-approvals-and-sandbox',
            '-c', 'check_for_update_on_startup=false',
            '-m', 'model-id',
            '-c', 'name="value with spaces"', '--literal', '$(touch NEVER)',
        ])
        self.assertTrue(all(not options.get('shell') for _, options in self.calls))

    def test_missing_core_submits_the_embedded_terminal_even_when_legacy_tui_is_installed(self):
        self.assertEqual(self.execute(hc_available=False), 0)
        self.assertEqual(json.loads(STATE.read_text())['backend'], 'terminal')
        launch, = [args for args, _ in self.config_calls if 'terminal' in args]
        self.assertEqual(launch[launch.index('--embedded-title') + 1], 'Review')
        self.assertFalse(self.calls)
        self.config_calls = []
        self.assertEqual(self.execute(hc_available=True), 0)
        self.assertFalse(any('terminal' in args for args, _ in self.config_calls))
        self.assertEqual(self.execute(hc_available=True, terminal_phase='exited'), 0)
        self.assertEqual(json.loads(STATE.read_text())['phase'], 'completed')

    def test_missing_desktop_leaves_no_unconfirmed_launch_when_no_receipt_was_written(self):
        self.assertIsInstance(self.execute(hc_available=False, desktop_missing=True), str)
        self.assertFalse(STATE.exists())
        self.assertEqual(self.execute(hc_available=False), 0)

    def test_missing_core_preserves_an_unfinished_core_run(self):
        previous = {'backend': 'hc', 'phase': 'submitted', 'token': 'example'}
        STATE.write_text(json.dumps(previous), encoding='utf-8')
        self.assertIsInstance(self.execute(hc_available=False), str)
        self.assertEqual(json.loads(STATE.read_text()), previous)
        self.assertFalse(any('terminal' in args for args, _ in self.config_calls))

    def test_missing_herdr_does_not_restart_an_uncertain_herdr_task(self):
        self.save_previous('attention')
        self.assertIsInstance(self.execute(herdr_missing=True), str)
        self.assertFalse(any('terminal' in args for args, _ in self.config_calls))

    def test_managed_tasks_always_inherit_global_arguments(self):
        launch = {'kind': 'codex', 'program': 'codex', 'arguments': ['--search']}
        self.assertEqual(self.execute(config={'runner': {'kind': 'codex', 'session': 'default', 'title': 'Test'}, 'launch': {'arguments': []}, 'execution': {'wait_timeout_seconds': 1800}}, launch=launch), 0)
        start = next(args for args, _ in self.calls if 'start' in args)
        self.assertIn('--search', start)
        self.calls = []
        STATE.unlink(missing_ok=True)
        self.assertEqual(self.execute(config={'runner': {'kind': 'codex', 'session': 'default', 'title': 'Test'}, 'launch': {'arguments': []}, 'execution': {'wait_timeout_seconds': 1800}}, launch=launch), 0)
        start = next(args for args, _ in self.calls if 'start' in args)
        self.assertIn('--search', start)

    def test_invalid_global_settings_never_create_or_start_a_pane(self):
        self.assertIsInstance(self.execute(launch_failure=True), str)
        self.assertFalse(any('create' in args or 'start' in args for args, _ in self.calls))

    def test_selected_scheme_is_resolved_and_passed_to_the_herdr_start(self):
        config = {'runner': {'kind': 'codex', 'session': 'default', 'title': 'Review'},
                  'launch': {'arguments': ['--task-profile'], 'scheme_id': 'custom'},
                  'execution': {'wait_timeout_seconds': 1800}}
        self.assertEqual(self.execute(config=config, launch={'kind': 'codex', 'program': 'codex-yolo', 'arguments': ['--search'], 'fingerprint': 'a' * 64}), 0)
        resolve = next(args for args, _ in self.config_calls if args[1:5] == ['--json', 'agents', 'launch', 'resolve'])
        self.assertEqual(resolve[resolve.index('--scheme') + 1], 'custom')
        start = next(args for args, _ in self.config_calls if args[1:5] == ['--json', 'agents', 'launch', 'start'])
        self.assertEqual(start[start.index('--scheme') + 1], 'custom')
        self.assertEqual(start[start.index('--expected-plan') + 1], 'a' * 64)
        self.assertEqual(json.loads(start[start.index('--arguments-json') + 1]), ['--search', '--task-profile'])

    def test_selected_scheme_is_preserved_by_the_native_terminal_fallback(self):
        config = {'runner': {'kind': 'codex', 'session': 'default', 'title': 'Review'},
                  'launch': {'arguments': ['--task-profile'], 'scheme_id': 'custom'},
                  'execution': {'wait_timeout_seconds': 1800}}
        self.assertEqual(self.execute(config=config, herdr_missing=True, launch={'kind': 'codex', 'program': 'codex-yolo', 'arguments': ['--search'], 'fingerprint': 'b' * 64}), 0)
        terminal = next(args for args, _ in self.config_calls if args[1:5] == ['--json', 'agents', 'launch', 'terminal'])
        self.assertEqual(terminal[terminal.index('--scheme') + 1], 'custom')
        self.assertEqual(terminal[terminal.index('--expected-plan') + 1], 'b' * 64)
        self.assertEqual(json.loads(terminal[terminal.index('--arguments-json') + 1]), ['--search', '--task-profile'])

    def test_invalid_arguments_never_create_a_session(self):
        for value in [['--model', 7], 'nul\0value']:
            with self.subTest(value=value):
                self.calls = []
                self.assertIsInstance(self.execute(config={'runner': {'kind': 'codex', 'session': 'default', 'title': 'Test'}, 'launch': {'arguments': value}, 'execution': {'wait_timeout_seconds': 1800}}), str)
                self.assertFalse(self.calls)

    def test_invalid_agent_contract_never_creates_a_session(self):
        configs = [
            {'runner': {'kind': 'codex', 'session': 'default', 'title': 'Test'},
             'launch': {'arguments': []}, 'execution': {'wait_timeout_seconds': 59}},
            {'runner': {'kind': 'codex', 'session': 'default', 'title': 'Test'},
             'launch': {'arguments': []}, 'execution': {'wait_timeout_seconds': 7201}},
            {'runner': {'kind': 'codex', 'session': 'default', 'title': 'Test'},
             'launch': {'arguments': []}, 'execution': {'wait_timeout_seconds': 1800},
             'unexpected': True},
            *[{'runner': {'kind': 'codex', 'session': 'default', 'title': 'Test'},
               'launch': {'arguments': []},
               'execution': {'wait_timeout_seconds': 1800, 'session_reuse_seconds': value}}
              for value in (-1, 86401, True, '21600')],
        ]
        for config in configs:
            with self.subTest(config=config):
                self.calls = []
                self.assertIsInstance(self.execute(config=config), str)
                self.assertFalse(self.calls)

    def test_unknown_startup_keeps_observing_until_completion_without_resubmission(self):
        self.assertEqual(self.execute(progress=['unknown', 'unknown', 'working', 'done']), 0)
        self.assertIn('状态识别中', self.output.getvalue())
        prompts = [args for args, _ in self.calls if 'prompt' in args]
        self.assertEqual(len(prompts), 1)
        self.assertIn('--wait', prompts[0])
        self.assertEqual(json.loads(STATE.read_text())['phase'], 'completed')

    def test_legacy_five_second_stall_continues_observing_the_same_agent(self):
        self.assertEqual(self.execute(failure='agent_prompt_stalled', progress=['unknown', 'working', 'done']), 0)
        self.assertEqual(sum('prompt' in args for args, _ in self.calls), 1)
        self.assertIn('不会重复投递', self.output.getvalue())

    def test_stalled_claude_draft_is_confirmed_once_only_when_the_full_input_matches(self):
        class DeliveryError(RuntimeError):
            def __init__(self, message, code='unknown'):
                super().__init__(message)
                self.code = code
        prompt = 'Call the review skill\nComplete the assigned action'
        for variant in ['matching', 'other_input', 'word_boundary', 'blocked', 'missing_session', 'different_session', 'uncertain_key']:
            with self.subTest(variant=variant):
                saved, calls, activity = [], [], []
                state = dict(pane='w-test:p-test', agent_name=OLD_NAME, cwd=str(PROJECT), completion_seq=1)
                backend = runpy.run_path(str(SCRIPT.parent / 'herdr_backend.py'), init_globals={
                    'HERE': HERE, 'HerdrError': DeliveryError,
                    'save_state': lambda value: saved.append(json.loads(json.dumps(value))),
                    'record_agent_activity': activity.append,
                })
                idle = dict(agent='claude', agent_status='idle', name=OLD_NAME, cwd=str(PROJECT),
                            completion_seq=1, agent_session=dict(value='original'))
                lookups = 0

                def invoke(args, **options):
                    nonlocal lookups
                    calls.append(args)
                    if args[1] == 'prompt':
                        raise DeliveryError('not started', 'agent_prompt_stalled')
                    if args[1] == 'get':
                        lookups += 1
                        current = dict(idle)
                        if variant == 'blocked': current['agent_status'] = 'blocked'
                        if variant == 'missing_session': current.pop('agent_session')
                        if variant == 'different_session' and lookups > 1: current['agent_session'] = dict(value='replaced')
                        if lookups > 2: current['agent_status'] = 'working'
                        return dict(agent=current)
                    if args[1] == 'read':
                        draft = {'other_input': 'User draft', 'word_boundary': prompt.replace('Call the', 'Callthe')}.get(variant, prompt)
                        return 'History\n──────────────\n❯\u00a0' + draft + '\n──────────────\nFooter'
                    if args[1] == 'send-keys':
                        self.assertTrue(saved[-1]['delivery']['enter_attempted'])
                        if variant == 'uncertain_key': raise DeliveryError('key outcome uncertain', 'timeout')
                        return {}
                    raise AssertionError(args)

                if variant == 'uncertain_key':
                    with self.assertRaises(DeliveryError): backend['submit_prompt'](invoke, state, prompt)
                else:
                    self.assertEqual(backend['submit_prompt'](invoke, state, prompt), variant == 'matching')
                self.assertEqual(activity, ['agent-attempted', 'agent-triggered'] if variant == 'matching' else ['agent-attempted'])
                self.assertEqual(sum(args[1] == 'prompt' for args in calls), 1)
                self.assertEqual(sum(args[1] == 'send-keys' for args in calls), int(variant in ('matching', 'uncertain_key')))
                if variant in ('matching', 'uncertain_key'):
                    self.assertFalse(backend['confirm_pending_input'](invoke, state))

    def test_initial_idle_is_not_mistaken_for_task_completion(self):
        self.assertEqual(self.execute(progress=['idle', 'unknown', 'working', 'done']), 0)
        gets = [args for args, _ in self.calls if 'get' in args]
        self.assertEqual(len(gets), 4)

    def test_fast_completion_is_detected_by_completion_sequence(self):
        self.assertEqual(self.execute(progress=['done']), 0)
        self.assertEqual(sum('get' in args for args, _ in self.calls), 1)

    def test_previously_uncertain_run_recovers_completed_result_without_new_prompt(self):
        self.save_previous('attention')
        self.assertEqual(self.execute(previous='done', previous_completion=2), 0)
        self.assertFalse(any('prompt' in args or 'create' in args or 'split' in args for args, _ in self.calls))
        self.assertIn('仅收回已有结果', self.output.getvalue())
        self.assertEqual(json.loads(STATE.read_text())['phase'], 'completed')

    def test_reconcile_does_not_start_when_no_execution_or_pane_remains(self):
        self.assertEqual(self.execute(reconcile_only=True), 0)
        self.assertFalse(STATE.exists())
        self.assertFalse(any('create' in args or 'start' in args or 'prompt' in args for args, _ in self.calls))
        self.save_previous('attention')
        original = STATE.read_bytes()
        self.calls = []
        self.assertEqual(self.execute(missing_agent=True, reconcile_only=True), 1)
        self.assertEqual(STATE.read_bytes(), original)
        self.assertFalse(any('create' in args or 'start' in args or 'prompt' in args for args, _ in self.calls))

    def test_reconcile_collects_late_completion_without_starting_another_agent(self):
        self.save_previous('attention')
        self.assertEqual(self.execute(previous='done', previous_completion=2, reconcile_only=True), 0)
        self.assertEqual(json.loads(STATE.read_text())['phase'], 'completed')
        self.assertFalse(any('create' in args or 'start' in args or 'prompt' in args for args, _ in self.calls))

    def test_reconcile_preserves_busy_unknown_and_finished_sessions(self):
        for phase, status in [('attention', 'working'), ('attention', 'unknown'), ('completed', 'working'), ('completed', 'unknown'), ('completed', 'done')]:
            with self.subTest(phase=phase, status=status):
                self.save_previous(phase)
                original = STATE.read_bytes()
                self.calls = []
                self.assertEqual(self.execute(previous=status, reconcile_only=True), 0)
                if phase == 'completed' and status in ('working', 'unknown'):
                    self.assertEqual(json.loads(STATE.read_text())['phase'], 'attention')
                else:
                    self.assertEqual(STATE.read_bytes(), original)
                self.assertFalse(any('create' in args or 'split' in args or 'close' in args or 'start' in args or 'prompt' in args for args, _ in self.calls))

    def test_reconcile_never_falls_back_to_a_new_terminal(self):
        self.assertEqual(self.execute(herdr_missing=True, reconcile_only=True), 0)
        self.assertFalse(STATE.exists())
        self.assertFalse(any(args[1:5] == ['--json', 'agents', 'launch', 'terminal'] for args, _ in self.config_calls))

    def test_only_active_scenario_variables_are_added_as_literal_agent_context(self):
        path = CONFIG.parent/'prompt-variants.json'
        original = path.read_text() if path.exists() else None
        try:
            path.write_text(json.dumps(dict(active_id='repair',variants=[
                dict(id='review',variables=[dict(name='limit',value='1')]),
                dict(id='repair',variables=[dict(name='limit',value='10'),dict(name='literal',value='$(touch ignored)')])
            ])))
            self.assertEqual(self.execute(), 0)
            prompt = next(args[args.index('prompt') + 2] for args, _ in self.calls if 'prompt' in args)
            self.assertIn('"limit": "10"', prompt)
            self.assertNotIn('"limit": "1"', prompt)
            self.assertIn('$(touch ignored)', prompt)
            self.save_previous('completed')
            self.calls = []
            self.assertEqual(self.execute(previous='done', reconcile_only=True, continuation_prompt='Continue the original task'), 0)
            continued = next(args[args.index('prompt') + 2] for args, _ in self.calls if 'prompt' in args)
            self.assertIn('"limit": "10"', continued)
        finally:
            if original is None: path.unlink(missing_ok=True)
            else: path.write_text(original)

    def test_script_owned_variables_can_be_excluded_from_initial_and_continued_prompts(self):
        path = CONFIG.parent/'prompt-variants.json'
        original = path.read_text() if path.exists() else None
        manifest = json.dumps(dict(active_id='repair',variants=[
            dict(id='repair',variables=[dict(name='max_repair_attempts',value='10')])]))
        config = json.loads(ORIGINAL_CONFIG)
        config['execution']['include_task_variables'] = False
        try:
            path.write_text(manifest)
            self.assertEqual(self.execute(config=config), 0)
            prompt = next(args[args.index('prompt') + 2] for args, _ in self.calls if 'prompt' in args)
            self.assertEqual(prompt, ORIGINAL.strip())
            self.save_previous('completed')
            self.calls = []
            self.assertEqual(self.execute(previous='done', reconcile_only=True,
                                          continuation_prompt='Continue the original task'), 0)
            self.assertEqual(next(args[args.index('prompt') + 2] for args, _ in self.calls if 'prompt' in args),
                             'Continue the original task')
            self.assertEqual(path.read_text(), manifest)
            self.calls = []
            config['execution']['include_task_variables'] = 'false'
            self.assertIsInstance(self.execute(config=config), str)
            self.assertFalse(self.calls)
        finally:
            if original is None: path.unlink(missing_ok=True)
            else: path.write_text(original)

    def test_continuation_reuses_owned_agent_and_deduplicates_its_id(self):
        self.save_previous('completed')
        self.assertEqual(self.execute(previous='done', previous_completion=2, reconcile_only=True,
                                      continuation_prompt='Continue the original batch'), 0)
        self.assertEqual(sum('prompt' in args for args, _ in self.calls), 1)
        self.assertFalse(any('start' in args or 'create' in args or 'split' in args for args, _ in self.calls))
        self.assertEqual(json.loads(STATE.read_text())['continuation']['status'], 'submitted')
        self.calls = []
        self.assertEqual(self.execute(previous='done', reconcile_only=True, continuation_prompt='Continue the original batch'), 0)
        self.assertFalse(any('prompt' in args for args, _ in self.calls))

    def test_explicit_recovery_recreates_closed_agent_with_recovery_prompt_and_receipt(self):
        self.save_previous('completed')
        old = json.loads(STATE.read_text())
        self.assertEqual(self.execute(missing_agent=True, reconcile_only=True, recover_closed=True,
                                     continuation_prompt='Recover current request without replaying writes'), 0)
        state = json.loads(STATE.read_text())
        self.assertNotEqual(state['agent_name'], old['agent_name'])
        self.assertEqual(json.loads(Path(state['recovery']['previous_checkpoint']).read_text()), old)
        self.assertEqual(state['recovery']['status'], 'submitted')
        self.assertEqual(sum('start' in args for args, _ in self.calls), 1)
        sent = [args[args.index('prompt')+2] for args, _ in self.calls if 'prompt' in args]
        self.assertEqual(sent, ['Recover current request without replaying writes'])
        self.calls = []
        self.execute(missing_agent=True, reconcile_only=True, recover_closed=True, continuation_prompt='Recover')
        self.assertFalse(any('start' in args or 'create' in args for args, _ in self.calls))

    def test_recovery_uses_callers_owned_empty_pane_without_creating_another_tab(self):
        self.save_previous('completed')
        self.assertEqual(self.execute(missing_agent=True, reconcile_only=True, recover_closed=True,
            recovery_pane='allocated', continuation_prompt='Recover in owned layout'), 0)
        self.assertEqual(json.loads(STATE.read_text())['pane'], 'allocated')
        self.assertFalse(any('create' in args or 'split' in args for args, _ in self.calls))
        self.calls=[]
        self.save_previous('completed')
        self.execute(missing_agent=True, reconcile_only=True, recover_closed=True, recovery_pane='allocated',
                     pane_cwd=PROJECT/'other',continuation_prompt='Recover')
        self.assertFalse(any('start' in args for args, _ in self.calls))

    def test_recovery_refuses_uncertain_delivery_and_existing_shell(self):
        for phase, exists in [('attention', False), ('completed', True)]:
            self.save_previous(phase)
            self.calls = []
            self.execute(missing_agent=True, pane_exists=exists, reconcile_only=True,
                         recover_closed=True, continuation_prompt='Recover')
            self.assertFalse(any('start' in args or 'create' in args for args, _ in self.calls))

    def test_continuation_never_replaces_missing_or_busy_agent(self):
        for missing, status in [(True, 'done'), (False, 'working'), (False, 'unknown'), (False, 'blocked')]:
            with self.subTest(missing=missing, status=status):
                self.save_previous('attention')
                self.calls = []
                self.execute(missing_agent=missing, previous=status, reconcile_only=True, continuation_prompt='Continue')
                self.assertFalse(any('prompt' in args or 'start' in args or 'create' in args for args, _ in self.calls))

    def test_uncertain_continuation_is_not_resent(self):
        self.save_previous('completed')
        self.assertIsInstance(self.execute(previous='done', reconcile_only=True, continuation_prompt='Continue', failure='timeout'), str)
        self.assertEqual(json.loads(STATE.read_text())['continuation']['status'], 'uncertain')
        self.calls = []
        self.assertIsInstance(self.execute(previous='done', reconcile_only=True, continuation_prompt='Continue', continuation_id='retry-2'), str)
        self.assertFalse(any('prompt' in args for args, _ in self.calls))

    def test_continuation_cannot_use_a_new_terminal(self):
        self.assertIsInstance(self.execute(herdr_missing=True, reconcile_only=True, continuation_prompt='Continue'), str)
        self.assertFalse(any(args[1:5] == ['--json', 'agents', 'launch', 'terminal'] for args, _ in self.config_calls))

    def test_uncertain_delivery_requires_attention_and_is_not_retried(self):
        self.assertIsInstance(self.execute(failure='timeout'), str)
        self.assertEqual(json.loads(STATE.read_text())['phase'], 'attention')
        self.calls = []
        self.assertEqual(self.execute(previous='idle'), 1)
        self.assertFalse(any('prompt' in args or 'create' in args for args, _ in self.calls))

    def test_blocked_completion_is_not_success(self):
        self.assertEqual(self.execute(status='blocked'), 1)
        self.assertEqual(json.loads(STATE.read_text())['phase'], 'attention')
        read = next(args for args, _ in self.calls if 'read' in args)
        self.assertEqual(read[-2:], ['--source', 'visible'])

    def test_submitted_idle_without_completion_evidence_is_not_replaced(self):
        self.save_previous('submitted')
        state = json.loads(STATE.read_text())
        state.update(prompt_attempted=True, completion_seq=1)
        STATE.write_text(json.dumps(state))
        self.assertEqual(self.execute(previous='idle', previous_completion=1), 1)
        self.assertFalse(any('prompt' in args or 'split' in args or 'start' in args or 'close' in args for args, _ in self.calls))

    CLAUDE_REFUSAL = ('⏺ 先读取任务列表。\n\n  Ran 1 shell command\n\n'
                      "⏺ API Error: The model's safeguards flagged this message.\n\n"
                      '✻ Cooked for 30s · done 10:15 PM\n\n──────────\n❯\n──────────\n  ~/projects/demo  [main]\n')

    def test_turn_ending_in_provider_error_is_not_completed_and_next_round_replaces_session(self):
        self.assertEqual(self.execute(config=self.reuse_config(), output=self.CLAUDE_REFUSAL), 1)
        refused = json.loads(STATE.read_text())
        self.assertEqual((refused['phase'], refused['provider_error'], refused['completion_seq']), ('attention', True, 2))
        self.assertIn('不计为完成', self.output.getvalue())
        self.calls, self.output = [], io.StringIO()
        self.assertEqual(self.execute(config=self.reuse_config(), previous_completion=2), 0)
        calls = [args for args, _ in self.calls]
        self.assertEqual(next(args for args in calls if 'close' in args)[-1], 'w-test:p-test')
        sent = [args for args in calls if 'prompt' in args]
        self.assertEqual(len(sent), 1)
        self.assertNotEqual(sent[0][sent[0].index('prompt') + 1], refused['agent_name'])
        state = json.loads(STATE.read_text())
        self.assertEqual((state['phase'], state['pane'], state['tab']), ('completed', 'w-test:p-next', 'w-test:t-task'))
        self.assertNotIn('provider_error', state)
        self.assertIn('换新 Agent', self.output.getvalue())

    def test_only_the_last_top_level_response_decides_a_provider_error(self):
        for output, expected in [
            ('• Ran checks\n■ This content was flagged for possible cybersecurity risk.\n› Ask Codex\n', 'attention'),
            ('⏺ API Error: an earlier refusal\n\n⏺ 已重新核对，结论正常。\n', 'completed'),
            ('• 本轮仅观察。\n  • 旧会话的 This content was flagged for possible cybersecurity risk 保留。\n', 'completed'),
        ]:
            with self.subTest(output=output):
                STATE.unlink(missing_ok=True)
                self.assertEqual(self.execute(output=output), 0 if expected == 'completed' else 1)
                self.assertEqual(json.loads(STATE.read_text())['phase'], expected)

    def test_refused_session_is_only_observed_when_reconciled_and_collected_after_manual_progress(self):
        self.save_previous('attention')
        state = json.loads(STATE.read_text())
        state.update(provider_error=True, completion_seq=2, prompt_attempted=True)
        STATE.write_text(json.dumps(state))
        original = STATE.read_bytes()
        self.assertEqual(self.execute(previous='done', previous_completion=2, reconcile_only=True), 1)
        self.assertEqual(STATE.read_bytes(), original)
        self.assertFalse(any(word in args for args, _ in self.calls for word in ('prompt', 'split', 'close', 'start')))
        self.calls = []
        self.assertEqual(self.execute(previous='done', previous_completion=3), 0)
        self.assertFalse(any(word in args for args, _ in self.calls for word in ('prompt', 'split', 'close', 'start')))
        self.assertEqual(json.loads(STATE.read_text())['phase'], 'completed')
        self.assertNotIn('provider_error', json.loads(STATE.read_text()))


unittest.main()
