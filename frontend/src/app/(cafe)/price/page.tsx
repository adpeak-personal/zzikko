import type { Metadata } from 'next';
import Link from 'next/link';
import { apiGetPublic } from '@/lib/api.server';
import type { ModelPriceReport } from '@/lib/types';

/** 기종 가격 리포트 목록. 시세 리포트(`/sise`)처럼 메뉴에는 걸지 않고, 크롤러가 들어올 길로 둔다 */
export const metadata: Metadata = {
  title: '기종별 스펙과 성지 가격',
  description: '갤럭시·아이폰 기종마다 스펙과 출고가, 지역별 휴대폰 성지 가격을 한 번에 정리했습니다.',
  alternates: { canonical: '/price' },
};

export default async function PriceListPage() {
  const items = (await apiGetPublic<{ items: ModelPriceReport[] }>('/model-prices'))?.items ?? [];

  return (
    <div className="mx-auto max-w-3xl">
      <header className="border-b border-gray-200 pb-5">
        <h1 className="text-2xl font-extrabold tracking-tight text-gray-900">기종별 스펙과 성지 가격</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-gray-600">
          기종마다 스펙과 출고가, 지역별 시세표에 올라온 가격을 모았습니다. 조건은 매장마다 다를 수 있습니다.
        </p>
        <Link href="/sise" className="mt-3 inline-block text-sm font-semibold text-zz-600 hover:underline">
          지역별 시세 보기 →
        </Link>
      </header>

      {items.length === 0 ? (
        <p className="py-20 text-center text-sm text-gray-400">아직 올라온 글이 없습니다.</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {items.map((report) => (
            <li key={report.id}>
              <Link href={`/price/${report.slug}`} className="block py-5 hover:bg-gray-50">
                <span className="rounded bg-zz-50 px-1.5 py-0.5 text-[11px] font-semibold text-zz-700">{report.spec.name}</span>
                <span className="ml-2 text-xs text-gray-400">{report.prices.length}개 지역 시세</span>
                <h2 className="mt-1.5 text-[17px] font-bold leading-snug text-gray-900">{report.title}</h2>
                {report.summary && <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-gray-600">{report.summary}</p>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
