// 첫 화면이 번쩍이지 않게 그리기 전에 테마를 정한다. 고른 적이 없으면 기기 설정을 따른다.
(function () { var t; try { t = localStorage.getItem('notepia.theme'); } catch (e) { t = null; } document.documentElement.dataset.theme = t === 'dark' || t === 'light' ? t : (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); })();
