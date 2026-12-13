import type { Metadata } from 'next';
import { SITE } from '@/config/brand';
import { DEFAULT_OG_IMAGE, SITE_URL } from '@/lib/seo';
import './globals.css';

/**
 * `metadataBase` 가 있어야 og:image 에 상대경로를 쓸 수 있고, 카톡·트위터가
 * 주소를 제대로 푼다. 없으면 Next 가 빌드마다 경고를 띄우고 localhost 로 찍는다.
 */
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${SITE.name} — ${SITE.tagline}`, template: `%s | ${SITE.name}` },
  description: SITE.description,
  openGraph: {
    type: 'website',
    siteName: SITE.name,
    locale: 'ko_KR',
    title: `${SITE.name} — ${SITE.tagline}`,
    description: SITE.description,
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
        <link rel="alternate" type="application/rss+xml" title={`${SITE.name} — IT 소식`} href="/rss.xml" />
        {/* 외부 폰트를 못 불러오면 시스템 한글 글꼴로 표시된다 */}
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"
        />
      </head>
      {/* 화면 껍데기(헤더·사이드바)는 (cafe) / (admin) 레이아웃이 각각 만든다 */}
      <body className="flex min-h-screen flex-col">{children}</body>
    </html>
  );
}
