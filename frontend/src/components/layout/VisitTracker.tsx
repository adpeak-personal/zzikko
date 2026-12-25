'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { openVisit, touchVisit } from '@/lib/visit';

/** 이만큼 손을 안 대면 자리를 비운 것으로 보고 시간을 멈춘다 */
const IDLE_MS = 2 * 60 * 1000;
const SEND_EVERY = 15;

const post = (path: string, body: object) =>
  fetch(`/api/v1${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: true, // 창을 닫는 순간에도 보내진다
  });

const pageTitle = () => document.title.replace(/\s*\|\s*찍고.*$/, '');

/**
 * 방문자 리포트의 재료를 보낸다 (`/admin/visits`). 화면에는 아무것도 그리지 않는다.
 *
 * 머문 시간은 **화면이 앞에 있고 손을 대고 있는 동안만** 센다 — 탭을 열어 두고 잊은 시간까지
 * 넣으면 평균이 쓸모없어진다. 실패는 전부 조용히 넘긴다.
 */
export function VisitTracker() {
  const pathname = usePathname();
  const skip = pathname.startsWith('/admin');

  useEffect(() => {
    if (skip) return;
    let stop: (() => void) | undefined;
    // 개발 모드는 화면을 켰다 껐다 다시 켠다 — 한 박자 늦춰 두 번 세지 않는다
    const start = setTimeout(() => {
      stop = watch(pathname);
    }, 0);
    return () => {
      clearTimeout(start);
      stop?.();
    };
  }, [pathname, skip]);

  return null;
}

/** 한 쪽을 보는 동안. 돌려주는 함수를 부르면 마무리하고 멈춘다 */
function watch(pathname: string): (() => void) | undefined {
  const ids = openVisit();
  if (!ids) return;

  const params = new URLSearchParams(window.location.search);
  const opened = post('/visits', {
    ...ids,
    path: pathname,
    referrer: document.referrer || null,
    utmSource: params.get('utm_source'),
    utmMedium: params.get('utm_medium'),
    utmCampaign: params.get('utm_campaign'),
    adClick: params.has('gclid') ? 'google' : params.has('NaPm') || params.has('n_media') ? 'naver' : params.has('fbclid') ? 'meta' : null,
    search: pathname === '/search' ? params.get('q') : null,
  })
    .then((res) => (res.ok ? (res.json() as Promise<{ view: number | null }>) : null))
    .then((body) => body?.view ?? null)
    .catch(() => null);

  let view: number | null = null;
  let seconds = 0;
  let sent = -1;
  let title: string | null = null;
  let lastInput = Date.now();

  const send = () => {
    if (!view || seconds === sent) return;
    sent = seconds;
    void post('/visits/stay', { visit: ids.visit, view, seconds, title }).catch(() => {});
  };
  void opened.then((id) => {
    view = id;
  });

  const onInput = () => {
    lastInput = Date.now();
  };
  const timer = setInterval(() => {
    if (document.visibilityState !== 'visible' || Date.now() - lastInput > IDLE_MS) return;
    seconds += 1;
    // 제목은 화면이 그려진 뒤에 바뀐다 — 넘어온 직후에 읽으면 앞 쪽 제목이다
    title = pageTitle();
    if (seconds % SEND_EVERY === 0) {
      touchVisit();
      send();
    }
  }, 1000);
  const onHide = () => {
    if (document.visibilityState === 'hidden') send();
  };
  const inputs = ['scroll', 'pointerdown', 'pointermove', 'keydown', 'touchstart'] as const;
  inputs.forEach((name) => window.addEventListener(name, onInput, { passive: true }));
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', send);

  // 바깥으로 나가는 버튼 — `data-visit-click` 을 단 링크만 센다
  const onClick = (event: MouseEvent) => {
    const type = (event.target as Element | null)?.closest?.('[data-visit-click]')?.getAttribute('data-visit-click');
    if (type) void post('/visits/click', { visit: ids.visit, type }).catch(() => {});
  };
  document.addEventListener('click', onClick);

  return () => {
    clearInterval(timer);
    inputs.forEach((name) => window.removeEventListener(name, onInput));
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', send);
    document.removeEventListener('click', onClick);
    // 번호를 받기 전에 넘어갔으면 받는 대로 보낸다
    void opened.then(send);
  };
}
