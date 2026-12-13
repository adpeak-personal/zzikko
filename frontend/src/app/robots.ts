import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/seo';


/**
 * 크롤러 안내.
 *
 * /sise 는 **막지 않는다.** 사이트 메뉴에 안 걸릴 뿐 검색에 걸리라고 만든 글이다.
 * 로그인·어드민·글쓰기처럼 색인될 이유가 없는 곳만 막는다.
 *
 * ⚠️ `/search` 도 막는다. 검색어 조합이 무한이라 열어 두면 **내용이 거의 같은 주소가
 *    끝없이 생기고**, 크롤러가 그걸 도느라 정작 기사·시세 글을 늦게 가져간다.
 *    (상세 페이지의 `noindex` 와 겹쳐 보이지만 역할이 다르다 — robots 는 "들어오지 마라",
 *    noindex 는 "들어와도 색인하지 마라" 다. 둘 중 하나만으로는 새는 길이 있다.)
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/admin', '/admin/', '/write', '/mypage', '/login', '/signup', '/api/', '/search'],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
