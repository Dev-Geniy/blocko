// Обучения: создают владелец и редакторы через Claude; видимость; правка автором/владельцем; публичная ссылка; удаление.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, connect } from './helpers.js';
import { _resetRateLimit } from '../src/mcp.js';

function rpc(t, token, name, args = {}) {
  return t.req('/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })
    .then((r) => ({ isError: r.body.result.isError, data: r.body.result.structuredContent, text: r.body.result.content[0].text }));
}
const HTML = `<!DOCTYPE html><html><body><h1>Онбординг менеджера</h1>${'<p>Шаг обучения. </p>'.repeat(20)}<a href="#card:card_1">Отчёт</a></body></html>`;

function seed(t) {
  t.g.put('boards/b1', {
    title: 'Агентство', owner: 'u1', members: ['u1', 'u2', 'u3'],
    users: { u1: { name: 'Анна', role: 'owner' }, u2: { name: 'Борис', role: 'editor' }, u3: { name: 'Вера', role: 'viewer' } },
    columns: [{ id: 100, name: 'Бэклог' }],
  });
}

test('обучения: создание, видимость, правка, публичная ссылка, удаление', async () => {
  _resetRateLimit();
  const t = setup();
  seed(t);
  const owner = (await connect(t, 'u1')).access_token;
  const editor = (await connect(t, 'u2')).access_token;
  const viewer = (await connect(t, 'u3')).access_token;

  // Зритель не создаёт; слишком короткий html отклоняется
  let r = await rpc(t, viewer, 'create_training', { board_id: 'b1', title: 'X', summary: 'y', html: HTML });
  assert.equal(r.isError, true);
  r = await rpc(t, editor, 'create_training', { board_id: 'b1', title: 'X', summary: 'y', html: '<p>коротко</p>' });
  assert.equal(r.isError, true);

  r = await rpc(t, editor, 'create_training', { board_id: 'b1', title: 'Онбординг менеджера', summary: 'Как работать с заявками', points: ['Заявки', 'Скрипт'], audience: 'Менеджер', format: 'course', html: HTML });
  assert.equal(r.isError, false, r.text);
  const tid = r.data.training_id;
  assert.match(r.data.url, /board\.html\?b=b1&learn=tr_/);
  const doc = t.g.read(`boards/b1/trainings/${tid}`);
  assert.deepEqual([doc.authorId, doc.authorName, doc.public], ['u2', 'Борис', false]);

  // Видят: автор и владелец; зритель — нет, пока не назначено
  assert.equal((await rpc(t, editor, 'list_trainings', { board_id: 'b1' })).data.trainings.length, 1);
  const ol = (await rpc(t, owner, 'list_trainings', { board_id: 'b1' })).data.trainings;
  assert.equal(ol.length, 1);
  assert.deepEqual(ol[0].assigned_to, []);
  assert.equal((await rpc(t, viewer, 'list_trainings', { board_id: 'b1' })).data.trainings.length, 0);
  assert.equal((await rpc(t, viewer, 'get_training', { board_id: 'b1', training_id: tid })).isError, true);
  const bd = t.g.read('boards/b1'); bd.users.u3.training = tid; t.g.put('boards/b1', bd);
  r = await rpc(t, viewer, 'get_training', { board_id: 'b1', training_id: tid });
  assert.equal(r.isError, false);
  assert.ok(r.data.html.includes('#card:card_1'));

  // Правка: зритель — нет; владелец — да
  assert.equal((await rpc(t, viewer, 'update_training', { board_id: 'b1', training_id: tid, title: 'Хак' })).isError, true);
  r = await rpc(t, owner, 'update_training', { board_id: 'b1', training_id: tid, title: 'Онбординг 2.0' });
  assert.equal(r.isError, false);
  assert.equal(t.g.read(`boards/b1/trainings/${tid}`).title, 'Онбординг 2.0');

  // Публичная ссылка: только владелец; копия обновляется при правке
  let p = await t.call('setTrainingPublic', { boardId: 'b1', trainingId: tid, public: true }, 'u2');
  assert.equal(p.body.error.status, 'permission-denied');
  p = await t.call('setTrainingPublic', { boardId: 'b1', trainingId: tid, public: true }, 'u1');
  const pid = p.body.result.publicId;
  assert.match(p.body.result.url, /learn\.html\?p=/);
  assert.equal(t.g.read(`public_trainings/${pid}`).title, 'Онбординг 2.0');
  assert.ok(!('authorId' in t.g.read(`public_trainings/${pid}`)), 'в публичной копии нет uid');
  await rpc(t, editor, 'update_training', { board_id: 'b1', training_id: tid, summary: 'Новое описание' });
  assert.equal(t.g.read(`public_trainings/${pid}`).summary, 'Новое описание');
  // Публичное видят все участники
  const bd2 = t.g.read('boards/b1'); delete bd2.users.u3.training; t.g.put('boards/b1', bd2);
  assert.equal((await rpc(t, viewer, 'list_trainings', { board_id: 'b1' })).data.trainings.length, 1);

  // Удаление: зритель — нет; автор — да, с публичной копией и назначениями
  const bd3 = t.g.read('boards/b1'); bd3.users.u3.training = tid; t.g.put('boards/b1', bd3);
  p = await t.call('deleteTraining', { boardId: 'b1', trainingId: tid }, 'u3');
  assert.equal(p.body.error.status, 'permission-denied');
  p = await t.call('deleteTraining', { boardId: 'b1', trainingId: tid }, 'u2');
  assert.equal(p.body.result.ok, true);
  assert.ok(!t.g.read(`boards/b1/trainings/${tid}`));
  assert.ok(!t.g.read(`public_trainings/${pid}`));
  assert.equal(t.g.read('boards/b1').users.u3.training, undefined);
});
