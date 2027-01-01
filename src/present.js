// 발표: 켜면 마이크가 켜지고, 소리 내어 읽은 글자가 초록색이 된다. 끄면 원래대로 돌아온다.
// 초록색은 이 화면의 장식(Decoration)일 뿐이라 메모, 이전 버전, 함께 보는 사람의 화면에는 아무것도 남지 않는다.
// 들은 말이 글의 어디인지는 follow.js 가, 듣는 일은 hear.js 가 한다.
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { tr, lang } from './i18n.js';
import { h, icon, toast } from './dom.js';
import { Follow, tongue } from './follow.js';
import { listen, whyNot } from './hear.js';
import { isHtml } from './htmlview.js';

const key = new PluginKey('present'), HANDS_OFF = 4000;
const join = (list) => { const out = []; for (const r of [...list].sort((a, b) => a.from - b.from)) { const last = out[out.length - 1]; if (last && r.from <= last.to) last.to = Math.max(last.to, r.to); else out.push({ ...r }); } return out; };

export class Presenter {
  // title: 제목 칸, scroll(): 글이 스크롤되는 곳, user(): 로그인했나, alive(): 쓰고 있다고 알리기(잠근 메모가 닫히지 않게)
  constructor({ editor, title, scroll, user, alive }) {
    Object.assign(this, { editor, title, scroll, user, alive, on: null });
    this.dot = h('i', { class: 'talk-dot' }); this.word = h('span', { class: 'wide-only' });
    this.button = h('button', { type: 'button', class: 'ghost talk-btn', onclick: () => (this.on ? this.stop() : this.start()) }); this.draw();
    this.hands = () => { this.touched = Date.now(); }; this.back = () => { if (this.on && document.visibilityState === 'visible') this.awake(); };
  }
  draw() {
    const on = !!this.on, label = on ? tr('발표 끝내기') : tr('발표 시작'); this.word.textContent = label; this.button.replaceChildren(on ? this.dot : icon('present'), this.word);
    this.button.setAttribute('aria-pressed', String(on)); this.button.setAttribute('aria-label', label); this.button.title = label; this.dot.style.transform = '';
  }
  // 읽을 글: 제목과 본문의 모든 글. 미리보기 뒤에 숨은 HTML 코드는 뺀다
  parts() {
    const out = [{ text: this.title.value, at: null, block: -1 }]; let block = 0;
    this.editor.state.doc.descendants((n, pos) => { if (n.type.name === 'codeBlock' && isHtml(n.attrs.language)) return false; if (n.isTextblock) block = pos + 1; if (n.isText) out.push({ text: n.text, at: pos, block }); return true; });
    return out;
  }
  start() {
    if (this.on) return; const parts = this.parts(), text = parts.map((p) => p.text).join('\n'), follow = new Follow(); follow.setText(parts);
    if (!follow.script.length) { toast(tr('읽을 글이 없어요.')); return; }
    const s = this.on = { follow, stale: false, read: new Set() };
    this.editor.registerPlugin(new Plugin({
      key,
      state: { init: () => ({ list: [], at: 0 }), apply(t, old) {
        const set = t.getMeta(key); let v = old;
        if (t.docChanged) { s.stale = true; v = { at: t.mapping.map(old.at), list: old.list.map((r) => ({ from: t.mapping.map(r.from, 1), to: t.mapping.map(r.to, -1) })).filter((r) => r.from < r.to) }; }
        return set ? { at: set.at, list: join([...v.list, ...set.list]) } : v;
      } },
      props: { decorations: (state) => { const { list } = key.getState(state); return list.length ? DecorationSet.create(state.doc, list.map((r) => Decoration.inline(r.from, r.to, { class: 'talk-read' }))) : null; } }
    }));
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();   // 휴대폰 자판을 내린다
    for (const k of ['wheel', 'touchmove', 'pointerdown']) this.scroll().addEventListener(k, this.hands, { passive: true }); document.addEventListener('visibilitychange', this.back); this.touched = 0;
    s.ear = listen({ lang: tongue(text, lang), user: this.user(), on: {
      heard: (t, done) => { if (this.on === s) this.hear(t, done); }, level: (v) => { if (this.on === s) this.dot.style.transform = 'scale(' + (1 + v).toFixed(2) + ')'; },
      fail: (e) => { console.warn(e); if (this.on === s || !this.on) { this.stop(); toast(whyNot(e)); } }
    } });
    this.awake(); this.draw();
  }
  hear(text, done) {
    const s = this.on, f = s.follow, { view } = this.editor; this.alive();
    if (s.stale) { s.stale = false; const head = f.cur < f.head; f.setText(this.parts()); if (!head) f.moveTo(key.getState(view.state).at); }
    const list = []; let titled = false;
    for (const [a, b] of f.hear(text, done)) {
      let from = null, to = null;
      for (let i = a; i <= b; i++) { const x = f.script[i]; if (x.from == null) { s.read.add(i); titled = true; } else { if (from == null) from = x.from; to = x.to; } }
      if (from != null) list.push({ from, to });
    }
    if (titled && s.read.size >= f.head * 0.7) this.title.classList.add('talk-read');
    if (!list.length) return;
    const spot = f.spot, at = spot == null ? list[list.length - 1].to : f.cur >= f.script.length ? view.state.doc.content.size : spot;
    view.dispatch(view.state.tr.setMeta(key, { list, at }).setMeta('addToHistory', false)); this.keepUp(list[list.length - 1].to);
  }
  // 읽는 줄이 화면 가운데쯤에 있게 한다. 직접 스크롤하면 잠깐 그대로 둔다
  keepUp(pos) {
    if (Date.now() - this.touched < HANDS_OFF) return; const box = this.scroll(), r = box.getBoundingClientRect(), y = this.editor.view.coordsAtPos(pos).top - r.top;
    if (y < r.height * 0.15 || y > r.height * 0.6) box.scrollBy({ top: y - r.height * 0.35, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  async awake() { try { const w = await navigator.wakeLock.request('screen'); if (this.on) this.lock = w; else w.release(); } catch (e) { /* 없는 기기거나 배터리를 아끼는 중 */ } }
  stop() {
    const s = this.on; if (!s) return; this.on = null; if (s.ear) s.ear.stop();
    if (!this.editor.isDestroyed) this.editor.unregisterPlugin(key); this.title.classList.remove('talk-read');
    for (const k of ['wheel', 'touchmove', 'pointerdown']) this.scroll().removeEventListener(k, this.hands); document.removeEventListener('visibilitychange', this.back);
    if (this.lock) { this.lock.release().catch(() => {}); this.lock = null; } this.draw();
  }
}
