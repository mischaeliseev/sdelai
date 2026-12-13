const find = selector => document.querySelector(selector);
const dialog = find('dialog');
const form = find('form');
const filters = [...document.querySelectorAll('[aria-pressed]')];
const colors = {Работа:'#375ef3', Личное:'#f63719', Учёба:'#9863da', Дом:'#219960'};
const key = 'poryadok.tasks.v1';
let tasks = [
  {title:'Подготовить презентацию', category:'Работа'},
  {title:'Записаться на тренировку', category:'Личное'},
  {title:'Разобраться с основами Git', category:'Учёба'},
  {title:'Купить продукты на неделю', category:'Дом'},
  {title:'Ответить на письма', category:'Работа', done:true},
  {title:'Прочитать 20 страниц', category:'Личное', done:true}
];
let filter = 0;
let editing = null;

try {
  tasks = JSON.parse(localStorage.getItem(key)) ?? tasks;
} catch {
  find('#warning').hidden = false;
}

function save() {
  try {
    localStorage.setItem(key, JSON.stringify(tasks));
  } catch {
    find('#warning').hidden = false;
  }
  render();
}

function render() {
  const done = tasks.filter(task => task.done).length;
  const counts = [tasks.length, tasks.length - done, done];
  find('output').textContent = done + ' из ' + tasks.length;
  find('.track div').style.width = 100 * done / (tasks.length || 1) + '%';
  filters.forEach((button, i) => {
    button.setAttribute('aria-pressed', i === filter);
    button.querySelector('span').textContent = counts[i];
  });
  const list = find('ul');
  list.replaceChildren();
  tasks.forEach((task, i) => {
    if ((filter === 1 && task.done) || (filter === 2 && !task.done)) return;
    const row = find('template').content.firstElementChild.cloneNode(true);
    row.querySelector('small').textContent = String(i + 1).padStart(2,'0');
    row.querySelector('b').textContent = task.title;
    const check = row.querySelector('input');
    check.checked = !!task.done;
    check.onchange = () => {
      task.done = check.checked;
      save();
      if (!filter) list.children[i].querySelector('input').focus({preventScroll:true});
    };
    const tag = row.querySelector('.tag');
    tag.textContent = task.category;
    tag.style.setProperty('--dot', colors[task.category]);
    const edit = row.querySelector('button');
    edit.setAttribute('aria-label','Изменить задачу «' + task.title + '»');
    edit.onclick = () => openEditor(task);
    list.append(row);
  });
  if (!counts[filter]) {
    const message = document.createElement('p');
    message.textContent = ['Добавьте первую задачу','Активных задач нет','Пока нет выполненных задач'][filter];
    list.append(message);
  }
}

function openEditor(task) {
  editing = task;
  find('h2').textContent = task ? 'Изменить задачу' : 'Новая задача';
  form.elements.task.value = task?.title ?? '';
  form.elements.category.value = task?.category ?? 'Личное';
  find('#remove').hidden = !task;
  dialog.showModal();
}

filters.forEach((button, i) => button.onclick = () => {
  filter = i;
  render();
});
find('#add').onclick = () => openEditor(null);
find('#cancel').onclick = () => dialog.close();
find('#remove').onclick = () => {
  if (!confirm('Удалить задачу «' + editing.title + '»?')) return;
  tasks = tasks.filter(task => task !== editing);
  dialog.close();
  save();
};
form.onsubmit = event => {
  event.preventDefault();
  const title = form.elements.task.value.trim();
  if (!title) {
    form.elements.task.value = '';
    form.elements.task.reportValidity();
    return;
  }
  const category = form.elements.category.value;
  if (editing) Object.assign(editing, {title, category});
  else {
    tasks.unshift({title, category});
    filter = 0;
  }
  dialog.close();
  save();
};

const date = new Date().toLocaleDateString('ru-RU', {weekday:'long',day:'numeric',month:'long'});
find('time').textContent = date[0].toUpperCase() + date.slice(1);
render();
