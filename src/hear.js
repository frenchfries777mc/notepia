// 발표할 때 말을 듣는 두 가지 길. 둘 다 heard(글, 끝났나) 로 알린다. 같은 말의 덜 끝난 결과가 여러 번 오고, 끝나면 다음 말로 넘어간다.
// - BrowserEar: 컴퓨터 브라우저에 들어 있는 음성 인식. 빠르다. 휴대폰 브라우저 것은 말할 때마다 끊기거나(안드로이드) 아무 답이 없을 때가 있어서(아이폰) 쓰지 않는다.
// - ServerEar: 설치한 앱(웹뷰에는 음성 인식이 없거나 막혀 있다), 휴대폰, 그 밖의 브라우저. 말소리가 날 때만 몇 초씩 taloric 의 /listen 으로 보낸다. 로그인이 필요하다.
import { tr } from './i18n.js';
import { inApp } from './shell.js';
import { token } from './api.js';

const URL_ = 'https://taloric-knowledge.frenchfries777mc.workers.dev/listen', RATE = 16000;
const SR = window.SpeechRecognition || window.webkitSpeechRecognition, Ctx = window.AudioContext || window.webkitAudioContext;
const phone = /android|iphone|ipad/i.test(navigator.userAgent) || (/mac/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const canBrowser = !!SR && !inApp && !phone, canServer = !!Ctx && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
export const canHear = (user) => canBrowser || (canServer && !!user);
const TAGS = { ko: 'ko-KR', en: 'en-US', ja: 'ja-JP', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', pt: 'pt-BR', it: 'it-IT', ru: 'ru-RU', ar: 'ar-SA', nl: 'nl-NL', pl: 'pl-PL', sv: 'sv-SE' };

// on: { heard(글, 끝났나), level(0~1), fail(오류) }. 누른 순간에 불러야 한다(아이폰의 소리 권한)
export function listen({ lang, user, on }) {
  const server = () => new ServerEar(lang, on);
  if (!canBrowser) return server();
  let ear = new BrowserEar(lang, { ...on, fail: (e) => { if (e.name === 'NoService' && canServer && user) { ear.stop(); ear = server(); } else on.fail(e); } });   // 엣지처럼 있어도 안 되는 브라우저
  return { stop: () => ear.stop() };
}
const named = (name, message) => Object.assign(new Error(message || name), { name });

class BrowserEar {
  constructor(lang, on) {
    const r = this.r = new SR(); r.lang = TAGS[lang] || lang; r.continuous = true; r.interimResults = true; let quick = 0, at = 0, from = 0;
    r.onresult = (e) => {
      if (this.off) return; quick = 0; let soft = '';
      for (let i = from; i < e.results.length; i++) { const x = e.results[i]; if (x.isFinal) { from = i + 1; on.heard(x[0].transcript, true); } else soft += x[0].transcript + ' '; }
      if (soft) on.heard(soft, false);
    };
    r.onspeechstart = () => on.level(0.5); r.onspeechend = () => on.level(0);
    r.onerror = (e) => {
      if (this.off || e.error === 'no-speech' || e.error === 'aborted') return;
      this.stop(); on.fail(named(e.error === 'not-allowed' ? 'NotAllowedError' : e.error === 'audio-capture' ? 'NotFoundError' : 'NoService', e.error));
    };
    // 조용하거나 오래되면 스스로 끝난다. 다시 켠다
    r.onend = () => { if (this.off) return; from = 0; quick = Date.now() - at < 1000 ? quick + 1 : 0; if (quick > 4) { this.stop(); on.fail(named('NoService')); } else go(); };
    const go = () => { at = Date.now(); try { r.start(); } catch (e) { this.stop(); on.fail(named('NoService', e.message)); } }; go();
  }
  stop() { if (this.off) return; this.off = true; try { this.r.abort(); } catch (e) { /* 이미 끝났다 */ } }
}

// 16비트 소리를 8비트로 줄인 WAV(μ-law). 말소리는 그대로 알아듣고 보내는 양은 절반이다
export function wav(pieces) {
  const n = pieces.reduce((a, p) => a + p.length, 0), b = new Uint8Array(44 + n), v = new DataView(b.buffer), s = (o, t) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
  s(0, 'RIFF'); v.setUint32(4, 36 + n, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 7, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true); v.setUint32(28, RATE, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); s(36, 'data'); v.setUint32(40, n, true);
  let o = 44; for (const p of pieces) for (const f of p) { const x = Math.min(32635, Math.abs(f) * 32767) + 132 | 0; let e = 7; for (let m = 0x4000; e > 0 && !(x & m); m >>= 1) e--; b[o++] = ~((f < 0 ? 0x80 : 0) | (e << 4) | ((x >> (e + 3)) & 15)) & 255; }
  return b;
}

const secs = (n) => n / RATE, LONGEST = 7, GAP = 0.7, EVERY = 0.9, LAP = 0.5, LEAD = 0.35, WAIT = 15000;
class ServerEar {
  constructor(lang, on) {
    Object.assign(this, { lang, on, lead: [], seg: null, line: [], busy: false, floor: 0.01, loud: 0, bad: 0, rest: 0 });
    const ctx = this.ctx = new Ctx(); if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then((stream) => {
      if (this.off) { stream.getTracks().forEach((t) => t.stop()); return; }
      this.stream = stream; stream.getTracks()[0].onended = () => this.fail(named('NotReadableError'));
      const node = this.node = ctx.createScriptProcessor(4096, 1, 1); node.onaudioprocess = (e) => this.take(e.inputBuffer.getChannelData(0)); this.src = ctx.createMediaStreamSource(stream); this.src.connect(node); node.connect(ctx.destination);
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    }).catch((e) => this.fail(e));
    this.wake = () => { if (document.visibilityState === 'visible' && ctx.state !== 'running' && !this.off) ctx.resume().catch(() => {}); }; document.addEventListener('visibilitychange', this.wake);   // 전화가 오거나 다른 앱에 다녀오면 멈춰 있다
  }
  fail(e) { if (this.off) return; this.stop(); this.on.fail(e); }
  stop() {
    if (this.off) return; this.off = true; document.removeEventListener('visibilitychange', this.wake); if (this.ask) this.ask.abort();
    if (this.node) { this.node.onaudioprocess = null; this.node.disconnect(); this.src.disconnect(); } if (this.stream) this.stream.getTracks().forEach((t) => { t.onended = null; t.stop(); }); this.ctx.close().catch(() => {});
  }
  // 마이크의 소리 한 조각(0.1초쯤). 16kHz 로 줄이고, 말소리인지 보고, 말의 시작과 끝을 가른다
  take(raw) {
    const step = this.ctx.sampleRate / RATE, n = Math.floor(raw.length / step), p = new Float32Array(n); let sum = 0;
    for (let i = 0; i < n; i++) { const a = Math.floor(i * step), b = Math.max(a + 1, Math.floor((i + 1) * step)); let v = 0; for (let k = a; k < b; k++) v += raw[k]; p[i] = v / (b - a); sum += p[i] * p[i]; }
    const rms = Math.sqrt(sum / n), voice = rms > Math.max(0.006, this.floor * 2.5); this.floor = rms < this.floor ? rms * 0.5 + this.floor * 0.5 : Math.min(0.05, this.floor * 1.01 + 1e-5);
    this.on.level(voice ? Math.min(1, rms * 8) : 0); this.loud = voice ? this.loud + 1 : 0;
    const s = this.seg;
    if (!s) {
      this.lead.push(p); while (secs(this.lead.reduce((a, x) => a + x.length, 0)) > LEAD) this.lead.shift();
      if (this.loud >= 2) { this.seg = { list: this.lead, n: this.lead.reduce((a, x) => a + x.length, 0), sent: 0, text: '' }; this.seg.last = this.seg.n; this.lead = []; }
    } else {
      s.list.push(p); s.n += n; if (voice) s.last = s.n;
      const quiet = secs(s.n - s.last) > GAP;
      if (quiet || secs(s.n) > LONGEST) {
        this.line.push(s); this.seg = null; this.lead = [];
        if (!quiet) { let k = 0; const lap = []; for (let i = s.list.length; i-- && secs(k) < LAP;) { lap.unshift(s.list[i]); k += s.list[i].length; } this.seg = { list: lap, n: k, sent: k, last: k, text: '' }; }   // 쉬지 않고 말하면 조금 겹쳐서 자른다
      }
    }
    this.pump();
  }
  async pump() {
    if (this.busy || this.off || Date.now() < this.rest) return;
    const end = this.line[0], s = end || this.seg; if (!s) return;
    if (end && s.sent >= s.last && s.text) { this.line.shift(); this.on.heard(s.text, true); this.pump(); return; }   // 마지막 말까지 이미 들었다
    if (!end && secs(s.n - s.sent) < EVERY) return;
    this.busy = true; const n = s.n, ask = this.ask = new AbortController(), t = setTimeout(() => ask.abort(), WAIT);
    try {
      const key = await token(); if (!key) throw named('login');
      const r = await fetch(URL_ + '?lang=' + this.lang, { method: 'POST', signal: ask.signal, headers: { authorization: 'Bearer ' + key, 'content-type': 'audio/wav' }, body: wav(s.list) }), j = await r.json().catch(() => ({}));
      if (this.off) return; if (!r.ok) throw named(j.error || 'fail');
      this.bad = 0; s.sent = n; s.text = j.text || ''; if (end) this.line.shift(); if (s.text || end) this.on.heard(s.text, !!end);
    } catch (e) {
      if (this.off) return; console.warn(e);
      if (['login', 'off', 'full'].includes(e.name) || ++this.bad > 4) { this.fail(e); return; }
      this.rest = Date.now() + (e.name === 'rate' ? 3000 : 500 * this.bad); if (this.line.length > 3) this.line.shift();   // 너무 밀리면 오래된 말은 버린다
    } finally { clearTimeout(t); this.busy = false; }
    this.pump();
  }
}
export function whyNot(e) {
  const k = e.name;
  if (k === 'NotFoundError') return tr('마이크를 찾지 못했어요.');
  if (k === 'NotAllowedError' || k === 'SecurityError') return inApp ? tr('마이크를 쓸 수 없어요. 기기 설정에서 마이크를 허용하거나 앱을 새로 설치해 주세요.') : tr('마이크를 쓸 수 없어요. 브라우저 설정에서 마이크를 허용해 주세요.');
  if (k === 'NotReadableError') return tr('마이크를 켜지 못했어요. 다른 앱이 쓰고 있는지 확인해 주세요.');
  if (k === 'login' || (k === 'NoService' && canServer)) return tr('이 기기에서 발표하려면 로그인해 주세요.');
  if (k === 'full') return tr('오늘 쓸 수 있는 음성 인식을 다 썼어요.');
  return tr('말을 알아듣지 못하고 있어요. 연결을 확인하고 다시 시작해 주세요.');
}
