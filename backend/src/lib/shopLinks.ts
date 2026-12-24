/**
 * 매장이 글 아래에 붙이는 링크 두 개를 검사한다.
 *
 * ⚠️ **이게 없으면 에디터에서 링크 버튼을 뺀 것이 아무 소용이 없다.** 시세 글에서 링크를 막은
 *    이유는 매장이 아무 데나 보내지 못하게 하려는 것인데, 매장 설정에 주소를 자유롭게 적을 수
 *    있으면 그 칸이 그대로 같은 통로가 된다. 그래서 **호스트를 묶는다** — 적을 수는 있어도
 *    카카오톡과 사전승낙서 조회처 말고는 저장되지 않는다.
 *
 * 글마다 받지 않고 매장에 한 번 적어 두는 이유: 카톡 주소를 바꾸면 **예전 글까지 같이** 고쳐져야
 * 한다. 글 안에 넣어 두면 지난 글은 죽은 링크로 남는다.
 */

/** 호스트가 허용 목록에 있거나 그 하위 도메인인지 */
const hostAllowed = (host: string, allowed: readonly string[]) =>
  allowed.some((base) => host === base || host.endsWith(`.${base}`));

function check(value: string, allowed: readonly string[], label: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`${label} 주소가 올바르지 않습니다.`);
  }

  // http 도 받는다 — 사전승낙서 조회처가 https 가 아닐 수 있다. 그 밖(javascript:, data:)은 막는다
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`${label} 주소가 올바르지 않습니다.`);
  }
  if (!hostAllowed(url.hostname.toLowerCase(), allowed)) {
    throw new Error(`${label} 주소는 ${allowed.join(' 또는 ')} 만 넣을 수 있습니다.`);
  }
  // 적힌 그대로가 아니라 **파싱한 결과**를 저장한다 — 공백·대문자 호스트가 섞이지 않게
  return url.toString();
}

/** 오픈채팅(`open.kakao.com/o/...`)과 채널(`pf.kakao.com/_xxx`) 둘 다 쓴다 */
const KAKAO_HOSTS = ['open.kakao.com', 'pf.kakao.com', 'kakao.com'] as const;

/** 사전승낙서 확인 — `ictmarket.or.kr:8443/precon/pop_CertIcon.do?PRECON_REQ_ID=...` 형식 */
const PRECON_HOSTS = ['ictmarket.or.kr'] as const;

export const checkKakaoUrl = (value: string) => check(value, KAKAO_HOSTS, '카카오톡');
export const checkPreconUrl = (value: string) => check(value, PRECON_HOSTS, '사전승낙서');
