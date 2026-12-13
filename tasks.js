const list = document.querySelector('ul');
const editor = document.querySelector('textarea');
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

function save(task, field) {
  if (window.family) return family.save(task, field);
  try {
    localStorage.setItem(storageKey, JSON.stringify(tasks));
  } catch {
    console.warn('Список доступен только на этой странице.');
  }
}

// A hidden copy of the input positions the wide caret even on wrapped lines.
function positionCaret() {
  const field = document.activeElement;
  if (!(field instanceof HTMLTextAreaElement)) return;
  const mirror = field.previousElementSibling;
  const caret = field.nextElementSibling;
  const index = field.selectionStart;
  mirror.replaceChildren(field.value.slice(0, index), marker, field.value.slice(index), '\u200b');
  caret.hidden = index !== field.selectionEnd;
  caret.style.left = marker.offsetLeft + 'px';
  caret.style.top = Math.floor(marker.offsetTop / 52) * 52 + 'px';
  for (const animation of caret.getAnimations()) animation.currentTime = 0;
}

function submit() {
  const title = editor.value.trim();
  editor.value = '';
  positionCaret();
  if (!title) {
    if (tasks.length) editor.blur();
    return;
  }
  const task = {title, done: false};
  if (window.family) task.id = crypto.randomUUID();
  tasks.push(task);
  addRow(task);
  save(task);
  editor.scrollIntoView({block: 'nearest'});
}

function accept(event) {
  event.preventDefault();
  if (event.target === editor) submit();
  else event.target.blur();
}

document.addEventListener('keydown', event => {
  const field = event.target;
  if (!(field instanceof HTMLTextAreaElement) || event.isComposing) return;
  if (event.key === 'Enter') accept(event);
  if (event.key === 'Escape' && field !== editor) {
    field.value = field.defaultValue;
    field.blur();
  }
});
document.addEventListener('beforeinput', event => {
  if (event.inputType === 'insertLineBreak' && !event.isComposing) accept(event);
});
document.addEventListener('input', positionCaret);
document.addEventListener('focusin', positionCaret);
document.addEventListener('pointerup', positionCaret);
document.addEventListener('selectionchange', positionCaret);
document.addEventListener('click', event => {
  if (!event.target.closest('li, textarea, aside') && getSelection().isCollapsed) editor.focus();
});
document.addEventListener('keydown', event => {
  if (!(event.target instanceof HTMLTextAreaElement) && event.key.length === 1 && event.key !== ' ' &&
      !event.ctrlKey && !event.altKey && !event.metaKey) editor.focus();
});

// Extend each visual line by 16 px at both ends.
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
    line.style.width = rect.width + 32 + 'px';
    layer.append(line);
    longest = Math.max(longest, rect.width);
  }
  rows.set(row, longest + 32);
}

function addRow(task) {
  const row = document.querySelector('template').content.firstElementChild.cloneNode(true);
  const handle = row.querySelector('button');
  const text = row.querySelector('span');
  text.textContent = task.title;
  const field = editor.cloneNode(false);
  field.defaultValue = task.title;
  field.value = task.title;
  field.setAttribute('aria-label', 'Редактировать задачу');
  text.after(field, editor.nextElementSibling.cloneNode(false));
  field.addEventListener('blur', () => {
    const title = field.value.trim() || task.title;
    const changed = title !== task.title;
    task.title = title;
    text.textContent = title;
    field.value = field.defaultValue = title;
    measure(row);
    if (changed) {
      reflect();
      save(task, 'title');
    }
  });
  list.append(row);
  measure(row);

  function reflect() {
    row.classList.toggle('done', task.done);
    handle.setAttribute('aria-pressed', String(task.done));
    handle.setAttribute('aria-label', 'Выполнено — ' + task.title);
  }
  function toggle() {
    row.classList.remove('undo-preview');
    task.done = !task.done;
    reflect();
    save(task, 'done');
  }
  reflect();

  // Preview undo only when the pointer enters an already completed task's handle.
  handle.addEventListener('pointerenter', event => {
    if (task.done && event.pointerType !== 'touch') row.classList.add('undo-preview');
  });
  handle.addEventListener('pointerleave', () => row.classList.remove('undo-preview'));

  let drag = null;
  handle.addEventListener('pointerdown', event => {
    if (task.done || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    if (document.activeElement instanceof HTMLTextAreaElement) document.activeElement.blur();
    handle.setPointerCapture(event.pointerId);
    drag = {id: event.pointerId, start: event.clientX, moved: false};
    row.classList.remove('stretched');
    row.classList.add('drawing');
    row.style.setProperty('--progress', 16 / rows.get(row));
  });
  handle.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const distance = event.clientX - drag.start;
    if (Math.abs(distance) > 4) drag.moved = true;
    const width = rows.get(row);
    const length = Math.max(0, distance) + 16;
    // Resistance grows as the stroke stretches past the end of the task.
    const limit = Math.max(1, Math.min(60, document.documentElement.clientWidth -
      row.getBoundingClientRect().left + 16 - width));
    const extra = Math.max(0, length - width);
    const stretch = limit * extra / (limit + extra);
    row.style.setProperty('--progress', (Math.min(length, width) + stretch) / width);
  });
  function finish(event) {
    if (drag?.id !== event.pointerId) return;
    const distance = event.clientX - drag.start;
    const click = !drag.moved && Math.abs(distance) <= 4;
    const width = rows.get(row);
    row.classList.toggle('stretched', distance + 16 > width);
    drag = null;
    row.classList.remove('drawing');
    row.style.removeProperty('--progress');
    if (event.type === 'pointerup' && (click || distance >= Math.min(64, width / 2))) toggle();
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
if (window.family) {
  family.start();
} else {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
    for (const task of saved) {
      if (typeof task?.title === 'string') tasks.push(task);
    }
  } catch {
    console.warn('Не удалось загрузить сохранённые задачи.');
  }
  tasks.forEach(addRow);
  if (!tasks.length) editor.focus({preventScroll: true});
  positionCaret();
}
window.addEventListener('resize', () => {
  positionCaret();
  rows.forEach((width, row) => measure(row));
});
