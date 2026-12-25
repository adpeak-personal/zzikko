import { redirect } from 'next/navigation';
import { apiGet } from '@/lib/api.server';
import { getCurrentUser } from '@/lib/data';
import type { ModelPriceCandidate, ModelPriceReport } from '@/lib/types';
import { PriceAdmin } from './PriceAdmin';

export const metadata = { title: '기종 가격 리포트' };

interface Response {
  items: ModelPriceReport[];
  candidates: ModelPriceCandidate[];
  next: number | null;
  aiReady: boolean;
}

export default async function AdminPricePage() {
  const me = await getCurrentUser();
  if (!me) redirect('/login?next=/admin/price');
  if (me.role !== '운영진') redirect('/');

  const data = await apiGet<Response>('/admin/model-prices');

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-gray-900">기종 가격 리포트</h1>
        <p className="mt-1 text-sm leading-relaxed text-gray-500">
          등록된 기종 사양과 최근 지역 시세표를 묶어 기종마다 글을 하나씩 만듭니다. 발행하면{' '}
          <a href="/price" target="_blank" rel="noreferrer" className="text-zz-600 hover:underline">
            /price
          </a>{' '}
          와 사이트맵에 올라가고, <b>사이드바·헤더 메뉴에는 나오지 않습니다.</b>
        </p>
      </div>
      <PriceAdmin {...data} />
    </div>
  );
}
