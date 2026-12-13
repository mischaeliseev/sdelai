import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

test('Приглашения, независимые списки, синхронизация, выход и копия', async t => {
  const dir = mkdtempSync(join(tmpdir(),'sdelai-test-'));
  const env = {...process.env, HOST:'127.0.0.1', PORT:'0', DATA_DIR:dir};
  const command = arg => execFileSync(process.execPath,['server.mjs',arg],{env, encoding:'utf8'}).trim();
  const server = spawn(process.execPath,['server.mjs'],{env,stdio:['ignore','pipe','inherit']});
  t.after(async () => {
    if (server.exitCode===null) {
      const closed = once(server,'exit');
      server.kill();
      await closed;
    }
    rmSync(dir,{recursive:true,force:true,maxRetries:3});
  });
  const [message] = await once(server.stdout,'data');
  const port = String(message).trim().split(' ').at(-1);
  const api = (path,cookie='',data) => fetch('http://127.0.0.1:'+port+'/api/'+path,{
    headers:{cookie,'Content-Type':'application/json','X-Sdelai':'1'},
    method:data?'POST':'GET',body:JSON.stringify(data)
  });
  const password = randomUUID();
  async function enter(name,invite) {
    const res = await api(invite?'register':'login','',{name,password,invite});
    assert.equal(res.status,200);
    const header = res.headers.get('set-cookie');
    assert.match(header,/HttpOnly.*Secure/);
    return header.split(';')[0];
  }
  assert.equal((await api('tasks')).status,401);
  const invite = command('invite');
  const first = await enter('Анна',invite);
  assert.equal((await api('register','',{name:'Иван',password,invite})).status,403);
  const second = await enter('Иван',command('invite'));
  const read = async c => (await api('tasks',c)).json();
  const owner = (await read(first)).user.id;
  const task = {id:randomUUID(),title:'Молоко',done:false};
  assert.equal((await api('task',first,{owner,...task})).status,200);
  assert.deepEqual((await read(second)).tasks,[]);
  const otherDevice = await enter('Анна');
  await api('task',otherDevice,{owner,id:task.id,done:true});
  await api('task',first,{owner,id:task.id,title:'Кофе'});
  assert.deepEqual((await read(otherDevice)).tasks,[{...task,title:'Кофе',done:true}]);
  await api('logout',first,{});
  assert.equal((await api('tasks',first)).status,401);
  const copy = new DatabaseSync(command('backup'),{readOnly:true});
  try { assert.equal(copy.prepare('SELECT title FROM tasks').get().title,'Кофе'); }
  finally { copy.close(); }
});
