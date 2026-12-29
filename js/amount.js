'use strict';
/*
 * 재료 양을 인분에 맞춰 바꾼다. 글자 속의 숫자만 바꾸고 나머지는 그대로 둔다.
 * 예: "200g" → "300g", "1/2컵" → "0.8컵", "2~3개" → "3~4.5개", "반 모" → "1 모"
 * "약간", "적당량"처럼 숫자가 없는 양은 그대로다.
 */
const Amount = (() => {
  // 1,000 / 1 1/2 / 1/2 / 1.5 / 맨 앞의 "반"
  const NUMBER = /\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?|^반(?=\s|$)/g;

  function read(token) {
    if (token === '반') return 0.5;
    if (token.includes('/')) {
      const [whole, frac] = token.includes(' ') ? token.split(/\s+/) : ['0', token];
      const [a, b] = frac.split('/').map(Number);
      return b ? Number(whole) + a / b : NaN;
    }
    return Number(token.replace(/,/g, ''));
  }

  // 1보다 작은 흔한 양은 분수로 쓴다(1/2큰술, 1/3개)
  const FRACTIONS = [[1 / 4, '1/4'], [1 / 3, '1/3'], [1 / 2, '1/2'], [2 / 3, '2/3'], [3 / 4, '3/4']];
  function format(v) {
    if (v > 0 && v < 1) {
      const hit = FRACTIONS.find(([f]) => Math.abs(v - f) < 0.01);
      if (hit) return hit[1];
    }
    if (v >= 1000) return Math.round(v).toLocaleString('ko-KR');
    if (v >= 10) return String(Math.round(v));
    const one = Math.round(v * 10) / 10;
    return String(one > 0 ? one : Math.round(v * 100) / 100);
  }

  function scale(text, factor) {
    if (!text || factor === 1 || !(factor > 0)) return text;
    return text.replace(NUMBER, (token) => {
      const v = read(token);
      return Number.isFinite(v) ? format(v * factor) : token;
    });
  }

  return { scale, format };
})();
