import type { ModelPriceReport } from '@/lib/types';

/** 기종 가격 글 제목 이미지의 주소. 글을 다시 쓰면 `v` 가 바뀌어 브라우저가 새 그림을 받는다 */
export const priceCoverUrl = (report: ModelPriceReport): string =>
  `/price/${encodeURIComponent(report.slug)}/cover.png?v=${report.writtenAt.replace(/\D/g, '')}`;
