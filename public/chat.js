const names = { codex: 'Codex', claude: 'Claude Code', gemini: 'Antigravity CLI', user: 'あなた' };
const initials = { codex: 'C', claude: 'A', gemini: 'G', user: '私' };
const $ = selector => document.querySelector(selector);
const form = $('#composer');
const draft = $('#draft');
const send = $('#send');
const sendLabel = $('#send-label');
const stop = $('#stop');
const list = $('#messages');
const liveMessage = $('#live-message');
const notice = $('#notice');
const conversation = $('.conversation');
const statusText = $('#status');
const roomStatus = $('.room-status');
const participants = document.querySelectorAll('[data-mention]');
const attach = $('#attach');
const fileInput = $('#attachment-input');
const attachmentList = $('#attachments');
const rounds = $('#rounds');
const mediaTypes = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  webp: 'image/webp', pdf: 'application/pdf',
};
function mediaType(file) {
  const extension = file.name.split('.').at(-1).toLowerCase();
  return Object.hasOwn(mediaTypes, extension) ? mediaTypes[extension] :
    Object.values(mediaTypes).find(type => type === file.type);
}
let attachments = [];
let readingFiles = false;
let sending = false;
let active = null;
let atLeastOneRefresh = false;
let liveEntry;
let liveText;
const formatTime = new Intl.DateTimeFormat('ja-JP', { hour: '2-digit', minute: '2-digit', hour12: false });

function entry(message) {
  const row = document.createElement('article');
  row.className = 'entry';
  row.dataset.author = message.author;
  row.dataset.kind = message.kind;
  const avatar = document.createElement('span');
  avatar.className = `avatar ${message.author}`;
  avatar.textContent = initials[message.author];
  avatar.setAttribute('aria-hidden', 'true');
  const content = document.createElement('div');
  content.className = 'entry-copy';
  const meta = document.createElement('div');
  meta.className = 'entry-meta';
  const name = document.createElement('strong');
  name.textContent = names[message.author];
  const time = document.createElement('time');
  time.dateTime = message.at;
  time.textContent = formatTime.format(new Date(message.at));
  meta.append(name, time);
  if (message.round) {
    const round = document.createElement('small');
    const labels = { error: '応答エラー', live: '回答中', interrupted: '割り込みで中断' };
    const label = labels[message.kind];
    round.textContent = `第${message.round}ラウンド${label ? ` · ${label}` : ''}`;
    meta.append(round);
  }
  const text = document.createElement('p');
  text.className = 'entry-text';
  text.textContent = message.text;
  content.append(meta);
  if (message.text || message.kind === 'live') content.append(text);
  if (message.attachments?.length) {
    const files = document.createElement('ul');
    files.className = 'attachment-list sent-attachments';
    files.setAttribute('aria-label', '送信済みの添付ファイル');
    for (const file of message.attachments) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = file.url;
      link.download = file.name;
      if (file.type === 'image') {
        const preview = document.createElement('img');
        preview.src = file.url + '/preview';
        preview.alt = '';
        preview.loading = 'lazy';
        link.append(preview);
      }
      link.append(file.name + (file.type === 'pdf' ? ` · ${file.pages}ページ` : ''));
      item.append(link);
      files.append(item);
    }
    content.append(files);
  }
  row.append(avatar, content);
  return row;
}

async function request(path, body) {
  const response = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || '通信に失敗しました。');
  return result;
}

function updateControls() {
  send.disabled = sending || readingFiles;
  attach.disabled = sending || readingFiles;
  rounds.disabled = Boolean(active);
  sendLabel.textContent = active ? '割り込む' : '送信';
  draft.placeholder = active ? '質問を追加、または @ で次の回答者を指定…' : 'メッセージを入力、または @ で相手を指定…';
  stop.hidden = !active;
  stop.disabled = Boolean(active?.stopping);
  roomStatus.dataset.state = active?.stopping ? 'stopping' : active ? 'active' : 'ready';
  statusText.textContent = active?.stopping ? '回答を停止しています…' : active?.waiting
    ? `${names[active.speaker]} の回答を準備中…` : active
    ? `${names[active.speaker]} が回答中 · ${active.round}/${active.rounds}ラウンド`
    : 'メッセージを送信できます';
  for (const button of participants) {
    button.classList.toggle('speaking', !active?.stopping && !active?.waiting && active?.speaker === button.dataset.mention);
  }
}

function isNearBottom() {
  return conversation.scrollHeight - conversation.scrollTop - conversation.clientHeight < 100;
}

function renderState(state) {
  const follow = !atLeastOneRefresh || isNearBottom();
  for (const message of state.messages.slice(list.childElementCount)) list.append(entry(message));
  $('#empty').hidden = state.messages.length > 0;
  active = state.active;
  if (active && !active.stopping && !active.waiting) {
    if (liveEntry?.dataset.startedAt !== active.startedAt || liveEntry?.dataset.author !== active.speaker) {
      liveEntry = entry({
        author: active.speaker, text: active.draft, kind: 'live',
        round: active.round, at: active.startedAt,
      });
      liveEntry.dataset.startedAt = active.startedAt;
      liveMessage.replaceChildren(liveEntry);
      liveText = liveEntry.querySelector('.entry-text');
    } else {
      liveText.textContent = active.draft;
    }
  } else {
    liveMessage.replaceChildren();
    liveEntry = null;
    liveText = null;
  }
  if (follow) conversation.scrollTop = conversation.scrollHeight;
  atLeastOneRefresh = true;
  if (state.error) notice.textContent = state.error;
  updateControls();
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const text = draft.value.trim();
  if ((!text && !attachments.length) || sending || readingFiles) return;
  sending = true;
  notice.textContent = '';
  updateControls();
  try {
    await request('/api/chat', { text, rounds: Number(rounds.value), attachments });
    if (draft.value.trim() === text) draft.value = '';
    attachments = [];
    renderAttachments();
    conversation.scrollTop = conversation.scrollHeight;
  } catch (error) {
    notice.textContent = error.message;
  } finally {
    sending = false;
    updateControls();
  }
});

function renderAttachments() {
  attachmentList.replaceChildren();
  attachmentList.hidden = !attachments.length;
  attachments.forEach((file, index) => {
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = file.name + (file.mime === 'application/pdf' ? ' · PDF' : file.mime ? ' · 画像' : '');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `${file.name} を削除`);
    remove.disabled = sending || readingFiles;
    remove.addEventListener('click', () => {
      if (sending || readingFiles) return;
      attachments.splice(index, 1);
      renderAttachments();
      attach.focus();
    });
    item.append(name, remove);
    attachmentList.append(item);
  });
}

attach.addEventListener('click', () => fileInput.click());
function encodeFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

fileInput.addEventListener('change', async () => {
  const files = [...fileInput.files];
  fileInput.value = '';
  if (!files.length) return;
  if (files.length + attachments.length > 3) {
    notice.textContent = '1メッセージに添付できるファイルは3個までです。';
    return;
  }
  const media = item => item.mime || mediaType(item);
  const combined = [...attachments, ...files];
  const mediaBytes = combined.filter(media).reduce((sum, file) => sum + file.size, 0);
  const textBytes = combined.filter(file => !media(file)).reduce((sum, file) => sum + file.size, 0);
  if (combined.some(file => file.size > (media(file) ? 8 * 1024 ** 2 : 24_000)) ||
      mediaBytes > 12 * 1024 ** 2 || textBytes > 48_000) {
    notice.textContent = '画像と PDF は1ファイル8 MiB、合計12 MiBまでです。テキストは1ファイル24 KB、合計48 KBまでです。';
    return;
  }
  readingFiles = true;
  updateControls();
  renderAttachments();
  notice.textContent = '';
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const loaded = await Promise.all(files.map(async file => {
      const mime = mediaType(file);
      if (mime) return { name: file.name, mime, data: await encodeFile(file), size: file.size };
      const text = decoder.decode(await file.arrayBuffer());
      if (!text.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) throw new Error('invalid text');
      return { name: file.name, text, size: file.size };
    }));
    attachments.push(...loaded);
  } catch {
    notice.textContent = 'PNG、JPEG、WebP、PDF、または内容のある UTF-8 テキストを選んでください。';
  } finally {
    readingFiles = false;
    updateControls();
    renderAttachments();
  }
});

draft.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault();
    form.requestSubmit();
  }
});

stop.addEventListener('click', async () => {
  stop.disabled = true;
  try {
    await request('/api/stop', {});
  } catch (error) {
    notice.textContent = error.message;
    updateControls();
  }
});

for (const button of participants) {
  button.addEventListener('click', () => {
    const start = draft.selectionStart;
    const prefix = start > 0 && !/\s/.test(draft.value[start - 1]) ? ' ' : '';
    draft.setRangeText(`${prefix}@${button.dataset.mention} `, start, draft.selectionEnd, 'end');
    draft.focus();
  });
}
$('#example').addEventListener('click', () => {
  draft.value = 'ブックマークを整理するツールを考えています。最初に作るべき機能を一つずつ提案し、他の案で見落とされている利用場面も教えてください。';
  draft.focus();
});

const events = new EventSource('/api/events');
events.addEventListener('state', event => renderState(JSON.parse(event.data)));
events.addEventListener('draft', event => {
  if (!liveText) return;
  const follow = isNearBottom();
  liveText.textContent = JSON.parse(event.data);
  if (follow) conversation.scrollTop = conversation.scrollHeight;
});
events.addEventListener('error', () => {
  roomStatus.dataset.state = 'offline';
  statusText.textContent = 'ローカルサーバーに接続できません。再接続しています…';
});
