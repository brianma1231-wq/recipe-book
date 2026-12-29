'use strict';
/*
 * 단계 영상. 영상 파일은 줄이지 않고 그대로 저장한다(브라우저에서는 영상을 줄일 수 없다).
 * 그래서 길이와 크기를 제한하고, 저장 공간이 넉넉한지 먼저 확인한다.
 * 저장소의 photos 칸에 kind: 'video'로 함께 넣는다. thumb는 첫 장면 그림(만들지 못하면 null).
 */
const Video = (() => {
  const MAX_SECONDS = 60;
  const MAX_BYTES = 100 * 1024 * 1024;
  const THUMB = 640;
  const SPARE = 30 * 1024 * 1024; // 저장한 뒤에도 남겨 둘 여유 공간

  const isVideo = (file) => /^video\//.test(file.type || '') || /\.(mov|mp4|m4v|webm|3gp)$/i.test(file.name || '');

  function sizeText(bytes) {
    if (!bytes) return '0MB';
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))}KB`;
    if (bytes < 1024 * 1024 * 1024) {
      const mb = bytes / 1024 / 1024;
      return `${mb < 10 ? Math.round(mb * 10) / 10 : Math.round(mb)}MB`;
    }
    return `${Math.round((bytes / 1024 / 1024 / 1024) * 10) / 10}GB`;
  }

  // 기기에서 이 프로그램이 더 쓸 수 있는 공간. 알 수 없으면 null
  async function room() {
    if (!navigator.storage || !navigator.storage.estimate) return null;
    try {
      const { usage = 0, quota } = await navigator.storage.estimate();
      return quota ? { usage, quota, free: Math.max(0, quota - usage) } : null;
    } catch (_) { return null; }
  }

  // 영상 정보(길이)와 첫 장면 그림. 이 기기에서 열 수 없는 형식이면 { duration: null, thumb: null }
  function inspect(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const v = document.createElement('video');
      let duration = null;
      let finished = false;
      const finish = (thumb) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        v.removeAttribute('src');
        v.load();
        URL.revokeObjectURL(url);
        resolve({ duration, thumb });
      };
      const timer = setTimeout(() => finish(null), 10000);
      v.muted = true;
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.preload = 'auto';
      v.onerror = () => finish(null);
      // 그림을 뜰 시각. 첫 장면이 까맣게 나오면(아이폰에서 화면이 아직 그려지지 않았거나 영상이 어둡게 시작) 다음 시각으로 다시 해 본다.
      let times = [];
      const seekNext = () => {
        if (!times.length) { finish(null); return; }
        v.currentTime = times.shift();
      };
      v.onloadedmetadata = async () => {
        duration = Number.isFinite(v.duration) ? v.duration : null;
        if (!v.videoWidth) { finish(null); return; }
        const d = duration || 2;
        times = [Math.min(0.5, d / 2), d * 0.3, d * 0.6];
        // 아이폰 사파리는 한 번 재생해야 장면을 그려 주는 경우가 있어, 소리 없이 잠깐 재생했다 멈춘다.
        try { await v.play(); v.pause(); } catch (_) { /* 재생이 막혀도 그림 뜨기는 해 본다 */ }
        seekNext();
      };
      const capture = () => {
        try {
          const scale = Math.min(1, THUMB / Math.max(v.videoWidth, v.videoHeight));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(v.videoWidth * scale));
          canvas.height = Math.max(1, Math.round(v.videoHeight * scale));
          const ctx = canvas.getContext('2d');
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
          // 가운데 부분의 밝기를 보고 거의 검은색이면 다른 시각으로 다시 뜬다.
          const px = ctx.getImageData(Math.floor(canvas.width / 4), Math.floor(canvas.height / 4), Math.max(1, Math.floor(canvas.width / 2)), Math.max(1, Math.floor(canvas.height / 2))).data;
          let sum = 0;
          for (let i = 0; i < px.length; i += 16) sum += px[i] + px[i + 1] + px[i + 2];
          if (sum / (px.length / 16) / 3 < 10) { seekNext(); return; }
          canvas.toBlob((blob) => finish(blob || null), 'image/jpeg', 0.8);
        } catch (_) { finish(null); }
      };
      // 옮긴 장면이 실제로 화면에 그려진 뒤에 뜬다. 신호가 오지 않는 브라우저를 위해 잠시 뒤에도 한 번 뜬다.
      v.onseeked = () => {
        let done = false;
        const once = () => { if (!done) { done = true; capture(); } };
        if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(once);
        setTimeout(once, 300);
      };
      v.src = url;
    });
  }

  // 저장하기 전에 확인하고 준비한다. pending: 아직 저장하지 않은 다른 영상들의 크기 합
  async function prepare(file, pending = 0) {
    if (!isVideo(file)) throw new UserError('영상 파일이 아닙니다. 사진 보관함에서 영상을 골라 주세요.');
    if (file.size > MAX_BYTES) {
      throw new UserError(`영상이 너무 큽니다(${sizeText(file.size)}). 영상 하나는 ${sizeText(MAX_BYTES)}까지 넣을 수 있습니다. 더 짧게 자르거나, 카메라 설정에서 화질을 720p로 낮춰 찍어 주세요.`);
    }
    const info = await inspect(file);
    if (info.duration && info.duration > MAX_SECONDS + 1) {
      throw new UserError(`영상이 ${Math.round(info.duration)}초입니다. 영상 하나는 ${MAX_SECONDS}초까지 넣을 수 있습니다. 사진 앱의 "편집"에서 필요한 부분만 잘라 주세요.`);
    }
    const space = await room();
    if (space && space.free < file.size + pending + SPARE) {
      throw new UserError(`기기 저장 공간이 부족합니다. 남은 공간 약 ${sizeText(space.free)}, 이 영상 ${sizeText(file.size)}. 기기의 공간을 비운 뒤 다시 넣어 주세요.`);
    }
    return {
      id: Store.newId(),
      kind: 'video',
      blob: file.type ? file : new Blob([file], { type: 'video/mp4' }),
      thumb: info.thumb,
      playable: Boolean(info.duration || info.thumb),
    };
  }

  // 구글 드라이브에서 받은 영상의 첫 장면 그림
  const thumbOf = async (blob) => (await inspect(blob)).thumb;

  return { prepare, isVideo, room, sizeText, thumbOf, MAX_SECONDS, MAX_BYTES };
})();
