const list = document.querySelector('ul');
const editor = document.querySelector('textarea');
const mirror = document.querySelector('.mirror');
const caret = document.querySelector('.caret');
const marker = document.createElement('span');
const storageKey = 'sdelai.tasks.v1';
const tasks = [];
const rows = new Map();

function showDate() {
  const date = new Date();
  const label = date.toLocaleDateString('ru-RU', {
    weekday: 'long', day: 'numeric', month: 'long'
  });
  document.querySelector('time').textContent = label[0].toUpperCase() + label.slice(1);
  const tomorrow = new Date(date);
  tomorrow.setHours(24, 0, 0, 0);
  setTimeout(showDate, tomorrow - date);
}

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(tasks));
  } catch {
    document.querySelector('p').hidden = false;
  }
}

// A hidden copy of the input positions the wide caret even on wrapped lines.
function positionCaret() {
  const index = editor.selectionStart;
  mirror.replaceChildren(editor.value.slice(0, index), marker, editor.value.slice(index), '\u200b');
  caret.hidden = index !== editor.selectionEnd;
  caret.style.left = marker.offsetLeft + 'px';
  caret.style.top = Math.floor(marker.offsetTop / 52) * 52 + 'px';
}

function submit() {
  const title = editor.value.trim();
  editor.value = '';
  positionCaret();
  if (!title) return;
  const task = {title, done: false};
  tasks.push(task);
  addRow(task);
  save();
  editor.scrollIntoView({block: 'nearest'});
}

editor.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.isComposing) return;
  event.preventDefault();
  submit();
});
editor.addEventListener('beforeinput', event => {
  if (event.inputType === 'insertLineBreak') {
    event.preventDefault();
    submit();
  }
});
editor.addEventListener('input', positionCaret);
editor.addEventListener('focus', positionCaret);
document.addEventListener('selectionchange', positionCaret);
document.addEventListener('click', event => {
  if (!event.target.closest('li, textarea') && getSelection().isCollapsed) editor.focus();
});
document.addEventListener('keydown', event => {
  if (event.target !== editor && event.key.length === 1 && event.key !== ' ' &&
      !event.ctrlKey && !event.altKey && !event.metaKey) editor.focus();
});

// Each visual line gets its own stroke, with 16 px before and 8 px after the text.
function measure(row) {
  const text = row.querySelector('span');
  const layer = row.querySelector('.lines');
  const rects = [...text.getClientRects()];
  layer.replaceChildren();
  let longest = 0;
  for (const rect of rects) {
    if (!rect.width) continue;
    const line = document.createElement('i');
    line.style.top = Math.floor((rect.top - row.getBoundingClientRect().top) / 52) * 52 + 25 + 'px';
    line.style.width = Math.ceil(rect.width) + 24 + 'px';
    layer.append(line);
    longest = Math.max(longest, rect.width);
  }
  rows.set(row, longest + 24);
}

function addRow(task) {
  const row = document.querySelector('template').content.firstElementChild.cloneNode(true);
  const handle = row.querySelector('button');
  row.querySelector('span').textContent = task.title;
  list.append(row);
  measure(row);

  function reflect() {
    row.classList.toggle('done', task.done);
    handle.setAttribute('aria-pressed', String(task.done));
    handle.setAttribute('aria-label', 'Выполнено — ' + task.title);
  }
  function toggle() {
    task.done = !task.done;
    reflect();
    save();
  }
  reflect();

  let drag = null;
  handle.addEventListener('pointerdown', event => {
    if (task.done || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    drag = {id: event.pointerId, start: event.clientX};
    row.classList.add('drawing');
    row.style.setProperty('--progress', 8 / rows.get(row));
  });
  handle.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const distance = Math.max(0, event.clientX - drag.start);
    row.style.setProperty('--progress', Math.min(1, (distance + 8) / rows.get(row)));
  });
  function finish(event) {
    if (drag?.id !== event.pointerId) return;
    const distance = event.clientX - drag.start;
    drag = null;
    row.classList.remove('drawing');
    row.style.removeProperty('--progress');
    if (event.type === 'pointerup' && distance >= Math.min(64, rows.get(row) / 2)) toggle();
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    handle.addEventListener(type, finish);
  }
  // Pointer capture also generates a click after a drag. Only undo on a fresh press.
  let undo = false;
  handle.addEventListener('pointerdown', () => { undo = task.done; });
  handle.addEventListener('click', event => {
    if (!event.detail || (undo && task.done)) toggle();
    undo = false;
  });
}

showDate();
try {
  const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
  for (const task of saved) {
    if (typeof task?.title === 'string') tasks.push(task);
  }
} catch {
  document.querySelector('p').hidden = false;
}
tasks.forEach(addRow);
positionCaret();
window.addEventListener('resize', () => {
  positionCaret();
  rows.forEach((width, row) => measure(row));
});
