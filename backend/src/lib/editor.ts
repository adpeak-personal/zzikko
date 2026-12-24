/**
 * 에디터 본문(ProseMirror JSON) 다루기.
 *
 * 저장 정본은 JSON 이다. 브라우저가 만든 HTML 을 그대로 받지 않기 때문에
 * `<script>` 같은 태그가 본문에 섞여 들어올 경로가 없다.
 * 서버는 목록 미리보기·검색에 쓸 평문만 뽑아 둔다.
 */

interface Node {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: Node[];
}

/** 블록이 바뀔 때 줄바꿈을 넣을 노드들 */
const BLOCK_TYPES = new Set(['paragraph', 'heading', 'listItem', 'blockquote', 'tableRow']);

/** 본문에서 평문만 뽑는다 (검색·목록 미리보기용) */
export function toPlainText(doc: unknown): string {
  const lines: string[] = [];
  let current = '';

  const walk = (node: Node) => {
    if (typeof node.text === 'string') current += node.text;
    node.content?.forEach(walk);
    if (node.type && BLOCK_TYPES.has(node.type)) {
      lines.push(current.trim());
      current = '';
    }
  };

  if (doc && typeof doc === 'object') walk(doc as Node);
  if (current.trim()) lines.push(current.trim());

  return lines.filter(Boolean).join('\n').slice(0, 20000);
}

/** 본문에 이미지가 들어 있는지 — 목록의 사진 아이콘·썸네일용 */
export function findFirstImage(doc: unknown): string | null {
  let found: string | null = null;

  const walk = (node: Node) => {
    if (found) return;
    if (node.type === 'image' && typeof node.attrs?.src === 'string') {
      found = node.attrs.src;
      return;
    }
    node.content?.forEach(walk);
  };

  if (doc && typeof doc === 'object') walk(doc as Node);
  return found;
}

/**
 * 본문에 쓰인 이미지 주소를 등장 순서대로 모은다.
 *
 * 글을 등록할 때 "이 글이 실제로 쓰는 이미지" 를 가려내는 데 쓴다.
 * 여기 없는 이미지는 올렸다가 지운 것이므로 청소 대상이 된다.
 */
export function collectImages(doc: unknown): string[] {
  const found: string[] = [];

  const walk = (node: Node) => {
    if (node.type === 'image' && typeof node.attrs?.src === 'string') found.push(node.attrs.src);
    node.content?.forEach(walk);
  };

  if (doc && typeof doc === 'object') walk(doc as Node);
  return found;
}

/**
 * 본문의 이미지 주소를 일괄로 바꾼 새 문서를 돌려준다. (원본은 건드리지 않는다)
 *
 * 저장할 땐 전체 주소 → 도메인 없는 경로, 읽을 땐 그 반대로 쓴다.
 * 본문에 도메인이 박혀 있으면 CDN 을 바꿀 때 글을 전부 고쳐야 한다.
 */
export function rewriteImages(doc: unknown, convert: (src: string) => string): unknown {
  const walk = (node: Node): Node => {
    const next: Node = { ...node };
    if (node.type === 'image' && typeof node.attrs?.src === 'string') {
      next.attrs = { ...node.attrs, src: convert(node.attrs.src) };
    }
    if (node.content) next.content = node.content.map(walk);
    return next;
  };

  if (!doc || typeof doc !== 'object') return doc;
  return walk(doc as Node);
}

/** 빈 본문인지 — 글자도 이미지도 없으면 비어 있는 것으로 본다 */
export function isEmptyDoc(doc: unknown): boolean {
  return toPlainText(doc).length === 0 && findFirstImage(doc) === null;
}

/** 평문을 ProseMirror JSON 으로 — 시드 데이터나 옛 글을 옮길 때 쓴다 */
export function fromPlainText(text: string) {
  return {
    type: 'doc',
    content: text.split('\n').map((line) =>
      line.trim() ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph' },
    ),
  };
}

/**
 * 판매자 시세 글(`writeMode: 'simple'`)에 허락하지 않는 것이 들어 있는지 — 있으면 그 이름.
 *
 * ⚠️ **작성 화면에서 버튼을 뺀 것만으로는 막히지 않는다.** 본문 정본은 클라이언트가 보낸
 *    ProseMirror JSON 이라, 요청을 직접 만들면 링크도 표도 그대로 들어간다. 막는 건 여기다 —
 *    게시판 글쓰기 제한을 화면이 아니라 `POST /posts` 가 맡는 것과 같은 이유다.
 *
 * **링크를 막는 것이 핵심이다.** 시세 글 아래에 붙는 주소는 매장에 적어 둔 두 개뿐이고
 * (`lib/shopLinks.ts` 가 호스트를 묶는다) 화면이 그린다. 본문에서 아무 데나 보낼 수 있으면
 * 그 둘을 묶어 둔 의미가 없다.
 *
 * 이미지는 막지 않는다 — 맨 위 사진 업로더가 넣은 것이 같은 문서에 이미지 노드로 들어간다.
 */
export function findForbiddenNode(doc: unknown): string | null {
  const BANNED_NODES: Record<string, string> = {
    table: '표',
    tableRow: '표',
    tableCell: '표',
    tableHeader: '표',
    iframe: '영상',
    youtube: '영상',
  };

  let found: string | null = null;

  const walk = (node: unknown) => {
    if (found || !node || typeof node !== 'object') return;
    const n = node as { type?: string; marks?: { type?: string }[]; content?: unknown[] };

    const banned = n.type ? BANNED_NODES[n.type] : undefined;
    if (banned) {
      found = banned;
      return;
    }
    if (n.marks?.some((mark) => mark.type === 'link')) {
      found = '링크';
      return;
    }
    for (const child of n.content ?? []) walk(child);
  };

  walk(doc);
  return found;
}
