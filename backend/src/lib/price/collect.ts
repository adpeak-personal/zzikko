import { normalizedModel } from '../blog/sise.js';
import type { JoinType, ModelPriceCell, ModelPriceRow, PhoneSpec, SiseRow, SiseSheet } from '../../types.js';

/**
 * 기종 하나의 지역별 최근 시세를 모은다. 숫자는 전부 여기서 정하고 AI 는 문장만 쓴다.
 */

/** 이보다 오래된 시세표는 "최신 가격" 으로 치지 않는다 */
export const FRESH_DAYS = 14;
/** 이만큼은 모여야 글이 된다. 한두 곳뿐이면 그 지역 시세 글과 다를 게 없다 */
export const MIN_REGIONS = 3;

/** '256'·'512GB'·'1TB'·'1테라' 를 GB 로. 안 적혀 있으면 null */
export function storageGb(value: string): number | null {
  const found = value.match(/(\d+)\s*(tb|t|테라)?/i);
  if (!found) return null;
  return Number(found[1]) * (found[2] ? 1024 : 1);
}

/** 가장 싼 값 하나와, 그 값이 똑같은 통신사 전부 */
function cheapest(rows: SiseRow[], joinType: JoinType): ModelPriceCell | null {
  const mine = rows.filter((row) => row.joinType === joinType);
  if (!mine.length) return null;
  const price = Math.min(...mine.map((row) => row.price));
  const same = mine.filter((row) => row.price === price);
  return {
    price,
    carriers: [...new Set(same.map((row) => row.carrier))],
    plans: [...new Set(same.map((row) => row.plan).filter(Boolean))],
  };
}

/** 두 가입유형 중 싼 쪽 */
export const lowestOf = (row: ModelPriceRow) => Math.min(row.move?.price ?? Infinity, row.change?.price ?? Infinity);

export function collectPrices(spec: Pick<PhoneSpec, 'name'>, sheets: SiseSheet[]): ModelPriceRow[] {
  const key = normalizedModel(spec.name);
  const found: ModelPriceRow[] = [];
  for (const sheet of sheets) {
    const mine = sheet.rows.filter((row) => normalizedModel(row.model) === key);
    if (!mine.length) continue;

    // 용량을 섞으면 256 과 512 값이 한 줄에 들어간다 — 그 표에서 가장 작은 용량만 쓴다
    const smallest = Math.min(...mine.map((row) => storageGb(row.storage) ?? 0));
    const base = mine.filter((row) => (storageGb(row.storage) ?? 0) === smallest);
    const move = cheapest(base, '번호이동');
    const change = cheapest(base, '기기변경');
    if (!move && !change) continue;
    found.push({
      region: sheet.region,
      datedOn: sheet.datedOn,
      storage: smallest === 0 ? '' : smallest >= 1024 ? `${smallest / 1024}TB` : `${smallest}GB`,
      move,
      change,
      siseSlug: null,
    });
  }
  return found.sort((a, b) => lowestOf(a) - lowestOf(b));
}

/** 새로 들어온 지역이나 값이 달라진 지역이 몇 곳인지. 날짜만 바뀐 것은 세지 않는다 */
export function countMoved(now: ModelPriceRow[], before: ModelPriceRow[]): number {
  const old = new Map(before.map((row) => [row.region, row]));
  return now.filter((row) => {
    const was = old.get(row.region);
    return !was || was.move?.price !== row.move?.price || was.change?.price !== row.change?.price;
  }).length;
}

const SLUG_WORDS: [RegExp, string][] = [
  [/갤럭시/g, 'galaxy'], [/아이폰/g, 'iphone'], [/폴드/g, 'fold'], [/플립/g, 'flip'],
  [/울트라/g, 'ultra'], [/플러스|\+/g, ' plus'], [/엣지/g, 'edge'], [/듀오/g, 'duo'],
  [/와이드/g, 'wide'], [/에어/g, 'air'], [/프로/g, 'pro'], [/맥스/g, 'max'],
];

/** '갤럭시 Z 폴드8 울트라' → 'galaxy-z-fold8-ultra'. 만든 뒤에는 바꾸지 않는다 */
export function modelSlug(name: string): string {
  let text = name.toLowerCase();
  for (const [pattern, word] of SLUG_WORDS) text = text.replace(pattern, word);
  return text.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
}
