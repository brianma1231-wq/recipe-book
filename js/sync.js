'use strict';
/*
 * 로그인(Supabase)과 동기화(구글 드라이브).
 *
 * 앱 서버(Supabase)에는 계정, 닉네임, 동의 기록만 둔다(supabase/02-accounts.sql).
 * 조리법 글, 사진, 먹은 기록은 이 기기나, 이용자가 고른 경우 그 사람의 구글 드라이브(drive.js)에만 둔다.
 *
 * 맞추는 항목
 *   kind 'recipe'   : 조리법 글 (사진과 영상은 drive.js가 따로 맞춘다)
 *        'listitem' : 요리 종류·맛 스타일 항목 하나 { key, name, index }
 *        'meal'     : 먹은 기록
 *        'pantry'   : 나의 냉장고 재료 (사진은 drive.js가 따로 맞춘다)
 *        'setting'  : 직접 넣은 공휴일 (id 'customHolidays') { value }
 *
 * 맞추는 방법
 * 1. 구글 드라이브에서 지난번 뒤로 바뀐 것을 받는다. 내용 요약값(sig)이 같으면 내려받지 않는다.
 * 2. 사진을 올리고 받는다.
 * 3. 이 기기에서 지난번 맞춘 뒤 바뀐 것(지난번 모습 syncSeen과 다른 것)을 보낸다. 없어진 것은 삭제 표시로 보낸다.
 * 양쪽이 다 바뀐 조리법은 더 최근에 고친 쪽을 남긴다. 지운 것은 되살리지 않는다.
 *
 * 이 기기 설정(meta)
 *   syncAccount: { backend: 'gdrive', userId, email, googleEmail } 이 기기에서 구글 드라이브를 연결한 계정
 *                (backend가 없는 것은 예전 앱 서버 임시 동기화. 더 돌리지 않고, 계정 화면에서 서버 복사본을 지우게 한다)
 *   syncSeen   : { 'recipe:id': 내용 요약값 } 지난번 맞춘 모습
 *   syncCursor : 마지막으로 받은 드라이브 고친 시각
 *   syncLast   : 마지막으로 다 맞춘 시각
 */
const Sync = (() => {
  // 공개 키(publishable)라 앱에 넣어도 된다. 남의 데이터를 막는 일은 서버 규칙이 한다.
  const SUPABASE_URL = 'https://raqwiosiculxckvnifdc.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_yZnv1vl1_WXrN9wZhXcLyA_dPPXbWKY';
  const TABLE = 'items';
  const REPEAT_MS = 3 * 60 * 1000;

  let client = null;
  function api() {
    if (!client) {
      if (!window.supabase || !window.supabase.createClient) throw new UserError('동기화 도구를 불러오지 못했습니다. 앱을 새로고침해 주세요.');
      client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', storageKey: 'recipe-book-auth' },
      });
    }
    return client;
  }

  // ---------- 상태 알리기 ----------

  // phase: 'off'(꺼짐) | 'idle'(다 맞춤) | 'syncing' | 'offline' | 'error' | 'login'(다시 로그인 필요)
  let status = { phase: 'off', message: '' };
  const listeners = new Set();
  function setStatus(phase, message = '') {
    status = { phase, message };
    listeners.forEach((cb) => { try { cb(status); } catch (err) { console.error(err); } });
  }
  const onStatus = (cb) => { listeners.add(cb); return () => listeners.delete(cb); };
  const appliedListeners = new Set();
  const onApplied = (cb) => { appliedListeners.add(cb); return () => appliedListeners.delete(cb); };

  // ---------- 오류 글 ----------

  function friendly(err) {
    const msg = String((err && (err.message || err.error_description)) || err || '');
    if (err instanceof UserError) return err;
    if (/inappropriate words/i.test(msg)) return new UserError('부적절한 표현이 있어요. 고쳐서 다시 써 주세요.');
    if (/reserved nickname/i.test(msg)) return new UserError('쓸 수 없는 닉네임입니다. 다른 닉네임을 골라 주세요.');
    if (/Invalid login credentials/i.test(msg)) return new UserError('이메일이나 비밀번호가 맞지 않습니다.');
    if (/Email not confirmed/i.test(msg)) return new UserError('가입 확인 메일의 링크를 먼저 눌러 주세요. 메일이 안 보이면 스팸함도 확인해 주세요.');
    if (/already registered|already been registered/i.test(msg)) return new UserError('이미 가입된 이메일입니다. 로그인해 주세요.');
    if (/Password should be at least|weak/i.test(msg)) return new UserError('비밀번호는 6자 이상으로 정해 주세요.');
    if (/valid email|invalid format|Unable to validate email/i.test(msg)) return new UserError('이메일 주소를 확인해 주세요.');
    if (/rate limit|For security purposes|too many/i.test(msg)) return new UserError('요청이 너무 많습니다. 잠시 뒤에 다시 시도해 주세요.');
    if (/Failed to fetch|NetworkError|Load failed|network/i.test(msg) || !navigator.onLine) return new UserError('인터넷 연결을 확인해 주세요.');
    if (/JWT|session|refresh token/i.test(msg)) return new UserError('로그인이 풀렸습니다. 다시 로그인해 주세요.');
    return new UserError(`서버에서 처리하지 못했습니다. (${msg || '알 수 없는 오류'})`);
  }

  // ---------- 로그인 ----------

  async function session() {
    try {
      const { data } = await api().auth.getSession();
      return data.session || null;
    } catch (err) {
      return null;
    }
  }

  async function currentUser() {
    const s = await session();
    return s ? { id: s.user.id, email: s.user.email } : null;
  }

  function checkInput(email, password) {
    const e = String(email || '').trim();
    if (!e || !e.includes('@')) throw new UserError('이메일 주소를 입력해 주세요.');
    if (!password || password.length < 6) throw new UserError('비밀번호는 6자 이상으로 입력해 주세요.');
    return e;
  }

  async function signIn(email, password) {
    const e = checkInput(email, password);
    const { data, error } = await api().auth.signInWithPassword({ email: e, password });
    if (error) throw friendly(error);
    return { id: data.user.id, email: data.user.email };
  }

  // 가입하면 확인 메일이 간다. 메일 링크를 누른 뒤 로그인한다.
  // consent: { terms, privacy, age14 } 모두 true여야 한다. 동의한 시각과 약관 버전을 계정 정보에 함께 남긴다.
  async function signUp(email, password, consent = {}) {
    const e = checkInput(email, password);
    if (!consent.terms || !consent.privacy || !consent.age14) throw new UserError('필수 동의 항목에 모두 동의해 주세요.');
    const web = /^https?:$/.test(location.protocol);
    const at = new Date().toISOString();
    const { data, error } = await api().auth.signUp({
      email: e, password,
      options: {
        data: { terms_version: Legal.VERSION, agreed_terms_at: at, agreed_privacy_at: at, age14_confirmed_at: at },
        ...(web ? { emailRedirectTo: location.origin + location.pathname } : {}),
      },
    });
    if (error) throw friendly(error);
    // 이미 가입된 이메일이면 서버가 오류 대신 빈 계정 정보를 돌려준다.
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new UserError('이미 가입된 이메일입니다. 로그인해 주세요.');
    }
    return { needConfirm: !data.session };
  }

  // 로그아웃해도 이 기기의 조리법은 남는다. 동기화만 멈춘다.
  async function signOut() {
    stopTimers();
    try { await api().auth.signOut({ scope: 'local' }); } catch (err) { /* 인터넷이 없어도 이 기기에서는 로그아웃 */ }
    await forget();
    setStatus('off');
  }

  async function forget() {
    await Store.setMeta('syncAccount', null);
    await Store.setMeta('syncSeen', null);
    await Store.setMeta('syncCursor', null);
    await Store.setMeta('syncLast', null);
    await Store.setMeta('profile', null);
    await Store.setMeta('driveFiles', null);
    await Drive.clearToken();
  }

  // ---------- 프로필 (닉네임, 공개 여부, 저장 위치, 동의 기록) ----------

  const RESERVED = ['비공개', '운영자', '관리자', 'admin', 'administrator', 'operator'];
  function checkNickname(raw) {
    const name = String(raw || '').trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 20) throw new UserError('닉네임은 2~20자로 정해 주세요.');
    if (!/^[0-9A-Za-z가-힣 _.-]+$/.test(name)) throw new UserError('닉네임에는 한글, 영문, 숫자, 띄어쓰기, _ . - 만 쓸 수 있습니다.');
    if (RESERVED.includes(name.toLowerCase())) throw new UserError(`"${name}"은(는) 닉네임으로 쓸 수 없습니다.`);
    return name;
  }

  // 서버에서 읽고 이 기기에도 기억한다(인터넷이 없을 때 보여주려고). 없으면 null.
  async function getProfile() {
    const user = await currentUser();
    if (!user) return null;
    try {
      const { data, error } = await api().from('profiles').select('*').eq('id', user.id).maybeSingle();
      if (error) throw error;
      await Store.setMeta('profile', data || null);
      return data || null;
    } catch (err) {
      const cached = await Store.getMeta('profile');
      if (cached && cached.id === user.id) return cached;
      throw friendly(err);
    }
  }

  async function nicknameAvailable(raw) {
    const name = checkNickname(raw);
    const { data, error } = await api().rpc('nickname_available', { name });
    if (error) throw friendly(error);
    return data === true;
  }

  // 처음 만들 때는 동의 기록을 함께 넣는다. 가입할 때 남긴 동의(계정 정보)가 없으면 지금 받은 동의를 쓴다.
  async function saveProfile({ nickname, nicknamePublic, storage, consent }) {
    const s = await session();
    if (!s) throw new UserError('먼저 로그인해 주세요.');
    const row = {};
    if (nickname !== undefined) row.nickname = checkNickname(nickname);
    if (nicknamePublic !== undefined) row.nickname_public = Boolean(nicknamePublic);
    if (storage !== undefined) {
      if (!['device', 'gdrive'].includes(storage)) throw new UserError('저장 위치를 골라 주세요.');
      row.storage = storage;
    }
    const existing = await getProfile();
    let result;
    if (existing) {
      result = await api().from('profiles').update(row).eq('id', s.user.id).select().single();
    } else {
      const meta = s.user.user_metadata || {};
      const at = new Date().toISOString();
      const signed = meta.terms_version && meta.agreed_terms_at && meta.agreed_privacy_at && meta.age14_confirmed_at;
      if (!signed && !(consent && consent.terms && consent.privacy && consent.age14)) throw new UserError('필수 동의 항목에 모두 동의해 주세요.');
      result = await api().from('profiles').insert({
        id: s.user.id, nickname_public: true, storage: 'device', ...row,
        terms_version: signed ? meta.terms_version : Legal.VERSION,
        agreed_terms_at: signed ? meta.agreed_terms_at : at,
        agreed_privacy_at: signed ? meta.agreed_privacy_at : at,
        age14_confirmed_at: signed ? meta.age14_confirmed_at : at,
      }).select().single();
    }
    if (result.error) {
      if (result.error.code === '23505') throw new UserError('이미 다른 사람이 쓰는 닉네임입니다. 다른 닉네임을 정해 주세요.');
      if (result.error.code === '23514') throw new UserError('쓸 수 없는 닉네임입니다. 다른 닉네임을 정해 주세요.');
      throw friendly(result.error);
    }
    await Store.setMeta('profile', result.data);
    return result.data;
  }

  // 가입할 때 남긴 동의 기록 등 계정 정보
  async function userMeta() {
    const s = await session();
    return (s && s.user && s.user.user_metadata) || {};
  }

  // "이 기기에만"으로 바꿀 때: 이 기기의 동기화를 끄고 앱 서버에 맞춰 둔 내 데이터를 지운다.
  async function stopAndWipe() {
    if (!navigator.onLine) throw new UserError('인터넷이 연결되어 있을 때 바꿀 수 있습니다(서버의 데이터를 지워야 해서).');
    const { error } = await api().from(TABLE).delete().neq('id', '');
    if (error) throw friendly(error);
    stopTimers();
    for (const key of ['syncAccount', 'syncSeen', 'syncCursor', 'syncLast']) await Store.setMeta(key, null);
    setStatus('off');
  }

  // 계정 삭제: 서버의 계정과 그 계정의 모든 데이터를 지운다. 이 기기의 조리법은 남는다.
  async function deleteAccount() {
    if (!navigator.onLine) throw new UserError('계정 삭제는 인터넷이 연결되어 있을 때 할 수 있습니다.');
    const s = await session();
    if (!s) throw new UserError('먼저 로그인해 주세요.');
    const { error } = await api().rpc('delete_my_account');
    if (error) throw friendly(error);
    stopTimers();
    try { await api().auth.signOut({ scope: 'local' }); } catch (err) { /* 계정이 이미 없음 */ }
    await forget();
    setStatus('off');
  }

  // ---------- 이 기기에서 켜기 ----------

  const account = () => Store.getMeta('syncAccount');

  // 켜져 있고, 로그인한 계정이 켠 계정과 같을 때만 맞춘다.
  async function activeAccount() {
    const [acc, user] = await Promise.all([account(), currentUser()]);
    if (!acc) return { acc: null, user };
    if (!user) return { acc, user: null, mismatch: false };
    return { acc, user, mismatch: user.id !== acc.userId };
  }

  // ---------- 비교용 요약값 ----------

  // 키 순서와 상관없이 같은 내용이면 같은 글자가 되게 한다(서버는 키 순서를 바꿔 돌려준다).
  function stable(v) {
    if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
    if (v && typeof v === 'object') {
      return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
    }
    return JSON.stringify(v === undefined ? null : v);
  }
  function sig(v) {
    const s = stable(v);
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619);
      h2 = Math.imul(h2 + c, 2246822519) ^ (h2 >>> 13);
    }
    return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}${s.length.toString(36)}`;
  }

  // 목록 항목은 순서(index)를 빼고 비교한다. 하나를 지워 뒤 항목 순서가 바뀌어도 다시 보내지 않게.
  const sigOf = (item) => sig(item.kind === 'listitem' ? { key: item.data.key, name: item.data.name } : item.data);

  // 이 기기의 데이터를 서버 칸 모양으로 바꾼다. key: 'kind:id'
  function localItems(snap) {
    const out = new Map();
    const put = (kind, id, data) => out.set(`${kind}:${id}`, { kind, id, data });
    // 앱이 넣은 예시(sample)는 기기마다 따로 두고 올리지 않는다
    for (const r of snap.recipes) if (!r.sample) put('recipe', r.id, r);
    for (const row of snap.lists) {
      if (row.key !== 'cuisines' && row.key !== 'styles') continue;
      row.items.forEach((x, index) => put('listitem', x.id, { key: row.key, name: x.name, index }));
    }
    for (const m of snap.meals) put('meal', m.id, m);
    for (const g of snap.pantry || []) if (!g.sample) put('pantry', g.id, g);
    if (Object.keys(snap.holidays || {}).length) put('setting', 'customHolidays', { value: snap.holidays });
    return out;
  }

  const timeOf = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? t : 0; };

  // ---------- 동기화로 이 기기에서 지워진 것 보관 (30일) ----------
  // 다른 기기에서 지운 조리법·먹은 기록이 드라이브를 거쳐 이 기기에서도 지워질 때, 실수였을 때를 대비해 따로 둔다.
  // 조리법은 사진도 함께 둔다(영상은 크기가 커서 빼고). meta 'syncTrash': [{ key, at, kind, id, name, data, photos?, meals? }]
  const TRASH_DAYS = 30;
  const TRASH_MAX = 100;
  const fresh = (list) => (list || []).filter((t) => Date.now() - Date.parse(t.at) < TRASH_DAYS * 86400000);

  async function keepRemoved(items, before) {
    if (!items.length) return;
    const at = new Date().toISOString();
    const gone = new Set(items.map((l) => `${l.kind}:${l.id}`));
    const nameOf = (recipeId) => { const r = before.get(`recipe:${recipeId}`); return r ? r.data.name || '' : ''; };
    const add = [];
    for (const l of items) {
      if (l.kind === 'recipe') {
        const photos = [];
        for (const pid of Model.photoIds(Model.normalize({ ...l.data, id: l.id }))) {
          const p = await Store.getPhoto(pid);
          if (p && p.blob && p.kind !== 'video') photos.push({ id: p.id, blob: p.blob, thumb: p.thumb || null });
        }
        // 조리법이 지워지면 그 조리법의 먹은 기록도 같이 지워진다. 함께 둔다.
        const meals = [...before.values()].filter((x) => x.kind === 'meal' && x.data.recipeId === l.id && !gone.has(`meal:${x.id}`)).map((x) => x.data);
        add.push({ key: Store.newId(), at, kind: 'recipe', id: l.id, name: l.data.name || '', data: l.data, photos, meals });
      } else if (l.kind === 'meal') {
        add.push({ key: Store.newId(), at, kind: 'meal', id: l.id, name: nameOf(l.data.recipeId), data: l.data });
      }
    }
    if (add.length) await Store.setMeta('syncTrash', [...add, ...fresh(await Store.getMeta('syncTrash'))].slice(0, TRASH_MAX));
  }

  const removedList = async () => fresh(await Store.getMeta('syncTrash'));

  // 되살리기. 되살린 것은 다음에 맞출 때 드라이브에도 다시 올라간다.
  async function restoreRemoved(key) {
    const list = await removedList();
    const t = list.find((x) => x.key === key);
    if (!t) throw new UserError('이미 되살렸거나 보관 기간(30일)이 지났습니다.');
    if (t.kind === 'recipe') {
      await Store.saveRecipe({ ...t.data, id: t.id }, t.photos || []);
      for (const m of t.meals || []) await Store.addMeal(m.recipeId, m.date, m.slot);
    } else {
      if (!(await Store.getRecipe(t.data.recipeId))) {
        throw new UserError(`이 기록의 조리법${t.name ? `("${t.name}")` : ''}이 이 기기에 없어서 되살릴 수 없습니다. 조리법을 먼저 되살려 주세요.`);
      }
      await Store.addMeal(t.data.recipeId, t.data.date, t.data.slot);
    }
    await Store.setMeta('syncTrash', list.filter((x) => x.key !== key));
    return t;
  }

  async function dropRemoved(key) {
    await Store.setMeta('syncTrash', (await removedList()).filter((x) => !key || x.key !== key));
  }

  // ---------- 맞추기 (구글 드라이브) ----------

  const isDrive = (acc) => Boolean(acc && acc.backend === 'gdrive');

  async function runOnce() {
    const { acc, user, mismatch } = await activeAccount();
    // 예전의 앱 서버 임시 동기화(backend 없음)는 더 돌리지 않는다. 계정 화면에서 서버 복사본을 지우게 한다.
    if (!isDrive(acc)) { setStatus('off'); return { skipped: 'off' }; }
    if (!navigator.onLine) { setStatus('offline'); return { skipped: 'offline' }; }
    if (!user || mismatch) { setStatus('login', '로그인이 풀렸습니다. 다시 로그인해 주세요.'); return { skipped: 'login' }; }
    if (!(await Drive.loadToken())) { setStatus('reconnect', '구글 드라이브 연결 시간이 끝났습니다.'); return { skipped: 'reconnect' }; }
    setStatus('syncing');

    const seen = { ...((await Store.getMeta('syncSeen')) || {}) };
    const cursor = await Store.getMeta('syncCursor');
    const { rows: remoteRows, newest } = await Drive.pull(cursor);
    const local = localItems(await Store.syncSnapshot());
    const before = new Map(local); // 지우기 전 모습(지워지는 것을 보관할 때 쓴다)
    const removed = []; // 드라이브에서 지움 표시가 와서 이 기기에서 지울 것

    // 1. 드라이브에서 온 것. 먼저 무엇을 받을지 정하고(내용 요약값만 보고), 받을 것만 내용을 내려받는다.
    const remote = new Map();
    for (const r of remoteRows) {
      const k = `${r.kind}:${r.id}`;
      const old = remote.get(k);
      if (!old || timeOf(r.server_at) >= timeOf(old.server_at)) remote.set(k, r);
    }
    const toApply = [];
    const take = []; // { k, r, sig } 내용을 받아서 넣을 것
    for (const [k, r] of remote) {
      const l = local.get(k);
      const wasSeen = Object.prototype.hasOwnProperty.call(seen, k);
      const localSig = l ? sigOf(l) : null;
      const localChanged = l ? localSig !== seen[k] : wasSeen; // 이 기기에서 고쳤거나 지움
      if (r.deleted) {
        if (!l) { delete seen[k]; continue; }
        // 이 기기에서 삭제 뒤에 더 고친 조리법은 남긴다(뒤에서 다시 보낸다).
        if (localChanged && r.kind === 'recipe' && timeOf(l.data.updatedAt) > timeOf(r.updated_at)) continue;
        removed.push(l);
        toApply.push({ kind: r.kind, id: r.id, deleted: true });
        local.delete(k);
        delete seen[k];
        continue;
      }
      let remoteSig = r.sig;
      if (!remoteSig) { r.data = await r.load(); remoteSig = sigOf({ kind: r.kind, id: r.id, data: r.data }); }
      if (l && localSig === remoteSig) { seen[k] = remoteSig; continue; }
      if (!l && wasSeen) continue; // 이 기기에서 지운 것: 되살리지 않고 삭제 표시를 보낸다.
      if (l && localChanged) {
        // 양쪽 다 고침: 조리법은 더 최근에 고친 쪽, 나머지는 이 기기 쪽을 남긴다.
        const remoteNewer = r.kind === 'recipe' && timeOf(r.updated_at) > timeOf(l.data.updatedAt);
        if (!remoteNewer) continue;
      }
      take.push({ k, r, sig: remoteSig });
    }
    await pool(take, 6, async (t) => { if (t.r.data === undefined) t.r.data = await t.r.load(); });
    await keepRemoved(removed, before).catch((err) => ErrorLog.add('동기화 보관', err)); // 보관에 실패해도 맞추기는 계속한다
    for (const { k, r, sig: s } of take) {
      if (r.data == null) continue; // 내용이 비어 있으면 넣지 않는다
      const item = { kind: r.kind, id: r.id, data: r.data };
      toApply.push({ ...item, deleted: false });
      local.set(k, item);
      seen[k] = s;
    }
    await Store.applySync(toApply);

    // 2. 사진: 올리고, 받고, 안 쓰는 것은 지운다(조리법 글보다 먼저 올려서 다른 기기가 글을 받을 때 사진도 있게).
    const photosIn = await Drive.syncPhotos();

    // 3. 이 기기에서 바뀐 것 보내기
    const now = new Date().toISOString();
    const outgoing = [];
    for (const [k, l] of local) {
      const s = sigOf(l);
      if (seen[k] === s) continue;
      const updated = l.kind === 'recipe' && timeOf(l.data.updatedAt) ? new Date(timeOf(l.data.updatedAt)).toISOString() : now;
      outgoing.push({ k, s, kind: l.kind, id: l.id, data: l.data, updated_at: updated, deleted: false });
    }
    for (const k of Object.keys(seen)) {
      if (local.has(k)) continue;
      const at = k.indexOf(':');
      outgoing.push({ k, s: null, kind: k.slice(0, at), id: k.slice(at + 1), data: null, updated_at: now, deleted: true });
    }
    // 일부만 올라갔어도 올라간 것은 기억한다. 못 올린 것은 다음에 다시 보낸다.
    let done;
    let failure = null;
    try {
      done = await Drive.push(outgoing);
    } catch (err) {
      done = err.done || new Set();
      failure = err;
    }
    for (const o of outgoing) {
      if (!done.has(o.k)) continue;
      if (o.deleted) delete seen[o.k];
      else seen[o.k] = o.s;
    }
    await Store.setMeta('syncSeen', seen);
    if (failure) throw failure;

    if (newest) await Store.setMeta('syncCursor', newest);
    await Store.setMeta('syncLast', new Date().toISOString());
    setStatus('idle');
    const changedCount = toApply.length + photosIn;
    if (changedCount) appliedListeners.forEach((cb) => { try { cb(changedCount); } catch (err) { console.error(err); } });
    return { received: toApply.length, photos: photosIn, sent: outgoing.length };
  }

  async function pool(items, n, work) {
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) await work(items[next++]);
    }));
  }

  // 한 번에 하나만 돈다. 도는 중에 또 부르면 끝난 뒤 한 번 더 돈다.
  let running = null;
  let again = false;
  async function syncNow() {
    if (running) { again = true; return running; }
    running = (async () => {
      let result;
      try {
        do {
          again = false;
          result = await runOnce();
        } while (again);
      } catch (err) {
        if (err instanceof Drive.NeedAuth) {
          setStatus('reconnect', err.message); // 고장이 아니라 연결 시간이 끝난 것이라 오류 기록에 남기지 않는다
          throw err;
        }
        const e = friendly(err);
        ErrorLog.add('동기화', err);
        setStatus(navigator.onLine ? 'error' : 'offline', e.message);
        throw e;
      } finally {
        running = null;
      }
      return result;
    })();
    return running;
  }
  const quietSync = () => syncNow().catch(() => {});

  // ---------- 자동으로 맞추기 ----------

  let debounce = null;
  let repeat = null;
  function soon(ms = 2000) {
    clearTimeout(debounce);
    debounce = setTimeout(quietSync, ms);
  }
  function startTimers() {
    stopTimers();
    repeat = setInterval(() => { if (document.visibilityState === 'visible') quietSync(); }, REPEAT_MS);
  }
  function stopTimers() {
    clearTimeout(debounce);
    clearInterval(repeat);
    debounce = null;
    repeat = null;
  }

  let started = false;
  async function start() {
    if (started) return;
    started = true;
    const on = async () => isDrive(await account());
    Store.onChange(() => { on().then((yes) => { if (yes) soon(); }).catch(() => {}); });
    window.addEventListener('online', () => { on().then((yes) => { if (yes) soon(500); }).catch(() => {}); });
    window.addEventListener('offline', () => { on().then((yes) => { if (yes) setStatus('offline'); }).catch(() => {}); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') on().then((yes) => { if (yes) soon(500); }).catch(() => {}); });
    if (await on()) { startTimers(); soon(300); }
  }

  // ---------- 구글 드라이브 연결 ----------

  // Drive.connect()로 출입증을 받은 뒤에 부른다. 이 기기의 맞춘 기록을 지우고 처음부터 맞춘다(같은 것은 합쳐진다).
  async function enableDrive() {
    const user = await currentUser();
    if (!user) throw new UserError('먼저 로그인해 주세요.');
    const googleEmail = await Drive.whoAmI();
    for (const key of ['syncSeen', 'syncCursor', 'syncLast', 'driveFiles']) await Store.setMeta(key, key === 'syncSeen' ? {} : null);
    await Store.setMeta('syncAccount', { backend: 'gdrive', userId: user.id, email: user.email, googleEmail, enabledAt: new Date().toISOString() });
    startTimers();
    return syncNow();
  }

  // 다시 연결: Drive.connect({ hint })로 새 출입증을 받은 뒤 부른다.
  async function reconnected() {
    startTimers();
    return syncNow();
  }

  // 연결 끊기: 이 기기에서만 끊는다. 이 기기와 구글 드라이브의 조리법은 그대로 남는다.
  async function disconnectDrive() {
    stopTimers();
    await Drive.revoke();
    for (const key of ['syncAccount', 'syncSeen', 'syncCursor', 'syncLast', 'driveFiles']) await Store.setMeta(key, null);
    setStatus('off');
  }

  // 구글 드라이브의 이 앱 데이터를 모두 지우고 연결을 끊는다. 이 기기의 조리법은 남는다.
  async function wipeDrive() {
    if (!navigator.onLine) throw new UserError('인터넷이 연결되어 있을 때 지울 수 있습니다.');
    if (running) { try { await running; } catch (err) { /* 지우기는 계속 */ } }
    stopTimers();
    const n = await Drive.wipe();
    await disconnectDrive();
    return n;
  }

  // 가입 확인 메일의 링크로 앱이 열렸을 때(?code=… 또는 ?error=…) 주소를 정리하고 알릴 말을 돌려준다.
  async function handleReturn() {
    const q = new URLSearchParams(location.search);
    if (!q.has('code') && !q.has('error') && !q.has('error_description')) return null;
    let message = '메일 확인이 끝났습니다. 이 앱에서 로그인해 주세요.';
    if (q.has('error') || q.has('error_description')) message = '메일 링크가 만료되었거나 이미 사용되었습니다. 로그인해 보고, 안 되면 다시 가입해 주세요.';
    try { await session(); } catch (err) { /* 다른 브라우저에서 연 링크면 여기서 로그인되지 않는다 */ }
    history.replaceState(null, '', location.pathname + location.hash);
    return message;
  }

  return {
    signIn, signUp, signOut, currentUser, account, activeAccount, isDrive, enableDrive, reconnected, disconnectDrive, wipeDrive, syncNow, start, handleReturn,
    getProfile, saveProfile, nicknameAvailable, checkNickname, deleteAccount, userMeta, stopAndWipe,
    onStatus, onApplied, status: () => status, friendly,
    client: api,
    removedList, restoreRemoved, dropRemoved,
    _test: { sig, localItems, api },
  };
})();
