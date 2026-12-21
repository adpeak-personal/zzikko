/**
 * 블로그 **원고 종류** 목록.
 *
 * 종류가 늘어도 바뀌지 않는 것들 —
 *   - 작업기(`py/blog_writer`): payload 모양만 보므로 **한 줄도 안 고친다**
 *   - 대기열·승인·고치기(`repositories/blogDrafts.ts`): payload 를 들여다보지 않는다
 *   - 양식(`skins.ts` · `py/blog_writer/skins.py`): 말투·그림은 종류와 무관하다
 *
 * 새 종류를 더하려면 `draft.ts` 의 `DraftPayload` 를 돌려주는 모듈을 하나 만들고
 * 아래 `KINDS` 에 한 줄 붙이면 된다.
 *
 * ⚠️ **키(`sise`·`spec`·`usim`)를 바꾸지 말 것.** `blog_drafts.kind` 에 적혀 있다.
 */
import type { Usage } from '../anthropic.js';
import type { BlogSkin } from './skins.js';
import type { DraftPayload } from './draft.js';
import * as sise from './sise.js';
import * as spec from './spec.js';
import * as usim from './usim.js';

export type BlogKind = 'sise' | 'spec' | 'usim';

/** 자료 고르는 칸의 한 줄 */
export interface DraftSource {
  id: number;
  label: string;
}

export type WrittenDraft = DraftPayload & { usage: Usage; model: string };

export interface DraftKind {
  key: BlogKind;
  /** 화면에 뜨는 글 종류 이름 */
  name: string;
  /** 자료 고르는 칸의 이름 ("시세표" · "기종" · "주제") */
  sourceLabel: string;
  listSources: () => Promise<DraftSource[]>;
  /** 틀 문장만 — 모델을 부르지 않는다. 대기열에 넣을 때 표를 다시 그리는 데 쓴다 */
  build: (sourceId: number, skin?: BlogSkin) => Promise<DraftPayload>;
  /** 그 블로그 양식으로 문단을 새로 쓴다. **돈이 든다** */
  write: (sourceId: number, skin: BlogSkin) => Promise<WrittenDraft>;
}

export const KINDS: Record<BlogKind, DraftKind> = {
  sise: {
    key: 'sise',
    name: '휴대폰 성지 시세',
    sourceLabel: '지역 · 기준일',
    listSources: sise.listSources,
    build: sise.build,
    write: sise.write,
  },
  spec: {
    key: 'spec',
    name: '휴대폰 기종 (출고가 + 시세)',
    sourceLabel: '기종',
    listSources: spec.listSources,
    build: spec.build,
    write: spec.write,
  },
  usim: {
    key: 'usim',
    name: '알뜰폰 유심 요금제',
    sourceLabel: '주제',
    // 유심 원고는 금액을 원 단위로 적어서 틀 문장이 양식을 타지 않는다
    listSources: usim.listSources,
    build: (sourceId) => usim.build(sourceId),
    write: usim.write,
  },
};

export const KIND_KEYS = Object.keys(KINDS) as BlogKind[];

/** 모르는 키면 성지 시세 — 종류 칸이 없던 때 만든 원고가 그것이다 */
export const kindByKey = (key: string): DraftKind => KINDS[key as BlogKind] ?? KINDS.sise;

/** 화면이 종류 고르는 칸을 그리는 데 쓰는 목록 */
export const kindList = () =>
  KIND_KEYS.map((key) => ({ key, name: KINDS[key].name, sourceLabel: KINDS[key].sourceLabel }));
