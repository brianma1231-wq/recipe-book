'use strict';
/*
 * 모두의 레시피(공유 게시판). 서버(Supabase)를 쓴다.
 *
 * 내가 "공유하기"를 누른 조리법만 서버에 올린다. 그 밖의 조리법과 먹은 기록은 올리지 않는다.
 *   표 shared_recipes : 공유한 조리법 한 줄 { owner, local_id(내 기기의 조리법 id), title, summary, cover, data }
 *   보기 shared_feed  : 게시판이 읽는 곳. 작성자 닉네임(공개한 경우만)이 붙는다.
 *   사진 shared-photos: 사진 저장소. 경로는 "내 계정 id/조리법 id/사진 id.jpg". 줄인 크기(긴 쪽 1080px)로 올린다.
 * 영상, 즐겨찾기, 나만 보는 별점은 올리지 않는다. 메모는 공유할 때 "메모도 함께 공유"를 고른 경우에만 올린다.
 * data 안의 요리 종류·맛 스타일은 이름으로 둔다(사람마다 목록의 id가 다르기 때문).
 */
const Share = (() => {
  const BUCKET = 'shared-photos';
  const PAGE = 20;
  // 내가 공유한 줄에서 읽는 것. 공유본이 지금 내용인지, 메모·요리한 횟수를 함께 올렸는지
  const MINE_COLS = 'id, local_id, title, cover, views, updated_at, allow_rating, allow_comments, local_updated:data->>localUpdated, with_memo:data->>withMemo, with_cooked:data->>withCooked, cooked:data->>cooked, with_stars:data->>withStars, author_stars:data->>authorStars';
  const db = () => Sync.client();

  function friendly(err) {
    if (err instanceof UserError) return err;
    const msg = String((err && err.message) || err || '');
    if (/inappropriate words/i.test(msg)) return new UserError('부적절한 표현이 있어요. 고쳐서 다시 써 주세요.');
    if (/cannot report own/i.test(msg)) return new UserError('내 글은 신고할 수 없습니다.');
    if (/report limit/i.test(msg)) return new UserError('신고는 하루 20번까지 할 수 있습니다.');
    if (/report target not found/i.test(msg)) return new UserError('이미 지워진 글입니다.');
    if (/not allowed/i.test(msg)) return new UserError('권한이 없습니다.');
    if (/share limit/i.test(msg)) return new UserError('공유는 한 사람이 300개까지 할 수 있습니다. 공유를 그만둔 뒤 다시 해 주세요.');
    if (/relation .* does not exist|schema cache|Could not find the table/i.test(msg)) return new UserError('모두의 레시피 서버 준비가 아직 안 됐습니다. 운영자에게 알려 주세요.');
    if (/Failed to fetch|NetworkError|network/i.test(msg)) return new UserError('인터넷 연결을 확인해 주세요.');
    if (/Payload too large|exceeded the maximum allowed size/i.test(msg)) return new UserError('사진이 너무 커서 올리지 못했습니다.');
    return Sync.friendly(err);
  }

  async function me() {
    if (!navigator.onLine) throw new UserError('공유는 인터넷이 연결되어 있을 때 할 수 있습니다.');
    const user = await Sync.currentUser();
    if (!user) throw new UserError('공유하려면 먼저 로그인해 주세요.');
    const profile = await Sync.getProfile();
    if (!profile) throw new UserError('닉네임을 정한 뒤에 공유할 수 있습니다. "계정과 저장 위치"에서 가입을 마쳐 주세요.');
    return user;
  }

  // ---------- 내가 공유한 것 ----------

  let mineCache = null; // { uid, at, map: Map(local_id -> 줄) }

  // 내가 공유한 조리법. 로그인하지 않았거나 인터넷이 없으면 빈 목록.
  async function mine({ fresh = false } = {}) {
    const user = await Sync.currentUser();
    if (!user || !navigator.onLine) return new Map();
    if (!fresh && mineCache && mineCache.uid === user.id && Date.now() - mineCache.at < 60000) return mineCache.map;
    const { data, error } = await db().from('shared_recipes')
      .select(MINE_COLS)
      .eq('owner', user.id);
    if (error) throw friendly(error);
    const map = new Map(data.map((r) => [r.local_id, r]));
    mineCache = { uid: user.id, at: Date.now(), map };
    return map;
  }
  const forget = () => { mineCache = null; };

  // 이 조리법의 공유 상태. { shared: 줄 또는 null, outdated }
  async function statusOf(recipe) {
    const row = (await mine()).get(recipe.id) || null;
    return { shared: row, outdated: Boolean(row && row.local_updated !== contentAt(recipe)) };
  }

  // 조리법 내용을 마지막으로 고친 때. 즐겨찾기나 나만 보는 별점만 바꾼 것은 넣지 않는다.
  const contentAt = (recipe) => recipe.editedAt || recipe.updatedAt || null;

  // ---------- 올리기 ----------

  const nameOf = (items, id) => (items.find((x) => x.id === id) || {}).name || '';
  const sharePhotoIds = (recipe) => [...new Set([recipe.coverPhotoId, ...recipe.steps.flatMap((s) => s.photoIds)].filter(Boolean))];

  // 서버에 올릴 내용. 사진은 경로로 바꾸고, 없는 사진은 뺀다.
  function pack(recipe, lists, pathOf, { withMemo, withCooked, cooked, withStars }) {
    const p = (id) => (id && pathOf.has(id) ? pathOf.get(id) : null);
    return {
      v: 1,
      name: recipe.name,
      summary: recipe.summary || '',
      cuisine: nameOf(lists.cuisines, recipe.cuisineId),
      styles: lists.styles.filter((s) => (recipe.styleIds || []).includes(s.id)).map((s) => s.name),
      minutes: recipe.minutes || null,
      difficulty: recipe.difficulty || '',
      servings: recipe.servings || null,
      ingredients: recipe.ingredients,
      links: recipe.links,
      cover: p(recipe.coverPhotoId),
      steps: recipe.steps.map((s) => ({ title: s.title, text: s.text, uses: s.uses, links: s.links, photos: s.photoIds.map(p).filter(Boolean) })),
      source: recipe.source || null,
      withMemo: Boolean(withMemo),
      ...(withMemo && recipe.memo ? { memo: String(recipe.memo).slice(0, 2000) } : {}),
      withCooked: Boolean(withCooked),
      ...(withCooked ? { cooked } : {}), // 작성자가 요리한 횟수(먹은 기록 수)
      withStars: Boolean(withStars),
      ...(withStars && recipe.myStars ? { authorStars: recipe.myStars } : {}), // 작성자 별점(공개를 고른 경우)
      localUpdated: contentAt(recipe), // 공유본이 지금 내용인지 비교하는 데 쓴다
    };
  }

  // 요리한 횟수: 오늘까지의 먹은 기록 수(앞날짜에 넣은 예정은 빼고)
  const todayText = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };
  async function cookedCount(recipeId) {
    const t = todayText();
    return (await Store.listMeals()).filter((m) => m.recipeId === recipeId && m.date <= t).length;
  }

  async function listFolder(folder) {
    const { data, error } = await db().storage.from(BUCKET).list(folder, { limit: 1000 });
    if (error) throw friendly(error);
    return data.filter((f) => f.id || f.metadata).map((f) => `${folder}/${f.name}`);
  }
  async function removeFiles(paths) {
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await db().storage.from(BUCKET).remove(paths.slice(i, i + 100));
      if (error) throw friendly(error);
    }
  }

  // 공유하기 / 공유본 고치기. 같은 조리법을 다시 올리면 그 줄을 고친다.
  // withMemo: 메모도 함께 올릴지, withCooked: 요리한 횟수도 보여줄지, withStars: 작성자 별점(내 별점)을 보여줄지.
  // 정하지 않으면(고쳐 저장할 때 저절로 올릴 때) 지난번 선택을 따른다.
  async function publish(recipe, opts = {}) {
    const user = await me();
    const old = (await mine()).get(recipe.id);
    const withMemo = opts.withMemo === undefined ? Boolean(old && old.with_memo === 'true') : Boolean(opts.withMemo);
    const withCooked = opts.withCooked === undefined ? Boolean(old && old.with_cooked === 'true') : Boolean(opts.withCooked);
    const withStars = opts.withStars === undefined ? Boolean(old && old.with_stars === 'true') : Boolean(opts.withStars);
    const cooked = await cookedCount(recipe.id);
    const lists = await Store.getLists();
    const folder = `${user.id}/${recipe.id}`;
    const have = new Set(await listFolder(folder));
    const pathOf = new Map();
    for (const pid of sharePhotoIds(recipe)) {
      const path = `${folder}/${pid}.jpg`;
      if (have.has(path)) { pathOf.set(pid, path); continue; } // 사진 id는 내용이 바뀌면 새로 생기므로 이미 있으면 그대로 쓴다
      const photo = await Store.getPhoto(pid);
      if (!photo || !photo.blob || photo.kind === 'video') continue; // 이 기기에 없는 사진은 뺀다
      const blob = await Photo.forShare(photo.blob);
      const { error } = await db().storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: true, cacheControl: '31536000' });
      if (error) throw friendly(error);
      pathOf.set(pid, path);
    }
    const data = pack(recipe, lists, pathOf, { withMemo, withCooked, cooked, withStars });
    const { data: row, error } = await db().from('shared_recipes')
      .upsert({ owner: user.id, local_id: recipe.id, title: recipe.name.slice(0, 100), summary: (recipe.summary || '').slice(0, 500), cover: data.cover, data }, { onConflict: 'owner,local_id' })
      .select(MINE_COLS)
      .single();
    if (error) throw friendly(error);
    const used = new Set(pathOf.values());
    const extra = [...have].filter((p) => !used.has(p));
    if (extra.length) await removeFiles(extra).catch(() => {}); // 빠진 사진 정리. 실패해도 공유는 된다
    forget();
    return row;
  }

  // 공유 그만두기: 서버에서 글과 사진을 지운다.
  async function unpublish(localId) {
    const user = await me();
    const { error } = await db().from('shared_recipes').delete().eq('owner', user.id).eq('local_id', localId);
    if (error) throw friendly(error);
    await removeFiles(await listFolder(`${user.id}/${localId}`));
    forget();
  }

  // 내가 공유한 것을 모두 지운다(저장 위치를 "이 기기에만"으로 바꿀 때, 계정을 지울 때). 지운 개수
  async function removeAll() {
    const user = await Sync.currentUser();
    if (!user) return 0;
    if (!navigator.onLine) throw new UserError('인터넷이 연결되어 있을 때 지울 수 있습니다.');
    const list = [...(await mine({ fresh: true })).values()];
    const { error } = await db().from('shared_recipes').delete().eq('owner', user.id);
    if (error) throw friendly(error);
    const { data: folders, error: e2 } = await db().storage.from(BUCKET).list(user.id, { limit: 1000 });
    if (e2) throw friendly(e2);
    for (const f of folders) await removeFiles(await listFolder(`${user.id}/${f.name}`));
    forget();
    return list.length;
  }

  // ---------- 게시판 읽기 ----------

  const clean = (q) => String(q || '').replace(/[%_,()*\\]/g, ' ').trim().slice(0, 40);

  // 공유된 조리법 목록. { rows, more }
  // q: 이름·한 줄 소개·요리 종류·맛 스타일에서 찾는다. mineOnly: 내가 공유한 것만
  // sort: 'popular'(별점 평균 3.5 이상을 먼저, 그 안에서 조회수 많은 순) / 'new'(최신순) / 'stars'(별점순)
  const SORTS = ['popular', 'new', 'stars'];
  async function feed({ q = '', page = 0, mineOnly = false, sort = 'new', owner = '' } = {}) {
    let query = db().from('shared_feed')
      .select('id, owner, local_id, title, summary, cover, views, updated_at, author, cuisine:data->>cuisine, cooked:data->>cooked, author_stars:data->>authorStars, allow_rating, rating_avg, rating_count, comment_count, popular');
    if (sort === 'popular') query = query.order('popular', { ascending: false }).order('views', { ascending: false });
    if (sort === 'stars') query = query.order('rating_avg', { ascending: false, nullsFirst: false }).order('rating_count', { ascending: false });
    query = query.order('updated_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE);
    const word = clean(q).toLowerCase();
    if (word) query = query.ilike('search', `%${word}%`);
    if (owner) query = query.eq('owner', owner); // 한 사람이 공유한 레시피만
    if (mineOnly) {
      const user = await Sync.currentUser();
      if (!user) return { rows: [], more: false };
      query = query.eq('owner', user.id);
    }
    const { data, error } = await query;
    if (error) throw friendly(error);
    return { rows: data.slice(0, PAGE), more: data.length > PAGE };
  }

  // 냉장고 재료로 찾기: 최근 공유된 레시피 300개를 카드에 쓸 값과 재료 목록만(조리 순서 없이) 받는다
  async function ingredientFeed() {
    const { data, error } = await db().from('shared_feed')
      .select('id, owner, local_id, title, summary, cover, views, updated_at, author, cuisine:data->>cuisine, cooked:data->>cooked, allow_rating, rating_avg, rating_count, comment_count, popular, ingredients:data->ingredients')
      .order('updated_at', { ascending: false }).limit(300);
    if (error) throw friendly(error);
    return data.map((r) => ({ ...r, ingredients: Array.isArray(r.ingredients) ? r.ingredients : [] }));
  }

  async function get(id) {
    const { data, error } = await db().from('shared_feed').select('*').eq('id', id).maybeSingle();
    if (error) throw friendly(error);
    return data;
  }

  // 조회수 올리기(한 사람이 하루에 한 번, 내 글은 안 셈). 새 조회수. 로그인하지 않았으면 그대로
  async function view(id) {
    if (!(await Sync.currentUser())) return null;
    const { data, error } = await db().rpc('shared_view', { rid: id });
    if (error) return null;
    return data;
  }

  const photoUrl = (path) => (path ? db().storage.from(BUCKET).getPublicUrl(path).data.publicUrl : null);

  // 게시판의 줄을 화면에 그릴 조리법 모양으로. 요리 종류·맛 스타일은 이름표 목록을 따로 만든다.
  function toRecipe(row) {
    const d = row.data || {};
    const steps = (d.steps || []).map((s) => ({ ...s, photoIds: s.photos || [], videos: [] }));
    const recipe = Model.normalize({
      id: row.id, name: d.name || row.title, summary: d.summary || '', cuisineId: d.cuisine ? 'c' : '',
      styleIds: (d.styles || []).map((_, i) => `s${i}`), minutes: d.minutes, difficulty: d.difficulty, servings: d.servings,
      ingredients: d.ingredients, links: d.links, steps, coverPhotoId: d.cover || '', memo: d.memo || '', source: d.source || null,
    });
    const lists = { cuisines: d.cuisine ? [{ id: 'c', name: d.cuisine }] : [], styles: (d.styles || []).map((name, i) => ({ id: `s${i}`, name })) };
    return { recipe, lists };
  }

  // 내 목록에 담기: 사진을 받아 내 기기에 새 조리법으로 저장한다. 원작자를 적어 둔다.
  async function copyToMine(row) {
    if (!navigator.onLine) throw new UserError('인터넷이 연결되어 있을 때 담을 수 있습니다.');
    const { recipe } = toRecipe(row);
    const d = row.data || {};
    const lists = await Store.getLists();
    const pick = async (key, name) => {
      if (!name) return '';
      const found = lists[key].find((x) => x.name === name);
      // 내 목록에 없는 이름(작성자가 직접 만든 항목)은 내 목록에 새로 만들지 않는다. 요리 종류는 기타, 맛 스타일은 뺀다.
      if (found) return found.id;
      return key === 'cuisines' && lists.cuisines.some((x) => x.id === 'cuisine-etc') ? 'cuisine-etc' : '';
    };
    const cuisineId = await pick('cuisines', d.cuisine);
    const styleIds = [];
    for (const name of d.styles || []) styleIds.push(await pick('styles', name));
    const photos = [];
    const idOf = new Map();
    for (const path of [recipe.coverPhotoId, ...recipe.steps.flatMap((s) => s.photoIds)].filter(Boolean)) {
      if (idOf.has(path)) continue;
      try {
        const res = await fetch(photoUrl(path));
        if (!res.ok) continue;
        const blob = await res.blob();
        const id = Store.newId();
        photos.push({ id, blob, thumb: await Photo.thumbOf(blob).catch(() => null) });
        idOf.set(path, id);
      } catch (err) { /* 사진 하나를 못 받아도 글은 담는다 */ }
    }
    const mapId = (p) => idOf.get(p) || null;
    const copy = {
      ...recipe,
      id: undefined, createdAt: undefined, updatedAt: undefined, favorite: false,
      cuisineId, styleIds: styleIds.filter(Boolean),
      coverPhotoId: mapId(recipe.coverPhotoId) || '',
      steps: recipe.steps.map((s) => ({ title: s.title, text: s.text, uses: s.uses, links: s.links, videos: [], photoIds: s.photoIds.map(mapId).filter(Boolean) })),
      source: { sharedId: row.id, author: row.author || '', title: row.title, at: new Date().toISOString() },
    };
    delete copy.id; delete copy.createdAt; delete copy.updatedAt;
    return Store.saveRecipe(copy, photos);
  }

  // ---------- 별점과 댓글 ----------
  // 별점: 공유된 레시피 모두를 합쳐 한 사람이 하루(한국 시간)에 한 번. 그날 준 별점은 그날 안에 바꿀 수 있다.
  // 내 글에는 줄 수 없다. 규칙은 서버 함수(shared_rate)가 지킨다.

  const koreaDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

  function rateError(err) {
    const msg = String((err && err.message) || err || '');
    if (/rating once a day/i.test(msg)) return new UserError('별점은 모든 레시피를 합쳐 하루에 한 번만 줄 수 있습니다. 내일 다시 해 주세요.');
    if (/cannot rate own/i.test(msg)) return new UserError('내가 공유한 레시피에는 별점을 줄 수 없습니다.');
    if (/rating closed/i.test(msg)) return new UserError('작성자가 이 레시피의 별점을 받지 않기로 했습니다.');
    if (/comment limit/i.test(msg)) return new UserError('댓글은 하루에 50개까지 쓸 수 있습니다.');
    if (/row-level security|violates/i.test(msg)) return new UserError('지금은 할 수 없습니다. 작성자가 막았거나 공유를 그만둔 레시피일 수 있습니다.');
    if (/could not find the function|shared_rating|shared_comment/i.test(msg)) return new UserError('별점·댓글 서버 준비가 아직 안 됐습니다. 운영자에게 알려 주세요.');
    return friendly(err);
  }

  // 오늘 별점을 준 레시피의 id. 없으면 null
  async function ratedToday() {
    const user = await Sync.currentUser();
    if (!user) return null;
    const { data, error } = await db().from('shared_rating_days').select('recipe').eq('rater', user.id).eq('day', koreaDay()).maybeSingle();
    if (error) return null;
    return data ? data.recipe : null;
  }

  // 평가 목록. order: 'new'(기록 순) / 'high'(별점 높은 순) / 'low'(낮은 순)
  async function ratings(rid, order = 'new') {
    let query = db().from('shared_rating_list').select('rater, stars, cooked, updated_at, rater_name, show_name').eq('recipe', rid);
    if (order === 'high') query = query.order('stars', { ascending: false });
    if (order === 'low') query = query.order('stars', { ascending: true });
    query = query.order('updated_at', { ascending: false }).limit(300);
    const { data, error } = await query;
    if (error) throw rateError(error);
    return data;
  }

  // 내가 이 레시피에 준 별점 줄. 없으면 null
  async function myRating(rid) {
    const user = await Sync.currentUser();
    if (!user) return null;
    const { data, error } = await db().from('shared_rating_list').select('stars, cooked, updated_at, show_name').eq('recipe', rid).eq('rater', user.id).maybeSingle();
    if (error) return null;
    return data;
  }

  // 별점 주기. cooked: 내가 요리한 횟수를 함께 보여줄 때 그 수, 아니면 null
  async function rate(rid, stars, cooked = null, showName = false) {
    await me();
    const { error } = await db().rpc('shared_rate', { rid, stars, cooked, show_name: Boolean(showName) });
    if (error) throw rateError(error);
  }

  async function unrate(rid) {
    await me();
    const { error } = await db().rpc('shared_unrate', { rid });
    if (error) throw rateError(error);
  }

  // 내 목록에 담은 이 레시피를 몇 번 요리했는지(담은 것이 여러 개면 합친다)
  async function cookedOfCopy(rid) {
    const copies = (await Store.listRecipes()).filter((r) => r.source && r.source.sharedId === rid);
    let n = 0;
    for (const r of copies) n += await cookedCount(r.id);
    return { copied: copies.length > 0, cooked: n };
  }

  async function comments(rid) {
    const { data, error } = await db().from('shared_comment_list').select('id, author, body, created_at, author_name, by_owner')
      .eq('recipe', rid).order('created_at', { ascending: true }).limit(300);
    if (error) throw rateError(error);
    return data;
  }

  async function addComment(rid, body) {
    const user = await me();
    const text = String(body || '').trim();
    if (!text) throw new UserError('댓글 내용을 써 주세요.');
    if (text.length > 500) throw new UserError('댓글은 500자까지 쓸 수 있습니다.');
    const { error } = await db().from('shared_comments').insert({ recipe: rid, author: user.id, body: text });
    if (error) throw rateError(error);
  }

  async function deleteComment(id) {
    await me();
    const { error } = await db().from('shared_comments').delete().eq('id', id);
    if (error) throw rateError(error);
  }

  // 내 공유 글에서 별점·댓글을 받을지
  async function setAllow(localId, { rating, comments: allowComments }) {
    const user = await me();
    const patch = {};
    if (rating !== undefined) patch.allow_rating = Boolean(rating);
    if (allowComments !== undefined) patch.allow_comments = Boolean(allowComments);
    const { error } = await db().from('shared_recipes').update(patch).eq('owner', user.id).eq('local_id', localId);
    if (error) throw friendly(error);
    forget();
  }

  // ---------- 신고·차단·숨기기 (08 SQL) ----------
  const REPORT_REASONS = [['spam', '스팸·광고'], ['abuse', '욕설·혐오'], ['sexual', '음란·폭력'], ['privacy', '개인정보 노출'], ['copyright', '남의 글·사진 도용'], ['other', '기타']];
  const needLogin = async (what) => {
    if (!navigator.onLine) throw new UserError('인터넷이 연결되어 있을 때 할 수 있습니다.');
    const user = await Sync.currentUser();
    if (!user) throw new UserError(`${what}하려면 먼저 로그인해 주세요.`);
    return user;
  };
  // kind: 'recipe' | 'comment'. 돌려주는 값: { hidden } (이 신고로 3명이 차서 가려졌는지)
  async function report(kind, target, reason, note = '') {
    await needLogin('신고');
    const { data, error } = await db().rpc('shared_report', { kind, target, reason, note: String(note || '').slice(0, 200) });
    if (error) throw friendly(error);
    return data || { hidden: false };
  }
  async function block(userId) {
    await needLogin('차단');
    const { error } = await db().from('user_blocks').insert({ blocked: userId });
    if (error && !/duplicate|already exists/i.test(error.message)) throw friendly(error);
  }
  async function unblock(userId) {
    await needLogin('차단 해제');
    const { error } = await db().from('user_blocks').delete().eq('blocked', userId);
    if (error) throw friendly(error);
  }
  async function blocks() {
    await needLogin('차단 목록을 보');
    const { data, error } = await db().from('my_blocks').select('blocked, nickname, created_at').order('created_at', { ascending: false });
    if (error) throw friendly(error);
    return data;
  }
  async function hide(recipeId) {
    await needLogin('숨기기');
    const { error } = await db().from('hidden_recipes').insert({ recipe: recipeId });
    if (error && !/duplicate|already exists/i.test(error.message)) throw friendly(error);
  }
  async function unhide(recipeId) {
    await needLogin('다시 보이기');
    const { error } = await db().from('hidden_recipes').delete().eq('recipe', recipeId);
    if (error) throw friendly(error);
  }
  async function hiddenList() {
    await needLogin('숨긴 레시피를 보');
    const { data, error } = await db().from('my_hidden_recipes').select('recipe, title, created_at').order('created_at', { ascending: false });
    if (error) throw friendly(error);
    return data;
  }
  // 신고 관리(운영자와 앱 주인 계정)
  async function isModerator() {
    if (!navigator.onLine || !(await Sync.currentUser())) return false;
    const { data, error } = await db().rpc('is_moderator');
    return !error && data === true;
  }
  async function modReports() {
    const { data, error } = await db().rpc('mod_reports');
    if (error) throw friendly(error);
    return data || [];
  }
  async function modResolve(kind, target, action) {
    const { error } = await db().rpc('mod_resolve', { kind, target, action });
    if (error) throw friendly(error);
  }

  // 서버 사용량(운영자와 앱 주인 계정만 받는다. 다른 사람과 07 SQL을 실행하기 전에는 null)
  async function serverUsage() {
    if (!navigator.onLine || !(await Sync.currentUser())) return null;
    const { data, error } = await db().rpc('server_usage');
    return error ? null : data;
  }

  // 쉐프 등급: Map(사용자 id => 별 수, 없으면 0). 07 SQL을 실행하기 전이면 모두 0. 5분 동안 기억한다.
  const chefCache = new Map();
  let chefAt = 0;
  async function chefLevels(ids) {
    if (Date.now() - chefAt > 5 * 60 * 1000) { chefCache.clear(); chefAt = Date.now(); }
    const want = [...new Set(ids.filter((id) => id && !chefCache.has(id)))];
    if (want.length) {
      const { data, error } = await db().from('chef_levels').select('user_id, stars').in('user_id', want);
      if (error) return new Map();
      want.forEach((id) => chefCache.set(id, 0));
      data.forEach((r) => chefCache.set(r.user_id, r.stars));
    }
    return new Map(ids.map((id) => [id, chefCache.get(id) || 0]));
  }

  return {
    PAGE, cookedCount, mine, statusOf, publish, unpublish, removeAll, feed, ingredientFeed, get, view, photoUrl, toRecipe, copyToMine, forget,
    SORTS, koreaDay, ratedToday, ratings, myRating, rate, unrate, cookedOfCopy, comments, addComment, deleteComment, setAllow, serverUsage, chefLevels,
    REPORT_REASONS, report, block, unblock, blocks, hide, unhide, hiddenList, isModerator, modReports, modResolve,
    _test: { pack, clean },
  };
})();
