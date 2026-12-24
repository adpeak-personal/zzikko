import type { SiseReport } from '@/lib/types';

/**
 * 시세 글 맨 위에 붙는 제목 이미지의 주소. 그림은 `sise/[slug]/cover.png` 가 그린다.
 *
 * 이 날짜부터 저장한 시세표에만 붙인다 — 그 전 글은 그대로 두기로 했다.
 * 예전 글도 새 시세표로 갱신하면 그때부터 붙는다.
 */
const COVER_FROM = '2026-12-25';

export const COVER_SIZE = { width: 1200, height: 630 };

/** 시세표가 바뀌면 `v` 가 바뀌어 브라우저가 새 그림을 받는다 */
export const coverUrl = (report: SiseReport): string | null =>
  report.sheet.createdAt >= COVER_FROM ? `/sise/${encodeURIComponent(report.slug)}/cover.png?v=${report.sheet.id}` : null;
