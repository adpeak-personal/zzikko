'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { JSONContent } from '@tiptap/core';
import { PhotoUploader, type PhotoItem } from '@/components/photo-uploader';
import { SimpleEditor } from '@/components/simple-editor';
import { uploadImage } from '@/lib/upload';
import { ApiError, apiFetch } from '@/lib/api';
import type { Board, BoardGroup, Post, QuestionInfo } from '@/lib/types';
import { BoardSelect } from './BoardSelect';

const CARRIERS = ['SKT', 'KT', 'LG U+', '알뜰폰'] as const;
const JOIN_TYPES = ['번호이동', '기기변경', '신규가입'] as const;

const field =
  'mt-1 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-[15px] outline-none focus:border-zz-400';

/**
 * 질문 글 작성 폼 (`writeMode: 'qna'`).
 *
 * 이 게시판에서 가장 흔한 글이 **"이 조건 괜찮나요?"** 라서 거기에 맞춰 짰다.
 * 받은 조건 캡처 한 장이 설명 열 줄보다 빠르고, 기종·통신사·가입유형을 미리 받아 두면
 * 답하는 사람이 "기종이 뭐예요?" 를 되묻지 않는다.
 *
 * ⚠️ **선택 항목은 전부 비워도 등록된다.** 다 적으라고 하면 질문 자체를 안 쓴다.
 *    비면 `post_questions` 행을 아예 만들지 않는다(`repositories/posts.ts`).
 *
 * ⚠️ **링크를 막지 않는다** — 판매자 시세 글(`simple`)에서 막은 건 매장이 손님을 밖으로
 *    빼돌리는 걸 막으려던 것이고, 질문은 회원 글이라 출처를 가리켜야 할 때가 있다.
 *    (지금 `SimpleEditor` 에 링크 버튼이 없어 손으로는 못 넣지만, 서버도 막지 않는다)
 *
 * 저장 형식은 다른 작성 화면과 **같은 ProseMirror JSON** 이다.
 */
function toDoc(photos: PhotoItem[], body: JSONContent | null): JSONContent {
  const content: JSONContent[] = [];

  // 묻는 말이 먼저, 캡처가 그 다음 — 질문은 글이 본문이고 사진이 근거다
  for (const node of body?.content ?? []) content.push(node);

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

  return { type: 'doc', content };
}

/** `toDoc` 의 역함수 — 첫 이미지 앞까지가 본문, 거기서부터가 캡처다 */
function fromDoc(doc: JSONContent | null | undefined): { photos: PhotoItem[]; body: JSONContent } {
  const nodes = doc?.content ?? [];
  const firstImage = nodes.findIndex((node) => node.type === 'image');
  const cut = firstImage === -1 ? nodes.length : firstImage;

  const photos: PhotoItem[] = [];
  for (let i = cut; i < nodes.length; i += 1) {
    const node = nodes[i];
    if (node?.type !== 'image' || typeof node.attrs?.src !== 'string') continue;
    const next = nodes[i + 1];
    const text = (next?.content ?? []).map((c) => (typeof c.text === 'string' ? c.text : '')).join('');
    const caption = next?.type === 'paragraph' && next.attrs?.textAlign === 'center' ? text : '';
    photos.push({ id: `${photos.length}-${node.attrs.src}`, url: node.attrs.src, caption });
    if (caption) i += 1;
  }

  return { photos, body: { type: 'doc', content: nodes.slice(0, cut) } };
}

export function QnaForm({
  boardGroups,
  board,
  editing,
}: {
  boardGroups: BoardGroup[];
  board: Board;
  editing?: Post;
}) {
  const router = useRouter();
  const initial = fromDoc(editing?.contentJson as JSONContent | undefined);
  const [boardSlug, setBoardSlug] = useState(editing?.boardSlug ?? board.slug);
  const [category, setCategory] = useState(editing?.category ?? '');
  const [title, setTitle] = useState(editing?.title ?? '');
  const [model, setModel] = useState(editing?.question?.model ?? '');
  const [carrier, setCarrier] = useState<string>(editing?.question?.carrier ?? '');
  const [joinType, setJoinType] = useState<string>(editing?.question?.joinType ?? '');
  const [photos, setPhotos] = useState<PhotoItem[]>(initial.photos);
  const [body, setBody] = useState<JSONContent | null>(initial.body);
  const [bodyEmpty, setBodyEmpty] = useState((initial.body.content?.length ?? 0) === 0);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const allBoards = boardGroups.flatMap((group) => group.boards);
  const currentBoard = allBoards.find((b) => b.slug === boardSlug) ?? board;

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!title.trim()) return setError('제목을 입력해 주세요.');
    if (bodyEmpty && photos.length === 0) return setError('내용이나 캡처를 넣어주세요.');

    const question: QuestionInfo = {
      model: model.trim(),
      carrier: (carrier || null) as QuestionInfo['carrier'],
      joinType: (joinType || null) as QuestionInfo['joinType'],
    };

    setSending(true);
    try {
      const doc = toDoc(photos, body);
      const post = editing
        ? await apiFetch<Post>(`/posts/${editing.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ title: title.trim(), category: category || null, contentJson: doc, question }),
          })
        : await apiFetch<Post>('/posts', {
            method: 'POST',
            body: JSON.stringify({
              boardSlug,
              title: title.trim(),
              category: category || undefined,
              contentJson: doc,
              question,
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
        placeholder="무엇이 궁금하신가요?"
        className="w-full border-b border-gray-200 px-1 py-3 text-lg font-semibold outline-none focus:border-zz-500"
      />

      <fieldset className="rounded-xl bg-gray-50 px-4 py-3.5">
        <legend className="px-1 text-sm font-semibold text-gray-600">어떤 조건인가요?</legend>
        <p className="text-xs text-gray-400">모르면 비워두셔도 됩니다. 적어두시면 답변이 빨라져요.</p>
        <div className="mt-2.5 grid gap-3 sm:grid-cols-3">
          <label className="block text-xs font-semibold text-gray-500">
            기종
            <input
              value={model}
              onChange={(e) => setModel(e.target.value)}
              maxLength={60}
              placeholder="갤럭시 S26"
              className={field}
            />
          </label>
          <label className="block text-xs font-semibold text-gray-500">
            통신사
            <select value={carrier} onChange={(e) => setCarrier(e.target.value)} className={field}>
              <option value="">선택 안 함</option>
              {CARRIERS.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-semibold text-gray-500">
            가입유형
            <select value={joinType} onChange={(e) => setJoinType(e.target.value)} className={field}>
              <option value="">선택 안 함</option>
              {JOIN_TYPES.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
        </div>
      </fieldset>

      <div>
        <p className="mb-2 text-sm font-semibold text-gray-600">내용</p>
        <SimpleEditor
          defaultValue={initial.body}
          placeholder={'상황을 적어주세요.\n· 지금 쓰는 요금제와 약정 만료일을 적으시면 더 정확한 답을 받으실 수 있어요.'}
          minHeight="200px"
          onChange={(json, isEmpty) => {
            setBody(json);
            setBodyEmpty(isEmpty);
          }}
        />
      </div>

      <div>
        <p className="mb-2 text-sm font-semibold text-gray-600">
          받은 조건 캡처 <span className="font-normal text-gray-400">(선택)</span>
        </p>
        <PhotoUploader photos={photos} onChange={setPhotos} uploadImage={uploadImage} maxCount={10} />
        <p className="mt-1.5 text-xs text-gray-400">
          ⚠️ 캡처에 이름·전화번호가 보이면 가리고 올려주세요.
        </p>
      </div>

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
          {sending ? '등록 중…' : '질문 올리기'}
        </button>
      </div>
    </form>
  );
}
