// 화면 언어. 그리기 전에 정한다: 주소의 ?lang=en 이나 #en(설명 페이지만), 고른 것, 기기 언어, 영어 순서.
// 첫 화면(index.html)에서는 data-langs 에 적힌 번역 파일도 불러온다. 한국어는 코드에 적힌 그대로라 파일이 없다.
(function () {
  var ALL = ['ko', 'en', 'ja', 'es', 'fr', 'de', 'pt', 'it', 'ru', 'ar', 'nl', 'pl', 'sv'];
  var me = document.currentScript, files = me.getAttribute('data-langs'), root = document.documentElement, pick = null, i;
  var known = function (v) { v = String(v || '').slice(0, 2).toLowerCase(); return ALL.indexOf(v) >= 0 ? v : null; };
  if (!files) { var m = /[?&]lang=(\w\w)\b/.exec(location.search) || /^#(\w\w)$/.exec(location.hash); pick = m && known(m[1]); }
  if (!pick) try { pick = known(localStorage.getItem('notepia.lang')); } catch (e) { /* 저장소를 못 쓰는 브라우저 */ }
  var list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language];
  for (i = 0; !pick && i < list.length; i++) pick = known(list[i]);
  pick = pick || 'en'; root.lang = pick; root.dir = pick === 'ar' ? 'rtl' : 'ltr';
  // 설명 페이지(pages/)에는 모든 언어의 글이 있고, developers.css 가 이 언어의 글만 보여 준다
  if (!files) {
    root.className = 'one';
    document.addEventListener('DOMContentLoaded', function () {
      var page = document.querySelector('article[lang=' + pick + ']'), link = document.querySelector('nav a[lang=' + pick + ']'), id = location.hash.slice(1);
      if (page) document.title = page.getAttribute('data-title');
      if (link) link.setAttribute('aria-current', 'true');
      var at = /^[a-z]+$/.test(id) && document.getElementById(id + '-' + pick);
      if (at) at.scrollIntoView();
    });
    return;
  }
  var v = new RegExp('\\b' + pick + ':(\\w+)').exec(files);
  if (v) document.write('<script src="dist/lang/' + pick + '.js?v=' + v[1] + '"><\/script>');
})();
