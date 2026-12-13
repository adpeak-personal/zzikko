import { connection } from 'next/server';
import { apiGetPublic } from '@/lib/api.server';
import { SITE } from '@/config/brand';
import { SITE_URL } from '@/lib/seo';
import type { Board, NewsArticle } from '@/lib/types';

/**
 * 기사 RSS.
 *
 * **기사 게시판만 내보낸다.** 회원 글·시세 글은 넣지 않는다 — RSS 를 읽는 쪽(네이버·다음,
 * AI 크롤러, 피드 리더)이 기대하는 건 "새로 나온 읽을거리" 고, 시세 글은 지역당 하나를
 * 계속 갈아끼우는 글이라 피드에 올리면 같은 항목이 매일 새 글처럼 나간다.
 *
 * ⚠️ 게시판 slug 를 'news' 라고 박지 말 것 — 어드민에서 바꿀 수 있다.
 *    사이트맵과 같은 규칙으로 `boards.type === 'news'` 인 게시판을 찾아 쓴다.
 *
 * ⚠️ 사이트맵과 **같은 이유로** `connection()` + `fetchCache` 를 건다. 빌드 때 미리
 *    구우면 백엔드가 없어서 빈 피드가 배포된다. 자세한 설명은 `app/sitemap.ts` 참고.
 */
export const fetchCache = 'default-cache';

/** 백엔드에서 기사를 다시 받아오는 주기(초) */
const REVALIDATE = 3600;

/** 피드에 담을 최대 건수 — 리더는 최근 것만 본다 */
const LIMIT = 30;

/** XML 에서 뜻이 달라지는 다섯 글자. 기사 제목에 `&` 하나만 들어가도 피드가 통째로 깨진다 */
const escape = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/**
 * RFC 822 — RSS 2.0 이 요구하는 날짜 형식이다(ISO 8601 이 아니다).
 *
 * 기사의 `date` 는 `2026-12-13` 처럼 날짜뿐이라 그대로 `new Date()` 에 넣으면 UTC 자정으로
 * 읽힌다. 한국 시간으로 치면 전날 09:00 이 되어 **피드에서 날짜가 하루 밀어진다.**
 * 그래서 KST(+09:00) 를 붙여서 읽는다.
 */
function rfc822(date: string) {
  const parsed = new Date(/^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T09:00:00+09:00` : date.replace(' ', 'T'));
  return Number.isNaN(parsed.getTime()) ? new Date().toUTCString() : parsed.toUTCString();
}

export async function GET() {
  await connection();

  const [boards, news] = await Promise.all([
    apiGetPublic<{ items: { name: string; boards: Board[] }[] }>('/boards', REVALIDATE),
    apiGetPublic<{ items: NewsArticle[] }>('/news', REVALIDATE),
  ]);

  const slug = boards?.items.flatMap((group) => group.boards).find((board) => board.type === 'news')?.slug;
  // 기사 게시판이 없거나 백엔드가 안 되면 빈 피드를 내보낸다 — 500 보다 낫다
  const items = slug ? (news?.items ?? []).slice(0, LIMIT) : [];

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escape(`${SITE.name} — IT 소식`)}</title>
    <link>${SITE_URL}/board/${slug ?? ''}</link>
    <description>${escape(SITE.description)}</description>
    <language>ko</language>
    <lastBuildDate>${items[0] ? rfc822(items[0].date) : new Date().toUTCString()}</lastBuildDate>
    <atom:link href="${SITE_URL}/rss.xml" rel="self" type="application/rss+xml" />
${items
  .map((article) => {
    const url = `${SITE_URL}/board/${slug}/${article.id}`;
    return `    <item>
      <title>${escape(article.title)}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <pubDate>${rfc822(article.date)}</pubDate>
      <description>${escape(article.summary)}</description>${
        article.category ? `\n      <category>${escape(article.category)}</category>` : ''
      }
    </item>`;
  })
  .join('\n')}
  </channel>
</rss>
`;

  return new Response(body, {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      // 리더가 자주 두드린다 — 10분은 캐시해도 된다
      'Cache-Control': 'public, max-age=600',
    },
  });
}
