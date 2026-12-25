import type { MetadataRoute } from 'next';
import { connection } from 'next/server';
import { apiGetPublic } from '@/lib/api.server';
import { SITE_URL } from '@/lib/seo';

/**
 * 사이트맵.
 *
 * 시세 리포트(/sise)는 사이트 메뉴에 걸지 않으므로 검색엔진이 여기서만 찾아간다.
 * 한 시간마다 다시 만든다 — 글이 올라올 때마다 만들 이유는 없다.
 *
 * ⚠️ **쿠키를 읽는 `apiGet` 을 쓰지 말 것.** 글 2만 건을 요청마다 DB 에서 긁게 된다.
 * 로그인과 무관한 내용이라 쿠키도 필요 없다.
 *
 * ⚠️ **빌드 때 미리 만들게 두지 말 것 — `connection()` 으로 막는다.**
 *    예전엔 `export const revalidate = 3600` 만 걸어 두었는데, 그러면 Next 가 `next build`
 *    에서 이 길을 미리 구워 둔다. 그런데 **도커 빌드 중에는 백엔드가 떠 있지 않아서**
 *    `/sitemap` 호출이 실패하고, `apiGetPublic` 이 그걸 삼켜 `null` 을 준다. 결국
 *    **아래 `fixed` 5줄짜리 사이트맵이 구워진 채 배포되고, 1시간 동안 그게 나갔다**
 *    (실측: 운영 sitemap.xml 에 주소가 5개뿐. 기사·기종·비교·시세·글이 통째로 빠져 있었다).
 *    배포가 잦으니 크롤러가 그 창에 걸릴 확률도 높다.
 *
 * ⚠️ **대신 `dynamic = 'force-dynamic'` 을 쓰면 안 된다.** 그건 이 길의 `fetch` 를 전부
 *    `no-store` 로 바꿔 버려서(Next 규칙), 크롤러가 두드릴 때마다 백엔드를 치게 된다 —
 *    피하려던 바로 그 상황이다. `connection()` 은 **렌더만** 요청 시점으로 미룬다.
 *
 * ⚠️ `fetchCache` 가 필요한 이유: 기본값 `'auto'` 는 **요청 시점 API 뒤에 나오는 `fetch`
 *    를 캐시하지 않는다.** `connection()` 이 바로 그 API 라, 이게 없으면 아래 호출이
 *    매 요청마다 백엔드로 나간다. `'default-cache'` 는 `fetch` 가 직접 준 옵션
 *    (여기선 `revalidate: 3600`)을 그대로 살려 준다.
 *
 * ⚠️ **모르는 `lastModified` 는 `new Date()` 로 채우지 말고 비워 둔다.**
 *    예전엔 홈·게시판·비교에 `new Date()` 를 넣었는데, 그건 "크롤러가 긁는 순간" 이라
 *    95개 중 45개가 매번 '방금 수정됨' 으로 나갔다. 구글은 lastmod 가 부정확하면
 *    **그 사이트의 lastmod 를 통째로 무시한다** — 진짜 날짜가 든 나머지 50개
 *    (기사·기종·시세·글)까지 같이 버려진다. 값이 없는 건 "모른다" 로 읽히고,
 *    틀린 값보다 낫다. 백엔드가 그 날짜를 내려주게 되면 그때 채울 것.
 */
export const fetchCache = 'default-cache';

/** 백엔드에서 재료를 다시 받아오는 주기(초) */
const REVALIDATE = 3600;


/** 기사·기종은 posts 와 다른 테이블이라 백엔드가 따로 내려준다 */
interface ContentEntry {
  id: number;
  boardSlug: string;
  updatedAt: string;
}

interface SitemapData {
  posts: ContentEntry[];
  sise: { slug: string; updatedAt: string }[];
  price?: { slug: string; updatedAt: string }[];
  boards: string[];
  compare: string[];
  news: ContentEntry[];
  specs: ContentEntry[];
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // 여기서 프리렌더가 멈춘다 — 아래는 전부 요청이 들어온 뒤에 돈다
  await connection();

  // lastModified 를 비워 둔 이유는 위 주석 참고 — 이 목록은 언제 바뀌었는지 알 길이 없다
  const fixed: MetadataRoute.Sitemap = [
    { url: SITE_URL, changeFrequency: 'daily', priority: 1 },
    { url: `${SITE_URL}/sise`, changeFrequency: 'daily', priority: 0.9 },
    { url: `${SITE_URL}/price`, changeFrequency: 'daily', priority: 0.9 },
    { url: `${SITE_URL}/compare`, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${SITE_URL}/seller`, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${SITE_URL}/guide`, changeFrequency: 'monthly', priority: 0.4 },
  ];

  // 백엔드가 잠깐 안 되더라도 빈 사이트맵보다는 고정 주소라도 내보낸다
  const data = await apiGetPublic<SitemapData>('/sitemap', REVALIDATE);
  if (!data) return fixed;

  const entry = (
    item: ContentEntry,
    changeFrequency: 'weekly' | 'monthly',
    priority: number,
  ) => ({
    url: `${SITE_URL}/board/${item.boardSlug}/${item.id}`,
    lastModified: new Date(item.updatedAt),
    changeFrequency,
    priority,
  });

  return [
    ...fixed,
    ...data.boards.map((slug) => ({
      url: `${SITE_URL}/board/${slug}`,
      changeFrequency: 'daily' as const,
      priority: 0.6,
    })),
    // 시세 리포트 — 사이트 안에 링크가 적어서 사이트맵 비중이 크다
    ...data.sise.map((item) => ({
      url: `${SITE_URL}/sise/${item.slug}`,
      lastModified: new Date(item.updatedAt),
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    })),
    // 기종 가격 리포트 — 시세 리포트처럼 메뉴에 걸지 않는다
    ...(data.price ?? []).map((item) => ({
      url: `${SITE_URL}/price/${item.slug}`,
      lastModified: new Date(item.updatedAt),
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    })),
    // 비교 페이지 — 사이트 안에 링크가 적어 사이트맵이 중요한 쪽이다
    ...(data.compare ?? []).map((slug) => ({
      url: `${SITE_URL}/compare/${slug}`,
      changeFrequency: 'monthly' as const,
      priority: 0.7,
    })),
    // 기사 — 검색에 걸리라고 쓰는 글이라 회원 글보다 높게 둔다
    ...(data.news ?? []).map((item) => entry(item, 'weekly', 0.7)),
    // 기종 사양 — 한 번 쓰면 거의 안 바뀐다
    ...(data.specs ?? []).map((item) => entry(item, 'monthly', 0.6)),
    ...data.posts.map((post) => entry(post, 'weekly', 0.5)),
  ];
}
