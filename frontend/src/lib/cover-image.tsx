import 'server-only';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { SITE } from '@/config/brand';
import { COVER_SIZE } from '@/lib/sise-cover';

/**
 * 시세 글·기종 가격 글의 제목 이미지 — 배경 + 휴대폰 그림 + 글 제목 + 찍고 로고.
 *
 * **AI 로 그리지 않고 코드로 그린다.** 그림 모델은 한글을 자주 틀리고, 글을 갱신할 때마다
 * 제목이 바뀌므로 매번 새로 만들어 올려야 한다. 여기서는 토큰도 들지 않는다.
 *
 * 배치는 무작위처럼 보이지만 **번호(`seed`)로 정해진다.** 정말 무작위면 새로 고칠 때마다
 * 같은 글의 그림이 바뀌고, 공유 미리보기와 화면이 달라진다.
 *
 * ⚠️ 시세표 원본 사진은 쓰지 않는다 — 매장 광고물이다.
 */

export type Device = 'bar' | 'flip' | 'fold';

type Style = React.CSSProperties;

const PALETTES = [
  { from: '#fa6038', to: '#ba3318', screen: ['#ffe6dc', '#ffa183'] },
  { from: '#2563eb', to: '#1e3a8a', screen: ['#dbeafe', '#60a5fa'] },
  { from: '#0d9488', to: '#134e4a', screen: ['#ccfbf1', '#2dd4bf'] },
  { from: '#7c3aed', to: '#4c1d95', screen: ['#ede9fe', '#a78bfa'] },
  { from: '#334155', to: '#0f172a', screen: ['#e2e8f0', '#94a3b8'] },
  { from: '#db2777', to: '#831843', screen: ['#fce7f3', '#f472b6'] },
  { from: '#15803d', to: '#14532d', screen: ['#dcfce7', '#4ade80'] },
  { from: '#b45309', to: '#78350f', screen: ['#fef3c7', '#fbbf24'] },
];
type Palette = (typeof PALETTES)[number];

const FRAME = '#111827';
const SHELL = 'linear-gradient(150deg, #f8fafc, #cbd5e1)';

let font: Promise<Buffer> | null = null;
/** 한글 2,350자만 추린 Noto Sans KR (SIL OFL). 이 글꼴이 없으면 한글이 네모로 나온다 */
const loadFont = () => (font ??= readFile(join(process.cwd(), 'public/fonts/NotoSansKR-800.ttf')));

/** 로고 심볼(`app/icon.svg` 와 같은 모양) */
function Mark({ size, box, check, style }: { size: number; box: string; check: string; style?: Style }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" style={{ transform: 'rotate(-8deg)', ...style }}>
      <rect x="6" y="6" width="52" height="52" rx="15" fill={box} />
      <path d="M20 33.5l8.5 8.5L45 24" fill="none" stroke={check} strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 카메라 렌즈 */
function Lens({ left, top, size }: { left: number; top: number; size: number }) {
  return (
    <div
      style={{
        position: 'absolute',
        left,
        top,
        width: size,
        height: size,
        borderRadius: size / 2,
        background: '#1f2937',
        border: `${Math.round(size * 0.1)}px solid #94a3b8`,
      }}
    />
  );
}

/** 기기 하나. `k` 는 크기 배율, x·y 는 가운데 위치 */
interface Placed {
  device: Device;
  back?: boolean;
  x: number;
  y: number;
  k: number;
  rotate: number;
}

/** 배율 1 일 때 크기. 회전해도 자리를 넘지 않게 배치할 때 같이 쓴다 */
function sizeOf({ device, back }: Pick<Placed, 'device' | 'back'>): [number, number] {
  if (device === 'fold') return back ? [230, 440] : [400, 440];
  if (device === 'flip') return back ? [236, 250] : [220, 500];
  return [236, 480];
}

function Phone({ item, palette, plain }: { item: Placed; palette: Palette; plain?: boolean }) {
  const { device, back, k } = item;
  const [width, height] = sizeOf(item).map((value) => Math.round(value * k));
  const n = (value: number) => Math.round(value * k);
  const screen = `linear-gradient(160deg, ${palette.screen[0]}, ${palette.screen[1]})`;
  const logo = (size: number) => !plain && <Mark size={n(size)} box={SITE.color} check="#ffffff" />;

  let inside: React.ReactNode;
  if (back && device === 'flip') {
    // 접은 플립 — 앞면에 작은 바깥 화면과 렌즈 둘
    inside = (
      <div style={{ display: 'flex', position: 'relative', width: '100%', height: '100%', borderRadius: n(30), background: SHELL }}>
        <div
          style={{ position: 'absolute', left: n(14), top: n(14), width: n(190), height: n(190), borderRadius: n(22), display: 'flex', alignItems: 'center', justifyContent: 'center', background: screen }}
        >
          {logo(74)}
        </div>
        <Lens left={n(24)} top={n(150)} size={n(44)} />
        <Lens left={n(76)} top={n(150)} size={n(44)} />
      </div>
    );
  } else if (back) {
    inside = (
      <div style={{ display: 'flex', position: 'relative', width: '100%', height: '100%', borderRadius: n(32), background: SHELL }}>
        {[0, 1, 2].map((index) => (
          <Lens key={index} left={n(20)} top={n(22 + index * 62)} size={n(52)} />
        ))}
      </div>
    );
  } else {
    inside = (
      <div
        style={{ display: 'flex', position: 'relative', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', borderRadius: n(device === 'fold' ? 24 : 32), background: screen }}
      >
        {device === 'fold' && (
          <div style={{ position: 'absolute', left: n(176), top: 0, width: n(30), height: '100%', background: 'linear-gradient(90deg, rgba(15,23,42,0), rgba(15,23,42,0.22), rgba(15,23,42,0))' }} />
        )}
        {device === 'flip' && (
          <div style={{ position: 'absolute', left: 0, top: n(226), width: '100%', height: n(30), background: 'linear-gradient(180deg, rgba(15,23,42,0), rgba(15,23,42,0.22), rgba(15,23,42,0))' }} />
        )}
        <div
          style={{ position: 'absolute', left: n(device === 'fold' ? 284 : device === 'flip' ? 93 : 101), top: n(14), width: n(16), height: n(16), borderRadius: n(8), background: FRAME }}
        />
        {/* 접히는 자리에 로고가 걸리지 않게 비켜 둔다 */}
        <div style={{ display: 'flex', ...(device === 'fold' ? { marginLeft: n(200) } : device === 'flip' ? { marginTop: n(240) } : {}) }}>{logo(96)}</div>
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'absolute',
        display: 'flex',
        left: item.x - width / 2,
        top: item.y - height / 2,
        width,
        height,
        padding: n(9),
        borderRadius: n(device === 'fold' ? 32 : 40),
        background: FRAME,
        boxShadow: '0 30px 60px rgba(0,0,0,0.35)',
        transform: `rotate(${item.rotate}deg)`,
      }}
    >
      {inside}
    </div>
  );
}

const circle = (left: number, top: number, size: number, alpha: number): Style => ({
  position: 'absolute', left, top, width: size, height: size, borderRadius: size / 2, background: `rgba(255,255,255,${alpha})`,
});
const ring = (left: number, top: number, size: number, width: number): Style => ({
  position: 'absolute', left, top, width: size, height: size, borderRadius: size / 2, border: `${width}px solid rgba(255,255,255,0.10)`,
});
const band = (left: number, width: number, alpha: number): Style => ({
  position: 'absolute', left, top: -200, width, height: 1100, background: `rgba(255,255,255,${alpha})`, transform: 'rotate(24deg)',
});

/** 배경 무늬. 휴대폰이 놓이는 쪽(`cx`)에 맞춰 움직인다 */
const BACKDROPS: ((cx: number) => Style[])[] = [
  (cx) => [circle(cx - 300, -140, 620, 0.1), circle(1080 - cx, 430, 340, 0.07)],
  (cx) => [ring(cx - 330, -10, 660, 60), ring(cx - 200, 120, 400, 40)],
  (cx) => [band(cx - 230, 150, 0.1), band(cx - 20, 70, 0.08), band(cx + 120, 200, 0.06)],
  (cx) =>
    Array.from({ length: 30 }, (_, index) => circle(cx - 215 + (index % 6) * 80, 95 + Math.floor(index / 6) * 100, 18, 0.16)),
];

/** 두 대를 어떻게 놓을지. x·y 는 휴대폰 자리(폭 500) 가운데에서 떨어진 거리 */
const POSES = [
  { a: { x: 78, y: -14, rotate: 10 }, b: { x: -78, y: 18, rotate: -7 } },
  { a: { x: -80, y: -24, rotate: -11 }, b: { x: 76, y: 26, rotate: 6 } },
  { a: { x: 84, y: -40, rotate: 4 }, b: { x: -74, y: 40, rotate: 4 } },
  { a: { x: -76, y: 30, rotate: -4 }, b: { x: 84, y: -26, rotate: 12 } },
];

/** 뒤에 놓일 기기와 앞에 놓일 기기 */
const PAIRS: [Pick<Placed, 'device' | 'back'>, Pick<Placed, 'device' | 'back'>][] = [
  [{ device: 'bar', back: true }, { device: 'fold' }],
  [{ device: 'bar' }, { device: 'flip', back: true }],
  [{ device: 'bar', back: true }, { device: 'bar' }],
  [{ device: 'fold' }, { device: 'flip', back: true }],
  [{ device: 'fold', back: true }, { device: 'flip' }],
  [{ device: 'flip' }, { device: 'bar', back: true }],
  [{ device: 'fold' }, { device: 'bar' }],
];

/** 한 기종만 그릴 때 — 그 기종의 앞뒤 */
const SAME: Record<Device, (typeof PAIRS)[number]> = {
  bar: [{ device: 'bar', back: true }, { device: 'bar' }],
  flip: [{ device: 'flip' }, { device: 'flip', back: true }],
  fold: [{ device: 'fold' }, { device: 'fold', back: true }],
};

/** 기울인 기기가 휴대폰 자리(500×630)를 넘지 않게 줄이고 안으로 민다 */
function place(kind: Pick<Placed, 'device' | 'back'>, pose: { x: number; y: number; rotate: number }, scale: number, cx: number): Placed {
  const [width, height] = sizeOf(kind);
  const angle = (Math.abs(pose.rotate) * Math.PI) / 180;
  const boxWidth = width * Math.cos(angle) + height * Math.sin(angle);
  const boxHeight = width * Math.sin(angle) + height * Math.cos(angle);
  const k = Math.min(scale, 400 / boxWidth, 560 / boxHeight);
  const roomX = Math.max(0, 236 - (boxWidth * k) / 2);
  const roomY = Math.max(0, 300 - (boxHeight * k) / 2);
  return {
    ...kind,
    k,
    rotate: pose.rotate,
    x: cx + Math.max(-roomX, Math.min(roomX, pose.x)),
    y: 315 + Math.max(-roomY, Math.min(roomY, pose.y)),
  };
}

interface Scene {
  palette: Palette;
  backdrop: Style[];
  phones: Placed[];
  /** 글자가 왼쪽이면 false */
  textRight: boolean;
  /** 로고를 넣기 전의 그림 */
  plain?: boolean;
}

/** 번호로 장면을 정한다. 번호가 1 다르면 색·기기·자리가 모두 달라져, 이어서 쓴 글끼리 겹치지 않는다 */
function sceneOf(seed: number, device?: Device): Scene {
  const textRight = seed % 2 === 1;
  const cx = textRight ? 262 : 938;
  const pose = POSES[(seed * 3 + Math.floor(seed / 8)) % POSES.length]!;
  const [behind, front] = device ? SAME[device] : PAIRS[(seed * 3) % PAIRS.length]!;
  const scale = [0.94, 1, 0.88][seed % 3]!;
  return {
    palette: PALETTES[(seed * 3) % PALETTES.length]!,
    backdrop: BACKDROPS[(seed + Math.floor(seed / 4)) % BACKDROPS.length]!(cx),
    phones: [place(behind, pose.a, scale, cx), place(front, pose.b, scale, cx)],
    textRight,
  };
}

/** 2026-12-25 에 저장한 글의 그림. 그날 글은 그대로 두기로 해서 자리와 색을 남겨 둔다 */
export function firstScene(slug: string): Scene {
  const index = [...slug].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 5;
  return {
    palette: PALETTES[index]!,
    backdrop: [circle(720, -140, 620, 0.1), circle(-120, 430, 340, 0.07)],
    phones: [
      { device: 'bar', back: true, x: 1023, y: 306, k: 1, rotate: 10 },
      { device: 'bar', x: 870, y: 336, k: 1, rotate: -7 },
    ],
    textRight: false,
    plain: true,
  };
}

export async function renderCover({ title, seed, device, scene }: { title: string; seed: number; device?: Device; scene?: Scene }) {
  const [heading = '', ...rest] = title.split(' — ');
  const sub = rest.join(' — ');
  const { palette, backdrop, phones, textRight, plain } = scene ?? sceneOf(seed, device);

  return new ImageResponse(
    (
      <div
        style={{ position: 'relative', display: 'flex', width: '100%', height: '100%', fontFamily: 'NotoKR', color: '#ffffff', background: `linear-gradient(125deg, ${palette.from}, ${palette.to})` }}
      >
        {backdrop.map((style, index) => (
          <div key={index} style={style} />
        ))}
        {phones.map((item, index) => (
          <Phone key={index} item={item} palette={palette} plain={plain} />
        ))}

        <div
          style={{ position: 'absolute', left: textRight ? 530 : 68, top: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', width: plain ? 622 : 602, height: '100%' }}
        >
          <div style={{ display: 'flex', fontSize: plain ? 74 : 72, lineHeight: 1.22, letterSpacing: -2, wordBreak: 'keep-all', textWrap: 'balance' }}>{heading}</div>
          {sub && (
            <div style={{ display: 'flex', marginTop: 26, fontSize: 35, lineHeight: 1.4, letterSpacing: -1, wordBreak: 'keep-all', textWrap: 'balance', opacity: 0.92 }}>
              {sub}
            </div>
          )}
          {plain ? (
            <div style={{ display: 'flex', marginTop: 44, fontSize: 27, opacity: 0.85 }}>{SITE.name} zzikko.co.kr</div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', marginTop: 40 }}>
              <Mark size={58} box="#ffffff" check={SITE.color} />
              <div style={{ display: 'flex', marginLeft: 14, fontSize: 38, letterSpacing: -2 }}>{SITE.name}</div>
              <div style={{ display: 'flex', marginLeft: 14, fontSize: 25, opacity: 0.85 }}>zzikko.co.kr</div>
            </div>
          )}
        </div>
      </div>
    ),
    {
      ...COVER_SIZE,
      fonts: [{ name: 'NotoKR', data: await loadFont(), weight: 800, style: 'normal' }],
      headers: { 'Cache-Control': 'public, max-age=3600' },
    },
  );
}
