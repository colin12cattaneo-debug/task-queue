# task-queue

[Italiano](README.it.md)

A task queue for Claude Code. Write down several tasks; when Claude finishes one,
it starts the next. If you reach your plan's 5-hour limit, the current task stays
in progress and Claude Code continues it after the reset.

This is an independent project, not made by Anthropic.

## Install

You need Node.js 18 or later and Claude Code 2.1.234 or later.

```
/plugin marketplace add colin12cattaneo-debug/task-queue
/plugin install task-queue@task-queue
```

To try a local copy: `claude --plugin-dir /path/to/task-queue`

## Use

```
/queue add Write tests for the login form, then commit
/queue add Fix the date format in the PDF export, then commit
/queue start
```

| Command | What it does |
| :- | :- |
| `/queue add <task>` | Add a task; it can span several lines |
| `/queue` or `/queue list` | Show the queue |
| `/queue start` | Run the queue in this session |
| `/queue stop` | Start no further tasks |
| `/queue retry <n>` | Make a task pending again |
| `/queue remove <n>` | Remove a task |
| `/queue clear` | Remove finished tasks |

In the terminal, only `/queue start` makes a request to Claude; the plugin itself answers
the others. The Claude apps hide a plugin's own answers, so there Claude repeats them,
with a small request each time.
The terminal shows those answers under a line saying the operation was "blocked by hook"; that is expected.

The queue is a Markdown file, `.claude/task-queue.md`, that you can also edit by hand:

```markdown
- [ ] pending
- [~] in progress
- [x] done
  > what Claude reported
- [!] failed
  > why
```

Keep `.claude/task-queue.state.json` out of git. Whether to commit the queue is up to you.

## The 5-hour limit

The waiting is done by Claude Code, not by this plugin. See
[Wait for a usage limit to reset](https://code.claude.com/docs/en/interactive-mode#wait-for-a-usage-limit-to-reset).

- It works in interactive sessions signed in with a claude.ai subscription, and
  `Continue automatically at usage limit` must be on in `/config` (the default).
- Keep the session open and the computer awake. After more than about 30 minutes
  of sleep, you may have to press Enter.
- Claude Code stops after three automatic continuations, until you send a prompt.
- It does not start the wait by itself if the reset is more than 24 hours away,
  as a weekly limit can be.

If the session closes, open Claude Code in the same project and run `/queue start`:
the interrupted task comes first.

## Good to know

- **Permissions still apply.** A permission prompt pauses the queue until you answer.
  Before you leave, allow the commands your tasks need with `/permissions`.
- **Read the queue before starting it** in a repository you got from someone else.
  Its tasks are instructions to Claude.
- Tasks share one conversation. Keep them small, and ask for a commit in each.
- One session per project runs the queue. After a crash, use `/queue start --force`.
- If Claude stops without reporting a result, the plugin reminds it up to three
  times, then marks the task failed and goes on.
- While background work is running, the queue waits for it.

## Development

```
npm test
claude plugin validate .
```

MIT license.
