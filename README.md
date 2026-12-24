# 찍고 (zzikko)

**알뜰폰, 휴대폰, 인터넷 생활 기반 초특가 플랫폼**

👉 **[zzikko.co.kr](https://zzikko.co.kr)**

알뜰폰·SKT 유심 요금제와 지역별 휴대폰 성지 시세, 갤럭시·아이폰 기종 비교와 통신 소식을
한곳에 모았습니다. 휴대폰을 싸게 사려고 매번 흩어진 정보를 뒤지지 않아도 되게 만드는 것이 목표입니다.

## 무엇을 볼 수 있나

| | |
| --- | --- |
| 📍 **[지역별 휴대폰 성지 시세](https://zzikko.co.kr/sise)** | 수원·부천·용인 등 지역마다 기종별 할부원금을 표로 정리합니다 |
| 📱 **[유심 요금제](https://zzikko.co.kr/board/usim)** | 알뜰폰 요금제를 통신망·데이터·가격으로 비교합니다. **할인이 끝난 뒤 요금**까지 같이 적습니다 |
| ⚖️ **[기종 비교](https://zzikko.co.kr/compare)** | 갤럭시·아이폰을 사양과 출고가로 나란히 놓고 봅니다 |
| 📰 **[IT 소식](https://zzikko.co.kr/board/news)** | 새 기종과 통신 정책 소식 |
| 🏪 **[판매자](https://zzikko.co.kr/seller)** | 시세를 올리는 매장 목록 |
| 📖 **[이용 안내](https://zzikko.co.kr/guide)** | 처음 오신 분을 위한 안내 |

### 게시판

| 대분류 | 게시판 |
| --- | --- |
| 공지 & 안내 | [공지사항](https://zzikko.co.kr/board/notice) · [가입인사](https://zzikko.co.kr/board/greeting) |
| 휴대폰 | [성지 시세표](https://zzikko.co.kr/board/deals) · [IT 소식](https://zzikko.co.kr/board/news) · [스펙 비교](https://zzikko.co.kr/board/specs) · [유심 요금제](https://zzikko.co.kr/board/usim) |
| 커뮤니티 | [질문·답변](https://zzikko.co.kr/board/qna) · [이용 후기](https://zzikko.co.kr/board/review) · [자유게시판](https://zzikko.co.kr/board/free) |
| 장터 & 생활 | [인터넷·결합](https://zzikko.co.kr/board/internet) |

시세표는 매장이 올리고, **사람이 숫자를 확인한 뒤** 공개합니다. 가격은 할부원금 기준이며
음수는 페이백입니다.

---

## 개발

| 폴더 | 스택 |
| --- | --- |
| `frontend` | Next.js 16 (App Router) · React 19 · Tailwind 4 · TypeScript |
| `backend` | Fastify 5 · TypeScript · MySQL |
| `app` | Flutter (예정) |

웹과 앱이 같은 `/api/v1` REST API 를 쓴다. 화면에 보이는 데이터는 전부 DB 에서 온다.

```sh
cd backend && npm install && npm run dev    # http://localhost:4080
cd frontend && npm install && npm run dev   # http://localhost:4050
```

`npm run typecheck`, `npm run build` 로 검증한다. 스키마를 바꿀 때는
`backend/scripts/migrate.mjs` 에 한 칸 더하고 `npm run db:migrate -- --yes`.

작업할 때 지킬 것과 각 기능의 배경은 **[CLAUDE.md](CLAUDE.md)** 에 있다.
