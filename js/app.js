'use strict';
/* 화면 담당 */
(() => {
  const view = document.getElementById('view');
  const toastBox = document.getElementById('toast');
  const DIFFICULTIES = ['쉬움', '보통', '어려움'];
  const LIST_LABEL = { cuisines: '요리 종류', styles: '맛 스타일' };

  // ---------- 도우미 ----------

  // 글자는 항상 텍스트로 넣으므로 입력 내용이 HTML로 실행되지 않는다.
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else if (k === 'class') node.className = v;
      else if (k === 'value') node.value = v;
      else node.setAttribute(k, v === true ? '' : v);
    }
    node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
    return node;
  }

  // 내용을 바꿔 넣는다. 조건이 맞지 않아 생긴 false, null 같은 빈 값은 빼서 화면에 글자로 찍히지 않게 한다.
  const fill = (node, ...children) =>
    node.replaceChildren(...children.flat().filter((c) => c !== null && c !== undefined && c !== false && c !== ''));

  // 창 열기. 열면서 첫 버튼(또는 영상)에 초록 테두리가 생기지 않도록 창 자체를 고른 상태로 둔다.
  function openDialog(d) {
    d.setAttribute('tabindex', '-1');
    d.showModal();
    try { d.focus({ preventScroll: true }); } catch (_) { /* 오래된 브라우저 */ }
  }

  // 둥근 켜고 끄기 버튼. 누르면 초록색이 켜지고 다시 누르면 꺼진다. { node, on(), set(v) }
  function toggleChip(icon, label, on = false, onChange = null) {
    let value = Boolean(on);
    const node = el('button', { type: 'button', class: 'chip-toggle', 'aria-pressed': String(value) },
      icon && el('span', { class: 'chip-icon', 'aria-hidden': 'true' }, icon), label);
    const set = (v) => { value = Boolean(v); node.setAttribute('aria-pressed', String(value)); };
    node.addEventListener('click', () => { set(!value); if (onChange) onChange(value); });
    return { node, on: () => value, set };
  }

  // 작은 (?) 버튼. 누르면 설명을 작은 창으로 보여준다.
  function helpButton(title, text) {
    return el('button', {
      type: 'button', class: 'help-btn', 'aria-label': `${title} 설명`, 'aria-haspopup': 'dialog',
      onclick: (e) => {
        e.stopPropagation();
        const pop = el('dialog', { class: 'help-pop', 'aria-label': title, onclose: () => pop.remove(), onclick: (ev) => { if (ev.target === pop) pop.close(); } },
          el('h3', {}, title), el('p', {}, text),
          el('div', { class: 'actions' }, el('button', { type: 'button', class: 'btn small', onclick: () => pop.close() }, '알겠어요')));
        document.body.append(pop);
        openDialog(pop);
      },
    }, '?');
  }

  const button = (label, cls, onclick, extra = {}) =>
    el('button', { type: 'button', class: `btn ${cls}`, onclick, ...extra }, label);

  // 한글을 조합하는 중에 누른 Enter는 무시한다.
  const onEnter = (action) => (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    action();
  };

  // 예/아니오로 묻는다(브라우저 확인 창은 "확인/취소"라 헷갈린다). 예를 누르면 true.
  // 예를 누른 그 순간에 답을 넘겨서, 이어서 여는 구글 창이 막히지 않게 한다.
  function askYesNo(message, { yes = '예', no = '아니오', danger = false } = {}) {
    return new Promise((resolve) => {
      const dialog = el('dialog', { class: 'ask', role: 'alertdialog', onclose: () => { dialog.remove(); resolve(false); } });
      const yesBtn = button(yes, danger ? 'danger' : 'primary', () => { resolve(true); dialog.close(); });
      const noBtn = button(no, '', () => { resolve(false); dialog.close(); });
      dialog.append(el('p', { class: 'ask-text' }, message), el('div', { class: 'actions' }, noBtn, yesBtn));
      document.body.append(dialog);
      openDialog(dialog);
      noBtn.focus();
    });
  }

  let toastTimer;
  // 버튼과 그 바로 아래 설명 한 쌍
  const choiceRow = (btn, ...desc) => el('div', { class: 'choice-row' }, btn, el('p', { class: 'hint choice-desc' }, ...desc));

  function toast(message, isError = false) {
    toastBox.textContent = message;
    toastBox.className = isError ? 'show error' : 'show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastBox.className = ''; }, isError ? 6000 : 2500);
  }

  function showError(err) {
    if (err instanceof UserError) {
      ErrorLog.add('안내', err);
      toast(err.message, true);
      return;
    }
    console.error(err);
    ErrorLog.add('오류', err);
    toast(err && err.name === 'QuotaExceededError'
      ? '저장 공간이 부족합니다. 기기의 공간을 비운 뒤 다시 저장해 주세요.'
      : '문제가 생겨 처리하지 못했습니다. 다시 시도해 주세요. "오류 보기"를 누르면 자세한 내용이 나옵니다.', true);
  }

  // 화면을 옮길 때 이전 화면에서 만든 사진 주소를 정리한다.
  let photoUrls = [];
  function photoUrl(blob) {
    const url = URL.createObjectURL(blob);
    photoUrls.push(url);
    return url;
  }

  const nameOf = (items, id) => (items.find((x) => x.id === id) || {}).name;

  const facts = (recipe) => [
    recipe.minutes && `${recipe.minutes}분`,
    recipe.difficulty,
    recipe.servings && `${recipe.servings}인분`,
  ].filter(Boolean).join(' · ');

  function tags(recipe, lists) {
    const cuisine = nameOf(lists.cuisines, recipe.cuisineId);
    const styles = lists.styles.filter((s) => recipe.styleIds.includes(s.id));
    return el('div', { class: 'tags' },
      cuisine && el('span', { class: 'tag cuisine' }, cuisine),
      styles.map((s) => el('span', { class: 'tag' }, s.name)));
  }

  // 아이콘 (고정된 그림이라 innerHTML로 넣어도 안전하다)
  const ICONS = {
    people: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    level: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/>',
  };
  function icon(name) {
    const span = el('span', { class: 'icon', 'aria-hidden': 'true' });
    span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
    return span;
  }

  // 상세 화면의 인분 · 시간 · 난이도 줄
  // 조리법 화면의 이름표 줄: 분량 / 소요시간 / 난이도(별 3개)
  const LEVEL_STARS = { 쉬움: 1, 보통: 2, 어려움: 3 };
  function factRows(recipe) {
    const n = LEVEL_STARS[recipe.difficulty];
    const items = [
      recipe.servings && ['people', '분량', `${recipe.servings}인분`],
      recipe.minutes && ['clock', '소요시간', `${recipe.minutes}분`],
      recipe.difficulty && ['level', '난이도', n
        ? [el('span', { class: 'level-stars', 'aria-hidden': 'true' }, '★'.repeat(n), el('span', { class: 'off' }, '★'.repeat(3 - n))), ` ${recipe.difficulty}`]
        : recipe.difficulty],
    ].filter(Boolean);
    if (!items.length) return null;
    return el('ul', { class: 'fact-icons fact-rows' }, items.map(([name, label, value]) =>
      el('li', {}, el('span', { class: 'fact-label' }, icon(name), label), el('span', { class: 'fact-value' }, value))));
  }

  const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (_) { return url; } };

  // 유튜브 영상 제목. 유튜브의 공개 조회 주소(oEmbed)에서 받아온다. 인터넷이 없거나 실패하면 ''.
  const ytTitles = new Map();
  function youtubeTitle(id) {
    if (!ytTitles.has(id)) {
      const watch = `https://www.youtube.com/watch?v=${id}`;
      const ask = (async () => {
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 6000);
          const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`, { signal: ctrl.signal, referrerPolicy: 'no-referrer', credentials: 'omit' });
          clearTimeout(timer);
          if (!res.ok) return '';
          const data = await res.json();
          return typeof data.title === 'string' ? data.title.trim().slice(0, 80) : '';
        } catch (_) { return ''; }
      })();
      ytTitles.set(id, ask);
      ask.then((t) => { if (!t) ytTitles.delete(id); }); // 실패하면 다음에 다시 물어본다
    }
    return ytTitles.get(id);
  }

  // 참고 링크 목록. 유튜브는 미리보기 그림 아래에 영상 제목을 보여준다. 인터넷이 없으면 그림만 빠진다.
  function linkList(links, cls = '') {
    if (!links || !links.length) return null;
    return el('ul', { class: `links ${cls}`.trim(), 'aria-label': '참고 링크' }, links.map((l) => {
      const yt = Model.youtubeId(l.url);
      const title = el('strong', {}, l.title || (yt ? '유튜브 영상' : hostOf(l.url)));
      if (yt && !l.title) youtubeTitle(yt).then((t) => { if (t) title.textContent = t; });
      return el('li', {}, el('a', { class: yt ? 'link yt' : 'link', href: l.url, target: '_blank', rel: 'noopener noreferrer' },
        yt && el('span', { class: 'yt-thumb' },
          el('img', { src: `https://i.ytimg.com/vi/${yt}/mqdefault.jpg`, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e) => e.target.remove() }),
          el('span', { class: 'yt-play', 'aria-hidden': 'true' }, '▶')),
        el('span', { class: 'link-text' },
          title,
          el('small', {}, yt ? 'YouTube' : hostOf(l.url)))));
    }));
  }

  // ---------- 단계 영상 ----------

  // 영상 재생 창. 하나를 만들어 두고 열 때마다 영상을 바꾼다. 닫으면 멈추고 메모리를 비운다.
  function videoPlayer() {
    let url = null;
    // 기기 기본 조작 막대 대신 두꺼운 진행 막대와 큰 재생 버튼을 직접 그린다.
    const video = el('video', { playsinline: true, preload: 'metadata', tabindex: '-1' });
    const caption = el('p', { class: 'viewer-caption', 'aria-live': 'polite' });
    const mmss = (s) => { const n = Number.isFinite(s) ? Math.max(0, Math.floor(s)) : 0; return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`; };
    const bigPlay = el('button', { type: 'button', class: 'vp-big', 'aria-label': '재생', onclick: (e) => { e.stopPropagation(); toggle(); } }, '▶');
    const playBtn = el('button', { type: 'button', class: 'vp-btn vp-play', 'aria-label': '재생', onclick: () => toggle() }, '▶');
    const now = el('span', { class: 'vp-time' }, '00:00');
    const total = el('span', { class: 'vp-time' }, '00:00');
    const seek = el('input', { type: 'range', class: 'vp-seek', min: 0, max: 1000, value: 0, step: 1, 'aria-label': '재생 위치' });
    const muteBtn = el('button', { type: 'button', class: 'vp-btn', 'aria-label': '소리 끄기', onclick: () => { video.muted = !video.muted; drawMute(); } }, '🔊');
    const fullBtn = el('button', {
      type: 'button', class: 'vp-btn', 'aria-label': '전체 화면',
      onclick: () => {
        if (video.webkitEnterFullscreen && !video.requestFullscreen) video.webkitEnterFullscreen();
        else if (video.requestFullscreen) video.requestFullscreen().catch(() => { if (video.webkitEnterFullscreen) video.webkitEnterFullscreen(); });
        else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
      },
    }, '⛶');
    let seeking = false;
    function toggle() { if (video.paused || video.ended) video.play().catch(() => {}); else video.pause(); }
    function drawPlay() {
      const playing = !video.paused && !video.ended;
      playBtn.textContent = playing ? '❚❚' : '▶';
      playBtn.setAttribute('aria-label', playing ? '일시 정지' : '재생');
      bigPlay.hidden = playing;
    }
    function drawMute() { muteBtn.textContent = video.muted ? '🔇' : '🔊'; muteBtn.setAttribute('aria-label', video.muted ? '소리 켜기' : '소리 끄기'); }
    function drawTime() {
      const d = video.duration;
      now.textContent = mmss(video.currentTime);
      total.textContent = mmss(d);
      const p = Number.isFinite(d) && d > 0 ? video.currentTime / d : 0;
      if (!seeking) seek.value = String(Math.round(p * 1000));
      seek.style.setProperty('--p', `${(Number(seek.value) / 10).toFixed(1)}%`);
    }
    video.addEventListener('play', drawPlay);
    video.addEventListener('pause', drawPlay);
    video.addEventListener('ended', drawPlay);
    video.addEventListener('timeupdate', drawTime);
    video.addEventListener('loadedmetadata', drawTime);
    video.addEventListener('click', toggle);
    seek.addEventListener('input', () => {
      seeking = true;
      const d = video.duration;
      if (Number.isFinite(d) && d > 0) video.currentTime = (Number(seek.value) / 1000) * d;
      seek.style.setProperty('--p', `${(Number(seek.value) / 10).toFixed(1)}%`);
      now.textContent = mmss(video.currentTime);
    });
    seek.addEventListener('change', () => { seeking = false; });
    const controls = el('div', { class: 'vp-bar' }, playBtn, now, seek, total, muteBtn, fullBtn);
    const clear = () => {
      video.pause();
      video.removeAttribute('src');
      video.load();
      if (url) URL.revokeObjectURL(url);
      url = null;
      seek.value = "0"; drawTime(); drawPlay();
    };
    video.addEventListener('error', () => {
      if (url) caption.textContent = '이 기기에서는 재생할 수 없는 영상 형식입니다. 영상을 넣은 기기에서는 재생될 수 있습니다.';
    });
    const dialog = el('dialog', {
      class: 'viewer video-viewer', 'aria-label': '영상 보기', onclose: clear,
      onclick: (e) => { if (e.target === dialog || e.target.classList.contains('viewer-photo')) dialog.close(); },
    },
      el('div', { class: 'viewer-photo vp' }, el('div', { class: 'vp-frame' }, video, bigPlay), controls),
      el('div', { class: 'viewer-bar' }, caption, el('div', { class: 'row' }, button('닫기', 'small', () => dialog.close()))));
    async function open(id, label) {
      try {
        const rec = await Store.getPhoto(id);
        if (!rec || rec.kind !== 'video') throw new UserError('영상을 찾을 수 없습니다. 영상을 빼고 저장한 백업에서 불러왔을 수 있습니다.');
        clear();
        url = URL.createObjectURL(rec.blob);
        caption.textContent = label;
        video.src = url;
        if (!dialog.open) openDialog(dialog);
        video.play().catch(() => { /* 자동 재생이 막히면 재생 버튼을 누르면 된다 */ });
      } catch (err) { showError(err); }
    }
    return { dialog, open };
  }

  // 단계 설명 글. 영상과 연결한 글은 눌러서 영상을 볼 수 있게 하고,
  // 설명에 없는 글이나 글을 정하지 않은 영상은 아래에 "▶ 영상 보기" 버튼으로 둔다.
  function stepText(step, stepNo, player, cls) {
    const text = step.text || '';
    const marks = [];
    const rest = [];
    step.videos.forEach((v, k) => {
      const label = step.videos.length > 1 ? `${stepNo}단계 영상 ${k + 1}` : `${stepNo}단계 영상`;
      const at = v.phrase ? text.indexOf(v.phrase) : -1;
      if (at >= 0 && !marks.some((m) => at < m.end && at + v.phrase.length > m.start)) {
        marks.push({ start: at, end: at + v.phrase.length, v, label });
      } else rest.push({ v, label });
    });
    marks.sort((a, b) => a.start - b.start);
    const parts = [];
    let pos = 0;
    for (const m of marks) {
      parts.push(text.slice(pos, m.start));
      parts.push(el('button', {
        type: 'button', class: 'video-link', 'aria-label': `${m.v.phrase} (영상 보기)`, onclick: () => player.open(m.v.id, `${m.label}: ${m.v.phrase}`),
      }, m.v.phrase));
      pos = m.end;
    }
    parts.push(text.slice(pos));
    return [
      text && el('p', { class: cls }, parts),
      rest.length > 0 && el('div', { class: 'video-buttons' }, rest.map(({ v, label }) =>
        el('button', { type: 'button', class: 'btn small video-btn', onclick: () => player.open(v.id, v.phrase ? `${label}: ${v.phrase}` : label) },
          `▶ ${v.phrase || '영상 보기'}`))),
    ];
  }

  // 계량 안내. 단위 목록의 기준과 같다.
  const MEASURES = [
    ['1컵', '200ml (계량컵 기준). 종이컵 가득은 약 180ml'],
    ['1큰술', '15ml. 밥숟가락으로는 약 1.5숟가락'],
    ['1작은술', '5ml. 큰술의 1/3'],
    ['1숟가락', '밥숟가락 1번. 약 10ml'],
    ['1국자', '약 100ml. 국자 크기에 따라 다름'],
    ['1꼬집', '엄지와 검지 두 손가락으로 집은 양'],
    ['1줌', '한 손으로 가볍게 쥔 양'],
    ['마늘 1쪽', '통마늘 한 알. 다진 마늘 1큰술은 마늘 3~4쪽 정도'],
    ['약간, 적당량', '맛을 보며 넣는 양'],
  ];
  function measureGuide() {
    const dialog = el('dialog', { class: 'sheet', 'aria-label': '계량 안내', onclick: (e) => { if (e.target === dialog) dialog.close(); } },
      el('h2', {}, '계량 안내'),
      el('p', { class: 'hint' }, '이 앱은 아래 기준으로 양을 계산합니다. 컵·큰술·작은술·ml은 서로 바꿔 더합니다.'),
      el('dl', { class: 'facts-list' }, MEASURES.flatMap(([a, b]) => [el('dt', {}, a), el('dd', {}, b)])),
      el('div', { class: 'row actions' }, button('닫기', '', () => dialog.close())));
    const open = button('계량 안내', 'small text', () => openDialog(dialog));
    return { open, dialog };
  }

  // 날짜는 기기의 현지 날짜를 '2026-12-13' 형식으로 다룬다.
  function today() {
    const d = new Date();
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  }
  const daysAgo = (date) => Math.round((Date.parse(today()) - Date.parse(date)) / 86400000);
  // 날짜 계산. 낮 12시로 두어 서머타임이 있는 지역에서도 날짜가 밀리지 않게 한다.
  const dateOf = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  const dateText = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const addDays = (s, n) => { const d = dateOf(s); d.setDate(d.getDate() + n); return dateText(d); };
  const addMonths = (s, n) => { const d = dateOf(s); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return dateText(d); };
  const weekStart = (s) => addDays(s, -dateOf(s).getDay()); // 일요일부터
  const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

  // 끼니. 지금 시각에 맞는 끼니를 기본으로 고른다.
  const SLOT_LABEL = { breakfast: '아침', lunch: '점심', dinner: '저녁' };
  const slotOf = (m) => (Store.SLOTS.includes(m.slot) ? m.slot : null);
  function nowSlot() {
    const h = new Date().getHours();
    return h < 11 ? 'breakfast' : h < 17 ? 'lunch' : 'dinner';
  }

  // ---------- 화면 이동 ----------

  const LEAVE_MESSAGE = '저장하지 않은 내용이 있습니다. 저장하지 않고 나갈까요?';
  let leaveGuard = null; // 작성 중인 내용이 있는지 알려주는 함수
  let pastePhotos = null; // 등록 화면에서 붙여넣은 사진을 받는 함수
  let currentHash = location.hash;
  let renderNo = 0;

  async function route() {
    const no = ++renderNo;
    const [page, id] = location.hash.replace(/^#\/?/, '').split('/');
    document.body.dataset.page = page || 'pick';
    const menu = ['backup', 'records', 'lists', 'account', 'share', 'terms', 'privacy', 'blocked', 'hidden-recipes', 'reports', 'help'].includes(page) ? 'me' : ['board-cook', 'board-user'].includes(page) ? 'board' : ['new', 'edit', 'recipe', 'cook'].includes(page) ? 'recipes' : page; // 내 정보 안의 화면은 내 정보 메뉴로 표시
    document.querySelectorAll('.topbar nav a, .tabbar a').forEach((a) => {
      if (a.getAttribute('href') === `#/${menu}`) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    const oldUrls = photoUrls;
    photoUrls = [];
    try {
      let made;
      if (page === 'new') made = await formPage(null);
      else if (page === 'edit') made = await formPage(id);
      else if (page === 'recipe') made = await detailPage(id);
      else if (page === 'cook') made = await cookPage(id);
      else if (page === 'board-cook') made = await boardCookPage(id);
      else if (page === 'board-user') made = boardUserPage(id);
      else if (page === 'blocked') made = blockedPage();
      else if (page === 'hidden-recipes') made = hiddenRecipesPage();
      else if (page === 'reports') made = reportsPage();
      else if (page === 'recipes') made = await listPage();
      else if (page === 'fridge') made = await fridgePage();
      else if (page === 'board') made = id ? await boardDetailPage(id) : boardPage();
      else if (page === 'backup') made = await backupPage();
      else if (page === 'me') made = await mePage();
      else if (page === 'records') made = await recordsPage();
      else if (page === 'lists') made = await listsPage();
      else if (page === 'account') made = await accountPage();
      else if (page === 'share') made = sharePage();
      else if (page === 'help') made = helpPage();
      else if (page === 'terms' || page === 'privacy') made = legalPage(page);
      else made = await pickPage();
      // 화면은 그냥 내용이거나, 나가기 확인·붙여넣기·정리할 일을 함께 가진 묶음이다.
      const { node, guard = null, paste = null, cleanup = null, mounted = null } = made instanceof Node ? { node: made } : made;
      if (no !== renderNo) { // 그 사이 다른 화면으로 이동함
        if (cleanup) cleanup();
        return;
      }
      endPage();
      pageCleanup = cleanup;
      leaveGuard = guard;
      pastePhotos = paste;
      view.replaceChildren(node);
      window.scrollTo(0, 0);
      if (mounted) mounted();
    } catch (err) {
      if (no !== renderNo) return;
      console.error(err);
      ErrorLog.add('오류', err);
      endPage();
      leaveGuard = null;
      pastePhotos = null;
      view.replaceChildren(el('div', { class: 'empty' },
        el('h1', {}, '조리법을 불러오지 못했습니다'),
        el('p', {}, '크롬이나 엣지의 일반 창에서 열었는지 확인해 주세요. 시크릿 창에서는 저장이 막힐 수 있습니다.'),
        button('다시 시도', 'primary', route)));
    } finally {
      oldUrls.forEach((u) => URL.revokeObjectURL(u));
    }
  }

  let allowMissingFor = null; // 사진이 없는 조리법이라도 고치겠다고 고른 조리법 id
  let pageCleanup = null; // 화면을 떠날 때 할 일 (예: 화면 꺼짐 방지 풀기)
  function endPage() {
    if (pageCleanup) pageCleanup();
    pageCleanup = null;
  }

  function go(hash) {
    leaveGuard = null;
    if (location.hash === hash) route();
    else location.hash = hash;
  }

  window.addEventListener('hashchange', () => {
    if (location.hash === currentHash) return; // 나가기를 취소해서 되돌린 경우
    if (leaveGuard && leaveGuard()) {
      // 일단 원래 화면으로 되돌리고 묻는다. 예를 누르면 가려던 화면으로 간다.
      const target = location.hash;
      location.hash = currentHash;
      askYesNo(LEAVE_MESSAGE).then((yes) => {
        if (!yes) return;
        leaveGuard = null;
        location.hash = target;
      });
      return;
    }
    leaveGuard = null;
    currentHash = location.hash;
    route();
  });

  window.addEventListener('beforeunload', (e) => {
    if (leaveGuard && leaveGuard()) { e.preventDefault(); e.returnValue = ''; }
  });

  document.addEventListener('paste', (e) => {
    const files = [...e.clipboardData.files];
    if (!pastePhotos || !files.length) return;
    // 글 칸에 글을 붙여넣는 중이면 방해하지 않는다.
    const typing = e.target.matches && e.target.matches('textarea, input:not([type=file])');
    if (typing && e.clipboardData.getData('text/plain')) return;
    e.preventDefault();
    pastePhotos(files);
  });

  // 사진 칸이 아닌 곳에 파일을 놓으면 브라우저가 그 파일을 열어 작성 중인 내용이 사라지므로 막는다.
  const hasFiles = (e) => Boolean(e.dataTransfer) && [...e.dataTransfer.types].includes('Files');
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e) || e.defaultPrevented) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'none';
  });
  window.addEventListener('drop', (e) => { if (hasFiles(e)) e.preventDefault(); });

  // 파일을 끌어다 놓을 수 있는 자리로 만든다.
  function dropArea(node, take) {
    node.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      node.classList.add('drop-here');
    });
    node.addEventListener('dragleave', (e) => {
      if (!node.contains(e.relatedTarget)) node.classList.remove('drop-here');
    });
    node.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      node.classList.remove('drop-here');
      const files = [...e.dataTransfer.files];
      if (files.length) take(files);
    });
  }

  // ---------- 오늘 뭐 먹지? ----------

  const RECENT_DAYS = 3;
  const TIME_LIMITS = [15, 30, 60, null];

  // 다른 화면에 다녀와도 고른 조건과 결과가 남도록 화면 밖에 둔다.
  const pick = {
    stage: 'choose', // choose: 조건 고르기, ready: 캐릭터와 뽑기 버튼, result: 결과
    mode: 'cuisines',
    chosen: { cuisines: new Set(), styles: new Set() },
    maxMinutes: null,
    skipRecent: false,
    resultId: null,
    mealId: null, // "이걸로 결정"으로 남긴 기록
    mealSlot: null, // 그 기록의 끼니
    lastId: null, // 방금 나온 요리
  };

  async function pickPage() {
    const [recipes, lists, meals, savedImages] = await Promise.all([
      Store.listRecipes(), Store.getLists(), Store.listMeals(), Store.getMeta('itemImages'),
    ]);
    if (!recipes.length) return emptyPage(lists);
    const images = Art.cleanImages(savedImages);

    // 그 사이 지운 항목이나 조리법은 잊는다.
    for (const key of Object.keys(pick.chosen)) {
      pick.chosen[key] = new Set(lists[key].map((x) => x.id).filter((x) => pick.chosen[key].has(x)));
    }
    if (!recipes.some((r) => r.id === pick.resultId)) pick.resultId = null;
    if (pick.stage === 'result' && !pick.resultId) pick.stage = 'ready';
    const kept = meals.find((m) => m.id === pick.mealId);
    if (kept) pick.mealSlot = slotOf(kept); else pick.mealId = null;

    // ----- 조건 -----
    const hasItem = (r, id) => (pick.mode === 'cuisines' ? r.cuisineId === id : r.styleIds.includes(id));
    const eatenRecently = (r) => meals.some((m) => m.recipeId === r.id && daysAgo(m.date) <= RECENT_DAYS);
    const conditions = {
      items: {
        active: () => pick.chosen[pick.mode].size > 0,
        test: (r) => [...pick.chosen[pick.mode]].some((id) => hasItem(r, id)),
        clear: () => pick.chosen[pick.mode].clear(),
        label: () => `${LIST_LABEL[pick.mode]} 조건 풀기`,
      },
      time: {
        active: () => pick.maxMinutes !== null,
        test: (r) => Boolean(r.minutes) && r.minutes <= pick.maxMinutes,
        clear: () => { pick.maxMinutes = null; },
        label: () => '조리 시간 조건 풀기',
      },
      recent: {
        active: () => pick.skipRecent,
        test: (r) => !eatenRecently(r),
        clear: () => { pick.skipRecent = false; },
        label: () => '최근 먹은 요리도 넣기',
      },
    };
    const candidates = (except) => recipes.filter((r) => Object.entries(conditions)
      .every(([key, c]) => key === except || !c.active() || c.test(r)));

    function changeCondition(change) {
      change();
      pick.resultId = null;
      pick.mealId = null;
      refresh();
    }

    // ----- 조건 버튼 -----
    const toggles = []; // { node, isOn }
    function toggle(label, isOn, change, extra, cls = 'chip') {
      const node = el('button', { type: 'button', class: cls, onclick: () => changeCondition(change) }, label, extra);
      toggles.push({ node, isOn });
      return node;
    }
    const modeButtons = ['cuisines', 'styles'].map((key) =>
      toggle(`${LIST_LABEL[key]}로 고르기`, () => pick.mode === key, () => { pick.mode = key; }));
    // 그림이 들어간 항목 카드
    const itemBoxes = ['cuisines', 'styles'].map((key) => {
      const chosen = () => pick.chosen[key];
      const cards = lists[key].map((item) => {
        const count = recipes.filter((r) => (key === 'cuisines' ? r.cuisineId === item.id : r.styleIds.includes(item.id))).length;
        return toggle(
          el('img', { class: 'pic-img', src: Art.itemImage(item, images), alt: '' }),
          () => chosen().has(item.id),
          () => { if (!chosen().delete(item.id)) chosen().add(item.id); },
          [el('span', { class: 'pic-name' }, item.name), el('span', { class: 'chip-count' }, `${count}개`)],
          'chip pic-chip');
      });
      return {
        key,
        node: el('fieldset', { class: 'field' },
          el('legend', {}, LIST_LABEL[key], el('small', {}, '여러 개 선택 가능, 안 고르면 전체')),
          cards.length ? el('div', { class: 'pic-chips' }, cards) : el('p', { class: 'hint' }, '등록된 항목이 없습니다. 조리법 등록 화면에서 추가할 수 있습니다.'),
          el('a', { class: 'btn small text pic-edit', href: '#/lists' }, '그림·목록 바꾸기')),
      };
    });
    const timeButtons = TIME_LIMITS.map((m) =>
      toggle(m ? `${m}분 이하` : '상관없음', () => pick.maxMinutes === m, () => { pick.maxMinutes = m; }));
    const recentBox = el('input', {
      type: 'checkbox', onchange: () => changeCondition(() => { pick.skipRecent = recentBox.checked; }),
    });

    const doneBtn = button('선택 완료', 'primary big', () => go('ready'));
    const countText = el('p', { class: 'pick-count', role: 'status' });
    const help = el('div', { class: 'pick-help' });

    function refresh() {
      toggles.forEach((t) => t.node.setAttribute('aria-pressed', String(t.isOn())));
      itemBoxes.forEach((b) => { b.node.hidden = b.key !== pick.mode; });
      recentBox.checked = pick.skipRecent;
      const count = candidates().length;
      doneBtn.disabled = count === 0;
      countText.textContent = count ? `조건에 맞는 조리법 ${count}개` : '조건에 맞는 조리법이 없습니다';
      fill(help, count ? [] : helpButtons());
    }

    // 하나만 풀어도 후보가 생기는 조건을 알려준다. 그런 조건이 없으면 모두 풀게 한다.
    function helpButtons() {
      const active = Object.entries(conditions).filter(([, c]) => c.active());
      const single = active.map(([key, c]) => ({ c, count: candidates(key).length })).filter((x) => x.count);
      if (!single.length) {
        return [
          el('p', {}, '조건을 하나만 풀어서는 나오는 요리가 없습니다.'),
          button('조건 모두 풀기', 'small', () => changeCondition(() => active.forEach(([, c]) => c.clear()))),
        ];
      }
      return [
        el('p', {}, '아래 조건을 풀면 고를 수 있습니다.'),
        ...single.map(({ c, count }) => button(`${c.label()} (${count}개)`, 'small', () => changeCondition(c.clear))),
      ];
    }

    // 고른 조건을 한 줄로
    function summary() {
      const names = lists[pick.mode].filter((x) => pick.chosen[pick.mode].has(x.id)).map((x) => x.name);
      return [
        names.length ? names.join('·') : `${LIST_LABEL[pick.mode]} 전체`,
        pick.maxMinutes ? `${pick.maxMinutes}분 이하` : '',
        pick.skipRecent ? `최근 ${RECENT_DAYS}일 먹은 요리 빼기` : '',
        `후보 ${candidates().length}개`,
      ].filter(Boolean).join(' · ');
    }

    // ----- 사진 -----
    const thumbs = new Map();
    async function thumbOf(recipe) {
      if (!recipe.coverPhotoId) return null;
      if (!thumbs.has(recipe.id)) {
        const photo = await Store.getPhoto(recipe.coverPhotoId);
        thumbs.set(recipe.id, photo ? photoUrl(photo.thumb) : null);
      }
      return thumbs.get(recipe.id);
    }
    // 사진이 없는 요리는 요리 종류 그림을 쓴다.
    function fallbackArt(recipe) {
      const item = lists.cuisines.find((x) => x.id === recipe.cuisineId);
      return Art.itemImage(item || { id: 'cuisine-etc', name: '' }, images);
    }

    // ----- 장면 -----
    const page = el('div', { class: 'pick' });
    const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

    function go(stage) {
      pick.stage = stage;
      if (stage !== 'result') pick.mealId = null;
      draw();
      window.scrollTo(0, 0);
      const focus = page.querySelector('[data-focus]');
      if (focus) focus.focus({ preventScroll: true });
    }

    // 1. 조건 고르기
    const filters = el('div', { class: 'pick-filters' },
      el('div', { class: 'chips modes', role: 'group', 'aria-label': '고르는 방식' }, modeButtons),
      ...itemBoxes.map((b) => b.node),
      el('fieldset', { class: 'field' },
        el('legend', {}, '조리 시간'),
        el('div', { class: 'chips' }, timeButtons)),
      el('label', { class: 'check' }, recentBox, `최근 ${RECENT_DAYS}일 안에 먹은 요리 빼기`),
      el('div', { class: 'pick-go pick-done' }, doneBtn, countText),
      help);

    // 2. 캐릭터와 뽑기 버튼
    const bubble = el('p', { class: 'chef-bubble', 'aria-live': 'polite' });
    const chef = el('div', { class: 'chef' });
    const drawBtn = button('뽑기', 'primary draw-btn', () => spin());
    const floats = el('div', { class: 'chef-floats', 'aria-hidden': 'true' });

    function readyScene() {
      const chosenItems = lists[pick.mode].filter((x) => pick.chosen[pick.mode].has(x.id));
      const shown = (chosenItems.length ? chosenItems : lists[pick.mode]).slice(0, 6);
      fill(floats, shown.map((item, i) => el('img', { class: `float f${i}`, src: Art.itemImage(item, images), alt: '' })));
      chef.className = 'chef';
      Dog.mount(chef); // 장면에 다시 붙을 때마다 그림 넘기기를 새로 시작
      bubble.textContent = '뭐 먹지…? 킁킁';
      drawBtn.disabled = candidates().length === 0;
      return el('section', { class: 'pick-stage', 'aria-label': '뽑기' },
        el('div', { class: 'stage-top' },
          button('← 조건 다시 고르기', 'small text', () => go('choose')),
          el('p', { class: 'stage-summary' }, summary())),
        el('div', { class: 'stage-main' }, floats, bubble, chef),
        el('div', { class: 'stage-go' }, drawBtn));
    }

    // 3. 결과
    const panel = el('section', { class: 'result reveal', 'aria-label': '뽑은 요리' });
    async function resultScene() {
      await drawResult();
      const small = el('div', { class: 'chef small happy' });
      Dog.mount(small);
      return el('div', { class: 'pick-result' },
        el('div', { class: 'stage-top' },
          button('← 조건 다시 고르기', 'small text', () => go('choose')),
          el('p', { class: 'stage-summary' }, summary())),
        el('div', { class: 'reveal-head' }, small, el('p', { class: 'reveal-say' }, '짜잔! 요리를 골랐어요. 오늘은 이거 어때요?')),
        panel);
    }

    async function drawResult() {
      const recipe = recipes.find((r) => r.id === pick.resultId);
      if (!recipe) { fill(panel); return null; }
      const url = (await thumbOf(recipe)) || null;
      const art = url ? null : fallbackArt(recipe);
      const title = el('h2', { tabindex: -1, 'data-focus': '' }, recipe.name);
      const viewLink = (cls) => el('a', { class: `btn ${cls}`, href: `#/recipe/${recipe.id}` }, '레시피 보기');
      const again = button('다시 뽑기', '', () => { go('ready'); spin(); });
      fill(panel,
        el('div', { class: 'reveal-photo' },
          url ? el('img', { class: 'result-photo', src: url, alt: '' })
            : el('div', { class: 'result-photo none' }, art && el('img', { class: 'result-art', src: art, alt: '' }), el('span', {}, '사진 없음')),
          el('span', { class: 'sparkle s1', 'aria-hidden': 'true' }, '✦'),
          el('span', { class: 'sparkle s2', 'aria-hidden': 'true' }, '✦'),
          el('span', { class: 'sparkle s3', 'aria-hidden': 'true' }, '✧'),
          el('span', { class: 'steam', 'aria-hidden': 'true' }, el('i'), el('i'), el('i'))),
        title,
        recipe.summary && el('p', { class: 'card-summary' }, recipe.summary),
        el('p', { class: 'facts' }, facts(recipe)),
        tags(recipe, lists),
        pick.mealId
          ? el('div', { class: 'decided-box' },
            el('p', { class: 'decided' }, pick.mealSlot ? `오늘 ${SLOT_LABEL[pick.mealSlot]}에 먹은 요리로 기록했습니다.` : '오늘 먹은 요리로 기록했습니다.'),
            el('div', { class: 'seg-group', role: 'group', 'aria-label': '끼니 바꾸기' }, Store.SLOTS.map((s) => el('button', {
              type: 'button', class: 'seg', 'aria-pressed': String(pick.mealSlot === s), onclick: () => changeSlot(s),
            }, SLOT_LABEL[s]))),
            el('div', { class: 'row actions' },
              viewLink('primary'), button('기록 취소', '', undecide), again,
              el('a', { class: 'btn text', href: '#/records' }, '내 요리 기록 보기')))
          : el('div', { class: 'row actions' },
            button('이걸로 결정', 'primary', () => decide(recipe)), viewLink(''), again));
      return title;
    }

    let deciding = false;
    async function decide(recipe) {
      if (deciding) return;
      deciding = true;
      try {
        const meal = await Store.addMeal(recipe.id, today(), nowSlot());
        if (!meals.some((m) => m.id === meal.id)) meals.push(meal);
        pick.mealId = meal.id;
        pick.mealSlot = slotOf(meal);
        await drawResult();
      } catch (err) { showError(err); }
      deciding = false;
    }
    async function changeSlot(slot) {
      if (slot === pick.mealSlot) return;
      try {
        const meal = await Store.setMealSlot(pick.mealId, slot);
        const at = meals.findIndex((m) => m.id === pick.mealId);
        if (at >= 0) meals.splice(at, 1);
        if (!meals.some((m) => m.id === meal.id)) meals.push(meal);
        pick.mealId = meal.id;
        pick.mealSlot = slotOf(meal);
        await drawResult();
        toast(`${SLOT_LABEL[pick.mealSlot]}으로 바꿨습니다.`);
      } catch (err) { showError(err); }
    }
    async function undecide() {
      try {
        await Store.deleteMeal(pick.mealId);
        const at = meals.findIndex((m) => m.id === pick.mealId);
        if (at >= 0) meals.splice(at, 1);
        pick.mealId = null;
        await drawResult();
        toast('먹은 기록을 취소했습니다.');
      } catch (err) { showError(err); }
    }

    // ----- 뽑기 -----
    const randomOf = (items) => items[Math.floor(Math.random() * items.length)];
    let spinning = false;

    async function spin() {
      if (spinning) return;
      const all = candidates();
      if (!all.length) {
        toast('조건에 맞는 조리법이 없습니다. 조건을 바꿔 주세요.', true);
        return;
      }
      // 후보가 둘 이상이면 방금 나온 요리는 뺀다.
      const pool = all.length > 1 ? all.filter((r) => r.id !== pick.lastId) : all;
      const winner = randomOf(pool);
      spinning = true;
      drawBtn.disabled = true;
      try {
        if (!calm()) await spinEffect(all);
        pick.resultId = winner.id;
        pick.lastId = winner.id;
        if (page.isConnected) go('result');
      } catch (err) { showError(err); }
      spinning = false;
      drawBtn.disabled = false;
    }

    // 캐릭터가 신나게 춤추는 동안 말풍선에 요리 이름이 빠르게 지나간다 (약 2초).
    async function spinEffect(all) {
      chef.className = 'chef excited';
      const names = [...all].sort(() => Math.random() - 0.5).slice(0, 12).map((r) => r.name);
      let wait = 60;
      for (let i = 0; wait < 300 && page.isConnected; i++) {
        bubble.textContent = names[i % names.length];
        await new Promise((r) => setTimeout(r, wait));
        wait *= 1.14;
      }
      bubble.textContent = '이거다! 멍!';
      await new Promise((r) => setTimeout(r, 350));
    }

    let drawNo = 0;
    async function draw() {
      const no = ++drawNo;
      page.dataset.stage = pick.stage;
      let parts;
      if (pick.stage === 'ready') parts = [readyScene()];
      else if (pick.stage === 'result') parts = [await resultScene()];
      else {
        refresh();
        parts = [el('h1', {}, '오늘 뭐 먹지?'), filters];
      }
      if (no !== drawNo) return;
      fill(page, parts);
    }
    await draw();
    return page;
  }

  // ---------- 목록 ----------

  // 예시(순두부찌개·카르보나라·떡볶이, 냉장고 재료 3개) 중 없는 것을 다시 넣는다
  async function addSamples(e) {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const n = await Samples.addMissing();
      toast(n ? `예시 ${n}개를 넣었습니다.` : '예시가 이미 모두 들어 있습니다.');
      route();
    } catch (err) { btn.disabled = false; showError(err); }
  }

  function emptyPage() {
    return el('div', { class: 'empty' },
      el('h1', {}, '아직 등록한 조리법이 없습니다'),
      el('p', {}, '조리법을 등록하면 그중에서 오늘 먹을 요리를 골라 드립니다. 예시 레시피를 넣어 먼저 둘러볼 수도 있습니다.'),
      el('div', { class: 'row center' },
        el('a', { class: 'btn primary', href: '#/new' }, '+ 새 레시피 등록'),
        button('예시 레시피 넣기', '', addSamples)));
  }

  // 다른 화면에 다녀와도 검색과 정렬이 남도록 화면 밖에 둔다.
  const listState = { q: '', cuisine: '', style: '', favOnly: false, sort: 'new', origin: '', fridge: null }; // fridge: 냉장고 재료로 찾기 { names: 고른 재료 }
  // 어디서 온 조리법인지 거르기: 내가 만든 것 / 모두의 레시피에서 담은 것 / 내가 공유한 것
  const ORIGINS = [['', '모든 조리법'], ['own', '내가 만든 것'], ['copied', '담은 레시피'], ['shared', '내가 공유한 것']];
  const isCopied = (r) => Boolean(r.source && r.source.sharedId);
  const boardState = { mineOnly: false, sort: 'popular', open: false, q: '', fridge: null }; // 모두의 레시피: 다른 화면에 다녀와도 남게
  let pendingShare = null; // 모두의 레시피에서 [공유 설정]을 누르면 내 조리법 화면에서 공유 창을 바로 연다
  const SORTS = [['new', '최근 등록순'], ['name', '이름순'], ['time', '조리 시간순'], ['eaten', '오래 안 먹은 순']];

  async function listPage() {
    const [recipes, lists, meals] = await Promise.all([Store.listRecipes(), Store.getLists(), Store.listMeals()]);
    if (!recipes.length) return emptyPage(lists);
    if (!lists.cuisines.some((c) => c.id === listState.cuisine)) listState.cuisine = '';
    if (!lists.styles.some((s) => s.id === listState.style)) listState.style = '';

    let sharedIds = new Set(); // 내가 공유한 조리법. 화면을 그린 뒤 서버에 물어 채운다
    const lastEaten = new Map();
    for (const m of meals) {
      if (m.date <= today() && (lastEaten.get(m.recipeId) || '') < m.date) lastEaten.set(m.recipeId, m.date); // 앞날짜(예정)는 빼고
    }
    const cards = new Map(await Promise.all(recipes.map(async (r) => [r.id, await recipeCard(r, lists, lastEaten.get(r.id))])));

    // 냉장고 재료로 찾기: 찾은 레시피와 그 결과(더 필요한 재료). 없으면 null
    let fridgeHits = null;
    if (listState.fridge) {
      const [pantry, staples] = await Promise.all([Store.listPantry(), getStaples()]);
      const found = Fridge.find(recipes, pantry, { staples, must: listState.fridge.names });
      fridgeHits = new Map(found.map((x, i) => [x.recipe.id, { result: x.result, rank: i }]));
    } else if (listState.sort === 'fridge') listState.sort = 'new';
    const clearFridge = () => { listState.fridge = null; if (listState.sort === 'fridge') listState.sort = 'new'; route(); };

    const byName = (a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true });
    const sorters = {
      new: (a, b) => b.createdAt.localeCompare(a.createdAt),
      name: byName,
      time: (a, b) => (a.minutes || Infinity) - (b.minutes || Infinity) || byName(a, b),
      // 한 번도 안 먹은 요리가 먼저, 그다음 먹은 지 오래된 순서
      eaten: (a, b) => (lastEaten.get(a.id) || '').localeCompare(lastEaten.get(b.id) || '') || byName(a, b),
      fridge: (a, b) => (fridgeHits ? fridgeHits.get(a.id).rank - fridgeHits.get(b.id).rank : 0),
    };
    function matches(r) {
      const words = listState.q.toLowerCase().split(/\s+/).filter(Boolean);
      const text = [r.name, r.summary, ...r.ingredients.map((g) => g.name)].join('\n').toLowerCase();
      return words.every((w) => text.includes(w))
        && (!listState.cuisine || r.cuisineId === listState.cuisine)
        && (!listState.style || r.styleIds.includes(listState.style))
        && (!listState.favOnly || r.favorite)
        && (!fridgeHits || fridgeHits.has(r.id))
        && (!listState.origin || (listState.origin === 'copied' ? isCopied(r) : listState.origin === 'shared' ? sharedIds.has(r.id) : !isCopied(r)));
    }

    const select = (key, label, options) => {
      const node = el('select', { 'aria-label': label, onchange: () => { listState[key] = node.value; update(); } },
        options.map(([value, text]) => el('option', { value }, text)));
      node.value = listState[key];
      return node;
    };
    const search = el('input', {
      type: 'search', value: listState.q, placeholder: '요리 이름이나 재료로 검색', 'aria-label': '요리 이름이나 재료로 검색',
      oninput: () => { listState.q = search.value; update(); },
    });
    const cuisineSel = select('cuisine', '요리 종류', [['', '모든 종류'], ...lists.cuisines.map((c) => [c.id, c.name])]);
    const styleSel = select('style', '맛 스타일', [['', '모든 맛 스타일'], ...lists.styles.map((s) => [s.id, s.name])]);
    const sortSel = select('sort', '정렬', fridgeHits ? [['fridge', '냉장고 맞춤순'], ...SORTS] : SORTS);
    const originSel = select('origin', '어디서 온 조리법', ORIGINS);
    const favBox = el('input', { type: 'checkbox', onchange: () => { listState.favOnly = favBox.checked; update(); } });
    favBox.checked = listState.favOnly;

    const countText = el('span', { class: 'count', 'aria-live': 'polite' });
    const box = el('div', { class: 'cards', 'data-view': readView(LIST_VIEW_KEY, LIST_VIEWS) });
    const viewButtons = LIST_VIEWS.map(([value, label]) => el('button', {
      type: 'button', class: 'seg', 'aria-pressed': String(box.dataset.view === value),
      onclick: () => {
        box.dataset.view = value;
        saveView(LIST_VIEW_KEY, value);
        viewButtons.forEach((b, k) => b.setAttribute('aria-pressed', String(LIST_VIEWS[k][0] === value)));
      },
    }, label));
    const none = el('div', { class: 'empty compact' },
      el('p', {}, listState.fridge ? '냉장고 재료로 만들 수 있는 레시피가 없습니다. 재료를 다르게 골라 보세요.' : '조건에 맞는 조리법이 없습니다.'),
      button('검색과 조건 지우기', '', () => {
        if (listState.fridge) { Object.assign(listState, { q: '', cuisine: '', style: '', favOnly: false, origin: '' }); clearFridge(); return; }
        Object.assign(listState, { q: '', cuisine: '', style: '', favOnly: false, origin: '' });
        search.value = ''; cuisineSel.value = ''; styleSel.value = ''; favBox.checked = false; originSel.value = '';
        update();
      }));

    function update() {
      const shown = recipes.filter(matches).sort(sorters[listState.sort]);
      box.replaceChildren(...shown.map((r) => {
        const card = cards.get(r.id);
        const old = card.querySelector('.fridge-line');
        if (old) old.remove();
        if (fridgeHits) card.querySelector('.card-body').append(fridgeLine(fridgeHits.get(r.id).result));
        return card;
      }));
      countText.textContent = shown.length === recipes.length ? `${recipes.length}개` : `${recipes.length}개 중 ${shown.length}개`;
      none.hidden = shown.length > 0;
    }
    update();
    // 내가 공유한 조리법에 "공유 중" 표시
    const markShared = () => Share.mine().then((map) => {
      sharedIds = new Set(map.keys());
      for (const id of sharedIds) {
        const badges = cards.has(id) && cards.get(id).querySelector('.card-badges');
        if (badges && !badges.querySelector('.shared')) badges.prepend(el('span', { class: 'origin-tag shared' }, '공유 중'));
      }
      if (listState.origin === 'shared') update();
    }).catch(() => {});

    return {
      mounted: markShared,
      node: el('div', {},
        el('div', { class: 'page-head' }, el('h1', {}, '내 레시피 ', countText), el('a', { class: 'btn primary', href: '#/new' }, '+ 새 레시피 등록')),
        fridgeHits && fridgeBanner(listState.fridge.names, clearFridge),
        el('div', { class: 'list-tools' },
          search,
          el('div', { class: 'row' },
            cuisineSel, styleSel,
            el('label', { class: 'check' }, favBox, '즐겨찾기만'),
            el('label', { class: 'sort' }, '정렬', sortSel),
            originSel),
          el('div', { class: 'seg-group list-view', role: 'group', 'aria-label': '목록 보기 방식' }, viewButtons)),
        none,
        box),
    };
  }

  async function recipeCard(recipe, lists, eatenOn) {
    const photo = recipe.coverPhotoId ? await Store.getPhoto(recipe.coverPhotoId) : null;
    return el('a', { class: 'card', href: `#/recipe/${recipe.id}` },
      photo
        ? el('img', { class: 'card-photo', src: photoUrl(photo.thumb), alt: '', loading: 'lazy' })
        : el('div', { class: 'card-photo none' }, '사진 없음'),
      el('div', { class: 'card-body' },
        el('div', { class: 'card-badges' }, Samples.isSample(recipe) && el('span', { class: 'origin-tag sample' }, '예시'), isCopied(recipe) && el('span', { class: 'origin-tag copied' }, `담은 레시피 · ${recipe.source.author || '비공개'}`)),
        el('h2', {}, recipe.favorite && el('span', { class: 'star', title: '즐겨찾기' }, '★ '), recipe.name),
        recipe.summary && el('p', { class: 'card-summary' }, recipe.summary),
        el('p', { class: 'facts' }, facts(recipe)),
        eatenOn && el('p', { class: 'eaten' }, `마지막으로 먹은 날 ${eatenOn}`),
        tags(recipe, lists)));
  }

  // ---------- 나의 냉장고 ----------

  // 기본 양념(소금·설탕·간장 등)을 늘 있는 것으로 칠지. 이 기기 설정, 처음에는 켜짐
  const getStaples = async () => (await Store.getMeta('pantryStaples')) !== false;
  // 냉장고에서 "이 재료로 찾기"에 고른 재료 id. 앱을 켜 둔 동안 남는다.
  const fridgePicked = new Set();
  // 냉장고 재료 놓는 순서(이 기기에 기억)
  const FRIDGE_SORT_KEY = 'my-recipe-book-fridge-sort';
  const FRIDGE_SORTS = [{ id: 'expiry', name: '유통기한 순' }, { id: 'kind', name: '종류별' }, { id: 'mine', name: '내가 놓은 순서' }];

  // 단위 칸(레시피 등록과 같은 목록). 목록에 없는 단위는 글자 칸으로 쓴다.
  function pantryUnitField(get, set) {
    const wrap = el('span', { class: 'unit-field' });
    let typing = false;
    const option = (u) => el('option', { value: u }, Units.NOTE[u] ? `${u} (${Units.NOTE[u]})` : u);
    function draw() {
      const unit = get();
      if (typing || (unit && !Units.ALL.includes(unit))) {
        const input = el('input', {
          type: 'text', class: 'unit-text', value: unit, maxlength: 12, placeholder: '단위', 'aria-label': '단위 직접 입력',
          oninput: () => set(input.value.trim()),
        });
        wrap.replaceChildren(input, button('목록', 'small text', () => {
          typing = false;
          if (!Units.ALL.includes(get())) set('');
          draw();
        }, { 'aria-label': '단위를 목록에서 고르기' }));
        return input;
      }
      const select = el('select', {
        'aria-label': '단위',
        onchange: () => {
          if (select.value === '*') { typing = true; set(''); draw().focus(); return; }
          set(select.value);
        },
      },
      el('option', { value: '' }, '단위'),
      Units.GROUPS.map((g) => el('optgroup', { label: g.label }, g.units.map(option))),
      el('option', { value: '*' }, '직접 입력…'));
      select.value = unit;
      wrap.replaceChildren(select);
      return select;
    }
    draw();
    return { node: wrap, draw, isTyping: () => typing };
  }

  // 유통기한 칸: 년·월·일을 고르면 남은 날을 바로 보여 준다. value(): '2027-01-05' 또는 null
  function expiryField(start) {
    const pad = (n) => String(n).padStart(2, '0');
    const now = new Date();
    let [y, m, d] = start ? start.split('-').map(Number) : [0, 0, 0];
    const value = () => (y && m && d ? `${y}-${pad(m)}-${pad(d)}` : null);
    const pick = (label, onchange) => el('select', { 'aria-label': `유통기한 ${label}`, onchange });
    const ySel = pick('년', () => { y = Number(ySel.value) || 0; draw(); });
    const mSel = pick('월', () => { m = Number(mSel.value) || 0; draw(); });
    const dSel = pick('일', () => { d = Number(dSel.value) || 0; draw(); });
    const left = el('p', { class: 'expiry-left', 'aria-live': 'polite' });
    const options = (sel, label, from, to, current, unit) => {
      fill(sel, el('option', { value: '' }, label));
      for (let i = from; i <= to; i++) sel.append(el('option', { value: String(i) }, `${i}${unit}`));
      sel.value = current ? String(current) : '';
    };
    function draw() {
      const thisYear = now.getFullYear();
      options(ySel, '년도', Math.min(thisYear - 1, y || thisYear), Math.max(thisYear + 5, y || thisYear), y, '년');
      options(mSel, '월', 1, 12, m, '월');
      const max = y && m ? new Date(y, m, 0).getDate() : 31;
      if (d > max) d = max;
      options(dSel, '일', 1, max, d, '일');
      const v = value();
      const label = v && Fridge.expiryLabel(v);
      left.className = `expiry-left ${label ? label.level : ''}`;
      if (!y && !m && !d) left.textContent = '날짜를 고르면 남은 날을 알려 드립니다. 안 골라도 됩니다.';
      else if (!v) left.textContent = '년도, 월, 일을 모두 골라 주세요.';
      else {
        const n = Fridge.daysLeft(v);
        left.textContent = n > 0 ? `${n}일 남았어요 (D-${n})` : n === 0 ? '오늘까지예요' : `${-n}일 지났어요`;
      }
    }
    const later = (days) => {
      const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 12);
      [y, m, d] = [t.getFullYear(), t.getMonth() + 1, t.getDate()];
      draw();
    };
    draw();
    return {
      value,
      node: el('div', { class: 'expiry-field' },
        el('div', { class: 'expiry-selects' }, ySel, mSel, dSel),
        el('div', { class: 'expiry-quick' },
          [['+3일', 3], ['+1주', 7], ['+2주', 14], ['+1달', 30]].map(([t, n]) => button(t, 'small', () => later(n))),
          button('지우기', 'small text', () => { y = 0; m = 0; d = 0; draw(); })),
        left),
    };
  }

  // 재료 하나 넣기·고치기 창. item이 없으면 새 재료. 저장하거나 지우면 after()
  function pantryDialog(item, after, suggestions = []) {
    let photo = null; // 새로 고른 사진 { id, blob, thumb, url }
    let keepOld = Boolean(item && item.photoId);
    let busy = false;
    // 예전 재료는 양이 글자("2대")로만 있다. 숫자와 단위로 나눠 보여준다.
    const start = item && item.qty == null && !item.unit && item.amount ? Units.parseAmount(item.amount) : { qty: item ? item.qty : null, unit: item ? item.unit || '' : '' };
    let unit = start.unit || '';
    let unitAuto = !item || !unit;
    const name = el('input', { type: 'text', maxlength: '40', value: item ? item.name : '', placeholder: '예: 대파', list: 'pantry-names', autocomplete: 'off' });
    const qty = el('input', { type: 'text', inputmode: 'decimal', class: 'qty', value: start.qty != null ? Units.format(start.qty) : '', placeholder: '숫자', 'aria-label': '양 숫자' });
    const unitField = pantryUnitField(() => unit, (u) => { unit = u; unitAuto = false; });
    // 재료 종류: 처음엔 이름으로 짐작해 고르고, 사용자가 바꾸면 그대로 둔다
    let catAuto = !item || !item.category;
    const category = el('select', { 'aria-label': '재료 종류', onchange: () => { catAuto = false; } },
      Fridge.CATEGORIES.map((c) => el('option', { value: c.id }, `${c.icon} ${c.name}`)));
    category.value = item ? Fridge.categoryOf(item) : 'etc';
    name.addEventListener('input', () => {
      if (catAuto) category.value = Fridge.guessCategory(name.value);
      if (!unitAuto || unitField.isTyping()) return;
      const s = Units.suggest(name.value);
      if (s && s !== unit) { unit = s; unitField.draw(); }
    });
    const expiry = expiryField(item ? item.expiry : null);
    const box = el('div', { class: 'pantry-photo-box' });
    const save = button('저장', 'primary', async () => {
      if (busy) return;
      const n = qty.value.trim() ? Units.parseQty(qty.value) : null;
      if (qty.value.trim() && n == null) { toast('양은 숫자로 적어 주세요. 예: 2, 0.5, 1/2', true); qty.focus(); return; }
      busy = true; save.disabled = true;
      try {
        await Store.savePantry({ ...(item || {}), name: name.value, qty: n, unit, amount: '', category: category.value, expiry: expiry.value(), photoId: keepOld ? item.photoId : null }, photo);
        dialog.close();
        toast(item ? '재료를 고쳤습니다.' : '냉장고에 넣었습니다.');
        after();
      } catch (err) { showError(err); }
      busy = false; save.disabled = false;
    });
    async function draw() {
      const old = keepOld && !photo ? await Store.getPhoto(item.photoId) : null;
      const url = photo ? photo.url : old && (old.thumb || old.blob) ? photoUrl(old.thumb || old.blob) : null;
      const input = el('input', {
        type: 'file', accept: 'image/*', 'aria-label': '재료 사진 고르기',
        onchange: async () => {
          if (!input.files.length) return;
          busy = true; save.disabled = true;
          try {
            const ready = await Photo.prepare(input.files[0]);
            photo = { ...ready, url: photoUrl(ready.thumb) };
          } catch (err) { showError(err); }
          busy = false; save.disabled = false;
          draw();
        },
      });
      fill(box,
        el('label', { class: url ? 'photo-slot filled' : 'photo-slot' }, input,
          url && el('img', { src: url, alt: '재료 사진' }),
          el('span', {}, url ? '사진 바꾸기' : '+ 사진 찍기·고르기')),
        url && button('사진 빼기', 'small', () => { photo = null; keepOld = false; draw(); }));
    }
    draw();
    const dialog = el('dialog', { class: 'sheet pantry-dialog', 'aria-labelledby': 'pantry-title', onclose: () => dialog.remove() },
      el('h2', { id: 'pantry-title' }, item ? '재료 고치기' : '냉장고에 재료 넣기'),
      box,
      el('label', { class: 'field' }, el('span', {}, '재료 이름'), name),
      el('label', { class: 'field' }, el('span', {}, '종류 ', el('span', { class: 'optional' }, '(이름을 적으면 알아서 골라집니다)')), category),
      el('div', { class: 'field' }, el('span', {}, '양 ', el('span', { class: 'optional' }, '(안 적어도 됩니다)')),
        el('div', { class: 'qty-row' }, qty, unitField.node)),
      el('div', { class: 'field' }, el('span', {}, '유통기한 ', el('span', { class: 'optional' }, '(안 골라도 됩니다)')), expiry.node),
      el('datalist', { id: 'pantry-names' }, suggestions.map((s) => el('option', { value: s }))),
      el('div', { class: 'row actions' },
        item && button('냉장고에서 빼기', 'danger', async () => {
          if (!(await askYesNo(`"${item.name}"을(를) 냉장고에서 뺄까요?`, { yes: '빼기', danger: true }))) return;
          try { await Store.deletePantry(item.id); fridgePicked.delete(item.id); dialog.close(); toast('냉장고에서 뺐습니다.'); after(); } catch (err) { showError(err); }
        }),
        button('취소', '', () => dialog.close()),
        save));
    name.addEventListener('keydown', onEnter(() => qty.focus()));
    document.body.append(dialog);
    openDialog(dialog);
    if (!item) name.focus();
    return dialog;
  }

  // 냉장고 재료로 찾는 중이라는 줄(내 레시피, 모두의 레시피 화면 위). onClear: [풀기]
  function fridgeBanner(names, onClear) {
    return el('div', { class: 'fridge-banner', role: 'status' },
      el('span', {}, '🧊 냉장고 재료로 찾는 중', el('strong', {}, names.length ? `: ${names.join(', ')}` : ' (냉장고 재료 전체)')),
      el('span', { class: 'row' },
        el('a', { class: 'btn small text', href: '#/fridge' }, '냉장고로 돌아가기'),
        button('재료로 검색 풀기', 'small', onClear)));
  }
  // 카드에 붙는 줄: 다 있음 / 더 필요한 재료
  const fridgeLine = (result) => (result.need.length
    ? el('p', { class: 'fridge-line need' }, `더 필요: ${result.need.join(', ')}`)
    : el('p', { class: 'fridge-line ok' }, '✓ 재료가 다 있어요'));

  async function fridgePage() {
    const [pantryAll, recipes, staples] = await Promise.all([Store.listPantry(), Store.listRecipes(), getStaples()]);
    // 놓는 방식: 유통기한 순(기본) / 종류별 / 내가 놓은 순서. 이 기기에 기억한다
    let mode = FRIDGE_SORTS.some((s) => s.id === localStorage.getItem(FRIDGE_SORT_KEY)) ? localStorage.getItem(FRIDGE_SORT_KEY) : 'expiry';
    const pantry = [...pantryAll].sort(mode === 'mine' ? Fridge.byOrder : Fridge.byExpiry);
    for (const id of [...fridgePicked]) if (!pantry.some((g) => g.id === id)) fridgePicked.delete(id);
    const suggestions = [...new Set(recipes.flatMap((r) => r.ingredients.map((g) => g.name.trim())).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
    const again = () => route();
    const shots = new Map(await Promise.all(pantry.filter((g) => g.photoId).map(async (g) => {
      const p = await Store.getPhoto(g.photoId);
      return [g.id, p && (p.thumb || p.blob) ? photoUrl(p.thumb || p.blob) : null];
    })));
    const pickedNames = () => pantry.filter((g) => fridgePicked.has(g.id)).map((g) => g.name);
    const pickInfo = el('p', { class: 'fridge-pick-info', 'aria-live': 'polite' });
    const clearPick = button('고른 재료 모두 풀기', 'small text', () => {
      fridgePicked.clear();
      view.querySelectorAll('.fridge-item.picked').forEach((c) => c.dispatchEvent(new Event('unpick')));
      drawPick();
    });
    function drawPick() {
      const names = pickedNames();
      fill(pickInfo, names.length
        ? ['고른 재료로 찾기: ', el('strong', {}, names.join(', '))]
        : '재료를 누르면 골라집니다. 고른 재료가 들어간 레시피만 찾고, 안 고르면 냉장고 재료 전체로 찾습니다.');
      clearPick.hidden = !names.length;
    }
    // 재료 카드: 어디를 눌러도 고르기만 한다. 고른 카드에는 [✏️ 고치기]가 나온다.
    const drag = dragger();
    const cards = pantry.map((g) => {
      const label = Fridge.expiryLabel(g.expiry);
      const editBtn = button('✏️ 고치기', 'small fridge-edit', () => pantryDialog(g, again, suggestions), { 'aria-label': `${g.name} 고치기` });
      const set = (on) => {
        if (on) fridgePicked.add(g.id); else fridgePicked.delete(g.id);
        pick.setAttribute('aria-pressed', String(on));
        card.classList.toggle('picked', on);
        editBtn.hidden = !on;
      };
      const pick = el('button', {
        type: 'button', class: 'fridge-open', 'aria-pressed': String(fridgePicked.has(g.id)), 'aria-label': `${g.name} 고르기`,
        onclick: () => { if (drag.swallowClick()) return; set(!fridgePicked.has(g.id)); drawPick(); },
      },
      el('span', { class: 'fridge-check-mark', 'aria-hidden': 'true' }, '✓'),
      shots.get(g.id) ? el('img', { src: shots.get(g.id), alt: '', draggable: 'false' }) : el('span', { class: 'fridge-noimg', 'aria-hidden': 'true' }, '🥕'),
      Samples.isSample(g) && el('span', { class: 'fridge-sample' }, '예시'),
      el('strong', {}, g.name),
      g.amount && el('small', {}, g.amount),
      label && el('span', { class: `expiry-badge ${label.level}` }, label.text));
      const card = el('div', { class: 'fridge-item', 'data-id': g.id, onunpick: () => set(false) }, pick, editBtn);
      set(fridgePicked.has(g.id));
      drag.attach(card, pick);
      return card;
    });
    const addCard = el('button', { type: 'button', class: 'fridge-item fridge-add', onclick: () => pantryDialog(null, again, suggestions) },
      el('span', { class: 'fridge-plus', 'aria-hidden': 'true' }, '+'), el('strong', {}, '재료 넣기'));
    // 선반 한 층에 4개씩. 기본 3층, 재료가 늘면 층이 늘어 냉장고가 아래로 길어진다.
    const shelves = (items, least = 3) => {
      const rows = Math.max(least, Math.ceil(items.length / 4));
      return Array.from({ length: rows }, (_, i) => el('div', { class: 'fridge-row' }, items.slice(i * 4, i * 4 + 4)));
    };
    // 종류별: 종류마다 이름표와 선반. 모두 합쳐 3층이 안 되면 빈 선반을 더한다
    function shelvesByKind() {
      const out = [];
      let rows = 0;
      const groups = Fridge.CATEGORIES.map((c) => ({ c, items: cards.filter((card, i) => Fridge.categoryOf(pantry[i]) === c.id) })).filter((x) => x.items.length);
      groups.forEach((x, i) => {
        const items = i === groups.length - 1 ? [...x.items, addCard] : x.items;
        out.push(el('div', { class: 'fridge-cat' }, `${x.c.icon} ${x.c.name}`, el('span', {}, ` ${x.items.length}`)));
        const s = shelves(items, 1);
        rows += s.length;
        out.push(...s);
      });
      if (!groups.length) return shelves([addCard]);
      for (; rows < 3; rows++) out.push(el('div', { class: 'fridge-row' }));
      return out;
    }
    const fridgeBox = el('div', { class: `fridge-box mode-${mode}` },
      el('div', { class: 'fridge-top', 'aria-hidden': 'true' }),
      mode === 'kind' ? shelvesByKind() : shelves([...cards, addCard]),
      el('div', { class: 'fridge-bottom', 'aria-hidden': 'true' }));
    drawPick();

    // 길게 눌러 끌어 자리 옮기기(내가 놓은 순서일 때만). 짧게 누르면 그대로 고르기
    function dragger() {
      let timer = 0, active = null, swallow = false, sx = 0, sy = 0, lastX = 0, lastY = 0, raf = 0, grabX = 0, grabY = 0;
      const order = () => [...fridgeBox.querySelectorAll('.fridge-item[data-id]')];
      const relayout = (list) => {
        const rows = [...fridgeBox.querySelectorAll('.fridge-row')];
        const all = [...list, addCard];
        const need = Math.max(3, Math.ceil(all.length / 4));
        rows.forEach((row, i) => { if (i < need) row.replaceChildren(...all.slice(i * 4, i * 4 + 4)); });
      };
      const place = (x, y) => {
        const card = active;
        card.style.transform = '';
        const r = card.getBoundingClientRect();
        card.style.transform = `translate(${x - grabX - r.left}px, ${y - grabY - r.top}px) scale(1.06)`;
      };
      const move = (x, y) => {
        lastX = x; lastY = y;
        const cards = order();
        const over = cards.find((c) => {
          if (c === active) return false;
          const r = c.getBoundingClientRect();
          return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
        });
        if (over) {
          const list = cards.filter((c) => c !== active);
          const at = list.indexOf(over) + (cards.indexOf(over) > cards.indexOf(active) ? 1 : 0);
          list.splice(at, 0, active);
          relayout(list);
        }
        place(x, y);
      };
      // 화면 위·아래 끝에 손가락을 대면 천천히 스크롤
      const edgeScroll = () => {
        if (!active) return;
        const h = window.innerHeight;
        const dy = lastY < 90 ? -8 : lastY > h - 110 ? 8 : 0;
        if (dy) { window.scrollBy(0, dy); move(lastX, lastY); }
        raf = requestAnimationFrame(edgeScroll);
      };
      const start = (card, x, y) => {
        active = card;
        swallow = true;
        const r = card.getBoundingClientRect();
        grabX = x - r.left; grabY = y - r.top; lastX = x; lastY = y;
        card.classList.add('dragging');
        fridgeBox.classList.add('sorting');
        if (navigator.vibrate) try { navigator.vibrate(15); } catch (_) { /* 진동이 없는 기기 */ }
        place(x, y);
        raf = requestAnimationFrame(edgeScroll);
      };
      const finish = async () => {
        clearTimeout(timer); timer = 0;
        if (!active) return;
        cancelAnimationFrame(raf);
        const card = active;
        active = null;
        card.classList.remove('dragging');
        card.style.transform = '';
        fridgeBox.classList.remove('sorting');
        const ids = order().map((c) => c.dataset.id);
        try {
          if (await Store.savePantryOrder(ids)) toast('자리를 옮겼습니다.');
        } catch (err) { showError(err); }
      };
      return {
        swallowClick() { const s = swallow; swallow = false; return s; },
        attach(card, handle) {
          handle.addEventListener('contextmenu', (e) => e.preventDefault());
          handle.addEventListener('pointerdown', (e) => {
            if (e.button > 0) return;
            swallow = false;
            sx = e.clientX; sy = e.clientY;
            const id = e.pointerId;
            clearTimeout(timer);
            timer = setTimeout(() => {
              timer = 0;
              if (mode !== 'mine') { swallow = true; toast('자리를 옮기려면 위에서 [내가 놓은 순서]를 고르세요.'); return; }
              try { handle.setPointerCapture(id); } catch (_) { /* 이미 끝난 손가락 */ }
              start(card, sx, sy);
            }, 450);
          });
          handle.addEventListener('pointermove', (e) => {
            if (active === card) { e.preventDefault(); move(e.clientX, e.clientY); return; }
            if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 8) { clearTimeout(timer); timer = 0; }
          });
          handle.addEventListener('pointerup', finish);
          handle.addEventListener('pointercancel', finish);
          // 끄는 동안 화면이 같이 스크롤되지 않게
          handle.addEventListener('touchmove', (e) => { if (active === card) e.preventDefault(); }, { passive: false });
        },
      };
    }

    const soon = pantry.filter((g) => { const l = Fridge.expiryLabel(g.expiry); return l && l.level === 'soon'; }).length;
    const over = pantry.filter((g) => { const l = Fridge.expiryLabel(g.expiry); return l && l.level === 'over'; }).length;
    const stapleBox = el('input', { type: 'checkbox', checked: staples, onchange: () => Store.setMeta('pantryStaples', stapleBox.checked).catch(showError) });
    const goFind = (where) => {
      if (!pantry.length) { toast('먼저 냉장고에 재료를 넣어 주세요.', true); return; }
      const state = { names: pickedNames() };
      if (where === 'board') {
        boardState.fridge = state;
        go('#/board');
      } else {
        listState.fridge = state;
        listState.sort = 'fridge';
        go('#/recipes');
      }
    };

    return el('div', { class: 'fridge-page' },
      el('h1', {}, '나의 냉장고 ', el('span', { class: 'count' }, `${pantry.length}개`)),
      (soon > 0 || over > 0) && el('p', { class: 'fridge-alert' },
        soon > 0 && el('span', { class: 'expiry-badge soon' }, `유통기한 임박 ${soon}개`),
        over > 0 && el('span', { class: 'expiry-badge over' }, `유통기한 지남 ${over}개`)),
      // 넓은 화면(아이패드 등): 냉장고는 왼쪽, 찾기 버튼과 설명은 오른쪽
      el('div', { class: 'fridge-layout' },
        el('div', { class: 'fridge-main' },
          pantry.length > 1 && el('div', { class: 'fridge-sort' },
            el('span', {}, '놓는 순서'),
            el('div', { class: 'seg-group', role: 'group', 'aria-label': '냉장고 재료 놓는 순서' }, FRIDGE_SORTS.map((s) => el('button', {
              type: 'button', class: 'seg', 'aria-pressed': String(mode === s.id),
              onclick: () => { if (mode === s.id) return; localStorage.setItem(FRIDGE_SORT_KEY, s.id); route(); },
            }, s.name)))),
          el('div', { class: 'fridge' }, fridgeBox)),
        el('div', { class: 'fridge-side' },
          pickInfo, clearPick,
          el('div', { class: 'fridge-find' },
            button('🔍 내 레시피에서 찾기', 'primary', () => goFind('recipes')),
            button('🔍 모두의 레시피에서 찾기', '', () => goFind('board'))),
          el('label', { class: 'check fridge-staples' }, stapleBox, '소금·설탕·간장·식용유 같은 기본 양념은 늘 있는 것으로 치기'),
          el('p', { class: 'hint' }, '재료를 누르면 골라지고, 고른 재료 위에 뜨는 [✏️ 고치기]로 고치거나 뺄 수 있습니다. ',
            mode === 'mine' ? '재료를 길게 누른 채 끌면 자리를 옮길 수 있습니다.'
              : mode === 'kind' ? '재료 종류별로 칸을 나눠 놓습니다. 종류는 [✏️ 고치기]에서 바꿀 수 있습니다.'
                : '유통기한이 가까운 재료가 앞에 놓입니다.'))));
  }

  // 레시피 화면의 냉장고 확인 칸. 있는 재료와 더 필요한 재료
  function fridgeCheck(ingredients) {
    const box = el('div', { class: 'fridge-check' });
    (async () => {
      const [pantry, staples] = await Promise.all([Store.listPantry(), getStaples()]);
      const r = Fridge.check(ingredients, pantry, { staples });
      if (!r.total) return;
      if (!pantry.length) {
        fill(box, el('p', { class: 'hint' }, '🧊 ', el('a', { href: '#/fridge' }, '나의 냉장고'), '에 재료를 넣으면 이 레시피에 무엇이 더 필요한지 알려 드립니다.'));
        return;
      }
      fill(box,
        el('p', { class: 'fridge-check-head' }, '🧊 냉장고 확인 ', el('strong', {}, `${r.total}개 중 ${r.have.length}개 있음`),
          ' ', el('a', { href: '#/fridge' }, '냉장고 열기')),
        r.need.length
          ? el('p', { class: 'fridge-need' }, '✗ 더 필요: ', r.need.join(', '))
          : el('p', { class: 'fridge-ok' }, '✓ 재료가 다 있어요!'),
        r.have.length > 0 && el('p', { class: 'fridge-have' }, '✓ 있음: ', r.have.map((h) => (h.item ? (h.item.amount ? `${h.name}(${h.item.amount})` : h.name) : h.staple === 'always' ? h.name : `${h.name}(기본 양념)`)).join(', ')));
    })().catch((err) => ErrorLog.add('냉장고 확인', err));
    return box;
  }

  // ---------- 상세 ----------

  const notFound = () => el('div', { class: 'empty' },
    el('h1', {}, '조리법을 찾을 수 없습니다'),
    el('p', {}, '이미 삭제된 조리법일 수 있습니다.'),
    el('a', { class: 'btn primary', href: '#/recipes' }, '목록으로'));

  async function loadShot(photoId, label) {
    const photo = photoId ? await Store.getPhoto(photoId) : null;
    return photo ? { url: photoUrl(photo.blob), label } : null;
  }

  // 단계마다 사진 목록. 이름표는 "2단계 사진 1/3"처럼 그 단계 안의 순서를 쓴다.
  function loadStepShots(recipe, shotOf = loadShot) {
    return Promise.all(recipe.steps.map(async (s, i) => {
      const shots = (await Promise.all(s.photoIds.map((pid) => shotOf(pid, '')))).filter(Boolean);
      shots.forEach((shot, k) => {
        shot.label = shots.length > 1 ? `${i + 1}단계 사진 ${k + 1}/${shots.length}` : `${i + 1}단계 사진`;
      });
      return shots;
    }));
  }

  // 단계 사진(조리법 화면, 요리 모드): 한 장이면 그대로. 여러 장이면 첫 사진을 크게 보이고,
  // 아래 작은 사진을 누르면 큰 칸이 그 사진으로 바뀐다. onOpen(shot)이 있으면 큰 사진을 눌러 전체 화면으로 본다.
  function photoGallery(shots, onOpen = null) {
    let at = 0;
    const big = el('img', { class: 'strip-photo', src: shots[0].url, alt: onOpen ? '' : shots[0].label });
    const main = onOpen
      ? el('button', { type: 'button', class: 'photo-open gallery-main', 'aria-label': `${shots[0].label} 크게 보기`, onclick: () => onOpen(shots[at]) }, big)
      : el('div', { class: 'gallery-main' }, big);
    if (shots.length === 1) return el('div', { class: 'photo-strip one' }, main);
    const thumbs = shots.map((shot, k) => el('button', {
      type: 'button', class: 'gallery-thumb', 'aria-label': `${shot.label} 보기`, onclick: () => pick(k),
    }, el('img', { src: shot.url, alt: '' })));
    function pick(k) {
      at = k;
      big.src = shots[k].url;
      if (onOpen) main.setAttribute('aria-label', `${shots[k].label} 크게 보기`);
      else big.alt = shots[k].label;
      thumbs.forEach((t, n) => t.setAttribute('aria-pressed', String(n === k)));
    }
    pick(0);
    return el('div', { class: 'photo-strip gallery' }, main, el('div', { class: 'gallery-thumbs' }, thumbs));
  }

  // 사진 크게 보기. Esc로 닫히는 것은 <dialog>가 처리한다.
  function photoViewer(shots) {
    let at = 0;
    const img = el('img', { draggable: 'false' });
    const caption = el('p', { class: 'viewer-caption', 'aria-live': 'polite' });
    const show = (i) => {
      at = (i + shots.length) % shots.length;
      img.src = shots[at].url;
      img.alt = shots[at].label;
      caption.textContent = shots[at].label;
    };
    const many = shots.length > 1;
    // 옆으로 밀어 넘기기. 밀었을 때는 바깥 누르기(닫기)로 치지 않는다.
    let startX = null;
    let startY = 0;
    let swiped = false;
    const onDown = (e) => {
      if (!many || e.target.closest('button')) return;
      startX = e.clientX;
      startY = e.clientY;
    };
    const onUp = (e) => {
      if (startX === null) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      startX = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        swiped = true;
        setTimeout(() => { swiped = false; }, 400);
        show(at + (dx < 0 ? 1 : -1));
      }
    };
    const dialog = el('dialog', {
      class: 'viewer', 'aria-label': '사진 크게 보기',
      onpointerdown: onDown,
      onpointerup: onUp,
      onpointercancel: () => { startX = null; },
      onclick: (e) => { if (!swiped && e.target !== img && !e.target.closest('button')) dialog.close(); },
      onkeydown: (e) => {
        if (!many) return;
        if (e.key === 'ArrowLeft') show(at - 1);
        if (e.key === 'ArrowRight') show(at + 1);
      },
    },
      el('div', { class: 'viewer-photo' }, img),
      el('div', { class: 'viewer-bar' },
        caption,
        el('div', { class: 'row' },
          many && button('이전', 'small', () => show(at - 1)),
          many && button('다음', 'small', () => show(at + 1)),
          button('닫기', 'small', () => dialog.close()))));
    return { dialog, open: (shot) => { show(shots.indexOf(shot)); openDialog(dialog); } };
  }

  // 보기 방식(조리 순서, 조리법 목록). 기기에 기억해 두고 다음에도 쓴다. 목록의 첫 방식이 기본이다.
  const STEP_VIEWS = [['big', '큰 사진'], ['side', '작은 사진'], ['text', '글만']];
  const STEP_VIEW_KEY = 'my-recipe-book-step-view';
  const LIST_VIEWS = [['card', '크게'], ['small', '작은 그림'], ['text', '이름·소개']];
  const LIST_VIEW_KEY = 'my-recipe-book-list-view';
  function readView(key, views) {
    try {
      const v = localStorage.getItem(key);
      return views.some(([x]) => x === v) ? v : views[0][0];
    } catch (_) { return views[0][0]; }
  }
  function saveView(key, v) {
    try { localStorage.setItem(key, v); } catch (_) { /* 저장하지 못해도 이번 화면에서는 바뀐다 */ }
  }
  const readStepView = () => readView(STEP_VIEW_KEY, STEP_VIEWS);
  const saveStepView = (v) => saveView(STEP_VIEW_KEY, v);

  // 단계에서 쓰는 재료 목록. amountOf(use)는 양을 보여줄 요소를 만든다.
  function stepUses(recipe, step, amountOf, cls = 'step-uses') {
    const byId = new Map(recipe.ingredients.map((g) => [g.id, g]));
    const uses = step.uses.filter((u) => byId.has(u.ingredientId));
    if (!uses.length) return null;
    return el('ul', { class: cls, 'aria-label': '이 단계 재료' }, uses.map((u) =>
      el('li', {}, el('span', {}, byId.get(u.ingredientId).name), amountOf(u))));
  }

  // 조리법 보기. row가 있으면 모두의 레시피에 공유된 조리법(서버의 줄)을 보여준다: 사진은 서버 주소, 고치기 대신 "내 목록에 담기".
  async function detailPage(id, row = null) {
    const shared = Boolean(row);
    const [{ recipe, lists }, meals] = shared
      ? [Share.toRecipe(row), []]
      : await Promise.all([Promise.all([Store.getRecipe(id), Store.getLists()]).then(([r, l]) => ({ recipe: r, lists: l })), Store.listMeals()]);
    if (!recipe) return notFound();
    const shotOf = shared ? async (path, label) => (path ? { url: Share.photoUrl(path), label } : null) : loadShot;
    const mine = meals.filter((m) => m.recipeId === id);
    const eaten = mine.filter((m) => m.date <= today()).map((m) => m.date).sort(); // 먹은 기록
    const planned = mine.filter((m) => m.date > today()).sort((a, b) => a.date.localeCompare(b.date)); // 먹을 예정
    const coverShot = await shotOf(recipe.coverPhotoId, `${recipe.name} 사진`);
    const stepShots = await loadStepShots(recipe, shotOf);
    const viewer = photoViewer([coverShot, ...stepShots.flat()].filter(Boolean));
    const player = videoPlayer();
    const openable = (shot, cls) => shot && el('button', {
      type: 'button', class: 'photo-open', 'aria-label': `${shot.label} 크게 보기`, onclick: () => viewer.open(shot),
    }, el('img', { class: cls, src: shot.url, alt: '' }));

    // 인분에 맞춰 바뀌는 양. calc(배수)가 보여줄 글자를 만든다.
    const scalable = [];
    const amountSpan = (calc) => {
      const node = el('span', { class: 'amount' }, calc(1));
      scalable.push({ node, calc });
      return node;
    };

    // 조리 순서. 사진 줄(큰 사진)과 옆 사진(작은 사진)을 모두 만들고, 보기 방식에 따라 CSS로 고른다.
    const sideShot = (shots) => {
      const node = openable(shots[0], 'side-photo');
      if (shots.length > 1) node.append(el('span', { class: 'more-badge' }, `+${shots.length - 1}`));
      node.classList.add('step-side');
      return node;
    };
    // 단계 사진: 한 장이면 알맞은 크기로. 여러 장이면 첫 사진을 크게 보이고, 아래 작은 사진을 누르면 큰 칸이 그 사진으로 바뀐다.
    const stepGallery = (shots) => photoGallery(shots, (shot) => viewer.open(shot));
    // 단계에서 쓰는 재료는 [재료 보기]를 누르면 펼친다(단계에 재료를 적은 경우만)
    const stepUsesBox = (s) => {
      const list = stepUses(recipe, s, (u) => amountSpan((f) => Units.text(u.qty, u.unit, f)));
      return list && el('details', { class: 'step-uses-box' }, el('summary', {}, `재료 보기 (${list.children.length})`), list);
    };
    const steps = recipe.steps.map((s, i) =>
      el('li', { class: 'step-view' },
        el('div', { class: 'step-title' },
          el('span', { class: 'step-no' }, `STEP ${i + 1}`),
          s.title && el('h3', {}, s.title)),
        el('div', { class: stepShots[i].length ? 'step-content has-photo' : 'step-content' },
          stepShots[i].length > 0 && stepGallery(stepShots[i]),
          stepShots[i].length > 0 && sideShot(stepShots[i]),
          stepText(s, i + 1, player, 'pre step-text'),
          stepUsesBox(s),
          linkList(s.links, 'step-links'))));

    // 보기 방식: 큰 사진 / 작은 사진 / 글만. 고른 방식은 다음에도 쓴다.
    const stepList = el('ol', { class: 'steps-view', 'data-view': readStepView() }, steps);
    const hasStepPhoto = stepShots.some((x) => x.length);
    const viewButtons = STEP_VIEWS.map(([value, label]) => el('button', {
      type: 'button', class: 'seg', 'aria-pressed': String(stepList.dataset.view === value),
      onclick: () => {
        stepList.dataset.view = value;
        saveStepView(value);
        viewButtons.forEach((b, k) => b.setAttribute('aria-pressed', String(STEP_VIEWS[k][0] === value)));
      },
    }, label));
    const viewTool = hasStepPhoto && el('div', { class: 'seg-group', role: 'group', 'aria-label': '조리 순서 보기 방식' }, viewButtons);

    // 즐겨찾기
    const favBtn = button('', 'small fav', async () => {
      favBtn.disabled = true;
      try {
        Object.assign(recipe, Model.normalize(await Store.setFavorite(recipe.id, !recipe.favorite)));
        toast(recipe.favorite ? '즐겨찾기에 넣었습니다.' : '즐겨찾기에서 뺐습니다.');
      } catch (err) { showError(err); }
      favBtn.disabled = false;
      drawFav();
    });
    function drawFav() {
      favBtn.textContent = recipe.favorite ? '★ 즐겨찾기' : '☆ 즐겨찾기';
      favBtn.setAttribute('aria-pressed', String(Boolean(recipe.favorite)));
    }
    drawFav();

    // 재료는 묶음(재료, 양념 등)별로 나눠 보여준다.
    const ingredientBlocks = [];
    recipe.ingredients.forEach((g, i) => {
      if (i === 0 || g.group !== recipe.ingredients[i - 1].group) ingredientBlocks.push({ name: g.group, items: [] });
      ingredientBlocks[ingredientBlocks.length - 1].items.push(
        el('li', {}, el('span', {}, g.name), amountSpan((f) => Model.ingredientText(recipe, g, f))));
    });
    const ingredientView = ingredientBlocks.map((b) => [
      b.name && el('h3', { class: 'ing-group' }, b.name),
      el('ul', { class: 'ingredients' }, b.items),
    ]);
    const guide = measureGuide();

    // 인분에 맞춰 재료 양 바꾸기. 몇 인분인지 적혀 있을 때만 쓸 수 있다.
    const base = recipe.servings;
    let people = base;
    const peopleText = el('strong', { 'aria-live': 'polite' });
    const minus = button('−', 'small', () => setPeople(people - 1), { 'aria-label': '1인분 줄이기' });
    const plus = button('+', 'small', () => setPeople(people + 1), { 'aria-label': '1인분 늘리기' });
    const reset = button('원래대로', 'small text', () => setPeople(base));
    const scaledNote = el('p', { class: 'hint' }, '바뀐 양은 색으로 표시됩니다. 단계별 재료 양도 같이 바뀌지만, 설명 글 속에 적은 양은 바뀌지 않습니다.');
    function setPeople(n) {
      people = Math.min(99, Math.max(1, n));
      const factor = people / base;
      scalable.forEach(({ node, calc }) => {
        const now = calc(factor);
        const was = calc(1);
        node.textContent = now;
        node.classList.toggle('scaled', now !== was);
        node.title = now !== was ? `원래 ${base}인분: ${was}` : '';
      });
      peopleText.textContent = `${people}인분`;
      minus.disabled = people === 1;
      plus.disabled = people === 99;
      reset.hidden = people === base;
      scaledNote.hidden = people === base;
    }
    const servingsTool = base
      ? el('div', { class: 'servings' }, el('span', {}, '양'), minus, peopleText, plus, reset)
      : el('p', { class: 'hint' }, '조리법에 몇 인분인지 적으면 인분에 맞춰 재료 양을 바꿔 볼 수 있습니다.');
    if (base) setPeople(base);
    const cookLink = recipe.steps.length > 0 && el('a', { class: 'btn primary', href: shared ? `#/board-cook/${row.id}` : `#/cook/${recipe.id}` }, '요리 모드');

    const remove = async () => {
      let st = { shared: null };
      try { st = await Share.statusOf(recipe); } catch (err) { /* 공유 상태를 못 읽으면 기기에서만 지운다 */ }
      const also = st.shared ? '\n모두의 레시피에 공유한 것도 함께 지웁니다.' : '';
      if (!(await askYesNo(`"${recipe.name}" 조리법을 삭제할까요? 사진도 함께 지워지고 되돌릴 수 없습니다.${also}`, { danger: true }))) return;
      try {
        if (st.shared) await Share.unpublish(recipe.id);
        await Store.deleteRecipe(recipe.id);
        toast('조리법을 삭제했습니다.');
        go('#/recipes');
      } catch (err) { showError(err); }
    };

    // 모두의 레시피 공유: 이름 옆 [공유] 버튼. 누르면 창에서 설명을 보고 공유·고치기·그만두기를 한다.
    const planBtn = !shared && button('먹을 날 정하기', 'small', () => planDialog(recipe), { 'aria-haspopup': 'dialog' });
    const shareBtn = !shared && !Samples.isSample(recipe) && button('공유', 'small share-btn', () => { openShare(); }, { 'aria-haspopup': 'dialog' });
    const ownRating = !shared && el('div', { class: 'own-rating', hidden: true }); // 공유 중이면 받은 별점
    const ownerTools = shared && el('div', { class: 'title-tools' }); // 모두의 레시피에서 연 내 레시피의 [공유 설정]
    async function readShare() {
      if (!shareBtn) return;
      let st = null;
      try { st = (await Sync.currentUser()) && navigator.onLine ? await Share.statusOf(recipe) : null; } catch (err) { st = null; }
      const on = Boolean(st && st.shared);
      shareBtn.textContent = on ? (st.outdated ? '공유 중 · 고칠 것 있음' : '공유 중') : '공유';
      shareBtn.classList.toggle('on', on);
      // 공유 중이면 받은 별점을 이름 아래에 크게 보여준다
      if (on && ownRating) {
        const fresh = await Share.get(st.shared.id).catch(() => null);
        if (fresh) { fill(ownRating, ratingHero(fresh).node); ownRating.hidden = false; }
      } else if (ownRating) ownRating.hidden = true;
    }
    function openShare() {
      const body = el('div', { class: 'share-body' });
      const close = button('닫기', '', () => dialog.close());
      const ABOUT = '공유하면 조리법 이름, 소개, 재료, 요리 방법(글과 사진), 참고 링크가 앱 서버에 올라가 앱 사용자 모두가 볼 수 있습니다. 사진은 줄인 크기로 올리고, 영상과 즐겨찾기는 올리지 않습니다. 공유한 조리법을 고쳐 저장하면 공유본도 저절로 바뀝니다. 언제든 그만둘 수 있습니다.';
      const dialog = el('dialog', { class: 'share-dialog', 'aria-labelledby': 'share-title', onclose: () => dialog.remove() },
        el('div', { class: 'share-head' }, el('h2', { id: 'share-title' }, '모두의 레시피에 공유'), helpButton('공유하면 무엇이 올라가나요?', ABOUT)),
        body, el('div', { class: 'actions' }, close));
      document.body.append(dialog);
      openDialog(dialog);
      const busy = (work) => async () => {
        body.querySelectorAll('button').forEach((x) => { x.disabled = true; });
        try { await work(); } catch (err) { showError(err); }
        await readShare();
        if (dialog.open) await draw();
      };
      async function draw() {
        if (!(await Sync.currentUser())) {
          fill(body, el('p', { class: 'hint' }, ABOUT), el('p', {}, '로그인하면 공유할 수 있습니다. ', el('a', { href: '#/account', onclick: () => dialog.close() }, '로그인하기')));
          return;
        }
        if (!navigator.onLine) { fill(body, el('p', {}, '인터넷이 연결되어 있을 때 공유할 수 있습니다.')); return; }
        fill(body, el('p', { class: 'hint' }, '불러오는 중…'));
        let st;
        try { st = await Share.statusOf(recipe); } catch (err) {
          fill(body, el('p', {}, err.message || '공유 상태를 읽지 못했습니다.'));
          return;
        }
        const s = st.shared;
        const cooked = await Share.cookedCount(recipe.id);
        // 고를 것. 공유 전에는 고른 대로 공유하고, 공유 중이면 누르는 즉시 바뀐다.
        const opt = {
          rating: s ? s.allow_rating !== false : true,
          comments: s ? s.allow_comments !== false : true,
          withStars: Boolean(s && s.with_stars === 'true'),
          withCooked: Boolean(s && s.with_cooked === 'true'),
          withMemo: Boolean(s && s.with_memo === 'true'),
        };
        const content = () => ({ withMemo: opt.withMemo, withCooked: opt.withCooked, withStars: opt.withStars });
        async function apply(key, value) {
          if (!s) { opt[key] = value; return; }
          if (key === 'rating' || key === 'comments') await Share.setAllow(recipe.id, { [key]: value });
          else {
            // 창을 연 뒤에 바뀐 내 별점·메모까지 올리도록 기기에 저장된 최신 내용을 쓴다
            const fresh = await Store.getRecipe(recipe.id);
            if (fresh) { Object.assign(recipe, fresh); recipe.myStars = fresh.myStars; }
            await Share.publish(recipe, { ...content(), [key]: value });
          }
          opt[key] = value;
        }
        const toggle = (key, icon, label, help) => {
          const b = el('button', { type: 'button', class: `chip-toggle opt-${key}`, 'aria-pressed': String(opt[key]) },
            el('span', { class: 'chip-icon', 'aria-hidden': 'true' }, icon), label);
          b.addEventListener('click', async () => {
            const next = !opt[key];
            b.disabled = true;
            try {
              await apply(key, next);
              b.setAttribute('aria-pressed', String(next));
              if (s) toast(`${label}: ${next ? '켰습니다' : '껐습니다'}`);
            } catch (err) { showError(err); }
            b.disabled = false;
            if (s) readShare().catch(() => {});
          });
          return el('div', { class: 'chip-item' }, b, helpButton(label, help));
        };
        const chips = el('div', { class: 'chip-grid' },
          toggle('rating', '⭐', '별점 받기', '켜 두면 다른 사람이 이 레시피에 별점을 줄 수 있습니다. 끄면 별점을 줄 수 없고, 이미 받은 별점도 가려집니다(지우지는 않습니다).'),
          toggle('comments', '💬', '댓글 받기', '켜 두면 다른 사람이 댓글을 쓸 수 있습니다. 끄면 댓글을 쓸 수 없고, 달린 댓글도 가려집니다.'),
          toggle('withStars', '🏅', '내 별점 공개', recipe.myStars
            ? `내가 준 별점(${recipe.myStars}점)을 "작성자 별점"으로 보여줍니다. 다른 사람들의 평균과는 따로 보입니다.`
            : '아직 내 별점이 없습니다. 조리법 화면의 "내 별점"을 주면 "작성자 별점"으로 보입니다.'),
          toggle('withCooked', '🍳', '요리한 횟수 공개', `지금 ${cooked}번. 모두의 레시피에 "작성자가 ${cooked}번 요리함"으로 보입니다. 먹은 기록이 늘면 공유본을 고칠 때 함께 바뀝니다.`),
          toggle('withMemo', '📝', '메모도 공유', recipe.memo ? '메모 칸의 글도 모두가 보게 됩니다. 개인적인 내용이 없는지 확인해 주세요.' : '지금은 메모가 비어 있습니다. 메모를 쓰면 함께 보입니다.'));
        if (!s) {
          const go1 = button('공유하기', 'primary wide', busy(async () => {
            await Share.publish(recipe, content());
            if (!opt.rating || !opt.comments) await Share.setAllow(recipe.id, { rating: opt.rating, comments: opt.comments });
            toast('모두의 레시피에 공유했습니다.');
          }));
          fill(body, el('p', { class: 'share-state' }, el('span', { class: 'state-pill' }, '나만 보기')), chips, go1);
          return;
        }
        const cookedStale = opt.withCooked && String(cooked) !== String(s.cooked); // 공유한 뒤 먹은 기록이 늘었음
        const starsStale = opt.withStars && String(recipe.myStars || '') !== String(s.author_stars || '');
        const stale = st.outdated || cookedStale || starsStale;
        const update = stale && button('공유본 고치기', 'primary small', busy(async () => {
          await Share.publish(recipe, content());
          toast('공유본을 지금 내용으로 고쳤습니다.');
        }));
        const stop = button('공유 그만두기', 'danger text small', busy(async () => {
          if (!(await askYesNo(`"${recipe.name}"의 공유를 그만둘까요?\n모두의 레시피에서 글과 사진을 지웁니다. 내 기기의 조리법은 그대로 남습니다.`, { danger: true }))) return;
          await Share.unpublish(recipe.id);
          toast('공유를 그만뒀습니다.');
        }));
        fill(body,
          el('p', { class: 'share-state' }, el('span', { class: 'state-pill on' }, '공유 중'), el('span', { class: 'hint' }, `조회 ${s.views || 0}회`)),
          stale && el('div', { class: 'stale-box' },
            el('p', { class: 'hint warn' }, st.outdated ? '공유한 뒤에 고친 내용이 있습니다.' : cookedStale ? `공유한 뒤에 먹은 기록이 늘었습니다(지금 ${cooked}번).` : '내 별점이 바뀌었습니다.'),
            update),
          chips,
          el('div', { class: 'share-links' },
            el('a', { class: 'btn beige', href: `#/board/${s.id}`, onclick: () => dialog.close() }, '모두의 레시피에서 보기'),
            stop));
      }
      draw().catch(showError);
    }

    // 원작 표시(모두의 레시피에서 담은 조리법)
    const source = recipe.source && recipe.source.sharedId && el('p', { class: 'hint source' },
      `원작: ${recipe.source.author || '비공개'} 님의 레시피 (모두의 레시피에서 담음)`);
    const talk = shared && sharedTalk(row);
    // 작성자 칸: 동그란 첫 글자, 닉네임, 조회·요리한 횟수
    const sharedMeta = shared && el('div', { class: 'author-card board-meta' },
      el('span', { class: 'author-avatar', 'aria-hidden': 'true' }, row.author ? [...row.author][0] : '?'),
      el('div', { class: 'author-text' },
        row.author ? el('a', { class: 'author-name user-link', href: `#/board-user/${row.owner}`, 'data-chef-user': row.owner }, row.author) : el('strong', { class: 'author-name', 'data-chef-user': row.owner }, '비공개'),
        el('p', { class: 'author-sub' }, el('span', { class: 'views' }, `조회 ${row.views || 0}회`),
          row.data && row.data.cooked != null ? ` · 작성자가 ${row.data.cooked}번 요리함` : '')),
      // 신고·숨기기·차단 메뉴(내 레시피면 mounted에서 숨긴다)
      moreButton('레시피 메뉴', () => moreMenu({
        kind: 'recipe', target: row.id, userId: row.owner, name: row.author, canHide: true, after: () => go('#/board'),
      })));
    if (sharedMeta) chefBadges(sharedMeta);
    // 내 레시피가 신고로 가려졌거나 운영자가 내렸으면 알린다(나와 운영자만 이 상태로 볼 수 있다)
    const modNotice = shared && (row.removed || row.hidden) && el('p', { class: 'notice mod-notice', role: 'note' },
      row.removed ? '운영자가 내린 레시피입니다. 다른 사람에게는 보이지 않습니다.'
        : '신고가 쌓여 다른 사람에게는 잠시 가려져 있습니다. 운영자가 확인한 뒤 다시 보이거나 내려집니다.');
    // 내가 공유한 레시피를 모두의 레시피에서 열면: 다른 사람에게 보이는 것 / 보이지 않는 것
    const scopeBox = shared && el('div', { class: 'share-scope', hidden: true });
    function drawScope() {
      const d = row.data || {};
      const shown = ['이름·소개·재료·요리 방법', '사진(줄인 크기)', '참고 링크'];
      const hidden = ['영상', '즐겨찾기', '먹은 날짜 기록'];
      (d.withStars ? shown : hidden).push(d.withStars ? '내 별점(작성자 별점)' : '내 별점');
      (d.withCooked ? shown : hidden).push('요리한 횟수');
      (d.withMemo ? shown : hidden).push('메모');
      fill(scopeBox,
        el('div', { class: 'scope-col on' }, el('strong', {}, '👀 다른 사람에게 보이는 것'), el('ul', {}, shown.map((x) => el('li', {}, x)))),
        el('div', { class: 'scope-col off' }, el('strong', {}, '🔒 보이지 않는 것'), el('ul', {}, hidden.map((x) => el('li', {}, x)))),
        el('p', { class: 'hint' }, '바꾸려면 위의 [공유 설정]을 누르세요. 이 칸은 나에게만 보입니다.'));
      scopeBox.hidden = false;
    }
    const copyBtn = shared && button('내 목록에 담기', 'primary', async () => {
      copyBtn.disabled = true;
      try {
        const saved = await Share.copyToMine(row);
        toast('내 조리법 목록에 담았습니다.');
        go(`#/recipe/${saved.id}`);
      } catch (err) { copyBtn.disabled = false; showError(err); }
    });

    const node = el('article', { class: shared ? 'detail shared' : 'detail' },
      el('div', { class: 'detail-top' },
        el('a', { class: 'back', href: shared ? '#/board' : '#/recipes' }, shared ? '← 모두의 레시피' : '← 목록'),
        !shared && el('div', { class: 'row owner-actions' },
          el('a', { class: 'btn small primary', href: `#/edit/${recipe.id}` }, '수정'),
          button('삭제', 'small danger', remove))),
      openable(coverShot, 'cover'),
      el('div', { class: 'title-row' }, el('h1', {}, recipe.name), !shared && el('div', { class: 'title-tools' }, shareBtn, planBtn, favBtn), ownerTools),
      !shared && Samples.isSample(recipe) && el('p', { class: 'sample-note' }, el('span', { class: 'origin-tag sample' }, '예시'), ' 앱에 처음 들어 있는 레시피예요. 따라 해 보고, 마음대로 고치거나 지워도 됩니다.'),
      talk && talk.summary,
      ownRating,
      sharedMeta,
      modNotice,
      scopeBox,
      source,
      recipe.summary && el('p', { class: 'summary' }, recipe.summary),
      factRows(recipe),
      tags(recipe, lists),
      !shared && myStarsRow(recipe),
      eaten.length > 0 && el('p', { class: 'hint' }, `요리한 횟수 ${eaten.length}번 · 마지막으로 먹은 날 ${eaten[eaten.length - 1]}`),
      planned.length > 0 && el('p', { class: 'hint plan-line' }, '먹을 예정: ', planned.slice(0, 3).map((m) => { const d = dateOf(m.date); return `${d.getMonth() + 1}월 ${d.getDate()}일 ${SLOT_LABEL[slotOf(m)] || ''}`.trim(); }).join(', '), planned.length > 3 ? ` 외 ${planned.length - 3}번` : ''),
      recipe.links.length > 0 && el('section', {},
        el('h2', {}, '참고 영상·링크'),
        linkList(recipe.links)),
      recipe.ingredients.length > 0 && el('section', {},
        el('div', { class: 'section-head' }, el('h2', {}, '재료', guide.open), servingsTool),
        ingredientView.flat(),
        base && scaledNote,
        fridgeCheck(recipe.ingredients),
        guide.dialog),
      steps.length > 0 && el('section', {},
        el('div', { class: 'section-head' }, el('h2', {}, '요리 방법'), el('div', { class: 'row' }, viewTool, cookLink)),
        stepList),
      recipe.memo && el('section', {},
        el('h2', {}, '메모'),
        el('p', { class: 'pre' }, recipe.memo)),
      shared && el('div', { class: 'row actions copy-area' }, copyBtn),
      shared && el('p', { class: 'hint copy-area' }, '"내 목록에 담기"를 누르면 이 조리법과 사진이 내 기기에 복사됩니다. 원작자가 함께 적힙니다.'),
      talk && talk.node,
      viewer.dialog, player.dialog);
    return {
      node,
      mounted: () => {
        readShare().catch(() => {});
        if (talk) talk.load().catch(() => {});
        if (sharedMeta) Sync.currentUser().then((u) => { if (u && u.id === row.owner) sharedMeta.querySelector('.more-btn').hidden = true; }).catch(() => {});
        if (shareBtn && pendingShare === recipe.id) { pendingShare = null; openShare(); }
        // 모두의 레시피에서 연 내 레시피: 이 기기에 원본이 있으면 [공유 설정]으로 바로 공유 창을 연다
        if (ownerTools) {
          (async () => {
            const user = await Sync.currentUser().catch(() => null);
            if (!user || user.id !== row.owner || !row.local_id) return;
            const local = await Store.getRecipe(row.local_id).catch(() => null);
            drawScope();
            // 내 기기에 원본이 있으면 "내 목록에 담기"는 필요 없다
            if (local) node.querySelectorAll(".copy-area").forEach((x) => { x.hidden = true; });
            fill(ownerTools, local
              ? button('공유 설정', 'small share-btn on', () => { pendingShare = local.id; go(`#/recipe/${local.id}`); })
              : el('span', { class: 'state-pill on' }, '내가 공유한 레시피'));
          })();
        }
      },
    };
  }

  // ---------- 별점 ----------

  const starLine = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);
  // 평균 별점 글자. 평가가 없으면 '별점 없음'
  const ratingText = (avg, count) => (count ? `★ ${Number(avg).toFixed(1)} (${count}명)` : '별점 없음');

  // 별 5개를 평균만큼 채워 그린다(4.5면 네 개 반). 미슐랭처럼 크게 보여줄 때 쓴다.
  const starFill = (avg, cls = 'rh-stars') => el('span', {
    class: cls, style: `--p:${Math.max(0, Math.min(100, (Number(avg) || 0) * 20))}%`, 'aria-hidden': 'true',
  }, '★★★★★');

  // 공유 레시피의 별점 크게 보기: ★★★★☆ 4.5 · 평가 12개. 누르면 평가 목록.
  // row: allow_rating, rating_avg, rating_count, author_stars(작성자가 공개한 별점)
  function ratingHero(row) {
    const node = el('div', { class: 'rating-hero' });
    function draw() {
      const authorStars = Number(row.author_stars || (row.data && row.data.authorStars)) || 0;
      const author = authorStars > 0 && el('p', { class: 'author-stars' },
        el('span', { class: 'rh-label' }, '작성자 별점'), starFill(authorStars, 'rh-stars small'), el('strong', {}, `${authorStars}.0`));
      if (!row.allow_rating) {
        fill(node, el('p', { class: 'rating-sum off' }, '별점 받지 않음'), author);
        return;
      }
      const count = row.rating_count || 0;
      const sum = el('button', {
        type: 'button', class: `rating-sum${count ? '' : ' none'}`, 'aria-haspopup': 'dialog', disabled: !count,
        'aria-label': count ? `평균 별점 ${Number(row.rating_avg).toFixed(1)}점, 평가 ${count}개. 눌러서 평가 목록 보기` : '아직 평가 없음',
        onclick: () => ratingsDialog(row),
      },
        starFill(count ? row.rating_avg : 0),
        el('span', { class: 'rh-num' }, count ? Number(row.rating_avg).toFixed(1) : '-'),
        el('span', { class: 'rh-count' }, count ? `평가 ${count}개 ›` : '아직 평가 없음'));
      fill(node, sum, author);
    }
    draw();
    return { node, draw };
  }

  // 별 5개 고르기. value: 지금 별 수(0이면 없음), onPick(n)
  function starPicker(value, onPick, label = '별점') {
    const btns = [1, 2, 3, 4, 5].map((n) => el('button', {
      type: 'button', class: 'star-btn', 'aria-label': `별 ${n}개`, onclick: () => onPick(n),
    }, '★'));
    const draw = (v) => btns.forEach((b, k) => { b.classList.toggle('on', k < v); b.setAttribute('aria-pressed', String(k + 1 === v)); });
    draw(value);
    return { node: el('div', { class: 'star-picker', role: 'group', 'aria-label': label }, btns), draw };
  }

  // 내 조리법의 내 별점(작성자 별점). 언제든 바꾸고, 같은 별을 다시 누르면 지운다.
  // 공유할 때 "내 별점 공개"를 고른 경우에만 서버에 올리고, 바꾸면 공유본도 바꾼다.
  function myStarsRow(recipe) {
    const note = el('span', { class: 'hint' });
    const drawNote = () => { note.textContent = recipe.myStars ? `${recipe.myStars}점 · 나만 봅니다(공유 창에서 공개할 수 있어요)` : '아직 안 줌 · 나만 봅니다'; };
    const picker = starPicker(recipe.myStars || 0, async (n) => {
      const next = recipe.myStars === n ? null : n;
      try {
        const savedStars = Model.normalize(await Store.setMyStars(recipe.id, next));
        Object.assign(recipe, savedStars);
        recipe.myStars = savedStars.myStars; // 지웠으면 칸이 없어지므로 따로 맞춘다
        picker.draw(recipe.myStars || 0);
        drawNote();
        toast(recipe.myStars ? `내 별점을 ${recipe.myStars}점으로 했습니다.` : '내 별점을 지웠습니다.');
      } catch (err) { showError(err); return; }
      // 작성자 별점을 공개해 둔 공유본이면 함께 바꾼다
      try {
        const st = (await Sync.currentUser()) && navigator.onLine ? await Share.statusOf(recipe) : null;
        if (st && st.shared && st.shared.with_stars === 'true') await Share.publish(recipe);
      } catch (err) { /* 공유 창에 "공유본 고치기"가 남는다 */ }
    }, '내 별점');
    drawNote();
    return el('div', { class: 'my-stars' }, el('span', { class: 'field-label' }, '내 별점'), picker.node, note);
  }

  // 공유된 조리법의 별점과 댓글. { summary: 크게 보는 별점, node: 아래 칸, load() }
  function sharedTalk(row) {
    let user = null;
    const isOwner = () => Boolean(user && user.id === row.owner);
    const hero = ratingHero(row);
    const summary = hero.node;
    const drawSummary = () => hero.draw();
    const rateBox = el('div', { class: 'rate-box' });
    const commentList = el('ul', { class: 'comment-list' });
    const commentBox = el('div', { class: 'comment-box' });
    const commentTitle = el('h2', {}, '댓글');
    const commentHint = nameHint();

    async function refreshRow() {
      const fresh = await Share.get(row.id).catch(() => null);
      if (fresh) Object.assign(row, fresh);
      drawSummary();
    }

    async function drawRate() {
      if (!row.allow_rating) { fill(rateBox, el('p', { class: 'hint' }, '작성자가 이 레시피의 별점을 받지 않기로 했습니다.')); return; }
      if (!user) { fill(rateBox, el('p', { class: 'hint' }, '로그인하면 별점을 줄 수 있습니다. ', el('a', { href: '#/account' }, '로그인하기'))); return; }
      if (isOwner()) { fill(rateBox, el('p', { class: 'hint' }, '내가 공유한 레시피에는 별점을 줄 수 없습니다. 받은 별점은 위의 평균을 눌러 볼 수 있습니다.')); return; }
      const mineRating = await Share.myRating(row.id);
      fill(rateBox,
        mineRating
          ? el('p', {}, '내 별점: ', el('span', { class: 'stars' }, starLine(mineRating.stars)), mineRating.cooked != null ? ` · ${mineRating.cooked}번 요리함` : '')
          : el('p', { class: 'hint' }, '아직 별점을 주지 않았습니다.'),
        button(mineRating ? '별점 바꾸기' : '별점 주기', 'primary small', () => rateDialog(row, mineRating, async () => { await refreshRow(); await drawRate(); }), { 'aria-haspopup': 'dialog' }));
    }

    async function drawComments() {
      if (!row.allow_comments) {
        commentTitle.textContent = '댓글';
        commentList.replaceChildren();
        fill(commentBox, el('p', { class: 'hint' }, '작성자가 이 레시피의 댓글을 받지 않기로 했습니다.'));
        return;
      }
      let items = [];
      try { items = await Share.comments(row.id); } catch (err) { fill(commentBox, el('p', { class: 'hint' }, err.message)); return; }
      commentTitle.textContent = `댓글 ${items.length}`;
      commentList.replaceChildren(...items.map((c) => el('li', { class: 'comment' },
        el('p', { class: 'comment-head' },
          userLink(c.author, c.author_name),
          c.by_owner && el('span', { class: 'owner-tag' }, '작성자'),
          el('span', { class: 'hint' }, timeText(c.created_at)),
          user && (user.id === c.author || isOwner()) && button('지우기', 'small text', async () => {
            if (!(await askYesNo('이 댓글을 지울까요?', { danger: true }))) return;
            try { await Share.deleteComment(c.id); toast('댓글을 지웠습니다.'); await drawComments(); } catch (err) { showError(err); }
          }, { 'aria-label': '댓글 지우기' }),
          !(user && user.id === c.author) && moreButton('댓글 메뉴', () => moreMenu({
            kind: 'comment', target: c.id, userId: c.author, name: c.author_name, after: () => drawComments(),
          }))),
        el('p', { class: 'pre comment-body' }, c.body))));
      if (!items.length) commentList.append(el('li', { class: 'hint comment-none' }, '아직 댓글이 없습니다.'));
      commentHint.hidden = !commentList.querySelector('.user-link');
      chefBadges(commentList);
      if (!user) { fill(commentBox, el('p', { class: 'hint' }, '로그인하면 댓글을 쓸 수 있습니다. ', el('a', { href: '#/account' }, '로그인하기'))); return; }
      const input = el('textarea', { rows: 3, maxlength: 500, placeholder: '댓글을 써 주세요 (500자까지)', 'aria-label': '댓글' });
      const send = button('댓글 쓰기', 'primary small', async () => {
        send.disabled = true;
        try {
          await Share.addComment(row.id, input.value);
          toast('댓글을 썼습니다.');
          await drawComments();
        } catch (err) { send.disabled = false; showError(err); }
      });
      fill(commentBox, input, el('div', { class: 'row' }, send, el('span', { class: 'hint' }, '모두가 봅니다. 닉네임을 비공개로 했다면 "비공개"로 보입니다.')));
    }

    const node = el('section', { class: 'shared-talk' },
      el('h2', {}, '별점'),
      rateBox,
      el('p', { class: 'hint' }, '별점은 모든 레시피를 합쳐 하루에 한 번만 줄 수 있습니다. 그날 준 별점은 그날 안에 바꿀 수 있습니다.'),
      commentTitle, commentHint, commentList, commentBox);
    async function load() {
      user = await Sync.currentUser().catch(() => null);
      await Promise.all([drawRate().catch((err) => fill(rateBox, el('p', { class: 'hint' }, err.message))), drawComments()]);
    }
    return { summary, node, load };
  }

  // 별점 주기 창. 오늘 이미 다른 레시피에 줬으면 줄 수 없다고 알려 준다.
  // 닉네임 공개를 끄면 평가 목록에 "비공개"로 보인다(평균에는 들어간다).
  async function rateDialog(row, current, done) {
    let stars = current ? current.stars : 0;
    let nameChip = null;
    let cookedChip = null;
    let copy = { copied: false, cooked: 0 };
    const body = el('div', { class: 'share-body' });
    const close = button('닫기', '', () => dialog.close());
    const save = button(current ? '별점 바꾸기' : '별점 주기', 'primary', async () => {
      if (!stars) { toast('별을 골라 주세요.', true); return; }
      save.disabled = true;
      try {
        await Share.rate(row.id, stars, cookedChip && cookedChip.on() ? copy.cooked : null, Boolean(nameChip && nameChip.on()));
        toast(`별점 ${stars}점을 줬습니다.`);
        dialog.close();
        await done();
      } catch (err) { save.disabled = false; showError(err); }
    });
    const dialog = el('dialog', { class: 'share-dialog rate-dialog', 'aria-labelledby': 'rate-title', onclose: () => dialog.remove() },
      el('h2', { id: 'rate-title' }, `"${row.title}" 별점`), body, el('div', { class: 'actions' }, close, save));
    document.body.append(dialog);
    openDialog(dialog);
    fill(body, el('p', { class: 'hint' }, '불러오는 중…'));
    const [todayId, copied, profile] = await Promise.all([Share.ratedToday(), Share.cookedOfCopy(row.id), Sync.getProfile().catch(() => null)]);
    copy = copied;
    const pickedText = el('strong', { class: 'picked' }, stars ? `${stars}점` : '');
    const picker = starPicker(stars, (n) => { stars = n; picker.draw(n); pickedText.textContent = `${n}점`; });
    const nameOn = current ? Boolean(current.show_name) : Boolean(profile && profile.nickname_public);
    nameChip = toggleChip('🙂', '닉네임 공개', nameOn);
    cookedChip = copy.copied ? toggleChip('🍳', `요리한 횟수 공개 (${copy.cooked}번)`, Boolean(current && current.cooked != null)) : null;
    const blocked = todayId && todayId !== row.id;
    fill(body,
      blocked
        ? el('p', { class: 'hint warn' }, '오늘은 이미 다른 레시피에 별점을 줬습니다. 별점은 모든 레시피를 합쳐 하루에 한 번이라 내일 다시 줄 수 있습니다.')
        : el('p', { class: 'hint' }, todayId === row.id
          ? '오늘 이 레시피에 준 별점이라 오늘 안에는 다시 바꿀 수 있습니다.'
          : '별점은 모든 레시피를 합쳐 하루에 한 번만 줄 수 있습니다. 신중하게 골라 주세요.'),
      el('div', { class: 'rate-pick' }, picker.node, pickedText),
      el('div', { class: 'chip-grid' },
        el('div', { class: 'chip-item' }, nameChip.node, helpButton('닉네임 공개', `켜면 평가 목록에 내 닉네임${profile ? `(${profile.nickname})` : ''}과 별점이 보입니다. 끄면 "비공개"와 별점만 보입니다. 어느 쪽이든 평균에는 들어갑니다.`)),
        cookedChip && el('div', { class: 'chip-item' }, cookedChip.node, helpButton('요리한 횟수 공개', `내 목록에 담은 이 레시피를 ${copy.cooked}번 요리했습니다. 켜면 별점 옆에 "${copy.cooked}번 요리함"으로 보입니다.`))),
      !cookedChip && el('p', { class: 'hint' }, '"내 목록에 담기"로 담아 먹은 기록을 남기면, 별점에 요리한 횟수도 함께 보여줄 수 있습니다.'));
    save.disabled = Boolean(blocked);
  }

  // 평가 목록: 기록 순 / 별점 높은 순 / 낮은 순
  function ratingsDialog(row) {
    const ORDERS = [['new', '기록 순'], ['high', '별점 높은 순'], ['low', '별점 낮은 순']];
    let order = 'new';
    const list = el('ul', { class: 'rating-list' });
    const hint = nameHint();
    const segs = ORDERS.map(([v, label]) => el('button', { type: 'button', class: 'seg', onclick: () => { order = v; load(); } }, label));
    async function load() {
      segs.forEach((b, k) => b.setAttribute('aria-pressed', String(ORDERS[k][0] === order)));
      list.replaceChildren(el('li', { class: 'hint' }, '불러오는 중…'));
      try {
        const items = await Share.ratings(row.id, order);
        list.replaceChildren(...items.map((r) => el('li', { class: 'rating-item' },
          userLink(r.rater, r.rater_name, () => dialog.close()),
          el('span', { class: 'stars', 'aria-label': `별 ${r.stars}개` }, starLine(r.stars)),
          r.cooked != null && el('span', { class: 'hint' }, `${r.cooked}번 요리함`),
          el('span', { class: 'hint' }, timeText(r.updated_at)))));
        if (!items.length) list.append(el('li', { class: 'hint' }, '아직 별점이 없습니다.'));
        hint.hidden = !list.querySelector('.user-link');
        chefBadges(list);
      } catch (err) { list.replaceChildren(el('li', { class: 'hint' }, err.message)); }
    }
    const dialog = el('dialog', { class: 'share-dialog ratings-dialog', 'aria-labelledby': 'ratings-title', onclose: () => dialog.remove() },
      el('h2', { id: 'ratings-title' }, `별점 ${ratingText(row.rating_avg, row.rating_count)}`),
      el('div', { class: 'seg-group', role: 'group', 'aria-label': '정렬' }, segs),
      hint, list,
      el('div', { class: 'actions' }, button('닫기', '', () => dialog.close())));
    document.body.append(dialog);
    openDialog(dialog);
    load();
  }

  // 먹을 날 정하기: 조리법 화면에서 날짜와 끼니를 골라 기록한다. 앞날짜면 "예정"으로 보인다.
  function planDialog(recipe) {
    const dateInput = el('input', { type: 'date', value: today(), 'aria-label': '날짜' });
    let slot = nowSlot();
    const slotBtns = Store.SLOTS.map((s) => el('button', {
      type: 'button', class: 'seg', onclick: () => { slot = s; drawSlots(); },
    }, SLOT_LABEL[s]));
    const drawSlots = () => slotBtns.forEach((b, k) => b.setAttribute('aria-pressed', String(Store.SLOTS[k] === slot)));
    drawSlots();
    const quick = [['오늘', 0], ['내일', 1], ['모레', 2]].map(([label, n]) => button(label, 'small', () => { dateInput.value = addDays(today(), n); }));
    const close = button('닫기', '', () => dialog.close());
    const save = button('넣기', 'primary', async () => {
      const date = dateInput.value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { toast('날짜를 골라 주세요.', true); dateInput.focus(); return; }
      save.disabled = true;
      try {
        await Store.addMeal(recipe.id, date, slot);
        const d = dateOf(date);
        toast(`${d.getMonth() + 1}월 ${d.getDate()}일 ${SLOT_LABEL[slot]}에 "${recipe.name}"을(를) ${date > today() ? '먹을 예정으로 ' : ''}넣었습니다.`);
        dialog.close();
        route();
      } catch (err) { save.disabled = false; showError(err); }
    });
    const dialog = el('dialog', { class: 'share-dialog plan-dialog', 'aria-labelledby': 'plan-title', onclose: () => dialog.remove() },
      el('h2', { id: 'plan-title' }, '먹을 날 정하기'),
      el('p', { class: 'hint' }, `"${recipe.name}"을(를) 언제 먹을지 고릅니다. 지난 날짜를 고르면 먹은 기록으로, 앞날짜를 고르면 먹을 예정으로 "내 요리 기록" 달력에 들어갑니다.`),
      el('div', { class: 'field' }, el('span', { class: 'field-label' }, '날짜'), el('div', { class: 'row' }, dateInput, quick)),
      el('div', { class: 'field' }, el('span', { class: 'field-label' }, '끼니'), el('div', { class: 'seg-group', role: 'group', 'aria-label': '끼니' }, slotBtns)),
      el('div', { class: 'actions' }, close, save));
    document.body.append(dialog);
    openDialog(dialog);
  }

  // ---------- 모두의 레시피 ----------

  // 공유한 조리법을 고쳐 저장하면 공유본도 바꾼다. 실패하면(인터넷 없음 등) 조리법 화면에 "공유본 고치기"가 남는다.
  function refreshShared(recipe) {
    Share.statusOf(recipe)
      .then((st) => (st.shared ? Share.publish(recipe).then(() => {
        toast('모두의 레시피의 공유본도 고쳤습니다.');
        if (location.hash === `#/recipe/${recipe.id}`) route();
      }) : null))
      .catch(() => {});
  }

  // 공유된 조리법 목록. 이름으로 찾기, 20개씩 더 보기.
  // 모두의 레시피 첫 화면: 날마다 바뀌는 한마디와 큰 검색창. 전체 목록은 펼쳐야 보인다(찾으면 바로 보인다).
  const BOARD_VIEW_KEY = 'my-recipe-book-board-view';
  const BOARD_SORTS = [['popular', '인기순'], ['new', '최신순'], ['stars', '별점순']];
  function boardGreeting(nick, lists) {
    const d = new Date();
    const day = Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 86400000);
    const pick = (arr) => (arr.length ? arr[day % arr.length].name : '');
    const style = pick(lists.styles || []);
    const cuisine = pick(lists.cuisines || []);
    const who = nick ? `${nick}님, ` : '';
    const lines = [
      `${who}오늘은 뭘 먹어볼까요?`,
      style ? `${who}오늘은 ${style} 요리 어때요?` : `${who}오늘은 새로운 맛 어때요?`,
      `${who}다른 사람들은 뭘 해 먹었을까요?`,
      cuisine ? `오늘은 ${cuisine} 한 그릇 어때요?` : '오늘은 든든한 한 그릇 어때요?',
      `${who}오늘 저녁, 같이 골라 볼까요?`,
      `${who}새로운 레시피를 찾아볼까요?`,
    ];
    return lines[day % lines.length];
  }

  // 모두의 레시피 목록의 카드 한 장
  function boardCard(r) {
    const stars = r.allow_rating && r.rating_count
      ? el('span', { class: 'board-rating' }, starFill(r.rating_avg, 'rh-stars tiny'), el('strong', {}, Number(r.rating_avg).toFixed(1)), el('span', {}, `(${r.rating_count})`))
      : null;
    return el('a', { class: 'board-card', href: `#/board/${r.id}` },
      r.cover ? el('img', { class: 'board-img', src: Share.photoUrl(r.cover), alt: '', loading: 'lazy' }) : el('div', { class: 'board-img none', 'aria-hidden': 'true' }, '🍽'),
      el('div', { class: 'board-body' },
        el('h2', {}, r.title),
        r.summary && el('p', { class: 'board-sum' }, r.summary),
        stars,
        el('p', { class: 'board-meta' }, [
          r.allow_rating && r.rating_count ? ratingText(r.rating_avg, r.rating_count) : '',
          r.cuisine, el('span', { class: 'board-author', 'data-chef-user': r.owner }, r.author || '비공개'), `조회 ${r.views || 0}`,
          r.comment_count ? `댓글 ${r.comment_count}` : '',
          r.cooked != null && `${r.cooked}번 요리함`].filter(Boolean).flatMap((part, i) => (i ? [' · ', part] : [part])))));
  }

  // 쉐프 등급: root 안의 [data-chef-user] 닉네임 옆에 주황 글씨 "N스타 쉐프"를 붙인다(서버가 계산, 비공개 닉네임에도).
  async function chefBadges(root) {
    const nodes = [...root.querySelectorAll('[data-chef-user]:not([data-chef-done])')];
    if (!nodes.length) return;
    nodes.forEach((n) => { n.dataset.chefDone = '1'; });
    let levels;
    try { levels = await Share.chefLevels(nodes.map((n) => n.dataset.chefUser)); } catch (err) { return; }
    for (const n of nodes) {
      const stars = levels.get(n.dataset.chefUser);
      if (stars) n.after(chefBadge(stars));
    }
  }
  const chefBadge = (stars) => el('span', { class: 'chef-badge', title: '다른 사람 3명 이상이 평가한 공유 레시피 5개 이상의 평균 별점' }, `${stars}스타 쉐프`);

  // 누를 수 있는 닉네임이 있는 목록 위에 다는 작은 설명
  const nameHint = () => el('p', { class: 'hint name-hint', hidden: true }, '닉네임을 누르면 그 사람이 공유한 레시피를 볼 수 있어요');

  // 닉네임을 누르면 그 사람이 공유한 레시피 화면으로. 닉네임을 숨긴 사람은 누를 수 없다.
  function userLink(userId, name, onGo = null) {
    if (!name || !userId) return el('strong', { 'data-chef-user': userId || null }, '비공개');
    const href = `#/board-user/${userId}`;
    // 창(별점 목록) 안에서 누르면 창이 닫히며 링크가 사라져 사파리에서 안 넘어갈 수 있어, 주소를 먼저 바꾸고 창을 닫는다.
    return el('a', {
      class: 'user-link', href, 'data-chef-user': userId,
      onclick: (e) => { e.preventDefault(); location.hash = href; if (onGo) onGo(); },
    }, el('strong', {}, name));
  }

  // ---------- 신고·숨기기·차단 ----------

  const moreButton = (label, onclick) => el('button', { type: 'button', class: 'more-btn', 'aria-label': label, 'aria-haspopup': 'dialog', onclick }, '⋯');

  // 아래에서 올라오는 작은 메뉴 창. actions: [글자, 할 일, 'danger'?]
  function actionSheet(title, actions) {
    const dialog = el('dialog', { class: 'share-dialog action-sheet', 'aria-label': title, onclose: () => dialog.remove() },
      el('h2', {}, title),
      el('div', { class: 'sheet-actions' }, actions.filter(Boolean).map(([label, run, kind]) => button(label, `sheet-btn ${kind || ''}`, () => { dialog.close(); run(); }))),
      el('div', { class: 'actions' }, button('닫기', '', () => dialog.close())));
    document.body.append(dialog);
    openDialog(dialog);
  }

  // kind: 'recipe' | 'comment', target: 그 id, userId·name: 쓴 사람, canHide: 레시피 숨기기, after: 끝나면 할 일
  function moreMenu({ kind, target, userId, name, canHide = false, after = () => {} }) {
    const who = name ? `${name} 님` : '이 사용자';
    actionSheet(kind === 'recipe' ? '이 레시피' : '이 댓글', [
      ['🚩 신고하기', () => reportDialog(kind, target, after)],
      canHide && ['🙈 이 레시피 숨기기', async () => {
        if (!(await askYesNo('이 레시피를 내 화면에서 숨길까요? 다른 사람에게는 그대로 보입니다. "내 정보 → 숨긴 레시피"에서 다시 보이게 할 수 있습니다.'))) return;
        try { await Share.hide(target); toast('이 레시피를 숨겼습니다.'); after(); } catch (err) { showError(err); }
      }],
      userId && ['⛔ 이 사용자 차단하기', async () => {
        if (!(await askYesNo(`${who}을 차단할까요? 그 사람의 레시피, 댓글, 별점이 내 화면에서 사라집니다. "내 정보 → 차단한 사용자"에서 풀 수 있습니다.`, { danger: true }))) return;
        try { await Share.block(userId); toast(`${who}을 차단했습니다.`); after(); } catch (err) { showError(err); }
      }, 'danger'],
    ]);
  }

  function reportDialog(kind, target, after = () => {}) {
    let reason = '';
    const choices = Share.REPORT_REASONS.map(([value, label]) => el('label', { class: 'report-choice' },
      el('input', { type: 'radio', name: 'report-reason', value, onchange: () => { reason = value; send.disabled = false; } }), ` ${label}`));
    const note = el('textarea', { rows: 2, maxlength: 200, placeholder: '더 알릴 내용이 있으면 적어 주세요 (200자까지, 쓰지 않아도 됩니다)', 'aria-label': '신고 내용' });
    const send = button('신고하기', 'primary', async () => {
      send.disabled = true;
      try {
        const res = await Share.report(kind, target, reason, note.value);
        dialog.close();
        toast(res.hidden ? '신고했습니다. 신고가 쌓여 운영자가 확인할 때까지 가려집니다.' : '신고했습니다. 운영자가 확인하겠습니다.');
        if (res.hidden) after();
      } catch (err) { send.disabled = false; showError(err); }
    });
    send.disabled = true;
    const dialog = el('dialog', { class: 'share-dialog report-dialog', 'aria-labelledby': 'report-title', onclose: () => dialog.remove() },
      el('h2', { id: 'report-title' }, kind === 'recipe' ? '레시피 신고' : '댓글 신고'),
      el('p', { class: 'hint' }, '어떤 문제인지 골라 주세요. 서로 다른 3명이 신고하면 운영자가 확인할 때까지 가려집니다. 신고한 사람은 알려지지 않습니다.'),
      el('div', { class: 'report-choices', role: 'radiogroup', 'aria-label': '신고 사유' }, choices),
      note,
      el('div', { class: 'actions' }, button('취소', '', () => dialog.close()), send));
    document.body.append(dialog);
    openDialog(dialog);
  }

  // 내 정보 → 차단한 사용자
  function blockedPage() {
    const list = el('ul', { class: 'mod-list' }, el('li', { class: 'hint' }, '불러오는 중…'));
    async function load() {
      try {
        const rows = await Share.blocks();
        fill(list, rows.length ? rows.map((b) => el('li', {},
          el('span', {}, el('strong', {}, b.nickname || '비공개'), el('span', { class: 'hint' }, ` · ${timeText(b.created_at)} 차단`)),
          button('차단 풀기', 'small', async () => {
            try { await Share.unblock(b.blocked); toast('차단을 풀었습니다.'); load(); } catch (err) { showError(err); }
          }))) : el('li', { class: 'hint' }, '차단한 사용자가 없습니다.'));
      } catch (err) { fill(list, el('li', { class: 'hint' }, err.message)); }
    }
    return {
      node: el('section', { class: 'mod-page' },
        el('a', { class: 'back', href: '#/me' }, '← 내 정보'),
        el('h1', {}, '차단한 사용자'),
        el('p', { class: 'hint' }, '차단한 사람의 레시피, 댓글, 별점은 모두의 레시피에서 보이지 않습니다. 상대방은 차단된 것을 알 수 없습니다.'),
        list),
      mounted: load,
    };
  }

  // 내 정보 → 숨긴 레시피
  function hiddenRecipesPage() {
    const list = el('ul', { class: 'mod-list' }, el('li', { class: 'hint' }, '불러오는 중…'));
    async function load() {
      try {
        const rows = await Share.hiddenList();
        fill(list, rows.length ? rows.map((h) => el('li', {},
          el('span', {}, el('strong', {}, h.title), el('span', { class: 'hint' }, ` · ${timeText(h.created_at)} 숨김`)),
          button('다시 보이기', 'small', async () => {
            try { await Share.unhide(h.recipe); toast('다시 보이게 했습니다.'); load(); } catch (err) { showError(err); }
          }))) : el('li', { class: 'hint' }, '숨긴 레시피가 없습니다.'));
      } catch (err) { fill(list, el('li', { class: 'hint' }, err.message)); }
    }
    return {
      node: el('section', { class: 'mod-page' },
        el('a', { class: 'back', href: '#/me' }, '← 내 정보'),
        el('h1', {}, '숨긴 레시피'),
        el('p', { class: 'hint' }, '숨긴 레시피는 나에게만 보이지 않습니다.'),
        list),
      mounted: load,
    };
  }

  // 내 정보 → 신고 관리(운영자와 앱 주인 계정)
  const REASON_LABEL = Object.fromEntries(Share.REPORT_REASONS);
  function reportsPage() {
    const list = el('ul', { class: 'mod-list reports' }, el('li', { class: 'hint' }, '불러오는 중…'));
    async function load() {
      try {
        const rows = await Share.modReports();
        fill(list, rows.length ? rows.map((r) => {
          const reasons = r.items.map((i) => REASON_LABEL[i.reason] + (i.note ? `: ${i.note}` : ''));
          const act = (action, label, kind) => button(label, `small ${kind || ''}`, async () => {
            const msg = action === 'remove'
              ? (r.kind === 'recipe' ? '이 레시피를 내릴까요? 작성자에게만 "운영자가 내린 레시피"로 보입니다.' : '이 댓글을 지울까요?')
              : '문제가 없으니 다시 보이게 할까요?';
            if (!(await askYesNo(msg, { danger: action === 'remove' }))) return;
            try { await Share.modResolve(r.kind, r.target, action); toast('처리했습니다.'); load(); } catch (err) { showError(err); }
          });
          return el('li', { class: 'report-item' },
            el('p', {}, el('span', { class: 'state-pill' }, r.kind === 'recipe' ? '레시피' : '댓글'), ' ',
              r.recipe ? el('a', { href: `#/board/${r.recipe}` }, el('strong', {}, r.text || '(지워진 글)')) : el('strong', {}, r.text || '(지워진 글)'),
              el('span', { class: 'hint' }, ` · 쓴 사람 ${r.author || '알 수 없음'}`)),
            el('p', { class: 'hint' }, `신고 ${r.reports}건${r.hidden ? ' · 지금 가려짐' : ''} · ${timeText(r.latest)}`),
            el('ul', { class: 'report-reasons' }, reasons.map((t) => el('li', {}, t))),
            el('div', { class: 'row' }, act('restore', '다시 보이기(문제 없음)'), act('remove', r.kind === 'recipe' ? '내리기' : '지우기', 'danger')));
        }) : el('li', { class: 'hint' }, '처리할 신고가 없습니다.'));
      } catch (err) { fill(list, el('li', { class: 'hint' }, err.message)); }
    }
    return {
      node: el('section', { class: 'mod-page' },
        el('a', { class: 'back', href: '#/me' }, '← 내 정보'),
        el('h1', {}, '신고 관리'),
        el('p', { class: 'hint' }, '운영자만 보입니다. 서로 다른 3명이 신고한 글은 자동으로 가려져 있습니다. 확인한 뒤 다시 보이게 하거나 내려 주세요.'),
        list),
      mounted: load,
    };
  }

  // 한 사람이 공유한 레시피 목록
  function boardUserPage(userId) {
    const list = el('div', { class: 'board-list', 'data-view': readView(BOARD_VIEW_KEY, LIST_VIEWS) });
    const title = el('h1', {}, '공유한 레시피');
    const badgeLine = el('p', { class: 'chef-line', hidden: true });
    let page = 0;
    const moreBtn = button('더 보기', '', () => load(page + 1));
    moreBtn.hidden = true;
    async function load(p) {
      moreBtn.hidden = true;
      if (p === 0) list.replaceChildren(el('p', { class: 'hint' }, '불러오는 중…'));
      try {
        const { rows, more } = await Share.feed({ owner: userId, page: p });
        if (p === 0) list.replaceChildren();
        page = p;
        const name = rows.length && rows[0].author;
        if (p === 0) title.textContent = name ? `${name} 님이 공유한 레시피` : '공유한 레시피';
        if (!rows.length && p === 0) list.append(el('p', { class: 'hint' }, '공유한 레시피가 없습니다.'));
        rows.forEach((r) => list.append(boardCard(r)));
        moreBtn.hidden = !more;
        chefBadges(list);
        if (p === 0) {
          Share.chefLevels([userId]).then((m) => {
            const stars = m.get(userId);
            if (stars) { badgeLine.replaceChildren(chefBadge(stars)); badgeLine.hidden = false; }
          }).catch(() => {});
        }
      } catch (err) {
        list.replaceChildren(el('p', { class: 'hint' }, navigator.onLine ? err.message : '모두의 레시피는 인터넷이 연결되어 있을 때 볼 수 있습니다.'));
      }
    }
    return {
      node: el('section', { class: 'board board-user' },
        el('a', { class: 'back', href: '#/board', onclick: (e) => { if (history.length > 1) { e.preventDefault(); history.back(); } } }, '← 돌아가기'),
        title, badgeLine, list, moreBtn),
      mounted: () => load(0),
    };
  }

  function boardPage() {
    const list = el('div', { class: 'board-list', 'data-view': readView(BOARD_VIEW_KEY, LIST_VIEWS) });
    let page = 0;
    let no = 0;
    const moreBtn = button('더 보기', '', () => load(page + 1));
    moreBtn.hidden = true;
    const card = boardCard;

    // 보기 방식: 크게 / 작은 그림 / 이름·소개 (조리법 목록과 같다)
    const viewButtons = LIST_VIEWS.map(([value, label]) => el('button', {
      type: 'button', class: 'seg', 'aria-pressed': String(list.dataset.view === value),
      onclick: () => {
        list.dataset.view = value;
        saveView(BOARD_VIEW_KEY, value);
        viewButtons.forEach((b, k) => b.setAttribute('aria-pressed', String(LIST_VIEWS[k][0] === value)));
      },
    }, label));
    // 정렬: 인기순(별점 평균 3.5 이상을 먼저, 그 안에서 조회수 많은 순) / 최신순 / 별점순
    const sortButtons = BOARD_SORTS.map(([value, label]) => el('button', {
      type: 'button', class: 'seg', 'aria-pressed': String(boardState.sort === value),
      onclick: () => {
        boardState.sort = value;
        sortButtons.forEach((b, k) => b.setAttribute('aria-pressed', String(BOARD_SORTS[k][0] === value)));
        refresh();
      },
    }, label));
    const mine = toggleChip('🙋', '내가 공유한 것', boardState.mineOnly, (on) => { boardState.mineOnly = on; refresh(); });
    mine.node.classList.add('board-mine');

    const sortGroup = el('div', { class: 'seg-group', role: 'group', 'aria-label': '정렬' }, sortButtons);
    const results = el('div', { class: 'board-results' },
      el('div', { class: 'board-tools' },
        sortGroup,
        el('div', { class: 'seg-group list-view', role: 'group', 'aria-label': '보기 방식' }, viewButtons)),
      list, moreBtn);
    const openBtn = button('', 'beige board-open', () => { boardState.open = !boardState.open; refresh(); });

    async function load(p) {
      const my = ++no;
      moreBtn.hidden = true;
      if (p === 0) list.replaceChildren(el('p', { class: 'hint' }, '불러오는 중…'));
      try {
        if (boardState.mineOnly && !(await Sync.currentUser())) {
          if (my === no) list.replaceChildren(el('p', { class: 'hint' }, '로그인하면 내가 공유한 조리법을 모아 볼 수 있습니다.'));
          return;
        }
        if (boardState.fridge) { await loadFridge(my); return; }
        const { rows, more } = await Share.feed({ q: boardState.q, page: p, mineOnly: boardState.mineOnly, sort: boardState.sort });
        if (my !== no) return;
        if (p === 0) list.replaceChildren();
        page = p;
        if (!rows.length && p === 0) {
          list.append(el('p', { class: 'hint' }, boardState.q ? '찾는 조리법이 없습니다. 다른 말로 찾아보세요.'
            : boardState.mineOnly ? '아직 공유한 조리법이 없습니다. 내 조리법 화면에서 이름 옆의 [공유]를 눌러 나눠 보세요.'
              : '아직 공유된 조리법이 없습니다. 내 조리법 화면에서 이름 옆의 [공유]를 눌러 처음 나눠 보세요.'));
        }
        rows.forEach((r) => list.append(card(r)));
        moreBtn.hidden = !more;
        chefBadges(list);
      } catch (err) {
        if (my !== no) return;
        list.replaceChildren(el('p', { class: 'hint' }, navigator.onLine ? err.message : '모두의 레시피는 인터넷이 연결되어 있을 때 볼 수 있습니다.'));
      }
    }
    // 냉장고 재료로 찾기: 최근 공유 300개에서 고른 재료(없으면 냉장고 재료 전체)로 만들 수 있는 것. 더 필요한 재료가 적은 순서
    async function loadFridge(my) {
      const [rows, pantry, staples, user] = await Promise.all([Share.ingredientFeed(), Store.listPantry(), getStaples(), boardState.mineOnly ? Sync.currentUser() : null]);
      if (my !== no) return;
      const word = boardState.q.toLowerCase();
      const pool = rows.filter((r) => (!word || `${r.title} ${r.summary || ''} ${r.cuisine || ''}`.toLowerCase().includes(word)) && (!boardState.mineOnly || (user && r.owner === user.id)));
      const found = Fridge.find(pool.map((r) => ({ ...r, name: r.title })), pantry, { staples, must: boardState.fridge.names });
      list.replaceChildren();
      if (!found.length) list.append(el('p', { class: 'hint' }, '냉장고 재료로 만들 수 있는 공유 레시피가 없습니다. 재료를 다르게 골라 보세요.'));
      for (const { recipe, result } of found) {
        const node = card(recipe);
        node.querySelector('.board-body').append(fridgeLine(result));
        list.append(node);
      }
      moreBtn.hidden = true;
      chefBadges(list);
    }
    const fridgeBox = el('div', { class: 'board-fridge' });
    // 찾는 말이 있거나 "내가 공유한 것"을 켜면 바로 보이고, 아니면 [전체 레시피 보기]로 펼친다.
    function refresh() {
      const show = Boolean(boardState.q) || boardState.mineOnly || boardState.open || Boolean(boardState.fridge);
      results.hidden = !show;
      openBtn.hidden = Boolean(boardState.q) || boardState.mineOnly || Boolean(boardState.fridge);
      sortGroup.hidden = Boolean(boardState.fridge);
      fill(fridgeBox, boardState.fridge && fridgeBanner(boardState.fridge.names, () => { boardState.fridge = null; refresh(); }));
      openBtn.textContent = boardState.open ? '전체 레시피 접기 ▴' : '전체 레시피 보기 ▾';
      if (show) load(0);
    }

    let timer = null;
    const search = el('input', {
      type: 'search', class: 'board-search', placeholder: '요리 이름, 한식, 매콤… 무엇이든 찾아보세요', 'aria-label': '모두의 레시피에서 찾기',
      value: boardState.q, enterkeyhint: 'search',
      oninput: () => { clearTimeout(timer); timer = setTimeout(() => { boardState.q = search.value.trim(); refresh(); }, 300); },
    });
    const hello = el('p', { class: 'board-hello' }, boardGreeting('', {}));
    const searchBox = el('form', {
      class: 'board-searchbox', role: 'search',
      onsubmit: (e) => { e.preventDefault(); clearTimeout(timer); boardState.q = search.value.trim(); search.blur(); refresh(); },
    }, el('span', { class: 'board-search-icon', 'aria-hidden': 'true' }, '🔍'), search,
    el('button', { type: 'submit', class: 'board-go', 'aria-label': '찾기' }, '↑'));
    return {
      node: el('section', { class: 'board' },
        el('div', { class: 'board-hero' },
          el('h1', { class: 'board-title' }, '모두의 레시피'),
          hello, searchBox,
          el('div', { class: 'board-quick' }, mine.node),
          fridgeBox),
        openBtn, results),
      mounted: async () => {
        refresh();
        try {
          const [profile, lists] = await Promise.all([Sync.currentUser().then((u) => (u ? Sync.getProfile() : null)).catch(() => null), Store.getLists()]);
          hello.textContent = boardGreeting(profile && profile.nickname, lists);
        } catch (err) { /* 인사말은 기본 문구로 둔다 */ }
      },
      cleanup: () => clearTimeout(timer),
    };
  }

  // 모두의 레시피의 요리 모드
  async function boardCookPage(id) {
    let row = null;
    try { row = await Share.get(id); } catch (err) {
      return el('div', { class: 'empty' }, el('h1', {}, '요리 모드'),
        el('p', {}, navigator.onLine ? err.message : '모두의 레시피는 인터넷이 연결되어 있을 때 볼 수 있습니다.'),
        el('a', { class: 'btn', href: '#/board' }, '← 모두의 레시피'));
    }
    if (!row) return el('div', { class: 'empty' }, el('h1', {}, '없는 조리법입니다'), el('a', { class: 'btn', href: '#/board' }, '← 모두의 레시피'));
    return cookPage(null, row);
  }

  // 공유된 조리법 하나. 보면 조회수가 올라간다(한 사람이 하루에 한 번).
  async function boardDetailPage(id) {
    let row;
    try { row = await Share.get(id); } catch (err) {
      return el('div', { class: 'empty' }, el('h1', {}, '모두의 레시피'),
        el('p', {}, navigator.onLine ? err.message : '모두의 레시피는 인터넷이 연결되어 있을 때 볼 수 있습니다.'),
        el('a', { class: 'btn', href: '#/board' }, '← 모두의 레시피'));
    }
    if (!row) {
      return el('div', { class: 'empty' }, el('h1', {}, '없는 조리법입니다'),
        el('p', {}, '작성자가 공유를 그만뒀거나 지운 조리법입니다.'),
        el('a', { class: 'btn', href: '#/board' }, '← 모두의 레시피'));
    }
    const made = await detailPage(null, row);
    return {
      ...made,
      mounted: () => {
        if (made.mounted) made.mounted();
        Share.view(row.id).then((n) => {
          const v = view.querySelector('.board-meta .views');
          if (v && n != null) v.textContent = `조회 ${n}회`;
        }).catch(() => {});
      },
    };
  }

  // ---------- 도움말 ----------

  // 기능마다 실제 화면 사진(img/help/)과 순서. 사진은 예시 레시피가 든 화면을 찍은 것이다.
  const HELP = [
    { key: 'pick', icon: '🎲', title: '오늘 뭐 먹지?', href: '#/', go: '뽑으러 가기', steps: [
      '끌리는 요리 종류(한식·양식…)와 맛 스타일(매콤·국물…)을 고릅니다. 고르지 않으면 모든 레시피에서 뽑습니다.',
      '[뽑기]를 누르면 내 레시피 중 하나를 골라 줍니다. 마음에 안 들면 [다시 뽑기].',
      '[이걸로 결정]을 누르면 오늘 먹은 요리로 기록되고, 아침·점심·저녁도 고를 수 있습니다.'] },
    { key: 'recipe', icon: '📖', title: '레시피 보기', href: '#/recipes', go: '내 레시피 보기', steps: [
      '내 레시피에서 요리를 누르면 대표 사진, 재료 표, 단계별 사진과 설명이 나옵니다. 사진을 누르면 크게 보입니다.',
      '분량을 바꾸면 재료 양도 맞춰 바뀝니다.',
      '★ 즐겨찾기, 내 별점, [먹을 날 정하기]도 이 화면에서 합니다.'] },
    { key: 'cook', icon: '🍳', title: '요리 모드', href: '#/recipes', go: '레시피 고르러 가기', steps: [
      '레시피 화면의 [요리 모드]를 누르면 한 단계씩 크게 보여 줍니다. 요리하는 동안 화면이 꺼지지 않습니다.',
      '그 단계에서 쓰는 재료는 [재료 보기]를 눌러 펼칩니다.',
      '[다음]·[이전]으로 넘기고, 마지막 단계에서 [다 만들었어요]를 누릅니다.'] },
    { key: 'form', icon: '✍️', title: '새 레시피 등록', href: '#/new', go: '새 레시피 쓰기', steps: [
      '내 레시피의 [+ 새 레시피 등록]을 누릅니다.',
      '대표 사진, 이름, 요리 종류·맛 스타일, 재료(양과 단위, "양념" 같은 묶음)를 적습니다.',
      '요리 방법은 단계마다 사진과 설명을 넣고, [+ 재료 고르기]로 그 단계에서 쓰는 재료를 고릅니다.'] },
    { key: 'fridge', icon: '🧊', title: '나의 냉장고', href: '#/fridge', go: '냉장고 열기', steps: [
      '빈 칸의 [+]를 눌러 재료 사진, 이름, 양, 유통기한을 넣습니다. 유통기한이 다가오면 D-day로 알려 줍니다.',
      '재료를 눌러 고른 뒤 [🔍 내 레시피에서 찾기]나 [🔍 모두의 레시피에서 찾기]를 누르면 그 재료로 만들 수 있는 레시피를 찾아 줍니다. 고르지 않고 누르면 냉장고 재료 전체로 찾습니다.',
      '고른 재료 위의 [✏️ 고치기]로 양이나 유통기한을 바꿉니다. 레시피 화면에서는 냉장고에 없는 재료가 무엇인지 보여 줍니다.',
      '냉장고 위 [유통기한 순] [종류별] [내가 놓은 순서]로 놓는 방식을 고릅니다. [내가 놓은 순서]에서는 재료를 길게 누른 채 끌어 자리를 옮깁니다.'] },
    { key: 'records', icon: '📅', title: '내 요리 기록', href: '#/records', go: '기록 보기', steps: [
      '먹은 요리가 달력에 남습니다. 월·주·일 중 보기 편한 방식을 고르세요.',
      '날짜를 누르면 그날 아침·점심·저녁에 먹은 요리가 나옵니다.',
      '레시피 화면의 [먹을 날 정하기]로 앞으로 먹을 날을 미리 넣어 둘 수 있습니다.'] },
    { key: 'board', icon: '👥', title: '모두의 레시피', href: '#/board', go: '둘러보러 가기', steps: [
      '다른 사람들이 공유한 레시피를 검색하고 둘러봅니다. 별점과 댓글은 로그인하면 남길 수 있습니다.',
      '마음에 드는 레시피는 [내 목록에 담기]로 내 레시피에 담아 둡니다.',
      '내 레시피를 공유하려면 레시피 화면의 [공유]를 누릅니다. 예시 레시피는 공유되지 않습니다.'] },
    { key: 'me', icon: '💾', title: '저장과 백업', href: '#/account', go: '저장 위치 보기', steps: [
      '레시피는 이 기기 안에 저장됩니다. 로그인하고 구글 드라이브를 연결하면 여러 기기에서 같은 레시피를 씁니다.',
      '드라이브 없이 다른 기기로 옮기려면 [백업 파일 만들기]로 파일을 만들고, 다른 기기에서 [백업 파일 불러오기]를 누릅니다.',
      '내 정보에서 앱 색깔(다크그레이·초록·주황)도 바꿀 수 있습니다.'] },
  ];

  function helpPage() {
    const section = (h) => el('section', { class: 'help-item', id: `help-${h.key}` },
      el('div', { class: 'help-shot' }, el('img', { src: `img/help/${h.key}.jpg`, alt: `${h.title} 화면`, loading: 'lazy' })),
      el('div', { class: 'help-text' },
        el('h2', {}, el('span', { 'aria-hidden': 'true' }, `${h.icon} `), h.title),
        el('ol', {}, h.steps.map((s) => el('li', {}, s))),
        el('a', { class: 'btn small', href: h.href }, `${h.go} ›`)));
    return el('div', { class: 'help' },
      el('a', { class: 'back', href: '#/me' }, '← 내 정보'),
      el('h1', {}, '도움말'),
      el('p', { class: 'hint' }, '앱의 주요 기능을 실제 화면으로 보여 드립니다. 사진 속 순두부찌개·카르보나라·떡볶이는 앱에 처음 들어 있는 예시 레시피입니다.'),
      el('nav', { class: 'help-toc', 'aria-label': '도움말 목차' }, HELP.map((h) => el('a', { href: `#/help`, onclick: (e) => { e.preventDefault(); document.getElementById(`help-${h.key}`).scrollIntoView({ behavior: 'smooth' }); } }, `${h.icon} ${h.title}`))),
      HELP.map(section),
      el('section', { class: 'panel help-samples' },
        el('h2', {}, '예시 레시피와 재료'),
        el('p', {}, '순두부찌개, 카르보나라 파스타, 떡볶이와 냉장고 재료 3가지(달걀·대파·베이컨)가 예시로 들어 있습니다. 회색 ', el('span', { class: 'origin-tag sample' }, '예시'), ' 표시가 붙어 있고, 마음대로 고치거나 지워도 됩니다. 고쳐 저장하면 표시가 사라지고 내 레시피가 됩니다.'),
        el('p', { class: 'hint' }, '지운 예시는 아래 버튼으로 다시 넣을 수 있습니다. 예시는 이 기기에만 있고 구글 드라이브에는 올라가지 않습니다.'),
        button('예시 다시 넣기', '', addSamples),
        el('details', { class: 'help-credits' },
          el('summary', {}, '예시 사진 출처'),
          el('p', { class: 'hint' }, 'Pexels 사진(Pexels 라이선스)과 위키미디어 공용 사진(CC BY 2.0)을 크기만 줄여 썼습니다.'),
          el('ul', {}, SAMPLE_CREDITS.map(([name, url]) => el('li', {}, el('a', { href: url, target: '_blank', rel: 'noopener' }, name)))))));
  }

  // 맨 위 [?]: 지금 화면의 도움말만 작은 창으로 보여 준다. 내 정보(와 짝이 없는 화면)에서는 전체 도움말 화면으로 간다.
  const HELP_OF_PAGE = {
    '': 'pick', pick: 'pick', recipes: 'recipe', recipe: 'recipe', cook: 'cook', new: 'form', edit: 'form', fridge: 'fridge',
    records: 'records', board: 'board', 'board-cook': 'board', 'board-user': 'board', backup: 'me', account: 'me',
  };
  function openPageHelp() {
    const page = location.hash.replace(/^#\/?/, '').split('/')[0];
    const h = HELP.find((x) => x.key === HELP_OF_PAGE[page]);
    if (!h) { go('#/help'); return; }
    const dialog = el('dialog', { class: 'help-dialog', 'aria-labelledby': 'help-dialog-title', onclose: () => dialog.remove() },
      el('h2', { id: 'help-dialog-title' }, el('span', { 'aria-hidden': 'true' }, `${h.icon} `), h.title),
      el('div', { class: 'help-dialog-body' },
        el('img', { class: 'help-dialog-shot', src: `img/help/${h.key}.jpg`, alt: `${h.title} 화면` }),
        el('ol', {}, h.steps.map((s) => el('li', {}, s)))),
      el('div', { class: 'actions' },
        el('a', { class: 'btn', href: '#/help', onclick: () => dialog.close() }, '전체 도움말 보기'),
        button('닫기', 'primary', () => dialog.close())));
    document.body.append(dialog);
    openDialog(dialog);
  }

  // ---------- 요리 모드 ----------

  // 조리 순서를 한 단계씩 크게 보여준다. 지원되는 기기에서는 화면이 꺼지지 않게 한다.
  // row가 있으면 모두의 레시피에 공유된 조리법으로 요리 모드를 연다(사진은 서버 주소)
  async function cookPage(id, row = null) {
    const recipe = row ? Share.toRecipe(row).recipe : await Store.getRecipe(id);
    if (!recipe) return notFound();
    const back = row ? `#/board/${row.id}` : `#/recipe/${id}`;
    const steps = recipe.steps;
    if (!steps.length) {
      return el('div', { class: 'empty' },
        el('h1', {}, '요리 방법이 없습니다'),
        el('p', {}, '조리법에 요리 방법을 적으면 요리 모드를 쓸 수 있습니다.'),
        el('a', { class: 'btn primary', href: back }, '조리법으로'));
    }
    const shots = await loadStepShots(recipe, row ? async (path, label) => (path ? { url: Share.photoUrl(path), label } : null) : loadShot);
    let at = 0;
    const counter = el('p', { class: 'cook-count' });
    const bar = el('div', { class: 'cook-bar' }, el('span', {}));
    const title = el('h2', { class: 'cook-title' });
    const photo = el('div', { class: 'cook-photo' });
    const uses = el('div', { class: 'cook-uses' });
    const text = el('div', { class: 'cook-textbox', 'aria-live': 'polite' });
    const player = videoPlayer();
    const links = el('div', { class: 'cook-links' });
    const prev = button('이전', 'big', () => show(at - 1));
    const next = button('다음', 'primary big', () => {
      if (at < steps.length - 1) {
        show(at + 1);
        return;
      }
      toast('요리 모드를 마쳤습니다. 맛있게 드세요!');
      go(back);
    });

    function show(i) {
      at = Math.min(steps.length - 1, Math.max(0, i));
      const step = steps[at];
      counter.textContent = `${at + 1} / ${steps.length}단계`;
      bar.firstChild.style.width = `${((at + 1) / steps.length) * 100}%`;
      title.textContent = step.title;
      title.hidden = !step.title;
      photo.replaceChildren(...(shots[at].length
        ? [photoGallery(shots[at])] : []));
      photo.hidden = !shots[at].length;
      stage.classList.toggle('has-photo', shots[at].length > 0);
      const list = stepUses(recipe, step, (u) => el('span', { class: 'amount' }, Units.text(u.qty, u.unit)));
      uses.replaceChildren(...(list ? [el('details', { class: 'step-uses-box' }, el('summary', {}, `재료 보기 (${list.children.length})`), list)] : []));
      uses.hidden = !list;
      const words = stepText(step, at + 1, player, 'cook-text pre').filter(Boolean);
      if (!words.length && !shots[at].length && !list) words.push(el('p', { class: 'cook-text pre' }, '설명이 없는 단계입니다.'));
      text.replaceChildren(...words);
      text.hidden = !words.length;
      const linkNode = linkList(step.links, 'step-links');
      links.replaceChildren(...(linkNode ? [linkNode] : []));
      links.hidden = !linkNode;
      prev.disabled = at === 0;
      next.textContent = at === steps.length - 1 ? '다 만들었어요' : '다음';
    }
    let stage = null;
    // 방향키와 화면 밀기로도 넘긴다. 작은 사진 줄을 옆으로 밀 때는 단계가 넘어가지 않게 한다.
    const onKey = (e) => {
      if (player.dialog.open) return;
      if (e.target.closest && e.target.closest('input, textarea, select')) return;
      if (e.key === 'ArrowLeft') show(at - 1);
      if (e.key === 'ArrowRight') show(at + 1);
    };
    let startX = null;
    stage = el('div', {
      class: 'cook-stage',
      onpointerdown: (e) => {
        startX = e.pointerType === 'mouse' || e.target.closest('.gallery-thumbs') ? null : e.clientX;
      },
      onpointercancel: () => { startX = null; },
      onpointerup: (e) => {
        if (startX === null) return;
        const dx = e.clientX - startX;
        startX = null;
        if (Math.abs(dx) > 60) show(at + (dx < 0 ? 1 : -1));
      },
    }, title, photo, uses, text, links);
    show(0);

    // 화면 꺼짐 방지. 다른 앱에 다녀오면 풀리므로 돌아올 때 다시 켠다.
    const awake = el('p', { class: 'hint cook-awake' });
    let lock = null;
    let active = true;
    async function keepAwake() {
      if (!('wakeLock' in navigator)) {
        awake.textContent = '이 브라우저는 화면 꺼짐 방지를 지원하지 않습니다. 기기 설정에서 화면 꺼짐 시간을 늘려 주세요.';
        return;
      }
      try {
        const got = await navigator.wakeLock.request('screen');
        if (!active) { got.release(); return; }
        lock = got;
        lock.addEventListener('release', () => { lock = null; });
        awake.textContent = '요리하는 동안 화면이 꺼지지 않습니다.';
      } catch (_) {
        awake.textContent = '화면 꺼짐 방지를 켜지 못했습니다. 기기의 절전 모드를 확인해 주세요.';
      }
    }
    const onVisible = () => { if (active && document.visibilityState === 'visible' && !lock) keepAwake(); };

    const node = el('div', { class: 'cook' },
      el('div', { class: 'cook-top' },
        el('div', {}, el('p', { class: 'cook-name' }, recipe.name), counter),
        el('a', { class: 'btn small', href: back }, '요리 모드 끝내기')),
      bar,
      recipe.ingredients.length > 0 && el('details', { class: 'cook-ingredients' },
        el('summary', {}, '전체 재료 보기'),
        el('ul', { class: 'ingredients' }, recipe.ingredients.map((g) =>
          el('li', {}, el('span', {}, g.name), el('span', { class: 'amount' }, Model.ingredientText(recipe, g)))))),
      stage,
      el('div', { class: 'cook-nav' }, prev, next),
      awake, player.dialog);

    return {
      node,
      mounted: () => {
        document.addEventListener('keydown', onKey);
        document.addEventListener('visibilitychange', onVisible);
        keepAwake();
      },
      cleanup: () => {
        active = false;
        document.removeEventListener('keydown', onKey);
        document.removeEventListener('visibilitychange', onVisible);
        if (lock) lock.release();
      },
    };
  }

  // ---------- 등록과 수정 ----------

  const MAX_STEP_PHOTOS = 10;
  const CUSTOM_UNIT = '__custom';
  const qtyText = (q) => (q == null ? '' : String(Math.round(q * 1000) / 1000));
  const byFileName = (files) => [...files].sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }));

  async function formPage(id) {
    const [recipe, lists, all] = await Promise.all([id ? Store.getRecipe(id) : null, Store.getLists(), Store.listRecipes()]);
    if (id && !recipe) return { node: notFound(), guard: null, paste: null };
    // 동기화로 받은 조리법은 사진·영상이 다른 기기에만 있을 수 있다. 여기서 고치면 사진이 빠져 다른 기기에도 퍼지므로 먼저 묻는다.
    if (recipe && allowMissingFor !== recipe.id && await Sync.account()) {
      const videoIds = new Set(recipe.steps.flatMap((s) => (s.videos || []).map((v) => v.id)));
      const ids = Model.photoIds(recipe);
      const have = await Promise.all(ids.map((pid) => Store.getPhoto(pid)));
      const photosMissing = ids.filter((pid, i) => !have[i] && !videoIds.has(pid)).length;
      const videosMissing = ids.filter((pid, i) => !have[i] && videoIds.has(pid)).length;
      if (photosMissing || videosMissing) {
        const what = [photosMissing && `사진 ${photosMissing}개`, videosMissing && `영상 ${videosMissing}개`].filter(Boolean).join(', ');
        return el('div', { class: 'empty' },
          el('h1', {}, '사진·영상이 다른 기기에만 있습니다'),
          el('p', {}, `이 조리법의 ${what}가 이 기기에 없습니다.`
            + ' 구글 드라이브에서 받는 중일 수 있으니 잠시 뒤에 다시 열어 보세요. 찍은 기기가 아직 드라이브에 올리지 않았거나 연동을 끊었다면 그 기기에만 있습니다.'
            + ' 여기서 고쳐 저장하면 없는 사진·영상이 조리법에서 빠지고, 다른 기기에서도 빠집니다. 사진·영상이 있는 기기에서 고치는 것을 권합니다.'),
          el('div', { class: 'actions' },
            el('a', { class: 'btn primary', href: `#/recipe/${recipe.id}` }, '조리법 보기'),
            button('사진·영상 빼고 고치기', '', () => { allowMissingFor = recipe.id; route(); })));
      }
    }
    allowMissingFor = null;

    // 다른 조리법에서 직접 입력했던 단위. 다음부터 목록에 나온다.
    const customUnits = [...new Set(all.flatMap((r) => [
      ...r.ingredients.map((g) => g.unit), ...r.steps.flatMap((s) => s.uses.map((u) => u.unit)),
    ]))].filter((u) => u && u.length <= 10 && !/\d/.test(u) && !Units.ALL.includes(u)).sort((a, b) => a.localeCompare(b, 'ko'));

    // photo는 { id, url, blob?, thumb? }. blob이 있으면 아직 저장하지 않은 새 사진이다.
    const storedPhoto = async (photoId) => {
      const p = photoId ? await Store.getPhoto(photoId) : null;
      return p ? { id: p.id, url: photoUrl(p.thumb) } : null;
    };
    // 영상은 { id, phrase, url(첫 장면 그림 또는 null), blob?, thumb? }. blob이 있으면 아직 저장하지 않은 새 영상이다.
    const storedVideo = async (v) => {
      const p = await Store.getPhoto(v.id);
      return p ? { id: p.id, phrase: v.phrase, url: p.thumb ? photoUrl(p.thumb) : null } : null;
    };
    // 입력하는 동안 양은 글자로 둔다. 저장할 때 숫자로 바꾼다.
    const newIngredient = (name = '') => ({ id: Store.newId(), name, qty: '', unit: Units.suggest(name), unitAuto: true });
    // 재료 목록에는 재료와 묶음 제목({ heading: true, id, name })이 섞여 있다. 제목 아래 재료가 그 묶음이다.
    const newHeading = (name = '') => ({ heading: true, id: Store.newId(), name });
    function withHeadings(ingredients) {
      const items = [];
      ingredients.forEach((g, i) => {
        if (g.group && (i === 0 || g.group !== ingredients[i - 1].group)) items.push(newHeading(g.group));
        items.push({ id: g.id, name: g.name, qty: qtyText(g.qty), unit: g.unit, unitAuto: false });
      });
      return items;
    }
    const copyLinks = (links) => links.map((l) => ({ url: l.url, title: l.title }));
    const form = recipe ? {
      name: recipe.name,
      summary: recipe.summary,
      links: copyLinks(recipe.links),
      cuisineId: recipe.cuisineId,
      styleIds: [...recipe.styleIds],
      minutes: recipe.minutes || '',
      servings: recipe.servings || '',
      difficulty: recipe.difficulty,
      memo: recipe.memo,
      myStars: recipe.myStars || 0,
      cover: { photo: await storedPhoto(recipe.coverPhotoId) },
      ingredients: withHeadings(recipe.ingredients),
      steps: await Promise.all(recipe.steps.map(async (s) => ({
        title: s.title,
        text: s.text,
        photos: (await Promise.all(s.photoIds.map(storedPhoto))).filter(Boolean),
        uses: s.uses.map((u) => ({ ingredientId: u.ingredientId, qty: qtyText(u.qty), unit: u.unit })),
        links: copyLinks(s.links),
        videos: (await Promise.all(s.videos.map(storedVideo))).filter(Boolean),
      }))),
    } : {
      name: '', summary: '', links: [], cuisineId: null, styleIds: [], minutes: '', servings: '', difficulty: '', memo: '', myStars: 0,
      cover: { photo: null }, ingredients: [], steps: [],
    };
    // 내 별점(작성자 별점). 같은 별을 다시 누르면 지운다.
    const formStars = starPicker(form.myStars || 0, (n) => { form.myStars = form.myStars === n ? 0 : n; formStars.draw(form.myStars); }, '내 별점');
    // 재료만 (묶음 제목 빼고)
    const ings = () => form.ingredients.filter((x) => !x.heading);
    const newStep = () => ({ title: '', text: '', photos: [], uses: [], links: [], videos: [] });
    if (!form.ingredients.length) form.ingredients.push(newIngredient());
    if (!form.steps.length) form.steps.push(newStep());

    let dirty = false;
    let photoJobs = 0;
    let saving = false;
    const touch = () => { dirty = true; };
    const bind = (target, key) => (e) => { target[key] = e.target.value; touch(); };

    const saveBtn = el('button', { type: 'submit', class: 'btn primary' }, '저장');
    function refreshSave() {
      saveBtn.disabled = saving || photoJobs > 0;
      saveBtn.textContent = saving ? '저장하는 중' : photoJobs > 0 ? '사진 준비 중' : '저장';
    }

    // 붙여넣은 사진이 들어갈 칸. 마지막으로 누른 사진 칸이나 작성 중인 단계이다.
    let pasteTarget = null;
    function setPasteTarget(picker) {
      if (pasteTarget) pasteTarget.node.classList.remove('paste-target');
      pasteTarget = picker;
      picker.node.classList.add('paste-target');
    }
    function watchPaste(picker) {
      picker.node.addEventListener('click', () => setPasteTarget(picker));
      picker.node.addEventListener('focusin', () => setPasteTarget(picker));
    }

    // 대표 사진 칸. 한 장만 넣는다.
    function coverPhotoPicker() {
      const owner = form.cover;
      const box = el('div', { class: 'photo-picker' });
      let busy = false;

      async function take(files) {
        if (busy) {
          toast('앞에 넣은 사진을 준비하고 있습니다. 잠시 뒤에 다시 넣어 주세요.', true);
          return;
        }
        busy = true; photoJobs++; refreshSave(); draw();
        try {
          const ready = await Photo.prepare(files[0]);
          owner.photo = { ...ready, url: photoUrl(ready.thumb) };
          touch();
          if (files.length > 1) toast('대표 사진은 한 장만 넣을 수 있어 첫 번째 사진을 넣었습니다.');
        } catch (err) { showError(err); }
        busy = false; photoJobs--; refreshSave(); draw();
      }

      function draw() {
        const input = el('input', {
          type: 'file', accept: 'image/*', 'aria-label': '대표 사진 고르기', disabled: busy,
          onchange: () => { if (input.files.length) take([...input.files]); },
        });
        box.replaceChildren(el('label', { class: owner.photo ? 'photo-slot filled' : 'photo-slot' },
          input,
          owner.photo && el('img', { src: owner.photo.url, alt: '대표 사진' }),
          el('span', {}, busy ? '준비 중' : owner.photo ? '사진 바꾸기' : '+ 대표 사진')));
        if (owner.photo && !busy) {
          box.append(button('사진 빼기', 'small', () => { owner.photo = null; touch(); draw(); }));
        }
        box.append(el('p', { class: 'paste-hint' }, 'Ctrl+V 하면 이 칸에 들어갑니다'));
        box.append(el('p', { class: 'touch-hint' }, '누르면 사진 보관함에서 고르거나 바로 찍을 수 있습니다.'));
      }

      const picker = { node: box, take };
      watchPaste(picker);
      draw();
      return picker;
    }

    // 단계 사진 칸. 여러 장을 고르면 모두 이 단계에 들어간다.
    function stepPhotoPicker(step, label) {
      const box = el('div', { class: 'photo-picker multi' });
      let waiting = 0;

      async function take(files) {
        let list = byFileName(files);
        const room = MAX_STEP_PHOTOS - step.photos.length - waiting;
        if (room <= 0) {
          toast(`한 단계에는 사진을 ${MAX_STEP_PHOTOS}장까지 넣을 수 있습니다.`, true);
          return;
        }
        if (list.length > room) {
          toast(`한 단계에는 사진을 ${MAX_STEP_PHOTOS}장까지 넣을 수 있어 앞의 ${room}장만 넣습니다.`, true);
          list = list.slice(0, room);
        }
        waiting += list.length; photoJobs++; refreshSave(); draw();
        let failed = 0;
        let lastError = null;
        for (const file of list) {
          try {
            const ready = await Photo.prepare(file);
            step.photos.push({ ...ready, url: photoUrl(ready.thumb) });
            touch();
          } catch (err) { failed++; lastError = err; }
          waiting--;
          draw();
        }
        photoJobs--; refreshSave();
        if (!failed) { if (list.length > 1) toast(`사진 ${list.length}장을 넣었습니다.`); }
        else if (list.length === 1) showError(lastError);
        else toast(`${list.length}장 중 ${failed}장은 열 수 없어 넣지 못했습니다. JPG나 PNG 사진인지 확인해 주세요.`, true);
      }

      function draw() {
        const input = el('input', {
          type: 'file', accept: 'image/*', multiple: true, 'aria-label': `${label} 사진 추가`,
          onchange: () => {
            const files = [...input.files];
            input.value = ''; // 같은 사진을 다시 골라도 동작하게 한다.
            if (files.length) take(files);
          },
        });
        const thumbs = step.photos.map((p, k) => el('div', { class: 'thumb' },
          el('img', { src: p.url, alt: `${label} 사진 ${k + 1}` }),
          k > 0 && button('◀', 'thumb-btn thumb-move', () => {
            step.photos.splice(k - 1, 0, step.photos.splice(k, 1)[0]);
            touch(); draw();
          }, { 'aria-label': `${label} 사진 ${k + 1} 앞으로` }),
          button('×', 'thumb-btn thumb-remove', () => {
            step.photos.splice(k, 1);
            touch(); draw();
          }, { 'aria-label': `${label} 사진 ${k + 1} 빼기` })));
        const full = step.photos.length + waiting >= MAX_STEP_PHOTOS;
        fill(box,
          el('div', { class: 'thumbs' },
            thumbs,
            waiting > 0 && el('div', { class: 'thumb waiting' }, el('span', {}, `준비 중 ${waiting}장`)),
            !full && el('label', { class: 'photo-slot add' }, input,
              el('span', {}, step.photos.length ? '+ 사진 추가' : '+ 사진 (여러 장 가능)'))),
          el('p', { class: 'paste-hint' }, 'Ctrl+V 하면 이 단계에 들어갑니다'));
      }

      const picker = { node: box, take, draw, isBusy: () => waiting > 0 };
      watchPaste(picker);
      draw();
      return picker;
    }

    // 단계 영상. 설명 글 중 "누르면 영상이 나올 글"을 정한다. textArea는 이 단계의 설명 칸
    function stepVideoPicker(step, textArea, label) {
      const box = el('div', { class: 'video-edit' });
      let waiting = 0;
      const selected = () => textArea.value.slice(textArea.selectionStart, textArea.selectionEnd).trim().slice(0, 60);
      const pendingBytes = () => form.steps.flatMap((s) => s.videos).reduce((n, v) => n + (v.blob ? v.blob.size : 0), 0);

      async function take(files) {
        const room = Model.MAX_VIDEOS - step.videos.length - waiting;
        let list = [...files];
        if (room <= 0) {
          toast(`한 단계에는 영상을 ${Model.MAX_VIDEOS}개까지 넣을 수 있습니다.`, true);
          return;
        }
        if (list.length > room) {
          toast(`한 단계에는 영상을 ${Model.MAX_VIDEOS}개까지 넣을 수 있어 앞의 ${room}개만 넣습니다.`, true);
          list = list.slice(0, room);
        }
        const phrase = selected(); // 설명에서 글을 골라 둔 채 영상을 넣으면 그 글에 연결한다
        Backup.protect(); // 영상은 크니 브라우저가 마음대로 지우지 않게 요청해 둔다
        waiting += list.length; photoJobs++; refreshSave(); draw();
        for (const file of list) {
          try {
            const ready = await Video.prepare(file, pendingBytes());
            step.videos.push({ ...ready, phrase: step.videos.length || list.length > 1 ? '' : phrase, url: ready.thumb ? photoUrl(ready.thumb) : null });
            touch();
            if (!ready.playable) toast('이 기기에서는 미리 볼 수 없는 영상 형식입니다. 저장은 되지만 이 기기에서는 재생되지 않을 수 있습니다.', true);
          } catch (err) { showError(err); }
          waiting--;
          draw();
        }
        photoJobs--; refreshSave();
      }

      // 연결한 글이 설명에 있는지 알려 준다.
      const noteOf = (v) => {
        if (!v.phrase.trim()) return '연결할 글이 없으면 설명 아래에 "▶ 영상 보기" 버튼으로 보입니다.';
        return textArea.value.includes(v.phrase.trim()) ? '✓ 설명에 이 글이 있어 연결됩니다.' : '설명에 이 글이 없어 "▶ 영상 보기" 버튼으로 보입니다. 설명에 있는 글과 똑같이 적어 주세요.';
      };
      const notes = [];
      function refreshNotes() { notes.forEach(([node, v]) => { node.textContent = noteOf(v); }); }

      function draw() {
        notes.length = 0;
        const input = el('input', {
          type: 'file', accept: 'video/*', multiple: true, 'aria-label': `${label} 영상 추가`,
          onchange: () => {
            const files = [...input.files];
            input.value = '';
            if (files.length) take(files);
          },
        });
        const rows = step.videos.map((v, k) => {
          const name = `${label} 영상 ${k + 1}`;
          const phraseInput = el('input', {
            type: 'text', class: 'video-phrase', value: v.phrase, maxlength: 60,
            placeholder: '누르면 영상이 나올 글 (예: 칼 뒤통수로 잘게 짓이긴다)', 'aria-label': `${name}: 누르면 영상이 나올 글`,
            oninput: () => { v.phrase = phraseInput.value; touch(); refreshNotes(); },
          });
          const note = el('p', { class: 'hint video-note' });
          notes.push([note, v]);
          return el('div', { class: 'video-row' },
            el('div', { class: 'video-thumb' }, v.url ? el('img', { src: v.url, alt: '' }) : el('span', { 'aria-hidden': 'true' }, '▶')),
            el('div', { class: 'video-fields' },
              el('p', { class: 'mini-label' }, '연결할 글: 조리법 화면에서 이 글을 누르면 영상이 나옵니다'),
              phraseInput,
              el('div', { class: 'row' },
                button('설명에서 고른 글 넣기', 'small', () => {
                  const words = selected();
                  if (!words) {
                    toast('먼저 설명 칸에서 영상과 연결할 글을 길게 눌러(마우스로 끌어) 골라 주세요.', true);
                    textArea.focus();
                    return;
                  }
                  v.phrase = words;
                  phraseInput.value = words;
                  touch(); refreshNotes();
                }, { 'aria-label': `${name}: 설명에서 고른 글 넣기` }),
                button('영상 빼기', 'small', () => {
                  step.videos.splice(k, 1);
                  touch(); draw();
                }, { 'aria-label': `${name} 빼기` })),
              note));
        });
        const full = step.videos.length + waiting >= Model.MAX_VIDEOS;
        fill(box,
          (step.videos.length > 0 || waiting > 0) && el('p', { class: 'mini-head' }, '이 단계 영상'),
          ...rows,
          waiting > 0 && el('p', { class: 'hint' }, `영상 확인 중 ${waiting}개`),
          !full && el('label', { class: 'btn small video-add' }, input, `+ 영상 (${Video.MAX_SECONDS}초까지)`));
        refreshNotes();
      }
      textArea.addEventListener('input', refreshNotes);
      draw();
      return { node: box, take, isBusy: () => waiting > 0 };
    }

    const coverPicker = coverPhotoPicker();
    dropArea(coverPicker.node, coverPicker.take);
    setPasteTarget(coverPicker);

    // 종류와 스타일 선택. 같은 자리에서 목록을 추가, 이름 변경, 삭제할 수 있다.
    function listPicker(key, isOn, toggle) {
      const box = el('fieldset', { class: 'field' });
      let editing = false;

      function draw() {
        const items = lists[key];
        const add = async () => {
          try {
            const result = await Store.addListItem(key, addInput.value);
            lists[key] = result.items;
            toggle(result.item.id);
            touch();
            draw();
            box.querySelector('.list-add input').focus();
          } catch (err) { showError(err); }
        };
        const addInput = el('input', {
          type: 'text', maxlength: 20, placeholder: `새 ${LIST_LABEL[key]}`,
          'aria-label': `새 ${LIST_LABEL[key]}`, onkeydown: onEnter(add),
        });
        const chips = items.map((item) => el('button', {
          type: 'button', class: 'chip', 'aria-pressed': String(isOn(item.id)),
          onclick: () => {
            toggle(item.id);
            touch();
            chips.forEach((c, i) => c.setAttribute('aria-pressed', String(isOn(items[i].id))));
          },
        }, item.name));

        fill(box,
          el('legend', {}, LIST_LABEL[key],
            el('small', {}, key === 'cuisines' ? '하나 선택' : '여러 개 선택')),
          editing
            ? el('ul', { class: 'list-edit' }, items.map(editRow))
            : el('div', { class: 'chips' }, chips),
          el('div', { class: 'row list-add' },
            addInput,
            button('추가', 'small', add),
            button(editing ? '편집 끝내기' : '목록 편집', 'small text', () => { editing = !editing; draw(); })));
      }

      function editRow(item) {
        const rename = async () => {
          try {
            lists[key] = await Store.renameListItem(key, item.id, input.value);
            toast('이름을 바꿨습니다.');
          } catch (err) { showError(err); }
          input.value = nameOf(lists[key], item.id);
          if (!editing) draw(); // 이름을 바꾸자마자 편집을 끝낸 경우
        };
        const remove = async () => {
          try {
            const name = nameOf(lists[key], item.id);
            const used = await Store.countListItemUse(key, item.id);
            const note = used
              ? `등록한 조리법 ${used}개에서 쓰고 있으며, 그 조리법에서도 빠집니다.`
              : '쓰고 있는 조리법은 없습니다.';
            if (!(await askYesNo(`"${name}" 항목을 목록에서 삭제할까요? ${note}`))) return;
            lists[key] = await Store.deleteListItem(key, item.id);
            if (isOn(item.id)) toggle(item.id);
            draw();
          } catch (err) { showError(err); }
        };
        const input = el('input', {
          type: 'text', value: item.name, maxlength: 20, 'aria-label': `${item.name} 이름 바꾸기`,
          onkeydown: onEnter(() => input.blur()), onchange: rename,
        });
        return el('li', {}, input, button('삭제', 'small danger', remove, { 'aria-label': `${item.name} 삭제` }));
      }

      draw();
      return box;
    }

    const cuisinePicker = listPicker('cuisines',
      (x) => form.cuisineId === x,
      (x) => { form.cuisineId = form.cuisineId === x ? null : x; });
    const stylePicker = listPicker('styles',
      (x) => form.styleIds.includes(x),
      (x) => {
        form.styleIds = form.styleIds.includes(x)
          ? form.styleIds.filter((y) => y !== x)
          : [...form.styleIds, x];
      });

    // ---------- 양과 단위 칸 ----------

    // 양 칸. 숫자로 읽을 수 없으면 빨간 테두리로 알려준다.
    function qtyInput(label, get, set, onEnterKey) {
      const input = el('input', {
        type: 'text', inputmode: 'decimal', class: 'qty-input', value: get(), placeholder: '양',
        'aria-label': `${label} 양`, onkeydown: onEnterKey,
        oninput: () => {
          set(input.value);
          const bad = input.value.trim() && Units.parseQty(input.value) == null;
          input.setAttribute('aria-invalid', bad ? 'true' : 'false');
          touch();
        },
      });
      return input;
    }

    // 단위 칸. 목록에서 고르거나 "직접 입력"으로 쓴다. 목록에 없는 단위는 글자 칸으로 보여준다.
    function unitField(label, get, set) {
      const wrap = el('span', { class: 'unit-field' });
      let typing = false;
      const listed = (u) => u === '' || Units.ALL.includes(u) || customUnits.includes(u);
      const option = (u) => el('option', { value: u }, Units.NOTE[u] ? `${u} (${Units.NOTE[u]})` : u);

      function draw() {
        const unit = get();
        if (typing || !listed(unit)) {
          const input = el('input', {
            type: 'text', class: 'unit-text', value: unit, maxlength: 12, placeholder: '단위',
            'aria-label': `${label} 단위 직접 입력`, oninput: () => set(input.value.trim()),
          });
          wrap.replaceChildren(input, button('목록', 'small text', () => {
            typing = false;
            if (!listed(get())) set('');
            draw();
          }, { 'aria-label': `${label} 단위를 목록에서 고르기` }));
          return input;
        }
        const select = el('select', {
          'aria-label': `${label} 단위`,
          onchange: () => {
            if (select.value === CUSTOM_UNIT) {
              typing = true;
              set('');
              draw().focus();
              return;
            }
            set(select.value);
          },
        },
          el('option', { value: '' }, '단위'),
          Units.GROUPS.map((g) => el('optgroup', { label: g.label }, g.units.map(option))),
          customUnits.length > 0 && el('optgroup', { label: '직접 쓴 단위' }, customUnits.map(option)),
          el('option', { value: CUSTOM_UNIT }, '직접 입력…'));
        select.value = unit;
        wrap.replaceChildren(select);
        return select;
      }
      draw();
      return { node: wrap, draw, isTyping: () => typing };
    }

    // "약간", "적당량"을 고르면 양 칸을 비우고 막는다.
    function lockQty(input, unit, clear) {
      const none = Units.NO_QTY.includes(unit);
      input.disabled = none;
      if (none && input.value) { input.value = ''; clear(); }
    }

    // ---------- 전체 재료 ----------

    // 폼 내용을 조리법 형식으로 바꾼다. 단계 합계 계산에 쓴다.
    const asRecipe = () => ({
      ingredients: ings().map((g) => ({ id: g.id, name: g.name, qty: Units.parseQty(g.qty), unit: g.unit })),
      steps: form.steps.map((s) => ({ uses: s.uses.map((u) => ({ ingredientId: u.ingredientId, qty: Units.parseQty(u.qty), unit: u.unit })) })),
    });
    const usedIn = (g) => form.steps.filter((s) => s.uses.some((u) => u.ingredientId === g.id));
    const nameText = (g) => g.name.trim() || '이름 없는 재료';
    // 재료 이름을 쓰는 다른 곳(단계 재료)의 글자도 같이 바꾼다.
    const renameEverywhere = (g) => {
      document.querySelectorAll(`[data-ingredient="${CSS.escape(g.id)}"]`).forEach((n) => { n.textContent = nameText(g); });
    };

    const ingredientBox = el('div', { class: 'ingredient-rows' });
    const ingredientRows = new Map();

    function ingredientRow(g, i) {
      const label = `재료 ${i + 1}`;
      const next = onEnter(() => addIngredient(form.ingredients.indexOf(g) + 1));
      const qty = qtyInput(label, () => g.qty, (v) => { g.qty = v; }, next);
      const unit = unitField(label, () => g.unit, (u) => {
        g.unit = u;
        g.unitAuto = false;
        touch();
        lockQty(qty, g.unit, () => { g.qty = ''; });
      });
      lockQty(qty, g.unit, () => { g.qty = ''; });
      const nameInput = el('input', {
        type: 'text', value: g.name, placeholder: '재료', 'aria-label': `${label} 이름`, onkeydown: next,
        oninput: () => {
          g.name = nameInput.value;
          touch();
          // 단위를 직접 고르기 전에는 이름에 맞는 단위를 골라 둔다.
          if ((g.unitAuto || !g.unit) && !unit.isTyping()) {
            const s = Units.suggest(g.name);
            if (s && s !== g.unit) {
              g.unit = s;
              g.unitAuto = true;
              unit.draw();
              lockQty(qty, g.unit, () => { g.qty = ''; });
            }
          }
          renameEverywhere(g);
        },
      });

      // 단계에 양을 적은 재료는 단계 양의 합을 보여준다.
      const amountBox = el('div', { class: 'amount-box' });
      let shownAuto = null;
      function refreshAmount() {
        const t = Model.total(asRecipe(), { id: g.id, qty: null, unit: '' });
        if (t.auto) {
          amountBox.replaceChildren(
            el('span', { class: 'auto-total' }, Model.partsText(t.parts) || '-'),
            el('small', {}, '단계 합계'));
        } else if (shownAuto !== false) {
          amountBox.replaceChildren(qty, unit.node);
        }
        shownAuto = t.auto;
      }
      refreshAmount();

      const remove = button('삭제', 'small', async () => {
        const steps = usedIn(g);
        if (steps.length) {
          const where = steps.map((s) => `${form.steps.indexOf(s) + 1}단계`).join(', ');
          if (!(await askYesNo(`"${nameText(g)}"은(는) ${where}에서도 쓰고 있습니다. 거기서도 빠집니다. 삭제할까요?`))) return;
          steps.forEach((s) => {
            s.uses = s.uses.filter((u) => u.ingredientId !== g.id);
            stepCards.get(s).drawUses();
          });
        }
        form.ingredients.splice(form.ingredients.indexOf(g), 1);
        touch();
        drawIngredients();
      }, { 'aria-label': `${label} 삭제` });

      const node = el('div', { class: 'ingredient-row' }, nameInput, amountBox, remove);
      return { node, refreshAmount, focus: () => nameInput.focus(), getUnit: () => g.unit };
    }

    // 묶음 제목 줄. 제목을 빼도 그 아래 재료는 남는다.
    function headingRow(h) {
      const input = el('input', {
        type: 'text', class: 'group-input', value: h.name, maxlength: 20, placeholder: '묶음 이름 (예: 양념, 소스)',
        'aria-label': '재료 묶음 이름', oninput: bind(h, 'name'),
      });
      const remove = button('묶음 빼기', 'small', () => {
        form.ingredients.splice(form.ingredients.indexOf(h), 1);
        touch();
        drawIngredients();
      }, { 'aria-label': '이 묶음 제목 빼기 (재료는 남음)' });
      return el('div', { class: 'ingredient-group-row' }, input, remove);
    }

    function drawIngredients() {
      ingredientRows.clear();
      let n = 0;
      ingredientBox.replaceChildren(...form.ingredients.map((g) => {
        if (g.heading) return headingRow(g);
        const row = ingredientRow(g, n++);
        ingredientRows.set(g, row);
        return row.node;
      }));
    }
    function addGroup() {
      form.ingredients.push(newHeading(), newIngredient());
      touch();
      drawIngredients();
      const inputs = ingredientBox.querySelectorAll('.group-input');
      inputs[inputs.length - 1].focus();
    }
    function addIngredient(at) {
      const g = newIngredient();
      form.ingredients.splice(at, 0, g);
      drawIngredients();
      ingredientRows.get(g).focus();
    }
    const refreshTotals = () => ingredientRows.forEach((row) => row.refreshAmount());

    // 단계에서 새 재료를 만들면 전체 재료에도 넣는다. 비어 있는 줄이 있으면 그 자리를 쓴다.
    function addIngredientFromStep(name) {
      const g = newIngredient(name);
      const blank = form.ingredients.findIndex((x) => !x.heading && !x.name.trim() && !x.qty.trim() && !usedIn(x).length);
      if (blank !== -1) form.ingredients.splice(blank, 1, g);
      else form.ingredients.push(g);
      drawIngredients();
      return g;
    }

    // ---------- 참고 링크 ----------

    // "youtu.be/..."처럼 https://를 빼고 붙여넣어도 받아 준다.
    const fixUrl = (v) => {
      const t = v.trim();
      return t && !/^[a-z][a-z\d+.-]*:/i.test(t) && /^[\w-]+(\.[\w-]+)+/.test(t) ? `https://${t}` : t;
    };
    // 링크 칸. links는 [{ url, title }]이고 이 칸이 직접 고친다.
    function linkEditor(links, label) {
      const box = el('div', { class: 'link-edit' });
      function draw(focusLast = false) {
        fill(box,
          links.length > 0 && el('p', { class: 'mini-head' }, `${label} 참고 링크`),
          ...links.map((l, i) => {
            const title = el('input', {
              type: 'text', class: 'link-title', value: l.title, maxlength: 80,
              placeholder: '제목 (유튜브는 자동으로 채워짐)', 'aria-label': `${label} 링크 ${i + 1} 제목`,
              oninput: () => { l.title = title.value; touch(); },
            });
            // 유튜브 주소를 넣으면 제목이 비어 있을 때 영상 제목을 받아와 채운다.
            let timer = null;
            const url = el('input', {
              type: 'text', class: 'link-url', inputmode: 'url', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', value: l.url, maxlength: 500,
              placeholder: '주소 (예: https://youtu.be/...)', 'aria-label': `${label} 링크 ${i + 1} 주소`,
              oninput: () => {
                l.url = url.value;
                const fixed = fixUrl(url.value);
                url.setAttribute('aria-invalid', fixed && !Model.isUrl(fixed) ? 'true' : 'false');
                touch();
                clearTimeout(timer);
                const yt = Model.youtubeId(fixed);
                if (!yt || l.title.trim()) return;
                timer = setTimeout(async () => {
                  const t = await youtubeTitle(yt);
                  if (!t || l.title.trim() || Model.youtubeId(fixUrl(l.url)) !== yt) return;
                  l.title = t;
                  title.value = t;
                  touch();
                }, 400);
              },
            });
            return el('div', { class: 'link-row' },
              title,
              url,
              button('삭제', 'small', () => { links.splice(i, 1); touch(); draw(); }, { 'aria-label': `${label} 링크 ${i + 1} 삭제` }));
          }),
          links.length < Model.MAX_LINKS && button('+ 참고 링크 (유튜브 등)', 'small text', () => {
            links.push({ url: '', title: '' });
            touch();
            draw(true);
          }));
        if (focusLast) {
          const inputs = box.querySelectorAll('.link-url');
          inputs[inputs.length - 1].focus();
        }
      }
      draw();
      return box;
    }
    // 저장할 링크. 주소가 잘못됐으면 그 칸을 돌려준다.
    function cleanLinks(links, boxNode) {
      const out = [];
      for (const [i, l] of links.entries()) {
        const url = fixUrl(l.url);
        if (!url && !l.title.trim()) continue;
        if (!Model.isUrl(url)) return { bad: boxNode.querySelectorAll('.link-url')[i] };
        out.push({ url, title: l.title.trim() });
      }
      return { links: out };
    }

    // ---------- 요리 방법 ----------

    // 카드는 단계마다 한 번만 만들고 자리만 옮긴다. 사진을 준비하는 중에 순서를 바꿔도 안전하다.
    const stepBox = el('ol', { class: 'step-rows' });
    const stepCards = new Map();
    function makeStepCard(step) {
      const number = el('strong', {});
      const move = (by) => {
        const i = form.steps.indexOf(step);
        form.steps.splice(i, 1);
        form.steps.splice(i + by, 0, step);
        touch();
        drawSteps();
      };
      const up = button('위로', 'small', () => move(-1));
      const down = button('아래로', 'small', () => move(1));
      const remove = button('삭제', 'small', async () => {
        const filled = step.title.trim() || step.text.trim() || step.photos.length || step.uses.length || step.links.length || step.videos.length;
        if (filled && !(await askYesNo('이 단계의 소제목, 사진, 재료, 설명, 영상, 링크를 모두 지울까요?'))) return;
        form.steps.splice(form.steps.indexOf(step), 1);
        stepCards.delete(step);
        if (pasteTarget === picker) setPasteTarget(coverPicker);
        touch();
        drawSteps();
        refreshTotals();
      });
      const titleInput = el('input', {
        type: 'text', class: 'step-title-input', value: step.title, maxlength: 40,
        placeholder: '소제목 (예: 육수 내기)', oninput: bind(step, 'title'),
      });
      const text = el('textarea', { rows: 3, placeholder: '이 단계에서 할 일을 적어 주세요', value: step.text, oninput: bind(step, 'text') });
      const picker = stepPhotoPicker(step, '단계');
      const videos = stepVideoPicker(step, text, '단계');
      text.addEventListener('focus', () => setPasteTarget(picker));
      titleInput.addEventListener('focus', () => setPasteTarget(picker));

      // 이 단계 재료
      const usesBox = el('div', { class: 'step-uses-edit' });
      let picking = false;
      function drawUses(focusLast = false) {
        const rows = step.uses.map((u) => {
          const g = ings().find((x) => x.id === u.ingredientId);
          if (!g) return null;
          const name = el('span', { class: 'use-name', 'data-ingredient': g.id }, nameText(g));
          const qty = qtyInput(`${nameText(g)} 이 단계`, () => u.qty, (v) => { u.qty = v; refreshTotals(); });
          const unit = unitField(`${nameText(g)} 이 단계`, () => u.unit, (v) => {
            u.unit = v;
            touch();
            lockQty(qty, u.unit, () => { u.qty = ''; });
            refreshTotals();
          });
          lockQty(qty, u.unit, () => { u.qty = ''; });
          return el('div', { class: 'use-row' }, name, qty, unit.node,
            button('빼기', 'small', () => {
              step.uses = step.uses.filter((x) => x !== u);
              touch();
              drawUses();
              refreshTotals();
            }, { 'aria-label': `${nameText(g)} 이 단계에서 빼기` }));
        });
        const use = (g) => {
          step.uses.push({ ingredientId: g.id, qty: '', unit: g.unit });
          touch();
          drawUses(true);
          refreshTotals();
        };
        const newName = el('input', { type: 'text', placeholder: '새 재료 이름', 'aria-label': '이 단계에 쓸 새 재료 이름', onkeydown: onEnter(() => addNew()) });
        const addNew = () => {
          const name = newName.value.trim();
          if (!name) { newName.focus(); return; }
          use(addIngredientFromStep(name));
        };
        const free = ings().filter((g) => g.name.trim() && !step.uses.some((u) => u.ingredientId === g.id));
        fill(usesBox,
          el('p', { class: 'mini-head' }, '이 단계 재료'),
          ...rows.filter(Boolean),
          picking
            ? el('div', { class: 'use-picker' },
              free.length
                ? el('div', { class: 'chips' }, free.map((g) =>
                  el('button', { type: 'button', class: 'chip', 'data-ingredient': g.id, onclick: () => use(g) }, nameText(g))))
                : el('p', { class: 'hint' }, '위 "재료"에 적은 재료가 여기에 나옵니다. 새 재료를 바로 추가해도 됩니다.'),
              el('div', { class: 'row use-new' }, newName, button('새 재료 추가', 'small', addNew)),
              button('고르기 끝내기', 'small text', () => { picking = false; drawUses(); }))
            : button('+ 재료 고르기', 'small', () => { picking = true; drawUses(); }));
        if (focusLast) {
          const inputs = usesBox.querySelectorAll('.use-row .qty-input');
          if (inputs.length) inputs[inputs.length - 1].focus();
        }
      }
      drawUses();

      const node = el('li', { class: 'step-card' },
        el('div', { class: 'step-head' },
          el('div', { class: 'step-name' }, number, titleInput),
          el('div', { class: 'row' }, up, down, remove)),
        picker.node,
        usesBox,
        text,
        videos.node,
        linkEditor(step.links, '이 단계'));
      // 영상 파일을 끌어다 놓으면 영상 칸으로, 사진은 사진 칸으로 보낸다.
      dropArea(node, (files) => {
        const clips = files.filter(Video.isVideo);
        const shots = files.filter((f) => !Video.isVideo(f));
        if (clips.length) videos.take(clips);
        if (shots.length) picker.take(shots);
      });
      const setNumber = (i, total) => {
        number.textContent = `${i + 1}단계`;
        titleInput.setAttribute('aria-label', `${i + 1}단계 소제목`);
        text.setAttribute('aria-label', `${i + 1}단계 설명`);
        up.disabled = i === 0;
        down.disabled = i === total - 1;
      };
      return { node, text, picker, setNumber, drawUses };
    }
    function drawSteps() {
      const cards = form.steps.map((step) => {
        if (!stepCards.has(step)) stepCards.set(step, makeStepCard(step));
        return stepCards.get(step);
      });
      cards.forEach((c, i) => c.setNumber(i, cards.length));
      // 자리가 바뀐 카드만 옮긴다. 전부 다시 넣으면 글을 쓰던 칸에서 커서가 빠진다.
      const nodes = cards.map((c) => c.node);
      [...stepBox.children].forEach((n) => { if (!nodes.includes(n)) n.remove(); });
      nodes.forEach((n, i) => { if (stepBox.children[i] !== n) stepBox.insertBefore(n, stepBox.children[i] || null); });
    }
    function addStep() {
      const step = newStep();
      form.steps.push(step);
      drawSteps();
      stepCards.get(step).node.querySelector('.step-title-input').focus();
    }

    const nameInput = el('input', { type: 'text', value: form.name, maxlength: 60, oninput: bind(form, 'name') });
    const numberField = (key, label, unit) => el('label', { class: 'field' }, label,
      el('span', { class: 'unit' },
        el('input', { type: 'number', min: 1, max: 9999, step: 1, value: form[key], oninput: bind(form, key) }),
        unit));
    const difficulty = el('select', { onchange: bind(form, 'difficulty') },
      el('option', { value: '' }, '선택 안 함'),
      DIFFICULTIES.map((d) => el('option', { value: d }, d)));
    difficulty.value = form.difficulty;

    async function save(e) {
      e.preventDefault();
      if (saving || photoJobs > 0) return;
      if (!form.name.trim()) {
        toast('요리 이름을 입력해 주세요.', true);
        nameInput.focus();
        return;
      }
      const badQty = [...node.querySelectorAll('.qty-input')].find((x) => !x.disabled && x.value.trim() && Units.parseQty(x.value) == null);
      if (badQty) {
        toast('양은 숫자로 적어 주세요. 예: 2, 1.5, 1/2', true);
        badQty.focus();
        return;
      }
      const nameless = ings().find((g) => !g.name.trim() && (g.qty.trim() || usedIn(g).length));
      if (nameless) {
        toast('재료 이름을 적어 주세요.', true);
        ingredientRows.get(nameless).focus();
        return;
      }

      // 참고 링크 주소 확인
      const recipeLinks = cleanLinks(form.links, recipeLinkBox);
      const stepLinks = form.steps.map((s) => cleanLinks(s.links, stepCards.get(s).node.querySelector('.link-edit')));
      const badLink = [recipeLinks, ...stepLinks].find((x) => x.bad);
      if (badLink) {
        toast('링크 주소를 확인해 주세요. 예: https://youtu.be/...', true);
        badLink.bad.focus();
        return;
      }

      const draft = asRecipe();
      const ingredients = [];
      let group = '';
      for (const g of form.ingredients) {
        if (g.heading) { group = g.name.trim(); continue; }
        if (!g.name.trim()) continue;
        const t = Model.total(draft, { id: g.id, qty: null, unit: '' });
        // 단계 합계로 정해진 재료는 그 합을 같이 저장해 둔다.
        const own = t.auto && t.parts.length === 1 ? t.parts[0] : { qty: Units.parseQty(g.qty), unit: g.unit.trim() };
        ingredients.push({ id: g.id, name: g.name.trim(), qty: Units.NO_QTY.includes(own.unit) ? null : own.qty, unit: own.unit, group });
      }
      const kept = new Set(ingredients.map((g) => g.id));
      const steps = form.steps
        .map((s, i) => ({
          title: s.title.trim(),
          text: s.text.trim(),
          photoIds: s.photos.map((p) => p.id),
          uses: s.uses.filter((u) => kept.has(u.ingredientId)).map((u) => ({
            ingredientId: u.ingredientId,
            qty: Units.NO_QTY.includes(u.unit) ? null : Units.parseQty(u.qty),
            unit: u.unit.trim(),
          })),
          links: stepLinks[i].links,
          videos: s.videos.map((v) => ({ id: v.id, phrase: v.phrase.trim() })),
        }))
        .filter((s) => s.title || s.text || s.photoIds.length || s.uses.length || s.links.length || s.videos.length);
      const newPhotos = [form.cover.photo, ...form.steps.flatMap((s) => [...s.photos, ...s.videos])].filter((p) => p && p.blob);
      saving = true;
      refreshSave();
      try {
        const saved = await Store.saveRecipe({
          ...recipe,
          name: form.name.trim(),
          summary: form.summary.trim(),
          links: recipeLinks.links,
          cuisineId: form.cuisineId,
          styleIds: form.styleIds,
          minutes: Number(form.minutes) || null,
          servings: Number(form.servings) || null,
          difficulty: form.difficulty,
          ingredients,
          steps,
          memo: form.memo.trim(),
          myStars: form.myStars || null,
          coverPhotoId: form.cover.photo ? form.cover.photo.id : null,
        }, newPhotos);
        toast('조리법을 저장했습니다.');
        refreshShared(saved);
        go(`#/recipe/${saved.id}`);
      } catch (err) {
        saving = false;
        refreshSave();
        showError(err);
      }
    }

    const summaryInput = el('input', { type: 'text', value: form.summary, maxlength: 80, placeholder: '예: 부드러운 닭다리살 간장구이', oninput: bind(form, 'summary') });
    const recipeLinkBox = linkEditor(form.links, '요리 전체');
    const formGuide = measureGuide();

    drawIngredients();
    drawSteps();

    const node = el('form', {
      class: 'form', onsubmit: save,
      // 입력 칸에서 Enter를 눌러 덜 쓴 조리법이 저장되는 것을 막는다.
      onkeydown: (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); },
    },
      el('h1', {}, recipe ? '조리법 수정' : '조리법 등록'),
      el('label', { class: 'field' }, '요리 이름', nameInput),
      el('label', { class: 'field' }, '한 줄 소개', el('small', { class: 'optional' }, ' (선택)'), summaryInput),
      el('div', { class: 'field cover-field' }, '대표 사진', coverPicker.node),
      cuisinePicker,
      stylePicker,
      el('div', { class: 'three' },
        numberField('minutes', '조리 시간', '분'),
        numberField('servings', '양', '인분'),
        el('label', { class: 'field' }, '난이도', difficulty)),
      el('section', {},
        el('h2', {}, '참고 영상·링크', el('small', { class: 'optional' }, ' (선택)')),
        el('p', { class: 'hint' }, '요리 전체에 참고할 유튜브 영상이나 글 주소를 붙여 두세요. 단계마다 넣는 칸은 각 단계 아래에 있습니다.'),
        recipeLinkBox),
      el('section', {},
        el('h2', {}, '재료', formGuide.open),
        formGuide.dialog,
        el('p', { class: 'hint' }, '재료 이름을 쓰면 자주 쓰는 단위를 골라 둡니다. 목록에 없는 단위는 "직접 입력…"을 고르세요. 단계에서 양을 적은 재료는 단계 양을 더해 전체 양이 자동으로 계산됩니다.'),
        ingredientBox,
        el('div', { class: 'row' },
          button('재료 추가', '', () => addIngredient(form.ingredients.length)),
          button('묶음 추가 (예: 양념)', '', addGroup))),
      el('section', {},
        el('h2', {}, '요리 방법'),
        el('p', { class: 'hint' }, '단계마다 소제목, 사진(여러 장), 그 단계에 쓰는 재료, 설명, 영상, 참고 링크를 적을 수 있습니다.'),
        stepBox,
        button('다음 단계 추가', '', addStep),
        el('p', { class: 'touch-hint' }, '사진 칸을 누르면 사진 보관함에서 여러 장을 한 번에 고르거나 바로 찍을 수 있습니다.')),
      el('section', { class: 'form-stars' },
        el('h2', {}, '내 별점'),
        el('p', { class: 'hint' }, '이 요리를 몇 점 주고 싶은지 골라 두세요. 나만 보고, 공유할 때 "내 별점 공개"를 고르면 작성자 별점으로 보입니다. 같은 별을 다시 누르면 지웁니다.'),
        formStars.node),
      el('section', {},
        el('label', { class: 'field' }, '메모',
          el('textarea', { rows: 3, value: form.memo, oninput: bind(form, 'memo') }))),
      el('div', { class: 'row actions sticky' },
        saveBtn,
        el('a', { class: 'btn', href: recipe ? `#/recipe/${recipe.id}` : '#/recipes' }, '취소')));

    return { node, guard: () => dirty, paste: (files) => pasteTarget.take(files) };
  }

  // ---------- 백업과 복원 ----------

  const daysSince = (time) => Math.floor((Date.now() - Date.parse(time)) / 86400000);

  function timeText(iso) {
    const d = new Date(iso);
    const date = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
    return `${date} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  // ---------- 내 정보 ----------

  // 선으로 그린 작은 그림. 고정된 글자만 넣으므로 안전하다.
  const lineIcon = (paths) => {
    const span = el('span', { class: 'me-icon', 'aria-hidden': 'true' });
    span.innerHTML = `<svg viewBox="0 0 24 24">${paths}</svg>`;
    return span;
  };
  const ME_ICONS = {
    records: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M7.5 14h3M13.5 14h3M7.5 17.5h3"/>',
    backup: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
    lists: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M17.5 14v7M14 17.5h7"/>',
    guide: '<path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H19v15H5.5A1.5 1.5 0 0 0 4 19.5z"/><path d="M4 19.5A1.5 1.5 0 0 0 5.5 21H19v-3M8 7.5h7M8 11h5"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01"/>',
    sync: '<path d="M20 12a8 8 0 0 1-14 5.3M4 12a8 8 0 0 1 14-5.3"/><path d="M18 3v4h-4M6 21v-4h4"/>',
    share: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM18 18h3v3h-3zM14 20h1M20 14h1"/>',
    block: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
    hide: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 20L20 4"/>',
    report: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  };

  // 서버 사용량: 운영자와 앱 주인 계정에서만 보인다(서버가 다른 사람에게는 주지 않는다).
  // 무료 한도: 데이터베이스 500MB, 사진 저장 1GB. 70%를 넘으면 주황색으로 알린다.
  const USAGE_LIMITS = { db: 500 * 1024 * 1024, storage: 1024 * 1024 * 1024 };
  function usageCard() {
    const box = el('section', { class: 'usage-card', hidden: true, 'aria-label': '서버 사용량' });
    (async () => {
      let u = null;
      try { u = await Share.serverUsage(); } catch (err) { u = null; }
      if (!u) return;
      const MB = 1024 * 1024;
      const size = (b) => (b >= 1024 * MB ? `${(b / 1024 / MB).toFixed(2)}GB` : `${(b / MB).toFixed(1)}MB`);
      const rows = [['데이터베이스 (글·별점·댓글·계정)', u.db_bytes, USAGE_LIMITS.db], ['사진 저장', u.storage_bytes, USAGE_LIMITS.storage]];
      let warn = false;
      const bars = rows.map(([label, used, limit]) => {
        const pct = Math.min(100, Math.round((used / limit) * 100));
        if (pct >= 70) warn = true;
        const fillBar = el('span', {});
        fillBar.style.width = `${Math.max(pct, 1)}%`;
        return el('div', { class: `usage-row${pct >= 70 ? ' warn' : ''}` },
          el('p', { class: 'usage-label' }, el('strong', {}, label), el('span', {}, `${size(used)} / ${size(limit)} (${pct}%)`)),
          el('div', { class: 'usage-bar', role: 'img', 'aria-label': `${label} ${pct}%` }, fillBar));
      });
      fill(box,
        el('h2', {}, '서버 사용량 ', el('small', { class: 'hint' }, '운영자만 보입니다')),
        bars,
        el('p', { class: 'hint' }, `공유 레시피 ${u.recipes}개 · 사진 ${u.photos}장 · 가입 ${u.users}명 · 별점 ${u.ratings}개 · 댓글 ${u.comments}개`),
        warn && el('p', { class: 'usage-warn' }, '무료 한도의 70%를 넘었습니다. 유료(Pro) 전환을 검토해 주세요.'),
        el('p', { class: 'hint' }, `${timeText(u.at)} 기준. 데이터베이스에는 서버 기본 자료(수십 MB)도 들어 있습니다. 한 달 트래픽(무료 5GB)은 Supabase 화면의 조직 설정 → Usage에서 확인하세요.`));
      box.hidden = false;
    })();
    return box;
  }

  // 앱 색깔 고르기. 누르면 바로 바뀌고 이 기기에 기억된다
  function themePicker() {
    const buttons = Theme.LIST.map(([key, name, color]) => {
      const b = el('button', { type: 'button', class: 'theme-choice', 'aria-pressed': String(Theme.get() === key), onclick: () => {
        Theme.set(key);
        buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        toast(`앱 색깔을 ${name}(으)로 바꿨습니다.`);
      } }, el('span', { class: 'theme-swatch', style: `background: ${color}`, 'aria-hidden': 'true' }), name);
      return b;
    });
    return el('section', { class: 'theme-pick' },
      el('h2', {}, '앱 색깔'),
      el('p', { class: 'hint' }, '버튼과 강조 글씨 색이 바뀝니다. 이 기기에만 기억됩니다.'),
      el('div', { class: 'theme-choices', role: 'group', 'aria-label': '앱 색깔' }, ...buttons));
  }

  async function mePage() {
    const [count, last, syncText] = await Promise.all([Store.counts(), Store.getMeta('lastBackup'), syncSummary()]);
    const item = (key, title, desc, props) => el(props.href ? 'a' : 'button', { class: 'me-item', ...(props.href ? {} : { type: 'button' }), ...props },
      lineIcon(ME_ICONS[key]),
      el('span', { class: 'me-text' }, el('strong', {}, title), el('small', {}, desc)),
      el('span', { class: 'me-arrow', 'aria-hidden': 'true' }, '›'));
    // 신고 관리: 운영자와 앱 주인 계정에서만 보인다
    const modItem = item('report', '신고 관리', '신고된 레시피·댓글 확인하기 (운영자만)', { href: '#/reports', hidden: true });
    Share.isModerator().then((ok) => { modItem.hidden = !ok; }).catch(() => {});
    return el('div', { class: 'me' },
      el('h1', {}, '내 정보'),
      el('p', { class: 'hint' }, `조리법 ${count.recipes}개 · 먹은 기록 ${count.meals}개`),
      el('nav', { class: 'me-menu', 'aria-label': '내 정보 메뉴' },
        item('guide', '도움말', '기능을 실제 화면으로 둘러보기, 예시 레시피 다시 넣기', { href: '#/help' }),
        item('sync', '계정과 저장 위치', syncText, { href: '#/account' }),
        item('records', '내 요리 기록', '먹은 요리를 달력으로 보기 (월·주·일)', { href: '#/records' }),
        item('lists', '요리 종류·맛 스타일 편집', '뽑기 화면의 그림을 내 사진으로 바꾸기, 이름 바꾸기', { href: '#/lists' }),
        item('backup', '백업과 복원', last ? `마지막 백업 ${timeText(last)}` : '아직 백업한 적이 없습니다', { href: '#/backup' }),
        item('share', '앱 설치·다른 사람에게 알리기', installEnv().standalone ? '설치되어 있습니다 · QR 코드와 주소 보내기' : '홈 화면에 설치하기, QR 코드로 알리기', { href: '#/share' }),
        item('block', '차단한 사용자', '모두의 레시피에서 차단한 사람 보기, 풀기', { href: '#/blocked' }),
        item('hide', '숨긴 레시피', '모두의 레시피에서 숨긴 레시피 다시 보이기', { href: '#/hidden-recipes' }),
        modItem,
        item('help', '문제 알리기', `오류 기록 ${ErrorLog.errorCount()}건`, { onclick: () => openErrorLog() })),
      themePicker(),
      usageCard(),
      el('div', { class: 'update-row' },
        el('div', { class: 'update-text' }, el('strong', {}, '앱 버전'), el('span', {}, APP_VERSION)),
        button('🔄 새 버전 확인', 'small update-check', async (e) => {
          const b = e.currentTarget;
          b.disabled = true;
          const r = await checkUpdateNow();
          b.disabled = false;
          if (r === 'new') toast('새 버전이 있습니다. 위에 뜬 [새로고침]을 눌러 주세요.');
          else if (r === 'latest') toast('지금이 최신 버전입니다.');
          else if (r === 'offline') toast('인터넷에 연결되지 않아 확인하지 못했습니다.', true);
          else toast('이 방식으로 연 앱에서는 확인할 수 없습니다.', true);
        })),
      el('p', { class: 'hint me-version' }, el('a', { href: '#/terms' }, '이용약관'), ' · ', el('a', { href: '#/privacy' }, '개인정보 처리방침')));
  }

  // ---------- 앱 설치와 다른 사람에게 알리기 ----------

  const APP_URL = 'https://myrecipebook.kr/';
  let installPrompt = null; // 크롬·엣지가 주는 설치 창(안드로이드, PC)
  window.addEventListener('beforeinstallprompt', (e) => { installPrompt = e; });
  window.addEventListener('appinstalled', () => { installPrompt = null; });

  // 지금 어디에서 열었는지
  function installEnv() {
    const ua = navigator.userAgent || '';
    const standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
    const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const kakao = /KAKAOTALK/i.test(ua);
    const inApp = kakao || /NAVER\(inapp|Instagram|FBAN|FBAV|Line\/|DaumApps/i.test(ua);
    const android = /Android/i.test(ua);
    return { standalone, ios, kakao, inApp, android, mobile: ios || android };
  }

  // QR 코드를 그림(SVG)으로 만든다. 글자를 넣지 않고 칸만 그린다.
  function qrSvg(text) {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const pad = 4;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${n + pad * 2} ${n + pad * 2}`);
    svg.setAttribute('class', 'qr');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `앱 주소 QR 코드: ${text}`);
    svg.setAttribute('shape-rendering', 'crispEdges');
    const bg = document.createElementNS(ns, 'rect');
    bg.setAttribute('width', n + pad * 2); bg.setAttribute('height', n + pad * 2); bg.setAttribute('fill', '#fff');
    svg.append(bg);
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + pad} ${r + pad}h1v1h-1z`;
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d); path.setAttribute('fill', '#1b1f1c');
    svg.append(path);
    svg.dataset.modules = String(n);
    return svg;
  }

  const SHARE_ICON = '<path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5v10h14V11h-1"/>';

  function sharePage() {
    const env = installEnv();
    const icon = (paths) => { const s = el('span', { class: 'inline-icon', 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 24 24">${paths}</svg>`; return s; };

    // 1. 설치
    let install;
    if (env.standalone) {
      install = el('p', { class: 'install-done' }, '✓ 이 기기에는 앱으로 설치되어 있습니다. 홈 화면의 "나의 레시피"로 여세요.');
    } else if (env.inApp) {
      install = el('div', {},
        el('div', { class: 'notice', role: 'note' },
          el('p', {}, '카카오톡 같은 앱 안에서 열면 설치할 수 없습니다. 사파리(아이폰)나 크롬(갤럭시)으로 열어 주세요.')),
        env.kakao && el('div', { class: 'actions' },
          el('a', { class: 'btn primary', href: `kakaotalk://web/openExternal?url=${encodeURIComponent(APP_URL)}` }, '기본 브라우저로 열기')),
        el('p', { class: 'hint' }, env.ios
          ? '버튼이 안 되면 화면 아래 오른쪽의 공유(또는 ⋯) 버튼을 누르고 "Safari로 열기"를 고르세요.'
          : '버튼이 안 되면 화면 위 오른쪽의 ⋮ 버튼을 누르고 "다른 브라우저로 열기"를 고르세요.'));
    } else if (installPrompt) {
      const btn = button('앱 설치하기', 'primary', async () => {
        const p = installPrompt;
        if (!p) return;
        try {
          await p.prompt();
          const choice = await p.userChoice;
          if (choice && choice.outcome === 'accepted') { installPrompt = null; toast('설치했습니다. 홈 화면에서 "나의 레시피"를 찾아 여세요.'); route(); }
        } catch (err) { showError(err); }
      });
      install = el('div', {},
        el('p', {}, '버튼을 누르고 "설치"를 고르면 홈 화면(바탕 화면)에 앱이 생깁니다.'),
        el('div', { class: 'actions' }, btn));
    } else if (env.ios) {
      install = el('ol', { class: 'install-steps' },
        el('li', {}, '화면 아래(아이패드는 위)의 공유 버튼 ', icon(SHARE_ICON), '을 누릅니다.'),
        el('li', {}, '목록을 위로 올려 ', el('strong', {}, '홈 화면에 추가'), '를 누릅니다.'),
        el('li', {}, '오른쪽 위의 ', el('strong', {}, '추가'), '를 누르면 홈 화면에 "나의 레시피"가 생깁니다.'));
    } else if (env.android) {
      install = el('ol', { class: 'install-steps' },
        el('li', {}, '크롬 오른쪽 위의 ⋮ 버튼을 누릅니다.'),
        el('li', {}, el('strong', {}, '앱 설치'), ' 또는 ', el('strong', {}, '홈 화면에 추가'), '를 누릅니다.'));
    } else {
      install = el('ol', { class: 'install-steps' },
        el('li', {}, '크롬이나 엣지 주소창 오른쪽의 설치 아이콘을 누르거나, 메뉴(⋮ 또는 ⋯)를 엽니다.'),
        el('li', {}, el('strong', {}, '앱 설치'), ' 또는 ', el('strong', {}, '이 사이트를 앱으로 설치'), '를 누릅니다.'));
    }

    // 2. 알리기
    // 카카오톡 등으로 보낼 글: 앱 소개와 아이폰·갤럭시 설치 방법
    const shareText = [
      '조리법을 사진과 함께 기록하고, 오늘 뭐 먹을지 골라 주는 앱이에요.',
      '',
      '[아이폰 설치]',
      '1. 링크를 누른 뒤 오른쪽 아래 버튼(⋯ 또는 공유)에서 "Safari로 열기"',
      '2. 사파리 아래쪽 공유 버튼(네모에 위 화살표)을 누르고 "홈 화면에 추가"',
      '',
      '[갤럭시 설치]',
      '1. 링크를 누른 뒤 오른쪽 위 ⋮ 에서 "다른 브라우저로 열기"(크롬)',
      '2. 크롬 오른쪽 위 ⋮ 에서 "앱 설치" 또는 "홈 화면에 추가"',
    ].join('\n');
    const copyBtn = button('주소와 설치 방법 복사', '', async () => {
      try {
        await navigator.clipboard.writeText(`${shareText}\n\n${APP_URL}`);
        toast('앱 주소와 설치 방법을 복사했습니다. 카카오톡 같은 곳에 붙여 넣어 보내세요.');
      } catch (err) {
        const box = el('input', { type: 'text', value: APP_URL, readonly: true, 'aria-label': '앱 주소' });
        copyBtn.replaceWith(box);
        box.select();
        toast('주소를 길게 눌러 복사해 주세요.');
      }
    });
    const shareBtn = navigator.share && button('공유하기', 'primary', async () => {
      try {
        await navigator.share({ title: '나의 레시피', text: shareText, url: APP_URL });
      } catch (err) {
        if (err && err.name === 'AbortError') return; // 고르지 않고 닫음
        showError(err);
      }
    });

    return el('div', { class: 'share-page' },
      el('a', { class: 'back', href: '#/me' }, '← 내 정보'),
      el('h1', {}, '앱 설치·다른 사람에게 알리기'),
      el('section', { class: 'panel' },
        el('h2', {}, '이 기기에 설치하기'),
        install),
      el('section', { class: 'panel share-box' },
        el('h2', {}, '다른 사람에게 알리기'),
        el('p', { class: 'hint' }, '휴대폰 카메라로 QR 코드를 찍으면 앱이 열립니다.'),
        qrSvg(APP_URL),
        el('p', { class: 'share-url' }, APP_URL),
        el('div', { class: 'actions' }, shareBtn, copyBtn),
        el('p', { class: 'hint' }, '공유하기와 복사에는 아이폰·갤럭시 설치 방법이 함께 들어갑니다. 받은 사람의 조리법은 그 사람 기기(또는 그 사람의 구글 드라이브)에만 저장됩니다.')));
  }

  // ---------- 로그인과 동기화 ----------

  async function syncSummary() {
    const [acc, last, profile] = await Promise.all([Sync.account(), Store.getMeta('syncLast'), Store.getMeta('profile')]);
    const who = profile ? `${profile.nickname}${profile.nickname_public ? '' : '(비공개)'}` : null;
    if (!Sync.isDrive(acc)) {
      if (acc) return `${who || acc.email} · 앱 서버의 임시 복사본을 지워 주세요`;
      if (!who) return '로그인하면 구글 드라이브로 PC·폰·태블릿에서 같은 조리법을 봅니다';
      return `${who} · ${profile.storage === 'gdrive' ? '구글 드라이브 연결 전' : '이 기기에만 저장'}`;
    }
    await Drive.loadToken();
    if (!Drive.hasTokenNow() || Sync.status().phase === 'reconnect') return `${who || acc.email} · 구글 드라이브 다시 연결이 필요합니다`;
    return `${who || acc.email} · 구글 드라이브 · ${last ? `마지막으로 맞춤 ${timeText(last)}` : '아직 맞추지 않음'}`;
  }

  // 약관·처리방침 내용. [제목, [문단…]]. 문단이 함수면 불러서, [앞글, [항목…]]이면 목록으로.
  function legalBody(sections) {
    const para = (p) => {
      if (typeof p === 'function') return el('p', {}, p());
      if (Array.isArray(p)) return el('div', {}, el('p', {}, p[0]), el('ul', {}, p[1].map((x) => el('li', {}, x))));
      return el('p', {}, p);
    };
    return el('div', { class: 'legal-body' }, sections.map(([title, paras]) => el('section', {}, el('h2', {}, title), paras.map(para))));
  }

  function legalPage(kind) {
    const terms = kind === 'terms';
    return el('div', { class: 'legal' },
      el('a', { class: 'back', href: '#/me' }, '← 내 정보'),
      el('h1', {}, terms ? '이용약관' : '개인정보 처리방침'),
      el('p', { class: 'hint' }, `시행일 ${Legal.VERSION} · ${Legal.contact()}`),
      legalBody(terms ? Legal.TERMS : Legal.PRIVACY),
      el('p', { class: 'hint' }, el('a', { href: terms ? '#/privacy' : '#/terms' }, terms ? '개인정보 처리방침 보기' : '이용약관 보기')));
  }

  // 필수 동의 묶음. 내용은 펼쳐 보게 한다(다른 화면으로 가면 입력한 것이 사라지므로).
  function consentBox() {
    const box = (label, body) => {
      const input = el('input', { type: 'checkbox' });
      const row = el('div', { class: 'consent-row' },
        el('label', { class: 'check' }, input, el('span', {}, el('b', {}, '[필수] '), label)),
        body && el('details', { class: 'consent-more' }, el('summary', {}, '내용 보기'), body));
      return { input, row };
    };
    const terms = box('이용약관에 동의합니다', legalBody(Legal.TERMS));
    const privacy = box('개인정보 수집·이용에 동의합니다', el('div', {},
      el('p', { class: 'consent-sum' }, '받는 것: 이메일, 닉네임, 동의 기록 · 쓰는 곳: 계정 관리, 기기 맞추기, 공유 게시판 · 보관: 계정을 삭제할 때까지'),
      legalBody(Legal.PRIVACY)));
    const age = box('만 14세 이상입니다', null);
    const items = [terms.input, privacy.input, age.input];
    const all = el('input', { type: 'checkbox', onchange: () => items.forEach((x) => { x.checked = all.checked; }) });
    items.forEach((x) => x.addEventListener('change', () => { all.checked = items.every((y) => y.checked); }));
    const node = el('fieldset', { class: 'consent' },
      el('legend', {}, '약관 동의'),
      el('label', { class: 'check consent-all' }, all, el('span', {}, '모두 동의합니다')),
      terms.row, privacy.row, age.row);
    return { node, value: () => ({ terms: terms.input.checked, privacy: privacy.input.checked, age14: age.input.checked }) };
  }

  // 공개 여부와 저장 위치 고르기
  function choiceGroup(name, options, current) {
    const inputs = options.map(([value, label, desc]) => {
      const input = el('input', { type: 'radio', name, value });
      if (value === current) input.checked = true;
      return el('label', { class: 'choice' }, input, el('span', {}, el('strong', {}, label), desc && el('small', {}, desc)));
    });
    return { node: el('div', { class: 'choices' }, inputs), value: () => { const c = inputs.map((l) => l.querySelector('input')).find((i) => i.checked); return c ? c.value : null; } };
  }
  const PUBLIC_CHOICES = [
    ['public', '닉네임 공개', '공유 게시판에서 별점·댓글 옆에 닉네임이 보입니다'],
    ['private', '닉네임 비공개', '공유 게시판에서 "비공개"로 보입니다'],
  ];
  const STORAGE_CHOICES = [
    ['device', '이 기기에만 (기본)', '조리법·사진·먹은 기록을 이 기기에만 둡니다. 다른 기기와 맞추지 않습니다.'],
    ['gdrive', '구글 드라이브', '조리법·사진·영상·먹은 기록을 내 구글 드라이브(앱 전용 공간)에 두고, 같은 구글 계정을 연결한 기기끼리 맞춥니다. 앱 서버에는 저장하지 않습니다.'],
  ];
  const storageName = (s) => (s === 'gdrive' ? '구글 드라이브' : '이 기기에만');

  const DRIVE_PHASE = {
    off: '연결되어 있습니다',
    idle: '다 맞췄습니다',
    syncing: '맞추는 중…',
    offline: '인터넷이 연결되지 않았습니다. 연결되면 자동으로 맞춥니다.',
    error: '맞추지 못했습니다',
    login: '다시 로그인해 주세요',
  };

  /*
   * 계정 화면의 "조리법·사진 저장 위치" 칸. 저장 위치 고르기와 구글 드라이브 연결을 한 칸에서 한다. { node, stop }
   * 버튼마다 바로 아래에 무엇을 하는지 적는다(오랜만에 봐도 알 수 있게).
   *   이 기기에만            : [구글 드라이브로 바꾸기]
   *   구글 드라이브, 연결됨  : 계정·상태, [지금 드라이브와 연동하기 / 드라이브 다시 연결], [드라이브 연동 끊기]
   *   구글 드라이브, 이 기기는 아직 연결 안 됨 : [이 기기 연결하기], [이 기기에만 저장하기]
   */
  async function storageSection(profile, acc, mismatch, run, buttons) {
    const connected = Sync.isDrive(acc) && !mismatch;
    const oldTemp = Boolean(acc && !Sync.isDrive(acc) && !mismatch);
    const gdrive = connected || profile.storage === 'gdrive';
    const title = el('h2', {}, '조리법·사진 저장 위치');
    // 버튼과 그 아래 설명 한 쌍
    const choice = (btn, ...desc) => el('div', { class: 'choice-row' }, btn, el('p', { class: 'hint choice-desc' }, ...desc));
    const otherDevice = mismatch ? el('p', { class: 'hint' }, '이 기기에는 다른 계정으로 연결했던 기록이 있습니다. 연결하면 지금 계정으로 바뀝니다.') : null;

    // 예전 앱 서버 임시 동기화가 남은 기기: 그 복사본을 먼저 지운 뒤에 바꾼다.
    if (oldTemp) {
      return {
        node: el('section', { class: 'panel storage' }, title,
          el('p', {}, '지금: ', el('strong', {}, storageName(profile.storage))),
          el('p', { class: 'hint' }, '아래 "앱 서버의 임시 복사본"을 먼저 지우면 여기서 구글 드라이브를 연결할 수 있습니다.')),
        stop: null,
      };
    }
    Drive.preload().catch(() => {}); // 버튼을 누르는 순간 구글 창이 열리도록 미리 불러 둔다
    await Drive.loadToken();

    // 구글 드라이브로 바꾸기 / 이 기기 연결하기: 누른 순간에 구글 창을 열어야 브라우저가 막지 않는다.
    const connectBtn = (label) => {
      const b = button(label, 'primary', () => {
        const p = Drive.connect();
        run(async () => {
          await p;
          if (profile.storage !== 'gdrive') await Sync.saveProfile({ storage: 'gdrive' });
          await Sync.enableDrive();
          toast('구글 드라이브에 연결하고 조리법을 맞췄습니다.');
          route();
        });
      });
      buttons.push(b);
      return b;
    };
    const deviceBtn = (label) => {
      const b = button(label, '', () => run(async () => {
        if (connected) {
          if (!(await askYesNo('구글 드라이브 연동을 끊고 "이 기기에만" 저장할까요?\n이 기기의 조리법은 그대로 남습니다.'))) return;
          const wipe = await askYesNo('구글 드라이브에 저장된 이 앱의 데이터(조리법 글, 사진, 영상, 먹은 기록)도 지울까요?\n\n예: 지웁니다. 같은 드라이브를 쓰는 다른 기기도 더 이상 맞추지 않습니다.\n아니오: 드라이브에 남겨 둡니다. 나중에 다시 연동하면 합쳐집니다.', { danger: true });
          const p = wipe && !Drive.hasTokenNow() ? Drive.connect({ hint: acc.googleEmail }) : null; // 누른 순간에 열어야 막히지 않는다
          if (p) await p;
          if (wipe) {
            const n = await Sync.wipeDrive();
            toast(`구글 드라이브에서 이 앱의 파일 ${n}개를 지웠습니다.`);
          } else {
            await Sync.disconnectDrive();
          }
        } else if (!(await askYesNo('"이 기기에만" 저장할까요? 이 기기의 조리법은 그대로 남습니다.'))) {
          return;
        }
        // 모두의 레시피에 공유한 것이 있으면 지울지 묻는다.
        const sharedCount = (await Share.mine({ fresh: true }).catch(() => new Map())).size;
        if (sharedCount && await askYesNo(`기존 공유된 기록을 지우겠습니까?\n\n예: 모두의 레시피에 공유한 조리법 ${sharedCount}개(사진 포함)를 서버에서 모두 지웁니다.\n아니오: 공유한 조리법은 모두의 레시피에 그대로 둡니다.`, { danger: true })) {
          const n = await Share.removeAll();
          toast(`모두의 레시피에서 공유한 조리법 ${n}개를 지웠습니다.`);
        }
        await Sync.saveProfile({ storage: 'device' });
        toast('저장 위치를 "이 기기에만"으로 바꿨습니다.');
        route();
      }));
      buttons.push(b);
      return b;
    };

    if (!gdrive) {
      return {
        node: el('section', { class: 'panel storage' }, title,
          el('p', {}, '지금: ', el('strong', {}, '이 기기에만')),
          el('p', { class: 'hint' }, '조리법, 사진, 영상, 먹은 기록이 이 기기에만 있습니다. 다른 기기와 맞추지 않습니다.'),
          choice(connectBtn('구글 드라이브로 바꾸기'),
            '내 구글 드라이브(앱 전용 공간)에 조리법, 사진, 영상, 먹은 기록을 올리고, 같은 구글 계정을 연결한 다른 기기와 자동으로 맞춥니다. 이 앱은 드라이브의 다른 파일을 볼 수 없고, 앱 서버에는 저장하지 않습니다.'),
          el('p', { class: 'hint' }, '처음 바꾸기 전에 "백업과 복원"에서 백업 파일을 저장해 두면 더 안전합니다.'),
          otherDevice),
        stop: null,
      };
    }

    if (!connected) {
      return {
        node: el('section', { class: 'panel storage' }, title,
          el('p', {}, '지금: ', el('strong', {}, '구글 드라이브'), ' (이 기기는 아직 연결하지 않았습니다)'),
          choice(connectBtn('이 기기 연결하기'),
            '이 기기의 조리법, 사진, 영상, 먹은 기록을 내 구글 드라이브(앱 전용 공간)와 합치고, 앞으로 자동으로 맞춥니다.'),
          choice(deviceBtn('이 기기에만 저장하기'),
            '구글 드라이브를 쓰지 않고 이 기기에만 저장합니다.'),
          otherDevice),
        stop: null,
      };
    }

    const state = el('p', { class: 'sync-state', role: 'status' });
    const syncBtn = button('지금 드라이브와 연동하기', 'primary', () => {
      const p = Drive.hasTokenNow() ? null : Drive.connect({ hint: acc.googleEmail });
      run(async () => {
        if (p) { await p; await Sync.reconnected(); } else await Sync.syncNow();
        toast('구글 드라이브와 다 맞췄습니다.');
      });
    });
    buttons.push(syncBtn);
    const syncDesc = el('span');
    const show = async (st) => {
      const last = await Store.getMeta('syncLast');
      const reconnect = st.phase === 'reconnect' || (st.phase !== 'syncing' && !Drive.hasTokenNow());
      state.textContent = reconnect
        ? '구글 연결 시간이 끝났습니다(1시간마다 끝납니다). "드라이브 다시 연결"을 누르면 다시 맞춥니다.'
        : `${DRIVE_PHASE[st.phase] || ''}${st.message && st.phase === 'error' ? ` (${st.message})` : ''}`;
      if (last) state.append(el('br'), `마지막으로 맞춤: ${timeText(last)}`);
      syncBtn.textContent = reconnect ? '드라이브 다시 연결' : '지금 드라이브와 연동하기';
      syncDesc.textContent = reconnect
        ? '구글 연결은 1시간이 지나면 끝납니다. 누르면 구글에 다시 연결하고, 그동안 고친 것을 올리고 받아 옵니다.'
        : '이 기기에서 고친 것을 드라이브에 올리고, 다른 기기에서 고친 것을 받아 옵니다. 평소에는 저절로 하니(고친 뒤 몇 초 뒤, 앱을 열 때, 3분마다) 바로 맞추고 싶을 때만 누르세요.';
    };
    await show(Sync.status());
    const stop = Sync.onStatus((st) => { show(st).catch(() => {}); });
    return {
      node: el('section', { class: 'panel storage' }, title,
        el('p', {}, '지금: ', el('strong', {}, '구글 드라이브'), acc.googleEmail ? ` (${acc.googleEmail})` : ''),
        state,
        choice(syncBtn, syncDesc),
        choice(deviceBtn('드라이브 연동 끊기'),
          '이 기기를 구글 드라이브에서 떼어 내고 "이 기기에만" 저장합니다. 이 기기의 조리법은 그대로 남고, 드라이브의 데이터도 지울지 한 번 더 묻습니다. 연동을 끊으면 영상과 사진은 이 기기에만 있게 됩니다.')),
      stop,
    };
  }

  async function accountPage() {
    const [{ acc, user, mismatch }, count, lastBackup, lastSync] = await Promise.all([
      Sync.activeAccount(), Store.counts(), Store.getMeta('lastBackup'), Store.getMeta('syncLast'),
    ]);
    const intro = el('p', { class: 'hint' }, '계정을 만들면 모두의 레시피에 공유하고 별점·댓글을 남길 수 있으며, 원하면 여러 기기에서 같은 조리법을 볼 수 있습니다. 로그인하지 않아도 이 기기에서는 모든 기능을 쓸 수 있습니다.');
    const page = (...children) => el('div', { class: 'account' }, el('a', { class: 'back', href: '#/me' }, '← 내 정보'), el('h1', {}, '계정과 저장 위치'), intro, ...children);
    const legalLinks = el('p', { class: 'hint legal-links' }, el('a', { href: '#/terms' }, '이용약관'), ' · ', el('a', { href: '#/privacy' }, '개인정보 처리방침'));

    // 한 번에 하나만 처리하고, 하는 동안 버튼을 막는다.
    const runner = () => {
      let busy = false;
      const buttons = [];
      const run = async (action) => {
        if (busy) return;
        busy = true;
        buttons.forEach((b) => { b.disabled = true; });
        try {
          await action();
        } catch (err) {
          showError(err instanceof UserError ? err : Sync.friendly(err));
        } finally {
          busy = false;
          buttons.forEach((b) => { b.disabled = false; });
        }
      };
      return { run, buttons };
    };

    // 1. 로그인 전: 로그인 / 가입
    if (!user) {
      const { run, buttons } = runner();
      const email = el('input', { type: 'email', autocomplete: 'username', inputmode: 'email', placeholder: 'name@example.com', value: acc ? acc.email : '' });
      const password = el('input', { type: 'password', autocomplete: 'current-password', placeholder: '6자 이상' });
      const message = el('div', { class: 'account-message', role: 'status' });
      const consent = consentBox();
      consent.node.hidden = true;
      const login = () => run(async () => {
        await Sync.signIn(email.value, password.value);
        toast('로그인했습니다.');
        route();
      });
      const joinBtn = button('처음이면 가입하기', '', () => run(async () => {
        if (consent.node.hidden) {
          consent.node.hidden = false;
          joinBtn.textContent = '동의하고 가입하기';
          password.setAttribute('autocomplete', 'new-password');
          consent.node.scrollIntoView({ block: 'nearest' });
          return;
        }
        const r = await Sync.signUp(email.value, password.value, consent.value());
        password.value = '';
        if (r.needConfirm) {
          fill(message, el('div', { class: 'notice', role: 'note' },
            el('p', {}, `${email.value.trim()}(으)로 가입 확인 메일을 보냈습니다. 메일의 링크를 누른 뒤, 이 앱으로 돌아와 로그인해 주세요. 메일이 안 보이면 스팸함도 확인해 주세요.`)));
        } else {
          toast('가입하고 로그인했습니다.');
          route();
        }
      }));
      password.addEventListener('keydown', onEnter(login));
      buttons.push(button('로그인', 'primary', login), joinBtn);
      return page(
        acc && el('div', { class: 'notice', role: 'note' }, el('p', {}, `${acc.email} 계정의 로그인이 풀렸습니다. 다시 로그인하면 이어서 맞춥니다.`)),
        el('section', { class: 'panel account-form' },
          el('label', { class: 'field' }, '이메일', email),
          el('label', { class: 'field' }, '비밀번호', password),
          consent.node,
          el('div', { class: 'actions' }, buttons),
          message),
        el('p', { class: 'hint' }, '가입하면 확인 메일이 한 번 갑니다. 만 14세 이상만 가입할 수 있습니다.'),
        legalLinks);
    }

    let profile;
    try {
      profile = await Sync.getProfile();
    } catch (err) {
      return page(el('div', { class: 'notice', role: 'note' }, el('p', {}, `계정 정보를 불러오지 못했습니다. ${err.message || ''}`), button('다시 시도', 'small primary', route)));
    }

    const logoutBtn = button('로그아웃', '', async () => {
      if (!(await askYesNo('로그아웃할까요? 이 기기의 조리법은 그대로 남고, 동기화만 멈춥니다.'))) return;
      try {
        await Sync.signOut();
        Share.forget();
        toast('로그아웃했습니다.');
        route();
      } catch (err) { showError(err); }
    });

    // 2. 가입 마무리: 닉네임, 공개 여부, 저장 위치 (가입할 때 동의하지 않은 예전 계정은 동의도)
    if (!profile) {
      const { run, buttons } = runner();
      const meta = await Sync.userMeta();
      const signed = Boolean(meta.terms_version && meta.agreed_terms_at);
      const consent = signed ? null : consentBox();
      const nick = el('input', { type: 'text', maxlength: '20', autocomplete: 'nickname', placeholder: '2~20자' });
      const nickMsg = el('p', { class: 'hint', role: 'status' });
      const vis = choiceGroup('nick-public', PUBLIC_CHOICES, 'public');
      const place = choiceGroup('storage', STORAGE_CHOICES, 'device');
      const checkBtn = button('쓸 수 있는지 확인', 'small', () => run(async () => {
        nickMsg.textContent = (await Sync.nicknameAvailable(nick.value)) ? `"${Sync.checkNickname(nick.value)}"은(는) 쓸 수 있습니다.` : '이미 다른 사람이 쓰는 닉네임입니다.';
      }));
      const saveBtn = button('가입 마무리', 'primary', () => run(async () => {
        await Sync.saveProfile({ nickname: nick.value, nicknamePublic: vis.value() === 'public', storage: place.value() || 'device', consent: consent ? consent.value() : null });
        toast('가입을 마쳤습니다.');
        route();
      }));
      buttons.push(checkBtn, saveBtn);
      return page(
        el('section', { class: 'panel' },
          el('h2', {}, '가입 마무리'),
          el('p', {}, el('strong', {}, user.email), '(으)로 로그인했습니다. 닉네임과 저장 위치를 정해 주세요.'),
          el('label', { class: 'field' }, '닉네임', nick),
          el('div', { class: 'actions' }, checkBtn), nickMsg,
          el('fieldset', { class: 'field' }, el('legend', {}, '닉네임 공개'), vis.node),
          el('fieldset', { class: 'field' }, el('legend', {}, '조리법·사진 저장 위치'), place.node, el('p', { class: 'hint' }, '나중에 바꿀 수 있습니다.')),
          consent && consent.node,
          el('div', { class: 'actions' }, saveBtn)),
        el('div', { class: 'actions' }, logoutBtn),
        legalLinks);
    }

    // 3. 계정 정보
    const { run, buttons } = runner();
    const nick = el('input', { type: 'text', maxlength: '20', value: profile.nickname, 'aria-label': '새 닉네임' });
    const nickSave = button('닉네임 바꾸기', 'small', () => run(async () => {
      if (Sync.checkNickname(nick.value) === profile.nickname) return;
      await Sync.saveProfile({ nickname: nick.value });
      toast('닉네임을 바꿨습니다.');
      route();
    }));
    const vis = choiceGroup('nick-public', PUBLIC_CHOICES, profile.nickname_public ? 'public' : 'private');
    vis.node.addEventListener('change', () => run(async () => {
      await Sync.saveProfile({ nicknamePublic: vis.value() === 'public' });
      toast(vis.value() === 'public' ? '닉네임을 공개합니다.' : '닉네임을 비공개로 바꿨습니다.');
    }));
    buttons.push(nickSave);

    const deleteBtn = button('계정 삭제', 'danger', async () => {
      if (!(await askYesNo('계정을 삭제하면 서버에 있는 계정, 닉네임, 동의 기록, 모두의 레시피에 공유한 조리법과 사진이 모두 지워지고 되돌릴 수 없습니다. 이 기기의 조리법은 그대로 남습니다.\n\n계속할까요?', { danger: true }))) return;
      const typed = prompt('정말 삭제하려면 "삭제"라고 입력해 주세요.');
      if (typed === null) return;
      if (typed.trim() !== '삭제') { toast('"삭제"라고 입력해야 삭제됩니다.', true); return; }
      deleteBtn.disabled = true;
      try {
        await Share.removeAll(); // 공유한 사진은 계정과 함께 저절로 지워지지 않아서 먼저 지운다
        await Sync.deleteAccount();
        toast('계정을 삭제했습니다. 서버의 내 정보가 모두 지워졌습니다.');
        route();
      } catch (err) {
        deleteBtn.disabled = false;
        showError(err);
      }
    });

    // 저장 위치와 구글 드라이브 연결은 한 칸에서 한다.
    const { node: storagePanel, stop } = await storageSection(profile, acc, mismatch, run, buttons);
    // 예전에 켜 둔 앱 서버 임시 동기화가 남아 있으면 끄고 지우게 한다. 조리법 글·먹은 기록은 앱 서버에 두지 않는다.
    let tempPanel = null;
    if (acc && !Sync.isDrive(acc) && !mismatch) {
      const wipeBtn = button('임시 동기화 끄고 서버에서 지우기', 'primary', () => run(async () => {
        await Sync.stopAndWipe();
        toast('앱 서버의 조리법 복사본을 지웠습니다. 이 기기의 조리법은 그대로 있습니다.');
        route();
      }));
      buttons.push(wipeBtn);
      tempPanel = el('section', { class: 'panel' },
        el('h2', {}, '앱 서버의 임시 복사본'),
        el('p', {}, '이 기기는 앱 서버에서 임시로 조리법을 맞추고 있었습니다. 이제 조리법 글과 먹은 기록은 이 기기나 내 구글 드라이브에만 두므로, 서버의 복사본을 지워 주세요. 지운 뒤에 위 "저장 위치" 칸에서 구글 드라이브를 연결할 수 있습니다.'),
        el('div', { class: 'actions' }, wipeBtn));
    }

    return {
      node: page(
        el('section', { class: 'panel' },
          el('h2', {}, '내 계정'),
          el('p', {}, el('strong', {}, user.email)),
          el('label', { class: 'field' }, '닉네임', el('div', { class: 'inline-field' }, nick, nickSave)),
          el('fieldset', { class: 'field' }, el('legend', {}, '닉네임 공개'), vis.node)),
        storagePanel,
        tempPanel,
        el('div', { class: 'actions' }, logoutBtn, deleteBtn),
        el('p', { class: 'hint' }, '계정 삭제: 서버의 계정, 닉네임, 동의 기록, 공유한 조리법이 모두 지워집니다. 이 기기와 내 구글 드라이브의 조리법은 남습니다.'),
        legalLinks),
      cleanup: stop,
    };
  }

  // ---------- 요리 종류·맛 스타일 편집 ----------

  async function listsPage() {
    const [lists, saved] = await Promise.all([Store.getLists(), Store.getMeta('itemImages')]);
    let images = Art.cleanImages(saved);
    const body = el('div', { class: 'lists-body' });

    async function saveImages(next, message) {
      await Store.setMeta('itemImages', next);
      images = next;
      toast(message);
      draw();
    }

    function row(key, item) {
      const file = el('input', { type: 'file', accept: 'image/*', hidden: true });
      file.addEventListener('change', async () => {
        const f = file.files[0];
        file.value = '';
        if (!f) return;
        try {
          const url = await Photo.square(f);
          await saveImages({ ...images, [item.id]: url }, `"${item.name}" 그림을 바꿨습니다.`);
        } catch (err) { showError(err); }
      });
      const name = el('input', {
        type: 'text', value: item.name, maxlength: 20, 'aria-label': `${item.name} 이름`,
        onkeydown: onEnter(() => name.blur()),
        onchange: async () => {
          try {
            lists[key] = await Store.renameListItem(key, item.id, name.value);
            toast('이름을 바꿨습니다.');
            draw();
          } catch (err) { name.value = item.name; showError(err); }
        },
      });
      const remove = async () => {
        try {
          const used = await Store.countListItemUse(key, item.id);
          const note = used ? `등록한 조리법 ${used}개에서 쓰고 있으며, 그 조리법에서도 빠집니다.` : '쓰고 있는 조리법은 없습니다.';
          if (!(await askYesNo(`"${item.name}" 항목을 목록에서 삭제할까요? ${note}`))) return;
          lists[key] = await Store.deleteListItem(key, item.id);
          if (images[item.id]) {
            const next = { ...images };
            delete next[item.id];
            await Store.setMeta('itemImages', next);
            images = next;
          }
          toast(`"${item.name}" 항목을 삭제했습니다.`);
          draw();
        } catch (err) { showError(err); }
      };
      return el('li', { class: 'lists-row' },
        el('img', { class: 'pic-img', src: Art.itemImage(item, images), alt: '' }),
        el('div', { class: 'lists-main' },
          name,
          el('div', { class: 'row' },
            button('사진 바꾸기', 'small', () => file.click(), { 'aria-label': `${item.name} 사진 바꾸기` }),
            images[item.id] && button('기본 그림으로', 'small', () => {
              const next = { ...images };
              delete next[item.id];
              saveImages(next, `"${item.name}"을(를) 기본 그림으로 되돌렸습니다.`).catch(showError);
            }, { 'aria-label': `${item.name} 기본 그림으로` }),
            button('삭제', 'small danger', remove, { 'aria-label': `${item.name} 삭제` }))),
        file);
    }

    function section(key) {
      const input = el('input', { type: 'text', maxlength: 20, placeholder: `새 ${LIST_LABEL[key]}`, 'aria-label': `새 ${LIST_LABEL[key]}` });
      const add = async () => {
        try {
          const result = await Store.addListItem(key, input.value);
          lists[key] = result.items;
          toast(`"${result.item.name}"을(를) 추가했습니다.`);
          draw();
        } catch (err) { showError(err); }
      };
      input.addEventListener('keydown', onEnter(add));
      return el('section', { class: 'lists-section' },
        el('h2', {}, LIST_LABEL[key]),
        el('ul', { class: 'lists-items' }, lists[key].map((item) => row(key, item))),
        el('div', { class: 'row list-add' }, input, button('추가', 'small', add)));
    }

    function draw() { fill(body, section('cuisines'), section('styles')); }
    draw();
    return el('div', { class: 'lists-page' },
      el('a', { class: 'back', href: '#/me' }, '← 내 정보'),
      el('h1', {}, '요리 종류·맛 스타일 편집'),
      el('p', { class: 'hint' }, '뽑기 화면에 나오는 그림을 내 사진으로 바꿀 수 있습니다. 사진은 가운데를 정사각형으로 잘라 작게 저장하고, 백업 파일에도 함께 들어갑니다.'),
      body);
  }

  // ---------- 내 요리 기록 (달력) ----------

  const RECORD_VIEWS = [['month', '월'], ['week', '주'], ['day', '일']];
  const RECORD_VIEW_KEY = 'my-recipe-book-record-view';
  const recordState = { date: null, view: null, back: false }; // 다른 화면에 다녀와도 보던 날짜를 남긴다
  const RECORD_START_KEY = 'my-recipe-book-record-start';
  const RECORD_STARTS = [['last', '마지막에 본 화면'], ...RECORD_VIEWS];

  async function recordsPage() {
    const [meals, recipes, savedHolidays] = await Promise.all([Store.listMeals(), Store.listRecipes(), Store.getMeta('customHolidays')]);
    const byId = new Map(recipes.map((r) => [r.id, r]));
    if (!recordState.date) recordState.date = today();
    // 공휴일: 앱에 들어 있는 표 + 직접 넣은 날(이 기기에 저장되고 백업에 함께 들어간다)
    let customHolidays = Holidays.clean(savedHolidays);
    const holidayOf = (date) => Holidays.name(date, customHolidays);
    const redDay = (date) => Boolean(holidayOf(date)) || dateOf(date).getDay() === 0;
    // 처음 열 때 보일 화면. 기록 화면에서 조리법을 눌렀다 돌아온 때는 보던 화면을 둔다.
    const start = readView(RECORD_START_KEY, RECORD_STARTS);
    if (!recordState.back && start !== 'last') recordState.view = start;
    if (!recordState.view) recordState.view = readView(RECORD_VIEW_KEY, RECORD_VIEWS);
    recordState.back = false;
    const showView = (v) => { recordState.view = v; saveView(RECORD_VIEW_KEY, v); };

    const thumbs = new Map();
    async function thumbOf(r) {
      if (!thumbs.has(r.id)) {
        const p = r.coverPhotoId ? await Store.getPhoto(r.coverPhotoId) : null;
        thumbs.set(r.id, p ? photoUrl(p.thumb) : null);
      }
      return thumbs.get(r.id);
    }
    const slotRank = (m) => (slotOf(m) ? Store.SLOTS.indexOf(slotOf(m)) : 3);
    const mealsOn = (date) => meals.filter((m) => m.date === date && byId.has(m.recipeId)).sort((a, b) => slotRank(a) - slotRank(b));
    const nameOfMeal = (m) => byId.get(m.recipeId).name;
    const dayLabel = (s) => { const d = dateOf(s); return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEKDAYS[d.getDay()]})`; };

    const title = el('h2', { class: 'rec-title', 'aria-live': 'polite' });
    const body = el('div', { class: 'rec-body' });
    const segs = RECORD_VIEWS.map(([v, label]) => el('button', {
      type: 'button', class: 'seg', onclick: () => { showView(v); draw(); },
    }, label));
    const move = (n) => {
      const v = recordState.view;
      recordState.date = v === 'month' ? addMonths(recordState.date, n) : addDays(recordState.date, v === 'week' ? 7 * n : n);
      draw();
    };
    const openDay = (date) => { recordState.date = date; showView('day'); draw(); };
    const unit = () => ({ month: '달', week: '주', day: '날' }[recordState.view]);
    const prevBtn = button('◀', 'small', () => move(-1));
    const nextBtn = button('▶', 'small', () => move(1));
    const todayBtn = button('오늘', 'small', () => { recordState.date = today(); draw(); });

    function monthView() {
      const d = dateOf(recordState.date);
      const first = dateText(new Date(d.getFullYear(), d.getMonth(), 1, 12));
      const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      title.textContent = `${d.getFullYear()}년 ${d.getMonth() + 1}월`;
      const start = weekStart(first);
      const weeks = Math.ceil((dateOf(first).getDay() + lastDay) / 7);
      let monthCount = 0;
      const cells = [];
      for (let i = 0; i < weeks * 7; i++) {
        const date = addDays(start, i);
        const inMonth = dateOf(date).getMonth() === d.getMonth();
        const list = mealsOn(date);
        if (inMonth) monthCount += list.length;
        const holiday = holidayOf(date);
        const cls = ['day-cell', !inMonth && 'out', date === today() && 'today', list.length && 'has',
          redDay(date) && 'red', dateOf(date).getDay() === 6 && !holiday && 'sat'].filter(Boolean).join(' ');
        cells.push(el('button', {
          type: 'button', class: cls, onclick: () => openDay(date),
          'aria-label': `${dayLabel(date)}${holiday ? ` ${holiday}` : ''}${list.length ? `, ${list.map(nameOfMeal).join(', ')}` : ', 기록 없음'}`,
        },
          el('span', { class: 'day-no' }, String(dateOf(date).getDate())),
          holiday && el('span', { class: 'day-holiday' }, holiday),
          list.slice(0, 3).map((m) => el('span', { class: `day-meal slot-${slotOf(m) || 'none'}${date > today() ? ' planned' : ''}` }, nameOfMeal(m))),
          list.length > 3 && el('span', { class: 'day-more' }, `+${list.length - 3}`)));
      }
      return [
        el('p', { class: 'hint' }, monthCount ? `이번 달 ${monthCount}번 기록했습니다. 날짜를 누르면 그날 기록을 봅니다.` : '이 달에는 기록이 없습니다. 조리법 화면의 [먹을 날 정하기]로 미리 넣을 수도 있습니다.'),
        el('div', { class: 'month-grid' },
          WEEKDAYS.map((w, k) => el('span', { class: `week-head${k === 0 ? ' sun' : k === 6 ? ' sat' : ''}` }, w)),
          cells),
        slotLegend(),
        !Holidays.covers(d.getFullYear()) && el('p', { class: 'hint' },
          `${d.getFullYear()}년 공휴일은 아직 앱에 들어 있지 않습니다. 날짜를 눌러 직접 공휴일로 표시할 수 있습니다.`),
      ];
    }

    const slotLegend = () => el('p', { class: 'slot-legend' },
      Store.SLOTS.map((s) => el('span', { class: `day-meal slot-${s}` }, SLOT_LABEL[s])));

    function weekView() {
      const start = weekStart(recordState.date);
      const end = addDays(start, 6);
      const a = dateOf(start);
      const b = dateOf(end);
      title.textContent = `${a.getMonth() + 1}월 ${a.getDate()}일 ~ ${a.getMonth() === b.getMonth() ? '' : `${b.getMonth() + 1}월 `}${b.getDate()}일`;
      const days = [];
      for (let i = 0; i < 7; i++) {
        const date = addDays(start, i);
        const list = mealsOn(date);
        const rows = [...Store.SLOTS, null]
          .map((s) => [s, list.filter((m) => slotOf(m) === s)])
          .filter(([s, items]) => s || items.length)
          .map(([s, items]) => el('div', { class: 'week-row' },
            el('span', { class: `week-slot slot-${s || 'none'}` }, s ? SLOT_LABEL[s] : '끼니 모름'),
            el('span', { class: 'week-items' }, items.length
              ? items.map((m) => el('a', { href: `#/recipe/${m.recipeId}`, class: date > today() ? 'planned' : null }, nameOfMeal(m), date > today() && el('span', { class: 'plan-tag' }, '예정')))
              : el('span', { class: 'week-empty' }, '-'))));
        days.push(el('section', { class: `week-day${date === today() ? ' today' : ''}${list.length ? '' : ' empty-day'}`,
          // 날짜 글씨뿐 아니라 그날 칸 어디를 눌러도 일 화면으로 간다(요리 이름은 조리법으로)
          onclick: (e) => { if (!e.target.closest('a, button')) openDay(date); } },
          el('button', { type: 'button', class: `week-date${redDay(date) ? ' red' : ''}`, onclick: () => openDay(date) },
            dayLabel(date), holidayOf(date) && el('span', { class: 'holiday-name' }, holidayOf(date)),
            el('span', { class: 'week-go', 'aria-hidden': 'true' }, '›')),
          list.length ? rows : el('p', { class: 'week-empty' }, '기록 없음')));
      }
      return [el('div', { class: 'week-grid' }, days)];
    }

    async function dayView() {
      const date = recordState.date;
      const d = dateOf(date);
      const planned = date > today(); // 앞날짜에 넣은 것은 먹을 예정
      title.textContent = `${d.getFullYear()}년 ${dayLabel(date)}`;
      const list = mealsOn(date);
      const sections = [];
      // 기록한 끼니만 보여준다. 조리법은 조리법 화면의 [먹을 날 정하기]나 "오늘 뭐 먹지?"에서 넣는다.
      for (const s of [...Store.SLOTS, null]) {
        const items = list.filter((m) => slotOf(m) === s);
        if (!items.length) continue;
        const rows = await Promise.all(items.map(async (m) => {
          const r = byId.get(m.recipeId);
          const url = await thumbOf(r);
          return el('li', { class: 'day-item' },
            el('a', { class: 'day-item-link', href: `#/recipe/${r.id}` },
              url ? el('img', { src: url, alt: '' }) : el('span', { class: 'day-item-photo none' }, '사진 없음'),
              el('span', {}, r.name), planned && el('span', { class: 'plan-tag' }, '예정')),
            button('지우기', 'small', async () => {
              if (!(await askYesNo(`${dayLabel(date)} ${s ? SLOT_LABEL[s] : ''} "${r.name}" 기록을 지울까요?`.replace('  ', ' ')))) return;
              try {
                await Store.deleteMeal(m.id);
                meals.splice(meals.indexOf(m), 1);
                toast('기록을 지웠습니다.');
                draw();
              } catch (err) { showError(err); }
            }, { 'aria-label': `${r.name} 기록 지우기` }));
        }));
        sections.push(el('section', { class: `day-slot slot-${s || 'none'}` },
          el('h3', {}, s ? SLOT_LABEL[s] : '끼니 모름'),
          el('ul', { class: 'day-items' }, rows)));
      }
      return [
        holidayBox(date),
        sections.length
          ? el('div', { class: 'day-slots' }, sections)
          : el('p', { class: 'hint day-none' }, planned ? '이 날 먹을 예정인 요리가 없습니다.' : '이 날 기록이 없습니다.'),
        el('p', { class: 'hint' }, '먹을 요리는 조리법 화면의 [먹을 날 정하기]나 "오늘 뭐 먹지?"에서 넣을 수 있습니다.'),
      ];
    }

    // 일 보기 맨 위: 공휴일 이름, 직접 공휴일로 표시하기·지우기
    async function saveHolidays(next, message) {
      try {
        await Store.setMeta('customHolidays', next);
        customHolidays = next;
        toast(message);
        draw();
      } catch (err) { showError(err); }
    }
    function holidayBox(date) {
      const builtIn = Holidays.builtIn(date);
      const mine = customHolidays[date];
      if (mine) {
        return el('div', { class: 'holiday-box' },
          el('p', {}, el('strong', { class: 'red' }, mine), builtIn && builtIn !== mine ? ` · ${builtIn}` : '', ' (직접 표시한 공휴일)'),
          button('공휴일 표시 지우기', 'small', () => {
            const next = { ...customHolidays };
            delete next[date];
            saveHolidays(next, '공휴일 표시를 지웠습니다.');
          }));
      }
      if (builtIn) return el('div', { class: 'holiday-box' }, el('p', {}, el('strong', { class: 'red' }, builtIn), ' (공휴일)'));
      const input = el('input', { type: 'text', maxlength: '20', placeholder: '예: 임시공휴일', 'aria-label': '공휴일 이름' });
      const mark = () => {
        const name = input.value.trim() || '임시공휴일';
        saveHolidays({ ...customHolidays, [date]: name }, `${dayLabel(date)}을 "${name}"(으)로 표시했습니다.`);
      };
      input.addEventListener('keydown', onEnter(mark));
      return el('details', { class: 'holiday-box' },
        el('summary', {}, '이 날을 공휴일로 표시'),
        el('p', { class: 'hint' }, '임시공휴일처럼 앱에 없는 공휴일을 넣습니다. 이 기기에 저장되고 백업 파일에도 함께 들어갑니다.'),
        el('div', { class: 'row' }, input, button('공휴일로 표시', 'small', mark)));
    }

    // 처음 열 때 보일 화면 고르기
    const startSel = el('label', { class: 'rec-start' }, '이 화면을 처음 열 때 ',
      el('select', { onchange: (e) => { saveView(RECORD_START_KEY, e.target.value); toast('다음에 열 때부터 적용됩니다.'); } },
        RECORD_STARTS.map(([v, label]) => el('option', { value: v, selected: v === start }, label))));
    // 기록 화면에서 조리법을 눌러 들어갔다 돌아오면 보던 화면을 그대로 둔다
    body.addEventListener('click', (e) => { if (e.target.closest('a[href^="#/recipe/"]')) recordState.back = true; });

    let drawNo = 0;
    async function draw() {
      const no = ++drawNo;
      const v = recordState.view;
      segs.forEach((btn, k) => btn.setAttribute('aria-pressed', String(RECORD_VIEWS[k][0] === v)));
      prevBtn.setAttribute('aria-label', `이전 ${unit()}`);
      nextBtn.setAttribute('aria-label', `다음 ${unit()}`);
      const parts = v === 'month' ? monthView() : v === 'week' ? weekView() : await dayView();
      if (no !== drawNo) return;
      body.dataset.view = v;
      fill(body, parts);
    }
    await draw();

    return el('div', { class: 'records' },
      el('a', { class: 'back', href: '#/me' }, '← 내 정보'),
      el('h1', {}, '내 요리 기록'),
      el('div', { class: 'rec-head' },
        el('div', { class: 'rec-nav' }, prevBtn, title, nextBtn, todayBtn),
        el('div', { class: 'seg-group', role: 'group', 'aria-label': '달력 보기 방식' }, segs),
        startSel),
      body);
  }

  // 백업 화면: 동기화로 이 기기에서 지워진 것(30일 보관). 없으면 칸을 보이지 않는다.
  async function removedSection() {
    const list = await Sync.removedList();
    if (!list.length) return null;
    const box = el('section', { class: 'panel removed' });
    const row = (t) => {
      const d = t.kind === 'meal' && t.data.date ? dateOf(t.data.date) : null;
      const what = t.kind === 'recipe'
        ? `조리법 "${t.name || '이름 없음'}"${(t.meals || []).length ? ` (먹은 기록 ${t.meals.length}개 포함)` : ''}`
        : `먹은 기록: ${d ? `${d.getMonth() + 1}월 ${d.getDate()}일 ` : ''}${SLOT_LABEL[t.data.slot] || ''} "${t.name || '조리법'}"`;
      const li = el('li', { class: 'removed-item' },
        el('span', {}, what, el('small', { class: 'hint' }, ` · ${timeText(t.at)}에 지워짐`)),
        el('span', { class: 'row' },
          button('되살리기', 'small primary', async (e) => {
            e.currentTarget.disabled = true;
            try {
              await Sync.restoreRemoved(t.key);
              toast('되살렸습니다.');
              route();
            } catch (err) { e.currentTarget.disabled = false; showError(err); }
          }),
          button('보관에서 빼기', 'small text', async () => {
            await Sync.dropRemoved(t.key);
            li.remove();
            if (!box.querySelector('.removed-item')) box.remove();
          })));
      return li;
    };
    fill(box,
      el('h2', {}, '동기화로 지워진 것 (30일 보관)'),
      el('p', { class: 'hint' }, '다른 기기에서 지운 조리법이나 먹은 기록이 구글 드라이브를 거쳐 이 기기에서도 지워지면 여기에 30일 동안 남겨 둡니다. 실수로 지운 것이면 "되살리기"를 누르세요. 되살린 것은 다른 기기에도 다시 들어갑니다. 영상은 보관하지 않습니다.'),
      el('ul', { class: 'removed-list' }, list.map(row)));
    return box;
  }

  async function backupPage() {
    const canPickFolder = 'showDirectoryPicker' in window;
    const [count, last, safe, folder, space] = await Promise.all([
      Store.counts(), Store.getMeta('lastBackup'), Backup.isProtected(),
      canPickFolder ? Store.getMeta('backupFolder') : null, Video.room(),
    ]);
    // 영상이 있으면 백업에 넣을지 고른다. 영상을 넣으면 파일이 아주 커진다.
    const withVideos = count.videos > 0 && el('input', { type: 'checkbox', checked: true });
    const videoText = count.videos ? ` · 영상 ${count.videos}개 (${Video.sizeText(count.videoBytes)})` : '';
    const videoCount = (data) => data.photos.filter((p) => p.kind === 'video').length;

    // 정해 둔 폴더에 쓴다. 권한은 버튼을 누른 직후에 물어야 해서 파일을 만들기 전에 확인한다.
    async function folderReady(handle) {
      let state = await handle.queryPermission({ mode: 'readwrite' });
      if (state !== 'granted') state = await handle.requestPermission({ mode: 'readwrite' });
      if (state !== 'granted') {
        throw new UserError('저장 폴더를 쓸 수 있게 허용해야 저장할 수 있습니다. 다시 눌러 허용하거나 저장 폴더를 새로 정해 주세요.');
      }
    }
    async function writeToFolder(handle, made) {
      try {
        const file = await handle.getFileHandle(made.fileName, { create: true });
        const writer = await file.createWritable();
        await writer.write(made.blob);
        await writer.close();
      } catch (err) {
        if (err && err.name === 'NotFoundError') {
          throw new UserError(`"${handle.name}" 폴더를 찾을 수 없습니다. 폴더가 옮겨졌거나 지워졌다면 저장 폴더를 다시 정해 주세요.`);
        }
        throw err;
      }
    }
    function download(made) {
      const url = URL.createObjectURL(made.blob);
      const link = el('a', { href: url, download: made.fileName });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }

    const pickFolder = async () => {
      try {
        const handle = await window.showDirectoryPicker({ id: 'recipe-backup', mode: 'readwrite', startIn: 'documents' });
        await Store.setMeta('backupFolder', handle);
        toast(`앞으로 "${handle.name}" 폴더에 백업 파일을 저장합니다.`);
        route();
      } catch (err) {
        if (err && err.name === 'AbortError') return; // 고르지 않고 닫음
        showError(err);
      }
    };
    const resetFolder = async () => {
      try {
        await Store.setMeta('backupFolder', null);
        toast('앞으로 다운로드 폴더에 백업 파일을 저장합니다.');
        route();
      } catch (err) { showError(err); }
    };

    const saveBtn = button('백업 파일 저장', 'primary', async () => {
      saveBtn.disabled = true;
      saveBtn.textContent = '백업 파일 만드는 중';
      try {
        if (folder) await folderReady(folder);
        const made = await Backup.create({ withVideos: withVideos ? withVideos.checked : true });
        if (folder) await writeToFolder(folder, made);
        else download(made);
        await Store.setMeta('lastBackup', made.savedAt);
        toast(folder ? `"${folder.name}" 폴더에 "${made.fileName}" 파일을 저장했습니다.` : `"${made.fileName}" 파일을 다운로드 폴더에 저장했습니다.`);
        route();
      } catch (err) {
        saveBtn.disabled = false;
        saveBtn.textContent = '백업 파일 저장';
        showError(err);
      }
    });

    // 불러오기: 파일을 먼저 끝까지 검사하고, 내용을 보여준 뒤 방식을 고르게 한다.
    const loadBox = el('div', { class: 'load-box' });
    const fileInput = el('input', {
      type: 'file', accept: '.json,application/json', hidden: true,
      onchange: async () => {
        const file = fileInput.files[0];
        fileInput.value = '';
        if (!file) return;
        loadBtn.disabled = true;
        loadBtn.textContent = '파일 확인 중';
        try {
          showChoice(await Backup.read(file), file.name);
        } catch (err) { showError(err); }
        loadBtn.disabled = false;
        loadBtn.textContent = '백업 파일 불러오기';
      },
    });
    const loadBtn = button('백업 파일 불러오기', '', () => fileInput.click());

    function showChoice(data, fileName) {
      let busy = false;
      const run = async (mode) => {
        if (busy) return;
        if (mode === 'replace') {
          const warn = count.recipes
            ? `지금 있는 조리법 ${count.recipes}개와 사진 ${count.photos}장${count.videos ? `, 영상 ${count.videos}개` : ''}, 먹은 기록이 모두 지워지고 백업 파일 내용으로 바뀝니다. 되돌릴 수 없습니다.\n\n먼저 지금 데이터를 백업 파일로 저장해 두는 것을 권합니다. 그래도 바꿀까요?`
            : '지금 데이터를 백업 파일 내용으로 바꿀까요?';
          if (!(await askYesNo(warn, { danger: true }))) return;
        }
        busy = true;
        loadBox.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        try {
          const r = await Store.importData(data, mode);
          toast(mode === 'replace'
            ? `백업 파일의 조리법 ${r.added}개로 바꿨습니다.`
            : `불러왔습니다. 새 조리법 ${r.added}개, 바뀐 조리법 ${r.updated}개, 그대로 둔 조리법 ${r.kept}개`);
          route();
        } catch (err) {
          busy = false;
          loadBox.querySelectorAll('button').forEach((b) => { b.disabled = false; });
          showError(err);
        }
      };
      loadBox.replaceChildren(el('div', { class: 'choice' },
        el('h3', {}, fileName),
        el('p', {}, `${timeText(data.savedAt)}에 저장한 백업 · 조리법 ${data.recipes.length}개 · 사진 ${data.photos.length - videoCount(data)}장`
          + `${videoCount(data) ? ` · 영상 ${videoCount(data)}개` : ''} · 먹은 기록 ${data.meals.length}개`),
        el('ul', { class: 'modes-help' },
          el('li', {}, el('strong', {}, '합치기: '), '지금 데이터는 그대로 두고 백업의 조리법을 더합니다. 같은 조리법이 양쪽에 있으면 더 최근에 고친 쪽을 남깁니다.'),
          el('li', {}, el('strong', {}, '전체 바꾸기: '), '지금 데이터를 모두 지우고 백업 파일 내용으로 바꿉니다.')),
        el('div', { class: 'row' },
          button('합치기', 'primary', () => run('merge')),
          button('전체 바꾸기', 'danger', () => run('replace')),
          button('취소', 'text', () => loadBox.replaceChildren()))));
    }

    return el('div', { class: 'backup' },
      el('a', { class: 'back', href: '#/me' }, '← 내 정보'),
      el('h1', {}, '백업과 복원'),
      el('section', { class: 'panel' },
        el('h2', {}, '지금 데이터'),
        el('dl', { class: 'facts-list' },
          el('dt', {}, '저장된 내용'),
          el('dd', {}, `조리법 ${count.recipes}개 · 사진 ${count.photos}장${videoText} · 먹은 기록 ${count.meals}개`),
          space && el('dt', {}, '저장 공간'),
          space && el('dd', {}, `사용 중 약 ${Video.sizeText(space.usage)} · 더 쓸 수 있는 공간 약 ${Video.sizeText(space.free)}`),
          el('dt', {}, '마지막 백업'),
          el('dd', {}, last ? `${timeText(last)} (${daysSince(last) ? `${daysSince(last)}일 전` : '오늘'})` : '아직 없음'),
          el('dt', {}, '저장 공간 보호'),
          el('dd', {}, safe
            ? '켜짐. 기기 공간이 부족해도 브라우저가 이 데이터를 지우지 않습니다.'
            : '꺼짐. 기기 공간이 부족하면 브라우저가 이 데이터를 지울 수 있으니 백업을 자주 해 두세요.')),
        el('p', { class: 'hint' }, '보호가 켜져 있어도 브라우저 설정에서 사이트 데이터(쿠키 포함)를 직접 지우면 사라집니다.')),
      el('section', { class: 'panel' },
        el('h2', {}, '백업 파일 저장'),
        el('p', {}, '조리법, 사진, 먹은 기록, 요리 종류와 맛 스타일 목록을 파일 하나로 저장합니다. 구글 드라이브 없이 다른 기기로 옮기거나, 기기를 바꾸거나 앱을 지우기 전에 쓰세요. 평소에는 이 기기에 저장되어 있어 따로 백업하지 않아도 됩니다. 파일 이름에 저장한 날짜와 시각이 들어가서 이전 백업을 덮어쓰지 않습니다.'),
        el('dl', { class: 'facts-list folder' },
          el('dt', {}, '저장 위치'),
          el('dd', {}, folder ? `"${folder.name}" 폴더 (직접 정한 폴더)` : '다운로드 폴더 (브라우저 기본 위치)')),
        canPickFolder
          ? el('div', { class: 'row' },
            button(folder ? '저장 폴더 바꾸기' : '저장 폴더 정하기', 'small', pickFolder),
            folder && button('다운로드 폴더로 되돌리기', 'small text', resetFolder))
          : el('p', { class: 'hint' }, '이 브라우저에서는 저장 폴더를 고를 수 없어 다운로드 폴더에 저장됩니다. 브라우저 설정의 "다운로드"에서 위치를 바꿀 수 있습니다.'),
        canPickFolder && el('p', { class: 'hint' }, '구글 드라이브나 원드라이브와 동기화되는 폴더를 고르면 백업 파일이 클라우드에도 자동으로 올라갑니다. 저장할 때 폴더 사용을 허용할지 물으면 허용해 주세요.'),
        withVideos && el('label', { class: 'check-line' }, withVideos, `영상도 함께 저장 (영상 ${count.videos}개, 약 ${Video.sizeText(count.videoBytes)} 더 커짐)`),
        withVideos && el('p', { class: 'hint' }, '영상을 빼면 파일이 작아져 폰에서도 저장과 불러오기가 잘 됩니다. 영상을 뺀 백업을 불러오면 그 조리법의 영상은 빠집니다. 영상까지 옮길 때는 PC에서 저장하고 불러오는 것이 안전합니다.'),
        el('div', { class: 'row actions' }, saveBtn)),
      el('section', { class: 'panel' },
        el('h2', {}, '백업 파일 불러오기'),
        el('p', {}, '저장해 둔 백업 파일로 조리법을 되살리거나 다른 기기로 옮깁니다. 파일을 고르면 내용을 먼저 보여드리고, 그다음 방식을 고릅니다.'),
        el('div', { class: 'row actions' }, loadBtn, fileInput),
        loadBox),
      await removedSection(),
      el('section', { class: 'panel' },
        el('h2', {}, '문제 알리기'),
        el('p', {}, '프로그램이 이상하게 움직이면 오류 기록을 열어 스크린샷을 찍어 보내 주세요. 기록은 이 기기 안에만 있고 어디로도 보내지 않습니다.'),
        el('div', { class: 'row actions' },
          button(`오류 기록 보기 (${ErrorLog.errorCount()}건)`, '', () => openErrorLog())),
        el('p', { class: 'hint' }, `프로그램 버전 ${APP_VERSION}`)));
  }

  // ---------- 오류 기록 ----------

  const errorBadge = el('button', { type: 'button', class: 'error-badge', hidden: true, onclick: () => openErrorLog() });
  document.body.append(errorBadge);
  function refreshBadge() {
    const n = ErrorLog.unseen();
    errorBadge.hidden = n === 0;
    errorBadge.textContent = `오류 보기 (${n})`;
  }
  ErrorLog.onChange(refreshBadge);
  refreshBadge();

  function runMode() {
    if (location.protocol === 'file:') return '파일로 열기';
    const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    return `${installed ? '설치한 앱' : '브라우저'} (${location.host})`;
  }
  function safeTop() {
    const probe = document.createElement("div");
    probe.style.cssText = "position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top)";
    document.body.append(probe);
    const v = parseFloat(getComputedStyle(probe).paddingTop) || 0;
    probe.remove();
    return Math.round(v);
  }
  const deviceInfo = () => [
    `프로그램 버전: ${APP_VERSION}`,
    `실행 방식: ${runMode()}`,
    `화면: ${innerWidth}×${innerHeight}, 배율 ${devicePixelRatio}`,
    `위 안전 여백: ${safeTop()}px, 맨 위 줄 높이: ${Math.round(document.querySelector(".topbar")?.getBoundingClientRect().height || 0)}px`,
    `기기: ${navigator.userAgent}`,
  ];

  async function copyText(text, inside) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      // 복사 기능이 막힌 경우 옛날 방식으로 한 번 더 해 본다.
      const area = el('textarea', { readonly: true, class: 'quiet-file' });
      area.value = text;
      inside.append(area);
      area.select();
      let done = false;
      try { done = document.execCommand('copy'); } catch (__) { done = false; }
      area.remove();
      return done;
    }
  }

  function openErrorLog() {
    const items = ErrorLog.list().reverse();
    const asText = () => [...deviceInfo(), '',
      ...items.map((e) => `[${e.time}] ${e.kind} · 화면 ${e.page} · 버전 ${e.version}\n${e.message}${e.stack ? `\n${e.stack}` : ''}`)].join('\n');
    const dialog = el('dialog', { class: 'error-log', 'aria-label': '오류 기록', onclose: () => dialog.remove() },
      el('h2', {}, '오류 기록'),
      el('p', { class: 'hint' }, '이 화면을 스크린샷으로 찍거나 "내용 복사"로 복사해서 보내 주시면 원인을 찾는 데 도움이 됩니다.'),
      el('ul', { class: 'device' }, deviceInfo().map((t) => el('li', {}, t))),
      items.length
        ? el('ol', { class: 'errors' }, items.map((e) => el('li', { class: e.kind === '오류' ? 'is-error' : '' },
          el('p', { class: 'when' }, `${timeText(e.time)} · ${e.kind} · 화면 ${e.page} · 버전 ${e.version}`),
          el('p', { class: 'msg' }, e.message),
          e.stack && el('details', {}, el('summary', {}, '자세히'), el('pre', {}, e.stack)))))
        : el('p', {}, '기록된 오류가 없습니다.'),
      el('div', { class: 'row actions' },
        button('내용 복사', '', async () => {
          if (await copyText(asText(), dialog)) toast('오류 내용을 복사했습니다. 메시지에 붙여넣어 보내 주세요.');
          else toast('복사하지 못했습니다. 스크린샷으로 보내 주세요.', true);
        }),
        items.length > 0 && button('기록 지우기', 'danger', () => {
          ErrorLog.clear();
          dialog.close();
          toast('오류 기록을 지웠습니다.');
          if (location.hash === '#/backup') route();
        }),
        button('닫기', 'primary', () => dialog.close())));
    document.body.append(dialog);
    openDialog(dialog);
    ErrorLog.markSeen();
  }

  // ---------- 앱 설치와 새 버전 ----------

  // 인터넷 주소(http, https)로 열었을 때만 쓴다. 파일을 더블클릭해서 열면 건너뛴다.
  function setupServiceWorker() {
    if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
    let updating = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!updating) return; // 처음 설치할 때는 새로고침하지 않는다
      updating = false;
      location.reload();
    });
    let banner = null;
    function offer(worker) {
      if (!worker || !navigator.serviceWorker.controller || banner) return;
      banner = el('div', { class: 'update-banner', role: 'status' },
        el('p', {}, '새 버전이 있습니다.'),
        button('새로고침', 'small primary', async () => {
          if (leaveGuard && leaveGuard() && !(await askYesNo(LEAVE_MESSAGE))) return;
          leaveGuard = null;
          updating = true;
          worker.postMessage('skip-waiting');
        }),
        button('나중에', 'small text', () => { banner.remove(); banner = null; }));
      document.body.append(banner);
    }
    navigator.serviceWorker.register('sw.js').then((reg) => {
      swReg = reg;
      offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        worker.addEventListener('statechange', () => { if (worker.state === 'installed') offer(worker); });
      });
      // 앱을 오래 켜 둔 경우에도 새 버전을 확인한다. 아이패드는 홈 화면 앱을 메모리에 오래 두고,
      // 다시 열 때 visibilitychange를 안 보낼 때가 있어서 여러 신호와 30분 간격 확인을 같이 쓴다.
      // "나중에"를 눌렀어도 다시 돌아오면 안내를 또 보여 준다.
      let last = 0;
      const check = () => {
        if (document.visibilityState !== 'visible' || Date.now() - last < 60 * 1000) return;
        last = Date.now();
        reg.update().catch(() => {}).then(() => offer(reg.waiting));
      };
      document.addEventListener('visibilitychange', check);
      window.addEventListener('pageshow', check);
      window.addEventListener('focus', check);
      setInterval(check, 30 * 60 * 1000);
    }).catch((err) => ErrorLog.add('안내', err));
    // 내 정보의 [새 버전 확인] 버튼
    checkUpdateNow = async () => {
      if (!swReg) return 'none';
      try { await swReg.update(); } catch (_) { return 'offline'; }
      // 새 파일을 받는 중이면 끝날 때까지 조금 기다린다
      for (let i = 0; i < 40 && swReg.installing; i++) await new Promise((r) => setTimeout(r, 250));
      if (swReg.waiting) { offer(swReg.waiting); return 'new'; }
      return 'latest';
    };
  }
  let swReg = null;
  let checkUpdateNow = async () => 'none';

  // ---------- 새 주소로 옮김 안내 ----------
  // 옛 주소(github.io)로 연 앱에서, 새 주소가 실제로 열리면 옮기는 방법을 보여 준다.
  // 새 주소를 켜면 옛 주소 앱은 더 이상 새 버전을 받지 못하므로, 이 안내는 그 전에 넣어 둔다.
  // 기기 안 데이터는 주소마다 따로라서 자동으로 옮겨지지 않는다(구글 드라이브 연결 또는 백업으로 옮김).
  const OLD_HOST = 'brianma1231-wq.github.io';
  async function setupMoveNotice() {
    if (location.host !== OLD_HOST) return;
    try {
      const res = await fetch(`${APP_URL}js/version.js`, { cache: 'no-store' });
      if (!res.ok || !/APP_VERSION/.test(await res.text())) return; // 새 주소가 아직 안 열림
    } catch (_) { return; }
    const drive = await Sync.account().then((acc) => Sync.isDrive(acc)).catch(() => false);
    const notice = el('section', { class: 'move-notice', role: 'status' },
      el('h2', {}, '📦 앱 주소가 바뀌었습니다'),
      el('p', {}, '새 주소: ', el('strong', {}, APP_URL.replace(/^https:\/\/|\/$/g, '')), '. 이 주소의 앱은 더 이상 새 버전을 받지 못합니다.'),
      el('ol', {},
        el('li', {}, drive
          ? '구글 드라이브에 연결되어 있습니다. 새 주소에서 로그인하고 구글 드라이브를 연결하면 레시피가 그대로 돌아옵니다.'
          : '먼저 [백업 파일 만들기]로 레시피를 파일로 저장해 두세요. 새 주소에서 그 파일을 불러옵니다.'),
        el('li', {}, '[새 주소 열기]로 연 뒤, 홈 화면에 다시 추가하세요(아이폰은 사파리의 공유 → 홈 화면에 추가).'),
        el('li', {}, '새 주소에서 레시피가 다 보이면 이 홈 화면 앱은 지워도 됩니다.')),
      el('div', { class: 'row' },
        el('a', { class: 'btn primary', href: APP_URL, target: '_blank', rel: 'noopener' }, '새 주소 열기'),
        button('백업 파일 만들기', '', () => go('#/backup'))));
    document.body.insertBefore(notice, document.getElementById('view'));
  }

  // 기기마다 한 번 예시 레시피와 냉장고 재료를 넣는다. 파일로 열면 사진을 받을 수 없어 넣지 않는다.
  function setupSamples() {
    if (location.protocol === 'file:') return;
    Samples.firstRun().then((n) => {
      if (!n) return;
      const page = location.hash.replace(/^#\/?/, '').split('/')[0];
      if (['', 'pick', 'recipes', 'fridge'].includes(page) && !(leaveGuard && leaveGuard())) route();
    }).catch((err) => ErrorLog.add('예시 넣기', err));
  }

  setupServiceWorker();
  setupMoveNotice();
  Backup.protect();
  route();
  setupSamples();
  document.querySelector('.topbar .help-link').addEventListener('click', (e) => { e.preventDefault(); openPageHelp(); });

  // 동기화: 다른 기기의 변경을 받으면, 글을 쓰는 중이 아닌 화면은 새로 그린다.
  const REFRESH_PAGES = ['recipes', 'records', 'me', 'account', 'recipe'];
  Sync.onApplied((n) => {
    const page = location.hash.replace(/^#\/?/, '').split('/')[0];
    if (REFRESH_PAGES.includes(page) && !(leaveGuard && leaveGuard())) route();
    else toast(`다른 기기에서 바뀐 내용 ${n}개를 받았습니다.`);
  });
  Sync.handleReturn().then((message) => { if (message) toast(message); }).catch(() => {});
  Sync.start().catch((err) => ErrorLog.add('동기화', err));
})();
