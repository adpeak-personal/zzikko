'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { ApiError, apiFetch } from '@/lib/api';
import type { ModelPriceCandidate, ModelPriceReport } from '@/lib/types';
import { cn, formatDate } from '@/lib/utils';

const STATE: Record<ModelPriceCandidate['state'], string> = {
  new: '글 없음',
  update: '값이 바뀜',
  same: '달라진 값 없음',
  few: '최근 시세 부족',
};

export function PriceAdmin({
  items,
  candidates,
  next,
  aiReady,
}: {
  items: ModelPriceReport[];
  candidates: ModelPriceCandidate[];
  next: number | null;
  aiReady: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState('');

  /** 한 번에 하나만 돌린다. `key` 는 어느 줄이 도는 중인지 표시하는 번호 */
  async function run(key: number, job: () => Promise<unknown>) {
    setBusy(key);
    setError('');
    try {
      await job();
      router.refresh();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : '요청을 처리하지 못했습니다.');
    } finally {
      setBusy(null);
    }
  }

  const write = (item: ModelPriceCandidate) =>
    run(item.specId, () => apiFetch('/admin/model-prices', { method: 'POST', body: JSON.stringify({ specId: item.specId }) }));

  const togglePublish = (report: ModelPriceReport) =>
    run(-report.id, () =>
      apiFetch(`/admin/model-prices/${report.id}`, { method: 'PATCH', body: JSON.stringify({ published: !report.published }) }),
    );

  function remove(report: ModelPriceReport) {
    if (!window.confirm(`"${report.title}" 글을 지울까요? 되돌릴 수 없습니다.`)) return;
    void run(-report.id, () => apiFetch(`/admin/model-prices/${report.id}`, { method: 'DELETE' }));
  }

  return (
    <div className="space-y-5">
      {!aiReady && <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">ANTHROPIC_API_KEY 가 없어 글을 쓸 수 없습니다.</p>}
      {error && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <header className="border-b border-gray-100 px-5 py-3">
          <h2 className="font-bold text-gray-900">쓸 기종</h2>
          <p className="mt-0.5 text-xs text-gray-500">
            글이 없는 기종을 먼저 다 쓰고, 그다음 오래된 글부터 고칩니다.
            {next === null && ' 지금은 새로 쓸 내용이 없습니다.'}
          </p>
        </header>
        <ul className="divide-y divide-gray-100">
          {candidates.map((item) => {
            const usable = item.state === 'new' || item.state === 'update';
            return (
              <li key={item.specId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 text-sm">
                <span className="font-semibold text-gray-900">{item.name}</span>
                {item.specId === next && <span className="rounded bg-zz-50 px-1.5 py-0.5 text-[11px] font-semibold text-zz-700">다음 차례</span>}
                <span className="text-xs text-gray-400">
                  {item.regions}개 지역 · {STATE[item.state]}
                </span>
                <button
                  type="button"
                  disabled={!usable || !aiReady || busy !== null}
                  onClick={() => write(item)}
                  className="ml-auto rounded-lg border border-gray-200 px-3 py-1 text-xs font-semibold text-gray-700 hover:border-gray-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {busy === item.specId ? '쓰는 중…' : item.writtenAt ? '다시 쓰기' : '글 쓰기'}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <header className="border-b border-gray-100 px-5 py-3">
          <h2 className="font-bold text-gray-900">기종 가격 리포트 {items.length}건</h2>
        </header>
        {items.length === 0 ? (
          <p className="py-14 text-center text-sm text-gray-400">아직 만든 글이 없습니다.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {items.map((report) => (
              <li key={report.id} className="px-5 py-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-gray-400">
                  <span className={cn('rounded px-1.5 py-0.5 text-[11px] font-semibold', report.published ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500')}>
                    {report.published ? '발행됨' : '미발행'}
                  </span>
                  {report.prices.length}개 지역
                  <span className="ml-auto">{formatDate(report.writtenAt)} 작성</span>
                </div>
                <details className="mt-1.5">
                  <summary className="cursor-pointer font-bold text-gray-900 hover:text-zz-600">{report.title}</summary>
                  {/* 미발행 글은 공개 주소에서 안 열리므로 여기서 읽고 발행한다 */}
                  <div className="mt-2 space-y-3 rounded-lg bg-gray-50 px-4 py-3 text-sm leading-relaxed text-gray-700">
                    <p>{report.summary}</p>
                    <p>{report.sections.lead}</p>
                    {report.sections.blocks.map((block, index) => (
                      <div key={index}>
                        <h3 className="font-bold text-gray-900">{block.heading}</h3>
                        <p className="whitespace-pre-line">{block.body}</p>
                      </div>
                    ))}
                    <p>{report.sections.closing}</p>
                  </div>
                </details>
                <div className="mt-3 flex items-center gap-3">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => togglePublish(report)}
                    className={cn('rounded-lg border px-3 py-1 text-xs font-semibold disabled:opacity-50', report.published ? 'border-gray-200 text-gray-600 hover:border-gray-400' : 'border-transparent bg-gray-900 text-white')}
                  >
                    {report.published ? '내리기' : '발행하기'}
                  </button>
                  {report.published && (
                    <a href={`/price/${report.slug}`} target="_blank" rel="noreferrer" className="text-xs text-zz-600 hover:underline">
                      글 보기
                    </a>
                  )}
                  <button type="button" disabled={busy !== null} onClick={() => remove(report)} aria-label="삭제" className="ml-auto rounded-lg p-1.5 text-gray-300 hover:bg-red-50 hover:text-red-600">
                    <Trash2 size={14} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
