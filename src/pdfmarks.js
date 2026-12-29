// PDF 필기의 자료. 메모 문서(Yjs) 안의 'pdf' 표에 획마다 따로 둔다: '<파일 경로>|<획 번호>' → { p: 쪽, k: 'h' 형광펜 또는 'n' 펜, c: 색 차례, w: 굵기, d: [x, y, dx, dy, …] }.
// 편집기의 노드가 아니라서 아직 새로 고치지 않은 화면이 메모를 고쳐도 지워지지 않고, 둘이 같은 쪽에 함께 그려도 둘 다 남는다. 권한, 실시간, 기기 저장은 메모와 같다.
// 길이는 모두 1/10 포인트 단위의 정수, 자리는 보이는 쪽의 왼쪽 위가 0.

export const LIGHT = ['#ffd93b', '#8fe58a', '#8fcbff', '#ff9ed2'], PEN = ['#1a1a1a', '#1d5bd8', '#d8262c'];
export const LIGHT_W = 14, PEN_W = 1.6;
// 촘촘한 점을 by 간격으로 솎는다. 그리는 동안에도 솎은 것으로 보여서, 저장한 획이 그릴 때와 똑같다
export function sparse(pts, by) { const out = [pts[0]]; for (const p of pts) if (Math.hypot(p[0] - out.at(-1)[0], p[1] - out.at(-1)[1]) >= by) out.push(p); if (out.at(-1) !== pts.at(-1)) out.push(pts.at(-1)); return out; }
const int = (v) => Number.isInteger(v);
const seen = new WeakMap();
// 남이 보낸 값이라 다 확인한다. 못 읽는 것은 null
export function readMark(v) {
  if (!v || typeof v !== 'object') return null; if (seen.has(v)) return seen.get(v);
  const { p, k, c, w, d } = v, colors = k === 'h' ? LIGHT : k === 'n' ? PEN : null; let m = null;
  if (colors && int(p) && p > 0 && int(c) && int(w) && w > 0 && w <= 2000 && Array.isArray(d) && d.length >= 2 && d.length % 2 === 0 && d.length <= 20000 && d.every(int)) {
    const pts = []; let x = 0, y = 0; for (let i = 0; i < d.length; i += 2) { x += d[i]; y += d[i + 1]; pts.push([x / 10, y / 10]); }
    const light = k === 'h'; m = { page: p, light, color: colors[Math.abs(c) % colors.length], width: w / 10, pts, flat: light && pts.length === 2 };
  }
  seen.set(v, m); return m;
}
export function writeMark({ page, light, color, width, pts }) {
  const d = []; let x = 0, y = 0;
  for (const [a, b] of pts) { const i = Math.round(a * 10), j = Math.round(b * 10); d.push(i - x, j - y); x = i; y = j; }
  return { p: page, k: light ? 'h' : 'n', c: color, w: Math.max(1, Math.round(width * 10)), d };
}

// 쪽의 글자 자리. text: pdf.js 의 getTextContent, view: 배율 1 의 viewport. 가로로 놓인 글자만
export function linesOf(text, view) {
  const [a, b, c, d, e, f] = view.transform, out = [];
  for (const { str, transform: t, width } of text.items) {
    if (!str || !str.trim() || !width) continue;
    const ux = a * t[0] + c * t[1], uy = b * t[0] + d * t[1], tall = Math.hypot(a * t[2] + c * t[3], b * t[2] + d * t[3]); if (ux <= 0 || Math.abs(uy) > ux * 0.02 || !tall) continue;
    const x = a * t[4] + c * t[5] + e, y = b * t[4] + d * t[5] + f; out.push({ x0: x, x1: x + width, y0: y - tall * 0.92, y1: y + tall * 0.26 });
  }
  return out;
}
// 형광펜으로 글줄을 따라 그었으면 그 줄에 반듯하게 맞춘다. 글이 없거나 줄을 벗어나면 손이 간 대로 둔다
export function snap(pts, lines) {
  const free = { pts: sparse(pts, 2), width: LIGHT_W }, ys = pts.map((p) => p[1]), xs = pts.map((p) => p[0]), top = Math.min(...ys), low = Math.max(...ys), left = Math.min(...xs), right = Math.max(...xs), mid = (top + low) / 2;
  const on = lines.filter((l) => l.x1 > left && l.x0 < right && mid > l.y0 - 2 && mid < l.y1 + 2).sort((p, q) => Math.abs(p.y0 + p.y1 - mid * 2) - Math.abs(q.y0 + q.y1 - mid * 2))[0]; if (!on) return free;
  const tall = on.y1 - on.y0; if (low - top > tall * 0.9) return free;
  const row = lines.filter((l) => l.x1 > left && l.x0 < right && Math.abs(l.y1 - on.y1) < tall * 0.5), x0 = Math.max(left, Math.min(...row.map((l) => l.x0)) - 1), x1 = Math.min(right, Math.max(...row.map((l) => l.x1)) + 1), y = (on.y0 + on.y1) / 2;
  return x1 - x0 < 1 ? free : { pts: [[x0, y], [x1, y]], width: tall };
}
