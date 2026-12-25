// The queue itself: a Markdown checklist people can edit, plus a small state file.
//
//   - [ ] pending      - [~] in progress      - [x] done      - [!] failed
//
// Indented lines below a task belong to it; those starting with ">" are results
// written by the plugin. Every other line is left exactly as it was.
import fs from 'node:fs';
import path from 'node:path';

const TASK = /^[-*] \[([ ~xX!])\] (.*)$/;
const STATUS = { ' ': 'pending', '~': 'active', x: 'done', X: 'done', '!': 'failed' };
const MARK = { pending: ' ', active: '~', done: 'x', failed: '!' };
const HEADER = '# Task queue\n\n';

export class Queue {
  constructor(projectDir) {
    this.dir = path.join(projectDir, '.claude');
    this.file = path.join(this.dir, 'task-queue.md');
    this.stateFile = path.join(this.dir, 'task-queue.state.json');
  }

  #read() {
    try {
      return fs.readFileSync(this.file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
    } catch (err) {
      if (err.code === 'ENOENT') return HEADER.split('\n');
      throw err;
    }
  }

  // Write to a temporary file, then rename, so a crash never leaves half a queue.
  #write(file, text) {
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, file);
  }

  #save(lines) {
    this.#write(this.file, lines.join('\n').replace(/\n*$/, '\n'));
  }

  #parse(lines) {
    const tasks = [];
    for (let i = 0; i < lines.length; i++) {
      const m = TASK.exec(lines[i]);
      if (!m) continue;
      let end = i + 1;
      while (end < lines.length) {
        if (/^\s+\S/.test(lines[end])) end++;
        // A blank line stays in the task only if more indented text follows.
        else if (!lines[end].trim() && /^\s+\S/.test(lines[end + 1] ?? '')) end++;
        else break;
      }
      const body = lines.slice(i + 1, end).map((l) => l.replace(/^( {1,2}|\t)/, ''));
      tasks.push({
        n: tasks.length + 1,
        status: STATUS[m[1]],
        title: m[2].trim(),
        text: [m[2], ...body.filter((l) => !l.startsWith('>'))].join('\n').trim(),
        notes: body.filter((l) => l.startsWith('>')).map((l) => l.slice(1).trim()),
        start: i,
        end,
      });
      i = end - 1;
    }
    return tasks.filter((t) => t.text);
  }

  list() {
    return this.#parse(this.#read());
  }

  add(text) {
    const lines = this.#read();
    while (lines.length && !lines.at(-1).trim()) lines.pop();
    const [first, ...rest] = text.trim().split(/\r?\n/);
    if (lines.length && !this.#parse(lines).length) lines.push('');
    lines.push(`- [ ] ${first}`, ...rest.map((l) => (l.trim() ? `  ${l}` : '')));
    this.#save(lines);
    return this.list().at(-1);
  }

  setStatus(n, status, note) {
    const lines = this.#read();
    const task = this.#parse(lines).find((t) => t.n === n);
    if (!task) return null;
    lines[task.start] = lines[task.start].replace(/\[.\]/, `[${MARK[status]}]`);
    if (status === 'pending') {
      const kept = lines.slice(task.start + 1, task.end).filter((l) => !/^\s+>/.test(l));
      lines.splice(task.start + 1, task.end - task.start - 1, ...kept);
    } else if (note) {
      lines.splice(task.end, 0, `  > ${note.replace(/\s+/g, ' ').trim()}`);
    }
    this.#save(lines);
    return task;
  }

  remove(match) {
    const lines = this.#read();
    const gone = this.#parse(lines).filter(match);
    for (const t of [...gone].reverse()) lines.splice(t.start, t.end - t.start);
    if (gone.length) this.#save(lines);
    return gone;
  }

  state() {
    try {
      return JSON.parse(fs.readFileSync(this.stateFile, 'utf8')) ?? {};
    } catch {
      return {};
    }
  }

  setState(state) {
    this.#write(this.stateFile, JSON.stringify(state, null, 2) + '\n');
  }

  release() {
    fs.rmSync(this.stateFile, { force: true });
  }
}
