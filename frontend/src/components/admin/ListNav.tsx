import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn, formatNumber } from '@/lib/utils';

/** 어드민 목록의 탭 — 회원 관리 · 게시글 관리가 같이 쓴다 */
export function Tabs({ items }: { items: { href: string; label: string; count?: number; active: boolean }[] }) {
  return (
    <div className="scrollbar-none flex gap-2 overflow-x-auto">
      {items.map(({ href, label, count, active }) => (
        <Link
          key={label}
          href={href}
          aria-current={active ? 'page' : undefined}
          className={cn(
            'shrink-0 rounded-lg border px-3 py-1.5 text-sm',
            active ? 'border-transparent bg-gray-900 font-semibold text-white' : 'border-gray-200 bg-white text-gray-600',
          )}
        >
          {label}
          {count !== undefined && ` ${formatNumber(count)}`}
        </Link>
      ))}
    </div>
  );
}

/** 앞뒤로 두 쪽씩만 보여준다. 사이트의 `Pagination` 은 쪽 번호를 전부 늘어놓아 긴 목록에 맞지 않는다 */
export function Pager({ page, total, size, makeHref }: { page: number; total: number; size: number; makeHref: (page: number) => string }) {
  const last = Math.max(1, Math.ceil(total / size));
  if (last === 1) return null;
  const from = Math.max(1, Math.min(page - 2, last - 4));
  const pages = Array.from({ length: Math.min(5, last) }, (_, index) => from + index);
  const arrow = 'rounded p-1.5 text-gray-500 hover:bg-gray-200';

  return (
    <nav className="flex items-center justify-center gap-1 text-sm" aria-label="페이지">
      {page > 1 && (
        <Link href={makeHref(page - 1)} className={arrow} aria-label="이전">
          <ChevronLeft size={16} />
        </Link>
      )}
      {pages.map((n) => (
        <Link
          key={n}
          href={makeHref(n)}
          aria-current={n === page ? 'page' : undefined}
          className={cn('min-w-8 rounded px-2 py-1 text-center', n === page ? 'bg-zz-600 font-bold text-white' : 'text-gray-600 hover:bg-gray-200')}
        >
          {n}
        </Link>
      ))}
      {page < last && (
        <Link href={makeHref(page + 1)} className={arrow} aria-label="다음">
          <ChevronRight size={16} />
        </Link>
      )}
      <span className="ml-2 text-xs text-gray-400">전체 {formatNumber(last)}쪽</span>
    </nav>
  );
}
