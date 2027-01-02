// API 응답 타입 — backend/src/types.ts 와 같은 형태를 유지할 것.

export type Carrier = 'SKT' | 'KT' | 'LG U+' | '알뜰폰';
export type JoinType = '번호이동' | '기기변경' | '신규가입';
export type Region = '서울' | '경기·인천' | '부산' | '대구' | '대전' | '광주' | '강원' | '제주';

export type MemberLevel = '새싹' | '눈팅러' | '단골' | '고수' | '성지지기' | '운영진';
export type MemberRole = '회원' | '판매자' | '운영진';

/**
 * 게시판이 목록을 그리는 방식.
 * - list / deal / gallery : 회원이 쓴 글
 * - news / spec           : 어드민이 관리하는 콘텐츠
 */
export type BoardType = 'list' | 'deal' | 'gallery' | 'news' | 'spec' | 'plan';

/** 글 작성 화면 — 어느 쪽으로 써도 저장 형식은 같다 */
/**
 * 글쓰기 화면의 모양. **저장 형식(ProseMirror JSON)은 셋 다 같다.**
 * - `editor` 일반 리치 에디터
 * - `photo`  사진 중심 (중고장터)
 * - `simple` 사진 + 간단한 글 (판매자 시세표) — 링크·표·본문 이미지를 막는다
 * - `qna`    질문 (캡처 + 기종·통신사·가입유형 선택)
 */
export type WriteMode = 'editor' | 'photo' | 'simple' | 'qna';

export type ChipTier = '플래그십' | '준플래그십' | '중급' | '보급형';

export interface PublicUser {
  id: number;
  nickname: string;
  avatarColor: string;
  level: MemberLevel;
  role: MemberRole;
  region: Region;
  shopId: number | null;
  bio: string | null;
  joinedAt: string;
}

export interface Me extends PublicUser {
  /** 카카오로 가입했으면 null */
  email: string | null;
  /** 글쓰기가 막혀 있을 때만. 무기한이면 9999 로 시작한다 */
  suspendedUntil: string | null;
  suspendReason: string | null;
}

export interface Board {
  id: number;
  slug: string;
  name: string;
  description: string;
  type: BoardType;
  writeMode: WriteMode;
  categories?: string[];
  sellerOnly?: boolean;
  /** 운영진만 글을 쓸 수 있다 (공지사항 등) */
  adminOnly?: boolean;
}

export interface BoardGroup {
  id: number;
  name: string;
  boards: Board[];
}

export interface DealInfo {
  model: string;
  storage: string;
  carrier: Carrier;
  joinType: JoinType;
  principal: number;
  plan: string;
  planMonths: number;
  addons: string[];
  shopId: number;
}

/**
 * 질문 글에 딸린 선택 항목 (`post_questions`).
 *
 * **전부 비어 있을 수 있다.** 질문하는 사람에게 다 적으라고 하면 안 쓴다 — 답하는 사람이
 * "기종이 뭐예요?" 를 되묻지 않게 하려는 것뿐이다.
 */
export interface QuestionInfo {
  /** 사양에 없는 기종도 물어보므로 자유 입력이다 */
  model: string;
  carrier: Carrier | null;
  joinType: JoinType | null;
}

export interface Post {
  id: number;
  boardSlug: string;
  category: string | null;
  region: Region | null;
  title: string;
  /** 본문 정본 (ProseMirror JSON) */
  contentJson: unknown | null;
  /** 목록 미리보기용 평문 */
  content: string;
  thumbUrl: string | null;
  authorId: number;
  author?: PublicUser;
  isNotice: boolean;
  hasImage: boolean;
  views: number;
  likes: number;
  commentCount: number;
  createdAt: string;
  /** 로그인한 사람이 상세를 열었을 때만 채워진다 — 목록에는 없다 */
  liked?: boolean;
  scrapped?: boolean;
  deal?: DealInfo;
  question?: QuestionInfo;
}

export interface Comment {
  id: number;
  postId: number;
  authorId: number;
  author?: PublicUser;
  parentId: number | null;
  content: string;
  likes: number;
  /** 로그인한 사람이 읽을 때만 채워진다 */
  liked?: boolean;
  createdAt: string;
}

export interface Shop {
  id: number;
  slug: string;
  name: string;
  region: Region;
  area: string;
  ownerId: number | null;
  intro: string;
  /** 글 아래에 붙는 매장 카카오톡 — 호스트가 묶여 있다 (`lib/shopLinks.ts`) */
  kakaoUrl: string;
  /** 글 아래에 붙는 사전승낙서 확인 주소 — `ictmarket.or.kr` 만 */
  preconUrl: string;
  rating: number;
  reviewCount: number;
  verified: boolean;
}

/** 기사·기종에 붙는 사진. **순서가 곧 노출 순서다.** */
export interface ContentImage {
  url: string;
  caption: string;
}

export interface NewsArticle {
  id: number;
  title: string;
  category: string;
  summary: string;
  body: string;
  thumb: string;
  images: ContentImage[];
  /** 읽기 전용 — images[0] 에서 따 둔 값이다. 저장할 땐 images 만 보낸다 */
  thumbUrl: string | null;
  author: string;
  date: string;
  featured: boolean;
  published: boolean;  /** 출처 표기가 이용 조건이라 비워두지 않는다 (직접 쓴 글이면 null) */
  sourceName?: string | null;
  sourceUrl?: string | null;
}

/** RSS 한 줄. 본문은 문단 단위 평문이다 — 태그는 피드를 만드는 쪽에서 붙인다 */
export interface FeedItem {
  /** `/sise/seoul` 처럼 도메인 없는 주소 */
  path: string;
  title: string;
  category: string;
  /** 기사는 날짜만(`2026-12-23`), 나머지는 시각까지 */
  publishedAt: string;
  body: string[];
  images: string[];
}

export interface Chipset {
  id: number;
  name: string;
  maker: string;
  tier: ChipTier;
  year: number;
}

export interface PhoneSpec {
  id: number;
  name: string;
  brand: 'Samsung' | 'Apple' | '기타';
  releaseDate: string;
  retailPrice: number;
  chipsetId: number | null;

  display: string;
  storage: string;
  battery: string;
  charging: string;
  cameraMain: string;
  cameraFront: string;
  weight: string;

  displayInch: number;
  refreshHz: number;
  memoryGb: number;
  batteryMah: number;
  chargingWatt: number;
  cameraMainMp: number;
  weightG: number;

  thumb: string;
  images: ContentImage[];
  /** 읽기 전용 — images[0] 에서 따 둔 값이다. 저장할 땐 images 만 보낸다 */
  thumbUrl: string | null;
  published: boolean;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  size: number;
}

/* ── 네이버 작업 계정 (nwork) — 어드민 전용 ── */

export interface NworkAccount {
  id: number;
  /** 네이버 아이디 */
  loginId: string;
  /** 메모1 — 보통 이름 / 생년 / 이메일 */
  memo1: string;
  /** 메모2 — 최근 작업 기록 (예: "25-11-12 작업 완료") */
  memo2: string;
  memo3: string;
  /** 'YYYY-MM-DD HH:MM:SS' */
  lastLoginCheckAt: string | null;
  lastWorkAt: string | null;
  /** 로그인 가능한 계정인지 (막히면 false) */
  usable: boolean;
  /** 용도 — 미사용 · 밴드 · 블로그준비 · 블로그 … */
  role: string;
  /** 지금 어떤 프로그램이 쓰고 있는지 */
  working: boolean;
  userAgentId: number | null;
  profile: string | null;
}

export interface NworkSummary {
  total: number;
  usable: number;
  working: number;
  roles: { role: string; count: number }[];
  /** 용도가 비어 있는 계정 수 */
  noRole: number;
}

/** 어드민이 정하는 용도 종류. '미사용'은 늘 있는 값이라 들어 있지 않다 */
export interface NworkRole {
  name: string;
  /** 거르는 조건과 상관없이 이 용도를 쓰는 계정 전체 수 */
  count: number;
}

/* ── 판매자 입점 신청 ── */

export type SellerApplicationStatus = '신청' | '연락중' | '승인' | '보류';

export interface SellerApplication {
  id: number;
  shopName: string;
  manager: string;
  /** 숫자만 — 화면에서 010-0000-0000 으로 다시 끊어 보여준다 */
  phone: string;
  region: string;
  area: string | null;
  /** ⚠️ 아래 셋은 **더 이상 받지 않는다**(2026-12-24). 예전 기록을 보여주려고 남겨 둔 칸이다 */
  carriers: string[];
  channel: string | null;
  message: string | null;
  status: SellerApplicationStatus;
  memo: string | null;
  /** 승인하면서 만든 매장. 있으면 이미 판매자로 전환된 것이다 */
  shopId: number | null;
  /** 신청한 회원. null 이면 가입 없이 받던 때의 신청이다 */
  userId: number | null;
  userNickname: string | null;
  createdAt: string;
}

/** 신청한 본인에게 보여주는 것. 운영진 메모는 넣지 않는다 */
export type MySellerApplication = Pick<SellerApplication, 'shopName' | 'status' | 'createdAt'>;

/**
 * '승인' 으로 바꿨을 때 서버가 함께 돌려주는 전환 결과 (`backend/src/lib/seller.ts`).
 *
 * `no-account` 는 그 번호로 가입한 회원이 없다는 뜻이다 — 승인은 남아 있고, 나중에 그 번호로
 * 가입하면 자동으로 붙는다.
 */
export type Activated =
  | { ok: true; shopId: number; userId: number }
  | { ok: false; reason: 'no-account' }
  | { ok: false; reason: 'already'; shopId: number };

/* ── 시세 리포트 (SEO·GEO) ───────────────────────────────────────────
 * 사이트 게시판(posts)과 분리된 콘텐츠다. /sise 목록과 상세에만 나온다.
 */

/** 시세표의 한 칸. price 단위는 만원이고 음수는 페이백이다 (-23 = 23만원 페이백). */
export interface SiseRow {
  series: string;
  model: string;
  storage: string;
  carrier: Carrier;
  plan: string;
  joinType: JoinType;
  price: number;
}

/** 이미지에서 막 읽어낸 상태 — 사람이 확인한 뒤 저장한다 */
export interface SiseSheetDraft {
  note: string;
  rows: SiseRow[];
}

export interface SiseSheet extends SiseSheetDraft {
  id: number;
  /**
   * 시세 지역. **회원·매장의 `Region` 과 다르다** — '수원'·'부천'처럼 시·구 단위까지
   * 자유롭게 들어온다. 검색량이 받쳐주는 지역으로 글을 쓰기 때문이다.
   */
  region: string;
  /** 시세 기준일 (YYYY-MM-DD) */
  datedOn: string;
  imageUrl: string;
  /** 가까운 지역에서 빌려 온 표면 그 지역. null 이면 이 지역의 시세표 */
  refRegion: string | null;
  createdAt: string;
}

/** 직전 시세표와 견준 결과. delta 가 음수면 싸졌다는 뜻이다. */
export interface SiseChange {
  model: string;
  storage: string;
  carrier: Carrier;
  joinType: JoinType;
  before: number;
  after: number;
  delta: number;
}

/** AI 가 쓰는 건 해설뿐이다 — 표는 rows 로 화면에서 그린다 */
export interface SiseSections {
  lead: string;
  /**
   * 소제목이 붙은 본문 덩어리. 소제목은 글쓴이가 직접 정한다.
   *
   * 예전에는 `highlights: string[]`(한 줄짜리 목록)이었다. 블로그처럼 읽히는 글이
   * 목적이라 문단으로 바꿨다 — 옛 글은 `repositories/sise.ts` 가 읽을 때 변환한다.
   */
  blocks: { heading: string; body: string }[];
  closing: string;
}

export interface SiseReport {
  id: number;
  slug: string;
  title: string;
  summary: string;
  sections: SiseSections;
  changes: SiseChange[];
  published: boolean;
  publishedAt: string | null;
  views: number;
  createdAt: string;
  updatedAt: string;
  sheet: SiseSheet;
  /** 견준 직전 시세표의 기준일. 첫 글이면 null */
  comparedTo: string | null;
}

/* ── 기종 가격 리포트 ─────────────────────────────────────────────── */

/** 한 가입유형의 가장 싼 값. 값이 같은 통신사는 모두 담는다 */
export interface ModelPriceCell {
  /** 만원. 음수는 페이백 */
  price: number;
  carriers: Carrier[];
  /** 그 값에 붙는 요금제 */
  plans: string[];
}

/** 지역 한 곳의 이 기종 값 — 글을 쓴 시점에 저장해 둔 것이라 본문 숫자와 늘 같다 */
export interface ModelPriceRow {
  region: string;
  datedOn: string;
  /** 시세표에 용량이 없으면 빈 값 */
  storage: string;
  move: ModelPriceCell | null;
  change: ModelPriceCell | null;
  /** 그 지역 시세 글 주소 조각. 발행된 글이 없으면 null */
  siseSlug: string | null;
}

export interface ModelPriceReport {
  id: number;
  slug: string;
  title: string;
  summary: string;
  sections: SiseSections;
  prices: ModelPriceRow[];
  published: boolean;
  publishedAt: string | null;
  views: number;
  createdAt: string;
  updatedAt: string;
  /** 본문을 마지막으로 쓴 시각 */
  writtenAt: string;
  spec: PhoneSpec;
}

/** 어드민에서 다음에 쓸 기종을 고르는 목록 */
export interface ModelPriceCandidate {
  specId: number;
  name: string;
  /** 최근 시세표에 이 기종이 나온 지역 수 */
  regions: number;
  /** 쓸 수 있는지. new 첫 글 · update 값이 바뀜 · same 달라진 값 없음 · few 자료 부족 */
  state: 'new' | 'update' | 'same' | 'few';
  writtenAt: string | null;
}

/* ── 뉴스 수집함 ─────────────────────────────────────────────────── */

/** '삭제'는 행을 지우는 게 아니라 목록에서 빼는 상태다 — guid 가 남아야 다시 안 받는다 */
export type NewsFeedStatus = '수집' | '작성됨' | '숨김' | '삭제';

/** RSS 로 받아 둔 원문 항목. 사람이 고른 것만 기사가 된다. */
export interface NewsFeedItem {
  id: number;
  /** 한국어로 옮긴 제목이 있으면 그것, 없으면 원문 */
  title: string;
  /** 옮긴 제목을 쓰고 있을 때의 원문. 안 옮겼으면 null */
  titleOriginal: string | null;
  link: string;
  publishedAt: string;
  sourceName: string;
  /** 원문 앞부분 — 고를 때 보라고 주는 것 */
  preview: string;
  status: NewsFeedStatus;
  articleId: number | null;
}

/** 어느 지역 시세 글을 쓸지 고르는 목록 (네이버 검색광고 API 에서 받아온다) */
export interface SiseKeyword {
  id: number;
  keyword: string;
  /** 묶음 지역명. 시세표의 region 으로 그대로 쓴다 */
  place: string;
  /** 월간검색수 (PC+모바일) */
  monthly: number;
  competition: string;
  /** 이 지역 글을 썼는지 */
  done: boolean;
  doneAt: string | null;
  fetchedAt: string;
}

/** 유심 요금제 — 바깥 목록에서 받아 온다(`mvno_plans`). 요금은 원 단위 */
export interface MvnoPlan {
  id: number;
  /** 파는 곳 (SKT · 더원모바일 …) */
  carrier: string;
  /** 망 (SKT · KT · LG U+) */
  network: string;
  /** LTE · 5G (모르면 빈 값) */
  tech: string;
  name: string;
  tags: string[];
  /** 화면용 문장 ("11GB+일2") — 비교는 아래 숫자로 한다 */
  dataText: string;
  dataGb: number | null;
  dailyGb: number | null;
  unlimited: boolean;
  /** 다 쓴 뒤 속도 또는 테더링 등 데이터 보조 문장 */
  afterSpeed: string;
  voice: string;
  sms: string;
  /** 지금 내는 월 요금(할인 기간 중이면 할인가). 포인트는 빼지 않은 값이다 */
  monthlyFee: number;
  promoMonths: number | null;
  feeAfterPromo: number | null;
  regularFee: number | null;
  /** 포인트·사은품 문장 */
  benefit: string;
  perks: string[];
  conditions: string[];
  /** 가입 안내 페이지(원문) */
  sourceUrl: string;
  /** 마지막으로 목록에서 확인한 시각 */
  updatedAt: string;
}

export interface PlanList {
  items: MvnoPlan[];
  source: { name: string; home: string };
  syncedAt: string | null;
}

/* ── 블로그 작업 프로필 (IP ↔ 크롬 프로필 한 쌍) ──
 * 작업기(py)만 쓰는 `RunnerProfile` 은 프록시 비밀번호가 들어 있어 프론트에 두지 않는다.
 */
/**
 * 블로그 **양식** 하나 (`backend/src/lib/blog/skins.ts`).
 * 진짜 생김새는 작업기(`py/blog_writer/skins.py`)에 있고 여기엔 번호·이름뿐이다.
 */
export interface BlogSkin {
  no: number;
  name: string;
  note: string;
}

export interface BlogProfile {
  id: number;
  /** 크롬 프로필 폴더 이름이자 `nwork` 계정과 묶는 키 */
  name: string;
  proxyHost: string;
  proxyPort: number | null;
  proxyUser: string;
  hasProxyPass: boolean;
  userAgent: string;
  note: string;
  /** 이 프로필일 때 밖에서 보여야 할 IP. 다르면 작업기가 로그인하지 않고 멈춘다 */
  expectedIp: string;
  /** VPN 에서 고를 위치 이름 (자동 전환에 쓴다) */
  vpnLocation: string;
  /**
   * 이 블로그가 쓰는 **양식 번호** (`backend/src/lib/blog/skins.ts`).
   * 작업기가 그림과 글을 이 모양으로 만든다. 블로그마다 달라야 여럿이 똑같아 보이지 않는다.
   */
  skin: number;
  active: boolean;
  /** 지우기로 표시해 둔 것. 작업기가 PC 의 폴더를 지운 뒤 행을 없앤다 */
  pendingDelete: boolean;
  /** 지금 붙은 아이디로 네이버에 로그인돼 있는지 (화면의 '로그인 상태' 필요/완료) */
  loggedIn: boolean;
  /** 이 프로필로 마지막에 로그인이 통한 시각 */
  lastOkAt: string | null;
  /** 이 프로필에 붙은 계정. **하나만 붙이는 게 원칙**이다 */
  accounts: BlogProfileAccount[];
}

/** 프로필에 붙은 계정 한 줄 (목록 화면용 — 비밀번호 없음) */
export interface BlogProfileAccount {
  id: number;
  loginId: string;
  /** 쓸 수 있다고 표시돼 있는지. 꺼져 있으면 작업에서 빠진다 */
  usable: boolean;
  lastLoginCheckAt: string | null;
}

export interface RankReport {
  error: string;
  rows: RankRow[];
  changes?: {device:'PC'|'모바일'; mobileProfile?:string; before:RankPosition; after:RankPosition}[];
}

export interface RankPosition {
  page:number|null;
  position:number|null;
}

export interface RankTarget {
  id:number;
  url:string;
  keyword:string;
  active:boolean|0|1;
  nextCheckAt:string|null;
  checkCount:number;
  lastCheckedAt:string|null;
  report:RankReport|null;
  status:'waiting'|'running'|'done';
}

export type RankLinkCheck = {
  status:'ok'|'deleted'|'private'|'login'|'missing'|'blocked'|'timeout'|'failed'|'unknown';
  httpStatus?:number;
};

type RankRow = { device:'PC'|'모바일'; count:number; link:string; linkCheck?:RankLinkCheck } & (
  | { mode:'통합검색'|'더보기'; rank:string }
  | { page:number; position:number|null; error:string; mobileProfile?:string }
);
export interface RankJob {
  id:number; url:string; keyword:string; createdAt:string; finishedAt:string|null;
  status:'waiting'|'running'|'done'; report:RankReport|null;
}

/* ── 방문자 리포트 ── */

export interface VisitSums {
  visitors: number;
  visits: number;
  views: number;
  /** 방문 한 번에 머문 평균 시간(초) */
  stay: number;
  /** 한 쪽만 보고 나간 비율 0~1 */
  bounce: number;
  signups: number;
}

export type VisitGroup = VisitSums & { name: string };

export interface VisitReport {
  days: number;
  from: string;
  to: string;
  /** 기록을 시작한 날 */
  since: string | null;
  /** 최근 5분 안에 본 사람 */
  live: number;
  /** joined 는 실제 가입자 수. signups 는 그중 방문 기록과 이어진 수 */
  now: VisitSums & { joined: number };
  before: (VisitSums & { joined: number }) | null;
  trend: VisitGroup[];
  hours: VisitGroup[];
  sources: VisitGroup[];
  referrers: VisitGroup[];
  campaigns: VisitGroup[];
  landings: VisitGroup[];
  devices: VisitGroup[];
  returning: VisitGroup[];
  funnel: { visits: number; browsed: number; auth: number; signup: number };
  pages: { path: string; title: string | null; views: number; visits: number; stay: number }[];
  events: Record<string, number>;
  searches: { value: string; count: number }[];
}

/* ── 회원 · 게시글 관리 (어드민) ── */

export type AdminUserFilter = 'all' | '회원' | '판매자' | '운영진' | 'suspended' | 'withdrawn';

export interface AdminUser extends PublicUser {
  email: string | null;
  joinedBy: '카카오' | '이메일' | null;
  createdAt: string;
  /** 지금 글쓰기가 막혀 있을 때만. 무기한이면 9999 로 시작한다 */
  suspendedUntil: string | null;
  suspendReason: string | null;
  memo: string | null;
  withdrawnAt: string | null;
  shopName: string | null;
  postCount: number;
  commentCount: number;
}

export interface AdminPost {
  id: number;
  boardSlug: string;
  boardName: string;
  category: string | null;
  title: string;
  authorId: number;
  authorNickname: string;
  isNotice: boolean;
  views: number;
  likes: number;
  commentCount: number;
  createdAt: string;
  deletedAt: string | null;
  /** 누가 지웠는지. 기록이 생기기 전에 지운 글은 null */
  deletedBy: '본인' | '운영진' | null;
}

export interface AdminComment {
  id: number;
  postId: number;
  boardSlug: string;
  postTitle: string;
  postDeleted: boolean;
  authorId: number;
  authorNickname: string;
  content: string;
  createdAt: string;
  deletedAt: string | null;
}
