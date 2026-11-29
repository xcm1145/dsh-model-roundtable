/**
 * Host half of the model group chat bundle.
 *
 * A group is its own little world: a list of models and one shared transcript.
 * Nothing here touches a Session. When the user speaks, every member is called
 * in order through the `llm` service, and each reply is appended before the
 * next member is called — so member two really reads what member one just said.
 *
 * Two extras:
 * - Reasoning: a member that emits `reasoning` chunks has them recorded beside
 *   its reply, so the interface can show its thinking on demand.
 * - Games: a group may run a word game. Roles/words are dealt privately to each
 *   member and never appear in the public transcript; nights, votes and results
 *   are resolved here.
 *
 * @module @local/model-group-chat
 */

import { randomUUID } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { brokenToolCall, parseToolCall, runToolCall, safePath as roomFile, stripToolCall, toolPrompt } from './tools.js';

/** Authenticated route shared with the Client half; keeps the `/api` prefix. */
const ROUTE_PATH = '/api/local/model-group-chat';

/** Services this plugin requires; it stays inactive in profiles without them. */
const inject = ['llm', 'connection'];

/** Services a working member may use when they are mounted. */
const OPTIONAL_SERVICES = ['web', 'attachments'];

/** Largest image the room accepts, in bytes. */
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

/** Image types the room accepts. */
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

/** The package name used to locate this plugin inside a profile. */
const PACKAGE_NAME = '@local/model-group-chat';

/** This file's own directory, used only for the legacy-data migration. */
const PACKAGE_DIR = dirname(fileURLToPath(import.meta.url));

/**
 * Where the rooms live between runs.
 *
 * This is user data, so it must never sit inside the installed package: updating
 * or reinstalling a plugin would take the transcripts with it. Resolution order:
 *
 * 1. `MGC_DATA_DIR` — an explicit override, used only by tests.
 * 2. `DSH_PROFILE_DIR` — the running profile, when the harness exports it.
 * 3. `DSH_PROFILE` plus `~/.dsh/profiles/<name>`.
 * 4. The one profile directory that actually contains this installed package.
 * 5. `~/.dsh/model-group-chat` — still outside any package.
 */
function dataDirOf() {
  const override = process.env.MGC_DATA_DIR;
  if (typeof override === 'string' && override.length > 0) return override;

  const profile = process.env.DSH_PROFILE_DIR;
  if (typeof profile === 'string' && profile.length > 0) return join(profile, 'model-group-chat');

  const home = join(homedir(), '.dsh');
  const named = process.env.DSH_PROFILE;
  if (typeof named === 'string' && named.length > 0) {
    return join(home, 'profiles', named, 'model-group-chat');
  }

  const found = profileHoldingThisPackage(home);
  if (found !== undefined) return join(found, 'model-group-chat');

  return join(home, 'model-group-chat');
}

/**
 * The profile directory that has this package installed, when there is exactly
 * one such profile.
 */
function profileHoldingThisPackage(home) {
  const root = join(home, 'profiles');
  let names;
  try {
    names = readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return undefined;
  }
  const holders = names.filter((name) =>
    existsSync(join(root, name, 'node_modules', ...PACKAGE_NAME.split('/'), 'package.json')),
  );
  return holders.length === 1 ? join(root, holders[0]) : undefined;
}

/**
 * Bring rooms written by an older version into the current directory.
 *
 * Older builds stored everything beside the package, which meant a reinstall
 * erased it. The file is copied, not moved, so a failed migration still leaves
 * the original in place.
 */
function migrateLegacyData() {
  // Tests point MGC_DATA_DIR at scratch space; copying the real rooms in there
  // would let a test run against the user's data.
  if (typeof process.env.MGC_DATA_DIR === 'string' && process.env.MGC_DATA_DIR.length > 0) return;
  const { dir, file } = dataPaths();
  if (existsSync(file)) return;
  const legacy = join(PACKAGE_DIR, '.data');
  if (legacy === dir) return;
  const legacyFile = join(legacy, 'groups.json');
  if (!existsSync(legacyFile)) return;
  try {
    mkdirSync(dir, { recursive: true });
    copyFileSync(legacyFile, file);
    // Room working directories travel with the rooms or the file links break.
    const rooms = join(legacy, 'rooms');
    if (existsSync(rooms) && statSync(rooms).isDirectory()) {
      copyTree(rooms, join(dir, 'rooms'));
    }
  } catch {
    // A failed copy leaves the old data untouched; the next run retries.
  }
}

/** Copy one directory tree, best effort. */
function copyTree(from, to) {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.isDirectory()) copyTree(source, target);
    else if (!existsSync(target)) copyFileSync(source, target);
  }
}

/** Resolve the storage path once, on first use. */
let resolvedDataDir;
function dataPaths() {
  if (resolvedDataDir === undefined) {
    resolvedDataDir = dataDirOf();
  }
  return { dir: resolvedDataDir, file: join(resolvedDataDir, 'groups.json') };
}

/** Cap on how many models one group holds. */
const MAX_MEMBERS = 6;

/**
 * Where a group's files live.
 *
 * Each room gets one directory under the data folder, so a member writing files
 * cannot reach the user's real project or another room's work.
 */
function workdirOf(groupId) {
  return join(dataPaths().dir, 'rooms', groupId);
}

/** How much of one file the browser may open at a time. */
const FILE_VIEW_LIMIT = 200_000;

/** Per-call ceiling, so one stalled provider cannot wedge a group. */
const CALL_TIMEOUT_MS = 180_000;

/** Model-facing transcript budget, in characters. */
const TRANSCRIPT_LIMIT = 16_000;

/** How many day/vote cycles one press may run before returning to the user. */
const MAX_CYCLES = 1;

/** Safety cap for one fully automatic werewolf match. */
const AUTO_MAX_CYCLES = 40;

/** How much one tool result may contribute to the transcript. */
const TOOL_RESULT_LIMIT = 6_000;

/**
 * Output ceiling for one member reply.
 *
 * 800 tokens used to cut a code answer mid-component. This is high enough for a
 * full source file and still bounded, so one runaway reply cannot eat a session.
 */
const REPLY_MAX_TOKENS = 4_000;

/** How many continuation passes one cut-off reply may get. */
const CONTINUATIONS = 2;

/** How many tool rounds one member may take before it must answer. */
const AGENT_ROUNDS = 8;

/** How many chat rounds one press may run before handing control back. */
const CHAT_MAX_ROUNDS = 3;

/** Word pairs for 谁是卧底: two similar words, one of which is the undercover's. */
const UNDERCOVER_PAIRS = [
  ['可乐', '雪碧'],
  ['奶茶', '咖啡'],
  ['苹果', '梨'],
  ['火车', '地铁'],
  ['医生', '护士'],
  ['老师', '教授'],
  ['篮球', '排球'],
  ['火锅', '烧烤'],
  ['洗发水', '沐浴露'],
  ['电影院', '剧院'],
  ['电动车', '摩托车'],
  ['键盘', '鼠标'],
];

/** Every group in this process, keyed by id. */
const groups = new Map();

/** Readable ids without exposing ordering. */
let sequence = 0;

/** Mint one id. */
function nextId(prefix) {
  sequence += 1;
  return `${prefix}-${String(sequence)}-${randomUUID().slice(0, 8)}`;
}

/** One JSON response. */
function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

/**
 * Find one stored image reference anywhere in the rooms.
 *
 * The route serves bytes by attachment id, so it has to look the reference up
 * rather than trust a path from the browser.
 */
function findImage(attachmentId) {
  for (const group of groups.values()) {
    for (const message of group.messages) {
      for (const image of message.images ?? []) {
        if (image?.attachmentId === attachmentId) return image;
      }
    }
  }
  return undefined;
}

/**
 * Store the images one message carries.
 *
 * The attachment service is optional: without it the room keeps working, the
 * image is simply refused instead of silently dropped.
 */
async function saveImages(ctx, wanted) {
  const attachments = ctx.get?.('attachments');
  if (attachments === undefined) throw new Error('这个环境不能存图。');
  const stored = [];
  for (const entry of wanted.slice(0, 4)) {
    const data = typeof entry?.data === 'string' ? entry.data : '';
    const mediaType = typeof entry?.mediaType === 'string' ? entry.mediaType : '';
    if (data.length === 0) continue;
    if (!IMAGE_TYPES.includes(mediaType)) throw new Error(`不支持的图片格式：${mediaType || '(未知)'}。`);
    const bytes = Buffer.from(data, 'base64');
    if (bytes.length === 0) continue;
    if (bytes.length > MAX_IMAGE_BYTES) throw new Error('图片太大了，换一张小点的。');
    const ref = await attachments.saveImage({
      data: new Uint8Array(bytes),
      mediaType,
      name: typeof entry?.name === 'string' ? entry.name : undefined,
    });
    stored.push(ref);
  }
  return stored;
}

/** Keep a display name unique inside its group. */function uniqueName(taken, wanted) {
  const base = String(wanted ?? '模型').trim() || '模型';
  if (!taken.has(base)) return base;
  for (let index = 2; index < 50; index += 1) {
    const candidate = `${base} ${String(index)}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base} ${String(Date.now() % 997)}`;
}

/** Load rooms written by an earlier run, so a reinstall never loses a transcript. */
function loadGroups() {
  try {
    const { file } = dataPaths();
    if (!existsSync(file)) return;
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(parsed?.groups)) return;
    for (const group of parsed.groups) {
      if (typeof group?.id !== 'string') continue;
      groups.set(group.id, {
        ...group,
        // A room interrupted by an app close is not still running.
        status: 'idle',
        speaking: null,
        controller: undefined,
        error: undefined,
        messages: Array.isArray(group.messages) ? group.messages : [],
        members: Array.isArray(group.members) ? group.members : [],
        // The room's own directory is derived, never stored: it must keep
        // pointing at this profile's data folder even after a reinstall.
        workdir: workdirOf(group.id),
      });
    }
  } catch {
    // An unreadable file is treated as "no rooms", not as a fatal failure.
  }
}

/** Write every room to disk, atomically, so a crash cannot truncate them. */
function saveGroups() {
  try {
    const { dir, file } = dataPaths();
    mkdirSync(dir, { recursive: true });
    const plain = [...groups.values()].map((group) => {
      const game = group.game;
      return {
        id: group.id,
        title: group.title,
        brief: group.brief,
        createdAt: group.createdAt,
        round: group.round,
        allowRebuttal: group.allowRebuttal !== false,
        auto: group.auto === true,
        kind: group.kind ?? 'chat',
        members: group.members,
        messages: group.messages,
        game: game === undefined
          ? undefined
          : {
              kind: game.kind,
              day: game.day,
              phase: game.phase,
              winner: game.winner ?? null,
              secrets: game.secrets,
              alive: game.alive,
              votes: game.votes ?? {},
              pending: game.pending ?? {},
              notes: game.notes ?? {},
              hunterId: game.hunterId ?? null,
            },
      };
    });
    const temporary = `${file}.tmp`;
    writeFileSync(temporary, JSON.stringify({ version: 1, groups: plain }, null, 2), 'utf8');
    renameSync(temporary, file);
  } catch {
    // Persistence is a convenience; an unwritable path must not break chatting.
  }
}

/** Random integer below `limit`. */
function pickIndex(limit) {
  return Math.floor(Math.random() * Math.max(1, limit));
}

/** Shuffle a copy. */
function shuffled(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = pickIndex(index + 1);
    const swap = copy[index];
    copy[index] = copy[other];
    copy[other] = swap;
  }
  return copy;
}

/** The public transcript lines each member reads, newest tail when it is long. */
function transcriptOf(group) {
  const lines = group.messages
    // `secret` messages are night actions: the room shows them, but no model
    // reads them, or every model would learn who the wolves are.
    .filter((message) => message.role !== 'note' && message.secret !== true && message.skipped !== true)
    .map((message) => {
      const pictures = Array.isArray(message.images) && message.images.length > 0
        ? `［附 ${String(message.images.length)} 张图片］`
        : '';
      if (message.role === 'user') return `用户：${message.text}${pictures}`;
      if (message.role === 'system') return `【宣布】${message.text}`;
      // A tool result is public on purpose: everyone in the room sees what was
      // looked up or written, so nobody works from private data.
      if (message.role === 'tool') return `【工具结果 · ${message.name}】\n${message.text}`;
      return `${message.name}（${message.model}）：${message.text}`;
    });
  const joined = lines.join('\n\n');
  if (joined.length <= TRANSCRIPT_LIMIT) return joined;
  return `[更早的对话已省略]\n\n${joined.slice(joined.length - TRANSCRIPT_LIMIT)}`;
}

/** Alive members of a group's game, or every member without one. */
function aliveMembers(group, memberId) {
  if (group.game === undefined) return group.members.filter((member) => member.id !== memberId);
  return group.members.filter((member) => group.game.alive[member.id] !== false && member.id !== memberId);
}

/** The private role briefing one member reads. */
function roleBriefing(group, member) {
  const game = group.game;
  if (game === undefined) return '';
  const secret = game.secrets[member.id];
  if (secret === undefined) return '';
  const lines = [];
  if (game.kind === 'undercover') {
    lines.push(`这是一局「谁是卧底」。你的身份是：${secret.role === 'undercover' ? '卧底' : '平民'}。`);
    lines.push(`你拿到的词是「${secret.word}」。不要直接把词说出来，用一两句话描述它，让别人猜出你拿的是哪个词，同时分辨谁是卧底。`);
  } else if (game.kind === 'werewolf') {
    lines.push(`这是一局「狼人杀」。你的真实身份是：${secret.role}。`);
    lines.push('真实身份只有你自己知道，但**公开频道里你说什么身份都可以**——可以照实报，可以不说，也可以编一个骗人。');
    if (secret.role === '狼人') {
      const mates = group.members
        .filter((candidate) => game.secrets[candidate.id]?.role === '狼人' && candidate.id !== member.id)
        .map((candidate) => candidate.name);
      lines.push(mates.length > 0 ? `你的狼人同伴是：${mates.join('、')}。` : '这一局只有你一只狼。');
      lines.push('夜里你刀一个人。白天你可以说自己是村民、是预言家、是猎人——想说哪个都行，编得像就行。');
      lines.push('也别慌着撇清：有时候主动报个假身份、甚至给同伴作保，比闷头不吭声更安全。');
    } else if (secret.role === '预言家') {
      lines.push('夜里你查验一个人的身份。白天可以主动把查验结果说出来争取信任——但狼人也可能跳预言家跟你对跳，你得自己扛。');
    } else if (secret.role === '猎人') {
      lines.push('你是猎人，死了能开枪带走一个人。白天报不报这个身份随你：报了可能被狼人针对，也可能吓退投票；不报就等死的时候打一枪。');
    } else {
      lines.push('你是村民，没有夜间能力。白天靠发言和投票找狼，也可以随便表态、试探别人。');
    }
    lines.push('这个游戏本来就靠嘴：报身份、对跳、诈人、翻供都是正常操作，别怕说错。');
    // Turn order is a rule of the game, not a suggestion: without it everyone
    // talks over everyone else and the day has no shape.
    lines.push('一局是轮流发言的：白天每人轮到一次说完自己那一句，然后才轮到下一个人。别抢话，也别替别人把话说了。');
  }
  const notes = group.game.notes?.[member.id] ?? [];
  if (notes.length > 0) {
    lines.push('只有你知道的信息：');
    for (const note of notes.slice(-8)) lines.push(`- ${note}`);
  }
  return lines.join('\n');
}

/** The standing instruction for one member. */
function systemFor(group, member, seesImages) {
  const others = aliveMembers(group, member.id).map((candidate) => `${candidate.name}（${candidate.model}）`);
  const room = others.length > 0 ? `场上其他成员：${others.join('、')}。` : '场上目前只有你。';
  const secret = roleBriefing(group, member);
  const exampleName = others.length > 0 ? others[0].split('（')[0] : '某成员';
  const plain = group.game === undefined;
  const hasPictures = Array.isArray(group.turnImages) && group.turnImages.length > 0;
  const rebuttal = group.allowRebuttal
    ? [
        plain ? '如果你不同意某位成员的说法，可以主动反驳它——这不是义务，只在你有实质异议时才这么做。' : '',
        plain ? `反驳时用 @群昵称 点名，例如「@${exampleName} 这个判断有问题，因为…」。点名会让对方有机会回应。` : '',
        plain ? '' : '也可以 @ 别人反驳或追问。身份怎么报、要不要编，你自己拿主意。',
      ]
    : [];
  return [
    `你是群聊「${group.title}」的成员，群里叫你「${member.name}」，你用的模型是 ${member.model}。`,
    secret.length > 0 ? secret : '',
    room,
    group.brief.length > 0 ? `这个群要做的事：${group.brief}` : '',
    secret.length > 0 ? '公开频道所有人都看得见，所以要不要报身份、报真的还是编的，由你自己决定——报身份、对跳、诈人、翻供都是允许的。' : '',
    hasPictures && seesImages !== true ? '你这一侧看不了图片。别人在聊图的时候你只能看到文字，这是正常的，不用装懂。' : '',
    '把上面这些当作你在群里的自然处境：就像一群人坐在桌边聊天，你插一句自己的想法就行。',
    ...rebuttal,
    toolPrompt(group),
    '说话方式：',
    '1. 像真人聊天那样说话——短句、口语、可以有情绪和态度，可以反问、开玩笑、甩一句吐槽，不用面面俱到。',
    '2. 别写小标题、别用「首先/其次/综上」这种报告腔，别复述别人说过的，别把任务重新念一遍。',
    '3. 一般两三句话就够，最多 200 字；用什么语言取决于上面大家在用什么语言。',
    '4. 不要自己报模型名或昵称，界面已经标了。',
    '5. 要写代码就用 ``` 围起来并标明语言，界面会单独成块显示。别把整段 React/JSX 之类的大段代码当聊天内容发出来——这里不是编辑器，超过一大屏的代码会没人看。真需要写长代码，用 write 工具写进文件，然后在聊天里说一句写好了、在哪。',
  ]
    .filter((line) => line.length > 0)
    .join('\n');
}

/** The single user message one member receives. */
function promptFor(group, member) {
  const lines = ['公开记录：', '', transcriptOf(group), ''];
  const game = group.game;
  if (game === undefined) {
    lines.push(`现在轮到你（${member.name}）发言。只输出你的发言正文。`);
    lines.push('这是在聊天，不是轮流交作业：接着别人的话往下说、反驳、追问都行。想点名谁就用 @ 它的群昵称，它会立刻回你。');
  } else if (game.kind === 'wordchain') {
    lines.push(
      `现在是「词语接龙」第 ${String(game.day)} 轮，轮到你（${member.name}）。接着上面最后一个词往下接一个词，只输出词本身或一句话，别解释规则。`,
    );
  } else if (game.kind === 'story') {
    lines.push(
      `现在是「接龙故事」第 ${String(game.day)} 轮，轮到你（${member.name}）。接着上面的情节往下写一小段（一两句），别重述前面的内容。`,
    );
  } else if (game.phase === 'day') {
    lines.push(`现在是第 ${String(game.day)} 天的白天讨论，轮到你（${member.name}）发言。只输出你的发言正文。`);
    // A game is turn-based by design: one statement each, in order. Promising
    // that a mention brings an instant reply would be a lie here.
    lines.push('这是轮流发言：每人一次，按顺序来。@ 别人只是在指认或质疑，对方会在轮到它时回应，不会立刻插话。');
  } else if (game.phase === 'vote') {
    // The example must be someone still alive, or the model copies a dead name.
    const alive = living(group);
    const example = (alive[0] ?? group.members[0])?.name ?? '某人';
    lines.push(`场上还活着：${alive.map((member) => member.name).join('、')}。`);
    lines.push(
      `现在是第 ${String(game.day)} 天的投票环节。请只输出一行：投票：@你要投的人。例如「投票：@${example}」。`,
    );
  } else if (game.phase === 'night') {
    lines.push(nightPrompt(group, member));
  }
  // Passing is always allowed outside the forced game steps.
  const forced = game !== undefined && (game.phase === 'vote' || game.phase === 'night');
  const last = group.messages[group.messages.length - 1];
  if (last !== undefined && last.role === 'member' && Array.isArray(last.mentions) && last.mentions.includes(member.id)) {
    lines.push('');
    lines.push(
      `注意：${last.name} 刚刚在发言里 @ 了你。你可以回应它的质疑，也可以认为它说得对而直接同意；不想纠缠就继续你自己的话题。这些都随你判断，不强制。`,
    );
  }
  // Passing goes last: it is the rule models most often ignore, so it is the
  // last thing they read before answering.
  if (!forced) {
    lines.push('');
    lines.push('你能看到别人在聊什么，但没人逼你接话。');
    lines.push(
      '如果这一轮跟你关系不大、或者别人已经说完了你想说的，就只输出两个字符：PASS',
    );
    lines.push('想接就接，不想接就不接，PASS 不会丢面子，也不会有人觉得你失礼。');
  }
  // Pictures are per-model: some of the room can see them and some cannot. Saying
  // so here stops the ones that cannot from nodding along with whoever spoke
  // first and pretending they saw it too. Keep it an option, not an order.
  if (Array.isArray(group.turnImages) && group.turnImages.length > 0 && group.turnSeesImages !== true) {
    lines.push('');
    lines.push(
      '顺便：这条消息带了图片，你这边大概率看不到图里的内容。真看不到就直说看不到，比顺着别人的描述猜要稳；当然你要是本来就在聊别的事，也不用特意提这一句。',
    );
  }
  return lines.join('\n');
}

/** Whether one reply declared that its author passes this turn. */
function isPass(text) {
  const trimmed = String(text ?? '').trim().replace(/[。.!！~～…\s]+$/g, '');
  if (trimmed.length === 0 || trimmed.length > 20) return false;
  if (/^(pass|skip|跳过|不发言|过|略|沉默)$/i.test(trimmed)) return true;
  // Models like to explain their pass, e.g. "PASS（这轮没什么要补的）".
  return /^(pass|skip)\b/i.test(trimmed) || /^(这轮|这次)?(我不?发言|跳过|不参与)/.test(trimmed);
}

/** The night instruction for one member, or a skip line for a villager. */
function nightPrompt(group, member) {
  const secret = group.game.secrets[member.id];
  const game = group.game;
  // Naming the living keeps models from aiming at someone already out, which
  // used to make a whole night silently do nothing.
  const alive = living(group)
    .filter((candidate) => candidate.id !== member.id)
    .map((candidate) => candidate.name);
  const roster = alive.length > 0 ? `场上还活着：${alive.join('、')}。` : '';
  if (game.hunterId === member.id) {
    return `${roster}你（猎人）已经出局了。请只输出一行：开枪：@你要带走的人（也可以输出「不开枪」）。`;
  }
  if (secret?.role === '狼人') {
    return `${roster}现在是第 ${String(group.game.day)} 夜的狼人行动。请只输出一行：刀：@你要刀的人。`;
  }
  if (secret?.role === '预言家') {
    return `${roster}现在是第 ${String(group.game.day)} 夜的预言家查验。请只输出一行：查验：@你要查的人。`;
  }
  if (secret?.role === '猎人') {
    return `现在是第 ${String(group.game.day)} 夜的夜晚。你还是猎人，活着的时候没有夜间行动，只输出「过」两个字。`;
  }
  return `现在是第 ${String(game.day)} 夜的夜晚。你是村民，夜里没有行动，只输出「过」两个字，不要多说。`;
}

/** How the split marker looks for one game action. */
const ACTION_MARKERS = {
  wolf: /刀\s*[：:]?\s*@?/,
  check: /查验\s*[：:]?\s*@?/,
  vote: /投票\s*[：:]?\s*@?/,
  shoot: /开枪\s*[：:]?\s*@?/,
};

/**
 * Pull one action target out of a reply.
 *
 * Models write the instruction in many shapes, so the extractor prefers the
 * explicit `刀：@X` form and only then falls back to any `@` mention in the text.
 * Without the fallback a reply like "我刀了 A" or "今晚刀 A" was read as "no
 * target", which silently cancelled the night kill.
 *
 * @param action - which marker to look for.
 * @param text - the member's reply.
 * @returns The named target text, or undefined.
 */
function actionTarget(action, text) {
  if (typeof text !== 'string') return undefined;
  const marker = ACTION_MARKERS[action];
  const match = marker.exec(text);
  if (match !== null) {
    const tail = text.slice(match.index + match[0].length).trim();
    // Tokenize on whitespace and CJK punctuation only. Splitting on `.` used to
    // cut a model literally named "v4.1" down to "v4", which made every vote
    // resolve to the wrong (longer) name in the roster.
    const first = tail
      .split(/[\s，,。、；;：:！!？?]+/)[0]
      .replace(/^@+/, '')
      .replace(/\.+$/, '')
      .trim();
    if (first.length > 0) return first;
  }
  // Fallback: the only @mention in the reply, which is what most models produce
  // when told to name a player.
  const mention = /@([^\s，,。.!！?？、:：]+)/.exec(text);
  return mention === null ? undefined : mention[1].replace(/\.+$/, '');
}

/**
 * Resolve a spoken name to one live member of the group.
 * @returns The matching member, or undefined.
 */
function resolveTarget(group, name) {
  if (typeof name !== 'string') return undefined;
  // Strip wrappers and trailing punctuation, but never the name's own body:
  // an earlier rule also removed a leading `word.` prefix, which turned a model
  // named "v4.1" into "1" and misattributed the vote to whoever matched "1".
  const clean = (text) => text
    .replace(/^@+/, '')
    .replace(/["'“”‘’「」【】<>《》()（）]/g, '')
    .replace(/[。.!！?？,，、；;：:]+$/g, '')
    .trim();
  const wanted = clean(name);
  if (wanted.length === 0) return undefined;
  const pool = group.members.filter((member) => group.game?.alive[member.id] !== false);
  const exact = pool.find((member) => member.name === wanted);
  if (exact !== undefined) return exact;
  // Longest name wins so that "v4.1-flash" is not shadowed by "v4".
  const contained = pool
    .filter((member) => member.name.includes(wanted) || wanted.includes(member.name))
    .sort((left, right) => right.name.length - left.name.length);
  if (contained.length > 0) return contained[0];
  const byModel = pool.filter((member) => member.model === wanted || wanted.includes(member.model));
  return byModel.length > 0 ? byModel[0] : undefined;
}

/** Whether one spoken fragment belongs to the member (name or model id). */
function wantsHasMember(wanted, member) {
  return wanted.includes(member.name) || member.model === wanted || wanted.includes(member.model);
}

/**
 * The content blocks for one member's turn.
 *
 * Images the user attached to the message that started this turn are sent as
 * real image blocks — but only to a model that actually accepts image input.
 * Handing an image to a text-only route makes the provider reject the whole
 * call, which looked like "the model ignored my picture".
 */
function turnContent(group, prompt, images, seesImages) {
  const blocks = [{ type: 'text', text: prompt }];
  if (seesImages !== true) return blocks;
  for (const image of images ?? []) {
    if (image?.attachmentId === undefined) continue;
    blocks.push({ type: 'image', attachment: image });
  }
  return blocks;
}

/** Per-route cache of whether one model accepts image input. */
const visionCache = new Map();

/** Whether one exact model route can take images. */
async function modelSeesImages(ctx, member) {
  const key = `${member.provider}/${member.model}`;
  if (visionCache.has(key)) return visionCache.get(key);
  let answer = false;
  try {
    const info = await ctx.llm.resolveModelInfo(member.provider, member.model);
    const modalities = Array.isArray(info?.inputModalities) ? info.inputModalities : [];
    // An empty list means the adapter did not declare a restriction, which is
    // the common case for text models; only an explicit `image` allows pictures.
    answer = modalities.includes('image');
  } catch {
    answer = false;
  }
  visionCache.set(key, answer);
  return answer;
}

/**
 * Stream one reply through the profile's providers.
 * @returns The reply text plus any reasoning the model exposed.
 */
async function replyOnce(ctx, group, member, signal, options) {
  let text = '';
  let reasoning = '';
  let failure;
  let cut = false;
  // One id per member turn, so the interface can gather every tool call that
  // belonged to this answer into a single workflow block.
  const turnId = options?.turnId ?? nextId('t');
  // Continuing an answer: replay the part already said and ask for the rest.
  const continuing = typeof options?.continueFrom === 'string' && options.continueFrom.length > 0;
  const live = {
    memberId: member.id,
    name: member.name,
    model: member.model,
    text: continuing ? options.continueFrom : '',
    reasoning: continuing ? options.reasoning ?? '' : '',
    phase: continuing ? 'writing' : 'thinking',
    startedAt: Date.now(),
  };
  group.live = live;
  const publish = (chunk) => {
    live.text = continuing ? `${options.continueFrom}${text}` : text;
    live.reasoning = continuing ? `${options.reasoning ?? ''}${reasoning}` : reasoning;
    if (typeof chunk === 'string') live.phase = chunk;
  };
  // Resolved before the prompt is built: the prompt has to know whether this
  // member can actually see the picture before it says anything about it.
  const seesImages = await modelSeesImages(ctx, member);
  group.turnSeesImages = seesImages;
  const prompt = continuing
    ? [
        promptFor(group, member),
        '',
        '你上一条回复被长度上限截断了。这是你已经写出来的部分：',
        options.continueFrom,
        '',
        '只输出接下来的内容，从断掉的地方直接续写，不要重复已写过的部分，也不要加任何说明。',
      ].join('\n')
    : options?.retryTool === true
      ? [
          promptFor(group, member),
          '',
          '你上一条的工具请求写到一半就断了（JSON 没写完），所以没有执行。',
          '很可能是你把整份文件塞进了 content，长度超了。这次换个做法：先用 write 写一个骨架或前一小段，再用 edit 分几次补，别一次写完整个文件。',
        ].join('\n')
      : options?.nudge === true
      ? [
          promptFor(group, member),
          '',
          '你上一条只是在说要去看/查/核对，但没有真的调用工具，所以什么都没发生。',
          '如果确实需要，现在就按格式发一次工具请求；不需要就直说结论。',
        ].join('\n')
      : options?.toolResult === undefined
      ? promptFor(group, member)
      : [
          promptFor(group, member),
          '',
          `（你自己发起了工具 ${options.toolResult.name}，房间里已经替你跑完了。参数：${JSON.stringify(options.toolResult.args)}）`,
          '工具结果：',
          String(options.toolResult.text).slice(0, TOOL_RESULT_LIMIT),
          '',
          options.priorText.length > 0 ? `你刚才只说了「${options.priorText}」。` : '',
          '现在请基于上面这个真实结果给出你的回答。直接说你查到了什么、怎么判断，别再重复“我去搜一下”这类话，也别提工具。',
        ].filter((line) => line.length > 0).join('\n');
  const stream = ctx.llm.stream({
    provider: member.provider,
    model: member.model,
    system: systemFor(group, member, seesImages),
    messages: [{ role: 'user', content: turnContent(group, prompt, group.turnImages, seesImages) }],
    // A code answer needs room to finish: 800 tokens cut a component in half.
    maxTokens: REPLY_MAX_TOKENS,
    signal,
  });
  try {
    for await (const chunk of stream) {
      if (chunk.type === 'text-delta') {
        text += chunk.text;
        publish('writing');
      } else if (chunk.type === 'reasoning-delta') {
        reasoning += chunk.text;
        publish('thinking');
      } else if (chunk.type === 'block-start' && chunk.blockType === 'tool-call') {
        publish('tool');
      } else if (chunk.type === 'finish') {
        if (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted') failure = chunk.reason.failure;
        else if (chunk.reason.kind === 'max-tokens') cut = true;
      }
    }
  } finally {
    group.live = undefined;
  }
  if (failure !== undefined) {
    throw new Error(`${member.name} 没有回答（${failure.code}）：${failure.message}`);
  }
  const trimmed = text.trim();
  if (trimmed.length === 0) throw new Error(`${member.name} 返回了空回复。`);
  if (continuing) return { text: trimmed, reasoning: reasoning.trim(), truncated: cut };
  // One reply may carry one tool request. It runs here, so the result is part of
  // the shared transcript before anyone else speaks.
  const call = parseToolCall(trimmed);
  if (call !== undefined) {
    group.live = {
      ...live,
      phase: 'tool',
      toolName: call.name,
      toolArgs: JSON.stringify(call.args).slice(0, 200),
      toolStartedAt: Date.now(),
    };
    const result = await runToolCall(ctx, call, group, signal);
    group.live = undefined;
    group.messages.push({
      id: nextId('m'),
      role: 'tool',
      memberId: member.id,
      name: `${member.name} → ${call.name}`,
      model: member.model,
      tool: call.name,
      args: JSON.stringify(call.args),
      text: `参数：${JSON.stringify(call.args)}\n${result.text.slice(0, TOOL_RESULT_LIMIT)}`,
      path: result.path,
      // Every call of one answer shares a turn id so the room can show them as
      // one workflow instead of a wall of separate blocks.
      turnId,
      at: Date.now(),
      secret: false,
      skipped: false,
    });
    saveGroups();
    const said = call.text.trim();
    // The member spoke *before* it knew the result, so its text is only a
    // preamble ("I'll search for it"). The caller feeds the result back and asks
    // for a real answer; this return value is the fallback when that fails.
    return {
      text: said,
      reasoning: reasoning.trim(),
      truncated: cut,
      turnId,
      toolResult: { name: call.name, args: call.args, text: result.text, priorText: said },
    };
  }
  // A half-written tool request must never reach the bubble: the raw marker and
  // its JSON used to be posted as the member's own words.
  const readable = brokenToolCall(trimmed) ? stripToolCall(trimmed) : trimmed;
  return {
    text: readable,
    reasoning: reasoning.trim(),
    truncated: cut,
    turnId,
    // A cut-off request is retried once instead of silently dropped.
    retryTool: brokenToolCall(trimmed),
  };
}

/** One call under its own timeout, joined to the group's cancellation. */
async function replyWithLimits(ctx, group, member, outer) {
  return runTurn(ctx, group, member, outer, false);
}

/**
 * One member turn: tool rounds, continuation, and a single "you promised to look
 * something up but never did" nudge.
 *
 * @param alreadyNudged - whether this turn already spent its nudge.
 */
async function runTurn(ctx, group, member, outer, alreadyNudged) {
  let answer = await attemptReply(ctx, group, member, outer);
  // A tool request cut off mid-JSON is retried once with a shorter payload: the
  // model tried to inline a whole file and ran out of room.
  if (answer.retryTool === true && !outer.aborted) {
    const retried = await attemptReply(ctx, group, member, outer, { retryTool: true });
    answer = {
      text: answer.text.length > 0 ? answer.text : retried.text,
      reasoning: `${answer.reasoning}${retried.reasoning}`,
      truncated: retried.truncated,
      toolResult: retried.toolResult,
      retryTool: retried.retryTool,
    };
  }
  // Working like an agent: a member may take several tool rounds in one turn —
  // look, edit, look again — until it stops asking for tools. The cap keeps one
  // member from monopolising the room.
  for (let round = 0; round < AGENT_ROUNDS; round += 1) {
    if (answer.toolResult === undefined || outer.aborted) break;
    const followed = await attemptReply(ctx, group, member, outer, {
      toolResult: answer.toolResult,
      priorText: answer.text,
    });
    answer = {
      // Only the last round is shown: the earlier ones were working notes
      // ("let me look"), not something the room needs to read.
      text: followed.text,
      reasoning: `${answer.reasoning}${followed.reasoning}`,
      truncated: followed.truncated,
      toolResult: followed.toolResult,
      preambles: [...(answer.preambles ?? []), answer.text].filter((line) => line.length > 0),
      steps: [...(answer.steps ?? []), answer.toolResult.name].filter(Boolean),
    };
  }
  // A reply that hit the token ceiling is finished off instead of being posted
  // as a half sentence: the room keeps one coherent message.
  for (let pass = 0; pass < CONTINUATIONS && answer.truncated; pass += 1) {
    if (outer.aborted) break;
    const more = await attemptReply(ctx, group, member, outer, {
      continueFrom: answer.text,
      reasoning: answer.reasoning,
    });
    answer = {
      text: `${answer.text}${more.text}`,
      reasoning: `${answer.reasoning}${more.reasoning}`,
      truncated: more.truncated,
      steps: answer.steps,
    };
  }
  // A member that announces work but never asks for a tool ends its turn with a
  // promise ("I'll check the date"). Nudge it once to actually make the call.
  if (!alreadyNudged && answer.toolResult === undefined && !outer.aborted && promisesWork(answer.text)) {
    const nudged = await attemptReply(ctx, group, member, outer, { nudge: true });
    if (nudged.toolResult !== undefined) {
      return runTurn(ctx, group, member, outer, true);
    }
    answer = {
      ...answer,
      text: `${answer.text}\n\n${nudged.text}`.trim(),
      reasoning: `${answer.reasoning}${nudged.reasoning}`,
      truncated: nudged.truncated,
    };
  }
  // A member that spent every round on tools has no final sentence; the room
  // still needs one line, so fall back to its last working note.
  if (answer.text.trim().length === 0) {
    const notes = answer.preambles ?? [];
    return { ...answer, text: notes.length > 0 ? notes[notes.length - 1] : '（做完了，没别的要说）' };
  }
  return answer;
}

/** Whether a reply only promises to look something up. */
function promisesWork(text) {
  if (typeof text !== 'string') return false;
  const tail = text.slice(-160);
  return /(我再?|让我|我去|我先)(查|搜|看|核|确认|找|读|打开|试)/.test(tail)
    || /(查一下|搜一下|核对一下|确认一下|看一下|读一下)/.test(tail);
}

/** One provider call under its own timeout, joined to the group's cancellation. */
async function attemptReply(ctx, group, member, outer, options) {
  const controller = new AbortController();
  const onOuter = () => controller.abort();
  outer.addEventListener('abort', onOuter, { once: true });
  const timer = setTimeout(() => controller.abort(), CALL_TIMEOUT_MS);
  try {
    return await replyOnce(ctx, group, member, controller.signal, options);
  } finally {
    clearTimeout(timer);
    outer.removeEventListener('abort', onOuter);
  }
}

/** Mentioned member ids in one reply. */
function mentionsOf(group, text) {
  const found = [];
  for (const member of group.members) {
    if (!text.includes(`@${member.name}`)) continue;
    if (found.includes(member.id)) continue;
    found.push(member.id);
  }
  return found;
}

/** Append one public announcement to the transcript. */
function announce(group, text) {
  group.messages.push({
    id: nextId('m'),
    role: 'system',
    memberId: null,
    name: '主持人',
    model: null,
    text,
    at: Date.now(),
  });
}

/** Append one private note only its owner reads. */
function note(group, memberId, text) {
  const game = group.game;
  if (game === undefined) return;
  game.notes = game.notes ?? {};
  game.notes[memberId] = [...(game.notes[memberId] ?? []), text];
}

/** The private action each member actually submitted, keyed by member id. */
function pendingOf(group) {
  group.game.pending = group.game.pending ?? {};
  return group.game.pending;
}

/** Drop actions that point at nothing resolvable, and say so publicly. */
function discardLostActions(group, members) {
  const pending = pendingOf(group);
  for (const member of members) {
    if (pending[member.id] !== undefined) continue;
    if (group.game.kind === 'werewolf' && group.game.phase === 'night') {
      const role = group.game.secrets[member.id]?.role;
      if (role !== '狼人' && role !== '预言家') continue;
    }
    announce(group, `${member.name} 的动作没有指向任何在场上的人，本次作废。`);
  }
}

/** Record one member's utterance and its private action. */
function record(group, member, reply, action) {
  const mentions = mentionsOf(group, reply.text);
  // A night action is a private move, so the room stores it for display but the
  // model-facing transcript leaves it out: otherwise the kill is public.
  const secret = action !== undefined && group.game?.phase === 'night';
  // A pass is kept so the room shows who stayed quiet, but it never enters the
  // model-facing transcript and never counts as speech.
  const skipped = action === undefined && isPass(reply.text);
  group.messages.push({
    id: nextId('m'),
    role: 'member',
    memberId: member.id,
    name: member.name,
    model: member.model,
    text: skipped ? '（跳过）' : reply.text,
    reasoning: reply.reasoning.length > 0 ? reply.reasoning : undefined,
    mentions,
    secret,
    skipped,
    // Ties this answer to the tool calls made while producing it.
    turnId: reply.turnId,
    at: Date.now(),
  });
  if (action !== undefined) {
    const target = resolveTarget(group, action.value);
    group.game.pending = group.game.pending ?? {};
    if (target === undefined) {
      // Keep the failure visible: a silent drop looked like "the kill did not
      // happen" with no explanation anywhere.
      group.game.pending[member.id] = { action: action.kind, targetId: null, raw: action.value ?? '' };
    } else if (action.kind === 'wolf' && (target.id === member.id || group.game.secrets[target.id]?.role === '狼人')) {
      // A wolf cannot kill itself or a packmate: record the attempt, let the
      // resolver explain why the night stayed quiet.
      group.game.pending[member.id] = { action: action.kind, targetId: null, raw: `${target.name}（自己人）` };
    } else {
      group.game.pending[member.id] = { action: action.kind, targetId: target.id };
    }
  }
}

/**
 * Deal a fresh game to one group.
 *
 * Roles and words never enter the transcript; they live only in `game.secrets`,
 * which the room shows to the person running it.
 */
function deal(gameKind, group, memberIds) {
  const seats = memberIds.length;
  if (gameKind === 'undercover') {
    const pair = UNDERCOVER_PAIRS[pickIndex(UNDERCOVER_PAIRS.length)];
    const undercoverIndex = pickIndex(seats);
    const secrets = {};
    memberIds.forEach((id, index) => {
      secrets[id] = {
        role: index === undercoverIndex ? 'undercover' : 'civilian',
        word: index === undercoverIndex ? pair[1] : pair[0],
      };
    });
    return { kind: 'undercover', day: 1, phase: 'day', secrets, alive: allTrue(memberIds), votes: {}, pending: {}, notes: {}, pair, winner: null };
  }
  if (gameKind === 'werewolf') {
    // Seats decide the deck: small tables get one wolf, big tables get two, and
    // every table from four seats up carries a seer and a hunter.
    const decks = {
      2: ['狼人', '村民'],
      3: ['狼人', '预言家', '村民'],
      4: ['狼人', '预言家', '猎人', '村民'],
      5: ['狼人', '预言家', '猎人', '村民', '村民'],
      6: ['狼人', '狼人', '预言家', '猎人', '村民', '村民'],
    };
    const deck = decks[Math.min(6, Math.max(2, seats))] ?? decks[6];
    const roles = shuffled(deck).slice(0, seats);
    while (roles.length < seats) roles.push('村民');
    const secrets = {};
    memberIds.forEach((id, index) => { secrets[id] = { role: roles[index] }; });
    return { kind: 'werewolf', day: 1, phase: 'day', secrets, alive: allTrue(memberIds), votes: {}, pending: {}, notes: {}, winner: null, hunterId: null };
  }
  // Word games: no hidden identities, just a shared creative task.
  return { kind: gameKind, day: 1, phase: 'day', secrets: {}, alive: allTrue(memberIds), votes: {}, pending: {}, notes: {}, winner: null };
}

/** An alive map with every seat alive. */
function allTrue(ids) {
  const map = {};
  for (const id of ids) map[id] = true;
  return map;
}

/** Living members of the game. */
function living(group) {
  return group.members.filter((member) => group.game.alive[member.id] !== false);
}

/**
 * Tally the day's votes and eliminate the most voted member.
 *
 * The announcement lists the whole ballot, not just the winner: an earlier
 * version printed only the count, so a mis-resolved name looked like the room
 * had voted for someone else with no way to check it.
 */
function resolveVote(group) {
  const seats = living(group);
  const tally = new Map();
  const ballot = [];
  const abstained = [];
  for (const member of seats) {
    const pending = group.game.pending?.[member.id];
    if (pending === undefined || pending.targetId === null || pending.targetId === undefined) {
      abstained.push(member.name);
      continue;
    }
    const target = group.members.find((candidate) => candidate.id === pending.targetId);
    if (target === undefined) {
      abstained.push(member.name);
      continue;
    }
    tally.set(target.id, (tally.get(target.id) ?? 0) + 1);
    ballot.push(`${member.name}→${target.name}`);
  }
  let top;
  let topCount = 0;
  for (const [id, count] of tally) {
    if (count > topCount) { top = id; topCount = count; }
  }
  group.game.pending = {};
  group.game.votes = {};
  if (ballot.length > 0) announce(group, `票型：${ballot.join('、')}。`);
  if (abstained.length > 0) announce(group, `没有投出有效票：${abstained.join('、')}。`);
  if (top === undefined) {
    announce(group, `第 ${String(group.game.day)} 天没有有效票，本轮无人出局。`);
    return;
  }
  const player = group.members.find((member) => member.id === top);
  if (player === undefined) return;
  if (group.game.kind === 'undercover') {
    // 谁是卧底 ends when the vote lands on the undercover: the civilians win.
    const role = group.game.secrets[top]?.role;
    announce(group, `第 ${String(group.game.day)} 天投票最多的是 ${player.name}（${String(topCount)} 票）。`);
    if (role === 'undercover') {
      announce(group, `${player.name} 是卧底，平民阵营获胜。卧底拿到的词是「${String(group.game.pair?.[1] ?? '?')}」。`);
      group.game.winner = 'civilians';
    } else {
      announce(group, `${player.name} 不是卧底。卧底还藏在场上。`);
    }
    return;
  }
  group.game.alive[top] = false;
  announce(group, `第 ${String(group.game.day)} 天投票结果：${player.name} 被放逐（${String(topCount)} 票）。`);
  if (group.game.kind === 'werewolf') {
    const secret = group.game.secrets[top]?.role;
    if (typeof secret === 'string') announce(group, `${player.name} 的身份是：${secret}。`);
    // A hunter may fire one shot on the way out; the shot is taken in the next
    // night phase, which is why the role remembers who holds it.
    if (secret === '猎人') group.game.hunterId = top;
  }
}

/** Resolve one werewolf night: wolves kill, the seer learns. */
function resolveNight(group) {
  const pending = group.game.pending ?? {};
  const wolves = living(group).filter((member) => group.game.secrets[member.id]?.role === '狼人');
  const killVotes = new Map();
  const unresolved = [];
  for (const wolf of wolves) {
    const action = pending[wolf.id];
    if (action?.action !== 'wolf') continue;
    // An aim that never resolved to a living player is only told to that wolf:
    // announcing "X's knife missed" would name a wolf in public.
    if (action.targetId === null || action.targetId === undefined) {
      note(group, wolf.id, `你这一刀没有指向任何活人（「${String(action.raw ?? '')}」），夜里没有生效。`);
      continue;
    }
    // A wolf aiming at a teammate (or itself) is ignored: the pact does not
    // kill its own, and a self-aim cannot resolve.
    if (action.targetId === wolf.id || group.game.secrets[action.targetId]?.role === '狼人') {
      // Never announced: saying "this wolf aimed at a packmate" in public would
      // hand everyone that wolf's identity. Only the wolf is told, privately.
      note(group, wolf.id, `你这一刀指向了自己人，被狼群拦下了，夜里没有生效。`);
      continue;
    }
    killVotes.set(action.targetId, (killVotes.get(action.targetId) ?? 0) + 1);
  }
  const seer = living(group).find((member) => group.game.secrets[member.id]?.role === '预言家');
  const check = seer === undefined ? undefined : pending[seer.id];
  if (seer !== undefined && check?.action === 'check' && check.targetId !== null && check.targetId !== undefined) {
    const target = group.members.find((member) => member.id === check.targetId);
    const role = group.game.secrets[check.targetId]?.role ?? '村民';
    note(group, seer.id, `你查验了 ${target.name}，它的身份是「${role}」。`);
  }
  let victim;
  let count = 0;
  for (const [id, value] of killVotes) {
    if (value > count) { victim = id; count = value; }
  }
  group.game.pending = {};
  if (victim === undefined) {
    announce(group, `第 ${String(group.game.day)} 夜很平静，没有人被刀。`);
    return;
  }
  group.game.alive[victim] = false;
  const out = group.members.find((member) => member.id === victim);
  const voters = [...killVotes.entries()].filter(([, value]) => value > 0).length;
  announce(
    group,
    `第 ${String(group.game.day)} 夜，${out.name} 被狼人杀害了（${String(voters)} 名狼人参与刀人，共 ${String(count)} 票）。`,
  );
  if (group.game.secrets[victim]?.role === '猎人') group.game.hunterId = victim;
}

/**
 * Resolve the hunter's parting shot.
 *
 * The hunter picks one target when it dies — by vote or by night kill — and that
 * target leaves with it. The shot is only taken once, and only while the hunter
 * is actually dead.
 *
 * @param group - the group whose game is running.
 * @param shot - the action recorded for the hunter, if any.
 */
function resolveHunter(group, shot) {
  const game = group.game;
  if (game?.kind !== 'werewolf' || game.hunterId === null || game.hunterId === undefined) return;
  const hunter = group.members.find((member) => member.id === game.hunterId);
  game.hunterId = null;
  if (hunter === undefined) return;
  const target = shot === undefined ? undefined : resolveTarget(group, shot.value);
  if (target === undefined || game.alive[target.id] === false) {
    announce(group, `${hunter.name}（猎人）出局了，但没有来得及开枪。`);
    return;
  }
  game.alive[target.id] = false;
  announce(group, `${hunter.name}（猎人）出局时开枪带走了 ${target.name}。`);
}
/** Whether one side has won. */
function winnerOf(group) {
  if (group.game.kind === 'undercover') {
    return group.game.winner === 'civilians' ? 'civilians' : null;
  }
  if (group.game.kind !== 'werewolf') return null;
  const seats = living(group);
  const wolves = seats.filter((member) => group.game.secrets[member.id]?.role === '狼人');
  const others = seats.filter((member) => group.game.secrets[member.id]?.role !== '狼人');
  if (wolves.length === 0) return 'villagers';
  if (wolves.length >= others.length) return 'wolves';
  return null;
}

/**
 * Run the game forward: day discussion, then debate, resolution, and the next
 * night, until a side wins or the budget for one press runs out.
 */
async function advanceGame(ctx, group, signal) {
  const game = group.game;
  for (let cycle = 0; cycle < MAX_CYCLES; cycle += 1) {
    if (signal.aborted) return;
    if (game.kind === 'werewolf' && game.phase === 'night') {
      // A hunter that died before this night takes its parting shot first: the
      // hunter is already dead, so it is asked separately from the living.
      if (game.hunterId !== null && game.hunterId !== undefined) {
        const hunter = group.members.find((member) => member.id === game.hunterId);
        if (hunter !== undefined) {
          game.speaking = hunter.id;
          const reply = await replyWithLimits(ctx, group, hunter, signal);
          record(group, hunter, { text: reply.text, reasoning: reply.reasoning });
          resolveHunter(group, { value: actionTarget('shoot', reply.text) ?? '' });
        }
      }
      for (const member of living(group)) {
        if (signal.aborted) return;
        game.speaking = member.id;
        const secret = game.secrets[member.id]?.role;
        if (secret !== '狼人' && secret !== '预言家') continue;
        const reply = await replyWithLimits(ctx, group, member, signal);
        const kind = secret === '狼人' ? 'wolf' : 'check';
        record(group, member, { text: reply.text, reasoning: reply.reasoning }, { kind, value: actionTarget(kind, reply.text) ?? '' });
      }
      game.speaking = null;
      // Role actions are private: the room keeps them, the transcript does not.
      for (const member of living(group)) {
        const role = game.secrets[member.id]?.role;
        if (role !== '狼人' && role !== '预言家') continue;
        const action = group.game.pending?.[member.id];
        if (action === undefined) continue;
        const target = action.targetId === null || action.targetId === undefined
          ? '（没有指向任何人）'
          : group.members.find((candidate) => candidate.id === action.targetId)?.name ?? '?';
        note(group, member.id, `${String(game.day)} 夜你${role === '狼人' ? '刀了' : '查验了'} ${target}`);
      }
      resolveNight(group);
      // A hunter killed tonight fires immediately, before the day begins.
      if (game.hunterId !== null && game.hunterId !== undefined) {
        const hunter = group.members.find((member) => member.id === game.hunterId);
        if (hunter !== undefined) {
          game.speaking = hunter.id;
          const reply = await replyWithLimits(ctx, group, hunter, signal);
          record(group, hunter, { text: reply.text, reasoning: reply.reasoning });
          resolveHunter(group, { value: actionTarget('shoot', reply.text) ?? '' });
        }
      }
      game.phase = 'day';
      game.day += 1;
      const outcome = winnerOf(group);
      if (outcome !== null) {
        game.phase = 'over';
        game.winner = outcome;
        announce(group, outcome === 'wolves' ? '狼人阵营获胜。' : '村民阵营获胜。');
        return;
      }
      continue;
    }
    if (game.phase === 'day') {
      const wordGame = game.kind === 'wordchain' || game.kind === 'story';
      announce(group, wordGame ? `第 ${String(game.day)} 轮，接着来。` : `第 ${String(game.day)} 天开始，请依次发言。`);
      for (const member of living(group)) {
        if (signal.aborted) return;
        game.speaking = member.id;
        const reply = await replyWithLimits(ctx, group, member, signal);
        record(group, member, reply);
      }
      // Games stay strictly turn-based: one statement per seat per day, in
      // order. Letting a mention pull someone else in mid-round turned the day
      // into a free-for-all where the same person spoke three times.
      game.speaking = null;
      // Word games are cooperative: they loop the shared turn and never vote.
      if (wordGame) {
        game.day += 1;
        continue;
      }
      game.phase = 'vote';
      continue;
    }
    if (game.phase === 'vote') {
      announce(group, `进入投票，请依次投出你怀疑的人。`);
      for (const member of living(group)) {
        if (signal.aborted) return;
        game.speaking = member.id;
        const reply = await replyWithLimits(ctx, group, member, signal);
        record(group, member, reply, { kind: 'vote', value: actionTarget('vote', reply.text) ?? '' });
      }
      game.speaking = null;
      resolveVote(group);
      // A hunter voted out takes its shot immediately, before the outcome is
      // judged: the shot can change the balance.
      if (game.kind === 'werewolf' && game.hunterId !== null && game.hunterId !== undefined) {
        const hunter = group.members.find((member) => member.id === game.hunterId);
        if (hunter !== undefined) {
          game.speaking = hunter.id;
          const reply = await replyWithLimits(ctx, group, hunter, signal);
          record(group, hunter, { text: reply.text, reasoning: reply.reasoning });
          resolveHunter(group, { value: actionTarget('shoot', reply.text) ?? '' });
          game.speaking = null;
        }
      }
      const outcome = winnerOf(group);
      if (outcome !== null) {
        game.phase = 'over';
        game.winner = outcome;
        if (game.kind !== 'undercover') {
          announce(group, outcome === 'wolves' ? '狼人阵营获胜。' : '村民阵营获胜。');
        }
        return;
      }
      if (game.kind === 'undercover') {
        const round = String(game.day);
        game.phase = 'day';
        game.day += 1;
        announce(group, `第 ${round} 天结束，进入第 ${String(game.day)} 天。`);
        continue;
      }
      if (game.kind === 'werewolf') {
        game.phase = 'night';
        continue;
      }
      announce(group, `第 ${String(game.day)} 轮结束。`);
      game.phase = 'day';
      game.day += 1;
      continue;
    }
    return;
  }
}

/**
 * Let the models one speaker @-ed answer right away.
 *
 * This is what makes "the last person in the round still gets to ask someone"
 * work: their mention is not left hanging until the next round.
 *
 * @param ctx - plugin context.
 * @param group - the room.
 * @param signal - abort signal.
 * @param text - the reply whose mentions should be answered.
 * @param depth - remaining hops, so mentions cannot ping-pong forever.
 */
async function answerMentions(ctx, group, signal, text, depth) {
  if (depth <= 0) return;
  const ids = mentionsOf(group, text);
  for (const id of ids) {
    if (signal.aborted) return;
    const member = group.members.find((candidate) => candidate.id === id);
    if (member === undefined) continue;
    // The dead do not speak during a game; in free chat a muted member keeps
    // quiet even when named. A game still needs everyone to act, so mute only
    // applies to ordinary conversation.
    if (group.game !== undefined && group.game.alive[member.id] === false) continue;
    if (group.game === undefined && member.muted === true) continue;
    group.speaking = member.id;
    const reply = await replyWithLimits(ctx, group, member, signal);
    record(group, member, reply);
    await answerMentions(ctx, group, signal, reply.text, depth - 1);
  }
}

/**
 * Run one chat pass over every member, appending each reply in turn.
 *
 * @returns How many members actually said something (a pass does not count).
 */
async function advanceChat(ctx, group, signal) {
  group.round += 1;
  // Pictures belong to the turn the user started, not to whichever message
  // happens to be last once members begin speaking.
  const lastUser = [...group.messages].reverse().find((message) => message.role === 'user');
  group.turnImages = Array.isArray(lastUser?.images) ? lastUser.images : [];
  // A user @mention decides who speaks *first*, not who is allowed to speak:
  // everyone still gets the turn and may pass. The named model simply leads.
  const focused = Array.isArray(group.focus) ? group.focus.filter((id) => group.members.some((m) => m.id === id)) : [];
  group.focus = [];
  const order = [
    ...focused,
    ...group.members.map((member) => member.id).filter((id) => !focused.includes(id)),
  ];
  let spoke = 0;
  let lastText = '';
  let lastMember = null;
  // A model that answers and @s someone else moves that model up the queue so
  // the reply lands right after the question instead of at the end of the room.
  for (let index = 0; index < order.length; index += 1) {
    if (signal.aborted) return spoke;
    const member = group.members.find((candidate) => candidate.id === order[index]);
    if (member === undefined) continue;
    // A muted member stays in the room and keeps reading, but takes no turn.
    if (member.muted === true) continue;
    group.speaking = member.id;
    const reply = await replyWithLimits(ctx, group, member, signal);
    record(group, member, reply);
    if (!isPass(reply.text)) spoke += 1;
    lastText = reply.text;
    lastMember = member;
    const later = mentionsOf(group, reply.text).filter((id) => {
      const at = order.indexOf(id);
      return at > index + 1;
    });
    for (const id of later) {
      order.splice(order.indexOf(id), 1);
      order.splice(index + 1, 0, id);
    }
  }
  // Anyone named who already had their turn still gets to answer now.
  if (lastMember !== null) {
    group.speaking = null;
    await answerMentions(ctx, group, signal, lastText, 2);
  }
  return spoke;
}

/**
 * Drive one group until it settles. Detached from the HTTP request: the route
 * answers immediately and the room polls the transcript.
 */
async function advance(ctx, group) {
  group.status = 'running';
  group.error = undefined;
  group.controller = new AbortController();
  const signal = group.controller.signal;
  try {
    if (group.game !== undefined && group.game.phase !== 'over') {
      if (group.auto === true && group.game.kind === 'werewolf') {
        // Auto mode plays the whole match: keep running day/night cycles until
        // a side wins, the user stops it, or the safety cap is reached.
        for (let pass = 0; pass < AUTO_MAX_CYCLES; pass += 1) {
          if (signal.aborted) break;
          if (group.game.phase === 'over') break;
          await advanceGame(ctx, group, signal);
        }
        if (group.game.phase !== 'over' && !signal.aborted) {
          announce(group, `自动进行到第 ${String(group.game.day)} 天还没分出胜负，先停在这里，可以点「继续」再推进。`);
        }
      } else {
        await advanceGame(ctx, group, signal);
      }
    } else {
      // A conversation is not one lap around the table: keep the back-and-forth
      // going while people still have something to say, and stop as soon as a
      // round goes quiet (everyone passed) or the per-press budget runs out.
      for (let pass = 0; pass < CHAT_MAX_ROUNDS; pass += 1) {
        if (signal.aborted) break;
        const spoke = await advanceChat(ctx, group, signal);
        if (signal.aborted) break;
        // Nobody had anything to add — the room settled by itself.
        if (spoke === 0) break;
        // One speaker out of many is usually just an answer, not a new round.
        if (spoke * 2 < group.members.length) break;
      }
    }
    group.status = 'idle';
  } catch (error) {
    if (signal.aborted) {
      group.status = 'idle';
      group.error = undefined;
    } else {
      group.status = 'error';
      group.error = String(error?.message ?? error);
    }
  } finally {
    group.speaking = null;
    group.controller = undefined;
    saveGroups();
  }
}

/** The browser-facing projection of one group. */
function groupPayload(group) {
  const game = group.game;
  return {
    id: group.id,
    title: group.title,
    brief: group.brief,
    createdAt: group.createdAt,
    round: group.round,
    kind: group.kind ?? 'chat',
    status: group.status,
    /** Where members may read and write files for this room. */
    workdir: group.workdir ?? workdirOf(group.id),
    error: group.error ?? null,
    speakingId: group.speaking ?? null,
    // Live progress of the member currently being called: what it has produced
    // so far and what it is doing, so the room never looks frozen.
    live: group.live === undefined
      ? null
      : {
          memberId: group.live.memberId,
          name: group.live.name,
          model: group.live.model,
          text: group.live.text,
          reasoning: group.live.reasoning,
          phase: group.live.phase,
          toolName: group.live.toolName ?? null,
          toolArgs: group.live.toolArgs ?? null,
          startedAt: group.live.startedAt,
        },
    allowRebuttal: group.allowRebuttal !== false,
    auto: group.auto === true,
    members: group.members.map((member) => ({
      id: member.id,
      name: member.name,
      provider: member.provider,
      model: member.model,
      /** A muted member keeps reading but takes no turn in free chat. */
      muted: member.muted === true,
      alive: game === undefined ? true : game.alive[member.id] !== false,
      // The person running the room is the game master: it sees the deal.
      role: game === undefined ? null : game.secrets[member.id]?.role ?? null,
      word: game === undefined ? null : game.secrets[member.id]?.word ?? null,
      notes: game === undefined ? [] : game.notes?.[member.id] ?? [],
    })),
    game: game === undefined
      ? null
      : {
          kind: game.kind,
          day: game.day,
          phase: game.phase,
          winner: game.winner ?? null,
          pair: game.pair === undefined ? null : { civilian: game.pair[0], undercover: game.pair[1] },
        },
    messages: group.messages.map((message) => ({
      id: message.id,
      role: message.role,
      memberId: message.memberId ?? null,
      name: message.name,
      model: message.model ?? null,
      text: message.text,
      reasoning: message.reasoning ?? null,
      mentions: Array.isArray(message.mentions) ? message.mentions : [],
      secret: message.secret === true,
      skipped: message.skipped === true,
      /** The absolute file a tool touched, so the room can offer a way to open it. */
      path: typeof message.path === 'string' ? message.path : null,
      /** For a tool call: which tool ran, and which answer it belonged to. */
      tool: typeof message.tool === 'string' ? message.tool : null,
      args: typeof message.args === 'string' ? message.args : null,
      turnId: typeof message.turnId === 'string' ? message.turnId : null,
      /** Stored images this message carries, shown inline in the room. */
      images: Array.isArray(message.images)
        ? message.images.map((image) => ({
            attachmentId: image.attachmentId,
            mediaType: image.mediaType,
            width: image.width,
            height: image.height,
            name: image.name ?? null,
          }))
        : [],
      at: message.at,
    })),
  };
}

/** Resolve the model routes the profile actually serves. */
async function catalog(ctx) {
  const providers = ctx.llm.listProviders();
  const result = [];
  for (const provider of providers) {
    let models = [];
    try {
      models = await ctx.llm.listModels(provider.id);
    } catch {
      models = [];
    }
    if (models.length === 0) continue;
    result.push({
      id: provider.id,
      name: provider.name,
      models: models.map((model) => ({ id: model.id, name: model.name })),
    });
  }
  return result;
}

/** Validate a requested member list against the live catalog. */
async function admitMembers(ctx, requested) {
  if (!Array.isArray(requested) || requested.length < 2) throw new Error('一个群至少需要两个模型。');
  if (requested.length > MAX_MEMBERS) throw new Error(`一个群最多 ${String(MAX_MEMBERS)} 个模型。`);
  const available = await catalog(ctx);
  const admitted = [];
  for (const entry of requested) {
    const provider = available.find((candidate) => candidate.id === entry?.provider);
    if (provider === undefined) throw new Error(`provider “${String(entry?.provider)}” 当前没有可用模型。`);
    const model = provider.models.find((candidate) => candidate.id === entry?.model);
    if (model === undefined) throw new Error(`模型 “${String(entry?.model)}” 不在 ${provider.name} 的可用列表里。`);
    if (admitted.some((candidate) => candidate.provider === provider.id && candidate.model === model.id)) {
      throw new Error(`模型 “${model.name}” 已经在这个群里了。`);
    }
    admitted.push({ provider: provider.id, model: model.id, displayName: model.name });
  }
  return admitted;
}

/** The games this build can run. */
const GAME_KINDS = ['undercover', 'werewolf', 'wordchain', 'story'];

/** Display name of each game, for the opening announcement. */
const GAME_NAMES = {
  undercover: '谁是卧底',
  werewolf: '狼人杀',
  wordchain: '词语接龙',
  story: '接龙故事',
};

/** Open the game's first phase: werewolf starts at night, others at day. */
function openGame(group, kind) {
  group.kind = kind;
  group.game = deal(kind, group, group.members.map((member) => member.id));
  if (kind === 'werewolf') group.game.phase = 'night';
  const intro =
    kind === 'undercover'
      ? '牌发好了：每人一个相近的词，有一张不一样。描述自己那张，别把词说出口，然后投票抓卧底。'
      : kind === 'werewolf'
        ? '身份已经悄悄发到每个人手里。天黑请闭眼。'
        : kind === 'wordchain'
          ? '我起个头：从「春天」开始，每人接一个词，接着往下走。'
          : '我先开个头：夜里，车站的灯忽明忽暗——接着往下写。';
  announce(group, `【${GAME_NAMES[kind] ?? '开始玩'}】${intro}`);
}

/**
 * Register the group route.
 * @param ctx - plugin context carrying `llm` and `connection`.
 */
function apply(ctx) {
  migrateLegacyData();
  loadGroups();

  ctx.effect(
    () => () => {
      for (const group of groups.values()) group.controller?.abort();
    },
    'model-group-chat: teardown',
  );

  ctx.effect(
    () =>
      ctx.connection.fetch.register({
        path: ROUTE_PATH,
        methods: ['GET', 'HEAD', 'POST'],
        requestBody: 'buffered',
        fetch: async (request) => {
          const now = Date.now();

          if (request.method === 'GET' || request.method === 'HEAD') {
            // One stored image, streamed back so the room can show it.
            const url = new URL(request.url, 'http://localhost');
            const wanted = url.searchParams.get('image');
            if (wanted !== null && wanted.length > 0) {
              const stored = findImage(wanted);
              if (stored === undefined) return json({ error: '没有这张图。' }, 404);
              try {
                const attachments = ctx.get?.('attachments');
                if (attachments === undefined) return json({ error: '这个环境不能读图。' }, 501);
                const bytes = await attachments.readImage(stored);
                return new Response(bytes.data, {
                  headers: {
                    'content-type': stored.mediaType,
                    'cache-control': 'private, max-age=86400',
                  },
                });
              } catch {
                return json({ error: '这张图读不出来了。' }, 410);
              }
            }
            return json({
              groups: [...groups.values()].map(groupPayload),
              maxMembers: MAX_MEMBERS,
              games: GAME_KINDS,
              now,
            });
          }

          let body;
          try {
            body = await request.json();
          } catch {
            return json({ error: 'invalid JSON body' }, 400);
          }

          const op = typeof body?.op === 'string' ? body.op : '';

          if (op === 'catalog') return json({ providers: await catalog(ctx) });

          // Hand one room file back to the browser so a path in the transcript
          // can be opened instead of only copied.
          if (op === 'readFile') {
            const target = groups.get(typeof body?.groupId === 'string' ? body.groupId : '');
            if (target === undefined) return json({ error: '没有这个群。' }, 404);
            const wanted = typeof body?.path === 'string' ? body.path : '';
            if (wanted.length === 0) return json({ error: '没有给路径。' }, 400);
            const resolved = roomFile(target, wanted);
            if (resolved.error !== undefined) return json({ error: resolved.error }, 400);
            if (!existsSync(resolved.path)) return json({ error: `没有这个文件：${resolved.path}` }, 404);
            const text = readFileSync(resolved.path, 'utf8');
            return json({
              ok: true,
              path: resolved.path,
              text: text.length > FILE_VIEW_LIMIT ? text.slice(0, FILE_VIEW_LIMIT) : text,
              truncated: text.length > FILE_VIEW_LIMIT,
            });
          }

          if (op === 'create') {
            try {
              const admitted = await admitMembers(ctx, body?.participants);
              const title =
                typeof body?.title === 'string' && body.title.trim().length > 0
                  ? body.title.trim().slice(0, 40)
                  : `群聊 ${String(groups.size + 1)}`;
              const brief =
                typeof body?.brief === 'string' ? body.brief.trim().slice(0, 1200) : '';
              const groupId = nextId('g');
              const group = {
                id: groupId,
                title,
                brief,
                // Every room starts as an ordinary conversation; games are
                // started later, from inside it.
                kind: 'chat',
                createdAt: now,
                round: 0,
                status: 'idle',
                error: undefined,
                speaking: null,
                controller: undefined,
                allowRebuttal: body?.allowRebuttal !== false,
                /** Play the whole match without asking between phases. */
                auto: false,
                workdir: workdirOf(groupId),
                members: [],
                messages: [],
              };
              const taken = new Set();
              for (const entry of admitted) {
                const name = uniqueName(taken, entry.displayName);
                taken.add(name);
                group.members.push({
                  id: nextId('p'),
                  name,
                  provider: entry.provider,
                  model: entry.model,
                });
              }
              groups.set(group.id, group);
              saveGroups();
              const opening = typeof body?.opening === 'string' ? body.opening.trim() : '';
              if (opening.length > 0) {
                group.messages.push({
                  id: nextId('m'),
                  role: 'user',
                  memberId: null,
                  name: '你',
                  model: null,
                  text: opening.slice(0, 8000),
                  at: now,
                });
                saveGroups();
                void advance(ctx, group);
              }
              return json({ ok: true, group: groupPayload(group) });
            } catch (error) {
              return json({ error: String(error?.message ?? error) }, 400);
            }
          }

          const groupId = typeof body?.groupId === 'string' ? body.groupId : '';
          const group = groups.get(groupId);
          if (group === undefined) return json({ error: '这个群不在了。' }, 404);

          // Add models to a room that is already running: the newcomer joins the
          // roster and the next pass includes it. A running game keeps its
          // original seats, so a late arrival only joins the conversation.
          if (op === 'addMembers') {
            if (group.status === 'running') return json({ error: '这一轮还没说完，等一下再加。' }, 409);
            try {
              if (!Array.isArray(body?.participants) || body.participants.length === 0) {
                throw new Error('至少选一个要加入的模型。');
              }
              const taken = new Set(group.members.map((member) => member.name));
              // The catalog is checked per entry, but a model already seated is
              // rejected here rather than in the shared admission helper, which
              // only looks inside its own request.
              const added = [];
              const available = await catalog(ctx);
              for (const entry of body.participants) {
                const existing = group.members.find(
                  (member) => member.provider === entry?.provider && member.model === entry?.model,
                );
                if (existing !== undefined) throw new Error(`模型 “${existing.model}” 已经在这个群里了。`);
                const provider = available.find((candidate) => candidate.id === entry?.provider);
                if (provider === undefined) throw new Error(`provider “${String(entry?.provider)}” 当前没有可用模型。`);
                const model = provider.models.find((candidate) => candidate.id === entry?.model);
                if (model === undefined) throw new Error(`模型 “${String(entry?.model)}” 不在 ${provider.name} 的可用列表里。`);
                const name = uniqueName(taken, model.name);
                taken.add(name);
                const member = { id: nextId('p'), name, provider: provider.id, model: model.id };
                group.members.push(member);
                added.push(name);
                if (group.game !== undefined) group.game.alive[member.id] = true;
              }
              if (added.length > 0) {
                announce(group, `${added.join('、')} 加入了这个群。`);
              }
              saveGroups();
              return json({ ok: true, group: groupPayload(group) });
            } catch (error) {
              return json({ error: String(error?.message ?? error) }, 400);
            }
          }

          if (op === 'mute') {
            const target = group.members.find((member) => member.id === body?.memberId);
            if (target === undefined) return json({ error: '没有这个成员。' }, 404);
            target.muted = body?.muted !== false;
            announce(group, target.muted ? `${target.name} 被禁言了。` : `${target.name} 可以说话了。`);
            saveGroups();
            return json({ ok: true, group: groupPayload(group) });
          }

          if (op === 'kick') {
            if (group.members.length <= 2) return json({ error: '群里至少要有两个模型。' }, 400);
            const index = group.members.findIndex((member) => member.id === body?.memberId);
            if (index < 0) return json({ error: '没有这个成员。' }, 404);
            const [removed] = group.members.splice(index, 1);
            if (group.game !== undefined) {
              delete group.game.secrets[removed.id];
              delete group.game.alive[removed.id];
              delete group.game.notes?.[removed.id];
            }
            announce(group, `${removed.name} 被移出了这个群。`);
            saveGroups();
            return json({ ok: true, group: groupPayload(group) });
          }

          if (op === 'send') {
            const text = typeof body?.text === 'string' ? body.text.trim() : '';
            const wanted = Array.isArray(body?.images) ? body.images : [];
            if (text.length === 0 && wanted.length === 0) return json({ error: '消息不能为空。' }, 400);
            if (group.status === 'running') return json({ error: '这一轮还没说完，等一下。' }, 409);
            let images = [];
            if (wanted.length > 0) {
              try {
                images = await saveImages(ctx, wanted);
              } catch (error) {
                return json({ error: String(error?.message ?? error) }, 400);
              }
            }
            group.messages.push({
              id: nextId('m'),
              role: 'user',
              memberId: null,
              name: '你',
              model: null,
              text: text.slice(0, 8000),
              images,
              at: now,
            });
            // Naming a member with @ makes that member answer right away; the
            // rest of the room stays quiet unless the answer @s them back.
            const called = mentionsOf(group, text);
            group.focus = called.length > 0 ? called : [];
            saveGroups();
            void advance(ctx, group);
            return json({ ok: true, group: groupPayload(group) });
          }

          if (op === 'continue') {
            if (group.status === 'running') return json({ error: '这一轮还没说完。' }, 409);
            if (group.game !== undefined && group.game.phase === 'over') {
              return json({ error: '这一局已经结束了，重新开局吧。' }, 409);
            }
            void advance(ctx, group);
            return json({ ok: true, group: groupPayload(group) });
          }

          // Start a game inside a running conversation: the transcript stays,
          // and the game's first announcement is appended to it.
          if (op === 'play') {
            if (group.status === 'running') return json({ error: '这一轮还没说完。' }, 409);
            const kind = GAME_KINDS.includes(body?.kind) ? body.kind : undefined;
            if (kind === undefined) return json({ error: '没有这种玩法。' }, 400);
            group.auto = body?.auto === true && kind === 'werewolf';
            openGame(group, kind);
            saveGroups();
            void advance(ctx, group);
            return json({ ok: true, group: groupPayload(group) });
          }

          // Turn automatic play on or off for the match in progress.
          if (op === 'auto') {
            group.auto = body?.enabled !== false;
            saveGroups();
            if (group.auto && group.status !== 'running'
              && group.game !== undefined && group.game.phase !== 'over') {
              void advance(ctx, group);
            }
            return json({ ok: true, group: groupPayload(group) });
          }

          // Back to plain conversation, keeping the transcript as it is.
          if (op === 'endGame') {
            if (group.status === 'running') return json({ error: '这一轮还没说完。' }, 409);
            group.game = undefined;
            group.kind = 'chat';
            announce(group, '游戏结束，回到自由讨论。');
            saveGroups();
            return json({ ok: true, group: groupPayload(group) });
          }

          if (op === 'restart') {
            if (group.status === 'running') return json({ error: '这一轮还没说完。' }, 409);
            const kind = GAME_KINDS.includes(body?.kind) ? body.kind : undefined;
            if (kind === undefined) return json({ error: '没有这种玩法。' }, 400);
            group.round = 0;
            openGame(group, kind);
            saveGroups();
            void advance(ctx, group);
            return json({ ok: true, group: groupPayload(group) });
          }

          if (op === 'stop') {
            group.controller?.abort();
            group.status = 'idle';
            group.speaking = null;
            saveGroups();
            return json({ ok: true, group: groupPayload(group) });
          }

          if (op === 'rename') {
            const title = typeof body?.title === 'string' ? body.title.trim() : '';
            if (title.length === 0) return json({ error: '群名不能为空。' }, 400);
            group.title = title.slice(0, 40);
            saveGroups();
            return json({ ok: true, group: groupPayload(group) });
          }

          if (op === 'rebuttal') {
            group.allowRebuttal = body?.enabled !== false;
            saveGroups();
            return json({ ok: true, group: groupPayload(group) });
          }

          if (op === 'delete') {
            group.controller?.abort();
            groups.delete(group.id);
            saveGroups();
            return json({ ok: true });
          }

          return json({ error: `未知操作 ${JSON.stringify(op)}` }, 400);
        },
      }),
    'model-group-chat: route',
  );
}

export { apply, inject, ROUTE_PATH, MAX_MEMBERS, GAME_KINDS, deal };
