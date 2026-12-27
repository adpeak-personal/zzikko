import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PenSquare, Search } from 'lucide-react';
import { apiGet, apiGetPublic } from '@/lib/api.server';
import { getBoard, getBoards, getCurrentUser, getPosts, getShops, type PostQuery } from '@/lib/data';
import type { Board, Chipset, NewsArticle, PhoneSpec, PlanList } from '@/lib/types';
import { PostTable } from '@/components/board/PostTable';
import { DealTable } from '@/components/board/DealTable';
import { GalleryGrid } from '@/components/board/GalleryGrid';
import { Pagination } from '@/components/board/Pagination';
import { NewsBoard } from '@/components/news/NewsBoard';
import { SpecBoard } from '@/components/specs/SpecBoard';
import { PlanBoard } from '@/components/plans/PlanBoard';
import { EmptyState, FilterChip, Tag } from '@/components/ui';

/** 모든 게시판의 글을 모아 보는 가상 게시판 */
const ALL_BOARD: Board = {
  id: 0,
  slug: 'all',
  name: '전체글보기',
  description: '모든 게시판의 최신 글',
  type: 'list',
  writeMode: 'editor',
};

type Params = { params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string; category?: string; q?: string; scope?: string }> };

async function loadBoard(slug: string) {
  return slug === 'all' ? ALL_BOARD : await getBoard(slug);
}

/**
 * ⚠️ **게시판 목록은 같은 글을 여러 주소로 보여준다** — `?page=2`, `?category=아이폰`,
 *    `?q=...`, `?scope=...` 이 섞이면 조합이 수십 개다. 그대로 두면 구글이 전부
 *    따로 된 페이지로 보고 **같은 글 목록끼리 순위를 나눠 가진다**(중복 콘텐츠).
 *
 *    - 검색 결과(`q`)는 아예 색인하지 않는다. 조합이 무한이다.
 *    - 쪽·말머리는 **자기 주소를 그대로** canonical 로 삼는다. 2쪽을 1쪽으로 접으면
 *      2쪽에만 있는 글로 들어갈 길이 사라진다(구글 권고도 이쪽이다).
 */
export async function generateMetadata({ params, searchParams }: Params): Promise<Metadata> {
  const { slug } = await params;
  const board = await loadBoard(slug);
  if (!board) return { title: '게시판을 찾을 수 없습니다' };

  const { page, category, q } = await searchParams;
  if (q) {
    return { title: board.name, description: board.description, robots: { index: false, follow: true } };
  }

  const search = new URLSearchParams();
  if (Number(page) > 1) search.set('page', String(Number(page)));
  if (category) search.set('category', category);
  const query = search.toString();

  return {
    title: board.name,
    description: board.description,
    alternates: { canonical: `/board/${slug}${query ? `?${query}` : ''}` },
  };
}

export default async function BoardPage({ params, searchParams }: Params) {
  const { slug } = await params;
  const { page: pageParam, category, q, scope } = await searchParams;
  const board = await loadBoard(slug);
  if (!board) notFound();

  const page = Number(pageParam) || 1;
  const size = board.type === 'gallery' ? 12 : 15;

  // 기사·기종·요금제는 게시글이 아니라서 글쓰기·말머리 칩·페이지 번호·검색을 쓰지 않는다
  const isContentBoard = board.type === 'news' || board.type === 'spec' || board.type === 'plan';
  // 관리자 전용 게시판은 운영진에게만 글쓰기 버튼을 보인다(막는 건 백엔드가 한다)
  const role = board.adminOnly || board.sellerOnly ? (await getCurrentUser())?.role : undefined;
  const canWrite = !isContentBoard && (!board.adminOnly || role === '운영진');

  const hrefWith = (next: Record<string, string | undefined>) => {
    const search = new URLSearchParams();
    // 범위는 검색어가 있을 때만 의미가 있다
    Object.entries({ category, q, scope: q ? scope : undefined, ...next }).forEach(
      ([key, value]) => value && search.set(key, value),
    );
    const text = search.toString();
    return `/board/${slug}${text ? `?${text}` : ''}`;
  };

  // 게시판 종류에 따라 필요한 데이터만 불러온다
  const news = board.type === 'news' ? (await apiGet<{ items: NewsArticle[] }>('/news')).items : [];
  const specs =
    board.type === 'spec' ? await apiGet<{ items: PhoneSpec[]; chipsets: Chipset[] }>('/specs') : { items: [], chipsets: [] as Chipset[] };
  // 요금제는 로그인과 무관하다 — 쿠키를 읽지 않는 쪽으로 부른다
  const plans = board.type === 'plan' ? await apiGetPublic<PlanList>('/plans') : null;

  const result = isContentBoard
    ? { items: [], notices: [], total: 0 }
    : await getPosts({
        boardSlug: slug === 'all' ? undefined : slug,
        category,
        q,
        scope: q ? (scope as PostQuery['scope']) : undefined,
        page,
        size,
      });

  const shops = board.type === 'deal' ? await getShops() : [];
  const boardNames =
    slug === 'all' ? Object.fromEntries((await getBoards()).map((item) => [item.slug, item.name])) : {};

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b-2 border-gray-900 pb-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">{board.name}</h1>
          <p className="mt-1 text-sm text-gray-500">{board.description}</p>
        </div>
        {canWrite && (
          <Link
            href={slug === 'all' ? '/write' : `/write?board=${slug}`}
            className="flex items-center gap-1 rounded-lg bg-zz-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-zz-700"
          >
            <PenSquare size={15} /> 글쓰기
          </Link>
        )}
      </div>

      {board.sellerOnly && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg bg-shop-50 px-4 py-3 text-sm leading-relaxed text-shop-700">
          <p className="flex min-w-0 items-start gap-2">
            <Tag tone="shop">판매자 전용</Tag>
            <span>인증된 판매자만 글을 쓸 수 있는 게시판입니다. 조건 문의는 댓글로 남겨주세요.</span>
          </p>
          {/* 이미 판매자인 사람에게는 신청하라고 하지 않는다 */}
          {role !== '판매자' && (
            <Link href="/seller" className="shrink-0 font-bold underline underline-offset-2 hover:no-underline">
              판매자 신청하기 →
            </Link>
          )}
        </div>
      )}

      {board.categories && !isContentBoard && (
        <div className="scrollbar-none mb-4 flex gap-2 overflow-x-auto">
          <FilterChip href={hrefWith({ category: undefined, page: undefined })} active={!category}>
            전체
          </FilterChip>
          {board.categories.map((item) => (
            <FilterChip key={item} href={hrefWith({ category: item, page: undefined })} active={category === item}>
              {item}
            </FilterChip>
          ))}
        </div>
      )}

      {board.type === 'news' ? (
        <NewsBoard articles={news} />
      ) : board.type === 'spec' ? (
        <SpecBoard specs={specs.items} chipsets={specs.chipsets} />
      ) : board.type === 'plan' ? (
        plans ? <PlanBoard data={plans} /> : <EmptyState>요금제를 불러오지 못했습니다.</EmptyState>
      ) : board.type === 'deal' ? (
        <DealTable items={result.items} shops={shops} />
      ) : board.type === 'gallery' ? (
        <div className="rounded-xl border border-gray-200 bg-white p-5">
          {result.items.length > 0 ? <GalleryGrid items={result.items} /> : <EmptyState>등록된 게시글이 없습니다.</EmptyState>}
        </div>
      ) : (
        <PostTable items={result.items} notices={result.notices} showBoard={slug === 'all'} boardNames={boardNames} />
      )}

      {!isContentBoard && (
        <>
          <Pagination page={page} total={result.total} size={size} makeHref={(p) => hrefWith({ page: String(p) })} />

          <form className="mx-auto mt-5 flex max-w-md gap-2" action={`/board/${slug}`}>
            <select
              name="scope"
              defaultValue={scope ?? 'title_content'}
              className="rounded-lg border border-gray-200 bg-white px-2 text-sm text-gray-600"
            >
              <option value="title_content">제목+내용</option>
              <option value="title">제목</option>
              <option value="content">내용</option>
              <option value="author">작성자</option>
            </select>
            <input
              name="q"
              defaultValue={q}
              placeholder="게시판 내 검색"
              className="min-w-0 flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-zz-400"
            />
            <button type="submit" className="rounded-lg bg-gray-800 px-3 text-white hover:bg-gray-900" aria-label="검색">
              <Search size={16} />
            </button>
          </form>
        </>
      )}
    </div>
  );
}
