/**
 * 방문 번호 — 브라우저 전용.
 *
 * ⚠️ 쿠키를 쓰지 않고, **날짜가 바뀌면 사람 번호를 새로 만든다.** 어제 온 사람과 오늘 온 사람이
 *    같은지 우리도 알 수 없다. 개인정보처리방침의 "개인을 알아볼 수 없는 형태" 라는 약속이라
 *    편하다고 오래 가는 번호로 바꾸지 말 것. "다시 온 사람" 은 번호 없이 온 적이 있는지만 본다.
 */
const KEY = 'zz_visit';
const FIRST = 'zz_first';
/** 이만큼 아무 일이 없다가 다시 보면 새 방문이다 */
const GAP_MS = 30 * 60 * 1000;

interface State {
  visit: string;
  visitor: string;
  day: string;
  last: number;
}

const today = () => new Date().toLocaleDateString('sv-SE');

function read(): State | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as State | null;
  } catch {
    return null;
  }
}

/** 지금 방문을 이어 가거나 새로 연다. 저장소를 막아 둔 브라우저면 null — 그땐 세지 않는다 */
export function openVisit(): { visit: string; visitor: string; returning: boolean } | null {
  try {
    const now = Date.now();
    const day = today();
    const old = read();
    const state: State = {
      visit: old && now - old.last < GAP_MS ? old.visit : crypto.randomUUID(),
      visitor: old && old.day === day ? old.visitor : crypto.randomUUID(),
      day,
      last: now,
    };
    localStorage.setItem(KEY, JSON.stringify(state));
    const first = localStorage.getItem(FIRST);
    if (!first) localStorage.setItem(FIRST, day);
    return { visit: state.visit, visitor: state.visitor, returning: Boolean(first && first < day) };
  } catch {
    return null;
  }
}

/** 보고 있는 동안은 방문이 끝나지 않게 */
export function touchVisit() {
  const state = read();
  if (!state) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...state, last: Date.now() }));
  } catch {
    // 저장소가 가득 찼거나 막혔다 — 통계 때문에 화면이 멈추면 안 된다
  }
}

/** 가입·글쓰기 요청에 실어 보낼 지금 방문 번호 */
export function currentVisit(): string | null {
  return typeof window === 'undefined' ? null : (read()?.visit ?? null);
}
