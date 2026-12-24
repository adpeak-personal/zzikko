import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { apiGetPublic } from '@/lib/api.server';
import { COVER_SIZE } from '@/lib/sise-cover';
import type { SiseReport } from '@/lib/types';

/**
 * 시세 글 제목 이미지 — 배경 + 휴대폰 그림 + 글 제목.
 *
 * **AI 로 그리지 않고 코드로 그린다.** 그림 모델은 한글을 자주 틀리고, 시세를 갱신할 때마다
 * 제목이 바뀌므로 매번 새로 만들어 올려야 한다. 여기서는 제목만 바꿔 끼우면 된다.
 *
 * ⚠️ 시세표 원본 사진은 쓰지 않는다 — 매장 광고물이다(`page.tsx` 의 og 주석 참고).
 * ⚠️ 글을 `/sise/:slug` 로 받지 말 것 — 그 길은 부를 때마다 조회수를 올린다.
 */

/** 배경 색 짝. 지역마다 하나를 고정으로 골라 목록에서 다 똑같아 보이지 않게 한다 */
const PALETTES = [
  { from: '#fa6038', to: '#ba3318', screen: ['#ffe6dc', '#ffa183'] },
  { from: '#2563eb', to: '#1e3a8a', screen: ['#dbeafe', '#60a5fa'] },
  { from: '#0d9488', to: '#134e4a', screen: ['#ccfbf1', '#2dd4bf'] },
  { from: '#7c3aed', to: '#4c1d95', screen: ['#ede9fe', '#a78bfa'] },
  { from: '#334155', to: '#0f172a', screen: ['#e2e8f0', '#94a3b8'] },
];

const pickPalette = (slug: string) =>
  PALETTES[[...slug].reduce((sum, char) => sum + char.charCodeAt(0), 0) % PALETTES.length]!;

let font: Promise<Buffer> | null = null;
/** 한글 2,350자만 추린 Noto Sans KR (SIL OFL). 이 글꼴이 없으면 한글이 네모로 나온다 */
const loadFont = () => (font ??= readFile(join(process.cwd(), 'public/fonts/NotoSansKR-800.ttf')));

async function findReport(slug: string, version: string | null) {
  const find = (data: { items: SiseReport[] } | null) => data?.items.find((item) => item.slug === slug);
  const cached = find(await apiGetPublic<{ items: SiseReport[] }>('/sise', 60));
  if (cached && (!version || String(cached.sheet.id) === version)) return cached;
  // 방금 갱신된 글이면 캐시에 옛 제목이 남아 있다
  return find(await apiGetPublic<{ items: SiseReport[] }>('/sise'));
}

function Phone({ back, screen, style }: { back?: boolean; screen: string[]; style: React.CSSProperties }) {
  return (
    <div
      style={{
        position: 'absolute',
        display: 'flex',
        width: 236,
        height: 480,
        borderRadius: 40,
        padding: 9,
        background: '#111827',
        boxShadow: '0 30px 60px rgba(0,0,0,0.35)',
        ...style,
      }}
    >
      <div
        style={{
          display: 'flex',
          width: '100%',
          height: '100%',
          borderRadius: 32,
          position: 'relative',
          background: back ? 'linear-gradient(150deg, #f8fafc, #cbd5e1)' : `linear-gradient(160deg, ${screen[0]}, ${screen[1]})`,
        }}
      >
        {back ? (
          [0, 1, 2].map((index) => (
            <div
              key={index}
              style={{
                position: 'absolute',
                left: 20,
                top: 22 + index * 62,
                width: 52,
                height: 52,
                borderRadius: 26,
                background: '#1f2937',
                border: '5px solid #94a3b8',
              }}
            />
          ))
        ) : (
          <div
            style={{ position: 'absolute', left: 101, top: 14, width: 16, height: 16, borderRadius: 8, background: '#111827' }}
          />
        )}
      </div>
    </div>
  );
}

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug: raw } = await params;
  const slug = decodeURIComponent(raw);
  const report = await findReport(slug, new URL(request.url).searchParams.get('v'));
  if (!report) return new Response('Not found', { status: 404 });

  const [heading = '', ...rest] = report.title.split(' — ');
  const sub = rest.join(' — ');
  const palette = pickPalette(slug);

  return new ImageResponse(
    (
      <div
        style={{
          position: 'relative',
          display: 'flex',
          width: '100%',
          height: '100%',
          fontFamily: 'NotoKR',
          color: '#ffffff',
          background: `linear-gradient(125deg, ${palette.from}, ${palette.to})`,
        }}
      >
        <div
          style={{ position: 'absolute', left: 720, top: -140, width: 620, height: 620, borderRadius: 310, background: 'rgba(255,255,255,0.10)' }}
        />
        <div
          style={{ position: 'absolute', left: -120, top: 430, width: 340, height: 340, borderRadius: 170, background: 'rgba(255,255,255,0.07)' }}
        />

        <Phone back screen={palette.screen} style={{ left: 905, top: 66, transform: 'rotate(10deg)' }} />
        <Phone screen={palette.screen} style={{ left: 752, top: 96, transform: 'rotate(-7deg)' }} />

        <div
          style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', width: 690, height: '100%', paddingLeft: 68 }}
        >
          <div style={{ display: 'flex', fontSize: 74, lineHeight: 1.22, letterSpacing: -2, wordBreak: 'keep-all', textWrap: 'balance' }}>{heading}</div>
          {sub && (
            <div style={{ display: 'flex', marginTop: 26, fontSize: 35, lineHeight: 1.4, letterSpacing: -1, wordBreak: 'keep-all', textWrap: 'balance', opacity: 0.92 }}>
              {sub}
            </div>
          )}
          <div style={{ display: 'flex', marginTop: 44, fontSize: 27, opacity: 0.85 }}>찍고 zzikko.co.kr</div>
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
