// 휴지통(#/trash): 지운 메모를 되살리거나 완전히 지우는 곳. 왼쪽 목록에는 두지 않고, 메모 위쪽의 지우기 단추와 첫 화면에서 연다.
// 서버의 표시(trashed_at)가 휴지통이다. 표시한 메모는 주인만 볼 수 있고, 함께 보던 사람과 폴더, 이전 버전은 되살리면 그대로 돌아온다.
import { tr } from './i18n.js';
import { h, icon, toast, confirmBox } from './dom.js';

export class Trash {
  // o: { main, state, rpc, say, when, titleOf, menuBtn, refresh, wipe(번호) }
  constructor(o) { Object.assign(this, o); this.busy = new Set(); this.list = null; }
  match(hash) { return hash === '#/trash'; }
  show() {
    document.title = tr('휴지통') + ' - Notepia'; this.list = h('ul', { class: 'cx-list' }); this.none = h('p', { class: 'dim' });
    this.main.replaceChildren(h('header', { class: 'top cx-top' }, this.menuBtn(), h('h1', {}, tr('휴지통'))), h('div', { class: 'scroll' }, h('div', { class: 'cx-page' }, this.list, this.none)));
    this.draw();
  }
  // 목록이 바뀔 때마다 불린다. 다른 화면이면 아무것도 하지 않는다
  draw() {
    if (!this.list || !this.list.isConnected) return;
    const all = this.state.notes.filter((n) => n.trashed), btn = (n, attrs, run, ...kids) => h('button', { type: 'button', disabled: this.busy.has(n.id), ...attrs, onclick: run }, ...kids);
    this.list.replaceChildren(...all.map((n) => h('li', {},
      h('a', { class: 'cx-open', href: '#/n/' + n.id }, h('span', { class: 'cx-text' }, h('span', { class: 'cx-name' }, h('span', {}, this.titleOf(n)), n.locked && icon('lock')), h('span', { class: 'cx-maker dim' }, this.when(n.updated_at)))),
      btn(n, { 'aria-label': tr('{0} 되살리기', this.titleOf(n)) }, () => this.restore(n.id), tr('되살리기')),
      btn(n, { class: 'ghost', 'aria-label': tr('{0} 완전히 지우기', this.titleOf(n)), title: tr('완전히 지우기') }, () => this.erase(n.id), icon('trash')))));
    this.none.textContent = all.length ? '' : tr('메모 없음');
  }
  // 잠긴 메모는 서버가 막는다. 그 메모로 가서 잠금을 열면 같은 단추가 있다
  async run(id, job) {
    if (this.busy.has(id)) return false;
    this.busy.add(id); this.draw();
    try { await job(); return true; } catch (e) { if (e.code === 'notepia_locked') location.hash = '#/n/' + id; else this.say(e); return false; } finally { this.busy.delete(id); await this.refresh(); }
  }
  restore(id) { return this.run(id, async () => { await this.rpc('trash', { p_note: id, p_on: false }); toast(tr('되살렸어요.')); }); }
  async erase(id) {
    const n = this.state.notes.find((x) => x.id === id); if (n && n.locked && !(this.state.cur && this.state.cur.id === id)) { location.hash = '#/n/' + id; return false; }
    return (await confirmBox(tr('완전히 지우기'), tr('되돌릴 수 없어요.'), tr('완전히 지우기'))) && this.run(id, () => this.wipe(id));
  }
}
