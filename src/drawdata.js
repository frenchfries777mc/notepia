// 손글씨의 획을 적는 꼴과 그림. 화면과 입력은 draw.js.
// 획 하나는 글 한 줄이다: "p0,35,1:…" = 도구(p 펜, m 형광펜) 색, 굵기(1/10), 필압이 있는지: 점들. 점은 앞 점과의 차이를 64글자로 적어 한 획이 100~300바이트쯤 된다.
import { getStroke } from 'perfect-freehand';
import { curve } from './ink.js';

export const COLORS = 5, WIDTH = 320, HEIGHT = 320, TALL = 4000, WIDE = 2000;
const PRINT = ['#1a1a1a', '#d32f2f', '#1d5bd8', '#12805c', '#b87f00'], PRINT_MARK = ['#8a8a8a', '#ff6b6b', '#6fa0ff', '#4fd1a0', '#ffd23d'];
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', MOST = 6000, NEAR = 1.3;
const BACK = new Map([...ABC].map((c, i) => [c, i]));

function put(n) { let v = n < 0 ? -n * 2 - 1 : n * 2, s = ''; while (v >= 32) { s += ABC[32 | (v & 31)]; v = Math.floor(v / 32); } return s + ABC[v]; }
function numbers(s) {
  const out = []; let v = 0, k = 1;
  for (const c of s) { const d = BACK.get(c); if (d === undefined || k > 1e9) return null; v += (d & 31) * k; if (d & 32) k *= 32; else { out.push(v % 2 ? -(v + 1) / 2 : v / 2); v = 0; k = 1; } }
  return k === 1 ? out : null;
}
// { kind, color, width, pressed, points: [[x, y, 필압]] } → 글
export function pack({ kind, color, width, pressed, points }) {
  let s = '', px = 0, py = 0, pp = 0;
  for (const [a, b, c] of points) { const x = Math.round(a * 10), y = Math.round(b * 10); s += put(x - px) + put(y - py); px = x; py = y; if (pressed) { const p = Math.round((c ?? 0.5) * 31); s += put(p - pp); pp = p; } }
  return kind + color + ',' + Math.round(width * 10) + ',' + (pressed ? 1 : 0) + ':' + s;
}
// 글 → 획. 함께 쓰는 사람이 보낸 것이라 꼴이 틀리면 null
export function unpack(s) {
  const m = /^([pm])(\d),(\d{1,4}),([01]):([\w-]+)$/.exec(String(s || '')), n = m && numbers(m[5]), step = m && m[4] === '1' ? 3 : 2;
  if (!n || !n.length || n.length % step || n.length / step > MOST) return null;
  const points = []; let x = 0, y = 0, p = 0;
  for (let i = 0; i < n.length; i += step) { x += n[i]; y += n[i + 1]; if (step === 3) p += n[i + 2]; if (Math.abs(x) > 1e5 || Math.abs(y) > 1e5) return null; points.push([x / 10, y / 10, step === 3 ? Math.max(0, Math.min(1, p / 31)) : 0.5]); }
  return { kind: m[1], color: Math.min(COLORS - 1, Number(m[2])), width: Math.max(0.5, Math.min(80, Number(m[3]) / 10)), pressed: step === 3, points };
}
// 너무 촘촘한 점은 뺀다. 끝 점은 남긴다
export function sparse(points) {
  const out = []; points.forEach((p, i) => { const q = out.at(-1); if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) >= NEAR) out.push(p); else if (i === points.length - 1 && out.length > 1) out[out.length - 1] = p; });
  return out.slice(0, MOST);
}

const f = (n) => Math.round(n * 100) / 100, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const line = (p) => curve(p.length > 1 ? p : [p[0], [p[0][0] + 0.01, p[0][1]]]);
function outline(p) {
  let d = ''; p.forEach((a, i) => { const m = mid(a, p[(i + 1) % p.length]); d += i ? `Q${f(a[0])} ${f(a[1])} ${f(m[0])} ${f(m[1])}` : `M${f(m[0])} ${f(m[1])}`; }); const m = mid(p[0], p[1]);
  return d + `Q${f(p[0][0])} ${f(p[0][1])} ${f(m[0])} ${f(m[1])}Z`;
}
const el = (tag, attrs, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); e.append(...kids); return e; };
// 획을 그린 <path>. 필압이 있으면 굵기가 변하는 모양, 없으면 고른 선
export function shape(t, path) {
  path ||= el('path', {});
  const thick = t.pressed && t.kind === 'p' && t.points.length > 1 && getStroke(t.points, { size: t.width * 1.5, thinning: 0.65, smoothing: 0.5, streamline: 0.2, simulatePressure: false, easing: (v) => v ** 0.6, last: true }), flat = !thick || thick.length < 3;
  path.setAttribute('d', flat ? line(t.points) : outline(thick)); path.setAttribute('class', (t.kind === 'm' ? 'mark ' : '') + 'pen-' + t.color);
  const look = flat ? { fill: 'none', stroke: 'currentColor', 'stroke-width': t.width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } : { fill: 'currentColor', stroke: 'none' }; for (const k in look) path.setAttribute(k, look[k]);
  return path;
}
export const sheet = (...kids) => el('svg', { class: 'draw-sheet', role: 'img' }, ...kids);
export const layer = () => el('g', {});
export const bottomOf = (t) => Math.max(...t.points.map((p) => p[1])) + t.width / 2;

export const strokesOf = (json) => (json.content || []).map((n) => unpack(n.attrs && n.attrs.s)).filter(Boolean);
export const drawingKey = (json) => 'drawing:' + (json.content || []).map((n) => n.attrs.s).join(' ') + (json.attrs || {}).w;
// 내보내거나 AI 에게 보일 그림(PNG). 빈 아래쪽은 잘라 낸다
export async function drawPicture(json) {
  const all = strokesOf(json), W = Math.max(40, Math.min(WIDE, Number(json.attrs.w) || WIDTH)), H = Math.max(40, Math.min(TALL, all.length ? Math.ceil(Math.max(...all.map(bottomOf))) + 12 : 40)), k = Math.min(3, 4000 / H, 4000 / W);
  const paint = (t) => { const p = shape(t), c = (t.kind === 'm' ? PRINT_MARK : PRINT)[t.color]; for (const a of ['fill', 'stroke']) if (p.getAttribute(a) === 'currentColor') p.setAttribute(a, c); if (t.kind === 'm') p.setAttribute('opacity', '0.55'); return p; };
  const svg = el('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: `0 0 ${W} ${H}`, width: Math.round(W * k), height: Math.round(H * k) }, el('rect', { width: W, height: H, fill: '#fff' }), ...all.filter((t) => t.kind === 'm').map(paint), ...all.filter((t) => t.kind === 'p').map(paint));
  const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg)); await img.decode();
  const c = document.createElement('canvas'); c.width = Math.round(W * k); c.height = Math.round(H * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise((yes, no) => c.toBlob((b) => (b ? yes(b) : no(new Error('image'))), 'image/png')); c.width = c.height = 0;
  return { blob, ext: 'png', w: W, h: H, type: 'image/png', small: new Uint8Array(await blob.arrayBuffer()) };
}
