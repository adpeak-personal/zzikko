/**
 * 검색엔진에 보여 줄 공개 페이지 — 사이트맵 · RSS · 네이버 자동 알림(`indexnow.ts`)이 같이 쓴다.
 *
 * 발행하지 않은 글과 지운 글은 여기서 빠진다. 셋이 서로 다른 목록을 들고 있으면
 * 한쪽에서만 새는 일이 생기니, 새 종류의 글이 생기면 여기에 더한다.
 */
import * as boards from '../repositories/boards.js';
import * as content from '../repositories/content.js';
import * as modelPrices from '../repositories/modelPrices.js';
import * as posts from '../repositories/posts.js';
import * as sise from '../repositories/sise.js';
import { buildPairs, pairSlug } from './specs/pairs.js';
import type { FeedItem, NewsArticle, SiseSections } from '../types.js';

export async function sitemapData() {
  const [postRows, siseRows, boardGroups, specs, newsRows, specRows, priceRows] = await Promise.all([
    posts.listForSitemap(),
    sise.listPublishedSlugs(),
    boards.listBoardGroups(),
    content.listSpecs(),
    content.listNewsForSitemap(),
    content.listSpecsForSitemap(),
    modelPrices.listPublishedSlugs(),
  ]);

  /*
   * 기사·기종은 posts 와 **다른 테이블**이라 posts.listForSitemap 에 안 걸린다.
   * 주소는 게시판을 타므로(/board/news/12) 어느 게시판이 그 종류인지 찾아야 한다 —
   * slug 는 어드민에서 바꿀 수 있으니 'news' 라고 박지 않는다.
   */
  const allBoards = boardGroups.flatMap((group) => group.boards);
  const slugOf = (type: 'news' | 'spec') => allBoards.find((board) => board.type === type)?.slug ?? null;
  const newsSlug = slugOf('news');
  const specSlug = slugOf('spec');

  const specDate = new Map(specRows.map((row) => [row.id, row.updatedAt]));

  return {
    posts: postRows,
    sise: siseRows,
    price: priceRows,
    boards: allBoards.map((board) => ({ slug: board.slug, type: board.type })),
    // 비교 페이지는 사이트 안에 링크가 적어 사이트맵 비중이 크다
    compare: buildPairs(specs).map((pair) => ({
      slug: pairSlug(pair.a, pair.b),
      updatedAt: latest([specDate.get(pair.a.id), specDate.get(pair.b.id)]),
    })),
    news: newsSlug ? newsRows.map((row) => ({ ...row, boardSlug: newsSlug })) : [],
    specs: specSlug ? specRows.map((row) => ({ ...row, boardSlug: specSlug })) : [],
  };
}

/** `2026-12-24 14:21:51` 꼴이라 글자 순서가 곧 시간 순서다 */
const latest = (dates: (string | undefined)[]) =>
  dates.reduce<string>((max, date) => (date && date > max ? date : max), '');

/**
 * 공개 주소(경로) → 마지막으로 바뀐 시각. 언제 바뀌었는지 모르는 페이지는 빈 값이다.
 *
 * 목록 페이지는 그 안에서 가장 최근에 바뀐 글의 시각을 쓴다 — 새 글이 올라오면 목록도 바뀐 것이다.
 * 글이 하나도 없는 게시판은 뺀다. 빈 화면을 봐 달라고 알릴 이유가 없다.
 */
export async function pageStamps(): Promise<Map<string, string>> {
  const data = await sitemapData();
  const pages = new Map<string, string>([
    ['/', ''],
    ['/seller', ''],
    ['/guide', ''],
  ]);

  const entries = [...data.news, ...data.specs, ...data.posts];
  for (const item of entries) pages.set(`/board/${item.boardSlug}/${item.id}`, item.updatedAt);
  for (const item of data.sise) pages.set(`/sise/${item.slug}`, item.updatedAt);
  for (const item of data.price) pages.set(`/price/${item.slug}`, item.updatedAt);
  for (const item of data.compare) pages.set(`/compare/${item.slug}`, item.updatedAt);

  if (data.sise.length) pages.set('/sise', latest(data.sise.map((item) => item.updatedAt)));
  if (data.price.length) pages.set('/price', latest(data.price.map((item) => item.updatedAt)));
  if (data.compare.length) pages.set('/compare', latest(data.compare.map((item) => item.updatedAt)));
  for (const board of data.boards) {
    const inside = entries.filter((item) => item.boardSlug === board.slug);
    // 요금제 게시판은 글이 아니라 요금제 표라서 안에 든 글이 없어도 빈 화면이 아니다
    if (inside.length || board.type === 'plan') {
      pages.set(`/board/${board.slug}`, latest(inside.map((item) => item.updatedAt)));
    }
  }
  return pages;
}

/* ── RSS ── */

/** 종류마다 따로 자른다 — 한꺼번에 자르면 회원 글이 몰리는 날 시세·기사가 밀려난다 */
const FEED_LIMIT = { news: 30, sise: 50, price: 30, posts: 50 };

const paragraphs = (text: string) =>
  text
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);

const newsBody = (article: NewsArticle) => [
  article.summary,
  ...paragraphs(article.body),
  // 출처 표기는 퍼온 기사의 이용 조건이다. 지우면 안 된다.
  ...(article.sourceName ? [`출처: ${article.sourceName} (원문을 요약·재작성한 기사입니다)`] : []),
];

const sectionsBody = (summary: string, notice: string | null, sections: SiseSections) =>
  [
    summary,
    notice ?? '',
    ...paragraphs(sections.lead),
    ...sections.blocks.flatMap((block) => [block.heading, ...paragraphs(block.body)]),
    ...paragraphs(sections.closing),
  ].filter(Boolean);

/** 새 글 목록 — 기사 · 시세 리포트 · 기종 가격 리포트 · 게시글을 최근 것부터 */
export async function feedItems(): Promise<FeedItem[]> {
  const [news, siseReports, priceReports, postRows, boardGroups] = await Promise.all([
    content.listNews(),
    sise.listReports({ publishedOnly: true, limit: FEED_LIMIT.sise }),
    modelPrices.listReports({ publishedOnly: true }),
    posts.listForFeed(FEED_LIMIT.posts),
    boards.listBoardGroups(),
  ]);
  const newsBoard = boardGroups.flatMap((group) => group.boards).find((board) => board.type === 'news');

  const items: FeedItem[] = [
    ...(newsBoard ? news.slice(0, FEED_LIMIT.news) : []).map((article) => ({
      path: `/board/${newsBoard!.slug}/${article.id}`,
      title: article.title,
      category: article.category || newsBoard!.name,
      publishedAt: article.date,
      body: newsBody(article),
      images: article.images.map((image) => image.url),
    })),
    ...siseReports.map(({ sheet, ...report }) => ({
      path: `/sise/${report.slug}`,
      title: report.title,
      category: '지역별 시세',
      publishedAt: report.publishedAt ?? report.createdAt,
      body: sectionsBody(
        report.summary,
        // 빌려 온 숫자라는 말이 빠지면 다른 지역 값이 이 지역 값으로 읽힌다 (시세 글 화면과 같은 규칙)
        sheet.refRegion
          ? `공개된 ${sheet.region} 시세표를 찾지 못해 가까운 ${sheet.refRegion} 시세표를 참고로 실었습니다. 숫자는 모두 ${sheet.refRegion} 기준입니다.`
          : null,
        report.sections,
      ),
      // 시세표 원본 사진은 넣지 않는다 — 매장 상호·연락처가 박힌 남의 광고물이다
      images: [],
    })),
    ...priceReports.slice(0, FEED_LIMIT.price).map((report) => ({
      path: `/price/${report.slug}`,
      title: report.title,
      category: '기종별 가격',
      publishedAt: report.publishedAt ?? report.createdAt,
      body: sectionsBody(report.summary, null, report.sections),
      images: [],
    })),
    ...postRows.map((post) => ({
      path: `/board/${post.boardSlug}/${post.id}`,
      title: post.title,
      category: post.boardName,
      publishedAt: post.createdAt,
      body: paragraphs(post.content),
      images: post.thumbUrl ? [post.thumbUrl] : [],
    })),
  ];

  // 기사 날짜는 `2026-12-23` 뿐이라 시각이 있는 같은 날 글보다 뒤로 간다 — 그걸로 충분하다
  return items.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}
