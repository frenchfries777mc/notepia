// 메모 속 소리 파일(녹음과 올린 mp3 등)의 재생 막대. 누를 때 한 번 다 받아서 튼다: 녹음 파일에는 길이와 찾아보기가 없어서, 다 받아야 원하는 곳으로 옮길 수 있다.
import { tr } from './i18n.js';
import { h, icon, tap } from './dom.js';
import { soundBlob } from './offline.js';

export const canRecord = typeof MediaRecorder !== 'undefined' && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
export const isSound = (a) => a.secs > 0 || /\.(mp3|m4a|wav|ogg|oga|opus|aac|flac)$/i.test(a.name);
export const clock = (s) => { s = Math.max(0, Math.floor(s)); const m = Math.floor(s / 60), x = String(s % 60).padStart(2, '0'); return m < 60 ? m + ':' + x : Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') + ':' + x; };
const TYPES = { webm: 'audio/webm', m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', aac: 'audio/aac', flac: 'audio/flac' }, RATES = [1, 1.5, 2];
let playing = null;

// open(): 파일로 받기, remove(): 메모에서 지우기
export function soundBar(attrs, { open, remove }) {
  let audio = null, url = null, rate = 0, drag = false, gone = false, loading = null, long = attrs.secs || 0;
  const name = attrs.name || tr('파일'), dot = name.lastIndexOf('.');
  const play = h('button', { type: 'button', class: 'ghost', ...tap(() => toggle()) }), time = h('span', { class: 'dim snd-time', dir: 'ltr' });
  const seek = h('input', { type: 'range', min: '0', max: '1000', step: '1', value: '0', 'aria-label': tr('재생 위치'), oninput: () => { drag = true; show(); }, onchange: async () => { const at = seek.value / 1000; try { await load(); audio.currentTime = at * long; } catch (e) { fail(e); } drag = false; show(); } });
  const fast = h('button', { type: 'button', class: 'ghost snd-rate', 'aria-label': tr('재생 속도'), ...tap(() => { rate = (rate + 1) % RATES.length; if (audio) audio.playbackRate = RATES[rate]; show(); }) });
  const dom = h('div', { class: 'attachment sound', 'data-broken': tr('이 기기에서 재생할 수 없어요') }, h('div', { class: 'snd-name' }, h('span', { class: 'name' }, dot > 0 ? name.slice(0, dot) : name),
    h('button', { type: 'button', class: 'ghost', 'aria-label': tr('파일로 받기'), title: tr('파일로 받기'), onclick: open }, icon('export')), h('button', { type: 'button', class: 'ghost edit-only', 'aria-label': tr('지우기'), title: tr('지우기'), ...tap(remove) }, icon('trash'))),
  h('div', { class: 'snd-row' }, play, seek, time, fast));
  // 막대를 끄는 동안에는 덩어리가 끌려가지 않게 한다
  const still = () => { dom.draggable = false; window.addEventListener('pointerup', () => { dom.draggable = true; }, { once: true }); }; seek.addEventListener('pointerdown', still);
  function show() {
    const on = !!audio && !audio.paused, at = drag ? seek.value / 1000 * long : audio ? audio.currentTime : 0;
    play.replaceChildren(icon(on ? 'pause' : 'play')); play.setAttribute('aria-label', on ? tr('멈추기') : tr('재생')); play.disabled = !!loading;
    if (!drag) seek.value = String(long ? Math.min(1000, Math.round(at / long * 1000)) : 0);
    seek.style.setProperty('--at', seek.value / 10 + '%'); seek.setAttribute('aria-valuetext', clock(at));
    time.textContent = long ? clock(Math.min(at, long)) + ' / ' + clock(long) : clock(at); fast.textContent = RATES[rate] + '×';
  }
  const fail = (e) => { console.warn(e); if (typeof e.code !== 'string') dom.classList.add('broken'); show(); };   // code 가 있으면 연결 문제라 다시 누를 수 있다
  function load() {
    if (audio) return Promise.resolve();
    loading ||= (async () => {
      const ext = (/\.(\w+)$/.exec(name) || [])[1], raw = await soundBlob(attrs.path); if (gone) throw Object.assign(new Error('closed'), { code: 'gone' });
      url = URL.createObjectURL(new Blob([raw], { type: TYPES[String(ext).toLowerCase()] || raw.type })); const a = new Audio(url);
      await new Promise((ok, no) => { a.onloadedmetadata = ok; a.onerror = () => no(a.error || new Error('audio')); });
      if (!Number.isFinite(a.duration)) await new Promise((ok) => {   // 녹음한 파일에는 길이가 없다. 끝으로 한 번 가면 알게 된다
        const t = setTimeout(ok, 3000); a.ondurationchange = () => { if (Number.isFinite(a.duration)) { clearTimeout(t); ok(); } }; a.currentTime = 1e7;
      });
      a.ondurationchange = null; if (Number.isFinite(a.duration) && a.duration > 0) long = a.duration; a.currentTime = 0; a.playbackRate = RATES[rate];
      a.onplay = a.onpause = a.ontimeupdate = show; a.onended = () => { a.currentTime = 0; show(); }; a.onerror = () => fail(a.error || {});
      if (gone) { URL.revokeObjectURL(url); throw Object.assign(new Error('closed'), { code: 'gone' }); } audio = a;
    })().finally(() => { loading = null; show(); });
    show(); return loading;
  }
  async function toggle() {
    try {
      if (audio && !audio.paused) { audio.pause(); return; }
      await load(); if (playing && playing !== audio) playing.pause(); playing = audio; await audio.play();
    } catch (e) { if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') fail(e); else show(); }   // 아이폰은 받는 데 오래 걸리면 한 번 더 눌러야 한다
  }
  show();
  return { dom, destroy() { gone = true; if (audio) { audio.pause(); if (playing === audio) playing = null; } if (url) URL.revokeObjectURL(url); } };
}
