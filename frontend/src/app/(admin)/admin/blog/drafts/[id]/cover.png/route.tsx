import { ApiError } from '@/lib/api';
import { apiGet } from '@/lib/api.server';
import { renderBlogCover } from '@/lib/blog-cover';
import { deviceOf } from '@/lib/cover-image';

interface Draft {
  id: number;
  kind: string;
  skin: number | null;
  title: string;
  payload: { card: { title: string } };
}

/**
 * 블로그 원고의 첫 그림. 어드민 미리보기와 **작업기(`py/blog_writer`)가 같이** 받는다.
 * 운영진인지는 백엔드가 본다 — 받은 쿠키를 그대로 넘긴다.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) return new Response('Not found', { status: 404 });
  try {
    const draft = await apiGet<Draft>(`/admin/blog/drafts/${id}`);
    return await renderBlogCover({
      ...draft,
      // 기종 글은 첫 표 제목에 정식 이름이 들어 있다. 글 제목은 사람이 고쳐서 이름이 빠질 수 있다
      device: draft.kind === 'spec' ? deviceOf(`${draft.payload.card.title} ${draft.title}`) : undefined,
    });
  } catch (error) {
    if (error instanceof ApiError) return new Response(error.message, { status: error.status });
    throw error;
  }
}
