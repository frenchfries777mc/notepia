// 마크다운과 메모를 서로 바꾸기: node server/note.test.mjs
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { open, fresh, markdown, append, replace, json, plain, databases } from './note.js';
const b64 = (u) => Buffer.from(u).toString('base64'), apply = (doc, d) => Y.applyUpdate(doc, Buffer.from(d, 'base64'));
const make = (md) => { const d = fresh(); append(d, md); return d; };
const kids = (d) => d.getXmlFragment('default').toArray();
const ALL = '# 제목\n\n본문 **굵게** *기울임* ~~지움~~ `code` [링크](https://a.example)\n\n- 하나\n- 둘\n  - 셋\n\n1. 가\n2. 나\n\n- [ ] 할 일\n- [x] 끝\n\n| 가 | 나 |\n| --- | --- |\n| 1 | 2 |\n\n$$\nx^2\n$$\n\n수식 $a+b$ 끝\n\n```js\nlet a = 1;\n```\n\n> 인용\n\n---\n\n끝';

{ // 읽고 그대로 다시 쓰면 아무것도 바뀌지 않는다
  const d = make(ALL), out = markdown(d); assert.equal(markdown(make(out)), out); assert.equal(replace(d, out), null);
  assert.deepEqual(json(d).content.map((n) => n.type), ['heading', 'paragraph', 'bulletList', 'orderedList', 'taskList', 'table', 'blockMath', 'paragraph', 'codeBlock', 'blockquote', 'horizontalRule', 'paragraph']);
  assert.equal(replace(d, out.replace(/\n\n/g, '\n\n\n')), null); }
{ // 고친 줄만 바뀐다. 나머지 줄은 같은 것(같은 Yjs 항목)이다
  const d = make(ALL), before = kids(d), copy = open({ updates: [b64(Y.encodeStateAsUpdate(d))] }), up = replace(d, markdown(d).replace('인용', '고친 인용')), after = kids(d);
  before.forEach((el, i) => assert.equal(after[i] === el, i !== 9, String(i))); assert.match(markdown(d), /> 고친 인용/);
  apply(copy, up); assert.equal(markdown(copy), markdown(d)); }
{ // 그 사이 다른 사람이 다른 줄에 쓴 글이 남는다
  const a = make('하나\n\n둘\n\n셋'), b = open({ snapshot: b64(Y.encodeStateAsUpdate(a)) }); const up = replace(a, '하나\n\n둘!\n\n셋\n\n넷'); kids(b)[0].get(0).insert(2, ' 더');
  apply(b, up); assert.equal(markdown(b), '하나 더\n\n둘!\n\n셋\n\n넷'); }
{ // 사진과 모르는 블록: 한 줄로 주고, 돌려받으면 그대로, 옮기면 옮기고, 빼면 지운다
  const d = make('앞\n\n뒤'), f = d.getXmlFragment('default'), ph = new Y.XmlElement('photo'), db = new Y.XmlElement('database'); ph.setAttribute('path', 'p/1.png'); ph.setAttribute('name', '산 [1]'); ph.setAttribute('size', 'half'); db.setAttribute('rows', 'x');
  f.insert(1, [ph, db]); const md = markdown(d); assert.match(md, /^앞\n\n\[Photo: 산  1\]\(notepia:block\/\d+-\d+\)\n\n\[Database\]\(notepia:block\/\d+-\d+\)\n\n뒤$/);
  assert.equal(replace(d, md), null); replace(d, md.replace('앞', '새 앞')); assert.equal(kids(d)[1], ph);
  const [, p, q] = markdown(d).split('\n\n'); replace(d, ['뒤', q, '사이', p].join('\n\n'));
  assert.deepEqual(kids(d).map((e) => e.nodeName), ['paragraph', 'database', 'paragraph', 'photo']); assert.equal(kids(d)[3].getAttribute('path'), 'p/1.png'); assert.equal(kids(d)[3].getAttribute('size'), 'half');
  assert.throws(() => replace(d, '[사진: x](notepia:block/1-1)'), { code: 'unknown_block' }); replace(d, '뒤'); assert.equal(kids(d).length, 1);
  assert.equal(append(d, '[사진: x](notepia:block/1-1)'), null); }
{ // 빈 줄은 앞줄을 따라가고, 다 지우면 빈 메모
  const d = make('하나\n\n둘'); d.getXmlFragment('default').insert(1, [new Y.XmlElement('paragraph')]); replace(d, '하나\n\n둘!'); assert.equal(kids(d).length, 3); replace(d, ''); assert.equal(kids(d).length, 0); replace(d, '새 글'); assert.equal(markdown(d), '새 글'); }
{ // 위험한 주소와 태그는 글자로만, 메모 주소는 메모 링크로
  const id = '11111111-1111-1111-1111-111111111111', d = make('[나쁨](javascript:alert(1)) <img src=x onerror=alert(1)>\n\n[메모](https://notepia.frenchfries777.com/#/n/' + id + ')'), s = JSON.stringify(json(d));
  assert.doesNotMatch(s, /javascript:/); assert.match(s, new RegExp('"noteLink","attrs":\\{"note":"' + id)); assert.match(markdown(d), new RegExp('#/n/' + id)); }
{ // 큰 메모도 금방
  const d = make(Array.from({ length: 1500 }, (_, i) => '줄 ' + i + ' **굵게**').join('\n\n')), t = performance.now(), md = markdown(d); replace(d, md.replace('줄 700 ', '고친 줄 ')); assert.ok(performance.now() - t < 1500); assert.equal(kids(d).length, 1500); }
{ // 데이터베이스 줄의 본문: 읽기와 찾기에 나오고, 메모를 고쳐도 그대로다
  const d = make('앞'), el = (n, a, kids = []) => { const x = new Y.XmlElement(n); Object.entries(a).forEach(([k, v]) => x.setAttribute(k, v)); x.insert(0, kids); return x; }, t = new Y.XmlText('묽게 부친다');
  d.getXmlFragment('default').insert(1, [el('database', { id: 'd', title: '요리' }, [el('dbField', { id: 'f', at: 1, name: '이름', type: 'text' }), el('dbRow', { id: 'r1', at: 1 }, [el('dbCell', { f: 'f', v: '새우전' })])])]); d.getXmlFragment('page:r1').insert(0, [el('paragraph', {}, [t])]);
  const c = open({ snapshot: b64(Y.encodeStateAsUpdate(d)) }), all = databases(c).join('\n\n'); assert.match(all, /\| 새우전 \|[\s\S]*Page of the row "새우전":\n묽게 부친다/); assert.match(plain(c), /새우전[\s\S]*묽게 부친다/); assert.doesNotMatch(markdown(c), /묽게/); replace(c, markdown(c).replace('앞', '새 앞')); assert.match(plain(c), /묽게/); }
{ // 데이터베이스 줄로 가는 링크: 이름과 줄 번호가 그대로 돌아온다
  const id = '11111111-1111-1111-1111-111111111111', d = make('[가지 볶음](https://notepia.frenchfries777.com/#/n/' + id + '/row_1)'), a = json(d).content[0].content[0]; assert.deepEqual([a.type, a.attrs.note, a.attrs.row, a.attrs.name], ['noteLink', id, 'row_1', '가지 볶음']); assert.match(markdown(d), /^\[가지 볶음\]\(.*\/row_1\)$/); }
console.log('note ok');
