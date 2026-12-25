import 'server-only';
import { ImageResponse } from 'next/og';
import { SITE } from '@/config/brand';
import { Lines, loadFont, Mark, PAIRS, Phone, SAME, sizeOf, type Device, type Placed } from '@/lib/cover-image';

/**
 * 블로그 원고의 **첫 그림** — 스타일 10가지.
 *
 * 색은 그 블로그의 양식 번호를 따른다(작업기 `py/blog_writer/skins.py` 의 표 색과 맞춘 것이다).
 * 스타일·기기는 원고 번호로 정해져서, 한 블로그 안에서도 글마다 다르고 새로 고쳐도 그대로다.
 *
 * 어드민 미리보기와 작업기가 **같은 주소**(`/admin/blog/drafts/:id/cover.png`)를 받는다 —
 * 작업기 쪽에서 따로 그리면 승인할 때 본 그림과 올라가는 그림이 달라진다.
 */

type Style = React.CSSProperties;

interface Theme {
  main: string;
  deep: string;
  soft: string;
  /** 어두운 바탕 위에서 눈에 띄는 색 */
  pop: string;
}

/** 양식 1~10. 차례는 `blog_profiles.skin` 번호다 — 중간에 끼워 넣지 말 것 */
const THEMES: Theme[] = [
  { main: '#2563eb', deep: '#1e3a8a', soft: '#dbeafe', pop: '#93c5fd' },
  { main: '#0d9488', deep: '#134e4a', soft: '#ccfbf1', pop: '#5eead4' },
  { main: '#4f46e5', deep: '#312e81', soft: '#e0e7ff', pop: '#a5b4fc' },
  { main: '#b91c1c', deep: '#7f1d1d', soft: '#fee2e2', pop: '#fca5a5' },
  { main: '#ea580c', deep: '#9a3412', soft: '#ffedd5', pop: '#fdba74' },
  { main: '#0369a1', deep: '#0c4a6e', soft: '#e0f2fe', pop: '#7dd3fc' },
  { main: '#334155', deep: '#0f172a', soft: '#e2e8f0', pop: '#cbd5e1' },
  { main: '#374151', deep: '#111827', soft: '#fef3c7', pop: '#fbbf24' },
  { main: '#7c3aed', deep: '#4c1d95', soft: '#ede9fe', pop: '#c4b5fd' },
  { main: '#be185d', deep: '#831843', soft: '#fce7f3', pop: '#f9a8d4' },
];

const INK = '#111827';

/** 그림에 놓을 물건. 유심 글에는 유심 카드가 들어간다 */
type Item = { device: Device; back?: boolean } | { device: 'sim' };

/** 가운데(x·y)와 높이로 놓는다 */
interface Spot {
  item: Item;
  x: number;
  y: number;
  h: number;
  /** 펼친 폴드는 옆으로 넓다. 글자를 가리는 자리면 폭을 막는다 */
  maxW?: number;
  rotate?: number;
}

const SIM = [300, 420] as const;

/** 유심 카드 — 한쪽 모서리가 잘린 카드에 금색 칩 */
function Sim({ x, y, h, rotate = 0, theme }: Omit<Spot, 'item'> & { theme: Theme }) {
  const w = (h * SIM[0]) / SIM[1];
  return (
    <svg width={w * 1.6} height={h * 1.6} viewBox="-90 -126 480 672" style={{ position: 'absolute', left: x - w * 0.8, top: y - h * 0.8 }}>
      <g transform={`rotate(${rotate} 150 210)`}>
        <path d="M34 4H204L296 96V386a30 30 0 0 1-30 30H34A30 30 0 0 1 4 386V34A30 30 0 0 1 34 4Z" fill="#ffffff" stroke={theme.main} strokeWidth="8" />
        <rect x="66" y="168" width="168" height="180" rx="26" fill="#fbbf24" />
        <path d="M66 228H122V288H66M234 228H178V288H234M122 168V348M178 168V348M122 258H178" fill="none" stroke="#b45309" strokeWidth="7" />
        <rect x="40" y="52" width="104" height="20" rx="10" fill={theme.main} />
        <rect x="40" y="88" width="64" height="16" rx="8" fill={theme.pop} />
      </g>
    </svg>
  );
}

function Put({ spot, theme }: { spot: Spot; theme: Theme }) {
  const { item, x, y, h, maxW = Infinity, rotate = 0 } = spot;
  if (item.device === 'sim') return <Sim x={x} y={y} h={h * 0.8} rotate={rotate} theme={theme} />;
  // 접은 플립은 키가 절반이라 같은 높이로 맞추면 혼자 커진다
  const [width, height] = sizeOf(item);
  const k = Math.min((item.device === 'flip' && item.back ? h * 0.56 : h) / height, maxW / width);
  const placed: Placed = { ...item, x, y, k, rotate };
  return <Phone item={placed} palette={{ screen: [theme.soft, theme.pop] }} />;
}

/** 여러 줄 글자 */
function Text({ children, width, lines, max, color, style }: { children: string; width: number; lines: number; max: number; color: string; style?: Style }) {
  return <Lines text={children} width={width} max={max} maxLines={lines} style={{ color, ...style }} />;
}

function Brand({ color, box, check, style }: { color: string; box: string; check: string; style?: Style }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', color, ...style }}>
      <Mark size={46} box={box} check={check} />
      <div style={{ display: 'flex', marginLeft: 12, fontSize: 32, letterSpacing: -1 }}>{SITE.name}</div>
    </div>
  );
}

interface Scene {
  t: Theme;
  title: string;
  sub: string;
  /** 큰 것 · 작은 것 · 하나 더 */
  items: [Item, Item, Item];
}

interface Layout {
  size: [number, number];
  background: (t: Theme) => string;
  draw: (scene: Scene) => React.ReactNode;
}

const box = (left: number, top: number, width: number, height: number, style: Style): Style => ({
  position: 'absolute', display: 'flex', left, top, width, height, ...style,
});
const column: Style = { flexDirection: 'column', justifyContent: 'center' };
const centered: Style = { ...column, alignItems: 'center' };
const middle: Style = { alignItems: 'center' };

const LAYOUTS: Layout[] = [
  // 0 그라데이션 — 시세 리포트와 같은 모양
  {
    size: [1200, 630],
    background: (t) => `linear-gradient(125deg, ${t.main}, ${t.deep})`,
    draw: ({ t, title, sub, items }) => (
      <>
        <div style={box(640, -140, 620, 620, { borderRadius: 310, background: 'rgba(255,255,255,0.1)' })} />
        <Put theme={t} spot={{ item: items[0], x: 1000, y: 300, h: 470, maxW: 330, rotate: 9 }} />
        <Put theme={t} spot={{ item: items[1], x: 830, y: 350, h: 440, maxW: 300, rotate: -7 }} />
        <div style={box(64, 0, 580, 630, column)}>
          <Text width={580} lines={4} max={72} color="#ffffff">{title}</Text>
          {sub && <Text width={580} lines={2} max={36} color="#ffffff" style={{ marginTop: 24, opacity: 0.9 }}>{sub}</Text>}
          <Brand color="#ffffff" box="#ffffff" check={t.main} style={{ marginTop: 38 }} />
        </div>
      </>
    ),
  },
  // 1 반반 — 흰 바탕에 색 판 하나
  {
    size: [1200, 630],
    background: () => '#ffffff',
    draw: ({ t, title, sub, items }) => (
      <>
        <div style={box(0, 0, 470, 630, { background: t.main })} />
        <div style={box(0, 470, 470, 160, { background: t.deep })} />
        <Put theme={t} spot={{ item: items[1], x: 145, y: 270, h: 380, maxW: 230, rotate: -8 }} />
        <Put theme={t} spot={{ item: items[0], x: 300, y: 335, h: 460, maxW: 270, rotate: 5 }} />
        <div style={box(540, 0, 600, 630, column)}>
          <div style={{ display: 'flex', width: 90, height: 12, background: t.main, marginBottom: 30 }} />
          <Text width={600} lines={4} max={68} color={INK}>{title}</Text>
          {sub && <Text width={600} lines={2} max={34} color="#4b5563" style={{ marginTop: 22 }}>{sub}</Text>}
          <Brand color={INK} box={t.main} check="#ffffff" style={{ marginTop: 36 }} />
        </div>
      </>
    ),
  },
  // 2 정사각 포스터 — 위에 글, 아래에서 올라오는 세 대
  {
    size: [1080, 1080],
    background: (t) => t.soft,
    draw: ({ t, title, sub, items }) => (
      <>
        <div style={box(90, 610, 900, 900, { borderRadius: 450, background: t.main })} />
        <Put theme={t} spot={{ item: items[1], x: 260, y: 850, h: 520, rotate: -10 }} />
        <Put theme={t} spot={{ item: items[2], x: 820, y: 850, h: 520, rotate: 10 }} />
        <Put theme={t} spot={{ item: items[0], x: 540, y: 850, h: 620 }} />
        <div style={box(80, 50, 920, 450, centered)}>
          <Brand color={t.deep} box={t.main} check="#ffffff" style={{ marginBottom: 28 }} />
          <Text width={920} lines={3} max={86} color={t.deep} style={middle}>{title}</Text>
          {sub && <Text width={920} lines={2} max={42} color={t.main} style={{ ...middle, marginTop: 20 }}>{sub}</Text>}
        </div>
      </>
    ),
  },
  // 3 밤 — 검은 바탕에 빛
  {
    size: [1200, 630],
    background: () => 'linear-gradient(160deg, #0b1020, #020617)',
    draw: ({ t, title, sub, items }) => (
      <>
        <div style={box(-60, -20, 680, 680, { backgroundImage: `radial-gradient(circle at 50% 50%, ${t.main}, rgba(2,6,23,0) 68%)` })} />
        <Put theme={t} spot={{ item: items[0], x: 290, y: 315, h: 500, maxW: 400, rotate: -12 }} />
        <div style={box(590, 0, 550, 630, column)}>
          <Text width={550} lines={4} max={66} color="#ffffff">{title}</Text>
          <div style={{ display: 'flex', width: 550, height: 3, background: t.pop, marginTop: 30, marginBottom: 26 }} />
          {sub && <Text width={550} lines={2} max={34} color={t.pop} style={{ marginBottom: 24 }}>{sub}</Text>}
          <Brand color="#ffffff" box={t.pop} check="#020617" />
        </div>
      </>
    ),
  },
  // 4 액자 — 굵은 테두리 안에 가운데 글, 모서리에 기기
  {
    size: [1200, 800],
    background: (t) => t.main,
    draw: ({ t, title, sub, items }) => (
      <>
        <div style={box(44, 44, 1112, 712, { background: '#ffffff', borderRadius: 36 })} />
        <Put theme={t} spot={{ item: items[1], x: 170, y: 640, h: 380, rotate: -14 }} />
        <Put theme={t} spot={{ item: items[0], x: 1030, y: 610, h: 420, rotate: 12 }} />
        <div style={box(150, 80, 900, 350, centered)}>
          <Text width={900} lines={3} max={80} color={INK} style={middle}>{title}</Text>
          {sub && <Text width={900} lines={1} max={40} color={t.main} style={{ ...middle, marginTop: 22 }}>{sub}</Text>}
        </div>
        <div style={box(400, 540, 400, 90, { ...centered, borderRadius: 45, background: t.soft })}>
          <Brand color={t.deep} box={t.main} check="#ffffff" />
        </div>
      </>
    ),
  },
  // 5 잡지 — 여백과 가는 줄, 한 대만
  {
    size: [1200, 800],
    background: () => '#faf7f2',
    draw: ({ t, title, sub, items }) => (
      <>
        <div style={box(70, 70, 1060, 60, { alignItems: 'center', justifyContent: 'space-between' })}>
          <Brand color={INK} box={INK} check="#faf7f2" />
          <div style={{ display: 'flex', width: 60, height: 60, borderRadius: 30, background: t.main }} />
        </div>
        <div style={box(70, 152, 1060, 5, { background: INK })} />
        <div style={box(70, 200, 640, 530, { flexDirection: 'column', justifyContent: 'space-between' })}>
          <Text width={640} lines={4} max={88} color={INK}>{title}</Text>
          {sub ? <Text width={600} lines={2} max={36} color={t.main}>{sub}</Text> : <div style={{ display: 'flex', width: 200, height: 14, background: t.main }} />}
        </div>
        <div style={box(770, 200, 360, 530, { background: t.soft })} />
        <Put theme={t} spot={{ item: items[0], x: 950, y: 465, h: 470, maxW: 320 }} />
      </>
    ),
  },
  // 6 큰 화면 — 펼친 폰 화면 안에 글
  {
    size: [1200, 800],
    background: (t) => `linear-gradient(180deg, ${t.soft}, ${t.pop})`,
    draw: ({ t, title, sub, items }) => (
      <>
        <div style={box(110, 60, 980, 620, { borderRadius: 60, background: INK, padding: 22, boxShadow: '0 40px 80px rgba(0,0,0,0.3)' })}>
          <div style={{ display: 'flex', ...centered, width: 936, height: 576, borderRadius: 42, background: '#ffffff' }}>
            <div style={{ display: 'flex', width: 18, height: 18, borderRadius: 9, background: INK, position: 'absolute', left: 459, top: 18 }} />
            <Text width={800} lines={3} max={76} color={t.deep} style={middle}>{title}</Text>
            {sub && <Text width={800} lines={2} max={36} color="#4b5563" style={{ ...middle, marginTop: 20 }}>{sub}</Text>}
            <Brand color={t.main} box={t.main} check="#ffffff" style={{ marginTop: 34, marginBottom: 40 }} />
          </div>
        </div>
        <Put theme={t} spot={{ item: items[1], x: 1060, y: 640, h: 330, rotate: 10 }} />
        <Put theme={t} spot={{ item: items[2], x: 140, y: 650, h: 310, rotate: -12 }} />
      </>
    ),
  },
  // 7 빗금 — 줄무늬 위에 이름표
  {
    size: [1080, 1080],
    background: (t) => t.main,
    draw: ({ t, title, sub, items }) => (
      <>
        {Array.from({ length: 11 }, (_, index) => (
          <div key={index} style={box(-260 + index * 160, -300, 70, 1700, { background: t.deep, opacity: 0.35, transform: 'rotate(28deg)' })} />
        ))}
        <Put theme={t} spot={{ item: items[0], x: 370, y: 330, h: 500, rotate: -9 }} />
        <Put theme={t} spot={{ item: items[1], x: 720, y: 340, h: 470, rotate: 9 }} />
        <div style={box(70, 590, 940, 410, { ...centered, background: '#ffffff', border: `10px solid ${INK}`, boxShadow: `18px 18px 0 ${INK}` })}>
          <Text width={820} lines={3} max={74} color={INK} style={middle}>{title}</Text>
          {sub && <Text width={820} lines={1} max={36} color={t.main} style={{ ...middle, marginTop: 14 }}>{sub}</Text>}
          <Brand color={INK} box={t.main} check="#ffffff" style={{ marginTop: 22 }} />
        </div>
      </>
    ),
  },
  // 8 말풍선 — 폰에서 나온 알림
  {
    size: [1200, 630],
    background: (t) => t.soft,
    draw: ({ t, title, sub, items }) => (
      <>
        <div style={box(-120, 380, 1500, 500, { background: t.pop, opacity: 0.55, transform: 'rotate(-7deg)' })} />
        <Put theme={t} spot={{ item: items[0], x: 985, y: 340, h: 500, maxW: 360, rotate: 6 }} />
        <div style={box(740, 252, 60, 60, { background: '#ffffff', transform: 'rotate(45deg)' })} />
        <div style={box(60, 70, 710, 430, { ...column, borderRadius: 44, background: '#ffffff', paddingLeft: 48, boxShadow: '0 24px 50px rgba(15,23,42,0.16)' })}>
          <Text width={620} lines={4} max={66} color={INK}>{title}</Text>
          {sub && <Text width={620} lines={2} max={34} color={t.main} style={{ marginTop: 18 }}>{sub}</Text>}
        </div>
        <Brand color={t.deep} box={t.main} check="#ffffff" style={{ position: 'absolute', left: 72, top: 536 }} />
      </>
    ),
  },
  // 9 티켓 — 양옆이 파인 표 한 장
  {
    size: [1200, 800],
    background: (t) => t.deep,
    draw: ({ t, title, sub, items }) => (
      <>
        <div style={box(70, 110, 740, 580, { ...column, borderRadius: 32, background: '#ffffff', paddingLeft: 60 })}>
          <Text width={620} lines={4} max={76} color={INK}>{title}</Text>
          {sub && <Text width={620} lines={2} max={36} color={t.main} style={{ marginTop: 22 }}>{sub}</Text>}
          <Brand color={INK} box={t.main} check="#ffffff" style={{ marginTop: 40 }} />
        </div>
        <div style={box(810, 110, 320, 580, { borderRadius: 32, background: t.pop })} />
        {Array.from({ length: 13 }, (_, index) => (
          <div key={index} style={box(803, 152 + index * 40, 14, 20, { borderRadius: 7, background: t.deep })} />
        ))}
        <div style={box(780, 80, 60, 60, { borderRadius: 30, background: t.deep })} />
        <div style={box(780, 660, 60, 60, { borderRadius: 30, background: t.deep })} />
        <Put theme={t} spot={{ item: items[0], x: 975, y: 400, h: 440, maxW: 270, rotate: 7 }} />
      </>
    ),
  },
];

/** 원고가 이어지면 스타일도 이어서 바뀌고, 열 개 단위로 어긋나게 해 블로그가 열 개여도 같은 것만 걸리지 않는다 */
const layoutOf = (id: number) => LAYOUTS[(id + Math.floor(id / LAYOUTS.length) * 3) % LAYOUTS.length]!;

function itemsOf(kind: string, id: number, device?: Device): Scene['items'] {
  if (kind === 'usim') return [{ device: 'sim' }, { device: 'bar' }, { device: 'sim' }];
  if (device) {
    const [first, second] = SAME[device];
    return id % 2 ? [first, second, first] : [second, first, second];
  }
  const [first, second] = PAIRS[(id * 3) % PAIRS.length]!;
  return [first, second, PAIRS[(id * 3 + 2) % PAIRS.length]![1]];
}

/** 제목을 큰 글씨와 작은 글씨로 나눈다. 그림에서만 쓰고 글 제목은 건드리지 않는다 */
export function splitTitle(raw: string): [string, string] {
  const title = raw
    // 그림 문자는 글꼴에 없어 바깥에서 받아 오려 한다. 빼고 그린다
    .replace(/\p{Extended_Pictographic}|\u200d|\ufe0f/gu, '')
    // 줄이 바뀔 때 날짜가 가운데서 끊기지 않게
    .replace(/(\d{4})-(\d{2})-(\d{2})/g, (_, y: string, m: string, d: string) => `${y}.${Number(m)}.${Number(d)}`)
    .replace(/\s+/g, ' ')
    .trim();
  const [, head = title, tail = ''] = title.match(/^(.{6,}?)(?:, | [—–|-] |: )(.+)$/) ?? [];
  const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max).trim()}…` : text);
  return [cut(head, 60), cut(tail, 50)];
}

export async function renderBlogCover({ id, kind, skin, title, device }: { id: number; kind: string; skin: number | null; title: string; device?: Device }) {
  const layout = layoutOf(id);
  // 프로필이 지워진 원고는 양식이 없다
  const t = THEMES[((skin || id) - 1) % THEMES.length]!;
  const [heading, sub] = splitTitle(title);
  const [width, height] = layout.size;

  return new ImageResponse(
    (
      <div style={{ position: 'relative', display: 'flex', width: '100%', height: '100%', overflow: 'hidden', fontFamily: 'NotoKR', background: layout.background(t) }}>
        {layout.draw({ t, title: heading, sub, items: itemsOf(kind, id, device) })}
      </div>
    ),
    {
      width,
      height,
      fonts: [{ name: 'NotoKR', data: await loadFont(), weight: 800, style: 'normal' }],
      // 운영진만 보는 그림이고 제목을 고치면 바뀐다
      headers: { 'Cache-Control': 'private, no-store' },
    },
  );
}
