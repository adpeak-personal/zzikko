import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Flame, Megaphone, Newspaper, Scale, ShoppingBag, Tags } from 'lucide-react';
import { apiGetPublic } from '@/lib/api.server';
import { getBoards, getDeals, getPopular, getPosts, getShops } from '@/lib/data';
import type { MvnoPlan, NewsArticle, PhoneSpec } from '@/lib/types';
import { CarrierTag, Card, SectionHeader, Tag, Thumb } from '@/components/ui';
import { UsimHero } from '@/components/home/UsimHero';
import { formatPrice, formatRelative, thumbTone } from '@/lib/utils';

/**
 * 홈.
 *
 * ⚠️ **보여줄 게 실제로 있는 것부터 위에 둔다.** 한동안 홈이 성지 시세·인기글·커뮤니티
 *    게시판을 큼직하게 띄우고 있었는데 그 셋이 전부 0건이라, 들어온 사람이 보는 건
 *    빈 칸뿐이었다. 지금 내용이 있는 건 **유심 요금제 · 기사 · 기종 비교** 셋이다.
 *    회원 글이 쌓이면 그때 아래 섹션들이 저절로 나타난다 — 비어 있으면 그리지 않는다.
 */

/**
 * 제목·설명은 루트 레이아웃 것을 그대로 쓴다 — 여기서 `title` 을 적으면 템플릿이 붙어
 * "홈 | 찍고" 가 되고, `openGraph` 를 적으면 루트 것을 통째로 덮어 `siteName` 이 사라진다.
 * 홈에 필요한 건 canonical 하나다(`/` 와 `/?...` 가 갈라지지 않게).
 */
export const metadata: Metadata = { alternates: { canonical: '/' } };

interface Pair {
  slug: string;
  reason: '타사 경쟁' | '세대 비교' | '등급 비교';
  a: PhoneSpec;
  b: PhoneSpec;
}

/** 홈에서 최신글을 보여줄 게시판 */
const HOME_BOARDS = ['qna', 'review', 'internet', 'free'];

/** 비교는 이 순서로 골라 담는다 — 타사 경쟁이 제일 많이 눌린다 */
const PAIR_ORDER: Pair['reason'][] = ['타사 경쟁', '세대 비교', '등급 비교'];

export default async function HomePage() {
  const [boards, notices, deals, popular, market, shops, news, plans, pairs] = await Promise.all([
    getBoards(),
    getPosts({ size: 1 }).then((result) => result.notices),
    getDeals(5),
    getPopular(8),
    getPosts({ boardSlug: 'market', size: 4 }).then((result) => result.items),
    getShops(),
    // 로그인과 무관한 공개 목록이라 쿠키를 읽지 않는다
    apiGetPublic<{ items: NewsArticle[] }>('/news').then((result) => result?.items.slice(0, 6) ?? []),
    apiGetPublic<{ items: MvnoPlan[] }>('/plans').then((result) => result?.items ?? []),
    apiGetPublic<{ items: Pair[] }>('/compare').then((result) => result?.items ?? []),
  ]);

  const boardLists = (
    await Promise.all(
      HOME_BOARDS.map(async (slug) => ({
        board: boards.find((item) => item.slug === slug),
        items: (await getPosts({ boardSlug: slug, size: 5 })).items,
      })),
    )
  ).filter((entry) => entry.board && entry.items.length > 0);

  const hasMarket = boards.some((board) => board.slug === 'market') && market.length > 0;
  const shopName = (id: number) => shops.find((shop) => shop.id === id)?.name;

  const topPairs = PAIR_ORDER.flatMap((reason) => pairs.filter((pair) => pair.reason === reason)).slice(0, 6);

  return (
    <div className="space-y-5">
      {/* 유심 배너 — 홈에서 제일 위 */}
      <UsimHero plans={plans} />

      {/* 공지 */}
      {notices.length > 0 && (
        <Card className="divide-y divide-gray-100">
          {notices.map((post) => (
            <Link
              key={post.id}
              href={`/board/${post.boardSlug}/${post.id}`}
              className="flex items-center gap-2.5 px-5 py-3 hover:bg-gray-50"
            >
              <Megaphone size={15} className="shrink-0 text-zz-500" />
              <Tag tone="zz">공지</Tag>
              <span className="line-clamp-1 flex-1 text-[15px] text-gray-800">{post.title}</span>
              <span className="hidden shrink-0 text-xs text-gray-400 sm:block">{formatRelative(post.createdAt)}</span>
            </Link>
          ))}
        </Card>
      )}

      {/* IT 소식 */}
      {news.length > 0 && (
        <Card>
          <SectionHeader
            title={
              <span className="flex items-center gap-1.5">
                <Newspaper size={17} className="text-zz-500" /> IT 소식
              </span>
            }
            sub="신제품·통신사 소식"
            href="/board/news"
          />
          <ul className="grid grid-cols-2 gap-x-4 gap-y-5 px-4 py-4 sm:grid-cols-3 sm:px-5">
            {news.map((article) => (
              <li key={article.id} className="min-w-0">
                <Link href={`/board/news/${article.id}`} className="group block">
                  {/* ⚠️ src 를 빠뜨리면 사진이 있어도 그라디언트만 나온다 — 한동안 그랬다 */}
                  <Thumb
                    tone={article.thumb}
                    src={article.thumbUrl}
                    alt={article.title}
                    className="aspect-16/9 rounded-xl"
                  />
                  <p className="mt-2 line-clamp-2 text-[13px] font-semibold leading-snug text-gray-800 group-hover:underline sm:text-sm">
                    {article.title}
                  </p>
                  <p className="mt-1 truncate text-[11px] text-gray-400">{article.date}</p>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* 기종 비교 */}
      {topPairs.length > 0 && (
        <Card>
          <SectionHeader
            title={
              <span className="flex items-center gap-1.5">
                <Scale size={17} className="text-zz-500" /> 기종 비교
              </span>
            }
            sub="같이 놓고 고민하는 조합만"
            href="/compare"
          />
          <ul className="grid grid-cols-2 gap-x-4 gap-y-5 px-4 py-4 sm:grid-cols-3 sm:px-5">
            {topPairs.map((pair) => (
              <li key={pair.slug} className="min-w-0">
                <Link href={`/compare/${pair.slug}`} className="group block">
                  <span className="flex items-end justify-center gap-1.5 rounded-xl bg-gray-50 px-2 py-3">
                    <Thumb tone={pair.a.thumb} src={pair.a.thumbUrl} alt={pair.a.name} className="h-20 w-15 rounded-lg sm:h-24 sm:w-18" />
                    <span className="pb-5 text-[11px] font-bold text-gray-400">vs</span>
                    <Thumb tone={pair.b.thumb} src={pair.b.thumbUrl} alt={pair.b.name} className="h-20 w-15 rounded-lg sm:h-24 sm:w-18" />
                  </span>
                  <p className="mt-2 line-clamp-2 text-[13px] font-semibold leading-snug text-gray-800 group-hover:underline sm:text-sm">
                    {pair.a.name} <span className="text-gray-400">vs</span> {pair.b.name}
                  </p>
                  <p className="mt-1 truncate text-[11px] text-gray-400">{pair.reason}</p>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* 방금 올라온 시세 — 판매자가 올려야 생긴다 */}
      {deals.length > 0 && (
        <Card>
          <SectionHeader
            title={
              <span className="flex items-center gap-1.5">
                <Tags size={17} className="text-zz-500" /> 방금 올라온 시세
              </span>
            }
            sub="판매자가 직접 등록한 가입 조건"
            href="/board/deals"
          />
          <ul className="divide-y divide-gray-100">
            {deals.map((post) => {
              // ⚠️ `deal` 은 **없을 수 있다.** 시세표 사진만 올린 글(write_mode 'simple')에는
              //    구조화된 가입 조건이 없다. 단언(`post.deal!`)을 쓰면 그런 글이 하나 올라온
              //    순간 홈 전체가 터진다.
              const deal = post.deal;
              const shop = shopName(deal?.shopId ?? post.author?.shopId ?? 0);
              return (
                <li key={post.id}>
                  <Link
                    href={`/board/${post.boardSlug}/${post.id}`}
                    className="flex items-center gap-3 px-5 py-3.5 hover:bg-gray-50"
                  >
                    {deal ? (
                      <CarrierTag carrier={deal.carrier} />
                    ) : (
                      <span className="shrink-0 rounded-md bg-gray-100 px-1.5 py-0.5 text-[11px] font-bold text-gray-500">
                        시세표
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold text-gray-900">
                        {deal ? (
                          <>
                            {deal.model} <span className="text-xs font-normal text-gray-400">{deal.storage}</span>
                          </>
                        ) : (
                          post.title
                        )}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-gray-500">
                        {[post.category, deal?.joinType, shop, formatRelative(post.createdAt)]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                    {deal && (
                      <span className="shrink-0 text-lg font-extrabold tracking-tight text-zz-600">
                        {formatPrice(deal.principal)}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {/* 인기글 */}
      {popular.length > 0 && (
        <Card>
          <SectionHeader
            title={
              <span className="flex items-center gap-1.5">
                <Flame size={17} className="text-zz-500" /> 실시간 인기글
              </span>
            }
            sub="조회 · 좋아요 기준"
            href="/board/all"
          />
          <ol className="grid sm:grid-cols-2">
            {popular.map((post, index) => (
              <li key={post.id} className="border-b border-gray-100 sm:odd:border-r">
                <Link
                  href={`/board/${post.boardSlug}/${post.id}`}
                  className="flex items-center gap-3 px-5 py-2.5 hover:bg-gray-50"
                >
                  <span className={`w-4 shrink-0 text-center font-extrabold ${index < 3 ? 'text-zz-500' : 'text-gray-300'}`}>
                    {index + 1}
                  </span>
                  <span className="line-clamp-1 flex-1 text-[15px] text-gray-800">{post.title}</span>
                  {post.commentCount > 0 && <span className="shrink-0 text-xs font-bold text-zz-500">[{post.commentCount}]</span>}
                </Link>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {/* 게시판별 최신글 — 글이 있는 게시판만 */}
      {boardLists.length > 0 && (
        <section className="grid gap-4 sm:grid-cols-2">
          {boardLists.map(({ board, items }) => (
            <Card key={board!.slug}>
              <SectionHeader title={board!.name} href={`/board/${board!.slug}`} />
              <ul className="px-5 py-3">
                {items.map((post) => (
                  <li key={post.id}>
                    <Link href={`/board/${board!.slug}/${post.id}`} className="flex items-center gap-2 py-1.5 hover:underline">
                      <span className="line-clamp-1 flex-1 text-[15px] text-gray-700">{post.title}</span>
                      <span className="shrink-0 text-xs text-gray-400">{formatRelative(post.createdAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </section>
      )}

      {/* 중고장터 — 게시판이 없거나 글이 없으면 섹션도 빠진다 */}
      {hasMarket && (
        <Card>
          <SectionHeader
            title={
              <span className="flex items-center gap-1.5">
                <ShoppingBag size={17} className="text-zz-500" /> 중고장터
              </span>
            }
            sub="공기계 · 액세서리 직거래"
            href="/board/market"
          />
          <ul className="grid grid-cols-2 gap-4 px-4 py-4 sm:grid-cols-4 sm:px-5">
            {market.map((post) => (
              <li key={post.id} className="min-w-0">
                <Link href={`/board/market/${post.id}`} className="group block">
                  <Thumb
                    tone={thumbTone(post) ?? 'zz'}
                    src={post.thumbUrl}
                    alt={post.title}
                    className="aspect-square rounded-xl"
                  />
                  <p className="mt-2 line-clamp-1 text-sm font-semibold text-gray-800 group-hover:underline">{post.title}</p>
                  <p className="mt-0.5 truncate text-xs text-gray-400">{post.author?.nickname}</p>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* 판매자 참여 */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gray-900 px-6 py-6 text-white sm:px-7">
        <div className="min-w-0">
          <p className="text-lg font-bold">성지 운영하세요?</p>
          <p className="mt-1 text-sm text-gray-300">조건만 보내주시면 저희가 올려드립니다. 수수료 없습니다.</p>
        </div>
        <Link
          href="/seller"
          className="flex items-center gap-1.5 rounded-xl bg-white px-5 py-3 font-bold text-gray-900 hover:bg-gray-100"
        >
          무료로 입점 신청 <ArrowRight size={16} />
        </Link>
      </section>
    </div>
  );
}
