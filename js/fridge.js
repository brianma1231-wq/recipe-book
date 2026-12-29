'use strict';
/*
 * 나의 냉장고: 냉장고 재료와 조리법 재료 맞춰 보기.
 * 양은 단위가 제각각이라 비교하지 않고, 이름만 맞춘다.
 *
 * 이름 맞추기
 * - 띄어쓰기, 괄호 안 글, 기호는 빼고 비교한다. "대파(흰 부분)" → "대파"
 * - 같으면 맞음.
 * - 한쪽이 다른 쪽 끝에 붙으면 맞음(두 글자 이상). "진간장"과 "간장", "다진마늘"과 "마늘"
 * - 한쪽이 다른 쪽 앞에 붙고 뒤에 두 글자 이상 더 있으면 맞음. "돼지고기"와 "돼지고기 앞다리살"
 *   (뒤에 한 글자만 붙는 "고추"와 "고추장"은 다른 재료로 본다)
 */
const Fridge = (() => {
  // "기본 양념은 늘 있음"을 켜면 냉장고에 없어도 있는 것으로 친다. 물은 늘 있는 것으로 친다.
  const STAPLES = ['소금', '설탕', '후추', '후춧가루', '간장', '진간장', '국간장', '식용유', '참기름', '들기름', '깨', '통깨', '참깨', '식초'];
  const ALWAYS = ['물'];

  const norm = (name) => String(name || '').toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
    .replace(/[^0-9a-z\u3131-\u318e\uac00-\ud7a3]/g, '');

  function same(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    const [short, long] = a.length <= b.length ? [a, b] : [b, a];
    if (short.length < 2) return false;
    if (long.endsWith(short)) return true;
    return long.startsWith(short) && long.length - short.length >= 2;
  }

  // 조리법의 재료 이름 목록(겹친 이름은 한 번만). ingredients: [{ name }]
  function names(ingredients) {
    const out = [];
    const seen = new Set();
    for (const g of ingredients || []) {
      const n = norm(g && g.name);
      if (!n || seen.has(n)) continue;
      seen.add(n);
      out.push(String(g.name).trim());
    }
    return out;
  }

  /*
   * 조리법 재료를 냉장고와 맞춘다.
   * pantry: [{ name, amount }], staples: 기본 양념을 늘 있음으로 칠지
   * 돌려주는 값: { have: [{ name, item, staple }], need: [이름], total }
   */
  function check(ingredients, pantry, { staples = true } = {}) {
    const items = (pantry || []).map((p) => ({ p, n: norm(p.name) })).filter((x) => x.n);
    const free = [...ALWAYS, ...(staples ? STAPLES : [])].map(norm);
    const have = [];
    const need = [];
    for (const name of names(ingredients)) {
      const n = norm(name);
      const hit = items.find((x) => same(x.n, n));
      if (hit) have.push({ name, item: hit.p, staple: false });
      else if (ALWAYS.map(norm).includes(n)) have.push({ name, item: null, staple: 'always' });
      else if (free.some((f) => f === n || (f.length >= 2 && n.endsWith(f)))) have.push({ name, item: null, staple: true });
      else need.push(name);
    }
    return { have, need, total: have.length + need.length };
  }

  /*
   * 여러 조리법 중 냉장고로 만들 수 있는 것.
   * recipes: [{ ...아무 값, ingredients }], 재료가 없는 조리법은 뺀다.
   * 돌려주는 값: { ready: [{ recipe, result }], almost: [...] } almost는 1~maxNeed개 더 필요한 것
   */
  function rank(recipes, pantry, { staples = true, maxNeed = 2 } = {}) {
    const ready = [];
    const almost = [];
    for (const recipe of recipes) {
      const result = check(recipe.ingredients, pantry, { staples });
      if (!result.total) continue;
      // 냉장고 재료를 하나도 쓰지 않는 조리법(양념만 맞은 것)은 뺀다
      if (!result.have.some((h) => h.item)) continue;
      if (!result.need.length) ready.push({ recipe, result });
      else if (result.need.length <= maxNeed) almost.push({ recipe, result });
    }
    const byUse = (a, b) => b.result.have.filter((h) => h.item).length - a.result.have.filter((h) => h.item).length;
    almost.sort((a, b) => a.result.need.length - b.result.need.length || byUse(a, b));
    ready.sort(byUse);
    return { ready, almost };
  }

  /*
   * 냉장고 재료로 찾기(내 레시피, 모두의 레시피 화면에서 쓴다).
   * must: 고른 재료 이름. 있으면 그 재료가 모두 들어간 레시피를, 없으면 바로 만들 수 있거나 1~2개만 더 있으면 되는 레시피.
   * 더 필요한 재료가 적은 순서. 돌려주는 값: [{ recipe, result }]
   */
  function find(recipes, pantry, { staples = true, must = [] } = {}) {
    const wanted = must.map(norm).filter(Boolean);
    if (!wanted.length) {
      const { ready, almost } = rank(recipes, pantry, { staples });
      return [...ready, ...almost];
    }
    const out = [];
    for (const recipe of recipes) {
      const ns = names(recipe.ingredients).map(norm);
      if (!wanted.every((w) => ns.some((n) => same(n, w)))) continue;
      out.push({ recipe, result: check(recipe.ingredients, pantry, { staples }) });
    }
    const used = (x) => x.result.have.filter((h) => h.item).length;
    return out.sort((a, b) => a.result.need.length - b.result.need.length || used(b) - used(a));
  }

  // 유통기한까지 남은 날. 오늘이면 0, 지났으면 음수. 날짜가 없으면 null
  function daysLeft(expiry, now = new Date()) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(expiry || '');
    if (!m) return null;
    const end = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
    return Math.round((end - start) / 86400000);
  }
  // 카드에 붙일 글자와 색 { text, level: 'ok' | 'soon' | 'over' }. 3일 안이면 soon
  function expiryLabel(expiry, now = new Date()) {
    const d = daysLeft(expiry, now);
    if (d == null) return null;
    if (d < 0) return { text: `${-d}일 지남`, level: 'over' };
    if (d === 0) return { text: '오늘까지', level: 'soon' };
    return { text: `D-${d}`, level: d <= 3 ? 'soon' : 'ok' };
  }
  // 냉장고 안 순서: 유통기한이 가까운 것 먼저, 날짜가 없는 것은 뒤에(새로 넣은 것 먼저)
  const byExpiry = (a, b) => (a.expiry || '9999').localeCompare(b.expiry || '9999') || b.createdAt.localeCompare(a.createdAt);
  // 내가 놓은 순서: 자리(order)가 있는 것 먼저, 자리가 없는(새로 넣은) 것은 뒤에 유통기한 순
  const hasOrder = (g) => typeof g.order === 'number' && Number.isFinite(g.order);
  const byOrder = (a, b) => (hasOrder(a) && hasOrder(b) ? a.order - b.order : hasOrder(a) ? -1 : hasOrder(b) ? 1 : 0) || byExpiry(a, b);

  // 재료 종류. 이름으로 짐작하고, 사용자가 고칠 수 있다
  const CATEGORIES = [
    { id: 'meat', icon: '🥩', name: '육류' },
    { id: 'sea', icon: '🐟', name: '해산물' },
    { id: 'veg', icon: '🥬', name: '채소' },
    { id: 'fruit', icon: '🍎', name: '과일' },
    { id: 'dairy', icon: '🥛', name: '유제품·달걀' },
    { id: 'sauce', icon: '🧂', name: '양념·소스' },
    { id: 'processed', icon: '🥫', name: '가공식품' },
    { id: 'etc', icon: '📦', name: '기타' },
  ];
  const CATEGORY_WORDS = {
    meat: '소고기 쇠고기 한우 돼지 삼겹 목살 항정 갈비 등심 안심 차돌 우삼겹 불고기 다짐육 닭 오리 양고기 베이컨 고기 육포',
    sea: '새우 오징어 생선 고등어 연어 참치 조개 바지락 굴 홍합 멸치 게 꽃게 낙지 문어 주꾸미 쭈꾸미 전복 명태 동태 갈치 꽁치 대구 북어 황태 김 미역 다시마 관자 가리비 해물',
    veg: '파 대파 쪽파 양파 마늘 생강 감자 고구마 당근 무 배추 양배추 상추 깻잎 시금치 버섯 새송이 팽이 표고 양송이 애호박 호박 오이 가지 고추 청양고추 피망 파프리카 브로콜리 콩나물 숙주 부추 미나리 토마토 방울토마토 셀러리 양상추 케일 연근 우엉 비트 옥수수 아스파라거스 채소 야채',
    fruit: '사과 배 바나나 딸기 포도 귤 오렌지 레몬 라임 키위 수박 참외 복숭아 블루베리 망고 파인애플 감 자몽 체리 아보카도 자두 과일',
    dairy: '우유 치즈 모짜렐라 파마산 버터 요거트 요구르트 생크림 크림 달걀 계란 메추리알',
    sauce: '간장 된장 고추장 쌈장 춘장 소금 설탕 식초 기름 식용유 참기름 들기름 올리브유 케첩 마요네즈 굴소스 소스 드레싱 후추 고춧가루 맛술 미림 물엿 올리고당 꿀 액젓 다시다 머스타드 와사비 카레 잼',
    processed: '햄 스팸 소시지 어묵 참치캔 캔 통조림 떡 떡볶이떡 만두 라면 면 국수 파스타 스파게티 우동 당면 두부 순두부 김치 단무지 빵 식빵 밥 즉석밥 쌀 시리얼 냉동',
  };
  // 긴 낱말부터 맞춰 본다(배추가 배보다, 고추장이 고추보다 먼저)
  const CATEGORY_LOOKUP = Object.entries(CATEGORY_WORDS)
    .flatMap(([id, words]) => words.split(' ').map((w) => [w, id]))
    .sort((a, b) => b[0].length - a[0].length);
  function guessCategory(name) {
    const n = String(name || '').replace(/\s+/g, '');
    if (!n) return 'etc';
    const hit = CATEGORY_LOOKUP.find(([w]) => n.includes(w));
    return hit ? hit[1] : 'etc';
  }
  const categoryOf = (g) => (CATEGORIES.some((c) => c.id === g.category) ? g.category : guessCategory(g.name));

  return { STAPLES, norm, same, check, rank, find, daysLeft, expiryLabel, byExpiry, byOrder, CATEGORIES, guessCategory, categoryOf };
})();
