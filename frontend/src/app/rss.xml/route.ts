import { connection } from 'next/server';
import { apiGetPublic } from '@/lib/api.server';
import { SITE } from '@/config/brand';
import { SITE_URL } from '@/lib/seo';
import type { FeedItem } from '@/lib/types';

/**
 * RSS — 기사 · 시세 리포트 · 기종 가격 리포트 · 게시글을 최근 것부터 본문까지 내보낸다.
 *
 * 무엇을 몇 건 담을지는 백엔드(`lib/publicPages.ts`)가 정한다. 시세 글은 지역당 하나를 계속
 * 갈아끼우지만 주소(guid)가 그대로라 받는 쪽에 같은 글이 여러 번 쌓이지 않는다.
 *
 * ⚠️ 사이트맵과 **같은 이유로** `connection()` + `fetchCache` 를 건다. 빌드 때 미리
 *    구우면 백엔드가 없어서 빈 피드가 배포된다. 자세한 설명은 `app/sitemap.ts` 참고.
 */
export const fetchCache = 'default-cache';

/** 백엔드에서 글을 다시 받아오는 주기(초) — 새 글이 늦지 않게 나가야 해서 사이트맵보다 짧다 */
const REVALIDATE = 600;

/**
 * XML 에서 뜻이 달라지는 다섯 글자. 제목에 `&` 하나만 들어가도 피드가 통째로 깨진다.
 * 회원이 붙여넣은 글에는 XML 에 아예 넣을 수 없는 제어문자가 섞이기도 해서 함께 걷어낸다.
 */
const escape = (value: string) =>
  value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .toWellFormed()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/**
 * RFC 822 — RSS 2.0 이 요구하는 날짜 형식이다(ISO 8601 이 아니다).
 *
 * DB 시각은 한국 시간인데 시간대가 안 적혀 있다. 그대로 `new Date()` 에 넣으면 서버 시간대로
 * 읽혀 9시간이 밀리므로 KST(+09:00)를 붙인다. 기사는 날짜뿐이라 아침 9시로 둔다.
 */
function rfc822(date: string) {
  const time = date.length === 10 ? `${date}T09:00:00` : date.replace(' ', 'T');
  const parsed = new Date(`${time}+09:00`);
  return Number.isNaN(parsed.getTime()) ? new Date().toUTCString() : parsed.toUTCString();
}

/** 본문 HTML. 문단은 전부 평문이라 여기서 붙인 태그 말고는 태그가 없다 */
const toHtml = (item: FeedItem) =>
  [
    ...item.images.map((url) => `<p><img src="${escape(new URL(url, SITE_URL).href)}" alt="${escape(item.title)}" /></p>`),
    ...item.body.map((text) => `<p>${escape(text).replace(/\n/g, '<br />')}</p>`),
  ].join('');

export async function GET() {
  await connection();

  // 백엔드가 안 되면 빈 피드를 내보낸다 — 500 보다 낫다
  const items = (await apiGetPublic<{ items: FeedItem[] }>('/feed', REVALIDATE))?.items ?? [];

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escape(SITE.name)}</title>
    <link>${SITE_URL}</link>
    <description>${escape(SITE.description)}</description>
    <language>ko</language>
    <lastBuildDate>${items[0] ? rfc822(items[0].publishedAt) : new Date().toUTCString()}</lastBuildDate>
    <atom:link href="${SITE_URL}/rss.xml" rel="self" type="application/rss+xml" />
${items
  .map((item) => {
    const url = escape(SITE_URL + encodeURI(item.path));
    // description 에 HTML 을 넣을 때는 태그까지 한 번 더 escape 하는 게 RSS 규격이다
    return `    <item>
      <title>${escape(item.title)}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <pubDate>${rfc822(item.publishedAt)}</pubDate>
      <category>${escape(item.category)}</category>
      <description>${escape(toHtml(item))}</description>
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
