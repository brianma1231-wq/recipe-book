'use strict';
/*
 * 오류 기록. 다른 코드보다 먼저 읽어서, 프로그램이 시작하다 멈춘 경우까지 남긴다.
 * 기록은 이 기기의 브라우저 안(localStorage)에만 보관하고 어디로도 보내지 않는다.
 * kind '오류'  : 예상하지 못한 문제. 화면에 "오류 보기" 표시가 뜬다.
 * kind '안내'  : 사용자에게 이유를 알려 준 문제 (예: 열 수 없는 사진). 기록만 남긴다.
 */
const ErrorLog = (() => {
  const KEY = 'my-recipe-book-errors';
  const MAX = 30;
  const listeners = new Set();
  let items = [];
  try { items = JSON.parse(localStorage.getItem(KEY)) || []; } catch (_) { items = []; }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(items)); } catch (_) { /* 저장 못 해도 화면에는 보인다 */ }
    listeners.forEach((f) => { try { f(); } catch (_) { /* 무시 */ } });
  }

  function add(kind, err) {
    const message = err && err.message ? `${err.name && err.name !== 'Error' ? `${err.name}: ` : ''}${err.message}` : String(err);
    items.push({
      time: new Date().toISOString(),
      kind,
      message: message.slice(0, 500),
      stack: err && err.stack ? String(err.stack).slice(0, 1500) : '',
      page: location.hash || '#/',
      version: typeof APP_VERSION === 'string' ? APP_VERSION : '?',
      seen: false,
    });
    if (items.length > MAX) items = items.slice(-MAX);
    save();
  }

  window.addEventListener('error', (e) => add('오류', e.error || new Error(`${e.message} (${e.filename}:${e.lineno})`)));
  window.addEventListener('unhandledrejection', (e) => add('오류', e.reason));

  return {
    add,
    list: () => items.slice(),
    unseen: () => items.filter((x) => x.kind === '오류' && !x.seen).length,
    errorCount: () => items.filter((x) => x.kind === '오류').length,
    markSeen() { items.forEach((x) => { x.seen = true; }); save(); },
    clear() { items = []; save(); },
    onChange: (f) => listeners.add(f),
  };
})();
