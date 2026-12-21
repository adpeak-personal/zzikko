import { Header } from '@/components/layout/Header';
import { Footer } from '@/components/layout/Footer';
import { Sidebar } from '@/components/layout/Sidebar';
import { SITE } from '@/config/brand';
import { DEFAULT_OG_IMAGE, SITE_URL } from '@/lib/seo';

/**
 * 사이트 전체 구조화 데이터.
 *
 * 글 단위 JSON-LD(기사·기종·비교·시세)는 각 페이지가 직접 그린다. 여기 있는 건
 * **"이 사이트가 무엇인가"** 한 번만 말해 주는 것이다 — 검색엔진이 사이트 이름을
 * 주소 대신 쓰고, AI 검색이 인용할 때 발행 주체를 적을 수 있다.
 *
 * `SearchAction` 은 구글이 검색 결과 아래에 붙여 주는 사이트 내 검색창(sitelinks
 * searchbox)용이다. 주소 틀만 알려 주는 것이라 `/search` 를 robots 로 막은 것과
 * 어긋나지 않는다 — 크롤러가 긁는 게 아니라 **사람이 눌렀을 때** 가는 주소다.
 *
 * ⚠️ 여기에 매장·가격 같은 걸 넣지 말 것. 우리가 파는 게 아니다(기종 페이지에
 *    `offers` 를 안 넣는 것과 같은 이유).
 */
const SITE_JSON_LD = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      url: SITE_URL,
      name: SITE.name,
      alternateName: SITE.alternateName,
      description: SITE.description,
      inLanguage: 'ko-KR',
      publisher: { '@id': `${SITE_URL}/#organization` },
      potentialAction: {
        '@type': 'SearchAction',
        target: { '@type': 'EntryPoint', urlTemplate: `${SITE_URL}/search?q={search_term_string}` },
        'query-input': 'required name=search_term_string',
      },
    },
    {
      '@type': 'Organization',
      '@id': `${SITE_URL}/#organization`,
      name: SITE.name,
      alternateName: SITE.alternateName,
      description: SITE.description,
      url: SITE_URL,
      logo: { '@type': 'ImageObject', url: `${SITE_URL}${DEFAULT_OG_IMAGE.url}` },
      // 계정이 없으면 칸 자체를 뺀다 — 빈 `sameAs` 는 알려 주는 게 없다
      ...(SITE.profiles.length ? { sameAs: SITE.profiles } : {}),
    },
  ],
};

export default function CafeLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script
        type="application/ld+json"
        // 우리가 만든 상수라 외부 입력이 섞이지 않는다
        dangerouslySetInnerHTML={{ __html: JSON.stringify(SITE_JSON_LD) }}
      />
      <Header />
      <div className="mx-auto flex w-full max-w-6xl flex-1 gap-6 px-4 py-6">
        <Sidebar />
        <main className="min-w-0 flex-1">{children}</main>
      </div>
      <Footer />
    </>
  );
}
