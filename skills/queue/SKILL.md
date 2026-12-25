---
name: queue
description: Manage the task queue (add, list, start, stop, remove, retry, clear)
argument-hint: add <task> | list | start [--force] | stop | remove <n> | retry <n> | clear
disable-model-invocation: true
---

The user ran `/queue $ARGUMENTS`.

The task-queue plugin's hook handles this command. If it supplied a queued task
in context, work on that task now, following the instructions that came with it.

If it supplied a finished answer, reply with that answer only.

If it supplied neither, the hook did not run. Do not try to emulate the
queue. Tell the user that the plugin's hook did not run, and that it needs
Node.js 18 or later on the PATH and hooks enabled.
