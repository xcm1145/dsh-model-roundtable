/**
 * Client half of the model group chat bundle.
 *
 * Group chat is its own screen, not a modification of the conversation: picking
 * the mode slides up a full WeChat-style room with avatars, bubbles and an input
 * bar. Nothing is injected into any Session, so no existing page is disturbed.
 *
 * @module @local/model-group-chat/client
 */

window.__ModuleLoader__.load({
  id: '@local/model-group-chat',
  factory(require) {
    const React = require('react');
    const el = React.createElement;

    /** Authenticated Host route that owns the groups. */
    const ROUTE = '/api/local/model-group-chat';

    /** Poll interval while a room is open. */
    const POLL_MS = 900;

    /** The most models one group may hold; mirrors the Host cap. */
    const MAX_PICK = 6;

    /** Avatar palettes; one is picked from the member name so it stays stable. */
    const AVATARS = [
      '#5b8def',
      '#e0679d',
      '#47b881',
      '#f0a04b',
      '#9b72cf',
      '#38b2c4',
      '#d9705c',
      '#7a8ca8',
    ];

    const STRINGS = {
      en: {
        launcher: 'Group chat',
        room: 'Group chat',
        sub: 'models talking to each other',
        close: 'Close',
        newGroup: 'New group',
        noGroups: 'No group yet.',
        name: 'Group name',
        nameHint: 'e.g. Architecture review',
        brief: 'Task or background (optional)',
        briefHint: 'Every member reads this before speaking.',
        pick: 'Pick 2–6 models',
        pickEmpty: 'No provider is serving models. Configure one in Settings → Models.',
        create: 'Create room',
        creating: 'Creating…',
        needTitle: 'Give the room a name.',
        needTwo: 'Pick at least two models.',
        empty: 'Send the first message. Each member then answers in turn, reading everything said before it.',
        composer: 'Message the group…',
        send: 'Send',
        keepGoing: 'Keep talking',
        stop: 'Stop',
        delete: 'Delete room',
        running: 'members are talking',
        phaseThinking: 'is thinking…',
        phaseWriting: 'is writing…',
        phaseTool: 'is running a tool…',
        idle: 'waiting for you',
        failed: 'the last pass failed',
        you: 'You',
        round: 'round',
        hint: 'Enter sends · Shift+Enter new line',
        rebuttalOn: 'Rebuttal allowed',
        rebuttalOff: 'Rebuttal off',
        rebuttalHint: 'When on, a member may disagree and @name the one it is answering. It is never forced.',
        rebutted: 'replied to',
        thinking: 'Thinking',
        thinkingOn: 'Show thinking',
        thinkingOff: 'Hide thinking',
        playingAs: 'Playing as',
        gameDeal: 'The deal',
        gamePhase: 'phase',
        night: 'Night',
        day: 'Day',
        vote: 'Vote',
        over: 'Finished',
        // The locale dictionary is a flat `Record<string, string>`, so every
        // nested game label is declared as one plain key.
        kindChat: 'Open discussion',
        kindUndercover: 'Undercover (谁是卧底)',
        kindWerewolf: 'Werewolf (狼人杀)',
        kindWordchain: 'Word chain',
        kindStory: 'Round-robin story',
        hintChat: 'Free conversation. You drive the topic.',
        hintUndercover: 'Each player gets a similar word; one has the different one. Describe yours without saying it, then vote.',
        hintWerewolf: 'Roles are dealt privately. Wolves kill at night, the seer checks, everyone votes by day.',
        hintWordchain: 'Each reply continues a word chain from the last word.',
        hintStory: 'Each member adds one paragraph to a story.',
        winnerWolves: 'Wolves win',
        winnerVillagers: 'Villagers win',
        winnerCivilians: 'Civilians win',
        restart: 'New round',
        play: 'Start a game',
        endGame: 'Back to chat',
        roleWolf: 'Werewolf',
        roleSeer: 'Seer',
        roleHunter: 'Hunter',
        roleVillager: 'Villager',
        roleUndercover: 'Undercover',
        roleCivilian: 'Civilian',
        outTag: 'out',
        addMembers: 'Add models',
        addTitle: 'Add models to this room',
        addNone: 'Pick at least one model that is not already here.',
        added: 'Add',
        inRoom: 'in room',
        autoOn: 'Auto play: on',
        autoOff: 'Auto play',
        autoHint: 'When on, the whole match runs without stopping between days.',
        skippedTag: 'stayed quiet',
        reveal: 'Spectator view shows every secret; members never see the others.',
        roleHint: 'You are the game master: every role is visible here.',
        copyPath: 'copy path',
        copiedPath: 'copied',
        fileTitle: 'Open file',
        fileLoading: 'reading…',
        fileTruncated: 'showing the first part only',
        attach: 'Attach a picture',
        removeImage: 'Remove this picture',
        members: 'Members',
        membersHint: 'A muted member keeps reading but takes no turn. Kicking removes them from the room.',
        mute: 'Mute',
        unmute: 'Unmute',
        kick: 'Remove',
        mutedTag: 'muted',
        people: 'people',
        ranSteps: 'Ran',
        stepsUnit: 'steps',
      },
      zh: {
        launcher: '群聊',
        room: '模型群聊',
        sub: '几个模型在一个房间里互相接话',
        close: '关闭',
        newGroup: '新建群',
        noGroups: '还没有群。',
        name: '群名',
        nameHint: '比如「架构评审」',
        brief: '任务或背景（可选）',
        briefHint: '每个成员发言前都会先读到这段。',
        pick: '选 2–6 个模型',
        pickEmpty: '当前没有 provider 在提供模型，请先去「设置 → 模型」配一个。',
        create: '建群开聊',
        creating: '创建中…',
        needTitle: '给这个群起个名字。',
        needTwo: '至少选两个模型。',
        empty: '发第一条消息。之后每个成员依次发言，并且会读到它前面的全部内容。',
        composer: '在群里发消息，@ 某个模型它就会立刻回你…',
        send: '发送',
        keepGoing: '继续一轮',
        stop: '停止',
        delete: '解散群',
        running: '成员正在说话',
        phaseThinking: '正在想…',
        phaseWriting: '正在写…',
        phaseTool: '正在用工具…',
        idle: '等你发言',
        failed: '这一轮失败了',
        you: '你',
        round: '轮',
        hint: 'Enter 发送 · Shift+Enter 换行',
        rebuttalOn: '允许互相反驳',
        rebuttalOff: '不反驳',
        rebuttalHint: '开启后，成员可以不同意别人并用 @昵称 点名，只是允许，不强制。',
        rebutted: '回复了',
        thinking: '思考过程',
        thinkingOn: '显示思考',
        thinkingOff: '收起思考',
        playingAs: '身份',
        gameDeal: '牌面',
        gamePhase: '阶段',
        night: '第 %s 夜',
        day: '第 %s 天',
        vote: '投票',
        over: '已结束',
        kindChat: '自由讨论',
        kindUndercover: '谁是卧底',
        kindWerewolf: '狼人杀',
        kindWordchain: '词语接龙',
        kindStory: '接龙故事',
        hintChat: '纯聊天，话题由你带。',
        hintUndercover: '每人拿到一个相近的词，其中一人拿的是不同的词。描述自己的词但不能说出口，然后投票。',
        hintWerewolf: '身份私下派发。夜里狼人刀人、预言家查验，白天全体投票。',
        hintWordchain: '每人接着上一个词往下接，连成一条词链。',
        hintStory: '每人续写一段，合写成一个故事。',
        winnerWolves: '狼人阵营获胜',
        winnerVillagers: '村民阵营获胜',
        winnerCivilians: '平民阵营获胜',
        restart: '重新开局',
        play: '开始游戏',
        endGame: '结束游戏，回到聊天',
        roleWolf: '狼人',
        roleSeer: '预言家',
        roleHunter: '猎人',
        roleVillager: '村民',
        roleUndercover: '卧底',
        roleCivilian: '平民',
        outTag: '已出局',
        addMembers: '加模型',
        addTitle: '往这个群里加模型',
        addNone: '至少勾选一个不在群里的模型。',
        added: '加入',
        inRoom: '已在群里',
        autoOn: '自动进行：开',
        autoOff: '自动进行',
        autoHint: '打开后整局会自动跑完，不用一天一天点继续。',
        skippedTag: '这次不发言',
        reveal: '这里显示完整牌面；每个成员只看得到自己的那张。',
        roleHint: '你是上帝视角：所有人身份都在这。',
        copyPath: '复制路径',
        copiedPath: '已复制',
        fileTitle: '打开文件',
        fileLoading: '正在读取…',
        fileTruncated: '只显示前面一部分',
        attach: '发图片',
        removeImage: '移除这张图',
        members: '成员',
        membersHint: '禁言后它还在群里、还看得到，但不会发言；移出就是踢出这个群。',
        mute: '禁言',
        unmute: '解禁',
        kick: '移出',
        mutedTag: '已禁言',
        people: '人',
        ranSteps: '执行了',
        stepsUnit: '步',
      },
    };

    /** The dictionary for one locale id. */
    function dictFor(localeId) {
      return String(localeId).toLowerCase().startsWith('zh') ? STRINGS.zh : STRINGS.en;
    }

    /** The games a room can start mid-conversation. */
    const KINDS = ['undercover', 'werewolf', 'wordchain', 'story'];

    /** Dictionary key holding each game's display name. */
    const KIND_LABEL = {
      undercover: 'kindUndercover',
      werewolf: 'kindWerewolf',
      wordchain: 'kindWordchain',
      story: 'kindStory',
    };

    /** Dictionary key holding each game's one-line rule summary. */
    const KIND_HINT = {
      undercover: 'hintUndercover',
      werewolf: 'hintWerewolf',
      wordchain: 'hintWordchain',
      story: 'hintStory',
    };

    /** Dictionary key holding each role's display label. */
    const ROLE_LABEL = {
      狼人: 'roleWolf',
      预言家: 'roleSeer',
      猎人: 'roleHunter',
      村民: 'roleVillager',
      undercover: 'roleUndercover',
      civilian: 'roleCivilian',
    };

    /** One role's localized label, falling back to the raw role text. */
    function roleLabel(copy, role) {
      if (typeof role !== 'string' || role.length === 0) return '?';
      const key = ROLE_LABEL[role];
      return key === undefined ? role : copy[key];
    }

    /** A stable avatar color and initial for one name. */
    /** Copy one absolute path, because the room cannot open a file dialog. */
    /** What the current member is doing right now, for the status line. */
    function livePhase(copy, live) {
      if (live === null || live === undefined) return copy.phaseThinking;
      if (live.phase === 'tool') {
        return live.toolName === null || live.toolName === undefined
          ? copy.phaseTool
          : `${copy.phaseTool.replace('…', '')} ${live.toolName}…`;
      }
      if (live.phase === 'writing' || (typeof live.text === 'string' && live.text.length > 0)) return copy.phaseWriting;
      return copy.phaseThinking;
    }

    function avatarOf(name) {
      let hash = 0;
      const text = String(name ?? '?');
      for (let index = 0; index < text.length; index += 1) {
        hash = (hash * 31 + text.charCodeAt(index)) % 9973;
      }
      return { color: AVATARS[hash % AVATARS.length], initial: text.trim().slice(0, 1) || '?' };
    }

    /** `HH:MM`, or a date when the message is from another day. */
    function clockOf(at) {
      const date = new Date(at);
      const pad = (value) => String(value).padStart(2, '0');
      const today = new Date();
      if (date.toDateString() !== today.toDateString()) {
        return `${String(date.getMonth() + 1)}/${String(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
      }
      return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
    }

    /** One action against the Host route; a refusal throws its reason. */
    async function call(op, payload) {
      const response = await fetch(ROUTE, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ op, ...payload }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || typeof body.error === 'string') {
        throw new Error(typeof body.error === 'string' ? body.error : `HTTP ${String(response.status)}`);
      }
      return body;
    }

    const CSS = `
.mgc-launch {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 11px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
}
.mgc-launch:hover { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-l2); }

/* The room takes the whole frame and slides up out of the composer. */
.mgc-screen {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding: 0;
  background: color-mix(in srgb, var(--dsw-alias-bg-base) 55%, transparent);
  backdrop-filter: blur(14px) saturate(1.05);
  animation: mgc-fade 220ms ease-out both;
}
@keyframes mgc-fade { from { opacity: 0 } to { opacity: 1 } }
.mgc-room {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: calc(100% - 40px);
  overflow: hidden;
  border-radius: 18px 18px 0 0;
  border: 1px solid var(--dsw-alias-border-l2);
  border-bottom: none;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  box-shadow: 0 -18px 60px color-mix(in srgb, var(--dsw-alias-bg-base) 65%, transparent);
  animation: mgc-rise 300ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
@keyframes mgc-rise {
  from { transform: translateY(36px) scale(0.985); opacity: 0 }
  to { transform: translateY(0) scale(1); opacity: 1 }
}
.mgc-topbar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 13px 18px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: linear-gradient(
    to bottom,
    color-mix(in srgb, var(--dsw-alias-bg-layer-2) 60%, var(--dsw-alias-bg-layer-1)),
    var(--dsw-alias-bg-layer-1)
  );
  backdrop-filter: blur(8px);
}
.mgc-topbar-main { min-width: 0; flex: 1; }
.mgc-room-title { margin: 0; font-size: 15px; font-weight: 600; }
.mgc-room-sub {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.mgc-top-btn {
  flex: none;
  padding: 5px 12px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.mgc-top-btn:hover { color: var(--dsw-alias-label-primary); }

/* Left rail: the group list, like a chat list. */
.mgc-split { display: flex; min-height: 0; flex: 1; }
.mgc-rail {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 220px;
  flex: none;
  padding: 12px;
  overflow-y: auto;
  border-right: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
}
.mgc-rail-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 8px 9px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.mgc-rail-item:hover { background: var(--dsw-alias-bg-layer-2); }
.mgc-rail-item[data-on='true'] {
  background: var(--dsw-alias-bg-layer-2);
  border-color: var(--dsw-alias-border-l2);
}
.mgc-rail-name { min-width: 0; flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mgc-rail-new { color: var(--dsw-alias-label-secondary); border-style: dashed; border-color: var(--dsw-alias-border-l2); justify-content: center; }
.mgc-live { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-brand-primary); animation: mgc-blink 1.2s ease-in-out infinite; }
@keyframes mgc-blink { 0%, 100% { opacity: 1 } 50% { opacity: 0.25 } }

/* min-height:0 is required here: without it the scroll area below cannot shrink
   and long transcripts push past the viewport instead of scrolling. */
.mgc-main { display: flex; min-width: 0; min-height: 0; flex-direction: column; flex: 1; }

/* Bubbles. */
.mgc-flow {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: 0;
  flex: 1;
  overflow-y: auto;
  padding: 20px 22px;
  scroll-behavior: smooth;
  scrollbar-width: thin;
  scrollbar-color: var(--dsw-alias-border-l2) transparent;
}
.mgc-flow::-webkit-scrollbar { width: 9px; }
.mgc-flow::-webkit-scrollbar-track { background: transparent; }
.mgc-flow::-webkit-scrollbar-thumb {
  background: var(--dsw-alias-border-l2);
  border-radius: 999px;
  border: 2px solid transparent;
  background-clip: padding-box;
}
.mgc-flow::-webkit-scrollbar-thumb:hover { background: var(--dsw-alias-label-secondary); background-clip: padding-box; }
.mgc-empty {
  margin: auto;
  max-width: 380px;
  text-align: center;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  line-height: 1.7;
}
.mgc-msg { display: flex; gap: 10px; align-items: flex-start; animation: mgc-msg-in 260ms ease-out both; }
@keyframes mgc-msg-in { from { opacity: 0; transform: translateY(6px) } to { opacity: 1; transform: none } }
.mgc-msg[data-mine='true'] { flex-direction: row-reverse; }
.mgc-avatar {
  flex: none;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 14px;
  font-weight: 600;
  user-select: none;
  box-shadow: 0 1px 4px color-mix(in srgb, #000 18%, transparent);
}
.mgc-body { min-width: 0; max-width: 70%; display: flex; flex-direction: column; gap: 4px; }
.mgc-msg[data-mine='true'] .mgc-body { align-items: flex-end; }
.mgc-who { display: flex; align-items: baseline; gap: 6px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.mgc-who-name { color: var(--dsw-alias-label-secondary); }
.mgc-who-model {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid var(--dsw-alias-border-l1);
}
.mgc-mention-tag {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  color: var(--dsw-alias-brand-primary);
  border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 40%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent);
}
.mgc-at { color: var(--dsw-alias-brand-primary); font-weight: 600; }
.mgc-think-toggle {
  align-self: flex-start;
  margin-bottom: 2px;
  padding: 2px 8px;
  border: 1px dashed var(--dsw-alias-border-l2);
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.mgc-think-toggle:hover { color: var(--dsw-alias-label-primary); }
.mgc-think {
  margin-bottom: 4px;
  padding: 9px 12px;
  border-left: 2px solid var(--dsw-alias-border-l2);
  border-radius: 0 8px 8px 0;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.mgc-announce { display: flex; justify-content: center; }
.mgc-announce-pill {
  max-width: 80%;
  padding: 4px 12px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  text-align: center;
}
.mgc-secret-note {
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px dashed var(--dsw-alias-border-l2);
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
}
.mgc-skip-note {
  padding: 2px 9px;
  border-radius: 999px;
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  opacity: 0.8;
}
.mgc-tool {
  margin: 6px 0;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2);
  overflow: hidden;
}
/* The workflow row: one collapsed line per member answer, expanding to the
   exact calls it made — the same shape an agent trace has. */
.mgc-wf {
  margin: 2px 0 2px 44px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1);
  overflow: hidden;
}
.mgc-wf-head {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 11px;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.mgc-wf-head:hover { background: var(--dsw-alias-bg-layer-2); }
.mgc-wf-caret { flex: none; width: 10px; opacity: 0.7; }
.mgc-wf-title { flex: none; color: var(--dsw-alias-label-primary); }
.mgc-wf-tools {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  opacity: 0.75;
}
.mgc-wf-body {
  border-top: 1px solid var(--dsw-alias-border-l1);
  padding: 4px 6px 6px;
}
.mgc-wf-step { padding: 4px 5px; }
.mgc-wf-step + .mgc-wf-step { border-top: 1px dashed var(--dsw-alias-border-l1); }
.mgc-wf-step-head {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
}
.mgc-wf-step-name { flex: none; }
.mgc-wf-path {
  border: none;
  background: transparent;
  padding: 0;
  color: var(--dsw-alias-brand-primary);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
  overflow-wrap: anywhere;
  text-align: left;
}
.mgc-wf-result {
  margin: 4px 0 0;
  max-height: 180px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  line-height: 1.5;
  color: var(--dsw-alias-label-secondary);
}
.mgc-tool-head {
  padding: 5px 10px;
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
  border-bottom: 1px solid var(--dsw-alias-border-l2);
}
.mgc-tool-body {
  margin: 0;
  padding: 8px 10px;
  max-height: 220px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 11px;
  font-family: ui-monospace, monospace;
  color: var(--dsw-alias-label-secondary);
}
.mgc-game-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 18px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  font-size: 12px;
}
.mgc-game-pill {
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l2);
  color: var(--dsw-alias-label-primary);
  font-weight: 600;
}
.mgc-game-win {
  border-color: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-brand-primary);
}
.mgc-deal { display: flex; flex-wrap: wrap; gap: 6px; }
.mgc-deal-item {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  padding: 3px 9px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
}
.mgc-deal-item[data-dead='true'] { opacity: 0.45; text-decoration: line-through; }
.mgc-deal-name { color: var(--dsw-alias-label-primary); font-weight: 600; }
.mgc-deal-role {
  padding: 0 6px;
  border-radius: 4px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-2);
}
.mgc-deal-item[data-role='狼人'] .mgc-deal-role { color: var(--dsw-alias-state-error-primary); }
.mgc-deal-item[data-role='预言家'] .mgc-deal-role { color: var(--dsw-alias-brand-primary); }
.mgc-deal-item[data-role='猎人'] .mgc-deal-role { color: var(--dsw-alias-state-warn-primary); }
.mgc-deal-item[data-role='undercover'] .mgc-deal-role { color: var(--dsw-alias-state-error-primary); }
.mgc-deal-word { color: var(--dsw-alias-label-secondary); }
.mgc-deal-out { color: var(--dsw-alias-label-secondary); font-size: 11px; }
.mgc-pick[data-once='true'] { opacity: 0.5; cursor: default; }
.mgc-kind-grid { display: flex; flex-wrap: wrap; gap: 6px; }
.mgc-kind {
  padding: 5px 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.mgc-kind[data-on='true'] {
  border-color: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-2);
}
.mgc-pick-overlay {
  position: fixed;
  inset: 0;
  z-index: 90;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: color-mix(in srgb, var(--dsw-alias-bg-base) 55%, transparent);
  backdrop-filter: blur(6px);
  animation: mgc-fade 160ms ease-out both;
}
.mgc-pick-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  /* The body scrolls, the card itself is capped to the viewport, so a long
     model list never pushes past the screen. */
  width: min(460px, calc(100vw - 48px));
  max-height: calc(100vh - 48px);
  max-height: calc(100dvh - 48px);
  padding: 18px;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 12px;
  background: var(--dsw-alias-bg-overlay);
  box-shadow: 0 18px 48px color-mix(in srgb, var(--dsw-alias-bg-base) 60%, transparent);
}
.mgc-pick-head { flex: none; }
.mgc-pick-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  flex: 1;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding-right: 4px;
}
.mgc-pick-foot {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding-top: 6px;
}
.mgc-pick-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 9px 11px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 9px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.mgc-pick-row:hover { border-color: var(--dsw-alias-brand-primary); }
.mgc-pick-name { font-size: 13px; font-weight: 600; }
.mgc-pick-hint { font-size: 11px; color: var(--dsw-alias-label-secondary); }
.mgc-pick-model {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 6px;
  border-radius: 7px;
  cursor: pointer;
}
.mgc-pick-model:hover { background: var(--dsw-alias-bg-layer-2); }
.mgc-pick-model[data-once='true'] { opacity: 0.45; cursor: default; }
.mgc-pick-model-id { color: var(--dsw-alias-label-secondary); font-size: 11px; margin-left: auto; }
.mgc-bubble[data-rebuttal='true'] {
  border-left: 2px solid var(--dsw-alias-brand-primary);
}
.mgc-bubble[data-rebuttal='true'][data-mine='true'] {
  border-left: 1px solid var(--dsw-alias-border-l1);
}
.mgc-bubble {
  padding: 10px 13px;
  border-radius: 12px 12px 12px 4px;
  background: var(--dsw-alias-bg-layer-1);
  border: 1px solid var(--dsw-alias-border-l1);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.68;
  font-size: 13.5px;
  box-shadow: 0 1px 2px color-mix(in srgb, #000 6%, transparent);
}
.mgc-msg[data-mine='true'] .mgc-bubble {
  border-radius: 12px 12px 4px 12px;
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 32%, transparent);
}
.mgc-inline-code {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--dsw-alias-bg-layer-2);
  border: 1px solid var(--dsw-alias-border-l2);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  white-space: pre-wrap;
}
.mgc-code {
  margin: 6px 0;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2);
  overflow: hidden;
}
.mgc-code-lang {
  padding: 3px 9px;
  font-size: 10px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--dsw-alias-label-secondary);
  border-bottom: 1px solid var(--dsw-alias-border-l2);
}
.mgc-code-body {
  margin: 0;
  padding: 8px 10px;
  max-height: 260px;
  overflow: auto;
  white-space: pre;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--dsw-alias-label-primary);
}
.mgc-typing {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 8px 12px;
}
.mgc-typing span {
  width: 5px; height: 5px; border-radius: 50%;
  background: var(--dsw-alias-label-secondary);
  animation: mgc-dot 1.1s ease-in-out infinite;
}
.mgc-typing span:nth-child(2) { animation-delay: 0.15s }
.mgc-typing span:nth-child(3) { animation-delay: 0.3s }
.mgc-writing {
  border-style: dashed;
  opacity: 0.94;
}
.mgc-caret {
  display: inline-block;
  width: 6px;
  height: 12px;
  margin-left: 2px;
  vertical-align: -2px;
  background: var(--dsw-alias-label-secondary);
  animation: mgc-caret 1s steps(2, start) infinite;
}
@keyframes mgc-caret { 0%, 100% { opacity: 0.2 } 50% { opacity: 1 } }
.mgc-step {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 11px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-2);
  font-size: 11.5px;
  color: var(--dsw-alias-label-secondary);
  overflow-wrap: anywhere;
}
.mgc-step-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--dsw-alias-brand-primary);
  animation: mgc-dot 1.1s ease-in-out infinite;
}
.mgc-tool-path {
  display: block;
  width: 100%;
  padding: 4px 10px;
  border: none;
  border-bottom: 1px solid var(--dsw-alias-border-l2);
  background: transparent;
  color: var(--dsw-alias-brand-primary);
  font-size: 11px;
  text-align: left;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.mgc-file-link {
  cursor: pointer;
  color: var(--dsw-alias-brand-primary);
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 40%, transparent);
  text-decoration: underline dotted;
}
.mgc-file-link:hover {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);
}
.mgc-file-body {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  line-height: 1.55;
  color: var(--dsw-alias-label-primary);
}
.mgc-roster-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 10px;
  border-radius: 8px;
}
.mgc-roster-row:hover { background: var(--dsw-alias-bg-layer-2); }
.mgc-roster-row[data-muted='true'] { opacity: 0.62; }
.mgc-roster-avatar {
  flex: none;
  width: 26px;
  height: 26px;
  border-radius: 5px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 12px;
  font-weight: 600;
}
.mgc-roster-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}
.mgc-roster-name { font-size: 13px; color: var(--dsw-alias-label-primary); }
.mgc-roster-model {
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
  overflow-wrap: anywhere;
}
.mgc-roster-tag {
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l2);
  font-size: 10px;
  color: var(--dsw-alias-label-secondary);
}
.mgc-danger { color: var(--dsw-alias-label-secondary); }
.mgc-danger:hover:not(:disabled) {
  color: #d9534f;
  border-color: color-mix(in srgb, #d9534f 45%, transparent);
}
@keyframes mgc-dot { 0%, 60%, 100% { opacity: 0.2; transform: translateY(0) } 30% { opacity: 1; transform: translateY(-3px) } }

/* Input bar. */
.mgc-bar {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 16px 16px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
}
.mgc-bar-row {
  display: flex;
  align-items: flex-end;
  gap: 10px;
}
.mgc-attach {
  flex: none;
  width: 38px;
  height: 38px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 7px;
  cursor: pointer;
  font-size: 15px;
}
.mgc-attach:hover { background: var(--dsw-alias-bg-layer-2); }
.mgc-attached {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.mgc-attached-item {
  position: relative;
  display: inline-block;
}
.mgc-attached-item img {
  width: 56px;
  height: 56px;
  object-fit: cover;
  border-radius: 6px;
  border: 1px solid var(--dsw-alias-border-l1);
  display: block;
}
.mgc-attached-x {
  position: absolute;
  top: -6px;
  right: -6px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: none;
  cursor: pointer;
  background: var(--dsw-alias-label-secondary);
  color: var(--dsw-alias-bg-layer-1);
  font-size: 11px;
  line-height: 1;
}
.mgc-shot {
  display: block;
  max-width: 260px;
  max-height: 260px;
  margin: 4px 0;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1);
}
.mgc-input {
  flex: 1;
  min-height: 44px;
  max-height: 140px;
  padding: 11px 13px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  resize: vertical;
}
.mgc-input:focus { outline: none; border-color: var(--dsw-alias-brand-primary); }
.mgc-send {
  flex: none;
  height: 44px;
  padding: 0 18px;
  border: none;
  border-radius: 10px;
  background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-bg-base);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.mgc-send:disabled { opacity: 0.5; cursor: default; }
.mgc-tools {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 16px 12px;
  background: var(--dsw-alias-bg-layer-1);
  font-size: 12px;
  flex-wrap: wrap;
}
.mgc-mini {
  padding: 4px 10px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 7px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.mgc-mini:disabled { opacity: 0.45; cursor: default; }
.mgc-note { color: var(--dsw-alias-label-secondary); }
.mgc-err { margin: 0; color: var(--dsw-alias-state-error-primary); font-size: 12px; }

/* Create form. */
.mgc-form {
  display: flex;
  min-width: 0;
  flex: 1;
}
.mgc-form-side {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 300px;
  flex: none;
  padding: 16px;
  overflow-y: auto;
  border-right: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
}
.mgc-field { display: flex; flex-direction: column; gap: 5px; }
.mgc-label { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.mgc-text {
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
}
.mgc-text:focus { outline: none; border-color: var(--dsw-alias-brand-primary); }
.mgc-textarea { min-height: 76px; resize: vertical; }
.mgc-side-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.mgc-model-list { flex: 1; overflow-y: auto; padding: 16px 20px; }
.mgc-provider { margin-bottom: 14px; }
.mgc-provider-name {
  display: block;
  margin-bottom: 4px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--dsw-alias-label-secondary);
}
.mgc-pick {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 9px;
  border: 1px solid transparent;
  border-radius: 9px;
  cursor: pointer;
  font-size: 13px;
}
.mgc-pick:hover { background: var(--dsw-alias-bg-layer-2); }
.mgc-pick[data-on='true'] { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
.mgc-pick-id { color: var(--dsw-alias-label-secondary); font-size: 11px; }
`;

    /** The launcher pill in the composer tool row. */
    function Launcher(props) {
      const copy = dictFor(props.locale);
      return el(
        'button',
        {
          type: 'button',
          className: 'mgc-launch',
          title: copy.launcher,
          onClick: props.onOpen,
        },
        el(
          'svg',
          { width: 15, height: 15, viewBox: '0 0 16 16', 'aria-hidden': true },
          el('circle', { cx: 4.8, cy: 5.4, r: 2.5, fill: 'currentColor' }),
          el('circle', { cx: 11.2, cy: 5.4, r: 2.5, fill: 'currentColor', opacity: 0.55 }),
          el('path', {
            d: 'M1.6 13.4h6.6',
            stroke: 'currentColor',
            strokeWidth: 2,
            strokeLinecap: 'round',
            fill: 'none',
          }),
          el('path', {
            d: 'M10.8 13.4h3.6',
            stroke: 'currentColor',
            strokeWidth: 2,
            strokeLinecap: 'round',
            opacity: 0.55,
            fill: 'none',
          }),
        ),
        el('span', null, copy.launcher),
      );
    }

    /** The tool marker a member writes to request work. */
    const TOOL_MARKER = '[[工具]]';

    /**
     * Strip a tool request from text that is about to be displayed.
     *
     * Rooms written before the marker was stripped may still hold one; without
     * this the raw JSON showed up as if the member had said it.
     */
    function readableText(text) {
      if (typeof text !== 'string') return '';
      const at = text.indexOf(TOOL_MARKER);
      return at < 0 ? text : text.slice(0, at).trim();
    }

    /**
     * Fold the transcript into rows.
     *
     * Consecutive tool calls that belong to the same member answer become one
     * workflow row, the way an agent trace reads: a single collapsible line
     * ("ran 3 steps") instead of three separate blocks.
     */
    function buildItems(messages) {
      const items = [];
      let run = null;
      for (const message of messages) {
        if (message.role === 'tool') {
          const sameTurn = run !== null
            && message.turnId !== null && message.turnId !== undefined
            && run.turnId === message.turnId;
          if (run === null || !sameTurn) {
            run = { kind: 'workflow', key: `wf-${message.id}`, turnId: message.turnId ?? null, steps: [message] };
            items.push(run);
          } else {
            run.steps.push(message);
          }
          continue;
        }
        run = null;
        // A message that was nothing but a tool request has no readable body.
        if (message.role !== 'system' && readableText(message.text).length === 0
          && (Array.isArray(message.images) ? message.images.length === 0 : true)) {
          continue;
        }
        items.push({ kind: 'message', message });
      }
      return items;
    }

    /** The collapsed step list one member ran to produce its answer. */
    function Workflow(props) {
      const { copy, steps, onCopyPath, copiedPath } = props;
      const [open, setOpen] = React.useState(false);
      const names = [...new Set(steps.map((step) => step.tool ?? step.name))];
      const title = `${copy.ranSteps} ${String(steps.length)} ${copy.stepsUnit}`;
      return el(
        'div',
        { className: 'mgc-wf', 'data-open': String(open) },
        el(
          'button',
          {
            type: 'button',
            className: 'mgc-wf-head',
            'aria-expanded': String(open),
            onClick: () => setOpen((current) => !current),
          },
          el('span', { className: 'mgc-wf-caret' }, open ? '▾' : '▸'),
          el('span', { className: 'mgc-wf-title' }, title),
          el('span', { className: 'mgc-wf-tools' }, names.join(' · ')),
        ),
        open
          ? el(
              'div',
              { className: 'mgc-wf-body' },
              ...steps.map((step) => {
                const short = step.path === null || step.path === undefined
                  ? null
                  : step.path.split(/[\\/]/).slice(-2).join('/');
                return el(
                  'div',
                  { key: step.id, className: 'mgc-wf-step' },
                  el(
                    'div',
                    { className: 'mgc-wf-step-head' },
                    el('span', { className: 'mgc-wf-step-name' }, `🛠 ${step.tool ?? step.name}`),
                    short === null
                      ? null
                      : el(
                          'button',
                          {
                            type: 'button',
                            className: 'mgc-wf-path',
                            title: step.path,
                            onClick: () => onCopyPath(step.path),
                          },
                          `📄 ${short} · ${copiedPath === step.path ? copy.copiedPath : copy.copyPath}`,
                        ),
                  ),
                  el('pre', { className: 'mgc-wf-result' }, step.text),
                );
              }),
            )
          : null,
      );
    }

    /** One message row with avatar, name, model tag and bubble. */
    function Message(props) {
      const { copy, message, members } = props;
      const mine = message.role === 'user';
      const avatar = avatarOf(mine ? copy.you : message.name);
      const mentioned = Array.isArray(message.mentions) ? message.mentions : [];
      const targets = mentioned
        .map((id) => members.find((member) => member.id === id)?.name)
        .filter((name) => typeof name === 'string');
      const reasoning = typeof message.reasoning === 'string' && message.reasoning.length > 0
        ? message.reasoning
        : null;
      const [showThinking, setShowThinking] = React.useState(false);

      // Announcements are centered, not bubbles: they come from the referee.
      if (message.role === 'system') {
        return el(
          'div',
          { className: 'mgc-announce' },
          el('span', { className: 'mgc-announce-pill' }, message.text),
        );
      }

      // A night action is shown openly to the game master: no hovering needed.
      if (message.secret === true) {
        return el(
          'div',
          { className: 'mgc-announce' },
          el(
            'span',
            { className: 'mgc-secret-note' },
            `🔒 ${message.name}：${message.text}`,
          ),
        );
      }

      // A member that passed is shown as a muted note, not a speech bubble.
      if (message.skipped === true) {
        return el(
          'div',
          { className: 'mgc-announce' },
          el('span', { className: 'mgc-skip-note' }, `${message.name} ${copy.skippedTag}`),
        );
      }

      // A tool result is shown as its own block: it is work that happened, not
      // something a member said.
      if (message.role === 'tool') {
        const short = message.path === null || message.path === undefined
          ? null
          : message.path.split(/[\\/]/).slice(-2).join('/');
        return el(
          'div',
          { className: 'mgc-tool' },
          el('div', { className: 'mgc-tool-head' }, `🛠 ${message.name}`),
          message.path === null || message.path === undefined
            ? null
            : el(
                'button',
                {
                  type: 'button',
                  className: 'mgc-tool-path',
                  title: message.path,
                  onClick: () => props.onCopyPath(message.path),
                },
                `📄 ${short} · ${props.copiedPath === message.path ? copy.copiedPath : copy.copyPath}`,
              ),
          el('pre', { className: 'mgc-tool-body' }, message.text),
        );
      }

      return el(
        'div',
        { className: 'mgc-msg', 'data-mine': String(mine) },
        el(
          'div',
          { className: 'mgc-avatar', style: { background: mine ? 'var(--dsw-alias-brand-primary)' : avatar.color } },
          mine ? '我' : avatar.initial,
        ),
        el(
          'div',
          { className: 'mgc-body' },
          el(
            'div',
            { className: 'mgc-who' },
            el('span', { className: 'mgc-who-name' }, mine ? copy.you : message.name),
            mine || message.model === null ? null : el('span', { className: 'mgc-who-model' }, message.model),
            targets.length === 0
              ? null
              : el(
                  'span',
                  { className: 'mgc-mention-tag' },
                  `${copy.rebutted} ${targets.map((name) => `@${name}`).join(' ')}`,
                ),
            el('span', null, clockOf(message.at)),
          ),
          reasoning === null
            ? null
            : el(
                'button',
                {
                  type: 'button',
                  className: 'mgc-think-toggle',
                  'aria-expanded': String(showThinking),
                  onClick: () => setShowThinking((current) => !current),
                },
                `${showThinking ? copy.thinkingOff : copy.thinkingOn} · ${copy.thinking}`,
              ),
          reasoning !== null && showThinking
            ? el('div', { className: 'mgc-think' }, reasoning)
            : null,
          el(
            'div',
            { className: 'mgc-bubble', 'data-rebuttal': String(targets.length > 0) },
            // Pictures the user attached are shown above the text of the message.
            ...(Array.isArray(message.images) ? message.images : []).map((image, at) =>
              el('img', {
                key: `shot-${String(at)}`,
                className: 'mgc-shot',
                src: `${ROUTE}?image=${encodeURIComponent(image.attachmentId)}`,
                alt: image.name ?? copy.attach,
                loading: 'lazy',
              }),
            ),
            // The bubble renders code fences as real blocks: a room that only
            // printed raw backticks looked broken the moment a model wrote code.
            ...renderRich(readableText(message.text), members, props.onOpenFile),
          ),
        ),
      );
    }

    /**
     * Split one bubble's text so each `@昵称` can be drawn as its own span.
     * @returns Text runs, each flagged when it is a mention.
     */
    function splitMentions(text, members) {
      const names = members.map((member) => member.name).filter((name) => name.length > 0);
      if (names.length === 0) return [{ key: '0', text, mention: false }];
      const pattern = new RegExp(`(@(?:${names.map((name) => escapeRegExp(name)).join('|')}))`, 'g');
      const runs = [];
      let index = 0;
      let match = pattern.exec(text);
      while (match !== null) {
        if (match.index > index) runs.push({ key: String(runs.length), text: text.slice(index, match.index), mention: false });
        runs.push({ key: String(runs.length), text: match[1], mention: true });
        index = match.index + match[1].length;
        match = pattern.exec(text);
      }
      if (index < text.length) runs.push({ key: String(runs.length), text: text.slice(index), mention: false });
      return runs;
    }

    /** One inline run: bold, code, or plain text with mention highlighting. */
    function inlineRuns(text, members) {
      const runs = [];
      // `code` and **bold** are drawn inline; everything else stays as spoken text.
      const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
      let index = 0;
      let match = pattern.exec(text);
      while (match !== null) {
        if (match.index > index) runs.push({ text: text.slice(index, match.index), kind: 'text' });
        const inner = match[0];
        if (inner.startsWith('`')) runs.push({ text: inner.slice(1, -1), kind: 'code' });
        else runs.push({ text: inner.slice(2, -2), kind: 'bold' });
        index = match.index + inner.length;
        match = pattern.exec(text);
      }
      if (index < text.length) runs.push({ text: text.slice(index), kind: 'text' });
      return runs.flatMap((run) => {
        if (run.kind !== 'text') return [run];
        // Mentions inside a plain run keep their highlight.
        return splitMentions(run.text, members).map((part) =>
          part.mention ? { text: part.text, kind: 'mention' } : { text: part.text, kind: 'text' },
        );
      });
    }

    /**
     * Whether one spoken fragment names a file the room can open.
     *
     * A member writing "I wrote index.html" is only useful if that word is
     * clickable, so anything ending in a known extension counts.
     */
    function looksLikeFile(text) {
      if (typeof text !== 'string') return false;
      const trimmed = text.trim();
      if (trimmed.length === 0 || trimmed.length > 120) return false;
      if (/[\s"'`]/.test(trimmed)) return false;
      return /\.(md|html?|jsx?|tsx?|css|json|ya?ml|toml|py|rb|go|rs|java|c|h|cpp|sh|ps1|bat|txt|csv|svg|sql|xml)$/i.test(trimmed);
    }

    /**
     * Render one bubble's text as React nodes.
     *
     * Fenced code becomes a block with its own scroll area, so a model pasting a
     * whole component does not blow the bubble apart. Everything else is inline,
     * and a file name is a button that opens the file.
     */
    function renderRich(text, members, onOpenFile) {
      const runs = (value) => inlineRuns(value, members).map((run, at) => {
        if (run.kind === 'mention') return el('span', { key: String(at), className: 'mgc-at' }, run.text);
        if (run.kind === 'code') {
          return looksLikeFile(run.text) && typeof onOpenFile === 'function'
            ? el(
                'button',
                {
                  key: String(at),
                  type: 'button',
                  className: 'mgc-inline-code mgc-file-link',
                  title: run.text,
                  onClick: () => onOpenFile(run.text),
                },
                run.text,
              )
            : el('code', { key: String(at), className: 'mgc-inline-code' }, run.text);
        }
        if (run.kind === 'bold') return el('strong', { key: String(at) }, run.text);
        return el('span', { key: String(at) }, run.text);
      });
      if (typeof text !== 'string' || text.length === 0) return [];
      const nodes = [];
      const fence = /```([A-Za-z0-9+#._-]*)\n?([\s\S]*?)(?:```|$)/g;
      let index = 0;
      let match = fence.exec(text);
      while (match !== null) {
        if (match.index > index) {
          nodes.push(el('span', { key: String(nodes.length) }, ...runs(text.slice(index, match.index))));
        }
        const language = match[1].length > 0 ? match[1] : '';
        const body = match[2].replace(/\n$/, '');
        nodes.push(
          el(
            'div',
            { key: String(nodes.length), className: 'mgc-code' },
            language.length > 0 ? el('div', { className: 'mgc-code-lang' }, language) : null,
            el('pre', { className: 'mgc-code-body' }, body),
          ),
        );
        index = match.index + match[0].length;
        match = fence.exec(text);
      }
      if (index < text.length) {
        nodes.push(el('span', { key: String(nodes.length) }, ...runs(text.slice(index))));
      }
      return nodes;
    }

    /** Escape one literal for use inside a regular expression. */
    function escapeRegExp(text) {
      return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    /** The create room form. */
    function CreateForm(props) {
      const { copy, catalog, busy, onCreate, onCancel } = props;
      const [title, setTitle] = React.useState('');
      const [brief, setBrief] = React.useState('');
      const [picked, setPicked] = React.useState([]);
      const [error, setError] = React.useState('');

      const toggle = (providerId, modelId) => {
        setError('');
        setPicked((current) => {
          const on = current.some((item) => item.provider === providerId && item.model === modelId);
          if (on) return current.filter((item) => !(item.provider === providerId && item.model === modelId));
          if (current.length >= MAX_PICK) return current;
          return [...current, { provider: providerId, model: modelId }];
        });
      };

      const submit = () => {
        if (title.trim().length === 0) {
          setError(copy.needTitle);
          return;
        }
        if (picked.length < 2) {
          setError(copy.needTwo);
          return;
        }
        setError('');
        onCreate({ title: title.trim(), brief: brief.trim(), participants: picked });
      };

      return el(
        'div',
        { className: 'mgc-form' },
        el(
          'div',
          { className: 'mgc-form-side' },
          el(
            'label',
            { className: 'mgc-field' },
            el('span', { className: 'mgc-label' }, copy.name),
            el('input', {
              className: 'mgc-text',
              value: title,
              placeholder: copy.nameHint,
              onChange: (event) => setTitle(event.target.value),
            }),
          ),
          el(
            'label',
            { className: 'mgc-field' },
            el('span', { className: 'mgc-label' }, copy.brief),
            el('textarea', {
              className: 'mgc-text mgc-textarea',
              rows: 3,
              value: brief,
              placeholder: copy.briefHint,
              onChange: (event) => setBrief(event.target.value),
            }),
          ),
          el('p', { className: 'mgc-note' }, copy.pick),
          error.length > 0 ? el('p', { className: 'mgc-err', role: 'alert' }, error) : null,
          el(
            'div',
            { className: 'mgc-side-actions' },
            el(
              'button',
              { type: 'button', className: 'mgc-send', style: { height: '36px' }, disabled: busy, onClick: submit },
              busy ? copy.creating : copy.create,
            ),
            el('button', { type: 'button', className: 'mgc-mini', onClick: onCancel }, copy.close),
          ),
        ),
        el(
          'div',
          { className: 'mgc-model-list' },
          catalog.length === 0
            ? el('p', { className: 'mgc-empty' }, copy.pickEmpty)
            : catalog.map((provider) =>
                el(
                  'div',
                  { key: provider.id, className: 'mgc-provider' },
                  el('span', { className: 'mgc-provider-name' }, provider.name),
                  provider.models.map((model) => {
                    const on = picked.some(
                      (item) => item.provider === provider.id && item.model === model.id,
                    );
                    const avatar = avatarOf(model.name);
                    return el(
                      'label',
                      { key: model.id, className: 'mgc-pick', 'data-on': String(on) },
                      el(
                        'div',
                        { className: 'mgc-avatar', style: { background: avatar.color, width: 26, height: 26, fontSize: 12 } },
                        avatar.initial,
                      ),
                      el('span', null, model.name),
                      el('span', { className: 'mgc-pick-id' }, model.id),
                      el('input', { type: 'checkbox', checked: on, onChange: () => toggle(provider.id, model.id) }),
                    );
                  }),
                ),
              ),
        ),
      );
    }

    /** The whole room: rail, transcript, input bar. */
    function Room(props) {
      const { copy, group, busy, onSend, onContinue, onStop, onDelete, onRebuttal, onRestart, onPlay, onEndGame, onAdd, onAuto, onMute, onKick, error } = props;
      const [draft, setDraft] = React.useState('');
      const [attached, setAttached] = React.useState([]);
      const [copiedPath, setCopiedPath] = React.useState(null);
      const [viewer, setViewer] = React.useState(null);
      const [roster, setRoster] = React.useState(false);
      const flowRef = React.useRef(null);
      const running = group.status === 'running';
      const speaker = group.members.find((member) => member.id === group.speakingId) ?? null;

      /** Open one file a member named, so a path is not just a word. */
      const openFile = (path) => {
        setViewer({ path, text: '', error: '', loading: true, truncated: false });
        void (async () => {
          try {
            const body = await call('readFile', { groupId: group.id, path });
            setViewer({
              path: body.path ?? path,
              text: typeof body.text === 'string' ? body.text : '',
              error: '',
              loading: false,
              truncated: body.truncated === true,
            });
          } catch (error) {
            setViewer({ path, text: '', error: String(error?.message ?? error), loading: false, truncated: false });
          }
        })();
      };

      /** Copy one absolute path, because the room cannot open a file dialog. */
      const copyFile = (path) => {
        try {
          void navigator.clipboard.writeText(path);
        } catch {
          // A denied clipboard is not worth an error in the room.
        }
        setCopiedPath(path);
        window.setTimeout(() => setCopiedPath(null), 1800);
      };

      React.useEffect(() => {
        const node = flowRef.current;
        if (node !== null) node.scrollTop = node.scrollHeight;
      }, [group.messages.length, group.id, running]);

      const send = () => {
        const text = draft.trim();
        if ((text.length === 0 && attached.length === 0) || running) return;
        setDraft('');
        const pictures = attached;
        setAttached([]);
        onSend(text, pictures);
      };

      /** Read picked files into base64 and stage them for the next message. */
      const pickImages = (files) => {
        if (files === null || files === undefined) return;
        for (const file of [...files].slice(0, 4)) {
          if (!file.type.startsWith('image/')) continue;
          const reader = new FileReader();
          reader.onload = () => {
            const raw = String(reader.result ?? '');
            const comma = raw.indexOf(',');
            if (comma < 0) return;
            setAttached((current) => [
              ...current.slice(0, 3),
              {
                name: file.name,
                mediaType: file.type,
                data: raw.slice(comma + 1),
                preview: raw,
              },
            ]);
          };
          reader.readAsDataURL(file);
        }
      };

      return el(
        'div',
        { className: 'mgc-main' },
        group.game === null
          ? null
          : el(
              'div',
              { className: 'mgc-game-bar' },
              el('span', { className: 'mgc-game-pill' }, `${copy[KIND_LABEL[group.game.kind] ?? 'kindChat']} · ${
                group.game.phase === 'over'
                  ? copy.over
                  : group.game.phase === 'night'
                    ? copy.night.replace('%s', String(group.game.day))
                    : group.game.phase === 'vote'
                      ? copy.vote
                      : copy.day.replace('%s', String(group.game.day))
              }`),
              group.game.phase === 'over'
                ? el('span', { className: 'mgc-game-pill mgc-game-win' },
                    group.game.winner === 'wolves'
                      ? copy.winnerWolves
                      : group.game.winner === 'civilians'
                        ? copy.winnerCivilians
                        : copy.winnerVillagers,
                  )
                : null,
              el(
                'div',
                { className: 'mgc-deal' },
                group.members.map((member) =>
                  el(
                    'span',
                    {
                      key: member.id,
                      className: 'mgc-deal-item',
                      'data-dead': String(member.alive === false),
                      'data-role': String(member.role ?? ''),
                      title: Array.isArray(member.notes) && member.notes.length > 0 ? member.notes.join('\n') : undefined,
                    },
                    el('span', { className: 'mgc-deal-name' }, member.name),
                    el('span', { className: 'mgc-deal-role' }, roleLabel(copy, member.role)),
                    member.word === null || member.word === undefined
                      ? null
                      : el('span', { className: 'mgc-deal-word' }, `「${String(member.word)}」`),
                    member.alive === false ? el('span', { className: 'mgc-deal-out' }, copy.outTag) : null,
                  ),
                ),
              ),
            ),
        el(
          'div',
          { className: 'mgc-flow', ref: flowRef },
          group.messages.length === 0
            ? el('p', { className: 'mgc-empty' }, copy.empty)
            : buildItems(group.messages).map((item) =>
                item.kind === 'workflow'
                  ? el(Workflow, { key: item.key, copy, steps: item.steps, onCopyPath: copyFile, copiedPath })
                  : el(Message, { key: item.message.id, copy, message: item.message, members: group.members, onCopyPath: copyFile, copiedPath, onOpenFile: openFile }),
              ),
          running
            ? el(
                'div',
                { className: 'mgc-msg' },
                el(
                  'div',
                  { className: 'mgc-avatar', style: { background: avatarOf(speaker?.name ?? '?').color } },
                  avatarOf(speaker?.name ?? '?').initial,
                ),
                el(
                  'div',
                  { className: 'mgc-body' },
                  el(
                    'div',
                    { className: 'mgc-who' },
                    speaker === null ? copy.running : `${speaker.name} ${livePhase(copy, group.live)}`,
                  ),
                  // A member that has already produced text is shown writing it,
                  // not as three blinking dots: that is what "processing" looks
                  // like in a real chat, and it proves the call did not stall.
                  group.live !== null && group.live !== undefined && readableText(group.live.text).length > 0
                    ? el(
                        'div',
                        { className: 'mgc-bubble mgc-writing' },
                        ...renderRich(readableText(group.live.text), group.members),
                        el('span', { className: 'mgc-caret' }),
                      )
                    : group.live !== null && group.live !== undefined && group.live.phase === 'tool'
                      ? el(
                          'div',
                          { className: 'mgc-step' },
                          el('span', { className: 'mgc-step-dot' }),
                          `🛠 ${group.live.toolName ?? ''} ${group.live.toolArgs ?? ''}`,
                        )
                      : el('div', { className: 'mgc-bubble mgc-typing' }, el('span'), el('span'), el('span')),
                ),
              )
            : null,
        ),
        el(
          'div',
          { className: 'mgc-bar' },
          // Pictures staged for the next message, with a way to drop them.
          attached.length === 0
            ? null
            : el(
                'div',
                { className: 'mgc-attached' },
                ...attached.map((image, at) =>
                  el(
                    'span',
                    { key: image.name + String(at), className: 'mgc-attached-item' },
                    el('img', { src: image.preview, alt: image.name }),
                    el(
                      'button',
                      {
                        type: 'button',
                        className: 'mgc-attached-x',
                        title: copy.removeImage,
                        onClick: () => setAttached((current) => current.filter((_, index) => index !== at)),
                      },
                      '×',
                    ),
                  ),
                ),
              ),
          el(
            'div',
            { className: 'mgc-bar-row' },
            // Attaching a picture: the room cannot paste from the clipboard across
            // browsers, so a file picker is the reliable path.
            el(
              'label',
              { className: 'mgc-attach', title: copy.attach },
              el('input', {
                type: 'file',
                accept: 'image/png,image/jpeg,image/webp,image/gif',
                multiple: true,
                hidden: true,
                disabled: running,
                onChange: (event) => pickImages(event.target.files),
              }),
              '🖼',
            ),
          el('textarea', {
            className: 'mgc-input',
            rows: 2,
            value: draft,
            placeholder: copy.composer,
            disabled: running,
            onChange: (event) => setDraft(event.target.value),
            onKeyDown: (event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                send();
              }
            },
          }),
          el(
            'button',
            { type: 'button', className: 'mgc-send', disabled: running || busy, onClick: send },
            copy.send,
          ),
          ),
        ),
        el(
          'div',
          { className: 'mgc-tools' },
          el(
            'button',
            { type: 'button', className: 'mgc-mini', disabled: running || busy, onClick: () => onContinue(1) },
            copy.keepGoing,
          ),
          el('button', { type: 'button', className: 'mgc-mini', disabled: !running, onClick: onStop }, copy.stop),
          el('button', { type: 'button', className: 'mgc-mini', disabled: running, onClick: onDelete }, copy.delete),
          el(
            'button',
            {
              type: 'button',
              className: 'mgc-mini',
              disabled: running || busy,
              'data-on': String(group.allowRebuttal !== false),
              title: copy.rebuttalHint,
              onClick: () => onRebuttal(group.allowRebuttal === false),
            },
            group.allowRebuttal === false ? copy.rebuttalOff : copy.rebuttalOn,
          ),
          group.game === null
            ? el(
                'button',
                {
                  type: 'button',
                  className: 'mgc-mini mgc-play',
                  disabled: running || busy,
                  onClick: () => onPlay(),
                },
                `🎲 ${copy.play}`,
              )
            : el(
                'button',
                { type: 'button', className: 'mgc-mini', disabled: running || busy, onClick: () => onRestart() },
                copy.restart,
              ),
          group.game === null
            ? null
            : el(
                'button',
                { type: 'button', className: 'mgc-mini', disabled: running || busy, onClick: () => onEndGame() },
                copy.endGame,
              ),
          group.game !== null && group.game.kind === 'werewolf'
            ? el(
                'button',
                {
                  type: 'button',
                  className: 'mgc-mini',
                  'data-on': String(group.auto === true),
                  title: copy.autoHint,
                  onClick: () => onAuto(group.auto !== true),
                },
                group.auto === true ? copy.autoOn : copy.autoOff,
              )
            : null,
          el(
            'button',
            {
              type: 'button',
              className: 'mgc-mini',
              disabled: running || busy,
              onClick: () => onAdd(),
            },
            `+ ${copy.addMembers}`,
          ),
          el(
            'button',
            { type: 'button', className: 'mgc-mini', onClick: () => setRoster(true) },
            `${copy.members} ${String(group.members.length)}`,
          ),
          el('span', { className: 'mgc-note' }, `${String(group.round)} ${copy.round} · ${copy.hint}`),
          error.length > 0
            ? el('p', { className: 'mgc-err', role: 'alert' }, error)
            : typeof group.error === 'string' && group.error.length > 0
              ? el('p', { className: 'mgc-err' }, group.error)
              : null,
        ),
        // The file reader lives in this component because that is where the
        // viewer state lives; rendering it from the screen shell read an
        // out-of-scope `viewer` and crashed the whole room.
        viewer === null
          ? null
          : el(FileSheet, { copy, viewer, onClose: () => setViewer(null), onCopyPath: copyFile }),
        roster === false
          ? null
          : el(RosterSheet, {
              copy,
              members: group.members,
              busy,
              onMute,
              onKick,
              onClose: () => setRoster(false),
            }),
      );
    }

    /**
     * The sheet that adds more models to an existing room.
     * @returns The sheet element.
     */
    /** The reader for one file a member named in the transcript. */
    function FileSheet(props) {
      const { copy, viewer, onClose, onCopyPath } = props;
      return el(
        'div',
        { className: 'mgc-pick-overlay', onClick: (event) => { if (event.target === event.currentTarget) onClose(); } },
        el(
          'div',
          { className: 'mgc-pick-card', role: 'dialog', 'aria-label': copy.fileTitle },
          el(
            'div',
            { className: 'mgc-pick-head' },
            el('h3', { className: 'mgc-title' }, copy.fileTitle),
            el('button', { type: 'button', className: 'mgc-tool-path', title: viewer.path, onClick: () => onCopyPath(viewer.path) }, viewer.path),
          ),
          el(
            'div',
            { className: 'mgc-pick-body' },
            viewer.loading
              ? el('p', { className: 'mgc-note' }, copy.fileLoading)
              : viewer.error.length > 0
                ? el('p', { className: 'mgc-note' }, viewer.error)
                : el('pre', { className: 'mgc-file-body' }, viewer.text),
          ),
          el(
            'div',
            { className: 'mgc-pick-foot' },
            viewer.truncated ? el('span', { className: 'mgc-note' }, copy.fileTruncated) : el('span', null),
            el('button', { type: 'button', className: 'mgc-mini', onClick: onClose }, copy.close),
          ),
        ),
      );
    }

    /** The roster: who is in the room, and the mute/kick controls for each. */
    function RosterSheet(props) {
      const { copy, members, busy, onMute, onKick, onClose } = props;
      return el(
        'div',
        { className: 'mgc-pick-overlay', onClick: (event) => { if (event.target === event.currentTarget) onClose(); } },
        el(
          'div',
          { className: 'mgc-pick-card', role: 'dialog', 'aria-label': copy.members },
          el(
            'div',
            { className: 'mgc-pick-head' },
            el('h3', { className: 'mgc-title' }, copy.members),
            el('p', { className: 'mgc-note' }, copy.membersHint),
          ),
          el(
            'div',
            { className: 'mgc-pick-body' },
            ...members.map((member) =>
              el(
                'div',
                { key: member.id, className: 'mgc-roster-row', 'data-muted': String(member.muted === true) },
                el('span', { className: 'mgc-roster-avatar', style: { background: avatarOf(member.name).color } }, avatarOf(member.name).initial),
                el(
                  'span',
                  { className: 'mgc-roster-main' },
                  el('span', { className: 'mgc-roster-name' }, member.name),
                  el('span', { className: 'mgc-roster-model' }, member.model),
                ),
                member.muted === true ? el('span', { className: 'mgc-roster-tag' }, copy.mutedTag) : null,
                el(
                  'button',
                  {
                    type: 'button',
                    className: 'mgc-mini',
                    disabled: busy,
                    onClick: () => onMute(member.id, member.muted !== true),
                  },
                  member.muted === true ? copy.unmute : copy.mute,
                ),
                el(
                  'button',
                  {
                    type: 'button',
                    className: 'mgc-mini mgc-danger',
                    disabled: busy || members.length <= 2,
                    title: members.length <= 2 ? copy.needTwo : copy.kick,
                    onClick: () => onKick(member.id),
                  },
                  copy.kick,
                ),
              ),
            ),
          ),
          el(
            'div',
            { className: 'mgc-pick-foot' },
            el('span', { className: 'mgc-note' }, `${String(members.length)} ${copy.people}`),
            el('button', { type: 'button', className: 'mgc-mini', onClick: onClose }, copy.close),
          ),
        ),
      );
    }

    function AddSheet(props) {
      const { copy, catalog, members, busy, onAdd, onClose } = props;
      const [picked, setPicked] = React.useState([]);
      const [error, setError] = React.useState('');

      // Models already in the room cannot be added a second time.
      const present = new Set(members.map((member) => `${member.provider}/${member.model}`));

      const toggle = (providerId, modelId) => {
        setError('');
        setPicked((current) => {
          const on = current.some((item) => item.provider === providerId && item.model === modelId);
          if (on) return current.filter((item) => !(item.provider === providerId && item.model === modelId));
          return [...current, { provider: providerId, model: modelId }];
        });
      };

      const submit = () => {
        if (picked.length === 0) {
          setError(copy.addNone);
          return;
        }
        onAdd(picked);
      };

      return el(
        'div',
        { className: 'mgc-pick-overlay' },
        el(
          'div',
          { className: 'mgc-pick-card', role: 'dialog', 'aria-label': copy.addTitle },
          el(
            'div',
            { className: 'mgc-pick-head' },
            el('p', { className: 'mgc-title' }, copy.addTitle),
            el('p', { className: 'mgc-note' }, `${String(members.length)} 人 · ${copy.pick}`),
            error.length > 0 ? el('p', { className: 'mgc-err', role: 'alert' }, error) : null,
          ),
          // The list is the only scrolling region: the card header and footer
          // stay put while a long provider list scrolls inside the viewport.
          el(
            'div',
            { className: 'mgc-pick-body' },
            catalog.length === 0
              ? el('p', { className: 'mgc-note' }, copy.pickEmpty)
              : catalog.map((provider) =>
                  el(
                    'div',
                    { key: provider.id },
                    el('span', { className: 'mgc-provider-name' }, provider.name),
                    provider.models.map((model) => {
                      const already = present.has(`${provider.id}/${model.id}`);
                      const on = picked.some((item) => item.provider === provider.id && item.model === model.id);
                      return el(
                        'label',
                        {
                          key: model.id,
                          className: 'mgc-pick-model',
                          'data-on': String(on),
                          'data-once': String(already),
                        },
                        el('input', {
                          type: 'checkbox',
                          checked: on,
                          disabled: already,
                          onChange: () => toggle(provider.id, model.id),
                        }),
                        el('span', null, model.name),
                        el('span', { className: 'mgc-pick-model-id' }, already ? copy.inRoom : model.id),
                      );
                    }),
                  ),
                ),
          ),
          el(
            'div',
            { className: 'mgc-pick-foot' },
            el(
              'button',
              { type: 'button', className: 'mgc-send', style: { height: '34px' }, disabled: busy, onClick: submit },
              copy.added,
            ),
            el('button', { type: 'button', className: 'mgc-mini', onClick: onClose }, copy.close),
            el('span', { className: 'mgc-note' }, `${String(picked.length)} 已选`),
          ),
        ),
      );
    }

    /** The full screen: rail, header, and either the create form or a room. */
    function Screen(props) {
      const { copy, onClose } = props;
      const [groups, setGroups] = React.useState([]);
      const [catalog, setCatalog] = React.useState([]);
      const [activeId, setActiveId] = React.useState(null);
      const [creating, setCreating] = React.useState(false);
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState('');
      /** Which game is being picked in the inline picker, or null when closed. */
      const [picking, setPicking] = React.useState(null);
      /** Whether the add-models sheet is open. */
      const [adding, setAdding] = React.useState(false);

      React.useEffect(() => {
        let live = true;
        let timer;
        const poll = async () => {
          try {
            const response = await fetch(ROUTE, { credentials: 'include' });
            if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
            const body = await response.json();
            if (!live) return;
            const next = Array.isArray(body.groups) ? body.groups : [];
            setGroups(next);
            setActiveId((current) => {
              if (current !== null && next.some((group) => group.id === current)) return current;
              return next.length > 0 ? next[next.length - 1].id : null;
            });
          } catch {
            // The next poll retries; the last transcript stays on screen.
          } finally {
            if (live) timer = window.setTimeout(() => void poll(), POLL_MS);
          }
        };
        void poll();
        return () => {
          live = false;
          window.clearTimeout(timer);
        };
      }, []);

      React.useEffect(() => {
        let live = true;
        void (async () => {
          try {
            const body = await call('catalog', {});
            if (live) setCatalog(Array.isArray(body.providers) ? body.providers : []);
          } catch {
            if (live) setCatalog([]);
          }
        })();
        return () => {
          live = false;
        };
      }, []);

      React.useEffect(() => {
        const onKey = (event) => {
          if (event.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, [onClose]);

      const group = groups.find((candidate) => candidate.id === activeId) ?? null;

      const run = async (operation) => {
        setBusy(true);
        setError('');
        try {
          await operation();
        } catch (failure) {
          setError(String(failure?.message ?? failure));
        } finally {
          setBusy(false);
        }
      };

      const createRoom = (input) =>
        run(async () => {
          const body = await call('create', input);
          setCreating(false);
          setActiveId(body.group?.id ?? null);
        });

      /** Start one game in the open room. */
      const startGame = (kind) =>
        run(async () => {
          setPicking(null);
          await call('play', { groupId: group.id, kind });
        });

      return el(
        'div',
        {
          className: 'mgc-screen',
          onMouseDown: (event) => {
            if (event.target === event.currentTarget) onClose();
          },
        },
        el(
          'section',
          { className: 'mgc-room', role: 'dialog', 'aria-modal': 'true', 'aria-label': copy.room },
          el(
            'header',
            { className: 'mgc-topbar' },
            el('div', { className: 'mgc-topbar-main' },
              el('h2', { className: 'mgc-room-title' }, group === null || creating ? copy.room : group.title),
              el('p', { className: 'mgc-room-sub' },
                group === null || creating
                  ? copy.sub
                  : `${String(group.members.length)} ${copy.sub} · ${
                      group.status === 'running' ? copy.running : group.status === 'error' ? copy.failed : copy.idle
                    }`,
              ),
            ),
            el('button', { type: 'button', className: 'mgc-top-btn', onClick: onClose }, copy.close),
          ),
          el(
            'div',
            { className: 'mgc-split' },
            el(
              'nav',
              { className: 'mgc-rail' },
              groups.map((candidate) =>
                el(
                  'button',
                  {
                    key: candidate.id,
                    type: 'button',
                    className: 'mgc-rail-item',
                    'data-on': String(candidate.id === activeId && !creating),
                    onClick: () => {
                      setCreating(false);
                      setActiveId(candidate.id);
                      setError('');
                    },
                  },
                  el(
                    'div',
                    { className: 'mgc-avatar', style: { background: avatarOf(candidate.title).color, width: 28, height: 28, fontSize: 13 } },
                    avatarOf(candidate.title).initial,
                  ),
                  el('span', { className: 'mgc-rail-name' }, candidate.title),
                  candidate.status === 'running' ? el('span', { className: 'mgc-live', 'aria-hidden': true }) : null,
                ),
              ),
              el(
                'button',
                {
                  type: 'button',
                  className: 'mgc-rail-item mgc-rail-new',
                  'data-on': String(creating),
                  onClick: () => {
                    setCreating(true);
                    setError('');
                  },
                },
                `+ ${copy.newGroup}`,
              ),
            ),
            creating || groups.length === 0
              ? el(CreateForm, {
                  copy,
                  catalog,
                  busy,
                  onCreate: createRoom,
                  onCancel: () => {
                    if (groups.length > 0) setCreating(false);
                    else onClose();
                  },
                })
              : group === null
                ? el('div', { className: 'mgc-main' }, el('p', { className: 'mgc-empty' }, copy.noGroups))
                : el(Room, {
                    copy,
                    group,
                    busy,
                    error,
                    onSend: (text, images) =>
                  run(async () => {
                    await call('send', {
                      groupId: group.id,
                      text,
                      images: Array.isArray(images)
                        ? images.map((image) => ({ data: image.data, mediaType: image.mediaType, name: image.name }))
                        : [],
                    });
                  }),
                    onContinue: (rounds) =>
                      run(async () => { await call('continue', { groupId: group.id, rounds }); }),
                    onStop: () => run(async () => { await call('stop', { groupId: group.id }); }),
                    onRebuttal: (enabled) =>
                      run(async () => { await call('rebuttal', { groupId: group.id, enabled }); }),
                    onRestart: () =>
                      run(async () => { await call('restart', { groupId: group.id, kind: group.kind }); }),
                    onPlay: () => setPicking((current) => (current === null ? 'picker' : null)),
                    onEndGame: () => run(async () => { await call('endGame', { groupId: group.id }); }),
                    onAdd: () => setAdding(true),
                    onAuto: (enabled) => run(async () => { await call('auto', { groupId: group.id, enabled }); }),
                    onMute: (memberId, muted) =>
                      run(async () => { await call('mute', { groupId: group.id, memberId, muted }); }),
                    onKick: (memberId) =>
                      run(async () => { await call('kick', { groupId: group.id, memberId }); }),
                    onDelete: () =>
                      run(async () => {
                        await call('delete', { groupId: group.id });
                        setActiveId(null);
                      }),
                  }),
            ),
            // The game picker floats over the room, so it is rendered outside
            // the split and closes on its own selection.
            picking === null
              ? null
              : el(
                  'div',
                  { className: 'mgc-pick-overlay' },
                  el(
                    'div',
                    { className: 'mgc-pick-card', role: 'dialog', 'aria-label': copy.play },
                    el(
                      'div',
                      { className: 'mgc-pick-head' },
                      el('p', { className: 'mgc-title' }, copy.play),
                      el('p', { className: 'mgc-note' }, copy.reveal),
                    ),
                    el(
                      'div',
                      { className: 'mgc-pick-body' },
                      KINDS.map((id) =>
                        el(
                          'button',
                          { key: id, type: 'button', className: 'mgc-pick-row', onClick: () => startGame(id) },
                          el('span', { className: 'mgc-pick-name' }, copy[KIND_LABEL[id]]),
                          el('span', { className: 'mgc-pick-hint' }, copy[KIND_HINT[id]]),
                        ),
                      ),
                    ),
                    el(
                      'div',
                      { className: 'mgc-pick-foot' },
                      el(
                        'button',
                        {
                          type: 'button',
                          className: 'mgc-mini',
                          onClick: () => setPicking(null),
                        },
                        copy.close,
                      ),
                    ),
                  ),
                ),
            adding && group !== null
              ? el(AddSheet, {
                  copy,
                  catalog,
                  members: group.members,
                  busy,
                  onAdd: (participants) =>
                    run(async () => {
                      await call('addMembers', { groupId: group.id, participants });
                      setAdding(false);
                    }),
                  onClose: () => setAdding(false),
                })
              : null,
        ),
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const dictOf = (localeId) => dictFor(localeId);

        for (const locale of ctx.locale.getLocale().locales) {
          ctx.effect(
            () => ctx.locale.register('model-group-chat', locale.id, dictOf(locale.id)),
            `model-group-chat: locale ${locale.id}`,
          );
        }

        ctx.effect(() => {
          const tag = document.createElement('style');
          tag.dataset.plugin = 'model-group-chat';
          tag.textContent = CSS;
          document.head.append(tag);
          return () => tag.remove();
        }, 'model-group-chat: styles');

        /** The active locale id, read at call time. */
        const locale = () => ctx.locale.getLocale().active;

        /** Whether the room is open, shared between the launcher and the screen. */
        let open = false;
        const watchers = new Set();
        const setOpen = (next) => {
          open = next;
          for (const watcher of watchers) watcher();
        };

        ctx.slots.inject('conversation.input.left', () =>
          ctx.slots.register(
            { name: 'conversation.input.left', id: 'model-group-chat', order: 30, label: () => dictOf(locale()).launcher },
            function LauncherEntry() {
              return el(Launcher, { locale: locale(), onOpen: () => setOpen(true) });
            },
          ),
        );

        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register(
            { name: 'shell.overlay', id: 'model-group-chat-room', order: 90 },
            function ScreenEntry() {
              const [, force] = React.useReducer((value) => value + 1, 0);
              React.useEffect(() => {
                watchers.add(force);
                return () => watchers.delete(force);
              }, []);
              // The overlay layer is click-through; the screen opts itself back in.
              if (!open) return null;
              return el('div', { style: { pointerEvents: 'auto' } },
                el(Screen, { copy: dictOf(locale()), onClose: () => setOpen(false) }),
              );
            },
          ),
        );
      },
    };
  },
});
