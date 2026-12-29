// 앱 색깔. 기기에 기억해 두고, 화면을 그리기 전에(머리말에서) 바로 적용한다. 목록의 첫 색이 기본이다.
const Theme = (() => {
  const KEY = 'my-recipe-book-theme';
  const LIST = [['charcoal', '다크그레이', '#3a3d40'], ['green', '초록', '#24633f'], ['orange', '주황', '#b8520f']];
  function get() {
    try {
      const v = localStorage.getItem(KEY);
      return LIST.some(([x]) => x === v) ? v : LIST[0][0];
    } catch (_) { return LIST[0][0]; }
  }
  function apply(v) {
    document.documentElement.dataset.theme = v;
    const meta = document.querySelector('meta[name="theme-color"]');
    const t = LIST.find(([x]) => x === v);
    // 맨 위 줄이 흰색이라 브라우저·상태 표시줄 색은 늘 흰색
    if (meta && t) meta.content = '#ffffff';
  }
  function set(v) {
    try { localStorage.setItem(KEY, v); } catch (_) { /* 저장하지 못해도 이번에는 바뀐다 */ }
    apply(v);
  }
  apply(get());
  return { LIST, get, set };
})();
