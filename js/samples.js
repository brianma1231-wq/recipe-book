'use strict';
/*
 * 처음 쓰는 기기에 넣는 예시: 조리법 3개와 냉장고 재료 3개. 사진은 img/samples/ 에 있다.
 * 예시는 sample: true 로 표시되어 동기화와 공유에서 빠진다. 사용자가 고쳐 저장하거나 먹은 기록을 남기면 내 것이 된다.
 * 재료: [id, 이름, 양, 단위, 묶음]. 단계 uses: [재료 id, 양(없으면 null), 단위]
 */
const SAMPLE_RECIPES = [
  {
    id: 'sample-sundubu', name: '순두부찌개', summary: '보글보글 끓여 달걀 하나 톡, 얼큰한 순두부찌개',
    cuisineId: 'cuisine-korean', styleIds: ['style-hot', 'style-soup', 'style-spicy'],
    minutes: 25, difficulty: '쉬움', servings: 2, cover: 'sundubu-0',
    memo: '바지락이나 새우를 넣으면 해물 순두부찌개가 됩니다. 덜 맵게 하려면 고춧가루를 1큰술로 줄이세요.',
    ingredients: [
      ['g1', '순두부', 1, '봉(350g)', '주재료'], ['g2', '돼지고기 다짐육', 100, 'g', '주재료'], ['g3', '양파', 0.5, '개', '주재료'],
      ['g4', '애호박', 0.5, '개', '주재료'], ['g5', '대파', 0.5, '대', '주재료'], ['g6', '청양고추', 1, '개', '주재료'], ['g7', '달걀', 1, '개', '주재료'],
      ['g8', '고춧가루', 2, '큰술', '양념'], ['g9', '다진 마늘', 1, '큰술', '양념'], ['g10', '국간장', 1, '큰술', '양념'],
      ['g11', '새우젓', 1, '작은술', '양념'], ['g12', '식용유', 2, '큰술', '양념'], ['g13', '물', 400, 'ml', '양념'],
    ],
    steps: [
      { title: '재료 손질', photo: 'sundubu-1', text: '양파와 애호박은 1cm 크기로 깍둑 썰고, 대파와 청양고추는 송송 썬다.', uses: [['g3'], ['g4'], ['g5'], ['g6']] },
      { title: '고추기름 내기', photo: 'sundubu-2', text: '냄비에 식용유를 두르고 대파 절반과 고춧가루를 넣어 약불에서 1분 볶는다. 고춧가루가 타지 않게 계속 저어 준다.', uses: [['g12', 2, '큰술'], ['g8', 2, '큰술'], ['g5', 0.25, '대']] },
      { title: '고기 볶기', photo: 'sundubu-3', text: '다진 마늘과 돼지고기를 넣고 중불에서 고기 색이 변할 때까지 2분 볶는다.', uses: [['g9', 1, '큰술'], ['g2', 100, 'g']] },
      { title: '국물 끓이기', photo: 'sundubu-4', text: '물을 붓고 양파, 애호박, 국간장을 넣는다. 센 불에서 끓어오르면 중불로 줄여 5분 끓인다.', uses: [['g13', 400, 'ml'], ['g3', 0.5, '개'], ['g4', 0.5, '개'], ['g10', 1, '큰술']] },
      { title: '순두부 넣기', photo: 'sundubu-5', text: '순두부를 숟가락으로 큼직하게 떠 넣고 5분 끓인 뒤 새우젓으로 간을 맞춘다. 너무 저으면 순두부가 부서진다.', uses: [['g1', 1, '봉(350g)'], ['g11', 1, '작은술']] },
      { title: '달걀 올려 마무리', photo: 'sundubu-6', text: '달걀을 깨 넣고 청양고추와 남은 대파를 올려 1분 더 끓인다. 뚝배기째 내면 끝까지 따뜻하다.', uses: [['g7', 1, '개'], ['g6', 1, '개'], ['g5', 0.25, '대']] },
    ],
  },
  {
    id: 'sample-carbonara', name: '카르보나라 파스타', summary: '생크림 없이 노른자와 치즈로 꾸덕하게',
    cuisineId: 'cuisine-western', styleIds: ['style-hearty'],
    minutes: 20, difficulty: '보통', servings: 1, cover: 'carbonara-0',
    memo: '생크림 없이 달걀노른자와 치즈로 만드는 정통 방식입니다. 소스가 되직하면 면수를 한 숟갈씩 더 넣으세요.',
    ingredients: [
      ['g1', '스파게티', 100, 'g', '파스타'], ['g2', '소금(면 삶는 물)', 1, '큰술', '파스타'], ['g3', '베이컨', 60, 'g', '파스타'], ['g4', '올리브유', 1, '작은술', '파스타'],
      ['g5', '달걀노른자', 2, '개', '소스'], ['g6', '파르메산 치즈(간 것)', 30, 'g', '소스'], ['g7', '통후추', null, '약간', '소스'], ['g8', '면수(면 삶은 물)', 3, '큰술', '소스'],
    ],
    steps: [
      { title: '소스 만들기', photo: 'carbonara-1', text: '볼에 달걀노른자, 간 치즈 20g, 후추를 넣고 잘 섞어 둔다.', uses: [['g5', 2, '개'], ['g6', 20, 'g'], ['g7']] },
      { title: '면 삶기', photo: 'carbonara-2', text: '물 1L에 소금을 넣고 끓으면 스파게티를 봉지에 적힌 시간보다 1분 짧게 삶는다. 면 삶은 물은 버리지 말고 한 컵 남겨 둔다.', uses: [['g1', 100, 'g'], ['g2', 1, '큰술']] },
      { title: '베이컨 굽기', photo: 'carbonara-3', text: '팬에 올리브유를 두르고 1cm 폭으로 썬 베이컨을 중불에서 바삭하게 굽는다.', uses: [['g4', 1, '작은술'], ['g3', 60, 'g']] },
      { title: '불 끄고 버무리기', photo: 'carbonara-4', text: '불을 끈 팬에 면과 면수 3큰술을 넣고 섞은 뒤, 소스를 부어 빠르게 버무린다. 불을 끈 채로 해야 달걀이 익어 뭉치지 않는다.', uses: [['g8', 3, '큰술']] },
      { title: '담기', photo: 'carbonara-5', text: '접시에 담고 남은 치즈 10g과 후추를 듬뿍 뿌린다.', uses: [['g6', 10, 'g'], ['g7']] },
    ],
  },
  {
    id: 'sample-tteokbokki', name: '떡볶이', summary: '달큰하고 매콤한 국물 떡볶이',
    cuisineId: 'cuisine-snack', styleIds: ['style-spicy', 'style-sweet'],
    minutes: 20, difficulty: '쉬움', servings: 2, cover: 'tteokbokki-0',
    memo: '떡이 딱딱하면 미지근한 물에 더 오래 불리세요. 라면 사리를 넣으면 라볶이가 됩니다.',
    ingredients: [
      ['g1', '떡볶이 떡', 300, 'g', '주재료'], ['g2', '사각 어묵', 2, '장', '주재료'], ['g3', '양배추', 2, '장', '주재료'],
      ['g4', '대파', 1, '대', '주재료'], ['g5', '삶은 달걀', 2, '개', '주재료'],
      ['g6', '고추장', 2, '큰술', '양념'], ['g7', '고춧가루', 1, '큰술', '양념'], ['g8', '설탕', 1.5, '큰술', '양념'],
      ['g9', '간장', 1, '큰술', '양념'], ['g10', '다진 마늘', 0.5, '큰술', '양념'], ['g11', '물', 400, 'ml', '양념'],
    ],
    steps: [
      { title: '재료 손질', photo: 'tteokbokki-1', text: '떡은 찬물에 10분 담가 부드럽게 한다. 어묵은 세모로, 양배추는 한입 크기로, 대파는 5cm 길이로 썬다.', uses: [['g1'], ['g2'], ['g3'], ['g4']] },
      { title: '양념 끓이기', photo: 'tteokbokki-2', text: '냄비에 물을 붓고 고추장, 고춧가루, 설탕, 간장, 다진 마늘을 풀어 센 불에서 끓인다.', uses: [['g11', 400, 'ml'], ['g6', 2, '큰술'], ['g7', 1, '큰술'], ['g8', 1.5, '큰술'], ['g9', 1, '큰술'], ['g10', 0.5, '큰술']] },
      { title: '떡과 어묵 넣기', photo: 'tteokbokki-3', text: '끓어오르면 떡과 어묵을 넣고 중불에서 자주 저으며 8분 끓인다.', uses: [['g1', 300, 'g'], ['g2', 2, '장']] },
      { title: '채소 넣고 졸이기', photo: 'tteokbokki-0', text: '양배추, 대파, 삶은 달걀을 넣고 국물이 걸쭉해질 때까지 2~3분 더 졸인다.', uses: [['g3', 2, '장'], ['g4', 1, '대'], ['g5', 2, '개']] },
    ],
  },
];

// 냉장고 예시. days: 넣은 날부터 유통기한까지 남은 날
const SAMPLE_PANTRY = [
  { id: 'sample-pantry-egg', name: '달걀', qty: 10, unit: '개', days: 14, photo: 'pantry-egg', category: 'dairy' },
  { id: 'sample-pantry-greenonion', name: '대파', qty: 2, unit: '대', days: 7, photo: 'pantry-greenonion', category: 'veg' },
  { id: 'sample-pantry-bacon', name: '베이컨', qty: 200, unit: 'g', days: 10, photo: 'pantry-bacon', category: 'meat' },
];

// 예시 사진 출처. Pexels 사진은 Pexels 라이선스(출처 표시 없이 무료), 나머지는 적힌 라이선스
const SAMPLE_CREDITS = [
  ['순두부찌개', 'https://www.pexels.com/photo/8954509/'], ['채소 썰기', 'https://www.pexels.com/photo/28133547/'],
  ['고춧가루', 'https://www.pexels.com/photo/33440711/'], ['다진 돼지고기', 'https://www.pexels.com/photo/7225581/'],
  ['끓는 냄비', 'https://www.pexels.com/photo/6851934/'], ['두부', 'https://www.pexels.com/photo/4518586/'],
  ['달걀 깨 넣기', 'https://www.pexels.com/photo/6294149/'], ['카르보나라', 'https://www.pexels.com/photo/546945/'],
  ['달걀노른자', 'https://www.pexels.com/photo/4110237/'], ['스파게티 삶기', 'https://www.pexels.com/photo/10608701/'],
  ['베이컨 굽기', 'https://www.pexels.com/photo/32651605/'], ['팬에서 버무리기', 'https://www.pexels.com/photo/19158640/'],
  ['담은 파스타', 'https://www.pexels.com/photo/16167168/'], ['떡볶이', 'https://www.pexels.com/photo/958550/'],
  ['양배추 썰기', 'https://www.pexels.com/photo/16350426/'], ['고춧가루 양념', 'https://www.pexels.com/photo/36453286/'],
  ['분식집 떡볶이 (Sung Sook, CC BY 2.0)', 'https://commons.wikimedia.org/wiki/File:Korean.snacks-Tteokbokki-03.jpg'],
  ['달걀', 'https://www.pexels.com/photo/6294438/'], ['대파', 'https://www.pexels.com/photo/12355715/'], ['베이컨', 'https://www.pexels.com/photo/1927377/'],
];

const Samples = (() => {
  const KEY = 'my-recipe-book-samples'; // 'v2': 이 기기에서 예시를 이미 넣었음
  const photoId = (owner, name) => `${owner}-photo-${name}`;

  async function loadPhoto(id, name) {
    const res = await fetch(`img/samples/${name}.jpg`);
    if (!res.ok) throw new Error(`예시 사진을 받지 못했습니다 (${name}).`);
    const blob = await res.blob();
    let thumb = null;
    try { thumb = await Photo.thumbOf(blob); } catch (err) { thumb = null; }
    return { id, blob, thumb };
  }

  async function makeRecipe(s, lists, index) {
    const has = (items, id) => items.some((x) => x.id === id);
    const photos = [];
    const cover = photoId(s.id, 'cover');
    photos.push(await loadPhoto(cover, s.cover));
    const steps = [];
    for (let i = 0; i < s.steps.length; i++) {
      const st = s.steps[i];
      const id = photoId(s.id, `step${i + 1}`);
      photos.push(await loadPhoto(id, st.photo));
      steps.push({ title: st.title, text: st.text, photoIds: [id], uses: st.uses.map(([ingredientId, qty = null, unit = '']) => ({ ingredientId, qty, unit })), links: [], videos: [] });
    }
    const recipe = Model.normalize({
      id: s.id, name: s.name, summary: s.summary, links: [],
      cuisineId: has(lists.cuisines, s.cuisineId) ? s.cuisineId : null,
      styleIds: s.styleIds.filter((id) => has(lists.styles, id)),
      minutes: s.minutes, difficulty: s.difficulty, servings: s.servings, memo: s.memo,
      coverPhotoId: cover,
      createdAt: new Date(Date.UTC(2000, 0, 1) - index * 1000).toISOString(), // 등록순 목록에서 내 레시피보다 뒤에 보이게
      ingredients: s.ingredients.map(([id, name, qty, unit, group]) => ({ id, name, qty, unit, group })),
      steps,
    });
    return { recipe, photos };
  }

  const dayAfter = (n) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  // 없는 예시만 넣는다. 넣은 개수를 돌려준다.
  async function addMissing() {
    const [recipes, pantry, lists] = await Promise.all([Store.listRecipes(), Store.listPantry(), Store.getLists()]);
    const haveR = new Set(recipes.map((r) => r.id));
    const haveP = new Set(pantry.map((g) => g.id));
    let n = 0;
    for (let i = 0; i < SAMPLE_RECIPES.length; i++) {
      const s = SAMPLE_RECIPES[i];
      if (haveR.has(s.id)) continue;
      const { recipe, photos } = await makeRecipe(s, lists, i);
      await Store.saveRecipe(recipe, photos, { sample: true });
      n++;
    }
    for (const p of SAMPLE_PANTRY) {
      if (haveP.has(p.id)) continue;
      const photo = await loadPhoto(photoId(p.id, 'main'), p.photo);
      await Store.savePantry({ id: p.id, name: p.name, qty: p.qty, unit: p.unit, category: p.category, expiry: dayAfter(p.days), createdAt: new Date(Date.UTC(2000, 0, 1) - SAMPLE_PANTRY.indexOf(p) * 1000).toISOString() }, photo, { sample: true });
      n++;
    }
    return n;
  }

  // 기기마다 한 번: 없는 예시를 넣는다. 쓰던 기기도 내 레시피·재료는 그대로 두고 예시만 더한다.
  // 그 뒤 지운 예시는 다시 생기지 않는다. 'v2': 쓰던 기기에도 넣기로 바꾼 뒤의 표시(예전 'done' 기기도 한 번 넣는다).
  async function firstRun() {
    if (localStorage.getItem(KEY) === 'v2') return 0;
    const n = await addMissing();
    localStorage.setItem(KEY, 'v2');
    return n;
  }

  const isSample = (x) => Boolean(x && x.sample);
  const count = () => SAMPLE_RECIPES.length + SAMPLE_PANTRY.length;

  return { firstRun, addMissing, isSample, count };
})();
