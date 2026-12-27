'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';

/*
 * 홈 맨 위 배너 — 옆으로 밀어서 넘긴다.
 *
 * 그림에는 글자를 넣지 않는다. 글자를 그림에 박으면 휴대폰에서 작아져 못 읽고, 문구를
 * 고칠 때마다 그림을 다시 만들어야 하고, 검색엔진도 못 읽는다. 문구는 아래 SLIDES 에서 고친다.
 *
 * ⚠️ 문구에 **요금 숫자를 적지 않는다.** 요금은 수시로 바뀌어서 목록과 어긋난다.
 */
const SLIDES = [
  {
    id: 'usim',
    href: '/board/usim',
    eyebrow: '쓰던 폰 그대로, 유심만 교체',
    title: '초특가 유심',
    desc: 'SKT 직영·알뜰폰 한눈에 비교',
    cta: '특가 유심 보기',
    bg: 'bg-zz-600',
    button: 'text-zz-700',
  },
  {
    id: 'deals',
    href: '/board/deals',
    eyebrow: '발품 팔지 말고 여기서',
    title: '휴대폰 성지',
    desc: '판매자가 직접 올리는 매장별 시세',
    cta: '성지 시세 보기',
    bg: 'bg-gray-900',
    button: 'text-gray-900',
  },
];

export function HeroBanner() {
  const track = useRef<HTMLUListElement>(null);
  const [current, setCurrent] = useState(0);

  const go = (index: number) => {
    const el = track.current;
    if (!el) return;
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: el.clientWidth * index, behavior: smooth ? 'smooth' : 'auto' });
  };

  return (
    <section aria-label="추천 게시판" aria-roledescription="배너" className="relative">
      {/* 홈의 h1. 다른 제목은 전부 h2 라, 여기가 비면 홈에 h1 이 하나도 없다 */}
      <h1 className="sr-only">찍고에서 만나는 초특가 유심과 휴대폰 성지</h1>

      {/* 밀어서 넘기는 건 브라우저의 스크롤 스냅이 한다 — 손가락 동작을 직접 흉내 내지 않는다 */}
      <ul
        ref={track}
        onScroll={(event) => {
          const el = event.currentTarget;
          setCurrent(Math.round(el.scrollLeft / el.clientWidth));
        }}
        className="scrollbar-none flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain rounded-2xl"
      >
        {SLIDES.map((slide, index) => (
          <li key={slide.id} className="w-full shrink-0 snap-start snap-always">
            <Link
              href={slide.href}
              draggable={false}
              className={`relative block aspect-3/2 overflow-hidden text-white sm:aspect-14/5 ${slide.bg}`}
            >
              <picture>
                <source media="(min-width: 640px)" srcSet={`/banner/${slide.id}.webp`} />
                <img
                  src={`/banner/${slide.id}-m.webp`}
                  alt=""
                  draggable={false}
                  loading={index === 0 ? 'eager' : 'lazy'}
                  fetchPriority={index === 0 ? 'high' : 'auto'}
                  className="absolute inset-0 h-full w-full object-cover"
                />
              </picture>

              <span className="relative flex h-full flex-col items-start p-5 sm:justify-center sm:px-14">
                <span className="text-[13px] font-semibold sm:text-sm">{slide.eyebrow}</span>
                <span className="mt-1 text-2xl min-[360px]:text-[28px] font-extrabold leading-tight tracking-tight sm:text-4xl lg:text-[42px]">
                  {slide.title}
                </span>
                <span className="mt-1.5 max-w-[9em] break-keep text-[13px] leading-snug sm:mt-2.5 sm:max-w-none sm:text-[15px]">{slide.desc}</span>
                <span
                  className={`mt-auto flex items-center gap-1 rounded-full bg-white px-3.5 py-2 text-[13px] font-bold sm:mt-5 sm:px-4.5 sm:py-2.5 sm:text-sm ${slide.button}`}
                >
                  {slide.cta} <ArrowRight size={15} />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {/* 마우스로는 밀 수 없으니 화살표를 둔다. 휴대폰에서는 손가락으로 민다 */}
      {current > 0 && (
        <button
          type="button"
          onClick={() => go(current - 1)}
          aria-label="이전 배너"
          className="absolute left-2.5 top-1/2 hidden -translate-y-1/2 rounded-full bg-black/25 p-2 text-white hover:bg-black/45 sm:block"
        >
          <ChevronLeft size={20} />
        </button>
      )}
      {current < SLIDES.length - 1 && (
        <button
          type="button"
          onClick={() => go(current + 1)}
          aria-label="다음 배너"
          className="absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded-full bg-black/25 p-2 text-white hover:bg-black/45 sm:block"
        >
          <ChevronRight size={20} />
        </button>
      )}

      <div className="absolute right-3 top-2.5 flex sm:bottom-1.5 sm:left-1/2 sm:right-auto sm:top-auto sm:-translate-x-1/2">
        {SLIDES.map((slide, index) => (
          <button
            key={slide.id}
            type="button"
            onClick={() => go(index)}
            aria-label={`${slide.title} 배너 보기`}
            aria-current={index === current}
            className="p-1.5"
          >
            <span
              className={`block h-1.5 rounded-full transition-all ${index === current ? 'w-5 bg-white' : 'w-1.5 bg-white/50'}`}
            />
          </button>
        ))}
      </div>
    </section>
  );
}
