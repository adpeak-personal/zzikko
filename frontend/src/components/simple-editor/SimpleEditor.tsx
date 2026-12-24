'use client';

import { useEditor, EditorContent } from '@tiptap/react';
import type { JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extension-placeholder';
import { TextAlign } from '@tiptap/extension-text-align';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Strikethrough,
  Undo2,
} from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * 판매자 시세 글용 — **글자 모양만 되는 에디터.**
 *
 * `components/editor` 를 쓰지 않는 이유: 그쪽은 abyssblue 와 같은 코드로 유지하는 독립 모듈이라,
 * 쓰는 곳이 하나뿐인 제약(링크·표·이미지 빼기)을 그 모듈에 심으면 양쪽을 같이 봐야 한다.
 *
 * **없는 것** — 이미지(맨 위 사진 업로더가 맡는다) · 링크 · 표 · 영상 · HTML 편집.
 * ⚠️ **버튼을 안 그리는 것만으로는 막히지 않는다.** 본문 정본은 여기서 나온 JSON 이고,
 *    요청을 직접 만들면 그대로 들어간다 — 막는 건 `POST /posts` 다
 *    (`backend/src/lib/editor.ts` 의 `findForbiddenNode`).
 *
 * ⚠️ **확장은 `backend/src/lib/.../schema.ts` 가 그릴 수 있는 것의 부분집합이어야 한다.**
 *    HTML 은 서버가 그 스키마로 파생시키므로, 여기만 늘리면 저장은 되는데 화면에 안 나온다.
 *    `heading` 단계를 2·3 으로 맞춰 둔 것도 그 때문이다.
 */
export function SimpleEditor({
  defaultValue,
  placeholder,
  onChange,
  minHeight = '280px',
}: {
  defaultValue?: JSONContent;
  placeholder?: string;
  onChange?: (json: JSONContent, isEmpty: boolean) => void;
  minHeight?: string;
}) {
  const editor = useEditor({
    // SSR 중에는 렌더하지 않는다 — 없으면 하이드레이션 불일치가 난다
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        // 링크는 **스키마에서부터** 뺀다. 버튼만 빼면 붙여넣기의 autolink 로 들어온다
        link: false,
      }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Placeholder.configure({ placeholder: placeholder ?? '내용을 입력하세요.' }),
    ],
    content: defaultValue,
    editorProps: {
      attributes: { class: 'editor-content px-1 py-3 outline-none', style: `min-height:${minHeight}` },
    },
    onUpdate: ({ editor }) => onChange?.(editor.getJSON(), editor.isEmpty),
  });

  if (!editor) return <div className="rounded-xl border border-gray-200" style={{ minHeight }} />;

  const chain = () => editor.chain().focus();

  return (
    <div className="rounded-xl border border-gray-200 focus-within:border-zz-400">
      <div className="flex flex-wrap items-center gap-0.5 border-b border-gray-100 px-1.5 py-1">
        <Btn label="굵게" on={() => chain().toggleBold().run()} active={editor.isActive('bold')}>
          <Bold size={17} />
        </Btn>
        <Btn label="기울임" on={() => chain().toggleItalic().run()} active={editor.isActive('italic')}>
          <Italic size={17} />
        </Btn>
        <Btn label="취소선" on={() => chain().toggleStrike().run()} active={editor.isActive('strike')}>
          <Strikethrough size={17} />
        </Btn>

        <Divider />

        <Btn
          label="제목"
          on={() => chain().toggleHeading({ level: 2 }).run()}
          active={editor.isActive('heading', { level: 2 })}
        >
          <Heading2 size={17} />
        </Btn>
        <Btn
          label="소제목"
          on={() => chain().toggleHeading({ level: 3 }).run()}
          active={editor.isActive('heading', { level: 3 })}
        >
          <Heading3 size={17} />
        </Btn>

        <Divider />

        <Btn label="글머리 기호" on={() => chain().toggleBulletList().run()} active={editor.isActive('bulletList')}>
          <List size={17} />
        </Btn>
        <Btn label="번호 매기기" on={() => chain().toggleOrderedList().run()} active={editor.isActive('orderedList')}>
          <ListOrdered size={17} />
        </Btn>
        <Btn label="인용" on={() => chain().toggleBlockquote().run()} active={editor.isActive('blockquote')}>
          <Quote size={17} />
        </Btn>
        <Btn label="구분선" on={() => chain().setHorizontalRule().run()}>
          <Minus size={17} />
        </Btn>

        <Divider />

        <Btn label="왼쪽 정렬" on={() => chain().setTextAlign('left').run()} active={editor.isActive({ textAlign: 'left' })}>
          <AlignLeft size={17} />
        </Btn>
        <Btn
          label="가운데 정렬"
          on={() => chain().setTextAlign('center').run()}
          active={editor.isActive({ textAlign: 'center' })}
        >
          <AlignCenter size={17} />
        </Btn>
        <Btn
          label="오른쪽 정렬"
          on={() => chain().setTextAlign('right').run()}
          active={editor.isActive({ textAlign: 'right' })}
        >
          <AlignRight size={17} />
        </Btn>

        <span className="ml-auto flex">
          <Btn label="실행 취소" on={() => chain().undo().run()} disabled={!editor.can().undo()}>
            <Undo2 size={17} />
          </Btn>
          <Btn label="다시 실행" on={() => chain().redo().run()} disabled={!editor.can().redo()}>
            <Redo2 size={17} />
          </Btn>
        </span>
      </div>

      <EditorContent editor={editor} />
    </div>
  );
}

function Btn({
  on,
  active,
  disabled,
  label,
  children,
}: {
  on: () => void;
  active?: boolean;
  disabled?: boolean;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={on}
      disabled={disabled}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={cn(
        'rounded p-2 transition disabled:cursor-not-allowed disabled:opacity-40',
        active ? 'bg-zz-50 text-zz-700' : 'text-gray-500 hover:bg-gray-100',
      )}
    >
      {children}
    </button>
  );
}

const Divider = () => <span className="mx-0.5 my-1 w-px self-stretch bg-gray-200" aria-hidden />;
