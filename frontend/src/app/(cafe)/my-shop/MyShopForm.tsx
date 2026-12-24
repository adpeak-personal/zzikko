'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check } from 'lucide-react';
import { ApiError, apiFetch } from '@/lib/api';
import type { Shop } from '@/lib/types';

const inputClass =
  'mt-1 w-full rounded-xl border border-gray-200 px-4 py-3 text-[15px] outline-none focus:border-zz-400';

/**
 * 판매자가 자기 매장 정보를 고친다.
 *
 * 이름·지역·시군구는 여기서 못 고친다 — 운영진이 입점 승인할 때 정한 것이고, 매장이 스스로
 * 바꾸면 지역별 시세표가 흐트러진다. 바꿀 일이 있으면 운영진에게 말하는 쪽이 맞다.
 *
 * ⚠️ **주소는 서버가 호스트를 본다**(`backend/src/lib/shopLinks.ts`). 여기서 미리 거르지 않는
 *    이유: 검사를 두 군데 두면 한쪽만 고치게 되고, 화면을 지나쳐도 서버가 막으므로 안전한 쪽이
 *    이미 서버다. 대신 **서버가 돌려준 말을 그대로** 띄워서 왜 막혔는지 알 수 있게 한다.
 */
export function MyShopForm({ shop }: { shop: Shop }) {
  const router = useRouter();
  const [intro, setIntro] = useState(shop.intro);
  const [kakaoUrl, setKakaoUrl] = useState(shop.kakaoUrl);
  const [preconUrl, setPreconUrl] = useState(shop.preconUrl);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [sending, setSending] = useState(false);

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaved(false);
    setSending(true);
    try {
      await apiFetch('/my-shop', {
        method: 'PATCH',
        body: JSON.stringify({ intro, kakaoUrl, preconUrl }),
      });
      setSaved(true);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '저장하지 못했습니다.');
    } finally {
      setSending(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-5 rounded-2xl border border-gray-200 bg-white p-6">
      <div className="rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-600">
        <b className="text-gray-900">{shop.name}</b> · {shop.region}
        {shop.area ? ` ${shop.area}` : ''}
        <p className="mt-1 text-xs text-gray-500">
          매장 이름과 지역은 운영진이 정합니다. 바뀌었으면 알려주세요.
        </p>
      </div>

      <label className="block text-sm font-semibold text-gray-600">
        매장 소개
        <input
          value={intro}
          onChange={(e) => setIntro(e.target.value)}
          maxLength={200}
          placeholder="영업시간, 위치 안내처럼 손님이 먼저 궁금해할 것을 적어주세요."
          className={inputClass}
        />
      </label>

      <label className="block text-sm font-semibold text-gray-600">
        카카오톡 문의 링크
        <input
          value={kakaoUrl}
          onChange={(e) => setKakaoUrl(e.target.value)}
          maxLength={300}
          placeholder="https://open.kakao.com/o/..."
          className={inputClass}
        />
        <span className="mt-1 block text-xs font-normal text-gray-400">
          오픈채팅(open.kakao.com) 또는 채널(pf.kakao.com) 주소만 넣을 수 있습니다.
        </span>
      </label>

      <label className="block text-sm font-semibold text-gray-600">
        사전승낙서 확인 링크
        <input
          value={preconUrl}
          onChange={(e) => setPreconUrl(e.target.value)}
          maxLength={300}
          placeholder="https://ictmarket.or.kr:8443/precon/pop_CertIcon.do?PRECON_REQ_ID=..."
          className={inputClass}
        />
        <span className="mt-1 block text-xs font-normal text-gray-400">
          ictmarket.or.kr 주소만 넣을 수 있습니다.
        </span>
      </label>

      <p className="rounded-xl bg-zz-50 px-4 py-3 text-xs leading-relaxed text-zz-700">
        여기 넣은 두 링크가 <b>시세 글 맨 아래에 자동으로</b> 붙습니다. 글마다 적을 필요가 없고,
        주소를 바꾸면 <b>예전 글까지 같이</b> 바뀝니다.
      </p>

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-600">
          {error}
        </p>
      )}
      {saved && (
        <p className="flex items-center gap-1.5 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">
          <Check size={16} /> 저장했습니다.
        </p>
      )}

      <button
        type="submit"
        disabled={sending}
        className="w-full rounded-xl bg-zz-600 py-3.5 text-[15px] font-bold text-white hover:bg-zz-700 disabled:opacity-60"
      >
        {sending ? '저장 중…' : '저장'}
      </button>
    </form>
  );
}
