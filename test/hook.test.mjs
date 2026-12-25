import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { deliver, handle, parseResult } from '../scripts/hook.mjs';

let dir;
beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'queue-'))));
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const file = () => path.join(dir, '.claude', 'task-queue.md');
const text = () => fs.readFileSync(file(), 'utf8');
const put = (s) => {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), s);
};
const send = (hook_event_name, extra = {}) => handle({ hook_event_name, session_id: 'A', ...extra }, dir);
const queue = (command_args, session_id = 'A') =>
  send('UserPromptExpansion', { command_name: 'task-queue:queue', command_args, session_id });
const stop = (last_assistant_message, extra = {}) =>
  send('Stop', { last_assistant_message, background_tasks: [], ...extra });
const context = (out) => out.hookSpecificOutput.additionalContext;

test('runs every task in order, then finishes', () => {
  queue('add one');
  queue('add two');
  assert.match(context(queue('start')), /\none\n/);
  const next = stop('ok\nQUEUE_DONE: did one');
  assert.equal(next.decision, 'block');
  assert.match(next.reason, /\ntwo\n/);
  assert.match(stop('QUEUE_FAILED: no key').systemMessage, /1 done, 1 failed/);
  assert.equal(text(), '# Task queue\n\n- [x] one\n  > did one\n- [!] two\n  > no key\n');
  assert.equal(stop('hello'), undefined);
});

test('shell characters and several lines survive', () => {
  const task = 'fix "$(rm -rf x)" `y`\n\n- first\n- [ ] second';
  queue(`add ${task}`);
  assert.ok(context(queue('start')).includes(task));
  assert.match(queue('list').reason, /1 in progress/);
});

test('does nothing in sessions that did not start the queue', () => {
  queue('add one');
  assert.equal(stop('x'), undefined);
  queue('start');
  assert.equal(stop('QUEUE_DONE: x', { session_id: 'B' }), undefined);
  assert.match(queue('start', 'B').reason, /another session/);
  assert.match(context(queue('start --force', 'B')), /interrupted/);
});

test('a usage limit keeps the task in progress and it can complete later', () => {
  queue('add one');
  queue('start');
  stop('partial');
  assert.equal(send('StopFailure', { error: 'rate_limit' }), undefined);
  assert.match(text(), /- \[~\] one/);
  assert.match(stop('QUEUE_DONE: ok').systemMessage, /1 done/);
});

test('closing the session frees the queue and a new one resumes the task', () => {
  queue('add one');
  queue('start');
  send('SessionEnd');
  assert.match(send('SessionStart', { session_id: 'B' }).systemMessage, /1 task waiting/);
  assert.match(context(queue('start', 'B')), /interrupted/);
});

test('reminds three times, then fails the task and moves on', () => {
  queue('add one');
  queue('add two');
  queue('start');
  for (let i = 0; i < 3; i++) assert.match(stop('hmm').reason, /no result yet/);
  assert.match(stop('hmm').reason, /recorded as failed[\s\S]*\ntwo\n/);
});

test('waits for background work', () => {
  queue('add one');
  queue('start');
  assert.equal(stop('waiting', { background_tasks: [{ id: '1' }] }), undefined);
  assert.match(text(), /\[~\]/);
});

test('stop, remove, retry and clear', () => {
  queue('add one');
  queue('add two');
  queue('start');
  assert.match(queue('remove 1').reason, /in progress/);
  stop('QUEUE_DONE: ok');
  queue('stop');
  assert.equal(stop('QUEUE_DONE: ok'), undefined);
  queue('retry 1');
  assert.equal(text(), '# Task queue\n\n- [ ] one\n- [~] two\n');
  queue('remove 2');
  put(text() + '- [x] old\n  > note\n');
  assert.match(queue('clear').reason, /1 finished task\./);
  assert.equal(text(), '# Task queue\n\n- [ ] one\n');
  assert.match(queue('remove 9').reason, /No such task/);
});

test('hand-written files work and other lines are kept', () => {
  put('# Mine\r\n\r\nnotes\r\n* [ ] one\r\n  detail\r\n\r\n## Later\r\n- [ ] two\r\n');
  assert.match(context(queue('start')), /\none\ndetail\n/);
  stop('QUEUE_DONE: ok');
  assert.equal(text(), '# Mine\n\nnotes\n* [x] one\n  detail\n  > ok\n\n## Later\n- [~] two\n');
});

test('result markers count only on the last line', () => {
  assert.deepEqual(parseResult('a\n**QUEUE_DONE:** fine\n'), { status: 'done', note: 'fine' });
  assert.equal(parseResult('QUEUE_DONE: x\nbut wait'), null);
  assert.equal(parseResult(undefined), null);
});

test('works as a process, the way Claude Code runs it', () => {
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/hook.mjs', import.meta.url))], {
    input: JSON.stringify({ hook_event_name: 'UserPromptExpansion', command_name: 'task-queue:queue', command_args: 'add x', session_id: 'A' }),
    env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_PROJECT_DIR: dir },
    encoding: 'utf8',
  });
  assert.equal(run.stderr, '');
  assert.match(JSON.parse(run.stdout).reason, /Added #1: x/);
});

test('in the Claude apps the answer goes through Claude, in the terminal it does not', () => {
  const out = queue('add one');
  for (const e of [undefined, 'cli', 'sdk-cli']) assert.equal(deliver(out, e), out);
  const relayed = deliver(out, 'claude-desktop');
  assert.equal(relayed.decision, undefined);
  assert.match(context(relayed), /Added #1: one/);
  assert.equal(deliver(undefined, 'claude-desktop'), undefined);
});
