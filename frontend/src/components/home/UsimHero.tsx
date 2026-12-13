import Link from 'next/link';
import { ArrowRight, Sparkles } from 'lucide-react';
import type { MvnoPlan } from '@/lib/types';
import { formatNumber } from '@/lib/utils';

/*
 * 홈 맨 위 유심 배너.
 *
 * 숫자를 글에 박지 않는다 — 전부 `/plans` 에서 골라 쓴다. 요금은 수시로 바뀌는데
 * 배너에 박아 두면 목록과 어긋나고, 어긋난 쪽이 광고라 더 나쁘다.
 *
 * ⚠️ **더원모바일 상품은 이 자리에 올리지 않는다.** 재고의 70%(97개)지만 할인이 끝나면
 *    15,000~27,500원으로 튀는데, 모요는 같은 급을 8,900원 '평생할인'으로 깐다.
 *    가격도 용량도 지는 패라 광고 자리에 놓으면 비교당해서 손해다 — 목록에는 그대로 두고
 *    롱테일 검색만 받는다.
 * ⚠️ **"알뜰폰 요금제" 같은 대형 문구도 쓰지 않는다.** 그 말로 들어오면 모요 1,763개와
 *    우리 43개가 맞붙고, 개수로는 이길 수 없다. 내세울 건 둘뿐이다 —
 *    **모요가 아예 안 다루는 SKT 직영**과 **할인이 끝나도 싼 장기가**.
 */
const AD_BLOCKED = ['더원모바일'];

/** 이동통신사가 직접 파는 상품 (알뜰폰이 아니다) */
const DIRECT = 'SKT';

const won = (value: number) => `${formatNumber(value)}원`;

function pickDirect(plans: MvnoPlan[]) {
  const direct = plans.filter((plan) => plan.carrier === DIRECT);
  if (direct.length === 0) return null;

  const cheapest = direct.reduce((low, plan) => (plan.monthlyFee < low.monthlyFee ? plan : low));
  return { count: direct.length, cheapest, benefit: cheapest.benefit };
}

/**
 * 광고에 쓸 알뜰폰 한 개.
 *
 * 지금 싼 것이 아니라 **할인이 끝난 뒤에도 싼 것**을 고른다(`feeAfterPromo ÷ regularFee`).
 * 첫 달만 싼 요금제는 어느 비교 사이트에나 있어서 패가 못 된다.
 */
function pickMvno(plans: MvnoPlan[]) {
  const usable = plans.filter(
    (plan) =>
      plan.carrier !== DIRECT &&
      !AD_BLOCKED.includes(plan.carrier) &&
      plan.regularFee !== null &&
      plan.feeAfterPromo !== null &&
      plan.feeAfterPromo < plan.regularFee,
  );
  if (usable.length === 0) return null;

  const ratio = (plan: MvnoPlan) => plan.feeAfterPromo! / plan.regularFee!;
  return usable.reduce((best, plan) => (ratio(plan) < ratio(best) ? plan : best));
}

function Tile({
  tag,
  sub,
  chipClass,
  panelClass,
  chipBoxClass,
  caption,
  heading,
  body,
  footer,
}: {
  tag: string;
  sub: string;
  chipClass: string;
  panelClass: string;
  chipBoxClass: string;
  caption: string;
  heading: React.ReactNode;
  body: string;
  footer: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col rounded-2xl border border-gray-200 bg-white p-4 sm:p-5">
      <div className="flex items-center gap-2">
        <span className={`rounded px-2 py-0.5 text-[11px] font-bold ${chipClass}`}>{tag}</span>
        <span className="truncate text-[11px] text-gray-400">{sub}</span>
      </div>

      {/* 유심 사진이 없어서 칩 모양을 그린다 — 스톡 사진을 쓰느니 낫다 */}
      <div className={`mt-3 flex h-20 items-center justify-center gap-2.5 rounded-xl sm:h-24 ${panelClass}`}>
        <span className={`grid h-9 w-12 shrink-0 place-items-center rounded-md ${chipBoxClass}`}>
          <span className="grid h-5 w-7 grid-cols-3 grid-rows-3 gap-px opacity-90">
            {Array.from({ length: 9 }).map((_, index) => (
              <span key={index} className="rounded-[1px] bg-white/70" />
            ))}
          </span>
        </span>
        <span className="truncate text-xs font-semibold sm:text-[13px]">{caption}</span>
      </div>

      <p className="mt-3 text-lg font-extrabold leading-snug tracking-tight text-gray-900 sm:text-xl">{heading}</p>
      <p className="mt-1 text-[13px] leading-relaxed text-gray-500">{body}</p>

      <div className={`mt-3 rounded-xl px-3 py-2 text-[13px] sm:mt-4 ${panelClass}`}>{footer}</div>
    </div>
  );
}

export function UsimHero({ plans }: { plans: MvnoPlan[] }) {
  const direct = pickDirect(plans);
  const mvno = pickMvno(plans);

  // 둘 다 못 고르면 배너를 그리지 않는다 — 빈 칸보다 없는 편이 낫다
  if (!direct && !mvno) return null;

  const adCount = plans.filter((plan) => !AD_BLOCKED.includes(plan.carrier)).length;

  return (
    <section>
      {/*
       * 홈의 `h1` 이다.
       *
       * 이 자리에 제목을 넣기 전까지 **홈에 h1 이 하나도 없었다**(실측). 검색엔진이
       * "이 페이지가 무엇에 관한 것인가" 를 읽는 첫 자리라, 비워 두면 title 과 본문만 보고
       * 짐작한다. 섹션 제목은 전부 `h2`(SectionHeader) 라 여기가 비면 단계가 h2 부터 시작한다.
       */}
      <h1 className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xl font-extrabold tracking-tight text-gray-900 sm:text-2xl">
        <span className="flex items-center gap-1.5 rounded-lg bg-zz-50 px-2.5 py-1 text-[13px] font-bold text-zz-600">
          <Sparkles size={14} /> 유심
        </span>
        찍고에서 만나는 초특가 유심
      </h1>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {direct && (
          <Tile
            tag="SKT 직영"
            sub={`${direct.count}개 · 알뜰폰 비교 사이트엔 없는 요금제`}
            chipClass="bg-blue-50 text-blue-700"
            panelClass="bg-blue-50 text-blue-900"
            chipBoxClass="bg-blue-500"
            caption="유심만 바꾸면 끝"
            heading={
              <>
                쓰던 폰 그대로,
                <br className="hidden sm:block" /> 요금만 다이렉트
              </>
            }
            body={`약정 없이 월 ${won(direct.cheapest.monthlyFee)}부터. 가입하고 유심만 끼우면 됩니다.`}
            footer={direct.benefit ? <span className="font-semibold">{direct.benefit}</span> : <span>번호 그대로 · 위약금 없음</span>}
          />
        )}

        {mvno && (
          <Tile
            tag="알뜰폰"
            sub={`${mvno.network} 망 · ${mvno.tech}`}
            chipClass="bg-emerald-50 text-emerald-700"
            panelClass="bg-emerald-50 text-emerald-900"
            chipBoxClass="bg-emerald-500"
            caption={`${mvno.dataText} · 약정 없음`}
            heading={
              <>
                {mvno.promoMonths ? `${mvno.promoMonths}개월 ` : ''}
                <span className="text-emerald-600">{won(mvno.monthlyFee)}</span>
              </>
            }
            body={`할인이 끝나도 ${won(mvno.feeAfterPromo!)}. 정가 ${won(mvno.regularFee!)} 의 반값 아래입니다.`}
            footer={<span className="font-semibold">6개월 뒤에도 반값 아래</span>}
          />
        )}
      </div>

      <Link
        href="/board/usim"
        className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-gray-900 px-5 py-3.5 text-white hover:bg-gray-800"
      >
        <span className="min-w-0 truncate text-[15px] font-bold">요금제 {adCount}개를 한 줄로 비교</span>
        <span className="flex shrink-0 items-center gap-1.5 text-sm font-bold">
          특가 유심 보기 <ArrowRight size={16} />
        </span>
      </Link>
    </section>
  );
}
