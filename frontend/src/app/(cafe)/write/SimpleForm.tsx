'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { JSONContent } from '@tiptap/core';
import { ExternalLink, MessageCircle } from 'lucide-react';
import { PhotoUploader, type PhotoItem } from '@/components/photo-uploader';
import { SimpleEditor } from '@/components/simple-editor';
import { uploadImage } from '@/lib/upload';
import { ApiError, apiFetch } from '@/lib/api';
import type { Board, BoardGroup, Post, Shop } from '@/lib/types';
import { BoardSelect } from './BoardSelect';

/**
 * 판매자 시세 글 작성 폼 (`writeMode: 'simple'`).
 *
 * 차례는 **시세표 사진 → 본문**이다. 보는 사람이 먼저 찾는 게 표라서, 설명을 위에 두면
 * 스크롤을 내려야 값이 나온다.
 *
 * ⚠️ **글 아래 링크 두 개는 여기서 넣지 않는다.** 매장에 적어 둔 것을 **글 화면이 그린다** —
 *    카톡 주소를 바꾸면 예전 글까지 같이 고쳐져야 하기 때문이다. 글 안에 박아 두면 지난 글이
 *    죽은 링크로 남는다. 아래 안내는 "무엇이 붙는지" 를 보여줄 뿐이다.
 *
 * 저장 형식은 다른 작성 화면과 **같은 ProseMirror JSON** 이다(`PhotoForm` 과 같은 이유).
 */
function toDoc(photos: PhotoItem[], body: JSONContent | null): JSONContent {
  const content: JSONContent[] = [];

  // 사진이 먼저
  for (const photo of photos) {
    content.push({ type: 'image', attrs: { src: photo.url, alt: photo.caption || '' } });
    if (photo.caption) {
      content.push({
        type: 'paragraph',
        attrs: { textAlign: 'center' },
        content: [{ type: 'text', text: photo.caption }],
      });
    }
  }

  // 그 다음 본문 — 에디터가 준 doc 의 자식들을 그대로 잇는다
  for (const node of body?.content ?? []) content.push(node);

  return { type: 'doc', content };
}

/**
 * 저장된 문서를 사진 + 본문으로 되돌린다 (수정 화면용). `toDoc` 의 역함수다.
 *
 * 맨 앞의 이미지(와 그 뒤 가운데 정렬 설명)까지가 사진이고, 거기서부터 끝까지가 본문이다.
 * ⚠️ **첫 이미지가 아닌 곳에 있는 이미지는 본문에 남긴다** — 다른 화면에서 쓴 글을 여기로
 *    열었을 때 사진을 조용히 잃지 않게.
 */
function fromDoc(doc: JSONContent | null | undefined): { photos: PhotoItem[]; body: JSONContent } {
  const nodes = doc?.content ?? [];
  const photos: PhotoItem[] = [];
  let i = 0;

  while (i < nodes.length) {
    const node = nodes[i];
    if (node?.type !== 'image' || typeof node.attrs?.src !== 'string') break;
    const photo: PhotoItem = { id: `${photos.length}-${node.attrs.src}`, url: node.attrs.src, caption: '' };
    i += 1;

    const next = nodes[i];
    const text = (next?.content ?? []).map((c) => (typeof c.text === 'string' ? c.text : '')).join('');
    if (next?.type === 'paragraph' && next.attrs?.textAlign === 'center' && text) {
      photo.caption = text;
      i += 1;
    }
    photos.push(photo);
  }

  return { photos, body: { type: 'doc', content: nodes.slice(i) } };
}

export function SimpleForm({
  boardGroups,
  board,
  shop,
  editing,
}: {
  boardGroups: BoardGroup[];
  board: Board;
  /** 글쓴이의 매장 — 글 아래 붙을 링크를 안내하는 데만 쓴다 */
  shop: Shop | null;
  editing?: Post;
}) {
  const router = useRouter();
  const initial = fromDoc(editing?.contentJson as JSONContent | undefined);
  const [boardSlug, setBoardSlug] = useState(editing?.boardSlug ?? board.slug);
  const [category, setCategory] = useState(editing?.category ?? '');
  const [title, setTitle] = useState(editing?.title ?? '');
  const [photos, setPhotos] = useState<PhotoItem[]>(initial.photos);
  const [body, setBody] = useState<JSONContent | null>(initial.body);
  const [bodyEmpty, setBodyEmpty] = useState(initial.body.content?.length === 0);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const allBoards = boardGroups.flatMap((group) => group.boards);
  const currentBoard = allBoards.find((b) => b.slug === boardSlug) ?? board;

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!title.trim()) return setError('제목을 입력해 주세요.');
    if (photos.length === 0 && bodyEmpty) return setError('시세표 사진이나 내용을 넣어주세요.');

    setSending(true);
    try {
      const doc = toDoc(photos, body);
      const post = editing
        ? await apiFetch<Post>(`/posts/${editing.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ title: title.trim(), category: category || null, contentJson: doc }),
          })
        : await apiFetch<Post>('/posts', {
            method: 'POST',
            body: JSON.stringify({
              boardSlug,
              title: title.trim(),
              category: category || undefined,
              contentJson: doc,
            }),
          });

      router.replace(`/board/${post.boardSlug}/${post.id}`);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : editing ? '글을 수정하지 못했어요.' : '글을 등록하지 못했어요.',
      );
      setSending(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-xl border border-gray-200 bg-white p-5">
      <BoardSelect
        boardGroups={boardGroups}
        boardSlug={boardSlug}
        category={category}
        categories={currentBoard.categories}
        onBoardChange={(slug) => {
          setBoardSlug(slug);
          setCategory('');
        }}
        onCategoryChange={setCategory}
        lockBoard={Boolean(editing)}
      />

      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={200}
        placeholder="제목을 입력해 주세요"
        className="w-full border-b border-gray-200 px-1 py-3 text-lg font-semibold outline-none focus:border-zz-500"
      />

      <div>
        <p className="mb-2 text-sm font-semibold text-gray-600">시세표 사진</p>
        <PhotoUploader photos={photos} onChange={setPhotos} uploadImage={uploadImage} maxCount={20} />
      </div>

      <div>
        <p className="mb-2 text-sm font-semibold text-gray-600">내용</p>
        <SimpleEditor
          defaultValue={initial.body}
          placeholder={'조건을 적어주세요.\n· 기준 날짜, 요금제 조건, 부가서비스 유지 기간을 적으시면 문의가 줄어듭니다.'}
          onChange={(json, isEmpty) => {
            setBody(json);
            setBodyEmpty(isEmpty);
          }}
        />
        <p className="mt-1.5 text-xs text-gray-400">
          이 게시판 글에는 링크·표를 넣을 수 없습니다. 연락처는 아래 매장 링크로 나갑니다.
        </p>
      </div>

      <ShopLinks shop={shop} />

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
          {error}
        </p>
      )}

      <div className="flex items-center justify-between border-t border-gray-100 pt-4">
        <label className="flex items-center gap-2 text-sm text-gray-600">
          <input type="checkbox" defaultChecked className="accent-zz-600" /> 댓글 허용
        </label>
        <button
          type="submit"
          disabled={sending}
          className="rounded-lg bg-zz-600 px-5 py-2 text-sm font-semibold text-white hover:bg-zz-700 disabled:opacity-60"
        >
          {sending ? '등록 중…' : '등록'}
        </button>
      </div>
    </form>
  );
}

/** 글 아래에 자동으로 붙는 링크 안내 — 비어 있으면 어디서 넣는지 알려 준다 */
function ShopLinks({ shop }: { shop: Shop | null }) {
  if (!shop) return null;
  const missing = !shop.kakaoUrl || !shop.preconUrl;

  return (
    <div className="rounded-xl bg-gray-50 px-4 py-3">
      <p className="text-sm font-semibold text-gray-700">글 아래에 붙는 링크</p>
      <ul className="mt-2 space-y-1.5 text-sm text-gray-600">
        <li className="flex items-center gap-2">
          <MessageCircle size={15} className="shrink-0 text-gray-400" />
          {shop.kakaoUrl ? '카카오톡 문의' : <span className="text-gray-400">카카오톡 — 아직 등록 안 됨</span>}
        </li>
        <li className="flex items-center gap-2">
          <ExternalLink size={15} className="shrink-0 text-gray-400" />
          {shop.preconUrl ? '사전승낙서 확인' : <span className="text-gray-400">사전승낙서 — 아직 등록 안 됨</span>}
        </li>
      </ul>
      {missing && (
        <p className="mt-2 text-xs text-gray-500">
          <a href="/my-shop" className="font-semibold text-zz-600 hover:underline">
            매장 설정
          </a>
          에서 한 번만 넣으면 이후 모든 글에 붙습니다.
        </p>
      )}
    </div>
  );
}
