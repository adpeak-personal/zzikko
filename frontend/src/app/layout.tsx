import type { Metadata } from 'next';
import { SITE, SITE_TITLE } from '@/config/brand';
import { DEFAULT_OG_IMAGE, SITE_URL } from '@/lib/seo';
import { VisitTracker } from '@/components/layout/VisitTracker';
import './globals.css';

/**
 * `metadataBase` 가 있어야 og:image 에 상대경로를 쓸 수 있고, 카톡·트위터가
 * 주소를 제대로 푼다. 없으면 Next 가 빌드마다 경고를 띄우고 localhost 로 찍는다.
 */
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_TITLE, template: `%s | ${SITE.name}` },
  description: SITE.description,
  openGraph: {
    type: 'website',
    siteName: SITE.name,
    locale: 'ko_KR',
    // ⚠️ title·description 을 적지 말 것. 적으면 openGraph 를 따로 안 만든 페이지(목록들)가 전부
    //    사이트 이름으로 공유된다. 비워 두면 Next 가 그 페이지의 제목·설명으로 채운다.
    images: [DEFAULT_OG_IMAGE],
  },
  /**
   * 트위터 카드.
   *
   * 이게 없으면 X·디스코드·슬랙이 og 만 보고 **작은 네모 카드**로 그린다 — 1200×630 으로
   * 만들어 둔 이미지가 쓸모없어진다. 제목·설명·이미지는 Next 가 페이지의 것으로 채워 주므로
   * 여기선 종류만 정한다(페이지가 `twitter` 를 따로 정의하지 않는 한 이 값이 상속된다).
   */
  twitter: { card: 'summary_large_image' },
  /*
   * 검색엔진 소유확인.
   *
   * 공개되라고 있는 값이라 비밀이 아니다 — HTML 에 그대로 찍힌다. 커밋해도 된다.
   *
   * ⚠️ **지우면 소유확인이 풀린다.** 한 번 확인됐다고 떼면 안 된다 — 네이버·구글이
   *    주기적으로 다시 확인하고, 없으면 등록이 해제되면서 수집도 같이 멈춘다.
   *    실제로 11/11 에 사이트를 갈아끼우면서 옛 인증이 사라진 적이 있다.
   *
   * ⚠️ 네이버는 **주소 형태마다 다른 사이트로 본다**(`https://zzikko.co.kr` 과
   *    `www.zzikko.co.kr` 과 `http://` 가 전부 따로다). 등록한 주소와 canonical 이
   *    어긋나면 수집이 안 붙는다.
   */
  verification: {
    google: 'XAdDXyqjZVQnNUaLAKQMbSeV48szMqsBGt1MLDr1L54',
    other: { 'naver-site-verification': '43e1cec7e55f2f2a5f08c499c7b42e5efb764d67' },
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <head>
        {/*
         * 피드 리더·크롤러가 RSS 를 찾아가는 길 (`app/rss.xml/route.ts`).
         *
         * ⚠️ 이걸 `metadata.alternates.types` 로 넣으면 안 된다 — 페이지가 `alternates`
         *    (canonical)를 정의하는 순간 루트 것이 **통째로 덮여서** RSS 링크가 조용히
         *    사라진다(openGraph 와 같은 규칙). 실제로 홈에서 그렇게 빠졌다.
         *    모든 쪽에 있어야 하는 링크라 head 에 직접 둔다.
         */}
        <link rel="alternate" type="application/rss+xml" title={SITE.name} href="/rss.xml" />
        {/* 외부 폰트를 못 불러오면 시스템 한글 글꼴로 표시된다 */}
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"
        />
      </head>
      {/* 화면 껍데기(헤더·사이드바)는 (cafe) / (admin) 레이아웃이 각각 만든다 */}
      <body className="flex min-h-screen flex-col">
        {children}
        <VisitTracker />
      </body>
    </html>
  );
}
