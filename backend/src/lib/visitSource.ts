/**
 * 어디서 들어왔는지 이름 붙이기.
 *
 * 브라우저는 대개 앞 주소의 **도메인까지만** 알려 준다. 그래서 "네이버 검색" 까지는 알아도
 * 무슨 말로 검색했는지는 모른다. 광고나 카톡으로 뿌리는 링크는 주소 뒤에 `?utm_source=…` 를 붙이면 따로 센다.
 */
export interface SourceInput {
  referrer?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  /** 광고 클릭 표시(gclid, NaPm …)가 주소에 있었는지 */
  adClick?: 'google' | 'naver' | 'meta' | null;
  userAgent?: string;
}

const HOSTS: [RegExp, string][] = [
  [/(^|\.)(m\.)?blog\.naver\.com$/, '네이버 블로그'],
  [/(^|\.)cafe\.naver\.com$/, '네이버 카페'],
  [/(^|\.)search\.naver\.com$/, '네이버 검색'],
  [/(^|\.)naver\.(com|me)$/, '네이버 기타'],
  [/(^|\.)google\.[a-z.]+$/, '구글 검색'],
  [/(^|\.)daum\.net$/, '다음'],
  [/(^|\.)bing\.com$/, '빙'],
  [/(^|\.)(chatgpt\.com|openai\.com|perplexity\.ai|claude\.ai|copilot\.microsoft\.com)$/, 'AI 검색'],
  [/(^|\.)(kakao\.com|kakaocorp\.com)$/, '카카오톡'],
  [/(^|\.)instagram\.com$/, '인스타그램'],
  [/(^|\.)(facebook\.com|fb\.com)$/, '페이스북'],
  [/(^|\.)threads\.(net|com)$/, '스레드'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, '유튜브'],
  [/(^|\.)(t\.co|twitter\.com|x\.com)$/, 'X(트위터)'],
];

/** 앱 안에서 열면 앞 주소가 비어 있는 경우가 많다 — 브라우저 이름으로 알아본다 */
const APPS: [RegExp, string][] = [
  [/KAKAOTALK/i, '카카오톡'],
  [/Instagram/i, '인스타그램'],
  [/FBAN|FBAV/i, '페이스북'],
  [/NAVER\(inapp/i, '네이버 앱'],
];

export const DIRECT = '직접 방문';

function parseUrl(value?: string | null): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

/**
 * 저장할 앞 주소. **물음표 뒤는 버린다** — 남의 사이트 주소에 개인정보가 붙어 올 수 있다.
 * 네이버 블로그만 글 번호가 물음표 뒤에 있어서, 어느 글인지 알 수 있게 그 둘만 옮겨 적는다.
 */
export function cleanReferrer(value: string | null | undefined, ownHost: string): string | null {
  const url = parseUrl(value);
  if (!url || sameSite(url.hostname, ownHost)) return null;
  const host = url.hostname.replace(/^www\./, '');
  if (/(^|\.)blog\.naver\.com$/.test(host)) {
    const id = url.searchParams.get('blogId');
    const no = url.searchParams.get('logNo');
    if (id && no && /^[\w-]+$/.test(id) && /^\d+$/.test(no)) return `blog.naver.com/${id}/${no}`;
  }
  return `${host}${url.pathname === '/' ? '' : url.pathname}`.slice(0, 300);
}

const bare = (host: string) => host.replace(/^www\./, '').replace(/:\d+$/, '');
const sameSite = (a: string, b: string) => bare(a) === bare(b);

export function classify(input: SourceInput, ownHost: string): { source: string; isAd: boolean } {
  const isAd = Boolean(input.adClick) || /^(cpc|ppc|ad|ads|paid|display|banner|paid[_-]?social)$/i.test(input.utmMedium ?? '');
  const app = APPS.find(([pattern]) => pattern.test(input.userAgent ?? ''))?.[1];

  if (input.adClick === 'google') return { source: '구글 광고', isAd };
  if (input.adClick === 'naver') return { source: '네이버 광고', isAd };

  // 우리가 직접 붙인 이름이 가장 정확하다
  if (input.utmSource) return { source: `${input.utmSource}${isAd ? ' 광고' : ''}`.slice(0, 60), isAd };
  if (input.adClick === 'meta' && app) return { source: `${app} 광고`, isAd };

  const url = parseUrl(input.referrer);
  if (url && !sameSite(url.hostname, ownHost)) {
    const host = bare(url.hostname);
    return { source: (HOSTS.find(([pattern]) => pattern.test(host))?.[1] ?? host).slice(0, 60), isAd };
  }
  return { source: app ?? DIRECT, isAd };
}

/** 검색 로봇·미리보기 봇 — 사람이 아니므로 세지 않는다 */
export const isBot = (userAgent = '') =>
  !userAgent ||
  /bot\b|bot\/|crawl|spider|slurp|yeti|headless|lighthouse|pagespeed|preview|scrap|facebookexternalhit|python|curl|axios|node-fetch/i.test(
    userAgent,
  );

export function deviceOf(userAgent = ''): 'mobile' | 'tablet' | 'desktop' {
  if (/iPad|Tablet|Android(?!.*Mobile)/i.test(userAgent)) return 'tablet';
  return /Mobi|iPhone|Android/i.test(userAgent) ? 'mobile' : 'desktop';
}
