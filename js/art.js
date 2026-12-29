'use strict';
/*
 * 그림 담당. 요리 종류·맛 스타일 기본 사진(img/items/)과 뽑기 캐릭터.
 * 캐릭터 그림은 이 앱을 위해 새로 그린 것이다. 사용자가 고른 사진이 있으면 그 사진을 쓴다(저장소 meta의 itemImages).
 */
const Art = (() => {
  // 기본 목록의 id와 사진(img/items/). 사진은 Pexels의 무료 사진을 정사각형으로 작게 줄인 것이다.
  const PHOTO = (key) => `img/items/${key}.jpg`;
  const BY_ID = {
    'cuisine-korean': 'korean', 'cuisine-chinese': 'chinese', 'cuisine-japanese': 'japanese', 'cuisine-western': 'western',
    'cuisine-snack': 'snack', 'cuisine-sea': 'sea', 'cuisine-dessert': 'dessert', 'cuisine-etc': 'etc',
    'style-spicy': 'spicy', 'style-hot': 'hot', 'style-soup': 'soup', 'style-fried': 'fried',
    'style-light': 'light', 'style-sweet': 'sweet', 'style-cool': 'cool', 'style-hearty': 'hearty',
  };
  // 사용자가 새로 만든 항목도 이름이 비슷하면 어울리는 사진을 쓴다.
  const BY_NAME = [
    [/한식|한국/, 'korean'], [/중식|중국/, 'chinese'], [/일식|일본|초밥|스시/, 'japanese'],
    [/양식|서양|파스타|이탈리/, 'western'], [/분식|떡볶이/, 'snack'], [/동남아|베트남|태국|쌀국수/, 'sea'],
    [/디저트|케이크|빵/, 'dessert'], [/매운|매콤|칼칼/, 'spicy'], [/얼큰/, 'hot'], [/국|탕|찌개/, 'soup'],
    [/튀김|바삭/, 'fried'], [/담백|건강|가벼/, 'light'], [/달|단맛|스위트/, 'sweet'],
    [/시원|냉|차가/, 'cool'], [/든든|고기|밥/, 'hearty'],
  ];

  // 항목 그림 주소. custom: 사용자가 고른 사진 { 항목 id: 데이터 주소 }
  function itemImage(item, custom = {}) {
    if (custom[item.id]) return custom[item.id];
    if (BY_ID[item.id]) return PHOTO(BY_ID[item.id]);
    const hit = BY_NAME.find(([re]) => re.test(item.name));
    return PHOTO(hit ? hit[1] : 'etc');
  }

  // 사용자 사진 정리: 작은 사진 데이터 주소만 남긴다.
  function cleanImages(v) {
    const out = {};
    if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
    for (const [id, url] of Object.entries(v)) {
      if (typeof url === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(url) && url.length < 400000) out[id] = url;
    }
    return out;
  }

  // ---------- 캐릭터: 강아지 "단추" (사용자의 강아지를 캐릭터로 그림) ----------
  // 황갈색 털, 짙은 주둥이, 이마의 하얀 점, 하얀 턱과 발끝, 크고 뾰족한 귀(오른쪽은 옆으로 기울어짐), 말린 꼬리,
  // 분홍 꽃무늬 누빔 조끼(흰 테두리). 몸·앞다리·뒷다리는 한 덩어리(dg-body)로 함께 움직인다.
  // 털 결은 아래 fur()가 정해진 순서의 난수로 짧은 선을 만들어 그린다(매번 같은 모양).
  function rng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // (cx, cy) 둘레 타원 안에 털 n개. dir: 'out'은 가운데에서 바깥으로, 'down'은 아래로 결을 낸다.
  function fur(cx, cy, rx, ry, n, color, opts = {}) {
    const { width = 1.3, len = 6, dir = 'out', seed = 1, opacity = 0.55 } = opts;
    const r = rng(seed);
    let d = '';
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2;
      const k = Math.sqrt(r());
      const x = cx + Math.cos(a) * rx * k;
      const y = cy + Math.sin(a) * ry * k;
      const ang = dir === 'down' ? Math.PI / 2 + (r() - 0.5) * 0.6 : Math.atan2(y - cy, x - cx) + (r() - 0.5) * 0.5;
      const l = len * (0.6 + r() * 0.7);
      const x2 = x + Math.cos(ang) * l;
      const y2 = y + Math.sin(ang) * l;
      const qx = (x + x2) / 2 + (r() - 0.5) * 2;
      const qy = (y + y2) / 2 + (r() - 0.5) * 2;
      d += `M${x.toFixed(1)} ${y.toFixed(1)}Q${qx.toFixed(1)} ${qy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    }
    return `<path d="${d}" stroke="${color}" stroke-width="${width}" fill="none" stroke-linecap="round" opacity="${opacity}"/>`;
  }
  // 꽃 한 송이(꽃잎 5장)
  const flower = (x, y, c, s = 2) => [0, 72, 144, 216, 288].map((deg) => {
    const a = (deg * Math.PI) / 180;
    return `<circle cx="${(x + Math.cos(a) * s).toFixed(1)}" cy="${(y + Math.sin(a) * s).toFixed(1)}" r="${(s * 0.75).toFixed(1)}" fill="${c}"/>`;
  }).join('') + `<circle cx="${x}" cy="${y}" r="${(s * 0.6).toFixed(1)}" fill="#fff3c4"/>`;
  const FLOWERS = [[84, 176, '#ffd75e'], [108, 166, '#7d8ce0'], [150, 172, '#ffd75e'], [78, 204, '#fff'], [158, 200, '#7d8ce0'],
    [96, 226, '#ffd75e'], [146, 226, '#fff'], [120, 212, '#7d8ce0'], [136, 160, '#fff'], [70, 188, '#7d8ce0'], [166, 214, '#ffd75e']]
    .map(([x, y, c]) => flower(x, y, c)).join('');
  const QUILT = Array.from({ length: 12 }, (_, i) => `<path d="M${40 + i * 14} 150 l70 90 M${40 + i * 14} 240 l70 -90"/>`).join('');

  const CHARACTER = `
    <svg class="chef-svg dog" viewBox="0 0 240 262" aria-hidden="true">
      <defs>
        <radialGradient id="dg-fur" cx="45%" cy="28%" r="80%"><stop offset="0" stop-color="#ecbd85"/><stop offset=".55" stop-color="#d79d60"/><stop offset="1" stop-color="#b07438"/></radialGradient>
        <linearGradient id="dg-side" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8d5a2b" stop-opacity=".45"/><stop offset=".25" stop-color="#8d5a2b" stop-opacity="0"/><stop offset=".75" stop-color="#8d5a2b" stop-opacity="0"/><stop offset="1" stop-color="#8d5a2b" stop-opacity=".5"/></linearGradient>
        <radialGradient id="dg-cream" cx="50%" cy="30%" r="70%"><stop offset="0" stop-color="#fdf3e6"/><stop offset="1" stop-color="#e9cfac"/></radialGradient>
        <linearGradient id="dg-muzzle" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c59a72"/><stop offset=".35" stop-color="#7d5f4e"/><stop offset=".8" stop-color="#47362e"/><stop offset="1" stop-color="#3a2c26"/></linearGradient>
        <radialGradient id="dg-iris" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#7a4a2a"/><stop offset=".6" stop-color="#3a2114"/><stop offset="1" stop-color="#140a06"/></radialGradient>
        <radialGradient id="dg-nose" cx="40%" cy="30%" r="80%"><stop offset="0" stop-color="#4a3a36"/><stop offset=".5" stop-color="#1a1312"/><stop offset="1" stop-color="#0b0807"/></radialGradient>
        <linearGradient id="dg-ear" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a8705a"/><stop offset="1" stop-color="#e5b29a"/></linearGradient>
        <linearGradient id="dg-vest" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f8a3b5"/><stop offset=".6" stop-color="#ec7f98"/><stop offset="1" stop-color="#d9637f"/></linearGradient>
        <linearGradient id="dg-carrot" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb04a"/><stop offset=".5" stop-color="#ff7d14"/><stop offset="1" stop-color="#d2540a"/></linearGradient>
        <linearGradient id="dg-paw" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d79d60"/><stop offset=".55" stop-color="#f3e6d6"/><stop offset="1" stop-color="#e6d4bf"/></linearGradient>
        <clipPath id="dg-vestclip"><path d="M74 172 C82 150 158 150 166 172 L172 226 C150 242 90 242 68 226 Z"/></clipPath>
      </defs>
      <ellipse class="chef-shadow" cx="120" cy="254" rx="76" ry="8" fill="#000" opacity=".16"/>
      <g class="dg-hop">
        <g class="dg-tail">
          <path d="M162 226 C196 228 216 196 200 172 C188 156 164 166 172 186" stroke="#c48546" stroke-width="20" fill="none" stroke-linecap="round"/>
          <path d="M162 226 C196 228 216 196 200 172 C188 156 164 166 172 186" stroke="#e3b27a" stroke-width="8" fill="none" stroke-linecap="round" opacity=".7"/>
          ${fur(196, 196, 16, 26, 18, '#9c6531', { seed: 7, len: 6, width: 1.1, opacity: 0.35 })}
          <path d="M174 184 C170 174 180 168 188 174" stroke="#f6e3c8" stroke-width="7" fill="none" stroke-linecap="round"/>
        </g>
        <g class="dg-body">
          <path d="M56 250 C38 246 36 212 60 198 C78 190 94 208 90 230 C88 246 76 252 56 250 Z" fill="url(#dg-fur)"/>
          <path d="M184 250 C202 246 204 212 180 198 C162 190 146 208 150 230 C152 246 164 252 184 250 Z" fill="url(#dg-fur)"/>
          ${fur(64, 224, 18, 20, 20, '#a86d36', { seed: 3, width: 1.1, opacity: 0.3 })}${fur(176, 224, 18, 20, 20, '#a86d36', { seed: 4, width: 1.1, opacity: 0.3 })}${fur(66, 214, 12, 10, 14, '#f6d6a8', { seed: 5, opacity: 0.55 })}${fur(174, 214, 12, 10, 14, '#f6d6a8', { seed: 6, opacity: 0.55 })}
          <path d="M74 242 C62 206 66 168 94 146 L146 146 C174 168 178 206 166 242 Z" fill="url(#dg-fur)"/>
          <path d="M74 242 C62 206 66 168 94 146 L146 146 C174 168 178 206 166 242 Z" fill="url(#dg-side)"/>
          <path d="M94 140 C100 164 140 164 146 140 C152 162 142 182 120 186 C98 182 88 162 94 140 Z" fill="url(#dg-cream)"/>
          ${fur(120, 164, 22, 16, 34, '#fffaf2', { seed: 11, len: 6, dir: 'down', width: 1.4, opacity: 0.85 })}
          <g class="dg-vest">
            <path d="M74 172 C82 150 158 150 166 172 L172 226 C150 242 90 242 68 226 Z" fill="url(#dg-vest)"/>
            <g clip-path="url(#dg-vestclip)" stroke="#c9536f" stroke-width="1.2" opacity=".45" fill="none">${QUILT}</g>
            <g clip-path="url(#dg-vestclip)">${FLOWERS}
              <path d="M68 180 C72 210 76 228 92 238 L68 238 Z" fill="#a8405c" opacity=".25"/><path d="M172 180 C168 210 164 228 148 238 L172 238 Z" fill="#a8405c" opacity=".25"/>
            </g>
            <path d="M84 160 C100 174 140 174 156 160" stroke="#fff7f3" stroke-width="5.5" fill="none" stroke-linecap="round"/>
            <path d="M68 226 C90 242 150 242 172 226" stroke="#fff7f3" stroke-width="5.5" fill="none" stroke-linecap="round"/>
          </g>
          <g class="dg-legs">
            <path d="M96 186 C91 206 91 226 93 244 L115 244 C117 226 117 206 113 186 Z" fill="url(#dg-fur)"/>
            <path d="M127 186 C123 206 123 226 125 244 L147 244 C149 226 149 206 144 186 Z" fill="url(#dg-fur)"/>
            <path d="M97 192 C95 210 95 228 96 240 M143 192 C145 210 145 228 144 240" stroke="#9c6531" stroke-width="2.4" fill="none" opacity=".5" stroke-linecap="round"/>
            ${fur(104, 214, 7, 22, 12, '#b07438', { seed: 21, dir: 'down', len: 6, width: 1.1, opacity: 0.32 })}${fur(136, 214, 7, 22, 12, '#b07438', { seed: 22, dir: 'down', len: 6, width: 1.1, opacity: 0.32 })}${fur(103, 212, 4, 20, 8, '#f6d6a8', { seed: 23, dir: 'down', len: 6, opacity: 0.6 })}${fur(137, 212, 4, 20, 8, '#f6d6a8', { seed: 24, dir: 'down', len: 6, opacity: 0.6 })}
            <path d="M94 188 q10 -9 21 0 M126 188 q10 -9 21 0" stroke="#fff7f3" stroke-width="5" fill="none" stroke-linecap="round"/>
            <path d="M90 246 C90 236 118 236 118 246 C118 252 90 252 90 246 Z" fill="url(#dg-paw)"/>
            <path d="M122 246 C122 236 150 236 150 246 C150 252 122 252 122 246 Z" fill="url(#dg-paw)"/>
            <path d="M99 243 v6 M104 242 v7 M109 243 v6 M131 243 v6 M136 242 v7 M141 243 v6" stroke="#bfa98f" stroke-width="1.3" stroke-linecap="round"/>
          </g>
          <ellipse cx="54" cy="250" rx="15" ry="6" fill="url(#dg-paw)"/><ellipse cx="186" cy="250" rx="15" ry="6" fill="url(#dg-paw)"/>
          <path d="M48 248 v4 M54 247 v5 M60 248 v4 M180 248 v4 M186 247 v5 M192 248 v4" stroke="#bfa98f" stroke-width="1.2" stroke-linecap="round"/>
        </g>
        <g class="dg-head">
          <g class="dg-ear left">
            <path d="M80 74 C70 50 62 26 66 6 C84 10 104 32 112 52 Z" fill="url(#dg-fur)" stroke="#a46a34" stroke-width="1.5"/>
            <path d="M84 66 C77 46 72 30 73 16 C85 21 99 37 105 52 Z" fill="url(#dg-ear)"/>
            ${fur(88, 42, 9, 18, 14, '#fff1e0', { seed: 31, len: 5, width: 1, opacity: 0.7 })}
          </g>
          <g class="dg-ear right">
            <path d="M128 52 C138 32 160 14 184 12 C184 36 174 58 162 78 Z" fill="url(#dg-fur)" stroke="#a46a34" stroke-width="1.5"/>
            <path d="M136 52 C146 37 163 25 177 22 C176 40 168 55 159 68 Z" fill="url(#dg-ear)"/>
            ${fur(160, 40, 12, 14, 14, '#fff1e0', { seed: 32, len: 5, width: 1, opacity: 0.7 })}
          </g>
          <path d="M70 96 C70 58 96 44 120 44 C144 44 170 58 170 96 C170 122 156 140 140 148 C132 152 108 152 100 148 C84 140 70 122 70 96 Z" fill="url(#dg-fur)"/>
          <path d="M70 96 C70 58 96 44 120 44 C144 44 170 58 170 96 C170 122 156 140 140 148 C132 152 108 152 100 148 C84 140 70 122 70 96 Z" fill="url(#dg-side)"/>
          ${fur(120, 66, 40, 18, 30, '#b07438', { seed: 41, len: 5, width: 1.1, opacity: 0.3 })}${fur(118, 60, 30, 12, 26, '#f6d6a8', { seed: 44, len: 5, width: 1.2, opacity: 0.55 })}
          ${fur(82, 118, 12, 16, 22, '#f4d4a8', { seed: 42, len: 7, width: 1.6, opacity: 0.8 })}${fur(158, 118, 12, 16, 22, '#f4d4a8', { seed: 43, len: 7, width: 1.6, opacity: 0.8 })}
          <path d="M70 112 l-6 6 l8 0 l-5 7 l9 -2 M170 112 l6 6 l-8 0 l5 7 l-9 -2" stroke="#d79d60" stroke-width="3" fill="#d79d60" stroke-linejoin="round"/>
          <path d="M110 60 q9 -10 19 -3 q-7 2 -9 8 q-5 -4 -10 -5z" fill="#fffaf2"/>
          <g class="dg-brows"><ellipse cx="99" cy="80" rx="13" ry="5" fill="#8d5a2b" opacity=".35"/><ellipse cx="141" cy="80" rx="13" ry="5" fill="#8d5a2b" opacity=".35"/>
            <path d="M88 81 q10 -7 21 -2 M131 79 q11 -5 21 2" stroke="#6e4220" stroke-width="2.4" fill="none" stroke-linecap="round"/></g>
          <g class="dg-eye left">
            <path d="M87 92 C91 82 109 82 113 92 C109 101 91 101 87 92 Z" fill="#1a100b"/>
            <circle cx="100" cy="91.5" r="7.6" fill="url(#dg-iris)"/><circle cx="100" cy="91.5" r="4" fill="#070403"/>
            <g class="dg-pupil"><circle cx="103.5" cy="87.5" r="2.8" fill="#fff"/><circle cx="96.5" cy="95" r="1.2" fill="#fff" opacity=".8"/></g>
            <path d="M88 96 q12 8 24 0" stroke="#8d5a2b" stroke-width="1.4" fill="none" opacity=".6"/>
          </g>
          <g class="dg-eye right">
            <path d="M127 92 C131 82 149 82 153 92 C149 101 131 101 127 92 Z" fill="#1a100b"/>
            <circle cx="140" cy="91.5" r="7.6" fill="url(#dg-iris)"/><circle cx="140" cy="91.5" r="4" fill="#070403"/>
            <g class="dg-pupil"><circle cx="143.5" cy="87.5" r="2.8" fill="#fff"/><circle cx="136.5" cy="95" r="1.2" fill="#fff" opacity=".8"/></g>
            <path d="M128 96 q12 8 24 0" stroke="#8d5a2b" stroke-width="1.4" fill="none" opacity=".6"/>
          </g>
          <path class="dg-wink" d="M128 93 q12 -10 24 0" stroke="#1a100b" stroke-width="4" fill="none" stroke-linecap="round"/>
          <path d="M97 106 C100 95 140 95 143 106 C149 127 138 147 120 149 C102 147 91 127 97 106 Z" fill="url(#dg-muzzle)"/>
          ${fur(120, 118, 18, 10, 18, '#2e221d', { seed: 51, len: 4, width: .9, opacity: 0.35 })}
          <g fill="#2a1e1a"><circle cx="104" cy="122" r=".9"/><circle cx="101" cy="126" r=".9"/><circle cx="106" cy="127" r=".9"/><circle cx="136" cy="122" r=".9"/><circle cx="139" cy="126" r=".9"/><circle cx="134" cy="127" r=".9"/></g>
          <ellipse cx="120" cy="148" rx="15" ry="5.5" fill="#f3ebe2"/>
          <g class="dg-mouth-open"><path d="M105 128 C108 147 132 147 135 128 C128 134 112 134 105 128 Z" fill="#3a1418"/>
            <g class="dg-tongue"><path d="M111 134 C108 152 114 163 120 163 C126 163 132 152 129 134 Z" fill="#ff8fa0" stroke="#e3687e" stroke-width="1"/><path d="M120 138 v18" stroke="#e3687e" stroke-width="1.2"/></g>
            <path class="chef-drool" d="M124 160 q4 8 2 14 q-3 5 -6 0 q-1 -6 4 -14z" fill="#a6dcff" stroke="#6bbcef" stroke-width="1"/>
          </g>
          <path class="dg-mouth" d="M120 123 v5 M105 130 C111 136 117 135 120 128 C123 135 129 136 135 130" stroke="#1e1410" stroke-width="2.2" fill="none" stroke-linecap="round"/>
          <g class="dg-nose">
            <path d="M107 109 C107 100 133 100 133 109 C133 118 126 122 120 123 C114 122 107 118 107 109 Z" fill="url(#dg-nose)"/>
            <path d="M111 113 q3 -3 6 0 M123 113 q3 -3 6 0" stroke="#000" stroke-width="2.2" fill="none" stroke-linecap="round"/>
            <ellipse cx="115" cy="104.5" rx="4.5" ry="2" fill="#fff" opacity=".45"/>
          </g>
          <g stroke="#2a1e1a" stroke-width="1" stroke-linecap="round" opacity=".55"><path d="M98 124 l-24 -4 M98 129 l-24 2"/><path d="M142 124 l24 -4 M142 129 l24 2"/></g>
        </g>
        <g class="dg-carrot">
          <g class="dg-leaf"><path d="M92 131 C76 118 66 114 60 118 C66 126 78 130 90 133 Z" fill="#3fa14a"/><path d="M92 133 C76 134 64 140 60 148 C70 150 80 142 92 135 Z" fill="#4cb356"/><path d="M92 132 C80 126 68 124 60 132 C70 136 80 136 92 134 Z" fill="#2f8a3a"/></g>
          <path d="M92 124 Q130 125 160 132 Q130 139 92 140 Q86 132 92 124 Z" fill="url(#dg-carrot)"/>
          <path d="M104 126 l2 5 M118 126 l2 5 M132 128 l1 4 M110 139 l2 -4 M126 138 l1 -4 M142 136 l1 -3" stroke="#c4500a" stroke-width="1.6" stroke-linecap="round"/>
          <path d="M96 128 Q126 127 150 130" stroke="#ffd59a" stroke-width="2.4" fill="none" opacity=".7" stroke-linecap="round"/>
        </g>
        <g class="dg-bark"><text x="176" y="118" font-size="24" font-weight="800" fill="#1f6b40" stroke="#fff" stroke-width="4" paint-order="stroke">멍!</text>
          <path d="M168 128 l10 2 M166 138 l10 6" stroke="#1f6b40" stroke-width="3" stroke-linecap="round"/></g>
      </g>
      <g class="dg-hearts"><path class="heart h1" d="M196 58 c-4 -8 -14 -4 -10 4 l10 10 l10 -10 c4 -8 -6 -12 -10 -4z" fill="#ff6f8f"/><path class="heart h2" d="M44 46 c-3 -6 -11 -3 -8 3 l8 8 l8 -8 c3 -6 -5 -9 -8 -3z" fill="#ff8fa8"/></g>
    </svg>`;

  return { itemImage, cleanImages, CHARACTER };
})();
