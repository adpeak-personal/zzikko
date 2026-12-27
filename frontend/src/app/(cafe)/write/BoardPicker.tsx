import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import type { BoardGroup } from '@/lib/types';

/** 게시판을 정하지 않고 글쓰기를 눌렀을 때(헤더·사이드바) 먼저 고르는 화면 */
export function BoardPicker({ boardGroups }: { boardGroups: BoardGroup[] }) {
  return (
    <div className="space-y-5 rounded-xl border border-gray-200 bg-white p-5">
      {boardGroups.map((group) => (
        <section key={group.id}>
          <h2 className="text-sm font-bold text-gray-500">{group.name}</h2>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {group.boards.map((board) => (
              <li key={board.slug}>
                <Link
                  href={`/write?board=${board.slug}`}
                  className="flex h-full items-center gap-3 rounded-xl border border-gray-200 px-4 py-3 hover:border-zz-300 hover:bg-zz-50"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold text-gray-900">{board.name}</span>
                    <span className="mt-0.5 line-clamp-1 text-xs text-gray-500">{board.description}</span>
                  </span>
                  <ChevronRight size={16} className="shrink-0 text-gray-400" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
