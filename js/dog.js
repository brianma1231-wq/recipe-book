'use strict';
/*
 * 단추 캐릭터 그림 넘기기.
 * img/dangchu.jpg 에 16장면이 가로 4칸 × 세로 4줄로 들어 있다.
 *   0 앉음, 1~2 당근 발견·물기, 3 당근 물고 정면, 4~8 당근 물고 한 바퀴(앞→옆→뒤→옆→앞),
 *   9~10 당근 내려놓기, 11~14 헥헥·짖기, 15 하트
 * 캐릭터 칸(.chef)의 class 로 상황을 고른다: 평소 / excited(뽑는 중) / happy(결과).
 * 그림을 못 열면 art.js 의 그림(Art.CHARACTER)을 대신 보여준다.
 */
const Dog = (() => {
  const SHEET = 'img/dangchu.jpg';
  const TURN = [4, 5, 6, 7, 8].map((f) => [f, 190]);
  const PLAN = {
    // 당근 발견 → 물기 → 두 바퀴 → 내려놓기 → 헥헥
    idle: [[1, 450], [2, 380], [3, 500], ...TURN, ...TURN, [3, 350], [9, 380], [10, 380],
      [11, 320], [13, 260], [11, 260], [13, 260], [11, 260], [13, 320], [0, 500]],
    // 꼬리 흔들며 멍멍
    excited: [[12, 170], [14, 170]],
    // 당근 물고 정면, 꼬리 흔들기
    happy: [[3, 900], [8, 220], [3, 700], [8, 220]],
  };
  const STILL = { idle: 3, excited: 14, happy: 3 };

  let sheetOk = null; // null: 아직 모름
  const probe = new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(sheetOk = true);
    img.onerror = () => resolve(sheetOk = false);
    img.src = SHEET;
  });

  function modeOf(box) {
    if (box.classList.contains('excited')) return 'excited';
    if (box.classList.contains('happy')) return 'happy';
    return 'idle';
  }

  function show(frame, f) {
    frame.style.backgroundPosition = `${(f % 4) * 100 / 3}% ${Math.floor(f / 4) * 100 / 3}%`;
  }

  function mount(box) {
    const frame = document.createElement('div');
    frame.className = 'dog-frame';
    frame.setAttribute('role', 'img');
    frame.setAttribute('aria-label', '분홍 조끼를 입은 강아지 단추');
    box.replaceChildren(frame);
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let mode = modeOf(box);
    let step = 0;
    show(frame, still ? STILL[mode] : PLAN[mode][0][0]);
    function useFallback() { box.innerHTML = Art.CHARACTER; }
    if (sheetOk === false) { useFallback(); return; }
    probe.then((ok) => { if (!ok && frame.isConnected) useFallback(); });

    function tick() {
      if (!frame.isConnected) {
        // 화면에 붙기 전이면 잠깐 기다리고, 붙었다가 떨어지면 멈춘다.
        if (frame.dataset.seen) return;
        return setTimeout(tick, 200);
      }
      frame.dataset.seen = '1';
      const now = modeOf(box);
      if (now !== mode) { mode = now; step = 0; }
      box.dataset.dogMode = mode;
      if (still) { show(frame, STILL[mode]); return setTimeout(tick, 300); }
      const plan = PLAN[mode];
      const [f, ms] = plan[step % plan.length];
      show(frame, f);
      box.dataset.dogFrame = String(f);
      step = (step + 1) % plan.length;
      setTimeout(tick, ms);
    }
    tick();
  }

  return { mount, PLAN };
})();
