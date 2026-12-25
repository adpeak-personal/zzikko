/**
 * IndexNow — 글을 올리거나 고치거나 지우면 네이버에 "이 주소가 바뀌었다" 고 알린다.
 *
 * 글을 저장하는 곳마다 알림을 끼워 넣지 않고, **주기적으로 공개 주소 전체를 훑어 지난번에
 * 알린 것과 견준다.** 저장하는 길이 여러 군데(회원 글·기사·시세·기종·운영진 삭제와 복구)라
 * 하나씩 끼우면 새 기능이 생길 때마다 빠지는 곳이 나온다.
 *
 * 처음 도는 날은 견줄 기록이 없으니 공개 주소 전부를 한 번 알린다.
 *
 * ⚠️ 알림은 "와서 봐 달라" 는 부탁일 뿐 검색에 나온다는 보장이 아니다.
 * ⚠️ **운영에서만 돈다.** 개발 PC 의 글 번호는 운영과 달라서 엉뚱한 주소를 알리게 된다.
 */
import type { FastifyInstance } from 'fastify';
import { listNotified, removeNotified, saveNotified } from '../repositories/indexnow.js';
import { pageStamps } from './publicPages.js';

/**
 * 비밀이 아니다 — 우리 사이트가 맞는지 확인하는 값이라 `/{KEY}.txt` 로 공개돼 있어야 한다.
 * ⚠️ 바꾸려면 `frontend/public/{KEY}.txt` 도 이름과 내용을 같이 바꾼다. 어긋나면 403 이 온다.
 */
const KEY = '699522801d4af87ae018804c3915a0a3';
const SITE_URL = 'https://zzikko.co.kr';
const ENDPOINT = process.env.INDEXNOW_ENDPOINT ?? 'https://searchadvisor.naver.com/indexnow';
const ENABLED = process.env.INDEXNOW_ENABLED
  ? process.env.INDEXNOW_ENABLED === 'true'
  : process.env.NODE_ENV === 'production';

const INTERVAL_MS = 10 * 60 * 1000;
/** 배포 직후엔 프론트(키 파일)가 아직 안 떠 있을 수 있어 잠시 기다린다 */
const FIRST_RUN_DELAY_MS = Number(process.env.INDEXNOW_FIRST_DELAY_MS ?? 3 * 60 * 1000);
/** 규격상 한 번에 보낼 수 있는 최대 개수 */
const MAX_URLS = 10_000;

async function submit(paths: string[]): Promise<void> {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      host: new URL(SITE_URL).host,
      key: KEY,
      keyLocation: `${SITE_URL}/${KEY}.txt`,
      // 비교 페이지 주소에 한글이 들어 있다
      urlList: paths.map((path) => SITE_URL + encodeURI(path)),
    }),
    signal: AbortSignal.timeout(20_000),
  });
  // 202 는 "받았고 키는 나중에 확인하겠다" 는 뜻이라 성공으로 본다
  if (!res.ok) throw new Error(`IndexNow 응답 ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

/** 바뀐 주소만 골라 알린다. 실패하면 기록을 남기지 않아 다음 번에 다시 보낸다 */
export async function notifyChanges(): Promise<{ changed: number; removed: number }> {
  const [pages, notified] = await Promise.all([pageStamps(), listNotified()]);

  const changed = [...pages].filter(([path, stamp]) => notified.get(path) !== stamp).slice(0, MAX_URLS);
  const removed = [...notified.keys()].filter((path) => !pages.has(path)).slice(0, MAX_URLS - changed.length);
  if (changed.length + removed.length === 0) return { changed: 0, removed: 0 };

  await submit([...changed.map(([path]) => path), ...removed]);
  await saveNotified(changed);
  await removeNotified(removed);
  return { changed: changed.length, removed: removed.length };
}

export function startIndexNow(app: FastifyInstance) {
  if (!ENABLED) {
    app.log.info('네이버 자동 알림(IndexNow)이 꺼져 있습니다 — 운영에서만 켜집니다');
    return;
  }

  const run = async () => {
    try {
      const result = await notifyChanges();
      if (result.changed + result.removed > 0) app.log.info(result, '네이버에 바뀐 주소 알림');
    } catch (err) {
      app.log.error({ err }, '네이버 자동 알림 실패');
    }
  };

  const first = setTimeout(() => void run(), FIRST_RUN_DELAY_MS);
  const repeat = setInterval(() => void run(), INTERVAL_MS);
  // 서버가 내려갈 때 타이머가 프로세스를 붙잡지 않게
  first.unref();
  repeat.unref();

  app.addHook('onClose', async () => {
    clearTimeout(first);
    clearInterval(repeat);
  });

  app.log.info('네이버 자동 알림(IndexNow) 등록 — 10분마다');
}
