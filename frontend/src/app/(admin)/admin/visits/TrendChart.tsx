'use client';

import { useState } from 'react';
import { formatNumber } from '@/lib/utils';

export interface TrendPoint {
  key: string;
  /** 아래 눈금에 쓰는 짧은 이름 */
  tick: string;
  label: string;
  visitors: number;
  visits: number;
  views: number;
  signups: number;
}

/** 반으로 나눠도 떨어지는 눈금 꼭대기 */
function niceMax(value: number) {
  if (value <= 4) return 4;
  const unit = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 4, 6, 8, 10].map((n) => n * unit).find((n) => n >= value)!;
}

/** 방문자 막대. 막대에 올리거나 누르면(휴대폰) 그날의 숫자가 나온다 */
export function TrendChart({ points, name }: { points: TrendPoint[]; name: string }) {
  const [active, setActive] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...points.map((point) => point.visitors)));
  const every = Math.ceil(points.length / 8);
  const shown = active === null ? null : points[active];

  return (
    <div className="px-5 pb-4 pt-3">
      {/* 자리를 늘 차지해서 올릴 때마다 화면이 밀리지 않는다 */}
      <p className="min-h-10 text-xs leading-5 text-gray-500 sm:min-h-5" aria-live="polite">
        {shown ? (
          <>
            <b className="text-gray-900">{shown.label}</b> · 방문자 <b className="text-gray-900">{formatNumber(shown.visitors)}</b> · 방문{' '}
            {formatNumber(shown.visits)} · 본 페이지 {formatNumber(shown.views)} · 가입 {formatNumber(shown.signups)}
          </>
        ) : (
          '막대에 올리거나 누르면 자세한 숫자가 나옵니다.'
        )}
      </p>

      <div className="mt-2 flex gap-2">
        <div className="flex h-44 w-8 shrink-0 flex-col justify-between text-right text-[11px] tabular-nums text-gray-400">
          <span className="-mt-2">{formatNumber(max)}</span>
          <span>{formatNumber(max / 2)}</span>
          <span className="-mb-2">0</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-44 border-b border-gray-300" onMouseLeave={() => setActive(null)}>
            <span className="absolute inset-x-0 top-0 border-t border-gray-100" />
            <span className="absolute inset-x-0 top-1/2 border-t border-gray-100" />
            <div className="absolute inset-0 flex" role="group" aria-label={name}>
              {points.map((point, index) => (
                <button
                  key={point.key}
                  type="button"
                  aria-label={`${point.label} 방문자 ${point.visitors}명`}
                  onMouseEnter={() => setActive(index)}
                  onFocus={() => setActive(index)}
                  onClick={() => setActive(index)}
                  className="flex h-full min-w-0 flex-1 items-end justify-center px-px outline-none"
                >
                  <span
                    className={`block w-full max-w-6 rounded-t ${active === index ? 'bg-zz-700' : 'bg-zz-500'}`}
                    style={{ height: `${(point.visitors / max) * 100}%`, minHeight: point.visitors ? 2 : 0 }}
                  />
                </button>
              ))}
            </div>
          </div>
          <div className="mt-1.5 flex text-[11px] tabular-nums text-gray-400" aria-hidden>
            {points.map((point, index) => (
              <span key={point.key} className="relative h-4 min-w-0 flex-1">
                {index % every === 0 && <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">{point.tick}</span>}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
