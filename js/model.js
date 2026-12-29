'use strict';
/*
 * 조리법 형식.
 *   조리법: { ..., summary(한 줄 소개), links: [{ url, title }] }
 *   재료: { id, name, qty(숫자 또는 null), unit, group(묶음 이름, 없으면 "") }
 *   단계: { title, text, photoIds: [], uses: [{ ingredientId, qty, unit }], links: [{ url, title }], videos: [{ id, phrase }] }
 *   영상(videos)은 설명 글 중 phrase를 누르면 재생된다. 영상 파일은 사진과 같은 저장 칸에 있다.
 * 예전 형식(재료 { name, amount }, 단계 { text, photoId })은 normalize가 새 형식으로 바꾼다.
 * 단계에 양을 적은 재료는 전체 양을 단계 양의 합으로 계산한다.
 */
const Model = (() => {
  const isText = (v) => typeof v === 'string';
  const qtyOrNull = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
  const MAX_LINKS = 10;
  const MAX_VIDEOS = 3;

  // 참고 링크. http, https 주소만 남긴다.
  const isUrl = (v) => isText(v) && v.length <= 500 && /^https?:\/\/\S+$/i.test(v);
  const normalizeLinks = (v) => (Array.isArray(v) ? v : [])
    .filter((l) => l && isUrl(l.url))
    .slice(0, MAX_LINKS)
    .map((l) => ({ url: l.url, title: isText(l.title) ? l.title.slice(0, 80) : '' }));

  // 유튜브 주소에서 영상 번호를 꺼낸다. 유튜브가 아니면 null
  function youtubeId(url) {
    let u;
    try { u = new URL(url); } catch (_) { return null; }
    const host = u.hostname.replace(/^(www|m|music)\./, '');
    let id = null;
    if (host === 'youtu.be') id = u.pathname.split('/')[1];
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const m = /^\/(?:shorts|embed|live|v)\/([^/?#]+)/.exec(u.pathname);
      id = m ? m[1] : u.searchParams.get('v');
    }
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  }

  function normalizeIngredient(g, i) {
    const x = g && typeof g === 'object' ? g : {};
    const legacy = !('qty' in x) && !('unit' in x);
    const { qty, unit } = legacy ? Units.parseAmount(x.amount) : { qty: qtyOrNull(x.qty), unit: isText(x.unit) ? x.unit : '' };
    return { id: isText(x.id) && x.id ? x.id : `g${i + 1}`, name: isText(x.name) ? x.name : '', qty, unit, group: isText(x.group) ? x.group : '' };
  }

  function normalize(recipe) {
    const ingredients = (Array.isArray(recipe.ingredients) ? recipe.ingredients : []).map(normalizeIngredient);
    // 이름표(id)가 겹치면 뒤의 것을 새로 붙인다.
    const seen = new Set();
    ingredients.forEach((g, i) => {
      while (seen.has(g.id)) g.id = `${g.id}-${i + 1}`;
      seen.add(g.id);
    });
    const steps = (Array.isArray(recipe.steps) ? recipe.steps : []).map((s) => {
      const x = s && typeof s === 'object' ? s : {};
      const photoIds = Array.isArray(x.photoIds) ? x.photoIds.filter((id) => isText(id) && id)
        : isText(x.photoId) && x.photoId ? [x.photoId] : [];
      const uses = (Array.isArray(x.uses) ? x.uses : [])
        .filter((u) => u && seen.has(u.ingredientId))
        .map((u) => ({ ingredientId: u.ingredientId, qty: qtyOrNull(u.qty), unit: isText(u.unit) ? u.unit : '' }));
      const videos = (Array.isArray(x.videos) ? x.videos : [])
        .filter((v) => v && isText(v.id) && v.id)
        .slice(0, MAX_VIDEOS)
        .map((v) => ({ id: v.id, phrase: isText(v.phrase) ? v.phrase.slice(0, 60) : '' }));
      return {
        title: isText(x.title) ? x.title : '', text: isText(x.text) ? x.text : '', photoIds: [...new Set(photoIds)], uses, links: normalizeLinks(x.links), videos,
      };
    });
    return { ...recipe, summary: isText(recipe.summary) ? recipe.summary : '', links: normalizeLinks(recipe.links), ingredients, steps };
  }

  // 저장 칸(photos)에 있어야 하는 사진과 영상의 id
  const photoIds = (recipe) => [recipe.coverPhotoId, ...recipe.steps.flatMap((s) => [...(s.photoIds || []), ...(s.videos || []).map((v) => v.id)])].filter(Boolean);

  // 재료 하나의 전체 양. 단계에 양을 적었으면 그 합(auto), 아니면 재료 칸에 적은 양
  function total(recipe, g) {
    const parts = recipe.steps.flatMap((s) => s.uses.filter((u) => u.ingredientId === g.id && u.qty != null));
    if (parts.length) return { auto: true, parts: Units.sum(parts) };
    return { auto: false, parts: [{ qty: g.qty, unit: g.unit }] };
  }

  const partsText = (parts, factor = 1) => parts.map((p) => Units.text(p.qty, p.unit, factor)).filter(Boolean).join(' + ');

  function ingredientText(recipe, g, factor = 1) {
    return partsText(total(recipe, g).parts, factor);
  }

  return { normalize, photoIds, total, partsText, ingredientText, youtubeId, isUrl, MAX_LINKS, MAX_VIDEOS };
})();
