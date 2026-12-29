'use strict';
/*
 * 재료 단위. 목록, 재료 이름으로 단위 추천, 숫자 읽기, 같은 재료의 양 더하기를 맡는다.
 * 계량 기준: 1컵 = 200ml, 1큰술 = 15ml, 1작은술 = 5ml (한국 요리책에서 흔히 쓰는 기준)
 */
const Units = (() => {
  const GROUPS = [
    { label: '무게', units: ['g', 'kg'] },
    { label: '부피', units: ['ml', 'L', '컵', '큰술', '작은술', '숟가락', '국자'] },
    { label: '개수', units: ['개', '쪽', '톨', '대', '모', '장', '줄', '마리', '알', '송이', '포기', '단', '줌', '봉지', '팩', '캔', '조각', '공기'] },
    { label: '어림', units: ['꼬집', '약간', '적당량'] },
  ];
  const NOTE = {
    컵: '200ml', 큰술: '15ml', 작은술: '5ml', 숟가락: '밥숟가락', 국자: '약 100ml',
    쪽: '마늘', 톨: '통마늘', 대: '파', 모: '두부', 포기: '배추', 공기: '밥', 줌: '한 손', 꼬집: '손가락 끝',
  };
  const ALL = GROUPS.flatMap((g) => g.units);
  // 숫자 없이 쓰는 단위
  const NO_QTY = ['약간', '적당량'];
  // 서로 바꿔 더할 수 있는 단위. 값은 기준 단위(ml, g)로 바꿀 때 곱하는 수
  const FAMILY = {
    ml: { base: 'ml', big: 'L', rate: 1 }, L: { base: 'ml', big: 'L', rate: 1000 },
    컵: { base: 'ml', big: 'L', rate: 200 }, 큰술: { base: 'ml', big: 'L', rate: 15 }, 작은술: { base: 'ml', big: 'L', rate: 5 },
    g: { base: 'g', big: 'kg', rate: 1 }, kg: { base: 'g', big: 'kg', rate: 1000 },
  };

  // 재료 이름에 들어 있는 말 → 추천 단위. 긴 말부터 찾는다 (다진 마늘이 마늘보다 먼저).
  const SUGGEST = {
    '다진마늘': '큰술', '통마늘': '톨', '다진생강': '작은술', '다진파': '큰술', '마늘': '쪽', '생강': '조각',
    '대파': '대', '쪽파': '줌', '실파': '줌', '셀러리': '대', '부추': '줌', '미나리': '줌', '시금치': '줌', '깻잎': '장',
    '두부': '모', '순두부': '봉지', '달걀': '개', '계란': '개', '메추리알': '개',
    '양파': '개', '감자': '개', '고구마': '개', '당근': '개', '애호박': '개', '호박': '개', '오이': '개', '가지': '개',
    '청양고추': '개', '홍고추': '개', '풋고추': '개', '고추': '개', '피망': '개', '파프리카': '개', '토마토': '개',
    '방울토마토': '개', '레몬': '개', '라임': '개', '사과': '개', '배': '개', '바나나': '개', '아보카도': '개',
    '무': '조각', '배추': '포기', '양배추': '개', '브로콜리': '송이', '표고버섯': '개', '새송이버섯': '개',
    '팽이버섯': '봉지', '느타리버섯': '줌', '양송이버섯': '개', '버섯': '줌', '숙주': '줌', '콩나물': '줌',
    '김치': '컵', '단무지': '줄', '김': '장', '라이스페이퍼': '장', '식빵': '장', '치즈': '장', '어묵': '장',
    '베이컨': '줄', '소시지': '개', '햄': 'g', '스팸': '개', '참치': '캔', '옥수수': '캔',
    '돼지고기': 'g', '소고기': 'g', '쇠고기': 'g', '닭고기': 'g', '닭가슴살': 'g', '닭다리': '개', '삼겹살': 'g',
    '목살': 'g', '앞다리살': 'g', '등심': 'g', '안심': 'g', '다짐육': 'g', '다진고기': 'g', '고기': 'g', '닭': '마리',
    '오징어': '마리', '새우': '마리', '고등어': '마리', '꽁치': '마리', '생선': '마리', '꽃게': '마리', '낙지': '마리',
    '조개': 'g', '바지락': 'g', '홍합': 'g', '미역': '줌', '다시마': '장', '멸치': '줌', '건새우': '줌',
    '면': 'g', '국수': 'g', '소면': 'g', '스파게티': 'g', '파스타': 'g', '우동': '개', '라면': '봉지', '당면': 'g', '떡': 'g',
    '밥': '공기', '쌀': '컵', '밀가루': '컵', '부침가루': '컵', '튀김가루': '컵', '빵가루': '컵', '전분': '큰술', '녹말': '큰술',
    '물': 'ml', '우유': 'ml', '육수': 'ml', '생크림': 'ml', '두유': 'ml', '맥주': 'ml', '와인': 'ml', '얼음': '적당량',
    '진간장': '큰술', '국간장': '큰술', '간장': '큰술', '고추장': '큰술', '된장': '큰술', '쌈장': '큰술', '춘장': '큰술',
    '두반장': '큰술', '고춧가루': '큰술', '설탕': '큰술', '올리고당': '큰술', '물엿': '큰술', '꿀': '큰술', '식초': '큰술',
    '참기름': '큰술', '들기름': '큰술', '올리브유': '큰술', '식용유': '큰술', '튀김기름': '적당량', '기름': '큰술',
    '굴소스': '큰술', '케첩': '큰술', '마요네즈': '큰술', '맛술': '큰술', '미림': '큰술', '청주': '큰술', '소주': '큰술',
    '액젓': '큰술', '피시소스': '큰술', '매실청': '큰술', '깨소금': '큰술', '통깨': '큰술', '참깨': '큰술', '카레': '큰술',
    '버터': 'g', '소금': '작은술', '후추': '약간', '다시다': '작은술', '베이킹파우더': '작은술', '페페론치노': '개',
  };
  const SUGGEST_KEYS = Object.keys(SUGGEST).sort((a, b) => b.length - a.length);

  function suggest(name) {
    const n = String(name || '').replace(/\s+/g, '');
    if (!n) return '';
    const key = SUGGEST_KEYS.find((k) => n.includes(k));
    return key ? SUGGEST[key] : '';
  }

  // "1.5", "1/2", "1 1/2", "1,000", "반" → 숫자. 읽을 수 없으면 null
  function parseQty(text) {
    const t = String(text == null ? '' : text).trim();
    if (!t) return null;
    if (t === '반') return 0.5;
    let m = /^(\d+)\s+(\d+)\/(\d+)$/.exec(t);
    if (m) return Number(m[3]) ? Number(m[1]) + Number(m[2]) / Number(m[3]) : null;
    m = /^(\d+)\/(\d+)$/.exec(t);
    if (m) return Number(m[2]) ? Number(m[1]) / Number(m[2]) : null;
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$|^\d+(\.\d+)?$|^\.\d+$/.test(t)) {
      const v = Number(t.replace(/,/g, ''));
      return v > 0 ? v : null;
    }
    return null;
  }

  const WORD_NUMBER = { 한: 1, 두: 2, 세: 3, 네: 4, 반: 0.5 };
  // 예전 형식의 양 글자("200g", "반 모", "한 줌", "약간")를 숫자와 단위로 나눈다.
  // 나눌 수 없으면("2~3개") 숫자 없이 글자 전체를 단위 자리에 둔다.
  function parseAmount(text) {
    const t = String(text || '').trim();
    if (!t) return { qty: null, unit: '' };
    const m = /^(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)\s*(.*)$/.exec(t);
    if (m && !/^[~\-–]/.test(m[2])) {
      const qty = parseQty(m[1]);
      if (qty != null) return { qty, unit: m[2].trim() };
    }
    const w = /^(한|두|세|네|반)\s+(\S.*)$/.exec(t);
    if (w) return { qty: WORD_NUMBER[w[1]], unit: w[2].trim() };
    return { qty: null, unit: t };
  }

  function format(v) {
    return Amount.format(v);
  }

  // 숫자와 단위를 붙여 쓴다. 숫자가 없으면 단위 글자만 쓰고, 그 속의 숫자는 factor에 맞춰 바꾼다.
  function text(qty, unit, factor = 1) {
    if (qty == null) return Amount.scale(unit || '', factor);
    return `${format(qty * factor)}${unit || ''}`;
  }

  // 같은 재료의 여러 양을 더한다. 바꿀 수 있는 단위끼리는 맞춰 더하고, 나머지는 단위별로 나란히 둔다.
  // parts: [{ qty, unit }] → [{ qty, unit }]
  function sum(parts) {
    const order = [];
    const byKey = new Map();
    for (const p of parts) {
      if (p.qty == null) continue;
      const fam = FAMILY[p.unit];
      const key = fam ? fam.base : `=${p.unit}`;
      if (!byKey.has(key)) { byKey.set(key, { units: new Set(), total: 0, fam }); order.push(key); }
      const slot = byKey.get(key);
      slot.units.add(p.unit);
      slot.total += fam ? p.qty * fam.rate : p.qty;
    }
    return order.map((key) => {
      const slot = byKey.get(key);
      const one = [...slot.units];
      if (!slot.fam) return { qty: slot.total, unit: one[0] };
      if (one.length === 1) return { qty: slot.total / FAMILY[one[0]].rate, unit: one[0] };
      return slot.total >= 1000
        ? { qty: slot.total / 1000, unit: slot.fam.big }
        : { qty: slot.total, unit: slot.fam.base };
    });
  }

  return { GROUPS, NOTE, ALL, NO_QTY, suggest, parseQty, parseAmount, text, sum, format };
})();
