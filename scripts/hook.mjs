#!/usr/bin/env node
// Entry point for every hook. Reads the hook's JSON on stdin, may print a decision.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Queue } from './queue.mjs';

const MAX_REMINDERS = 3;
const ICON = { pending: '[ ]', active: '[~]', done: '[x]', failed: '[!]' };
const USAGE =
  'Usage: /queue add <task> | list | start [--force] | stop | remove <n> | retry <n> | clear';

const count = (tasks, status) => tasks.filter((t) => t.status === status).length;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function taskPrompt(task, { resumed = false } = {}) {
  return [
    `The user queued this task (#${task.n}) with the task-queue plugin${
      resumed ? '. It was started earlier and interrupted, so check what is already done before continuing' : ''
    }:`,
    '',
    task.text,
    '',
    'The user may be away. Make reasonable choices instead of asking questions, and stay within this task.',
    'When the task is finished and checked, make the last line of your reply exactly:',
    'QUEUE_DONE: <one-line summary>',
    'If you cannot finish it without the user, make the last line instead:',
    'QUEUE_FAILED: <one-line reason>',
    'The plugin then supplies the next task. Do not edit .claude/task-queue.md yourself.',
  ].join('\n');
}

// Only the last non-empty line counts, so quoting the marker elsewhere is harmless.
export function parseResult(message) {
  const last = (message ?? '').trim().split('\n').at(-1).trim();
  const m = /^[*_`\s]*QUEUE_(DONE|FAILED)\b[*_`\s]*:?[*_`\s]*(.*?)[*_`\s]*$/.exec(last);
  return m && { status: m[1] === 'DONE' ? 'done' : 'failed', note: m[2] };
}

function nextTask(queue) {
  const tasks = queue.list();
  const active = tasks.find((t) => t.status === 'active');
  if (active) return { task: active, resumed: true };
  const task = tasks.find((t) => t.status === 'pending');
  if (task) queue.setStatus(task.n, 'active');
  return { task, resumed: false };
}

function render(queue) {
  const tasks = queue.list();
  if (!tasks.length) return 'The queue is empty. Add a task with /queue add <task>';
  const lines = tasks.map((t) => {
    const note = t.notes.length ? `\n       ${t.notes.at(-1)}` : '';
    return `${String(t.n).padStart(3)}. ${ICON[t.status]} ${t.title}${note}`;
  });
  const running = queue.state().session ? 'running' : 'not running';
  return [
    `Queue ${running}: ${count(tasks, 'pending')} pending, ${count(tasks, 'active')} in progress, ` +
      `${count(tasks, 'done')} done, ${count(tasks, 'failed')} failed`,
    ...lines,
  ].join('\n');
}

function command(queue, input) {
  // Blocking the command answers it here, without a request to the model.
  const reply = (reason) => ({ decision: 'block', reason });
  const [, verb, rest] = /^\s*(\S*)\s*([\s\S]*)$/.exec(input.command_args ?? '');
  const arg = rest.trim();
  const state = queue.state();

  const pick = () => {
    const n = Number(arg.replace(/^#/, ''));
    return queue.list().find((t) => t.n === n);
  };

  switch (verb.toLowerCase()) {
    case '':
    case 'list':
      return reply(render(queue));

    case 'add': {
      if (!arg) return reply(USAGE);
      const task = queue.add(arg);
      const hint = state.session ? '' : '\nRun /queue start when you are ready.';
      return reply(`Added #${task.n}: ${task.title}${hint}`);
    }

    case 'start': {
      if (state.session && state.session !== input.session_id && arg !== '--force') {
        return reply(
          'The queue is already running in another session. If that session is gone, run /queue start --force',
        );
      }
      const { task, resumed } = nextTask(queue);
      if (!task) return reply('There are no pending tasks. Add one with /queue add <task>');
      queue.setState({ session: input.session_id, reminders: 0 });
      return {
        hookSpecificOutput: {
          hookEventName: 'UserPromptExpansion',
          additionalContext: taskPrompt(task, { resumed }),
        },
      };
    }

    case 'stop':
      if (!state.session) return reply('The queue is not running.');
      queue.release();
      return reply('Queue stopped. No further task will start; run /queue start to continue.');

    case 'remove': {
      const task = pick();
      if (!task) return reply(`No such task: ${arg || '(missing number)'}`);
      if (task.status === 'active' && state.session) {
        return reply('That task is in progress. Run /queue stop first.');
      }
      queue.remove((t) => t.n === task.n);
      return reply(`Removed: ${task.title}`);
    }

    case 'retry': {
      const task = pick();
      if (!task) return reply(`No such task: ${arg || '(missing number)'}`);
      if (task.status === 'active' && state.session) return reply('That task is in progress.');
      queue.setStatus(task.n, 'pending');
      return reply(`Pending again: ${task.title}`);
    }

    case 'clear': {
      const gone = queue.remove((t) => t.status === 'done');
      return reply(`Removed ${plural(gone.length, 'finished task')}.`);
    }

    default:
      return reply(USAGE);
  }
}

// The terminal shows a blocked command's reason; the Claude apps replace it with a
// generic "a plugin or hook stopped this message". There, let the command through and
// have Claude repeat the answer.
export function deliver(output, entrypoint) {
  if (output?.decision !== 'block' || [undefined, '', 'cli', 'sdk-cli'].includes(entrypoint)) return output;
  const answer = output.reason.length > 9000 ? `${output.reason.slice(0, 9000)}\n(cut)` : output.reason;
  return {
    hookSpecificOutput: {
      hookEventName: 'UserPromptExpansion',
      additionalContext: [
        'The plugin has already handled this command. Reply with only the text between the markers,',
        'in a code block, unchanged. Use no tools. Do not start or continue any task because of it.',
        '<<<ANSWER',
        answer,
        'ANSWER>>>',
      ].join('\n'),
    },
  };
}

function onStop(queue, input) {
  const state = queue.state();
  if (state.session !== input.session_id) return;

  const active = queue.list().find((t) => t.status === 'active');
  let previous = '';
  if (active) {
    let result = parseResult(input.last_assistant_message);
    if (!result) {
      // Background work wakes the session up again when it finishes.
      if (input.background_tasks?.length) return;
      const reminders = (state.reminders ?? 0) + 1;
      if (reminders <= MAX_REMINDERS) {
        queue.setState({ ...state, reminders });
        return {
          decision: 'block',
          reason:
            `Queued task #${active.n} (${active.title}) has no result yet. If it is unfinished, continue it. ` +
            'Otherwise end your reply with a last line "QUEUE_DONE: <summary>" or "QUEUE_FAILED: <reason>".',
        };
      }
      result = { status: 'failed', note: 'Claude stopped without reporting a result' };
    }
    queue.setStatus(active.n, result.status, result.note);
    previous = `Task #${active.n} was recorded as ${result.status}.\n\n`;
  }

  const { task } = nextTask(queue);
  if (task) {
    queue.setState({ ...state, reminders: 0 });
    return { decision: 'block', reason: previous + taskPrompt(task) };
  }
  queue.release();
  const tasks = queue.list();
  return {
    systemMessage: `Queue finished: ${count(tasks, 'done')} done, ${count(tasks, 'failed')} failed. See /queue list`,
  };
}

export function handle(input, projectDir) {
  const queue = new Queue(projectDir);
  switch (input.hook_event_name) {
    case 'UserPromptExpansion':
      if (input.command_name === 'task-queue:queue') return command(queue, input);
      return;
    case 'Stop':
      return onStop(queue, input);
    case 'StopFailure': {
      // A usage limit or API error. The task stays in progress; Claude Code does the waiting.
      const state = queue.state();
      if (state.session === input.session_id) queue.setState({ ...state, reminders: 0 });
      return;
    }
    case 'SessionEnd':
      if (queue.state().session === input.session_id) queue.release();
      return;
    case 'SessionStart': {
      if (queue.state().session) return;
      const tasks = queue.list();
      const left = count(tasks, 'pending') + count(tasks, 'active');
      if (left) return { systemMessage: `Task queue: ${plural(left, 'task')} waiting. Run /queue start to continue.` };
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  const output = (input.hook_event_name === 'UserPromptExpansion' ? deliver : (o) => o)(
    handle(input, process.env.CLAUDE_PROJECT_DIR || input.cwd),
    process.env.CLAUDE_CODE_ENTRYPOINT,
  );
  if (output) process.stdout.write(JSON.stringify(output));
}
