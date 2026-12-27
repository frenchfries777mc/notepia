// 그래프로 그릴 식 읽기 시험. node test/formula.mjs
import assert from 'node:assert/strict';
import { formula, formulas, texOf } from '../src/formula.js';
import { autoView, trace } from '../src/plot.js';
const near = (a, b, what) => assert.ok(!Number.isFinite(b) ? !Number.isFinite(a) : Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), what + ': ' + a + ' ≠ ' + b);
const { sin, cos, tan, log, log10, sqrt, abs, PI, E, cbrt, floor } = Math;
const XS = [-2.7, -1, -0.3, 0.4, 1, 2.3, 7];
const same = (src, f) => {   // 읽은 값이 맞고, 다시 적은 LaTeX 와 글도 같은 식으로 읽힌다
  const c = formula(src); assert.equal(c.kind, 'y', src);
  for (const [s, k] of [[src, c], [c.tex, formula(c.tex)], [c.text, formula(c.text)]]) for (const x of XS) near(k.f(x), f(x), src + ' → ' + s + ' x=' + x);
};
for (const [src, f] of [
  ['y = x²', (x) => x * x], ['x^2', (x) => x * x], ['Y=X^2', (x) => x * x], ['y=-x^2', (x) => -x * x], ['y=(-x)^2+1', (x) => x * x + 1], ['y=2x^3-4x+1', (x) => 2 * x ** 3 - 4 * x + 1], ['y=x^10', (x) => x ** 10], ['y=x^{-1}', (x) => 1 / x], ['y=x⁻²', (x) => x ** -2],
  ['y=1/2x', (x) => x / 2], ['y=1/(2x)', (x) => 1 / (2 * x)], ['y=x/2/3', (x) => x / 6], ['y=x/(2/3)', (x) => x * 1.5], ['y=x-(2-x)', (x) => 2 * x - 2], ['y=x-(-2)', (x) => x + 2], ['y=2*-x', (x) => -2 * x], ['y=2(x+1)(x-3)', (x) => 2 * (x + 1) * (x - 3)], ['y=½x', (x) => x / 2], ['y=0.5x+.25', (x) => x / 2 + 0.25],
  ['y=\\frac{x^2+1}{2x}', (x) => (x * x + 1) / (2 * x)], ['y=\\dfrac12x', (x) => x / 2], ['y=\\left(x+1\\right)^{2}', (x) => (x + 1) ** 2], ['y=3\\cdot\\frac{1}{x}', (x) => 3 / x], ['y = 3 × 4^x', (x) => 3 * 4 ** x],
  ['y=sinx', sin], ['y=Sin(x)', sin], ['y=2sin2x', (x) => 2 * sin(2 * x)], ['y=sin 2x cos x', (x) => sin(2 * x) * cos(x)], ['y=sin(x)x', (x) => sin(x) * x], ['y=xsin(x)', (x) => x * sin(x)], ['y=sin^2 x', (x) => sin(x) ** 2], ['y=sin(x)^2', (x) => sin(x) ** 2], ['y=\\sin^2 x+\\cos^{2}x', () => 1], ['y=sin x^2', (x) => sin(x * x)], ['y=sin x/2', (x) => sin(x) / 2], ['y=sin(x/2)', (x) => sin(x / 2)], ['y=\\sin\\frac{x}{2}', (x) => sin(x / 2)], ['y=\\sin^{-1}x', Math.asin], ['y=(arctan x)^2', (x) => Math.atan(x) ** 2], ['y=\\tan\\left(x-\\frac{\\pi}{4}\\right)', (x) => tan(x - PI / 4)], ['y=sin(πx)', (x) => sin(PI * x)], ['y=sin -x', (x) => sin(-x)], ['y=sin(cos(x))', (x) => sin(cos(x))], ['y=(sin x)(x+1)', (x) => sin(x) * (x + 1)], ['y=1/sin(x)', (x) => 1 / sin(x)],
  ['y=e^x', (x) => E ** x], ['y=e^{-x^2}', (x) => E ** -(x * x)], ['y=e^-x', (x) => E ** -x], ['y=2^-x+1', (x) => 2 ** -x + 1], ['y=x^2^x', (x) => x ** (2 ** x)], ['y=ln x', log], ['y=ln|x|', (x) => log(abs(x))], ['y=log x', log10], ['y=\\log_2 x', (x) => log(x) / log(2)], ['y=\\log_{\\frac12}(x+1)', (x) => log(x + 1) / log(0.5)], ['y=xe^x', (x) => x * E ** x],
  ['y=√x', sqrt], ['y=√(x+1)', (x) => sqrt(x + 1)], ['y=\\sqrt{x}+2', (x) => sqrt(x) + 2], ['y=\\sqrt[3]{x}', cbrt], ['y=\\sqrt[5]{x}', (x) => Math.sign(x) * abs(x) ** 0.2], ['y=x^(1/3)', cbrt], ['y=x^(2/3)', (x) => cbrt(x) ** 2], ['y=x^0.5', sqrt], ['y=√2x', (x) => sqrt(2) * x],
  ['y=|x|', abs], ['y=|x-1|+|x+1|', (x) => abs(x - 1) + abs(x + 1)], ['y=||x|-1|', (x) => abs(abs(x) - 1)], ['y=2|x|x', (x) => 2 * abs(x) * x], ['y=|(|x|-1)x|', (x) => abs((abs(x) - 1) * x)], ['y=\\left|x^2-4\\right|', (x) => abs(x * x - 4)], ['y=\\lfloor x\\rfloor', floor], ['y=floor(x/2)', (x) => floor(x / 2)],
  ['f(x)=x+1', (x) => x + 1], ['y=f(x)=x^3', (x) => x ** 3], ['x^2=y', (x) => x * x], ['y=3', () => 3], ['y=0.0000001x', (x) => 1e-7 * x], ['y＝（x＋１）', (x) => x + 1]
]) same(src, f);
assert.equal(formula('g(x)=1/x').tex, 'g(x)=\\frac{1}{x}'); assert.equal(formula('2x+1').tex, 'y=2x+1');
assert.equal(formula('x=2').kind, 'x'); assert.equal(formula('x=y^2').f(3), 9); assert.equal(formula('y^2=x').kind, 'x'); assert.equal(formula('y^2=2x').kind, 'xy');
const circle = formula('x^2+y^2=4'); assert.equal(circle.kind, 'xy'); assert.equal(circle.f(2, 0), 0); assert.equal(formula('y=xy+1').kind, 'xy');
for (const [bad, m] of [['y=ax', /^a 값/], ['y>x', /부등식/], ['y=', /읽을 수/], ['y=x+', /읽을 수/], ['y=(x', /읽을 수/], ['y=x2', /읽을 수/], ['y=[x]', /floor/], ['E=mc^2', /값을/], ['1=2', /x나 y/], ['x+y', /= 이/], ['y=x=2', /읽을 수/], ['y=sin', /읽을 수/], ['y=alert(1)', /값을/], ['안녕', /값을/], ['x'.repeat(400), /길어요/], ['', /읽을 수/]]) assert.throws(() => formula(bad), { message: m }, bad);
assert.equal(formulas('\\begin{cases} y=x \\\\ y=2x \\end{cases}').length, 2); assert.equal(formulas(texOf(formulas('y=x\ny=x^2, x=1'))).length, 3); assert.throws(() => formulas('1\n2\n3\n4\n5\n6'), /5개/); assert.throws(() => formulas('y=x\ny=k'), { message: /^y=k: k 값/ });

// 그리기: 끊긴 자리는 잇지 않고, 가파른 곳은 잇는다
const W = 480, H = 300, V = { x0: -8, x1: 8, y0: -5, y1: 5 }, runs = (src, v = V) => trace(formula(src), v, W, H);
for (const [src, n] of [['y=x^9', 1], ['y=1/x', 2], ['y=tan x', 5], ['y=floor(x)', 11], ['y=√x', 1], ['y=ln x', 1], ['x=1', 1], ['x^2+y^2=4', 1], ['y=1000x', 1], ['y=abs(x)/x', 2], ['xy=1', 2], ['x^2-y^2=1', 2], ['y=sqrt(-1-x^2)', 0]]) assert.equal(runs(src).length, n, src + ' 조각 ' + runs(src).length);
const root = runs('y=√x')[0][0]; assert.ok(abs(root[0] - W / 2) < 0.01 && abs(root[1] - H / 2) < 0.6, '√x 는 원점에서 시작 ' + root); assert.ok(runs('y=ln x')[0][0][1] > H, 'ln x 는 아래 끝까지');
for (const [x, y] of runs('x^2+y^2=4')[0]) near(Math.round(Math.hypot((x / W) * 16 - 8, 5 - (y / H) * 10) * 1000) / 1000, 2, '원');
const view = (s) => autoView(formulas(s)), inside = (v, x, y) => x >= v.x0 && x <= v.x1 && y >= v.y0 && y <= v.y1;
assert.deepEqual(view('x^2'), V); assert.deepEqual(view('y=1/x'), V); assert.deepEqual(view('sin x'), V); assert.deepEqual(view('y=3'), V);
assert.ok(inside(view('y=x^2+50'), 0, 50)); assert.ok(inside(view('y=√(x-30)'), 40, sqrt(10))); assert.ok(inside(view('x^2+y^2=900'), 30, 0)); assert.ok(inside(view('y=40'), 0, 40)); assert.ok(inside(view('x=50'), 50, 0)); assert.ok(view('x^2+y^2=0.01').x1 < 1); assert.ok(inside(view('y=x\ny=x^2+50'), 0, 50) && inside(view('y=x\ny=x^2+50'), 0, 0));
console.log('FORMULA_OK');
