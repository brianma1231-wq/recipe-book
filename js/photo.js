'use strict';
/* 사진을 저장하기 좋은 크기의 JPEG로 바꾼다. */
const Photo = (() => {
  const FULL = 1600; // 상세 화면용, 긴 쪽 기준 픽셀
  const THUMB = 640; // 목록용
  const SHARE = 1080; // 모두의 레시피에 올리는 사진(서버 용량을 아끼려고 더 줄인다)

  function load(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve({ img, url });
      img.onerror = () => {
        URL.revokeObjectURL(url);
        const heic = /hei[cf]$/i.test(file.name || '') || /hei[cf]/i.test(file.type || '');
        reject(new UserError(heic
          ? '아이폰 HEIC 사진은 이 브라우저에서 열 수 없습니다. JPG로 바꾼 뒤 넣어 주세요.'
          : '이 파일은 사진으로 열 수 없습니다. JPG나 PNG 사진을 골라 주세요.'));
      };
      img.src = url;
    });
  }

  // <img>로 읽어 그리면 사진에 기록된 회전 방향이 적용된다.
  function shrink(img, max, quality) {
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // 투명한 PNG의 배경
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new UserError('사진을 줄이지 못했습니다. 다른 사진으로 해 보세요.'))),
        'image/jpeg', quality);
    });
  }

  async function prepare(file) {
    const { img, url } = await load(file);
    try {
      return {
        id: Store.newId(),
        blob: await shrink(img, FULL, 0.85),
        thumb: await shrink(img, THUMB, 0.8),
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // 모두의 레시피에 올릴 사진. 장당 약 100~250KB
  async function forShare(blob) {
    const { img, url } = await load(blob);
    try {
      return await shrink(img, SHARE, 0.78);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // 구글 드라이브에서 받은 큰 사진으로 목록용 작은 사진을 만든다.
  async function thumbOf(blob) {
    const { img, url } = await load(blob);
    try {
      return await shrink(img, THUMB, 0.8);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // 요리 종류·맛 스타일 그림용: 가운데를 정사각형으로 잘라 작은 JPEG 데이터 주소로 만든다.
  async function square(file, size = 240) {
    const { img, url } = await load(file);
    try {
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
      return canvas.toDataURL('image/jpeg', 0.85);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  return { prepare, square, thumbOf, forShare };
})();
