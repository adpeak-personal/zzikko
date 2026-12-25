import { cache } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiGetOrNull } from '@/lib/api.server';
import { getBoardGroups } from '@/lib/data';
import { priceCoverUrl } from '@/lib/price-cover';
import { SITE_URL, articleOg, iso } from '@/lib/seo';
import { COVER_SIZE } from '@/lib/sise-cover';
import type { ModelPriceCell, ModelPriceReport } from '@/lib/types';
import { cn } from '@/lib/utils';

/** 메타데이터와 본문이 같이 쓴다. 따로 부르면 조회수가 두 번 오른다 */
const get = cache((slug: string) => apiGetOrNull<ModelPriceReport>(`/model-prices/${encodeURIComponent(decodeURIComponent(slug))}`));

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const report = await get((await params).slug);
  if (!report) return { title: '기종별 스펙과 성지 가격' };
  return {
    title: report.title,
    description: report.summary,
    alternates: { canonical: `${SITE_URL}/price/${report.slug}` },
    openGraph: articleOg({
      title: report.title,
      description: report.summary,
      publishedTime: report.publishedAt,
      modifiedTime: report.updatedAt,
      image: priceCoverUrl(report),
    }),
  };
}

function day(value: string) {
  const [, month, date] = value.split('-');
  return `${Number(month)}월 ${Number(date)}일`;
}

/** 원 → '125만 4,000원' */
function won(value: number) {
  const rest = value % 10000;
  return `${Math.floor(value / 10000)}만${rest ? ` ${rest.toLocaleString('ko-KR')}` : ''}원`;
}

function PriceCell({ cell }: { cell: ModelPriceCell | null }) {
  if (!cell) return <td className="px-2 py-2.5 text-center text-gray-300">–</td>;
  return (
    <td className="px-2 py-2.5 text-center">
      <span className={cn('block font-bold', cell.price < 0 ? 'text-zz-600' : 'text-gray-900')}>
        {cell.price < 0 ? `${-cell.price}만원 페이백` : cell.price === 0 ? '0원' : `${cell.price}만원`}
      </span>
      <span className="block text-[11px] text-gray-500">{cell.carriers.join(' · ')}</span>
    </td>
  );
}

export default async function ModelPricePage({ params }: Props) {
  const report = await get((await params).slug);
  if (!report) notFound();

  const { spec, prices, sections } = report;
  const cover = priceCoverUrl(report);
  const specBoard = (await getBoardGroups()).flatMap((group) => group.boards).find((board) => board.type === 'spec');
  const dates = prices.map((row) => row.datedOn).sort();
  const [from, to] = [dates[0], dates[dates.length - 1]];

  const specRows = (
    [
      ['출시', spec.releaseDate.replace(/^(\d{4})-0?(\d+)$/, '$1년 $2월')],
      ['출고가', spec.retailPrice > 0 ? won(spec.retailPrice) : ''],
      ['화면', spec.display],
      ['저장 용량', spec.storage],
      ['배터리', spec.battery],
      ['충전', spec.charging],
      ['후면 카메라', spec.cameraMain],
      ['전면 카메라', spec.cameraFront],
      ['무게', spec.weight],
    ] satisfies [string, string][]
  ).filter(([, value]) => value);

  // ⚠️ offers 를 넣지 않는다 — 구글은 Offer 를 "이 페이지에서 그 값에 판다" 로 읽는다
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: report.title,
    description: report.summary,
    datePublished: iso(report.publishedAt),
    dateModified: iso(report.updatedAt),
    author: { '@type': 'Organization', name: '찍고' },
    publisher: { '@type': 'Organization', name: '찍고', url: SITE_URL },
    mainEntityOfPage: `${SITE_URL}/price/${report.slug}`,
    about: `${spec.name} 스펙과 성지 가격`,
    image: `${SITE_URL}${cover}`,
  };

  return (
    <article className="mx-auto max-w-3xl">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <header className="border-b border-gray-200 pb-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-zz-50 px-1.5 py-0.5 text-[11px] font-semibold text-zz-700">{spec.name}</span>
          <span className="text-xs text-gray-400">
            {from && to && (from === to ? `${day(to)} 시세표 기준` : `${day(from)}~${day(to)} 시세표 기준`)}
          </span>
        </div>
        <h1 className="mt-2 text-2xl font-extrabold leading-snug tracking-tight text-gray-900">{report.title}</h1>
        {report.summary && <p className="mt-2 text-[15px] leading-relaxed text-gray-600">{report.summary}</p>}
      </header>

      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={cover} alt={report.title} {...COVER_SIZE} className="mt-6 h-auto w-full rounded-2xl" />

      <p className="mt-6 whitespace-pre-line text-[16px] leading-[1.9] text-gray-800">{sections.lead}</p>

      <section className="mt-7">
        <h2 className="mb-3 text-lg font-bold text-gray-900">{spec.name} 스펙</h2>
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <tbody>
              {specRows.map(([label, value]) => (
                <tr key={label} className="border-b border-gray-100 last:border-0">
                  <th className="w-28 bg-gray-50 px-3 py-2.5 text-left text-xs font-semibold text-gray-500">{label}</th>
                  <td className="px-3 py-2.5 text-gray-900">{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {specBoard && (
          <Link href={`/board/${specBoard.slug}/${spec.id}`} className="mt-2 inline-block text-xs font-semibold text-zz-600 hover:underline">
            {spec.name} 자세한 사양 보기 →
          </Link>
        )}
      </section>

      <section className="mt-8">
        <h2 className="mb-3 text-lg font-bold text-gray-900">{spec.name} 지역별 성지 가격</h2>
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-[11px] text-gray-500">
              <tr>
                <th className="px-3 py-2 text-left font-semibold">지역</th>
                <th className="px-2 py-2 font-semibold">번호이동</th>
                <th className="px-2 py-2 font-semibold">기기변경</th>
              </tr>
            </thead>
            <tbody>
              {prices.map((row) => (
                <tr key={row.region} className="border-b border-gray-100 last:border-0">
                  <td className="px-3 py-2.5">
                    {row.siseSlug ? (
                      <Link href={`/sise/${row.siseSlug}`} className="font-semibold text-gray-900 underline decoration-gray-300 underline-offset-2 hover:text-zz-600">
                        {row.region}
                      </Link>
                    ) : (
                      <span className="font-semibold text-gray-900">{row.region}</span>
                    )}
                    <span className="block text-[11px] text-gray-400">
                      {day(row.datedOn)}
                      {row.storage && ` · ${row.storage}`}
                    </span>
                  </td>
                  <PriceCell cell={row.move} />
                  <PriceCell cell={row.change} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-gray-400">
          지역마다 가장 유리한 조건만 모았습니다. 금액은 할부원금이고, 페이백은 돌려받는 돈입니다. 시세표마다 날짜와 요금제 조건이 다르고, 용량이 없는 줄은 시세표에 적혀 있지 않은 것입니다.
        </p>
      </section>

      {sections.blocks.map((block, index) => (
        <section key={index} className="mt-8">
          <h2 className="mb-3 text-lg font-bold text-gray-900">{block.heading}</h2>
          <div className="space-y-4">
            {block.body.split(/\n{2,}/).map((paragraph, line) => (
              <p key={line} className="whitespace-pre-line text-[16px] leading-[1.9] text-gray-800">
                {paragraph}
              </p>
            ))}
          </div>
        </section>
      ))}

      {sections.closing && (
        <section className="mt-8 rounded-xl bg-gray-50 px-5 py-4">
          <p className="whitespace-pre-line text-[15px] leading-[1.9] text-gray-700">{sections.closing}</p>
        </section>
      )}

      <footer className="mt-10 border-t border-gray-200 pt-5 text-xs leading-relaxed text-gray-400">
        <p>가격은 올라온 시세표를 옮긴 것으로, 재고·조건·시점에 따라 달라질 수 있습니다. 실제 가입 조건은 매장에 확인하세요.</p>
        <div className="mt-3 flex flex-wrap gap-4 font-semibold text-zz-600">
          <Link href="/price" className="hover:underline">다른 기종 가격 보기 →</Link>
          <Link href="/sise" className="hover:underline">지역별 시세 보기 →</Link>
          <Link href="/board/deals" className="hover:underline">성지 시세표 게시판 →</Link>
        </div>
      </footer>
    </article>
  );
}
