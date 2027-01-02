/**
 * 이미 쓰고 있는 DB 에 스키마 변경분을 적용한다.
 *
 *   npm run db:migrate          무엇이 빠졌는지 보여주기만
 *   npm run db:migrate -- --yes 실제 적용
 *
 * schema.sql 은 `DROP TABLE` 로 시작하는 "처음부터 만들기" 용이라 데이터가 든 DB 에 쓸 수 없다.
 * 여기 적힌 단계는 전부 "없을 때만" 적용되므로 여러 번 돌려도 안전하다.
 *
 * 새 변경이 생기면 steps 에 한 칸을 더한다. schema.sql 도 같이 고칠 것 —
 * 처음 설치하는 사람은 schema.sql 만 보기 때문이다.
 */
import mysql from 'mysql2/promise';
import { readFile } from 'node:fs/promises';
import { loadEnv } from './env.mjs';

loadEnv();

const confirmed = process.argv.includes('--yes');
const rankOnly = process.argv.includes('--rank-only');

const steps = [
  {
    name: 'posts.deleted_at / comments.deleted_at — 소프트 삭제',
    // 글을 실제로 지우면 댓글·좋아요가 CASCADE 로 함께 날아가 복구할 수 없다
    check: (c) => hasColumn(c, 'posts', 'deleted_at'),
    sql: [
      `ALTER TABLE posts
         ADD COLUMN deleted_at DATETIME NULL COMMENT '지운 시각. NULL 이면 살아 있는 글',
         ADD KEY idx_posts_alive (deleted_at, created_at)`,
      `ALTER TABLE comments
         ADD COLUMN deleted_at DATETIME NULL,
         ADD KEY idx_comments_alive (post_id, deleted_at)`,
    ],
  },
  {
    name: 'uploads 확장 — 글 연결 · 파생본 · 크기',
    // post_id 가 없으면 "어느 글에 쓰였는지" 를 몰라 안 쓰인 이미지를 영영 못 지운다
    check: (c) => hasColumn(c, 'uploads', 'post_id'),
    sql: [
      `ALTER TABLE uploads
         ADD COLUMN post_id    INT UNSIGNED NULL COMMENT 'NULL 이면 아직 어느 글에도 안 쓰인 파일' AFTER uploader_id,
         ADD COLUMN thumb_url  VARCHAR(500) NULL COMMENT '목록용 축소본. 글 등록 시 첫 이미지에만 만든다',
         ADD COLUMN width      SMALLINT UNSIGNED NULL,
         ADD COLUMN height     SMALLINT UNSIGNED NULL,
         ADD KEY idx_uploads_orphan (post_id, created_at),
         ADD CONSTRAINT fk_uploads_post FOREIGN KEY (post_id) REFERENCES posts (id) ON DELETE SET NULL`,
    ],
  },
  {
    name: 'post_scraps — 스크랩',
    check: (c) => hasTable(c, 'post_scraps'),
    sql: [
      `CREATE TABLE post_scraps (
         post_id    INT UNSIGNED NOT NULL,
         user_id    INT UNSIGNED NOT NULL,
         created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
         PRIMARY KEY (post_id, user_id),
         KEY idx_post_scraps_user (user_id, created_at),
         CONSTRAINT fk_post_scraps_post FOREIGN KEY (post_id) REFERENCES posts (id) ON DELETE CASCADE,
         CONSTRAINT fk_post_scraps_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    ],
  },
  {
    name: 'comment_likes — 댓글 좋아요',
    check: (c) => hasTable(c, 'comment_likes'),
    sql: [
      `CREATE TABLE comment_likes (
         comment_id INT UNSIGNED NOT NULL,
         user_id    INT UNSIGNED NOT NULL,
         created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
         PRIMARY KEY (comment_id, user_id),
         KEY idx_comment_likes_user (user_id),
         CONSTRAINT fk_comment_likes_comment FOREIGN KEY (comment_id) REFERENCES comments (id) ON DELETE CASCADE,
         CONSTRAINT fk_comment_likes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    ],
  },
  {
    // 운영 DB 에는 옛 찍고에서 옮긴 실데이터로 이미 있다 — 새로 까는 DB 에만 만들어진다
    name: 'nwork — 네이버 작업 계정',
    check: (c) => hasTable(c, 'nwork'),
    sql: [
      `CREATE TABLE IF NOT EXISTS nwork (
         n_idx           INT          NOT NULL AUTO_INCREMENT,
         n_id            VARCHAR(100) NOT NULL,
         n_pwd           VARCHAR(100) NOT NULL,
         n_memo1         VARCHAR(255) DEFAULT NULL,
         n_memo2         VARCHAR(255) DEFAULT NULL,
         n_memo3         VARCHAR(255) DEFAULT NULL,
         last_login_chk  DATETIME     DEFAULT NULL,
         n_lastwork_at   DATETIME     DEFAULT NULL,
         use_status      TINYINT(1)   NOT NULL DEFAULT 0,
         task_role       VARCHAR(20)  NOT NULL DEFAULT '미사용',
         work_used       TINYINT(1)   NOT NULL DEFAULT 0,
         work_user_agent INT          DEFAULT NULL,
         work_profile    VARCHAR(100) DEFAULT NULL,
         PRIMARY KEY (n_idx),
         UNIQUE KEY n_id (n_id)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    ],
  },
  {
    name: 'seller_applications — 판매자 입점 신청',
    check: (c) => hasTable(c, 'seller_applications'),
    sql: [
      `CREATE TABLE IF NOT EXISTS seller_applications (
         id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
         shop_name  VARCHAR(60)  NOT NULL,
         manager    VARCHAR(30)  NOT NULL,
         phone      VARCHAR(20)  NOT NULL,
         region     VARCHAR(20)  NOT NULL,
         area       VARCHAR(60)  NULL,
         carriers   JSON         NULL,
         channel    VARCHAR(30)  NULL,
         message    TEXT         NULL,
         status     ENUM('신청','연락중','승인','보류') NOT NULL DEFAULT '신청',
         memo       TEXT         NULL,
         created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
         updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
         PRIMARY KEY (id),
         KEY idx_seller_apps (status, created_at DESC)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    ],
  },
  {
    // 출처(GSMArena)가 license.xml 로 "ai-summarize 허용 / 출처 표기 조건" 을 밝혀 두었다.
    // 그래서 원문을 그대로 옮기지 않고 요약·재작성하며, 기사에 출처와 링크를 남긴다.
    name: 'news_feed + news_articles.source_* — 뉴스 수집함',
    check: (c) => hasTable(c, 'news_feed'),
    sql: [
      `ALTER TABLE news_articles
         ADD COLUMN source_name VARCHAR(60)  NULL,
         ADD COLUMN source_url  VARCHAR(500) NULL`,
      `CREATE TABLE IF NOT EXISTS news_feed (
         id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
         guid         VARCHAR(500) NOT NULL,
         title        VARCHAR(300) NOT NULL,
         link         VARCHAR(500) NOT NULL,
         published_at DATETIME     NOT NULL,
         source_text  MEDIUMTEXT   NOT NULL,
         source_name  VARCHAR(60)  NOT NULL DEFAULT 'GSMArena',
         status       ENUM('수집','작성됨','숨김') NOT NULL DEFAULT '수집',
         article_id   INT UNSIGNED NULL,
         created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
         PRIMARY KEY (id),
         UNIQUE KEY uq_news_feed_guid (guid),
         KEY idx_news_feed_list (status, published_at DESC),
         CONSTRAINT fk_news_feed_article FOREIGN KEY (article_id) REFERENCES news_articles (id) ON DELETE SET NULL
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    ],
  },
  {
    // 시세 리포트는 posts 와 분리해 둔다 — 사이트에 노출되지 않아야 해서,
    // posts 에 섞으면 모든 목록 조회에 필터를 걸어야 하고 하나만 빠뜨려도 새어 나간다.
    name: 'sise_sheets / sise_reports — 시세 리포트 (SEO)',
    check: (c) => hasTable(c, 'sise_reports'),
    sql: [
      `CREATE TABLE IF NOT EXISTS sise_sheets (
         id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
         region     VARCHAR(20)  NOT NULL,
         dated_on   DATE         NOT NULL COMMENT '시세 기준일. 올린 날이 아니라 표에 적힌 날',
         image_url  VARCHAR(500) NOT NULL COMMENT '원본 시세표 이미지 (도메인 없는 경로)',
         rows_json  JSON         NOT NULL,
         note       VARCHAR(300) NOT NULL DEFAULT '',
         created_by INT UNSIGNED NULL,
         created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
         PRIMARY KEY (id),
         KEY idx_sise_sheets_region (region, dated_on DESC),
         CONSTRAINT fk_sise_sheets_user FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
      `CREATE TABLE IF NOT EXISTS sise_reports (
         id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
         sheet_id     INT UNSIGNED NOT NULL,
         slug         VARCHAR(120) NOT NULL,
         title        VARCHAR(200) NOT NULL,
         summary      VARCHAR(300) NOT NULL DEFAULT '',
         sections     JSON         NOT NULL COMMENT '{lead, highlights[], closing}',
         changes      JSON         NULL,
         compared_to  INT UNSIGNED NULL,
         published    TINYINT(1)   NOT NULL DEFAULT 0,
         published_at DATETIME     NULL,
         views        INT UNSIGNED NOT NULL DEFAULT 0,
         created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
         updated_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
         PRIMARY KEY (id),
         UNIQUE KEY uq_sise_reports_slug (slug),
         KEY idx_sise_reports_live (published, published_at DESC),
         CONSTRAINT fk_sise_reports_sheet FOREIGN KEY (sheet_id) REFERENCES sise_sheets (id) ON DELETE CASCADE,
         CONSTRAINT fk_sise_reports_prev FOREIGN KEY (compared_to) REFERENCES sise_sheets (id) ON DELETE SET NULL
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    ],
  },
  {
    // DB 에는 도메인 없는 경로(`/2026-11-18/uuid.webp`)만 둔다 — CDN 을 바꿔도 글을 안 고치게.
    // S3 를 켜고 키 방식 전환 전에 올라간 이미지는 전체 주소로 들어가 있어서 여기서 떼어낸다.
    // 이게 안 되면 uploads.url 과 본문 이미지 src 형식이 어긋나 "안 쓰인 이미지" 로 잘못 분류된다.
    name: '이미지 주소에서 CDN 도메인 떼기 (DB 엔 경로만)',
    check: async (c) => (await countAbsoluteImageUrls(c)) === 0,
    run: async (c) => {
      const base = cdnBase();
      const like = `%${base}%`;
      await c.query("UPDATE uploads SET url = REPLACE(url, ?, '') WHERE url LIKE ?", [base, like]);
      await c.query("UPDATE uploads SET thumb_url = REPLACE(thumb_url, ?, '') WHERE thumb_url LIKE ?", [base, like]);
      await c.query("UPDATE posts SET thumb_url = REPLACE(thumb_url, ?, '') WHERE thumb_url LIKE ?", [base, like]);
      await c.query("UPDATE news_articles SET thumb_url = REPLACE(thumb_url, ?, '') WHERE thumb_url LIKE ?", [base, like]);
      await c.query("UPDATE phone_specs SET thumb_url = REPLACE(thumb_url, ?, '') WHERE thumb_url LIKE ?", [base, like]);
      // 본문은 JSON 이라 문자열로 꺼내 바꾸고 다시 넣는다
      await c.query(
        `UPDATE posts
            SET content_json = CAST(REPLACE(CAST(content_json AS CHAR), ?, '') AS JSON)
          WHERE CAST(content_json AS CHAR) LIKE ?`,
        [base, like],
      );
    },
  },
  {
    // 기사·기종에 사진을 여러 장 붙인다(보통 1장, 가끔 2장). 순서가 의미를 가지므로 배열로 둔다.
    //
    // uploads.owner 가 같이 들어가는 이유가 중요하다 — 뒷정리(maintenance.ts)는
    // `post_id IS NULL` 인 업로드를 24시간 뒤에 지운다. 기사 사진은 글(posts)이 아니라
    // post_id 가 영영 NULL 이고, 그대로 두면 다음 날 사진이 사라진다.
    // posts 는 FK 가 걸린 post_id 를 그대로 쓰고, 그 밖의 콘텐츠는 owner('news:9')로 잡는다.
    name: 'news_articles/phone_specs.images + uploads.owner — 기사·기종 사진',
    check: (c) => hasColumn(c, 'uploads', 'owner'),
    sql: [
      `ALTER TABLE news_articles ADD COLUMN images JSON NULL COMMENT '[{url, caption}] — 순서가 곧 노출 순서'`,
      `ALTER TABLE phone_specs   ADD COLUMN images JSON NULL COMMENT '[{url, caption}] — 순서가 곧 노출 순서'`,
      `ALTER TABLE uploads
         ADD COLUMN owner VARCHAR(40) NULL COMMENT '글이 아닌 콘텐츠가 쓰는 중이면 news:9 / spec:3',
         ADD KEY idx_uploads_owner (owner)`,
    ],
  },
  {
    // 어느 지역 시세 글을 쓸지 고르는 목록. 네이버 검색광고 API 에서 받아 쌓는다.
    // 글을 쓴 지역은 done 으로 표시해 두고, 다음 달에 다시 쓰려면 풀면 된다.
    name: 'sise_keywords — 지역 키워드 검색량',
    check: (c) => hasTable(c, 'sise_keywords'),
    sql: [
      `CREATE TABLE sise_keywords (
         id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
         keyword    VARCHAR(60)  NOT NULL COMMENT '예: 수원휴대폰성지',
         place      VARCHAR(20)  NOT NULL DEFAULT '' COMMENT '묶음 지역명. 시세표의 region 으로 쓴다',
         monthly    INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '월간검색수 (PC+모바일)',
         competition VARCHAR(10) NOT NULL DEFAULT '' COMMENT '네이버 경쟁정도',
         done       TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '이 지역 글을 썼는지',
         done_at    DATETIME     NULL,
         fetched_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
         PRIMARY KEY (id),
         UNIQUE KEY uq_sise_keywords_keyword (keyword),
         KEY idx_sise_keywords_rank (done, monthly DESC)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    ],
  },
  {
    // 제목 번역 + '삭제' 상태.
    // 삭제는 행을 지우지 않는다 — guid 가 UNIQUE 라 지우면 다음 수집 때 다시 들어온다.
    name: 'news_feed.title_ko + 삭제 상태 — 수집함 손질',
    check: (c) => hasColumn(c, 'news_feed', 'title_ko'),
    sql: [
      `ALTER TABLE news_feed
         ADD COLUMN title_ko VARCHAR(300) NULL COMMENT '한국어로 옮긴 제목. 원문 제목은 title 에 그대로 둔다'`,
      `ALTER TABLE news_feed
         MODIFY COLUMN status ENUM('수집','작성됨','숨김','삭제') NOT NULL DEFAULT '수집'`,
    ],
  },
  {
    // 안 쓸 키워드 치우기.
    // 행을 지우지 않는다 — keyword 가 UNIQUE 이고 조회할 지역(PLACES)이 고정이라,
    // 지워도 '검색량 가져오기' 를 누르면 같은 키워드가 그대로 다시 들어온다.
    name: 'sise_keywords.hidden — 안 쓸 지역 키워드 치우기',
    check: (c) => hasColumn(c, 'sise_keywords', 'hidden'),
    sql: [
      `ALTER TABLE sise_keywords
         ADD COLUMN hidden TINYINT(1) NOT NULL DEFAULT 0 COMMENT '안 쓸 키워드. 목록에서 빼지만 행은 남긴다'`,
    ],
  },
  {
    // 공지사항처럼 운영진만 쓰는 회원 글 게시판. 기본값 0 이라 기존 게시판은 그대로다.
    name: 'boards.admin_only — 관리자 전용 게시판',
    check: (c) => hasColumn(c, 'boards', 'admin_only'),
    sql: [
      `ALTER TABLE boards
         ADD COLUMN admin_only TINYINT(1) NOT NULL DEFAULT 0 COMMENT '운영진만 글쓰기' AFTER seller_only`,
    ],
  },
  {
    // 카카오 가입자는 이메일·비밀번호가 없다. UNIQUE 는 NULL 을 여러 개 허용하므로 그대로 둔다.
    name: 'users.kakao_id + phone_hash — 카카오 로그인 · 휴대폰 인증',
    check: (c) => hasColumn(c, 'users', 'kakao_id'),
    sql: [
      `ALTER TABLE users
         MODIFY email VARCHAR(255) NULL,
         MODIFY password_hash VARCHAR(255) NULL COMMENT 'scrypt: salt:hash (node:crypto)',
         ADD COLUMN kakao_id VARCHAR(32) NULL COMMENT '카카오 회원번호' AFTER password_hash,
         ADD COLUMN phone_hash CHAR(64) NULL AFTER kakao_id,
         ADD UNIQUE KEY uq_users_kakao (kakao_id),
         ADD UNIQUE KEY uq_users_phone (phone_hash)`,
    ],
  },
  {
    name: 'phone_verifications — 휴대폰 인증번호',
    check: (c) => hasTable(c, 'phone_verifications'),
    sql: [
      `CREATE TABLE phone_verifications (
         id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
         phone_hash  CHAR(64)     NOT NULL,
         code_hash   CHAR(64)     NOT NULL,
         attempts    TINYINT UNSIGNED NOT NULL DEFAULT 0,
         expires_at  DATETIME     NOT NULL,
         verified_at DATETIME     NULL,
         created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
         PRIMARY KEY (id),
         KEY idx_phone_verifications_phone (phone_hash, created_at),
         KEY idx_phone_verifications_created (created_at)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    ],
  },
  {
    // 유심 요금제 게시판 — 바깥 목록에서 받아 온 요금제를 보여준다
    name: 'boards.type plan + mvno_plans — 유심 요금제',
    check: (c) => hasTable(c, 'mvno_plans'),
    sql: [
      `ALTER TABLE boards
         MODIFY COLUMN type ENUM('list','deal','gallery','news','spec','plan') NOT NULL DEFAULT 'list'`,
      `CREATE TABLE mvno_plans (
  id              INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  source          VARCHAR(20)   NOT NULL COMMENT '받아 온 곳 (dnbn)',
  source_id       VARCHAR(80)   NOT NULL COMMENT '그쪽 요금제 id',
  carrier         VARCHAR(40)   NOT NULL COMMENT '파는 곳',
  network         VARCHAR(10)   NOT NULL DEFAULT '' COMMENT '망 (SKT/KT/LG U+)',
  tech            VARCHAR(10)   NOT NULL DEFAULT '' COMMENT 'LTE/5G',
  name            VARCHAR(120)  NOT NULL,
  tags            JSON          NULL,
  data_text       VARCHAR(40)   NOT NULL DEFAULT '' COMMENT '화면용 문장',
  data_gb         DECIMAL(7,1)  NULL COMMENT '비교용 월 데이터',
  daily_gb        DECIMAL(5,1)  NULL COMMENT '하루 추가 데이터',
  unlimited       TINYINT(1)    NOT NULL DEFAULT 0,
  after_speed     VARCHAR(60)   NOT NULL DEFAULT '',
  voice           VARCHAR(20)   NOT NULL DEFAULT '',
  sms             VARCHAR(20)   NOT NULL DEFAULT '',
  monthly_fee     INT           NOT NULL COMMENT '지금 내는 월 요금(원)',
  promo_months    INT           NULL COMMENT '할인 기간(개월)',
  fee_after_promo INT           NULL COMMENT '할인 끝난 뒤 요금(원)',
  regular_fee     INT           NULL COMMENT '정가(원)',
  benefit         VARCHAR(300)  NOT NULL DEFAULT '',
  perks           JSON          NULL,
  conditions      JSON          NULL,
  source_url      VARCHAR(300)  NOT NULL,
  active          TINYINT(1)    NOT NULL DEFAULT 1,
  first_seen_at   DATETIME      NOT NULL,
  last_seen_at    DATETIME      NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_mvno_plans_source (source, source_id),
  KEY idx_mvno_plans_active (active, monthly_fee)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    ],
  },
  {
    name: 'blog_profiles — 블로그 작업 프로필 (IP ↔ 크롬 프로필)',
    check: (c) => hasTable(c, 'blog_profiles'),
    sql: [
      `CREATE TABLE blog_profiles (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  -- 크롬 프로필 폴더 이름이자 nwork.work_profile 과 묶는 키
  name        VARCHAR(100) NOT NULL,
  -- 산 IP 하나. 프로필 하나에 IP 하나다
  proxy_host  VARCHAR(120) NOT NULL DEFAULT '',
  proxy_port  INT UNSIGNED NULL,
  proxy_user  VARCHAR(100) NOT NULL DEFAULT '',
  proxy_pass  VARCHAR(100) NOT NULL DEFAULT '',
  user_agent  VARCHAR(255) NOT NULL DEFAULT '',
  note        VARCHAR(255) NOT NULL DEFAULT '',
  active      TINYINT(1)   NOT NULL DEFAULT 1,
  last_ok_at  DATETIME     NULL COMMENT '이 프로필로 마지막에 로그인이 통한 시각',
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_blog_profiles_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    ],
  },
  {
    name: 'blog_profiles.expected_ip + vpn_location — IP 확인 뒤 작업',
    check: (c) => hasColumn(c, 'blog_profiles', 'expected_ip'),
    sql: [
      `ALTER TABLE blog_profiles
         ADD COLUMN expected_ip  VARCHAR(45)  NOT NULL DEFAULT '' COMMENT '이 프로필일 때 밖에서 보여야 할 IP',
         ADD COLUMN vpn_location VARCHAR(100) NOT NULL DEFAULT '' COMMENT 'VPN 에서 고를 위치 이름 (자동 전환용)'`,
    ],
  },
  {
    name: 'blog_profiles.current_account_id — 지금 쓸 아이디 하나',
    check: (c) => hasColumn(c, 'blog_profiles', 'current_account_id'),
    sql: [
      `ALTER TABLE blog_profiles
         ADD COLUMN current_account_id INT UNSIGNED NULL COMMENT '지금 이 프로필에서 쓸 아이디 (nwork.n_idx)'`,
    ],
  },
  {
    name: 'blog_profiles.pending_delete — 지우기 예약',
    check: (c) => hasColumn(c, 'blog_profiles', 'pending_delete'),
    sql: [
      `ALTER TABLE blog_profiles
         ADD COLUMN pending_delete TINYINT(1) NOT NULL DEFAULT 0
         COMMENT '지우기로 표시해 둔 것. 작업기가 PC 의 크롬 폴더를 지운 뒤 행을 없앤다'`,
    ],
  },
  {
    name: 'blog_profiles.skin — 블로그마다 다른 양식',
    check: (c) => hasColumn(c, 'blog_profiles', 'skin'),
    sql: [
      `ALTER TABLE blog_profiles
         ADD COLUMN skin TINYINT UNSIGNED NOT NULL DEFAULT 1
         COMMENT '작업기가 쓸 양식 번호 (py/blog_writer/skins.py). 한 번 정하면 바꾸지 않는다'`,
      // 이미 있는 프로필은 전부 1번이 된다. 그대로 두면 다 똑같아 보이므로
      // **이름 순서대로 1~10 을 돌려 준다.** 번호를 바꾸는 건 이번 한 번뿐이다
      `UPDATE blog_profiles p
         JOIN (SELECT id, ROW_NUMBER() OVER (ORDER BY name) AS seq FROM blog_profiles) r
           ON r.id = p.id
          SET p.skin = (r.seq - 1) % 10 + 1`,
    ],
  },
  {
    name: 'blog_drafts — 블로그 원고 작업 대기열',
    check: (c) => hasTable(c, 'blog_drafts'),
    sql: [`CREATE TABLE blog_drafts (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  profile_id INT UNSIGNED NOT NULL,
  sheet_id INT UNSIGNED NOT NULL,
  title VARCHAR(200) NOT NULL,
  payload JSON NOT NULL,
  status ENUM('queued', 'writing', 'entered') NOT NULL DEFAULT 'queued',
  claim_token CHAR(36) NULL,
  claimed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_blog_drafts_queue (profile_id, status, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`],
  },
  {
    // 이미 '작성 대기' 인 원고는 그대로 둔다(검수하고 넣은 것이다). 승인 시각이 비어 있으면
    // 만든 시각으로 줄을 세우므로(`repositories/blogDrafts.ts`) 순서도 바뀌지 않는다.
    name: "blog_drafts — '승인 대기' 상태와 승인 시각",
    check: (c) => hasColumn(c, 'blog_drafts', 'approved_at'),
    sql: [`ALTER TABLE blog_drafts
  MODIFY status ENUM('queued', 'writing', 'entered', 'pending') NOT NULL DEFAULT 'pending',
  ADD COLUMN approved_at DATETIME NULL AFTER status`],
  },
  {
    // 있던 프로필은 전부 '필요' 로 시작한다. 로그인이 남아 있는지는 작업 PC 만 안다 —
    // 작업기의 '로그인' 을 한 번 누르면 남아 있는 것은 바로 '완료' 가 된다
    name: 'blog_profiles.login_account_id — 로그인 상태 (필요/완료)',
    check: (c) => hasColumn(c, 'blog_profiles', 'login_account_id'),
    sql: [
      `ALTER TABLE blog_profiles
         ADD COLUMN login_account_id INT UNSIGNED NULL
         COMMENT '네이버 로그인이 남아 있는 아이디 (nwork.n_idx)' AFTER pending_delete`,
    ],
  },
  {
    // ⚠️ **시세 글 주소엔 날짜를 넣지 않는다 — 지역당 글은 하나다**(`/sise/suwon`).
    // 라우트는 `regionSlug(region)` 로 찾아 갈아끼우는데(`routes/sise.ts`), 그 전에 저장된 글은
    // `suwon-2026-11-20` 처럼 날짜가 붙어 있다. 이름이 달라 못 찾으므로 같은 지역을
    // 다시 올리면 **갈아끼우지 않고 글을 하나 더 만들어** "수원 휴대폰 성지" 하나를 두고
    // 우리 페이지끼리 경쟁하게 된다.
    name: '시세 글 주소에서 날짜 떼기 (지역당 글은 하나)',
    check: async (c) => (await datedReportSlugs(c)).length === 0,
    run: async (c) => {
      for (const row of await datedReportSlugs(c)) {
        const plain = row.slug.replace(/-\d{4}-\d{2}-\d{2}$/, '');
        // slug 가 UNIQUE 라 이미 있는 이름으로는 바꿀 수 없다. 둘 중 어느 글을 남길지는
        // 사람이 정할 일이므로 건너뛰고 알린다 — 안 고치면 다음 migrate 에서 또 뜬다.
        const [taken] = await c.query('SELECT id FROM sise_reports WHERE slug = ? AND id <> ?', [plain, row.id]);
        if (taken.length > 0) {
          console.log(`    건너뜀: ${row.slug}(#${row.id}) → ${plain} 은 #${taken[0].id} 글이 이미 쓰고 있습니다. 같은 지역 글이 둘이니 어느 쪽을 남길지 정해 #${row.id} 을 지우십시오`);
          continue;
        }
        await c.query('UPDATE sise_reports SET slug = ? WHERE id = ?', [plain, row.id]);
        console.log(`    ${row.slug} → ${plain}`);
      }
    },
  },
  {
    name: 'rank_jobs — 네이버 순위 검사 대기열과 결과',
    scope: 'rank',
    check: (c) => hasTable(c, 'rank_jobs'),
    sql: [
      `CREATE TABLE IF NOT EXISTS rank_jobs (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  url VARCHAR(2048) NOT NULL,
  keyword VARCHAR(160) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  lease_until DATETIME NULL,
  claim_token CHAR(36) NULL,
  finished_at DATETIME NULL,
  report JSON NULL,
  INDEX rank_queue (finished_at, lease_until, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
    ],
  },
  {
    name: 'rank_targets — 네이버 순위 반복 검사',
    scope: 'rank',
    check: async (conn) => (await hasTable(conn, 'rank_targets')) && (await hasColumn(conn, 'rank_jobs', 'target_id')),
    run: async (conn) => {
      const schema = await readFile(new URL('../src/db/schema.sql', import.meta.url), 'utf8');
      const sql = schema.match(/-- BEGIN rank_targets\s+([\s\S]*?)\s+-- END rank_targets/)?.[1];
      if (!sql) throw new Error('rank_targets 스키마를 찾을 수 없습니다.');
      await conn.query(sql);
      if (!await hasColumn(conn, 'rank_jobs', 'target_id')) {
        await conn.query('ALTER TABLE rank_jobs ADD COLUMN target_id INT UNSIGNED NULL, ADD INDEX rank_job_target (target_id, id)');
      }
    },
  },
  {
    name: 'rank_targets — 최신 검사 결과를 대상 행에 저장',
    scope: 'rank',
    check: async (conn) => (await hasColumn(conn, 'rank_targets', 'last_checked_at'))
      && (await hasColumn(conn, 'rank_targets', 'last_report')),
    run: async (conn) => {
      if (!await hasColumn(conn, 'rank_targets', 'last_checked_at')) {
        await conn.query('ALTER TABLE rank_targets ADD COLUMN last_checked_at DATETIME NULL');
      }
      if (!await hasColumn(conn, 'rank_targets', 'last_report')) {
        await conn.query('ALTER TABLE rank_targets ADD COLUMN last_report JSON NULL');
      }
    },
  },
  {
    name: 'rank_targets — 완료 검사 횟수',
    scope: 'rank',
    check: async (conn) => {
      if (!await hasColumn(conn, 'rank_targets', 'check_count')) return false;
      const [rows] = await conn.query(`SELECT IS_NULLABLE AS nullable FROM information_schema.columns
        WHERE table_schema=DATABASE() AND table_name='rank_targets' AND column_name='check_count'`);
      return rows[0].nullable === 'NO';
    },
    run: async (conn) => {
      if (!await hasColumn(conn, 'rank_targets', 'check_count')) {
        await conn.query('ALTER TABLE rank_targets ADD COLUMN check_count INT UNSIGNED NULL');
      }
      await conn.query(`UPDATE rank_targets t SET t.check_count=(
        SELECT COUNT(*) FROM rank_jobs j WHERE j.target_id=t.id AND j.finished_at IS NOT NULL
          AND JSON_LENGTH(JSON_EXTRACT(j.report, '$.rows'))=2
          AND JSON_UNQUOTE(JSON_EXTRACT(j.report, '$.error'))=''
          AND JSON_UNQUOTE(JSON_EXTRACT(j.report, '$.rows[0].error'))=''
          AND JSON_UNQUOTE(JSON_EXTRACT(j.report, '$.rows[1].error'))=''
      ) + CASE WHEN JSON_LENGTH(JSON_EXTRACT(t.last_report, '$.rows'))=2
          AND JSON_UNQUOTE(JSON_EXTRACT(t.last_report, '$.error'))=''
          AND JSON_UNQUOTE(JSON_EXTRACT(t.last_report, '$.rows[0].error'))=''
          AND JSON_UNQUOTE(JSON_EXTRACT(t.last_report, '$.rows[1].error'))=''
          AND NOT EXISTS (SELECT 1 FROM rank_jobs j WHERE j.target_id=t.id AND j.finished_at=t.last_checked_at)
        THEN 1 ELSE 0 END
        WHERE t.check_count IS NULL`);
      await conn.query('ALTER TABLE rank_targets MODIFY check_count INT UNSIGNED NOT NULL DEFAULT 0');
    },
  },
  {
    name: 'rank_user_agents — 순위 검사 모바일 기기 50종',
    scope: 'rank',
    check: async (conn) => {
      if (!await hasTable(conn, 'rank_user_agents')) return false;
      const [rows] = await conn.query('SELECT COUNT(*) AS count FROM rank_user_agents');
      return Number(rows[0].count) >= 50;
    },
    run: async (conn) => {
      const schema = await readFile(new URL('../src/db/schema.sql', import.meta.url), 'utf8');
      const sql = schema.match(/-- BEGIN rank_user_agents\s+([\s\S]*?)\s+-- END rank_user_agents/)?.[1];
      if (!sql) throw new Error('rank_user_agents 스키마를 찾을 수 없습니다.');
      for (const statement of sql.split(/;\s*(?=INSERT IGNORE)/)) await conn.query(statement);
    },
  },
  {
    name: 'rank_rounds / rank_tasks — 기기별 라운드 배정',
    scope: 'rank',
    check: async c => (await hasTable(c,'rank_rounds')) && (await hasTable(c,'rank_tasks'))
      && (await c.query('SELECT id FROM rank_rounds WHERE id=1'))[0].length === 1,
    run: async c => {
      const schema = await readFile(new URL('../src/db/schema.sql', import.meta.url), 'utf8');
      const sql = schema.split('-- BEGIN rank_rounds')[1]?.split('-- END rank_rounds')[0];
      if (!sql) throw new Error('rank_rounds 스키마 누락');
      for (const part of sql.split(';')) if (part.trim()) await c.query(part);
    },
  },
  {
    name: 'rank_tasks — 게시물 링크 검사 결과',
    scope: 'rank',
    check: c => hasColumn(c, 'rank_tasks', 'link_check'),
    run: async c => {
      // 새 설치에서는 앞 단계가 최신 테이블을 만들 수 있다.
      if (!await hasColumn(c, 'rank_tasks', 'link_check')) {
        await c.query('ALTER TABLE rank_tasks ADD COLUMN link_check JSON NULL');
      }
    },
  },
  {
    name: 'blog_drafts.kind / source_id — 원고 종류 (성지 시세 · 기종 · 유심)',
    // 원고 종류가 셋으로 늘었다. 기종은 phone_specs.id, 유심은 주제 번호를 자료로 쓰므로
    // 시세표 번호(sheet_id)만으로는 어디서 온 원고인지 적을 수 없다.
    // sheet_id 는 이미 쌓인 원고의 기록이라 지우지 않고 NULL 을 허용만 한다.
    check: (c) => hasColumn(c, 'blog_drafts', 'kind'),
    sql: [
      `ALTER TABLE blog_drafts
         ADD COLUMN kind VARCHAR(12) NOT NULL DEFAULT 'sise'
             COMMENT '원고 종류 (sise/spec/usim)' AFTER profile_id,
         ADD COLUMN source_id INT UNSIGNED NULL
             COMMENT '종류별 자료 번호 — sise: sise_sheets.id, spec: phone_specs.id, usim: 주제 번호' AFTER sheet_id,
         MODIFY COLUMN sheet_id INT UNSIGNED NULL`,
      // 이미 든 원고는 전부 성지 시세다 — 자료 번호를 옛 칸에서 옮겨 적는다
      `UPDATE blog_drafts SET source_id = sheet_id WHERE source_id IS NULL AND sheet_id IS NOT NULL`,
    ],
  },
  {
    name: 'rank_runner_receipts — 작업기 요청 중복 처리 방지',
    scope: 'rank',
    check: c => hasTable(c,'rank_runner_receipts'),
    run: async c => {
      const schema=await readFile(new URL('../src/db/schema.sql',import.meta.url),'utf8');
      const sql=schema.split('-- BEGIN rank_runner_receipts')[1]?.split('-- END rank_runner_receipts')[0];
      if (!sql) throw new Error('rank_runner_receipts 스키마 누락');
      await c.query(sql);
    },
  },
  {
    name: 'seller_applications.shop_id — 승인하면서 만든 매장',
    check: (c) => hasColumn(c, 'seller_applications', 'shop_id'),
    sql: [
      `ALTER TABLE seller_applications
         ADD COLUMN shop_id INT UNSIGNED NULL COMMENT '승인하면서 만든 매장 — 있으면 이미 판매자로 전환됐다'`,
    ],
  },
  {
    name: 'seller_applications.user_id — 신청한 회원',
    check: (c) => hasColumn(c, 'seller_applications', 'user_id'),
    sql: [
      `ALTER TABLE seller_applications
         ADD COLUMN user_id INT UNSIGNED NULL COMMENT '신청한 회원. NULL 이면 가입 없이 받던 때의 신청이다',
         ADD KEY idx_seller_apps_user (user_id, id),
         ADD CONSTRAINT fk_seller_apps_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL`,
    ],
  },
  {
    name: 'shops 카카오톡·사전승낙서 링크',
    check: (c) => hasColumn(c, 'shops', 'kakao_url'),
    sql: [
      `ALTER TABLE shops
         ADD COLUMN kakao_url  VARCHAR(300) NOT NULL DEFAULT '' COMMENT '매장 카카오톡 — open.kakao.com / pf.kakao.com 만',
         ADD COLUMN precon_url VARCHAR(300) NOT NULL DEFAULT '' COMMENT '사전승낙서 확인 — ictmarket.or.kr 만'`,
    ],
  },
  {
    name: 'post_questions — 질문 글의 기종·통신사·가입유형',
    check: (c) => hasTable(c, 'post_questions'),
    sql: [
      `CREATE TABLE post_questions (
         post_id   INT UNSIGNED NOT NULL,
         model     VARCHAR(60)  NOT NULL DEFAULT '' COMMENT '기종 — 자유 입력',
         carrier   ENUM('SKT','KT','LG U+','알뜰폰') NULL,
         join_type ENUM('번호이동','기기변경','신규가입') NULL,
         PRIMARY KEY (post_id),
         KEY idx_post_questions_model (model),
         CONSTRAINT fk_post_questions_post FOREIGN KEY (post_id) REFERENCES posts (id) ON DELETE CASCADE
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    ],
  },
  {
    name: "boards.write_mode 에 'qna' — 질문 글 작성 화면",
    check: async (c) => {
      const [rows] = await c.query("SHOW COLUMNS FROM boards LIKE 'write_mode'");
      return Boolean(rows[0]?.Type?.includes("'qna'"));
    },
    sql: [
      `ALTER TABLE boards
         MODIFY COLUMN write_mode ENUM('editor','photo','simple','qna') NOT NULL DEFAULT 'editor'`,
    ],
  },
  {
    name: "boards.write_mode 에 'simple' — 판매자 시세 글 작성 화면",
    // ENUM 에 값이 들어 있는지는 칸 타입을 봐야 안다 (hasColumn 으로는 모른다)
    check: async (c) => {
      const [rows] = await c.query("SHOW COLUMNS FROM boards LIKE 'write_mode'");
      return Boolean(rows[0]?.Type?.includes("'simple'"));
    },
    sql: [
      `ALTER TABLE boards
         MODIFY COLUMN write_mode ENUM('editor','photo','simple') NOT NULL DEFAULT 'editor'`,
    ],
  },
  {
    name: 'sise_sheets.ref_region — 가까운 지역에서 빌려 온 시세표',
    check: (c) => hasColumn(c, 'sise_sheets', 'ref_region'),
    sql: [
      `ALTER TABLE sise_sheets
         ADD COLUMN ref_region VARCHAR(20) NULL COMMENT '빌려 온 지역. NULL 이면 그 지역의 시세표' AFTER note`,
    ],
  },
  {
    name: 'model_price_reports — 기종 가격 리포트',
    check: (c) => hasTable(c, 'model_price_reports'),
    sql: [
      `CREATE TABLE model_price_reports (
         id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
         spec_id      INT UNSIGNED NOT NULL,
         slug         VARCHAR(120) NOT NULL,
         title        VARCHAR(200) NOT NULL,
         summary      VARCHAR(300) NOT NULL DEFAULT '',
         sections     JSON         NOT NULL COMMENT '{lead, blocks[], closing}',
         prices       JSON         NOT NULL COMMENT '글을 쓴 시점의 지역별 값. 본문 숫자와 어긋나지 않게 굳혀 둔다',
         published    TINYINT(1)   NOT NULL DEFAULT 0,
         published_at DATETIME     NULL,
         views        INT UNSIGNED NOT NULL DEFAULT 0,
         written_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '본문을 마지막으로 쓴 시각',
         created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
         updated_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
         PRIMARY KEY (id),
         UNIQUE KEY uq_model_price_spec (spec_id),
         UNIQUE KEY uq_model_price_slug (slug),
         CONSTRAINT fk_model_price_spec FOREIGN KEY (spec_id) REFERENCES phone_specs (id) ON DELETE CASCADE
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    ],
  },
  {
    name: 'visits — 방문 기록',
    check: (c) => hasTable(c, 'visits'),
    sql: [
      `CREATE TABLE visits (
         id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
         visit_key    CHAR(36)     NOT NULL COMMENT '한 번 방문의 임의 번호',
         visitor_key  CHAR(36)     NOT NULL COMMENT '하루만 쓰고 버리는 임의 번호 — 날짜를 넘겨 이어지지 않는다',
         is_returning TINYINT(1)   NOT NULL DEFAULT 0,
         source       VARCHAR(60)  NOT NULL COMMENT '네이버 검색 · 직접 방문 …',
         is_ad        TINYINT(1)   NOT NULL DEFAULT 0,
         referrer     VARCHAR(300) NULL COMMENT '앞 주소 (물음표 뒤는 버린다)',
         utm_source   VARCHAR(60)  NULL,
         utm_medium   VARCHAR(60)  NULL,
         utm_campaign VARCHAR(80)  NULL,
         device       ENUM('mobile','tablet','desktop') NOT NULL,
         is_member    TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '로그인한 채로 봤는지만 — 누구인지는 적지 않는다',
         landing_path VARCHAR(200) NOT NULL COMMENT '처음 본 쪽',
         started_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
         last_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
         PRIMARY KEY (id),
         UNIQUE KEY uq_visits_key (visit_key),
         KEY idx_visits_started (started_at),
         KEY idx_visits_last (last_at)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    ],
  },
  {
    name: 'visit_pages — 방문 기록',
    check: (c) => hasTable(c, 'visit_pages'),
    sql: [
      `CREATE TABLE visit_pages (
         id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
         visit_id   BIGINT UNSIGNED NOT NULL,
         path       VARCHAR(200) NOT NULL,
         title      VARCHAR(150) NULL,
         seconds    SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '화면을 실제로 보고 있던 시간',
         created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
         PRIMARY KEY (id),
         KEY idx_visit_pages_visit (visit_id),
         KEY idx_visit_pages_created (created_at),
         CONSTRAINT fk_visit_pages_visit FOREIGN KEY (visit_id) REFERENCES visits (id) ON DELETE CASCADE
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    ],
  },
  {
    name: 'visit_events — 방문 기록',
    check: (c) => hasTable(c, 'visit_events'),
    sql: [
      `CREATE TABLE visit_events (
         id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
         visit_id   BIGINT UNSIGNED NOT NULL,
         type       VARCHAR(20)  NOT NULL COMMENT 'signup · seller_apply · post · comment · search · shop_kakao …',
         value      VARCHAR(60)  NULL COMMENT '검색어',
         created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
         PRIMARY KEY (id),
         KEY idx_visit_events_visit (visit_id, type),
         KEY idx_visit_events_created (created_at, type),
         CONSTRAINT fk_visit_events_visit FOREIGN KEY (visit_id) REFERENCES visits (id) ON DELETE CASCADE
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    ],
  },
  {
    name: 'users.suspended_until 등 — 회원 관리 (글쓰기 제한 · 메모 · 탈퇴)',
    check: (c) => hasColumn(c, 'users', 'withdrawn_at'),
    sql: [
      `ALTER TABLE users
         ADD COLUMN suspended_until DATETIME NULL AFTER shop_id,
         ADD COLUMN suspend_reason VARCHAR(200) NULL COMMENT '막힌 회원에게 보여준다' AFTER suspended_until,
         ADD COLUMN admin_memo VARCHAR(1000) NULL COMMENT '운영진만 본다' AFTER suspend_reason,
         ADD COLUMN withdrawn_at DATETIME NULL AFTER admin_memo`,
    ],
  },
  {
    name: 'posts.deleted_by — 누가 지웠는지',
    check: (c) => hasColumn(c, 'posts', 'deleted_by'),
    sql: [
      `ALTER TABLE posts
         ADD COLUMN deleted_by INT UNSIGNED NULL COMMENT '지운 사람. 글쓴이와 다르면 운영진이 지운 것' AFTER deleted_at`,
    ],
  },
  {
    name: 'indexnow_pages — 네이버에 알린 주소',
    check: (c) => hasTable(c, 'indexnow_pages'),
    sql: [
      `CREATE TABLE indexnow_pages (
         path        VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
         stamp       VARCHAR(30)  NOT NULL DEFAULT '' COMMENT '알릴 때의 수정 시각. 모르면 빈 값',
         notified_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
         PRIMARY KEY (path)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    ],
  },
  {
    name: 'nwork_roles — 네이버 계정 용도 종류',
    check: (c) => hasTable(c, 'nwork_roles'),
    sql: [
      `CREATE TABLE nwork_roles (
         name       VARCHAR(20)  NOT NULL,
         sort_order INT UNSIGNED NOT NULL DEFAULT 0,
         PRIMARY KEY (name)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
      `INSERT INTO nwork_roles (name, sort_order) VALUES ('블로그', 1), ('밴드', 2), ('카페', 3)`,
      // 이미 쓰고 있는 이름도 목록에 넣는다
      `INSERT IGNORE INTO nwork_roles (name, sort_order)
         SELECT DISTINCT task_role, 10 FROM nwork WHERE TRIM(task_role) NOT IN ('', '미사용')`,
    ],
  },
];

/** 공개 주소 앞머리. 없으면 바꿀 것도 없다. */
function cdnBase() {
  return (process.env.IMAGE_BASE_URL ?? '').replace(/\/+$/, '');
}

/** DB 에 전체 주소로 남아 있는 이미지가 몇 건인지 */
async function countAbsoluteImageUrls(conn) {
  const base = cdnBase();
  if (!base) return 0; // CDN 설정이 없으면 해당 없음
  const like = `%${base}%`;
  const checks = [
    ['uploads', 'url'],
    ['uploads', 'thumb_url'],
    ['posts', 'thumb_url'],
    ['news_articles', 'thumb_url'],
    ['phone_specs', 'thumb_url'],
  ];
  let total = 0;
  for (const [table, column] of checks) {
    if (!(await hasTable(conn, table))) continue;
    const [rows] = await conn.query(`SELECT COUNT(*) AS n FROM \`${table}\` WHERE \`${column}\` LIKE ?`, [like]);
    total += Number(rows[0].n);
  }
  if (await hasTable(conn, 'posts')) {
    const [rows] = await conn.query('SELECT COUNT(*) AS n FROM posts WHERE CAST(content_json AS CHAR) LIKE ?', [like]);
    total += Number(rows[0].n);
  }
  return total;
}

/** 날짜가 붙은 시세 글 주소(`suwon-2026-11-20`). "지역당 하나" 이전에 저장된 것들이다. */
async function datedReportSlugs(conn) {
  if (!(await hasTable(conn, 'sise_reports'))) return [];
  // 한 지역에 날짜만 다른 글이 여러 개 쌓여 있을 수 있다. 그럴 땐 **제일 최신 글이**
  // 깨끗한 주소를 가져가야 하므로 나중에 저장된 것부터 줄을 세운다.
  const [rows] = await conn.query(
    `SELECT id, slug FROM sise_reports
       WHERE slug REGEXP '-[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       ORDER BY id DESC`,
  );
  return rows;
}

async function hasColumn(conn, table, column) {
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS n FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?`,
    [table, column],
  );
  return Number(rows[0].n) > 0;
}

async function hasTable(conn, table) {
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS n FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_name = ?`,
    [table],
  );
  return Number(rows[0].n) > 0;
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('❌ DATABASE_URL 이 없습니다. backend/.env.local 을 확인하세요.');
    process.exit(1);
  }

  const conn = await mysql.createConnection(url);
  try {
    const pending = [];
    for (const step of steps) {
      if (rankOnly && step.scope !== 'rank') continue;
      if (await step.check(conn)) console.log(`  이미 적용됨  ${step.name}`);
      else pending.push(step);
    }

    if (pending.length === 0) {
      console.log('\n✅ 적용할 변경이 없습니다.');
      return;
    }

    console.log('');
    for (const step of pending) console.log(`  적용 필요    ${step.name}`);

    if (!confirmed) {
      console.log(`\n실제로 적용하려면: node scripts/migrate.mjs --yes${rankOnly ? ' --rank-only' : ''}`);
      return;
    }

    console.log('');
    for (const step of pending) {
      // 스키마 변경은 sql 배열로, 데이터 손질은 run() 으로
      if (step.run) await step.run(conn);
      else for (const sql of step.sql) await conn.query(sql);
      console.log(`  ✔ ${step.name}`);
    }
    console.log('\n✅ 적용 완료');
  } finally {
    await conn.end();
  }
}

await main();
