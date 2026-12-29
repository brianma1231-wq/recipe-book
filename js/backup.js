'use strict';
/*
 * 백업 파일 만들기와 읽기. 사진은 글자(base64)로 바꿔 파일 하나에 함께 넣는다.
 * 파일을 끝까지 검사한 뒤에만 저장소에 넣으므로, 잘못된 파일은 기존 데이터를 바꾸지 않는다.
 */
const Backup = (() => {
  const FORMAT = 'my-recipe-book-backup';
  const VERSION = 6; // 2: 재료 숫자·단위, 단계 소제목·사진 여러 장·단계 재료  3: 한 줄 소개, 참고 링크, 재료 묶음  4: 단계 영상  5: 먹은 기록의 끼니(slot)  6: 나의 냉장고(pantry)
  const DIFFICULTIES = ['쉬움', '보통', '어려움'];

  const damaged = () => new UserError('백업 파일 내용이 손상되어 불러올 수 없습니다. 기존 데이터는 바뀌지 않았습니다.');

  const toDataUrl = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

  function fromDataUrl(url) {
    const m = typeof url === 'string' && /^data:((?:image|video)\/[\w.+-]+);base64,([A-Za-z0-9+/]+=*)$/.exec(url);
    if (!m) throw damaged();
    let text;
    try { text = atob(m[2]); } catch (_) { throw damaged(); }
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    return new Blob([bytes], { type: m[1] });
  }

  const two = (n) => String(n).padStart(2, '0');
  const localDate = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

  // ---------- 만들기 ----------

  // withVideos가 false면 영상은 빼고 저장한다(파일이 훨씬 작아진다).
  async function create({ withVideos = true } = {}) {
    const all = await Store.readAll(withVideos);
    const recipes = all.recipes.map(Model.normalize)
      .map((r) => (withVideos ? r : { ...r, steps: r.steps.map((s) => ({ ...s, videos: [] })) }));
    const videos = all.photos.filter((p) => p.kind === 'video').length;
    const now = new Date();
    const savedAt = now.toISOString();
    const counts = { recipes: recipes.length, photos: all.photos.length - videos, videos, meals: all.meals.length, pantry: all.pantry.length };
    const head = { format: FORMAT, version: VERSION, savedAt, counts, lists: all.lists, recipes, meals: all.meals, pantry: all.pantry, holidays: Holidays.clean(await Store.getMeta('customHolidays')),
      itemImages: Art.cleanImages(await Store.getMeta('itemImages')) };
    // 사진과 영상을 하나씩 파일 조각으로 바꿔 이어 붙인다. 아주 긴 글자를 메모리에 오래 두지 않는다.
    const parts = [JSON.stringify(head).slice(0, -1), ',"photos":['];
    for (const [i, p] of all.photos.entries()) {
      const photo = {
        id: p.id, recipeId: p.recipeId, ...(p.kind === 'video' ? { kind: 'video' } : {}),
        blob: await toDataUrl(p.blob), thumb: p.thumb ? await toDataUrl(p.thumb) : null,
      };
      parts.push(new Blob([(i ? ',' : '') + JSON.stringify(photo)]));
    }
    parts.push(']}');
    return {
      blob: new Blob(parts, { type: 'application/json' }),
      // 같은 날 여러 번 저장해도 덮어쓰지 않도록 시각을 넣는다.
      fileName: `나의레시피_백업_${localDate(now)}_${two(now.getHours())}${two(now.getMinutes())}.json`,
      savedAt,
      counts,
    };
  }

  // ---------- 읽기 ----------

  const isText = (v) => typeof v === 'string' && v.length > 0;
  const isTime = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
  const textOr = (v, d = '') => (typeof v === 'string' ? v : d);
  const countOrNull = (v) => (Number.isInteger(v) && v > 0 ? v : null);
  const list = (v) => {
    if (!Array.isArray(v)) throw damaged();
    return v;
  };
  function noRepeat(items) {
    const ids = new Set();
    for (const x of items) {
      if (ids.has(x.id)) throw damaged();
      ids.add(x.id);
    }
  }

  function readSource(s) {
    if (!s || typeof s !== 'object' || !isText(s.sharedId)) return null;
    return { sharedId: s.sharedId.slice(0, 80), author: textOr(s.author).slice(0, 40), title: textOr(s.title).slice(0, 100), at: isTime(s.at) ? s.at : null };
  }

  function readRecipe(r) {
    if (!r || !isText(r.id) || !isText(r.name) || !isTime(r.createdAt) || !isTime(r.updatedAt)) throw damaged();
    return {
      id: r.id,
      name: r.name.trim() || r.name,
      cuisineId: isText(r.cuisineId) ? r.cuisineId : null,
      styleIds: list(r.styleIds || []).filter(isText),
      minutes: countOrNull(r.minutes),
      servings: countOrNull(r.servings),
      difficulty: DIFFICULTIES.includes(r.difficulty) ? r.difficulty : '',
      ...Model.normalize({ summary: textOr(r.summary), links: list(r.links || []), ingredients: list(r.ingredients || []), steps: list(r.steps || []) }), // 예전 형식도 새 형식으로 바꾼다
      memo: textOr(r.memo),
      coverPhotoId: isText(r.coverPhotoId) ? r.coverPhotoId : null,
      ...(r.favorite === true ? { favorite: true } : {}), // 즐겨찾기한 조리법에만 남긴다
      ...(Number.isInteger(r.myStars) && r.myStars >= 1 && r.myStars <= 5 ? { myStars: r.myStars } : {}), // 나만 보는 별점
      ...(readSource(r.source) ? { source: readSource(r.source) } : {}), // 모두의 레시피에서 담은 것이면 원작자
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      ...(isTime(r.editedAt) ? { editedAt: r.editedAt } : {}),
    };
  }

  function readLists(lists) {
    if (!lists || typeof lists !== 'object') throw damaged();
    const out = {};
    for (const key of ['cuisines', 'styles']) {
      out[key] = [];
      for (const item of list(lists[key])) {
        if (!item || !isText(item.id) || !isText(item.name) || !item.name.trim()) throw damaged();
        if (!out[key].some((x) => x.id === item.id)) out[key].push({ id: item.id, name: item.name.trim() });
      }
    }
    return out;
  }

  async function read(file) {
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch (_) {
      throw new UserError('백업 파일을 읽을 수 없습니다. 이 프로그램에서 저장한 .json 백업 파일인지 확인해 주세요.');
    }
    if (!data || data.format !== FORMAT) {
      throw new UserError('이 프로그램의 백업 파일이 아닙니다. "나의레시피_백업"(예전 파일은 "나의조리법_백업")으로 시작하는 파일을 골라 주세요.');
    }
    if (!Number.isInteger(data.version) || data.version > VERSION) {
      throw new UserError('이 프로그램보다 새 버전에서 만든 백업 파일이라 불러올 수 없습니다.');
    }
    if (!isTime(data.savedAt)) throw damaged();

    const recipes = list(data.recipes).map(readRecipe);
    noRepeat(recipes);
    const lists = readLists(data.lists);

    const photos = list(data.photos).map((p) => {
      if (!p || !isText(p.id) || !isText(p.recipeId)) throw damaged();
      if (p.kind === 'video') {
        return { id: p.id, recipeId: p.recipeId, kind: 'video', blob: fromDataUrl(p.blob), thumb: p.thumb == null ? null : fromDataUrl(p.thumb) };
      }
      return { id: p.id, recipeId: p.recipeId, blob: fromDataUrl(p.blob), thumb: fromDataUrl(p.thumb) };
    });
    noRepeat(photos);
    // 조리법과 사진·영상이 서로 맞는지 확인한다. 짝이 없는 쪽은 뺀다(영상을 빼고 저장한 백업 포함).
    const used = new Set();
    for (const r of recipes) {
      const has = (id, video = false) => photos.some((p) => p.id === id && p.recipeId === r.id && (p.kind === 'video') === video);
      if (r.coverPhotoId && !has(r.coverPhotoId)) r.coverPhotoId = null;
      r.steps.forEach((s) => {
        s.photoIds = s.photoIds.filter((id) => has(id));
        s.videos = s.videos.filter((v) => has(v.id, true));
      });
      Model.photoIds(r).forEach((id) => used.add(id));
    }

    const recipeIds = new Set(recipes.map((r) => r.id));
    const meals = list(data.meals).filter((m) => {
      if (!m || !isText(m.id) || !isText(m.recipeId) || !/^\d{4}-\d{2}-\d{2}$/.test(m.date)) throw damaged();
      return recipeIds.has(m.recipeId);
    }).map((m) => ({ id: m.id, recipeId: m.recipeId, date: m.date, ...(Store.SLOTS.includes(m.slot) ? { slot: m.slot } : {}) }));
    noRepeat(meals);

    // 나의 냉장고 재료. 사진이 짝이 맞지 않으면 사진만 뺀다.
    const pantry = list(data.pantry || []).map((g) => {
      if (!g || !isText(g.id) || !isText(g.name) || !isTime(g.createdAt) || !isTime(g.updatedAt)) throw damaged();
      const photoId = isText(g.photoId) && photos.some((p) => p.id === g.photoId && p.recipeId === Store.pantryOwner(g.id) && p.kind !== 'video') ? g.photoId : null;
      if (photoId) used.add(photoId);
      const qty = typeof g.qty === 'number' && Number.isFinite(g.qty) && g.qty > 0 ? g.qty : null;
      return { id: g.id, name: g.name.trim().slice(0, 40) || g.name, qty, unit: textOr(g.unit).slice(0, 12), amount: textOr(g.amount).slice(0, 40), expiry: /^\d{4}-\d{2}-\d{2}$/.test(textOr(g.expiry)) ? g.expiry : null, photoId,
        category: /^[a-z]{2,12}$/.test(textOr(g.category)) ? g.category : null, order: typeof g.order === 'number' && Number.isFinite(g.order) ? g.order : null,
        createdAt: g.createdAt, updatedAt: g.updatedAt };
    });
    noRepeat(pantry);

    return { savedAt: data.savedAt, recipes, lists, meals, pantry, holidays: Holidays.clean(data.holidays), itemImages: Art.cleanImages(data.itemImages), photos: photos.filter((p) => used.has(p.id)) };
  }

  // 브라우저가 공간이 모자랄 때 이 데이터를 마음대로 지우지 않도록 요청한다.
  async function protect() {
    if (!navigator.storage || !navigator.storage.persist) return false;
    try {
      return (await navigator.storage.persisted()) || (await navigator.storage.persist());
    } catch (_) {
      return false;
    }
  }

  async function isProtected() {
    if (!navigator.storage || !navigator.storage.persisted) return false;
    try { return await navigator.storage.persisted(); } catch (_) { return false; }
  }

  return { create, read, protect, isProtected };
})();
