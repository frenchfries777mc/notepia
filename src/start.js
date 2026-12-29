// 시작. PC 앱의 단축키로 뜬 작은 창(?quick)이면 빠른 메모만, 아니면 전체 화면을 켠다.
import { inApp } from './shell.js';

const run = inApp && /[?&]quick\b/.test(location.search) ? import('./quick.js') : import('./main.js');
run.catch((e) => console.error(e));
