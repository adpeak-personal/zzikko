'use client';

import type { Board } from '@/lib/types';

/**
 * 어느 게시판에 쓰는지 보여 주고 카테고리를 고른다 — 작성 화면 네 개가 함께 쓴다.
 *
 * 게시판은 **여기서 바꾸지 않는다.** 게시판마다 작성 화면과 글쓰기 권한이 달라서,
 * 쓰는 도중에 바꾸면 화면과 저장되는 곳이 어긋난다. 고르는 자리는 `/write` 다(BoardPicker).
 */
export function BoardSelect({
  board,
  category,
  onCategoryChange,
}: {
  board: Board;
  category: string;
  onCategoryChange: (category: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="rounded-lg bg-zz-50 px-3 py-2.5 text-sm font-bold text-zz-700">{board.name}</span>

      {board.categories && (
        <select
          name="category"
          aria-label="카테고리"
          value={category}
          onChange={(e) => onCategoryChange(e.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-gray-200 px-3 py-2.5 text-sm sm:w-40 sm:flex-none"
        >
          <option value="">카테고리 선택</option>
          {board.categories.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
      )}
    </div>
  );
}
