'use strict';
/*
 * 구글 드라이브 연동.
 *
 * 이용자 본인의 구글 드라이브 "앱 전용 숨김 공간"(appDataFolder)에 저장한다.
 * 권한은 drive.appdata 하나뿐이라 이 앱은 드라이브의 다른 파일을 볼 수 없다.
 * 비밀 키 없이 브라우저용 구글 로그인(Google Identity Services)으로 1시간짜리 출입증(access token)을 받는다.
 *
 * 파일 하나에 항목 하나를 담는다.
 *   글 항목: 이름 'recipe~<id>'(kind~id), 내용 JSON { data }, appProperties { kind, id, updated, del, sig }
 *            지운 항목은 파일을 지우지 않고 del '1'로 남긴다. 다른 기기가 지운 것을 알 수 있게.
 *   사진·영상: 이름 'photo~<id>', 내용 JPEG(이미 1600px로 줄인 것) 또는 영상 파일 그대로,
 *            appProperties { kind: 'photo', id, recipeId, video: '1'(영상일 때) }. 5MB가 넘으면 나눠 올리는 방식(resumable)으로 올린다.
 *
 * 이 기기 설정(meta)
 *   driveToken: { value, exp } 출입증과 끝나는 시각
 *   driveFiles: { 'kind:id': { f: 파일 id, t: 고친 시각(ms) } } 드라이브 파일 찾기용
 */
const Drive = (() => {
  // 클라이언트 ID는 공개돼도 되는 값이다(비밀 키가 아님). 쓸 수 있는 주소는 구글 클라우드에서 정한 앱 주소뿐이다.
  const CLIENT_ID = '332856010518-a0480j2ensga8jtm8hhk2mdqfctlnkl3.apps.googleusercontent.com';
  const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
  const API = 'https://www.googleapis.com/drive/v3';
  const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
  const GIS_URL = 'https://accounts.google.com/gsi/client';
  const PARALLEL = 4;
  const OVERLAP_MS = 2 * 60 * 1000; // 드라이브 목록이 조금 늦게 보여도 놓치지 않게 겹쳐서 받는다.
  const PHOTO_GRACE_MS = 60 * 60 * 1000; // 어느 조리법도 쓰지 않는 사진은 1시간이 지난 뒤에 지운다.
  const MARGIN_MS = 60 * 1000;
  let RESUMABLE_MIN = 5 * 1024 * 1024; // 이보다 크면 나눠 올리는 방식으로 올린다(영상)

  class NeedAuth extends UserError {}
  const NEED_AUTH = '구글 드라이브 연결 시간이 끝났습니다. "구글 드라이브 다시 연결"을 눌러 주세요.';

  let doFetch = (...args) => fetch(...args);

  // ---------- 출입증 ----------

  let token = null;
  const valid = (t) => Boolean(t && t.value && t.exp > Date.now() + MARGIN_MS);
  async function loadToken() {
    if (!valid(token)) {
      const saved = await Store.getMeta('driveToken');
      token = valid(saved) ? saved : null;
    }
    return token ? token.value : null;
  }
  const hasTokenNow = () => valid(token);
  async function clearToken() {
    token = null;
    await Store.setMeta('driveToken', null);
  }

  // ---------- 구글 로그인 ----------

  let gisPromise = null;
  const gisReady = () => Boolean(window.google && google.accounts && google.accounts.oauth2);
  function preload() {
    loadToken().catch(() => {});
    if (gisReady()) return Promise.resolve();
    if (!gisPromise) {
      gisPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = GIS_URL;
        s.async = true;
        s.onload = () => resolve();
        s.onerror = () => { gisPromise = null; s.remove(); reject(new UserError('구글 로그인 도구를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.')); };
        document.head.appendChild(s);
      });
    }
    return gisPromise;
  }

  // 버튼을 누른 바로 그 순간에 불러야 한다(기다린 뒤에 부르면 브라우저가 창을 막는다).
  // hint: 다시 연결할 때 쓰는 구글 계정 주소. 있으면 계정 고르기 없이 바로 끝날 수 있다.
  function connect({ hint } = {}) {
    if (!gisReady()) {
      preload().catch(() => {});
      return Promise.reject(new UserError('구글 로그인을 준비하고 있습니다. 잠시 뒤 다시 눌러 주세요.'));
    }
    return new Promise((resolve, reject) => {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPE,
        ...(hint ? { login_hint: hint } : {}),
        callback: (resp) => {
          if (!resp || resp.error) {
            reject(new UserError(resp && resp.error === 'access_denied' ? '구글 드라이브 연결을 허락하지 않았습니다.' : `구글에 연결하지 못했습니다. (${(resp && resp.error) || '알 수 없음'})`));
            return;
          }
          const granted = google.accounts.oauth2.hasGrantedAllScopes
            ? google.accounts.oauth2.hasGrantedAllScopes(resp, SCOPE)
            : String(resp.scope || '').split(' ').includes(SCOPE);
          if (!granted) { reject(new UserError('구글 드라이브 권한에 체크해야 연결됩니다. 다시 눌러서 체크해 주세요.')); return; }
          token = { value: resp.access_token, exp: Date.now() + (Number(resp.expires_in) || 3600) * 1000 };
          Store.setMeta('driveToken', token).then(() => resolve(token.value), reject);
        },
        error_callback: (err) => {
          const type = err && err.type;
          reject(new UserError(type === 'popup_closed' ? '구글 연결 창을 닫아서 연결하지 않았습니다.'
            : type === 'popup_failed_to_open' ? '구글 연결 창이 열리지 않았습니다. 브라우저의 팝업 차단을 꺼 주세요.'
              : '구글에 연결하지 못했습니다.'));
        },
      });
      client.requestAccessToken({ prompt: hint ? '' : 'consent' });
    });
  }

  // 구글에 준 권한을 거둔다. 실패해도 이 기기에서는 끊는다.
  async function revoke() {
    const t = await loadToken();
    await clearToken();
    if (t && gisReady()) {
      try { google.accounts.oauth2.revoke(t, () => {}); } catch (err) { /* 무시 */ }
    }
  }

  // ---------- 드라이브 요청 ----------

  async function call(url, opts = {}) {
    const t = await loadToken();
    if (!t) throw new NeedAuth(NEED_AUTH);
    let res;
    try {
      res = await doFetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${t}` } });
    } catch (err) {
      throw new UserError('인터넷 연결을 확인해 주세요.');
    }
    if (res.ok) return res;
    if (res.status === 401) { await clearToken(); throw new NeedAuth(NEED_AUTH); }
    let msg = '';
    let reason = '';
    try {
      const j = await res.json();
      msg = (j.error && j.error.message) || '';
      reason = (j.error && j.error.errors && j.error.errors[0] && j.error.errors[0].reason) || '';
    } catch (err) { /* 내용 없음 */ }
    let e;
    if (res.status === 404) e = new UserError('구글 드라이브에서 파일을 찾지 못했습니다.');
    else if (/storageQuota|quotaExceeded/i.test(reason + msg)) e = new UserError('구글 드라이브 저장 공간이 가득 찼습니다. 드라이브 공간을 비운 뒤 다시 맞춰 주세요.');
    else if (res.status === 429 || /rateLimit|userRateLimit/i.test(reason)) e = new UserError('구글 드라이브에 요청이 많습니다. 잠시 뒤에 다시 맞춥니다.');
    else if (res.status === 403 && /insufficient|scope|permission/i.test(reason + msg)) { await clearToken(); e = new NeedAuth('구글 드라이브 권한이 없습니다. "드라이브 다시 연결"을 누르고 권한에 체크해 주세요.'); }
    else e = new UserError(`구글 드라이브에서 처리하지 못했습니다. (${res.status}${msg ? ` ${msg}` : ''})`);
    e.status = res.status;
    throw e;
  }

  async function list(sinceIso) {
    const files = [];
    let pageToken = null;
    const q = ['trashed = false'];
    if (sinceIso) q.push(`modifiedTime > '${sinceIso}'`);
    do {
      const p = new URLSearchParams({
        spaces: 'appDataFolder', q: q.join(' and '), orderBy: 'modifiedTime', pageSize: '1000',
        fields: 'nextPageToken,files(id,name,modifiedTime,appProperties)',
      });
      if (pageToken) p.set('pageToken', pageToken);
      const j = await (await call(`${API}/files?${p}`)).json();
      files.push(...(j.files || []));
      pageToken = j.nextPageToken || null;
    } while (pageToken);
    return files;
  }

  // 정보(meta)와 내용을 한 번에 올린다. fileId가 있으면 그 파일을 고친다.
  async function upload(fileId, meta, content, type) {
    const boundary = `recipebook${Math.random().toString(36).slice(2)}`;
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${type}\r\n\r\n`,
      content,
      `\r\n--${boundary}--`,
    ]);
    const url = fileId
      ? `${UPLOAD}/files/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id,modifiedTime`
      : `${UPLOAD}/files?uploadType=multipart&fields=id,modifiedTime`;
    const res = await call(url, { method: fileId ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
    return res.json();
  }

  // 큰 파일(영상)은 먼저 올릴 자리를 받은 뒤 내용을 보낸다. 자리 주소를 못 받으면 한 번에 올린다.
  async function uploadMedia(meta, blob, type) {
    if (blob.size <= RESUMABLE_MIN) return upload(null, meta, blob, type);
    const start = await call(`${UPLOAD}/files?uploadType=resumable&fields=id,modifiedTime`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': type, 'X-Upload-Content-Length': String(blob.size) },
      body: JSON.stringify(meta),
    });
    const where = start.headers.get('Location');
    if (!where) return upload(null, meta, blob, type);
    const res = await call(where, { method: 'PUT', headers: { 'Content-Type': type }, body: blob });
    return res.json();
  }

  const download = (fileId) => call(`${API}/files/${encodeURIComponent(fileId)}?alt=media`);

  async function remove(fileId) {
    try {
      await call(`${API}/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' });
    } catch (err) {
      if (err.status !== 404) throw err;
    }
  }

  // 연결한 구글 계정 주소 (다시 연결할 때 계정 고르기를 건너뛰려고)
  async function whoAmI() {
    try {
      const j = await (await call(`${API}/about?fields=user(emailAddress)`)).json();
      return (j.user && j.user.emailAddress) || null;
    } catch (err) {
      if (err instanceof NeedAuth) throw err;
      return null;
    }
  }

  // 한 번에 n개씩 나눠서 처리한다.
  async function pool(items, n, work) {
    let next = 0;
    const lanes = Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const item = items[next++];
        await work(item);
      }
    });
    await Promise.all(lanes);
  }

  // ---------- 파일 찾기표 ----------

  const getMap = async () => ({ ...((await Store.getMeta('driveFiles')) || {}) });
  const saveMap = (map) => Store.setMeta('driveFiles', map);
  const fileTime = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? t : Date.now(); };

  // ---------- 동기화 엔진(sync.js)이 쓰는 것 ----------

  /*
   * cursor(지난번에 받은 가장 늦은 고친 시각) 뒤로 바뀐 항목을 받는다.
   * 돌려주는 줄: { kind, id, deleted, updated_at, server_at, sig, load() } 내용(data)은 필요할 때 load()로 받는다.
   */
  async function pull(cursor) {
    const map = await getMap();
    const since = cursor ? new Date(fileTime(cursor) - OVERLAP_MS).toISOString() : null;
    const files = await list(since);
    let newest = cursor || null;
    const rows = [];
    const dupes = [];
    for (const f of files) {
      const p = f.appProperties || {};
      if (!p.kind || !p.id) continue;
      const k = `${p.kind}:${p.id}`;
      const t = fileTime(f.modifiedTime);
      if (!newest || t > fileTime(newest)) newest = f.modifiedTime;
      const old = map[k];
      if (old && old.f !== f.id) {
        // 두 기기가 같은 항목을 따로 만든 경우: 늦게 고친 파일을 쓰고 다른 것은 지운다.
        if (old.t > t) { dupes.push(f.id); continue; }
        dupes.push(old.f);
      }
      map[k] = { f: f.id, t, ...(p.video === '1' ? { v: 1 } : {}) };
      if (p.kind === 'photo') continue;
      const fileId = f.id;
      rows.push({
        kind: p.kind, id: p.id, deleted: p.del === '1', updated_at: p.updated || f.modifiedTime, server_at: f.modifiedTime, sig: p.sig || null,
        load: async () => ((await (await download(fileId)).json()) || {}).data,
      });
    }
    await saveMap(map);
    await pool(dupes, PARALLEL, remove).catch(() => {}); // 못 지워도 다음에 다시 고른다
    return { rows, newest };
  }

  // rows: [{ k, s(요약값), kind, id, data, updated_at, deleted }]
  // 올린 항목의 k를 모아 돌려준다. 중간에 실패하면 오류의 done에 올린 것까지 담아 던진다.
  async function push(rows) {
    const done = new Set();
    if (!rows.length) return done;
    const map = await getMap();
    try {
      await pool(rows, PARALLEL, async (r) => {
        const ent = map[r.k];
        const meta = {
          name: `${r.kind}~${r.id}`,
          appProperties: { kind: r.kind, id: r.id, updated: r.updated_at, del: r.deleted ? '1' : '0', sig: r.s || '' },
        };
        const content = new Blob([JSON.stringify({ data: r.deleted ? null : r.data })], { type: 'application/json' });
        let res;
        try {
          res = await upload(ent && ent.f, ent ? meta : { ...meta, parents: ['appDataFolder'] }, content, 'application/json');
        } catch (err) {
          if (err.status !== 404 || !ent) throw err;
          res = await upload(null, { ...meta, parents: ['appDataFolder'] }, content, 'application/json'); // 파일이 없어졌으면 새로 만든다
        }
        map[r.k] = { f: res.id, t: fileTime(res.modifiedTime) };
        done.add(r.k);
      });
    } catch (err) {
      err.done = done;
      throw err;
    } finally {
      await saveMap(map);
    }
    return done;
  }

  // 사진 올리기, 받기, 안 쓰는 사진 지우기. 받은 사진 수를 돌려준다.
  async function syncPhotos() {
    const map = await getMap();
    const [recipes, local, pantry] = await Promise.all([Store.listRecipes(), Store.photoIndex(), Store.listPantry()]);
    const wanted = new Map(); // 사진 id → 조리법 id (냉장고 재료 사진은 'pantry:재료 id')
    for (const r of recipes) if (!r.sample) for (const id of Model.photoIds(r)) wanted.set(id, r.id); // 예시 사진은 올리지 않는다
    for (const g of pantry) if (g.photoId && !g.sample) wanted.set(g.photoId, Store.pantryOwner(g.id));
    try {
      // 1. 올리기: 이 기기에 있고 드라이브에 없는 사진과 영상
      const toUp = [...wanted.keys()].filter((id) => local.has(id) && !map[`photo:${id}`]);
      await pool(toUp, PARALLEL, async (id) => {
        const p = await Store.getPhoto(id);
        if (!p || !p.blob) return;
        const video = p.kind === 'video';
        const res = await uploadMedia({
          name: `photo~${id}`, parents: ['appDataFolder'],
          appProperties: { kind: 'photo', id, recipeId: wanted.get(id), ...(video ? { video: '1' } : {}) },
        }, p.blob, p.blob.type || (video ? 'video/mp4' : 'image/jpeg'));
        map[`photo:${id}`] = { f: res.id, t: fileTime(res.modifiedTime), ...(video ? { v: 1 } : {}) };
      });
      // 2. 받기: 조리법에 있는데 이 기기에 없고 드라이브에 있는 사진과 영상
      const toDown = [...wanted.keys()].filter((id) => !local.has(id) && map[`photo:${id}`]);
      const got = [];
      await pool(toDown, PARALLEL, async (id) => {
        try {
          const ent = map[`photo:${id}`];
          const blob = await (await download(ent.f)).blob();
          let thumb = null;
          try { thumb = ent.v ? await Video.thumbOf(blob) : await Photo.thumbOf(blob); } catch (err) { thumb = null; }
          got.push({ id, recipeId: wanted.get(id), blob, thumb, ...(ent.v ? { kind: 'video' } : {}) });
        } catch (err) {
          if (err.status === 404) { delete map[`photo:${id}`]; return; }
          throw err;
        }
      });
      if (got.length) await Store.putSyncedPhotos(got);
      // 3. 어느 조리법도 쓰지 않은 지 1시간이 넘은 사진은 드라이브에서 지운다.
      const now = Date.now();
      const unused = Object.keys(map).filter((k) => k.startsWith('photo:') && !wanted.has(k.slice(6)) && now - map[k].t > PHOTO_GRACE_MS);
      await pool(unused, PARALLEL, async (k) => { await remove(map[k].f); delete map[k]; });
      return got.length;
    } finally {
      await saveMap(map);
    }
  }

  // 드라이브의 이 앱 데이터를 모두 지운다(앱 전용 공간만).
  async function wipe() {
    const files = await list(null);
    await pool(files.map((f) => f.id), PARALLEL, remove);
    await saveMap({});
    return files.length;
  }

  return {
    CLIENT_ID, SCOPE, NeedAuth, preload, connect, revoke, hasTokenNow, loadToken, clearToken, whoAmI,
    pull, push, syncPhotos, wipe,
    _test: { setFetch: (f) => { doFetch = f; }, setResumableMin: (n) => { RESUMABLE_MIN = n; }, setToken: (value, ms = 3600 * 1000) => { token = { value, exp: Date.now() + ms }; return Store.setMeta('driveToken', token); }, list, getMap },
  };
})();
