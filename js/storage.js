'use strict';
/*
 * 저장 담당. 화면 코드는 이 파일의 Store 함수만 쓴다.
 * 나중에 동기화를 붙일 때 이 파일만 바꾸면 된다.
 *
 * recipes : 조리법 글 데이터 (사진은 id만 보관)
 * photos  : { id, recipeId, blob(큰 사진), thumb(목록용 작은 사진) }
 *           단계 영상도 여기에 { id, recipeId, kind: 'video', blob(영상), thumb(첫 장면 그림 또는 null) }로 넣는다.
 * lists   : { key: 'cuisines' | 'styles', items: [{ id, name }] }
 * meals   : 먹은 기록 { id, recipeId, date('2026-12-13' 형식), slot('breakfast' | 'lunch' | 'dinner', 예전 기록은 없음) }
 * pantry  : 나의 냉장고 재료 { id, name, qty, unit, amount(보기용 글자), expiry(유통기한 또는 null), photoId(없으면 null), createdAt, updatedAt }. 사진은 photos에 recipeId "pantry:<재료 id>"로 넣는다.
 * meta    : 프로그램 설정 { key, value }. 예: 마지막 백업 시각. 백업 파일에는 넣지 않는다(직접 넣은 공휴일 customHolidays만 넣는다).
 */

// 사용자에게 그대로 보여줘도 되는 오류
class UserError extends Error {}

const Store = (() => {
  const DB_NAME = 'my-recipe-book';
  const DB_VERSION = 4; // 2: meals 추가, 3: meta 추가, 4: pantry(나의 냉장고) 추가
  const DATA_STORES = ['recipes', 'photos', 'lists', 'meals'];

  const DEFAULT_LISTS = {
    cuisines: [
      { id: 'cuisine-korean', name: '한식' },
      { id: 'cuisine-chinese', name: '중식' },
      { id: 'cuisine-japanese', name: '일식' },
      { id: 'cuisine-western', name: '양식' },
      { id: 'cuisine-snack', name: '분식' },
      { id: 'cuisine-sea', name: '동남아' },
      { id: 'cuisine-dessert', name: '디저트' },
      { id: 'cuisine-etc', name: '기타' },
    ],
    styles: [
      { id: 'style-spicy', name: '매콤' },
      { id: 'style-hot', name: '얼큰한' },
      { id: 'style-soup', name: '국물' },
      { id: 'style-fried', name: '튀김' },
      { id: 'style-light', name: '담백' },
      { id: 'style-sweet', name: '달달' },
      { id: 'style-cool', name: '시원한' },
      { id: 'style-hearty', name: '든든한' },
    ],
  };

  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      // 이전 버전에서 온 사용자는 빠진 것만 더 만든다. 기존 데이터는 건드리지 않는다.
      req.onupgradeneeded = (e) => {
        const db = req.result;
        if (e.oldVersion < 1) {
          db.createObjectStore('recipes', { keyPath: 'id' });
          db.createObjectStore('photos', { keyPath: 'id' }).createIndex('recipeId', 'recipeId');
          const lists = db.createObjectStore('lists', { keyPath: 'key' });
          for (const key of Object.keys(DEFAULT_LISTS)) lists.add({ key, items: DEFAULT_LISTS[key] });
        }
        if (e.oldVersion < 2) {
          db.createObjectStore('meals', { keyPath: 'id' }).createIndex('recipeId', 'recipeId');
        }
        if (e.oldVersion < 3) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
        if (e.oldVersion < 4) {
          db.createObjectStore('pantry', { keyPath: 'id' });
        }
      };
      req.onblocked = () => {
        dbPromise = null;
        reject(new UserError('다른 창이나 탭에 열려 있는 이 프로그램을 모두 닫은 뒤 새로고침해 주세요.'));
      };
      req.onsuccess = () => {
        // 다른 탭에서 새 버전의 프로그램을 열면 길을 비켜준다.
        req.result.onversionchange = () => { req.result.close(); dbPromise = null; };
        // 아이폰(iOS)은 앱을 뒤로 보내거나 새로 설치한 직후에 연결을 닫을 때가 있다. 다음에 다시 연다.
        req.result.onclose = () => { dbPromise = null; };
        resolve(req.result);
      };
      req.onerror = () => { dbPromise = null; reject(req.error); };
    });
    return dbPromise;
  }

  const ask = (req) => new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

  // 안에서 하나라도 실패하면 전부 취소되어, 반만 저장되는 일이 없다.
  async function transaction(stores, mode, work) {
    let tx;
    try {
      tx = (await open()).transaction(stores, mode);
    } catch (err) {
      // "The database connection is closing": 닫힌 연결이다. 새로 열어 한 번 더 한다.
      if (!err || err.name !== 'InvalidStateError') throw err;
      dbPromise = null;
      tx = (await open()).transaction(stores, mode);
    }
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error('저장이 취소되었습니다.'));
    });
    done.catch(() => {});
    let result;
    try {
      result = await work(tx);
    } catch (err) {
      try { tx.abort(); } catch (_) { /* 이미 취소됨 */ }
      throw err;
    }
    await done;
    if (mode === 'readwrite' && stores.some((n) => WATCHED.includes(n))) changed();
    return result;
  }

  // 조리법·목록·먹은 기록이 바뀌면 알려준다(동기화가 듣는다). 동기화가 받아 넣을 때는 알리지 않는다.
  const WATCHED = ['recipes', 'lists', 'meals', 'pantry'];
  const watchers = [];
  let quiet = 0;
  function changed() { if (!quiet) watchers.forEach((cb) => { try { cb(); } catch (err) { console.error(err); } }); }
  const onChange = (cb) => { watchers.push(cb); };

  function newId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  // ---------- 조리법 ----------

  async function listRecipes() {
    const all = await transaction(['recipes'], 'readonly', (tx) => ask(tx.objectStore('recipes').getAll()));
    return all.map(Model.normalize).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  const getRecipe = async (id) => {
    const r = await transaction(['recipes'], 'readonly', (tx) => ask(tx.objectStore('recipes').get(id)));
    return r ? Model.normalize(r) : r;
  };

  const getPhoto = (id) =>
    transaction(['photos'], 'readonly', (tx) => ask(tx.objectStore('photos').get(id)));

  const photoIdsOf = (recipe) => Model.photoIds(Model.normalize(recipe));

  // newPhotos: [{ id, blob, thumb, kind? }]. 조리법에서 빠진 사진과 영상은 같이 지운다.
  // opts.sample: 앱이 넣는 예시. 사용자가 고쳐 저장하면 예시 표시가 빠져 내 레시피가 된다(동기화·공유 대상)
  function saveRecipe(recipe, newPhotos = [], opts = {}) {
    const now = new Date().toISOString();
    const saved = {
      ...recipe,
      id: recipe.id || newId(),
      createdAt: recipe.createdAt || now,
      updatedAt: now,
      editedAt: now, // 내용을 고친 때. 즐겨찾기·나만 보는 별점은 updatedAt만 바꾼다(공유본 비교에 쓴다)
    };
    if (!(saved.myStars >= 1 && saved.myStars <= 5)) delete saved.myStars; // 내 별점이 없으면 칸을 두지 않는다
    if (opts.sample) saved.sample = true; else delete saved.sample;
    return transaction(['recipes', 'photos'], 'readwrite', async (tx) => {
      const photos = tx.objectStore('photos');
      const used = new Set(photoIdsOf(saved));
      const storedIds = await ask(photos.index('recipeId').getAllKeys(saved.id));
      for (const id of storedIds) if (!used.has(id)) photos.delete(id);
      for (const p of newPhotos) {
        photos.put({ id: p.id, recipeId: saved.id, blob: p.blob, thumb: p.thumb || null, ...(p.kind === 'video' ? { kind: 'video' } : {}) });
      }
      tx.objectStore('recipes').put(saved);
      return saved;
    });
  }

  function addRecipes(recipes) {
    const base = Date.now();
    return transaction(['recipes'], 'readwrite', (tx) => {
      recipes.forEach((r, i) => {
        const at = new Date(base - i).toISOString();
        tx.objectStore('recipes').add({ ...r, id: newId(), createdAt: at, updatedAt: at });
      });
    });
  }

  function deleteRecipe(id) {
    return transaction(['recipes', 'photos', 'meals'], 'readwrite', async (tx) => {
      for (const name of ['photos', 'meals']) {
        const store = tx.objectStore(name);
        for (const key of await ask(store.index('recipeId').getAllKeys(id))) store.delete(key);
      }
      tx.objectStore('recipes').delete(id);
    });
  }

  // ---------- 먹은 기록 ----------

  const listMeals = () =>
    transaction(['meals'], 'readonly', (tx) => ask(tx.objectStore('meals').getAll()));

  // 끼니. 예전 기록에는 끼니가 없다(null).
  const SLOTS = ['breakfast', 'lunch', 'dinner'];
  const slotOf = (m) => (SLOTS.includes(m.slot) ? m.slot : null);
  const sameMeal = (m, recipeId, date, slot) => m.recipeId === recipeId && m.date === date && slotOf(m) === slot;

  // 같은 요리를 같은 날 같은 끼니에 두 번 기록하지 않는다.
  function addMeal(recipeId, date, slot = null) {
    const s = SLOTS.includes(slot) ? slot : null;
    return transaction(['meals', 'recipes'], 'readwrite', async (tx) => {
      const store = tx.objectStore('meals');
      // 예시 레시피로 먹은 기록을 남기면 내 레시피가 된다(기록이 동기화되도록)
      const r = await ask(tx.objectStore('recipes').get(recipeId));
      if (r && r.sample) { delete r.sample; r.updatedAt = new Date().toISOString(); tx.objectStore('recipes').put(r); }
      const same = (await ask(store.index('recipeId').getAll(recipeId))).find((m) => sameMeal(m, recipeId, date, s));
      if (same) return same;
      const meal = { id: newId(), recipeId, date, ...(s ? { slot: s } : {}) };
      store.add(meal);
      return meal;
    });
  }

  // 끼니 바꾸기. 바꾼 끼니에 같은 기록이 이미 있으면 그 기록을 남기고 이 기록은 지운다.
  function setMealSlot(id, slot) {
    const s = SLOTS.includes(slot) ? slot : null;
    return transaction(['meals'], 'readwrite', async (tx) => {
      const store = tx.objectStore('meals');
      const meal = await ask(store.get(id));
      if (!meal) throw new UserError('먹은 기록을 찾을 수 없습니다. 이미 지워졌을 수 있습니다.');
      const same = (await ask(store.index('recipeId').getAll(meal.recipeId))).find((m) => m.id !== id && sameMeal(m, meal.recipeId, meal.date, s));
      if (same) { store.delete(id); return same; }
      const next = { id: meal.id, recipeId: meal.recipeId, date: meal.date, ...(s ? { slot: s } : {}) };
      store.put(next);
      return next;
    });
  }

  // 즐겨찾기, 나만 보는 별점처럼 내용이 아닌 표시만 바꾼다.
  // 동기화를 위해 updatedAt은 새로 하고, 내용을 고친 때(editedAt)는 그대로 둔다.
  function setMark(id, patch) {
    return transaction(['recipes'], 'readwrite', async (tx) => {
      const store = tx.objectStore('recipes');
      const recipe = await ask(store.get(id));
      if (!recipe) throw new UserError('조리법을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.');
      const next = { ...recipe, ...patch, editedAt: recipe.editedAt || recipe.updatedAt, updatedAt: new Date().toISOString() };
      if (!(next.myStars >= 1 && next.myStars <= 5)) delete next.myStars; // 별점이 없으면 칸을 두지 않는다
      store.put(next);
      return next;
    });
  }
  const setFavorite = (id, on) => setMark(id, { favorite: Boolean(on) });
  // 나만 보는 별점(1~5). 0이나 null이면 지운다. 서버에는 올리지 않는다.
  const setMyStars = (id, stars) => {
    const n = Math.round(Number(stars));
    return setMark(id, { myStars: n >= 1 && n <= 5 ? n : null });
  };

  const deleteMeal = (id) =>
    transaction(['meals'], 'readwrite', (tx) => { tx.objectStore('meals').delete(id); });

  // ---------- 나의 냉장고 ----------

  const pantryOwner = (id) => `pantry:${id}`; // 재료 사진의 recipeId

  async function listPantry() {
    const all = await transaction(['pantry'], 'readonly', (tx) => ask(tx.objectStore('pantry').getAll()));
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // item: { id?, name, qty(숫자 또는 null), unit, expiry('2027-01-05' 또는 null), photoId }. amount는 qty+unit을 붙인 보기용 글자(예전 재료는 글자만 있음).
  // newPhoto: { id, blob, thumb } 또는 null. 빠진 사진은 같이 지운다.
  // 양: 숫자와 단위. 둘 다 없으면 예전 글자(amount)를 그대로 둔다.
  function pantryAmount(item) {
    const qty = typeof item.qty === 'number' && Number.isFinite(item.qty) && item.qty > 0 ? Math.round(item.qty * 1000) / 1000 : null;
    const unit = String(item.unit || '').trim().slice(0, 12);
    if (qty == null && !unit) return { qty: null, unit: '', amount: String(item.amount || '').trim().slice(0, 40) };
    return { qty, unit, amount: Units.text(qty, unit) };
  }

  async function savePantry(item, newPhoto = null, opts = {}) {
    const now = new Date().toISOString();
    const name = String(item.name || '').trim().slice(0, 40);
    if (!name) throw new UserError('재료 이름을 적어 주세요.');
    const saved = {
      id: item.id || newId(), name, ...pantryAmount(item),
      expiry: /^\d{4}-\d{2}-\d{2}$/.test(item.expiry || '') ? item.expiry : null,
      photoId: newPhoto ? newPhoto.id : (item.photoId || null),
      category: typeof item.category === 'string' && /^[a-z]{2,12}$/.test(item.category) ? item.category : null, // 재료 종류(fridge.js CATEGORIES)
      order: typeof item.order === 'number' && Number.isFinite(item.order) ? item.order : null, // 냉장고 안 내가 놓은 자리
      createdAt: item.createdAt || now, updatedAt: now,
      ...(opts.sample ? { sample: true } : {}), // 예시 재료. 고쳐 저장하면 빠진다
    };
    return transaction(['pantry', 'photos'], 'readwrite', async (tx) => {
      const photos = tx.objectStore('photos');
      for (const key of await ask(photos.index('recipeId').getAllKeys(pantryOwner(saved.id)))) {
        if (key !== saved.photoId) photos.delete(key);
      }
      if (newPhoto) photos.put({ id: newPhoto.id, recipeId: pantryOwner(saved.id), blob: newPhoto.blob, thumb: newPhoto.thumb || null });
      tx.objectStore('pantry').put(saved);
      return saved;
    });
  }

  // 냉장고 안 자리 저장. ids: 앞에서부터 놓인 순서. 자리가 바뀐 재료만 고쳐 쓴다(예시 표시는 그대로)
  function savePantryOrder(ids) {
    const now = new Date().toISOString();
    return transaction(['pantry'], 'readwrite', async (tx) => {
      const store = tx.objectStore('pantry');
      let changed = 0;
      for (const [i, id] of ids.entries()) {
        const g = await ask(store.get(id));
        if (!g || g.order === i) continue;
        store.put({ ...g, order: i, updatedAt: now });
        changed++;
      }
      return changed;
    });
  }

  function deletePantry(id) {
    return transaction(['pantry', 'photos'], 'readwrite', async (tx) => {
      const photos = tx.objectStore('photos');
      for (const key of await ask(photos.index('recipeId').getAllKeys(pantryOwner(id)))) photos.delete(key);
      tx.objectStore('pantry').delete(id);
    });
  }

  // ---------- 설정 ----------

  const getMeta = (key) => transaction(['meta'], 'readonly', async (tx) => {
    const row = await ask(tx.objectStore('meta').get(key));
    return row ? row.value : null;
  });

  // 직접 넣은 공휴일(customHolidays)은 동기화 대상이라 바뀌면 알린다.
  const setMeta = async (key, value) => {
    await transaction(['meta'], 'readwrite', (tx) => { tx.objectStore('meta').put({ key, value }); });
    if (key === 'customHolidays') changed();
  };

  // ---------- 동기화 (sync.js가 쓴다) ----------

  // 사진 없이 글 데이터만 한 번에 읽는다.
  const syncSnapshot = () => transaction(['recipes', 'lists', 'meals', 'meta', 'pantry'], 'readonly', async (tx) => {
    const [recipes, lists, meals, holidays, pantry] = await Promise.all([
      ask(tx.objectStore('recipes').getAll()), ask(tx.objectStore('lists').getAll()),
      ask(tx.objectStore('meals').getAll()), ask(tx.objectStore('meta').get('customHolidays')),
      ask(tx.objectStore('pantry').getAll()),
    ]);
    return { recipes, lists, meals, pantry, holidays: (holidays && holidays.value) || {} };
  });

  /*
   * 서버에서 받은 변경을 한 번에 넣는다. 중간에 실패하면 아무것도 바뀌지 않는다.
   * changes: [{ kind: 'recipe' | 'listitem' | 'meal' | 'pantry' | 'setting', id, deleted, data }]
   *   listitem의 data: { key: 'cuisines' | 'styles', name, index }
   *   setting(customHolidays)의 data: { value }
   */
  async function applySync(changes) {
    if (!changes.length) return;
    quiet++;
    try {
      await transaction(['recipes', 'photos', 'lists', 'meals', 'meta', 'pantry'], 'readwrite', async (tx) => {
        const s = (n) => tx.objectStore(n);
        const rows = {};
        const listRow = async (key) => {
          if (!rows[key]) rows[key] = (await ask(s('lists').get(key))) || { key, items: [] };
          return rows[key];
        };
        for (const c of changes) {
          if (c.kind === 'recipe') {
            if (c.deleted) {
              for (const name of ['photos', 'meals']) {
                for (const key of await ask(s(name).index('recipeId').getAllKeys(c.id))) s(name).delete(key);
              }
              s('recipes').delete(c.id);
            } else {
              const keep = new Set(Model.photoIds(Model.normalize({ ...c.data, id: c.id })));
              for (const key of await ask(s('photos').index('recipeId').getAllKeys(c.id))) {
                if (!keep.has(key)) s('photos').delete(key);
              }
              s('recipes').put({ ...c.data, id: c.id });
            }
          } else if (c.kind === 'meal') {
            if (c.deleted) s('meals').delete(c.id);
            else s('meals').put({ ...c.data, id: c.id });
          } else if (c.kind === 'pantry') {
            // 재료 사진은 drive.js가 따로 맞춘다. 이 재료에서 빠진 사진만 지운다.
            const keep = c.deleted ? null : c.data.photoId;
            for (const key of await ask(s('photos').index('recipeId').getAllKeys(pantryOwner(c.id)))) if (key !== keep) s('photos').delete(key);
            if (c.deleted) s('pantry').delete(c.id);
            else s('pantry').put({ ...c.data, id: c.id });
          } else if (c.kind === 'listitem') {
            for (const key of ['cuisines', 'styles']) {
              const row = await listRow(key);
              const at = row.items.findIndex((x) => x.id === c.id);
              if (c.deleted || c.data.key !== key) {
                if (at >= 0) row.items.splice(at, 1);
              } else if (at >= 0) {
                row.items[at] = { ...row.items[at], name: c.data.name };
              } else {
                const index = Number.isInteger(c.data.index) ? Math.min(Math.max(c.data.index, 0), row.items.length) : row.items.length;
                row.items.splice(index, 0, { id: c.id, name: c.data.name });
              }
            }
          } else if (c.kind === 'setting' && c.id === 'customHolidays') {
            s('meta').put({ key: 'customHolidays', value: c.deleted ? {} : ((c.data && c.data.value) || {}) });
          }
        }
        for (const row of Object.values(rows)) s('lists').put(row);
      });
    } finally {
      quiet--;
    }
  }


  // 사진·영상 목록 { id → { recipeId, video } }. 구글 드라이브 사진 맞추기에 쓴다.
  const photoIndex = () => transaction(['photos'], 'readonly', (tx) => new Promise((resolve, reject) => {
    const out = new Map();
    const req = tx.objectStore('photos').openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) { resolve(out); return; }
      out.set(c.value.id, { recipeId: c.value.recipeId, video: c.value.kind === 'video' });
      c.continue();
    };
    req.onerror = () => reject(req.error);
  }));

  // 구글 드라이브에서 받은 사진·영상을 넣는다. photos: [{ id, recipeId, blob, thumb, kind? }]
  async function putSyncedPhotos(photos) {
    if (!photos.length) return;
    quiet++;
    try {
      await transaction(['photos'], 'readwrite', (tx) => {
        for (const p of photos) tx.objectStore('photos').put({ id: p.id, recipeId: p.recipeId, blob: p.blob, thumb: p.thumb || null, ...(p.kind === 'video' ? { kind: 'video' } : {}) });
      });
    } finally {
      quiet--;
    }
  }
  // ---------- 백업 ----------

  // withVideos가 false면 영상은 빼고 돌려준다.
  function readAll(withVideos = true) {
    return transaction([...DATA_STORES, 'pantry'], 'readonly', async (tx) => {
      const [recipes, all, rows, meals, pantry] = await Promise.all([...DATA_STORES, 'pantry'].map((n) => ask(tx.objectStore(n).getAll())));
      const photos = withVideos ? all : all.filter((p) => p.kind !== 'video');
      const lists = { cuisines: [], styles: [] };
      for (const row of rows) lists[row.key] = row.items;
      return { recipes, photos, lists, meals, pantry };
    });
  }

  // 사진과 영상은 따로 센다. videoBytes: 영상 크기 합
  const counts = () => transaction(['recipes', 'photos', 'meals'], 'readonly', async (tx) => {
    const [recipes, meals, all] = await Promise.all([
      ask(tx.objectStore('recipes').count()), ask(tx.objectStore('meals').count()), ask(tx.objectStore('photos').getAll()),
    ]);
    const videos = all.filter((p) => p.kind === 'video');
    return { recipes, meals, photos: all.length - videos.length, videos: videos.length, videoBytes: videos.reduce((n, v) => n + ((v.blob && v.blob.size) || 0), 0) };
  });

  /*
   * 검사를 마친 백업 내용을 넣는다. 모두 한 번에 처리되어, 중간에 실패하면 아무것도 바뀌지 않는다.
   * mode 'replace': 지금 데이터를 모두 지우고 백업 내용으로 바꾼다.
   * mode 'merge'  : 같은 조리법은 수정한 날짜가 더 최근인 쪽을 남긴다.
   *                 이름이 같은 종류·스타일은 하나로 합치고, 같은 요리를 같은 날 먹은 기록은 한 번만 남긴다.
   */
  function importData(data, mode) {
    return transaction([...DATA_STORES, 'meta', 'pantry'], 'readwrite', async (tx) => {
      const s = Object.fromEntries(DATA_STORES.map((n) => [n, tx.objectStore(n)]));
      const merge = mode === 'merge';
      // 직접 넣은 공휴일. 합치기에서는 이 기기에 있던 이름을 남긴다.
      const metaStore = tx.objectStore('meta');
      const oldHolidays = merge ? await ask(metaStore.get('customHolidays')) : null;
      metaStore.put({ key: 'customHolidays', value: { ...(data.holidays || {}), ...((oldHolidays && oldHolidays.value) || {}) } });
      const result = { added: 0, updated: 0, kept: 0, photos: 0, meals: 0 };
      if (!merge) [...DATA_STORES, 'pantry'].forEach((n) => tx.objectStore(n).clear());

      // 종류와 스타일 목록. 백업의 id가 이 기기에서 어떤 id가 되는지 기억한다.
      const idMap = {};
      const known = {};
      for (const key of ['cuisines', 'styles']) {
        const row = merge ? await ask(s.lists.get(key)) : null;
        const items = row ? [...row.items] : [];
        idMap[key] = new Map();
        for (const item of data.lists[key]) {
          const same = items.find((x) => x.id === item.id)
            || items.find((x) => x.name.toLowerCase() === item.name.toLowerCase());
          if (!same) items.push(item);
          idMap[key].set(item.id, same ? same.id : item.id);
        }
        s.lists.put({ key, items });
        known[key] = new Set(items.map((x) => x.id));
      }
      const mapId = (key, id) => {
        const to = idMap[key].get(id);
        return known[key].has(to) ? to : null;
      };

      // 요리 종류·맛 스타일 그림(사용자 사진). 백업의 항목 id를 이 기기의 id로 바꾼다. 합치기에서는 이 기기 사진을 남긴다.
      const oldImages = merge ? await ask(metaStore.get('itemImages')) : null;
      const images = {};
      for (const [id, url] of Object.entries(data.itemImages || {})) {
        const to = mapId('cuisines', id) || mapId('styles', id);
        if (to) images[to] = url;
      }
      metaStore.put({ key: 'itemImages', value: { ...images, ...((oldImages && oldImages.value) || {}) } });

      for (const r of data.recipes) {
        const local = merge ? await ask(s.recipes.get(r.id)) : null;
        if (local && local.updatedAt >= r.updatedAt) {
          result.kept++;
          continue;
        }
        if (local) {
          for (const key of await ask(s.photos.index('recipeId').getAllKeys(r.id))) s.photos.delete(key);
          result.updated++;
        } else {
          result.added++;
        }
        s.recipes.put({
          ...r,
          cuisineId: r.cuisineId ? mapId('cuisines', r.cuisineId) : null,
          styleIds: [...new Set(r.styleIds.map((id) => mapId('styles', id)).filter(Boolean))],
        });
        for (const p of data.photos) {
          if (p.recipeId !== r.id) continue;
          s.photos.put(p);
          result.photos++;
        }
      }

      const meals = merge ? await ask(s.meals.getAll()) : [];
      const mealIds = new Set(meals.map((m) => m.id));
      const key = (m) => `${m.recipeId}|${m.date}|${slotOf(m) || ''}`;
      const eaten = new Set(meals.map(key));
      const recipeIds = new Set(await ask(s.recipes.getAllKeys()));
      for (const m of data.meals) {
        const k = key(m);
        if (mealIds.has(m.id) || eaten.has(k) || !recipeIds.has(m.recipeId)) continue;
        s.meals.put({ id: m.id, recipeId: m.recipeId, date: m.date, ...(slotOf(m) ? { slot: slotOf(m) } : {}) });
        eaten.add(k);
        result.meals++;
      }

      // 나의 냉장고. 같은 재료는 더 최근에 고친 쪽을 남긴다.
      const pantryStore = tx.objectStore('pantry');
      for (const item of data.pantry || []) {
        const local = merge ? await ask(pantryStore.get(item.id)) : null;
        if (local && local.updatedAt >= item.updatedAt) continue;
        if (local) for (const k2 of await ask(s.photos.index('recipeId').getAllKeys(pantryOwner(item.id)))) s.photos.delete(k2);
        pantryStore.put(item);
        const photo = data.photos.find((p) => p.id === item.photoId && p.recipeId === pantryOwner(item.id));
        if (photo) s.photos.put(photo);
      }
      return result;
    });
  }

  // ---------- 요리 종류와 맛 스타일 목록 ----------

  function getLists() {
    return transaction(['lists'], 'readonly', async (tx) => {
      const out = { cuisines: [], styles: [] };
      for (const row of await ask(tx.objectStore('lists').getAll())) out[row.key] = row.items;
      return out;
    });
  }

  async function changeList(tx, key, change) {
    const store = tx.objectStore('lists');
    const row = await ask(store.get(key));
    const items = change(row ? row.items : []);
    store.put({ key, items });
    return items;
  }

  function checkName(items, name, exceptId) {
    const same = (x) => x.name.toLowerCase() === name.toLowerCase();
    if (!name) throw new UserError('이름을 입력해 주세요.');
    if (items.some((x) => x.id !== exceptId && same(x))) {
      throw new UserError(`"${name}"은(는) 이미 목록에 있습니다.`);
    }
  }

  function addListItem(key, rawName) {
    const item = { id: newId(), name: rawName.trim() };
    return transaction(['lists'], 'readwrite', async (tx) => {
      const items = await changeList(tx, key, (old) => {
        checkName(old, item.name);
        return [...old, item];
      });
      return { items, item };
    });
  }

  function renameListItem(key, id, rawName) {
    const name = rawName.trim();
    return transaction(['lists'], 'readwrite', (tx) => changeList(tx, key, (old) => {
      checkName(old, name, id);
      return old.map((x) => (x.id === id ? { ...x, name } : x));
    }));
  }

  const usesItem = (recipe, key, id) =>
    (key === 'cuisines' ? recipe.cuisineId === id : recipe.styleIds.includes(id));

  async function countListItemUse(key, id) {
    return (await listRecipes()).filter((r) => usesItem(r, key, id)).length;
  }

  // 목록에서 지우면서, 그 항목을 쓰던 조리법에서도 뺀다.
  function deleteListItem(key, id) {
    return transaction(['lists', 'recipes'], 'readwrite', async (tx) => {
      const store = tx.objectStore('recipes');
      const now = new Date().toISOString();
      for (const r of await ask(store.getAll())) {
        if (!usesItem(r, key, id)) continue;
        const next = { ...r, updatedAt: now };
        if (key === 'cuisines') next.cuisineId = null;
        else next.styleIds = r.styleIds.filter((x) => x !== id);
        store.put(next);
      }
      return changeList(tx, key, (old) => old.filter((x) => x.id !== id));
    });
  }

  return {
    newId, listRecipes, getRecipe, saveRecipe, addRecipes, deleteRecipe, getPhoto,
    getLists, addListItem, renameListItem, countListItemUse, deleteListItem,
    listMeals, addMeal, setMealSlot, deleteMeal, SLOTS, listPantry, savePantry, savePantryOrder, deletePantry, pantryOwner,
    getMeta, setMeta, readAll, counts, importData, setFavorite, setMyStars,
    onChange, syncSnapshot, applySync, photoIndex, putSyncedPhotos,
  };
})();
