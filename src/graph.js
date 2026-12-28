// 메모 속 그래프. 문서에는 큰 수식(blockMath)에 그래프로 그릴 글(graph)과 보는 자리(view)를 덧붙여 둔다.
// 새 노드로 만들면 아직 새로 고치지 않은 화면이 모르는 노드라며 메모에서 지워 버린다. 이렇게 두면 그 화면에는 수식으로 보인다.
import { tr } from './i18n.js';
import katex from 'katex';
import { Extension } from '@tiptap/core';
import { BlockMath } from '@tiptap/extension-mathematics';
import { h, icon, dialog, toast } from './dom.js';
import { formulas, texOf } from './formula.js';
import { Plot, autoView, readView, viewText, swatch } from './plot.js';

const read = (src) => { try { return src ? formulas(src) : null; } catch (e) { if (e.code !== 'formula') throw e; return null; } };
export const canDraw = (latex) => !!read(latex);
const attrsOf = (src, view) => ({ latex: texOf(formulas(src)), graph: src.trim(), view: view || null });
function keys(cs) {
  return cs.map((c, i) => { const f = h('span', {}); katex.render(c.tex, f, { throwOnError: false, maxSize: 20, maxExpand: 200 }); return h('span', { class: 'plot-name' }, cs.length > 1 && swatch(i), f); });
}
const extra = (name) => ({ default: null, parseHTML: (el) => el.getAttribute('data-' + name), renderHTML: (a) => (a[name] ? { ['data-' + name]: a[name] } : {}) });

export const MathBlock = BlockMath.extend({
  addAttributes() { return { ...this.parent(), graph: extra('graph'), view: extra('view') }; },
  renderMarkdown: (n) => (n.attrs.graph ? '```graph' + (n.attrs.view ? ' ' + n.attrs.view : '') + '\n' + n.attrs.graph + '\n```' : '$$\n' + (n.attrs.latex || '') + '\n$$'),
  addNodeView() {
    const math = this.parent();
    return (props) => {
      const { node, getPos } = props, cs = read(node.attrs.graph); if (!cs) return math(props);
      const stage = h('div', { class: 'plot' }), dom = h('div', { class: 'tiptap-mathematics-render graph', 'data-type': 'block-math', onclick: () => this.options.onClick(node, getPos()) }, h('div', { class: 'plot-names' }, keys(cs)), stage), plot = new Plot(stage);
      plot.set(cs, readView(node.attrs.view) || autoView(cs));
      return { dom, ignoreMutation: () => true, destroy: () => plot.destroy() };
    };
  }
});
// 마크다운에서는 ```graph 묶음. 한 줄이라도 못 읽으면 보통 코드로 둔다
export const GraphText = Extension.create({
  name: 'graphText', markdownTokenName: 'graph',
  markdownTokenizer: { name: 'graph', level: 'block', start: (s) => s.indexOf('```graph'), tokenize: (s) => { const m = /^```graph[ \t]*([^\n]*)\n([\s\S]*?)\n?```[ \t]*(?:\n|$)/.exec(s); return m && read(m[2]) ? { type: 'graph', raw: m[0], view: m[1].trim(), text: m[2] } : undefined; } },
  parseMarkdown: (t) => ({ type: 'blockMath', attrs: attrsOf(t.text, readView(t.view) && t.view) })
});

// 그래프 창. start: 처음에 넣어 둘 글, node 와 at: 고칠 그래프와 그 자리(anchor), put(노드, 자리): 메모에 넣기
export function graphBox({ start = '', node, at, put, remove }) {
  const old = node && node.attrs.graph; let view = readView(old && node.attrs.view), mine = !!view, cs = null, timer;
  const area = h('textarea', { rows: '2', placeholder: 'y = x^2\ny = 2x + 1', 'aria-label': tr('그래프로 그릴 식'), autocapitalize: 'none', spellcheck: 'false' }); area.value = old || start;
  const names = h('div', { class: 'plot-names' }), err = h('p', { class: 'error', role: 'alert' }), stage = h('div', { class: 'plot' });
  const plot = new Plot(stage, { onView: (v) => { view = v; mine = true; home.hidden = false; } });
  const btn = (label, ico, on) => h('button', { type: 'button', 'aria-label': label, title: label, onclick: on }, icon(ico)), home = btn(tr('처음 위치로'), 'undo', () => { mine = false; show(); }); home.hidden = !mine;
  function show() { if (!mine || !view) view = autoView(cs || []); home.hidden = !mine; plot.set(cs || [], view); }
  function draw(late) {
    clearTimeout(timer);
    try { cs = area.value.trim() ? formulas(area.value) : null; err.textContent = ''; names.replaceChildren(...keys(cs || [])); show(); return !!cs; } catch (e) {
      if (e.code !== 'formula') throw e;
      if (late) err.textContent = e.message; else timer = setTimeout(() => { err.textContent = e.message; }, 800);   // 치는 중에는 기다린다
      return false;
    }
  }
  area.addEventListener('input', () => draw());
  const d = dialog(tr('그래프'), area, err, names, stage, h('div', { class: 'row end' }, h('div', { class: 'plot-tools' }, btn(tr('크게'), 'plus', () => plot.zoom(0.7)), btn(tr('작게'), 'minus', () => plot.zoom(1 / 0.7)), home),
    remove && h('button', { type: 'button', onclick: () => { d.close(); remove(); } }, tr('지우기')),
    h('button', { type: 'button', class: 'primary', onclick: () => {
      if (!area.value.trim()) { area.focus(); return; } if (!draw(true)) return;
      const range = at ? at.range() : null, json = { type: 'blockMath', attrs: attrsOf(area.value, mine ? viewText(view) : null) }; d.close();
      if (at && !range) toast(tr('그 그래프를 다른 사람이 지웠어요.')); else put(json, range);
    } }, old ? tr('바꾸기') : tr('넣기'))));
  d.classList.add('graphing'); d.addEventListener('close', () => { clearTimeout(timer); plot.destroy(); });
  draw(true); area.focus();
}
