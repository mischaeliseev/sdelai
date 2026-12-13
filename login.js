const form = document.querySelector('form');
const [submit, mode] = form.querySelectorAll('button');
const notice = form.querySelector('p');
const {invite,password} = form.elements;
mode.onclick = () => {
  invite.required = !invite.required;
  invite.parentElement.hidden = !invite.required;
  password.autocomplete = invite.required ? 'new-password' : 'current-password';
  submit.textContent = invite.required ? 'Создать аккаунт' : 'Войти';
  mode.textContent = invite.required ? 'Уже есть аккаунт' : 'У меня есть приглашение';
  notice.textContent = invite.required ? 'Имя без пробелов. Пароль от 12 символов.' : '';
};
form.onsubmit = async event => {
  event.preventDefault();
  submit.disabled = true;
  try {
    const response = await fetch(invite.required ? '/api/register' : '/api/login',{
      method:'POST', headers:{'Content-Type':'application/json','X-Sdelai':'1'},
      body: JSON.stringify(Object.fromEntries(new FormData(form)))
    });
    if (response.ok) return location.reload();
    notice.textContent = ({
      400:'Проверь имя и длину пароля.',401:'Проверь имя и пароль.',
      403:'Код недействителен или уже использован.',409:'Имя уже занято.',
      429:'Слишком много попыток. Подожди минуту.'
    })[response.status] || 'Не удалось войти.';
  } catch { notice.textContent = 'Нет связи с сервером.'; }
  finally { submit.disabled = false; }
};
