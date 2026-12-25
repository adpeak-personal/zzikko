import Link from 'next/link';
import { KakaoButton } from '@/components/auth/KakaoButton';
import { apiGet, apiGetPublic } from '@/lib/api.server';
import { getCurrentUser } from '@/lib/data';
import type { MySellerApplication } from '@/lib/types';
import { ApplyDone } from './ApplyDone';
import { SellerApplyForm } from './SellerApplyForm';

/** 가입·로그인을 마치면 신청 폼 자리로 바로 돌아온다 */
const NEXT = '/seller#apply';

/** 못 읽어도 폼은 보여준다 — 두 번 넣어도 서버가 하나로 받는다 */
async function getMyApplication(): Promise<MySellerApplication | null> {
  try {
    return (await apiGet<{ application: MySellerApplication | null }>('/seller-applications/mine')).application;
  } catch {
    return null;
  }
}

/**
 * 신청 자리 — 로그인 전에는 가입 버튼, 로그인하면 폼, 이미 신청했으면 진행 상태.
 *
 * ⚠️ **로그인 전에 폼을 보여주지 말 것.** 신청서에 계정이 적혀야 승인할 때 매장이 붙는다.
 */
export async function ApplySection() {
  const me = await getCurrentUser();

  if (!me) {
    const options = await apiGetPublic<{ kakao: boolean }>('/auth/options');
    const next = encodeURIComponent(NEXT);
    return (
      <div className="rounded-2xl border border-gray-200 bg-white p-6 text-center sm:p-8">
        <h2 className="text-xl font-extrabold text-gray-900">입점 신청</h2>
        <p className="mt-2 text-[15px] leading-relaxed text-gray-600">
          먼저 가입해 주세요. 가입하시면 바로 신청서가 열리고,
          <br className="hidden sm:block" /> 승인되면 그 계정에 매장이 생깁니다.
        </p>
        <div className="mx-auto mt-5 max-w-sm">
          {options?.kakao && (
            <div className="mb-3">
              <KakaoButton next={NEXT} label="카카오로 3초 만에 시작하기" />
            </div>
          )}
          <Link
            href={`/signup?next=${next}`}
            className="block w-full rounded-xl border border-gray-200 py-3 font-bold text-gray-700 hover:border-gray-400"
          >
            이메일로 가입하기
          </Link>
          <p className="mt-4 text-sm text-gray-500">
            이미 회원이신가요?{' '}
            <Link href={`/login?next=${next}`} className="font-semibold text-zz-600 hover:underline">
              로그인
            </Link>
          </p>
        </div>
      </div>
    );
  }

  if (me.shopId) {
    return (
      <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center">
        <h2 className="text-xl font-extrabold text-gray-900">이미 입점하셨습니다</h2>
        <p className="mt-2 text-[15px] leading-relaxed text-gray-600">시세표를 올리거나 매장 정보를 고치실 수 있습니다.</p>
        <Link
          href="/my-shop"
          className="mt-5 inline-block rounded-xl bg-zz-600 px-6 py-3 text-sm font-bold text-white hover:bg-zz-700"
        >
          매장 설정으로 가기
        </Link>
      </div>
    );
  }

  return (await getMyApplication()) ? <ApplyDone /> : <SellerApplyForm />;
}
