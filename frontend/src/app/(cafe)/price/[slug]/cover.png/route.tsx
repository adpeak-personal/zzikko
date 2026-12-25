import { apiGetPublic } from '@/lib/api.server';
import { renderCover, type Device } from '@/lib/cover-image';
import type { ModelPriceReport } from '@/lib/types';

/** 기종 가격 글 제목 이미지 — 그 기종의 생김새(바형·플립·폴드)로 그린다 */

const deviceOf = (name: string): Device => (/폴드|듀오/.test(name) ? 'fold' : /플립/.test(name) ? 'flip' : 'bar');

async function findReport(slug: string, version: string | null) {
  // ⚠️ `/model-prices/:slug` 로 받지 말 것 — 부를 때마다 조회수가 오른다
  const find = (data: { items: ModelPriceReport[] } | null) => data?.items.find((item) => item.slug === slug);
  const cached = find(await apiGetPublic<{ items: ModelPriceReport[] }>('/model-prices', 60));
  if (cached && (!version || cached.writtenAt.replace(/\D/g, '') === version)) return cached;
  // 방금 다시 쓴 글이면 캐시에 옛 내용이 남아 있다
  return find(await apiGetPublic<{ items: ModelPriceReport[] }>('/model-prices'));
}

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const slug = decodeURIComponent((await params).slug);
  const report = await findReport(slug, new URL(request.url).searchParams.get('v'));
  if (!report) return new Response('Not found', { status: 404 });

  // 다시 쓴 날마다 배치가 달라지게 날짜를 더한다
  const day = Number(report.writtenAt.slice(8, 10));
  return renderCover({ title: report.title, seed: report.id + day, device: deviceOf(report.spec.name) });
}
