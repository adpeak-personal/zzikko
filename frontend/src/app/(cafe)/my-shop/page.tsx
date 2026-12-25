import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getCurrentUser, getMyShop } from '@/lib/data';
import { PageTitle } from '@/components/ui';
import { MyShopForm } from './MyShopForm';

export const metadata: Metadata = {
  title: '매장 설정',
  // 판매자 본인만 보는 화면이라 검색에 걸릴 이유가 없다
  robots: { index: false },
};

export default async function MyShopPage() {
  const me = await getCurrentUser();
  if (!me) redirect('/login?next=/my-shop');

  const shop = await getMyShop();

  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle title="매장 설정" desc="시세 글 아래에 붙는 링크를 여기서 한 번만 넣으면 됩니다." />

      {shop ? (
        <MyShopForm shop={shop} />
      ) : (
        /* 승인 전이거나 판매자가 아닌 경우 — 막다른 화면으로 두지 않고 갈 곳을 준다 */
        <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center">
          <p className="font-bold text-gray-900">아직 매장이 없습니다</p>
          <p className="mt-2 text-[15px] leading-relaxed text-gray-600">
            입점 신청이 승인되면 매장이 만들어집니다.
            <br />
            신청하셨는데 안 보이면, <b>신청하신 계정으로 로그인</b>하셨는지 확인해 주세요.
          </p>
          <Link
            href="/seller"
            className="mt-5 inline-block rounded-xl bg-zz-600 px-6 py-3 text-sm font-bold text-white hover:bg-zz-700"
          >
            입점 신청 보기
          </Link>
        </div>
      )}
    </div>
  );
}
