const accountBar = document.createElement('aside');
accountBar.innerHTML = '<span role="status"></span> <label>Импорт<input type="file" accept=".json" hidden></label> <button>Выйти</button>';
document.querySelector('main').prepend(accountBar);
const statusLine = accountBar.querySelector('span');
const logout = accountBar.querySelector('button');
const upload = accountBar.querySelector('input');
const queue = [];
let owner;
let busy = false;
let refreshing = false;
let version = 0;
let dragging = false;
document.addEventListener('pointerdown', () => dragging = true);
for (const event of ['pointerup','pointercancel']) document.addEventListener(event, () => dragging = false);

async function api(path, body) {
  const response = await fetch('/api/'+path,body ? {
    method:'POST', headers:{'Content-Type':'application/json','X-Sdelai':'1'},
    body: JSON.stringify({...body,owner:owner?.id}),signal:AbortSignal.timeout(10000)
  } : {signal:AbortSignal.timeout(10000)});
  if (response.status===401) {
    location.reload();
    throw new Error('Войди снова');
  }
  if (!response.ok) throw new Error('Ошибка сохранения');
  return response.json();
}

function enqueue(change) {
  version++;
  queue.push(change);
  flush();
}

async function flush() {
  if (busy || !queue.length) return;
  busy = true;
  logout.disabled = true;
  statusLine.textContent = 'Сохраняю…';
  try {
    while (queue.length) {
      await api('task',queue[0]);
      queue.shift();
    }
    statusLine.textContent = owner.name;
  } catch {
    statusLine.textContent = 'Не сохранено · повторяю';
  } finally {
    busy = false;
    logout.disabled = !!queue.length;
  }
}

async function refresh() {
  if (queue.length) return flush();
  if (refreshing) return;
  refreshing = true;
  const before = version;
  try {
    const data = await api('tasks');
    if (owner && owner.id!==data.user.id) return location.reload();
    if (before!==version || queue.length) return;
    if (!owner) {
      owner = data.user;
      editor.disabled = false;
      editor.maxLength = 8000;
      upload.disabled = false;
    }
    statusLine.textContent = owner.name;
    if (dragging || list.contains(document.activeElement)) return;
    if (JSON.stringify(tasks)!==JSON.stringify(data.tasks)) {
      list.replaceChildren();
      rows.clear();
      tasks.length = 0;
      for (const task of data.tasks) {
        tasks.push(task);
        addRow(task);
      }
    }
  } catch {
    if (!queue.length) statusLine.textContent = 'Нет связи';
  } finally {
    refreshing = false;
  }
}

logout.onclick = async () => {
  if (queue.length) return;
  try {
    await api('logout',{});
    location.reload();
  } catch { statusLine.textContent = 'Не удалось выйти'; }
};
upload.onchange = async () => {
  const file = upload.files[0];
  if (!file) return;
  upload.value = '';
  try {
    const items = JSON.parse(await file.text());
    if (!Array.isArray(items) || !items.length || items.length>2000 ||
        items.some(t=>typeof t?.title!=='string' || !t.title.trim() || t.title.length>8000)) throw new Error();
    if (!confirm('Добавить задач в список: '+items.length+'?')) return;
    for (const item of items) {
      const task = {id:crypto.randomUUID(),title:item.title,done:!!item.done};
      tasks.push(task);
      addRow(task);
      enqueue({...task});
    }
  } catch { alert('Нужен JSON со списком задач «Сделай».'); }
};
window.addEventListener('beforeunload',event=>{
  if (queue.length) {
    event.preventDefault();
    event.returnValue = true;
  }
});
window.family = {
  save(task,field) {
    enqueue(field ? {id:task.id,[field]:task[field]} : {...task});
  },
  async start() {
    editor.disabled = true;
    upload.disabled = true;
    await refresh();
    if (owner && !tasks.length) editor.focus();
    setInterval(()=>{ if (!document.hidden || queue.length) refresh(); },5000);
    window.addEventListener('focus',refresh);
    window.addEventListener('pageshow',event=>{if(event.persisted) location.reload();});
  }
};
