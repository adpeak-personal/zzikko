import { apiGetPublic } from '@/lib/api.server';
import { firstScene, renderCover } from '@/lib/cover-image';
import type { SiseReport } from '@/lib/types';

/**
 * 시세 글 제목 이미지. 그림은 `lib/cover-image.tsx` 가 그린다.
 *
 * ⚠️ 글을 `/sise/:slug` 로 받지 말 것 — 그 길은 부를 때마다 조회수를 올린다.
 */

/** 이 날짜부터 저장한 시세표에 폴드·플립을 섞은 새 그림을 쓴다. 그 전 글은 그대로 둔다 */
const MIXED_FROM = '2026-12-26';

async function findReport(slug: string, version: string | null) {
  const find = (data: { items: SiseReport[] } | null) => data?.items.find((item) => item.slug === slug);
  const cached = find(await apiGetPublic<{ items: SiseReport[] }>('/sise', 60));
  if (cached && (!version || String(cached.sheet.id) === version)) return cached;
  // 방금 갱신된 글이면 캐시에 옛 제목이 남아 있다
  return find(await apiGetPublic<{ items: SiseReport[] }>('/sise'));
}

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const slug = decodeURIComponent((await params).slug);
  const report = await findReport(slug, new URL(request.url).searchParams.get('v'));
  if (!report) return new Response('Not found', { status: 404 });

  return renderCover({
    title: report.title,
    seed: report.sheet.id,
    scene: report.sheet.createdAt < MIXED_FROM ? firstScene(slug) : undefined,
  });
}
