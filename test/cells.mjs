// 칸 주소로 쓴 식 시험(브라우저 없이): 읽기, 셈, 주소 바꾸기, 마크다운에서 지키기
import assert from 'node:assert/strict';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import { copied, moved, parseCells, shield, bare } from '../src/cells.js';
import { results } from '../src/calc.js';
import * as note from '../server/note.js';
const schema = getSchema([StarterKit, TableKit]);
const doc = (rows) => schema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: rows.map((r, y) => ({ type: 'tableRow', content: r.map((t) => ({ type: y ? 'tableCell' : 'tableHeader', content: [{ type: 'paragraph', content: t ? [{ type: 'text', text: t }] : [] }] })) })) }] });
const answers = (rows) => results(doc(rows)).map((x) => x.text);
// 둘째 줄이 B2, C2 이고 D2 에 식을 둔다
const one = (b, c, f) => answers([['물건', 'x', 'y', 'z'], ['사과', b, c, f]])[0];
for (const [b, c, f, want] of [
  ['3,000원', '2', '=B2*C2', '6,000원'], ['3,000원', '2개', '=b2 × c2', '6,000원'], ['3만원', '2', '=B2*C2', '60,000원'], ['3만원', '2만원', '=B2+C2', '5만원'], ['3만원', '5,000원', '=B2-C2', '25,000원'],
  ['$1.50', '3', '=B2*C2', '$4.50'], ['₩3,000', '2', '=B2*C2', '₩6,000'], ['10,000원', '10%', '=B2*C2', '1,000원'], ['10,000원', '', '=B2*(1-10%)', '9,000원'], ['10,000원', '4명', '=B2/C2', '2,500원'], ['1,200원/kg', '3kg', '=B2*C2', '3,600원'],
  ['120', '100', '=(B2-C2)/C2', '0.2'], ['10', '3', '=B2/C2', '3.33'], ['1', '300', '=B2/C2', '0.0033'], ['1', '3', '=B2/C2*C2', '1'], ['0.1', '0.2', '=B2+C2', '0.3'], ['1.1', '', '=B2^2', '1.21'], ['2', '', '=-B2^2', '-4'], ['2', '3', '=(B2+C2)*2', '10'],
  ['3m', '2m', '=B2*C2', '6'], ['6m', '2m', '=B2/C2', '3'], ['1kg', '500g', '=B2+C2', '단위가 달라요'], ['5', '0', '=B2/C2', '0으로 나눌 수 없어요'], ['5', '', '=B2*C2', '0'], ['5', '-', '=B2+C2', '5'], ['사과', '1', '=B2*C2', 'B2 칸은 숫자가 아니에요'], ['1', '1', '=B9', 'B9 칸이 없어요'],
  ['1', '1', '=D2+1', '순환 참조예요'], ['1', '1', '=#REF!+B2', '지운 칸이 들어 있어요'], ['-4', '', '=B2^0.5', '셈할 수 없어요'], ['1.235', '', '=round(B2, 2)', '1.24'], ['-1,234원', '', '=반올림(B2, -2)', '-1,200원'], ['1.005', '', '=ROUND(B2,2)', '1.01'], ['-3', '', '=abs(B2)', '3'],
  ['5', '9점', '=max(B2:C2)', '9점'], ['5', '9', '=최소(B2,C2)', '5'], ['5', '', '=count(B2:C2)', '1'], ['80', '90', '=평균(B2:C2)', '85'], ['80', '90', '=sum(B2:C2)*10%', '17'], ['80', '90', '=합계(왼쪽)/2', '85'], ['1', '2', '=$B$2*$C2', '2'], ['２', '３', '＝Ｂ２＊Ｃ２', '6'], ['10%', '5%', '=B2+C2', '15%']
]) assert.equal(one(b, c, f), want, `${b} | ${c} | ${f}`);
for (const x of ['=', '=B2*', '=> 다음', '=B2*C2 메모', '=B2:C2', '=foo(B2)', '=합', '=B2C2', '=1,000*2', '=(B2', 'B2*C2', '==B2', '=B2%C2']) assert.equal(parseCells(x), null, x);
assert.deepEqual(answers([['a', 'b'], ['=B2', '=A2'], ['1', '=합계']]), ['순환 참조예요', '순환 참조예요', '순환 참조예요']);
assert.deepEqual(answers([['물건', '값', '수', '금액'], ['a', '1,000원', '2', '=B2*C2'], ['b', '500원', '3', '=B3*C3'], ['합계', '', '=합계', '=합계']]), ['2,000원', '1,500원', '5', '3,500원']);
assert.deepEqual(answers([['a'], ['=A3+1'], ['=A4+1'], ['1']]), ['3', '2']);

const f = parseCells('=B2*$C$2+sum(B2:B4)'), all = (n, next, list) => Object.assign(list || Array.from({ length: n }, (_, i) => i), { next });
assert.equal(copied(f, 2), '=B4*$C$2+sum(B4:B6)');
assert.equal(moved(f, all(4, 5, [0, 1, 3, 4]), all(3, 3)), '=B2*$C$2+sum(B2:B5)');
assert.equal(moved(f, all(4, 3, [0, null, 1, 2]), all(3, 3)), '=#REF!*#REF!+sum(B2:B3)');
assert.equal(moved(f, all(4, 4), all(3, 4, [0, 2, 3])), '=C2*$D$2+sum(C2:C4)');

const md = '| a | b |\n|---|---|\n| =B2*C2*D2 | **=$B$2*$C$2 → 3원** |\n| = $x^2$ | *기울임* |';
assert.deepEqual(bare([{ text: shield(md) }])[0].text, md.replace(' → 3원', '')); assert.ok(!/B2\*C2|\$B/.test(shield(md)));
const n = note.fresh(); note.append(n, md); const cells = JSON.stringify(note.json(n)); assert.ok(cells.includes('"=B2*C2*D2"') && cells.includes('"=$B$2*$C$2"') && cells.includes('italic'), cells);
const back = note.markdown(n); note.replace(n, back + '\n\n끝'); assert.ok(JSON.stringify(note.json(n)).includes('"=B2*C2*D2"') && JSON.stringify(note.json(n)).includes('"=$B$2*$C$2"'), back);
console.log('CELLS_OK');
