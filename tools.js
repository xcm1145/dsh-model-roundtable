/**
 * Working capabilities for group-chat members.
 *
 * A member is a chat participant, not an agent: it has no tool loop. Instead it
 * asks for work in its reply with one explicit marker, the room runs that one
 * call, and the result is appended to the transcript so every member reads it.
 *
 * That keeps the shape of the room simple — one reply, one optional action —
 * while still letting members search the web and touch files.
 *
 * @module @local/model-group-chat/tools
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve as resolvePath } from 'node:path';

/** The marker a member writes to request one call. */
const CALL_MARKER = '[[工具]]';

/** Paths a member may never touch, even inside the allowed directory. */
const DENIED = ['.git', 'node_modules', '.ssh', '.env'];

/** How much file text one call returns. */
const READ_LIMIT = 24_000;

/** How much fetched page text one call returns. */
const FETCH_LIMIT = 8_000;

/** One tool: its name, how it is described, and what it runs. */
const TOOLS = [
  {
    name: 'search',
    syntax: '{"name":"search","args":{"query":"要查的东西"}}',
    describe: '联网搜索。想查资料、查事实、查新闻就用这个。',
    run: async (ctx, args, signal) => {
      const web = ctx.get?.('web') ?? ctx.web;
      if (web === undefined) return '这个环境没有联网能力。';
      const query = String(args?.query ?? '').trim();
      if (query.length === 0) return '搜索需要 query。';
      const found = await web.search({ query, maxResults: 5 }, signal);
      const lines = [];
      if (typeof found.content === 'string' && found.content.length > 0) {
        lines.push(found.content.slice(0, 4000));
      }
      for (const source of found.sources ?? []) {
        const title = source.title ?? source.url;
        const snippet = source.snippet ?? source.summary ?? '';
        lines.push(`- ${title}\n  ${source.url}${snippet.length > 0 ? `\n  ${snippet.slice(0, 400)}` : ''}`);
      }
      return lines.length > 0 ? lines.join('\n') : '没有搜到结果。';
    },
  },
  {
    name: 'fetch',
    syntax: '{"name":"fetch","args":{"url":"https://…"}}',
    describe: '抓取一个网页的正文。',
    run: async (ctx, args, signal) => {
      const web = ctx.get?.('web') ?? ctx.web;
      if (web === undefined) return '这个环境没有联网能力。';
      const url = String(args?.url ?? '').trim();
      if (!/^https?:\/\//i.test(url)) return '需要一个 http(s) URL。';
      const page = await web.fetch({ url }, signal);
      const body = page.body?.content ?? '';
      const kind = page.body?.kind ?? 'text';
      const text = kind === 'html' ? stripHtml(body) : body;
      return `HTTP ${String(page.statusCode)}\n${text.slice(0, FETCH_LIMIT)}`;
    },
  },
  {
    name: 'list',
    syntax: '{"name":"list","args":{"path":"目录（可省略）"}}',
    describe: '列出目录里有什么文件。',
    run: async (ctx, args, signal, group) => {
      const target = safePath(group, args?.path);
      if (target.error !== undefined) return target.error;
      if (!existsSync(target.path)) return `没有这个目录：${target.path}`;
      if (!statSync(target.path).isDirectory()) return `不是目录：${target.path}`;
      const entries = readdirSync(target.path, { withFileTypes: true })
        .filter((entry) => !DENIED.includes(entry.name))
        .slice(0, 200)
        .map((entry) => `${entry.isDirectory() ? '[目录] ' : ''}${entry.name}`);
      return `${target.path}\n${entries.join('\n') || '（空）'}`;
    },
  },
  {
    name: 'read',
    syntax: '{"name":"read","args":{"path":"相对路径"}}',
    describe: '读一个文本文件。',
    run: async (ctx, args, signal, group) => {
      const target = safePath(group, args?.path);
      if (target.error !== undefined) return target.error;
      if (!existsSync(target.path)) return `没有这个文件：${target.path}`;
      if (statSync(target.path).isDirectory()) return `这是目录，用 list 看：${target.path}`;
      const text = readFileSync(target.path, 'utf8');
      const shown = text.length > READ_LIMIT
        ? `${text.slice(0, READ_LIMIT)}\n…（还有 ${String(text.length - READ_LIMIT)} 字符没显示）`
        : text;
      return `${target.path}\n${shown}`;
    },
  },
  {
    name: 'write',
    syntax: '{"name":"write","args":{"path":"相对路径","content":"文件内容"}}',
    describe: '写一个文本文件（覆盖原内容）。',
    run: async (ctx, args, signal, group) => {
      const target = safePath(group, args?.path);
      if (target.error !== undefined) return target.error;
      const content = typeof args?.content === 'string' ? args.content : '';
      if (content.length === 0) return '写文件需要 content。';
      mkdirSync(dirname(target.path), { recursive: true });
      writeFileSync(target.path, content, 'utf8');
      return `已写入 ${target.path}（${String(content.length)} 字符）。`;
    },
  },
  {
    name: 'edit',
    syntax: '{"name":"edit","args":{"path":"相对路径","find":"原文里的一段","replace":"换成什么"}}',
    describe: '改文件里的一小段，不用重写整个文件。find 必须在文件里唯一出现。',
    run: async (ctx, args, signal, group) => {
      const target = safePath(group, args?.path);
      if (target.error !== undefined) return target.error;
      if (!existsSync(target.path)) return `没有这个文件：${target.path}`;
      const find = typeof args?.find === 'string' ? args.find : '';
      const replace = typeof args?.replace === 'string' ? args.replace : '';
      if (find.length === 0) return '改文件需要 find。';
      const before = readFileSync(target.path, 'utf8');
      const hits = before.split(find).length - 1;
      if (hits === 0) return `文件里找不到这段原文：${find.slice(0, 80)}`;
      if (hits > 1) return `这段原文在文件里出现了 ${String(hits)} 次，改哪一处不明确。请给出更长的、唯一的片段。`;
      writeFileSync(target.path, before.replace(find, replace), 'utf8');
      return `已改 ${target.path}（替换 ${String(find.length)} 字符为 ${String(replace.length)} 字符）。`;
    },
  },
];

/** Strip tags and collapse whitespace, enough for reading a page as text. */
function stripHtml(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Resolve one requested path inside the room's working directory.
 *
 * Members may not escape the directory and may not touch secrets, so the answer
 * is either a usable absolute path or a refusal to show the model.
 */
function safePath(group, wanted) {
  const root = resolvePath(group?.workdir ?? process.cwd());
  const raw = String(wanted ?? '').trim();
  // An absolute path is accepted only when it already sits inside the room, so
  // a tool result showing the full path stays clickable in the transcript.
  const path = raw.length === 0 ? root : resolvePath(root, raw);
  const inside = path === root || path.startsWith(`${root}${sep()}`);
  if (!inside) return { error: `只能在自己目录里操作，不能访问 ${path}。` };
  const blocked = DENIED.find((part) => path.split(/[\\/]/).includes(part));
  if (blocked !== undefined) return { error: `不允许访问 ${blocked}。` };
  return { path };
}

/** The platform separator. */
function sep() {
  return process.platform === 'win32' ? '\\' : '/';
}

/** The prompt lines that teach one member what it can do. */
function toolPrompt(group) {
  const lines = [];
  lines.push('如果你需要查资料或者动手改文件，可以在回复里单独写一行工具请求：');
  lines.push(`${CALL_MARKER}{"name":"工具名","args":{…}}`);
  lines.push('可用的工具：');
  for (const tool of TOOLS) {
    lines.push(`- ${tool.name}：${tool.describe} 写法 ${tool.syntax}`);
  }
  lines.push(`你的目录是：${resolvePath(group?.workdir ?? process.cwd())}（只能用相对路径，出不去）。`);
  lines.push('一条回复里最多用一个工具请求。工具跑完会把结果给你，你可以接着再要下一个——查、改、再看，几步都行，直到你觉得够了就正常说话。');
  lines.push('不需要动手时就正常聊天，别无缘无故调工具。');
  return lines.join('\n');
}

/**
 * Whether a reply tried to call a tool but never finished the request.
 *
 * A model inlining a whole file into `content` can hit the output ceiling with
 * the JSON half written. Keeping that attempt out of the bubble matters: the
 * raw marker used to be posted as the member's own words.
 */
function brokenToolCall(reply) {
  if (typeof reply !== 'string') return false;
  if (!reply.includes(CALL_MARKER)) return false;
  return parseToolCall(reply) === undefined;
}

/** Drop a leading or trailing half-written tool request from readable text. */
function stripToolCall(reply) {
  if (typeof reply !== 'string') return reply;
  const at = reply.indexOf(CALL_MARKER);
  if (at < 0) return reply;
  return `${reply.slice(0, at)}`.trim();
}

/**
 * Pull one tool request out of a reply.
 *
 * @returns `{ name, args, text }` where `text` is the reply with the request
 *   removed, or `undefined` when the member asked for nothing.
 */
function parseToolCall(reply) {
  if (typeof reply !== 'string') return undefined;
  const at = reply.indexOf(CALL_MARKER);
  if (at < 0) return undefined;
  const tail = reply.slice(at + CALL_MARKER.length).trim();
  // The JSON may be followed by more prose, so parse the first balanced object.
  const object = firstObject(tail);
  if (object === undefined) return undefined;
  let parsed;
  try {
    parsed = JSON.parse(object.json);
  } catch {
    return undefined;
  }
  const name = typeof parsed?.name === 'string' ? parsed.name : undefined;
  if (name === undefined) return undefined;
  const tool = TOOLS.find((candidate) => candidate.name === name);
  if (tool === undefined) return undefined;
  const rest = `${reply.slice(0, at)}${tail.slice(object.end)}`.trim();
  return { name, args: parsed.args ?? {}, text: rest };
}

/** The first balanced JSON object in one string, with its end offset. */
function firstObject(text) {
  const start = text.indexOf('{');
  if (start < 0) return undefined;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return { json: text.slice(start, index + 1), end: index + 1 };
    }
  }
  return undefined;
}

/**
 * Run one parsed tool request.
 *
 * @returns A human-readable result line for the transcript.
 */
async function runToolCall(ctx, parsed, group, signal) {
  const tool = TOOLS.find((candidate) => candidate.name === parsed.name);
  if (tool === undefined) return { text: `没有这个工具：${parsed.name}` };
  try {
    const result = await tool.run(ctx, parsed.args, signal, group);
    // Report the file it touched, so the room can offer a way to open it.
    const touched = touchedPath(group, parsed);
    return { text: String(result), path: touched };
  } catch (error) {
    return { text: `工具 ${parsed.name} 出错了：${String(error?.message ?? error)}` };
  }
}

/**
 * The absolute path one call read or wrote, when it names a file.
 *
 * The room shows it as a clickable row: a member saying "I wrote index.html" is
 * useless to a person who does not know where the room's directory is.
 */
function touchedPath(group, parsed) {
  if (typeof parsed?.args?.path !== 'string' || parsed.args.path.length === 0) return undefined;
  const target = safePath(group, parsed.args.path);
  if (target.error !== undefined) return undefined;
  if (parsed.name === 'list') return undefined;
  return target.path;
}

export { CALL_MARKER, brokenToolCall, parseToolCall, runToolCall, safePath, stripToolCall, toolPrompt, TOOLS };
