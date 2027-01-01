# Notepia

표, 수식, 그래프, 손글씨, 사진을 담고 여러 사람이 함께 편집하는 메모장. 메모마다 따로인 탈로릭 대화창에서 묻고, 말로 부탁하면 단추 없이 연 메모나 열지 않은 다른 메모에 넣고 고치고 지우고, 새 메모를 만들 수 있고, 탈로릭은 내가 열 수 있는 모든 메모와 그 안의 사진·파일을 찾아 읽어요.
아이폰을 뺀 안드로이드, 윈도우, 맥 설치 파일을 만들어요. 아이폰 앱은 Apple 개발자 계정이 있어야 만들 수 있어요.

## 구조
- `src/`: 화면. Tiptap 편집기 + Yjs. `sync.js` 가 실시간 편집, `ai.js` 가 탈로릭 AI(ff-ai), `library.js` 가 AI 의 메모 찾기, `apply.js` 가 AI 가 말한 대로 연 메모 고치기(사용자가 쓴 말만 보고 부탁한 것이 확인될 때만 바로 하고, 아니면 단추로 물어요), `other.js` 가 열지 않은 메모 고치기("수학 메모에 이거 추가해 줘". 화면에 없는 편집기로 똑같이 고치고 바뀐 만큼만 올려요. 어느 메모를 말했는지는 따로 확인하고, 고치기 직전 글은 이전 버전에 남겨요. 잠근 메모와 읽기만 하는 메모는 빼요), `newnote.js` 가 AI 가 쓴 글로 새 메모 만들기, `search.js` 가 목록에서 제목과 본문 찾기, `filetext.js` 가 찾기에 쓸 사진·파일 속 글자(한 번 읽어 `notepia_texts` 에 남겨요. 사진은 올릴 때와 사용자가 누를 때만 탈로릭으로 읽어요), `files.js` 와 `oldfiles.js`(hwp, doc, xls, ppt)가 첨부 파일 읽기, `popup.js` 와 `hangul.js` 가 `/` 메뉴와 `[[` 의 목록과 한글 찾기, `formula.js` 가 그래프로 그릴 식 읽기, `plot.js` 가 좌표평면 그리기, `graph.js` 가 메모 속 그래프(큰 수식 노드에 덧붙인 값이라 옛 화면에서는 수식으로 보여요), `history.js` 가 이전 버전, `notelink.js` 가 메모끼리 잇는 링크(문서에는 번호만, 제목은 보는 사람 권한으로), `offline.js` 가 메모를 기기(`device.js`)에 두고 끊긴 동안 쓴 것을 나중에 올리는 일, `clip.js` 와 `webpage.js` 가 웹페이지 담기(원문은 taloric 저장소의 `worker/knowledge/clip.js` 가 대신 받아 오고, 본문은 기기에서 골라요), `shell.js` 가 설치한 앱에서만 다른 일을 맡아요.
- `src/database.js`: 데이터베이스(표 하나를 표, 보드, 달력으로 보고 정렬하고 거르는 덩어리). `dbdata.js` 가 자료와 계산, `dbview.js` 가 화면, `dbpop.js` 가 작은 창과 끌기. 메모 문서 안에 열, 보기, 줄, 칸이 따로 저장돼서 SQL 이 필요 없고, 둘이 같은 줄의 다른 칸을 고쳐도 둘 다 남아요. AI 에게는 표 위에 `[데이터베이스: 이름]` 줄을 붙여 보여 주고, 같은 꼴로 받아요.
- `src/dbpages.js`: 데이터베이스의 줄을 연 페이지(`#/n/메모/줄`)의 본문. 같은 메모 문서 안에 `page:줄` 이라는 글로 따로 둬서 공유, 잠금, 휴지통, 오프라인이 메모를 따라가고 SQL 이 필요 없어요. 속성은 표의 값을 그대로 고쳐요(`dbview.js` 의 `RowPage`). 글을 밖으로 낼 때(찾기, AI, 이전 버전, 복사)는 `dbRow` 의 JSON 에 `page` 를 붙이니, 메모 전체를 훑는 코드는 `kidsOf` 나 `c.json()` 을 쓰세요. 지운 줄의 본문은 7일 뒤에 치워요.
- `src/htmlview.js`, `preview.html`: HTML 미리보기. HTML 코드를 붙여넣거나 `.html` 파일을 올리면 메모 안에서 바로 움직여요. 새 노드가 아니라 언어가 `html` 인 보통 코드라서 옛 화면, 내보내기, 연결된 앱에서는 코드로 보여요. 커서가 들어가면 코드, 나가면 미리보기예요. 남이 쓴 코드도 도는 곳이라 **메모 앱과 다른 주소**(`frenchfries777mc.github.io/notepia/preview.html`)의 가둔 틀(`sandbox`)에서만 그리고, 그래서 로그인, 다른 메모, 설치한 앱의 기능에 닿지 못해요. 같은 주소로 옮기지 마세요. 바깥 주소는 많이 쓰는 라이브러리와 글꼴(`preview.html` 의 `CDN`)만 바로 되고, 나머지는 보는 사람이 눌러야 열려요. 화면을 멈추게 한 코드는 다시 열 때 누르기 전에는 켜지 않아요. 인터넷이 없으면 움직이지 않는 모양만 보여요.
- `src/draw.js`: 메모 속 손글씨(펜, 형광펜, 지우개). 획 하나가 노드 하나라서 둘이 같이 그려도 둘 다 남고, SQL 이 필요 없어요. 획을 적는 꼴과 그림(내보내기, AI 에게 보여 주기)은 `drawdata.js`, 펜과 손가락 입력은 `ink.js`(PDF 필기와 같이 써요). AI 에게는 `[그림: 손글씨]` 한 줄로 보이고, 필요하면 그림으로 바꿔 읽어요.
- `src/export.js`, `src/export/`: 메모를 PDF, 워드, 마크다운, HTML, 텍스트로 내보내기. PDF 는 브라우저가 배치한 자리를 읽어 글자로 그려요. PDF 에 넣는 글꼴은 `font/`(Pretendard, JetBrains Mono, 둘 다 OFL)에 있어요.
- `src/import.js`: 가져오기. 노션(내보낸 `.zip`), 워드, 마크다운, HTML, CSV 를 새 메모로 바꿔요. 읽고 바꾸는 일은 이 기기에서만 하고 AI 는 쓰지 않아요. `importfiles.js` 가 묶음에서 글을 고르고 서로 이으며, `importpage.js` 가 마크다운과 HTML 을, `wordfile.js` 와 `wordmath.js` 가 워드와 그 수식을, `importgrid.js` 가 표를 데이터베이스로 바꿔요. 노션 데이터베이스의 줄은 그 줄의 페이지로 들어와요(이름과 속성으로 짝을 지음). 표에서 짝을 못 찾은 글과, 메모 하나에 담기에 넘치는 글만 따로 된 메모가 돼요. `unzip.js` 는 압축 풀기. 남의 HTML 은 실행되지 않는 문서로만 읽어요.
- `supabase/migrations/`: 표, 권한, 파일 저장소. **권한은 전부 DB 가 정해요.** 화면은 `notepia_*` 함수로만 읽고 써요.
- `sw.js`: 인터넷이 없어도 화면이 열리게 하는 서비스 워커. 첫 화면은 늘 서버에서 먼저 받아서 새 버전을 막지 않아요. `dist` 밖에 새 파일을 두면 여기 `EXTRA` 에도 적어 주세요.
- `src-tauri/`: 설치하는 앱의 껍데기(Tauri 2). 웹 주소를 그대로 열어서, 화면을 고치면 앱을 다시 설치하지 않아도 바뀌어요. 한 번이라도 켠 뒤에는 인터넷이 없어도 켜져요.
- `src-tauri/src/quick.rs`, `src/quick.js`, `src/quickset.js`: 빠른 메모(윈도우와 맥 앱만). 단축키(윈도우 Alt+Shift+N, 맥 ⌃⌥N)를 누르면 `?quick` 으로 연 작은 창이 떠요. 단축키, 트레이, 창은 앱이 맡고, 켜 두면 큰 창을 닫아도 앱은 트레이에 남아요. 메모는 첫 글자를 쓸 때 기기에 만들어서 올려요. `src/start.js` 가 두 화면 가운데 하나를 켜요. **`src-tauri/` 를 고친 것은 앱을 다시 설치해야 바뀌어요.** 예전 앱에서는 설정 줄이 보이지 않아요.
- `dist/`: 빌드 결과. 웹 주소로도 열 수 있게 커밋해요. `src/` 를 고치면 `node build.mjs` 를 다시 돌려 주세요.
- `src/lock.js`: 메모 잠금. 비밀번호나 지문·얼굴(패스키의 PRF)로 열기 전에는 **DB 가** 본문, 이전 버전, 파일, AI 대화를 주지 않아요. 새 함수를 만들 때 권한을 `notepia_role` 이나 `notepia_need` 로 확인하면 잠금도 같이 지켜져요. 목록의 `locked` 는 찾기, AI, 기기 저장이 그 메모를 건너뛰는 데 써요. 잠근 메모는 기기에 두지 않아서 인터넷이 있어야 열려요. 암호화는 아니라서 DB 관리자는 볼 수 있어요.
- `src/calc.js`: 표의 합계와 평균. 문서에는 `=합계`, `=평균(왼쪽)` 같은 글자만 있고 답은 화면, 내보내기, AI 에 줄 글에서 그때그때 셈해요. `=합계` 는 위쪽 열, `(왼쪽)` 을 붙이면 왼쪽 줄이고, 제목 칸과 같은 방향의 다른 합계는 빼요.
- `src/record.js`, `src/sound.js`: 녹음과 재생. 녹음은 새 노드가 아니라 첨부 파일에 길이(`secs`)를 붙인 것이라 옛 화면에서는 파일로 보여요. 5초마다 기기(`rec/`, `recd/`)에 적어서 도중에 꺼지거나 끊겨도 남고, 그 메모를 열면 시작한 자리에 넣어요. 말소리에 맞춰 한 시간에 11MB 쯤이고, 9MB 를 넘으면 다음 파일로 이어요. 설치한 앱의 마이크 권한은 맥은 `src-tauri/Info.plist`, `Entitlements.plist`, `infoplist/`(언어별 안내 글), 안드로이드는 `apps.yml` 에 있어요.
- `src/present.js`, `src/hear.js`, `src/follow.js`: 발표. 켜면 마이크로 듣고, 소리 내어 읽은 글자가 이 화면에서만 초록색이 돼요(편집기의 장식이라 메모, 이전 버전, 함께 보는 사람에게는 남지 않아요). 컴퓨터 브라우저에서는 브라우저의 음성 인식을, 설치한 앱과 휴대폰에서는 taloric 저장소의 `worker/knowledge/listen.js`(Workers AI Whisper)를 써요. 웹뷰에는 음성 인식이 없거나 막혀 있고 아이폰 것은 답이 없을 때가 있어서예요. 마이크 권한은 녹음과 같아요. 들은 말은 `follow.js` 가 글에서 가장 비슷한 구간을 찾아 맞추므로, 잘못 듣거나 애드리브를 하거나 건너뛰어도 따라가요. 메모 글을 음성 인식의 힌트로 보내지 않아요: 읽지 않은 글을 읽었다고 답해요.
- `src/cells.js`: 칸 주소로 쓴 식(`=B2*C2`, `=합계(B2:B4)*10%`)을 읽고 주소를 바꾸는 일. 셈은 `calc.js` 가 해요. 열은 A부터, 행은 맨 윗줄이 1이에요. 줄이나 열을 넣고 지우면 바꾼 사람의 화면이 식 속의 주소를 고쳐 저장하고, 마크다운으로 읽을 때는 `*` 와 `$` 가 꾸밈으로 읽히지 않게 `shield` 로 지켜요(`server/` 도 같아요).
- `src/shelf.js`: 왼쪽 목록의 폴더와 즐겨찾기. 사람마다 따로예요.
- `src/comments.js`: 댓글. 글을 고르면 나오는 `댓글` 단추로 남기고, 답글과 해결이 있어요. 문서가 아니라 `notepia_comments` 에 따로 둬서 열람으로 초대받은 사람도 남길 수 있고, 내보내기, 이전 버전, AI 에는 들어가지 않아요. 자리는 Yjs 상대 위치예요. 문단을 나누거나 되돌리면 글이 새로 만들어져서, 고친 화면이 새 자리를 `notepia_comment_move` 로 적어요. 링크로 읽기만 하는 사람에게는 보이지 않아요. SQL 을 실행하기 전에는 단추가 나오지 않아요.
- `src/pdfview.js`: 메모에 올린 PDF 를 앱 안에서 열고 그 위에 형광펜과 펜으로 쓰는 화면. `pdfmarks.js` 가 필기의 자료, `ink.js` 가 펜·손가락·마우스 획 받기, `export/pdfmark.js` 가 필기를 넣은 PDF 만들기. 필기는 메모의 Yjs 문서 안 `pdf` 표에 획마다 따로 있어서 SQL 이 필요 없고, 올린 PDF 파일은 그대로예요. 편집기의 글이 아니라서 이전 버전으로 되돌려도 필기는 지금 것이 남아요.
- `src/trash.js`: 휴지통(`#/trash`). 왼쪽 목록에는 두지 않고 메모 위쪽의 지우기 단추와 첫 화면에서 열어요. 저절로 비우지 않아요.
- `src/map.js`: 메모 지도(`#/map`). `[[` 로 이은 메모를 점과 선으로 그려요. 링크는 찾기가 읽어 둔 본문에서 얻어서 SQL 이 필요 없고, 이어지지 않은 메모와 휴지통의 메모는 나오지 않아요. 잠근 메모는 본문을 읽지 않아서, 다른 메모가 가리킬 때만 제목으로 나와요.
- `src/connect.js`: 커넥터. 다른 앱이 내 메모를 읽고 고치게 연결하는 곳(앱 만들기, 허용 화면, 인증 신청과 ✓). `connect.html` 은 앱이 보낸 허용 요청을 받는 주소, `developers.html` 은 개발 설명서예요.
- `server/`: 연결된 앱이 부르는 메모 API. 메모와 마크다운을 서로 바꿔요. `node server/build.mjs ../taloric/worker/knowledge/notepia.js` 로 묶어서 taloric 저장소에 넣으면 Worker 와 같이 올라가요. 편집기에 새 블록을 더해도 앱에는 `[Block](notepia:block/…)` 한 줄로 보여서 지워지지 않아요. 데이터베이스는 MCP 의 읽기에서만 내용을 끝에 따로 보여 줘요. 글로 보여 주려면 `server/note.js` 에도 더해 주세요.
- `mcp.html`(AI 앱 연결 방법), `privacy.html`(개인정보 안내), `developers.html`(개발 설명서)은 `pages/` 에서 만들어요. 앞의 둘은 Claude 디렉터리에 내는 주소라 바꾸지 않아요. 틀은 `pages/*.html`, 글은 `pages/<언어>.json` 이고, `[[허용]]` 처럼 적은 말은 앱에 보이는 그 언어의 버튼 이름으로 바뀌어요. 저장하거나 보내는 정보가 바뀌면 `privacy.html` 의 글도 고쳐요.
- `server/mcp.js`: AI 앱(Claude, ChatGPT 등)이 메모를 찾고 읽고 쓰고 지우는 MCP. 지우기는 휴지통으로 옮기기만 하고, 스스로 등록한 AI 앱만 되고 메모 API 에는 없어요. 주소는 `https://notepia.frenchfries777.com/mcp` 이고, 같은 파일로 묶여 올라가요. Cloudflare 의 Workers 경로 두 개(`notepia.frenchfries777.com/mcp`, `notepia.frenchfries777.com/.well-known/oauth-protected-resource*`)가 이 주소를 `taloric-knowledge` 로 보내요. 로그인과 등록은 API 주소가 그대로 맡아요. SQL 은 `notepia_apps` 다음에 `notepia_mcp` 를 실행해요.

## 언어
한국어, 영어, 일본어, 스페인어, 프랑스어, 독일어, 포르투갈어, 이탈리아어, 러시아어, 아랍어, 네덜란드어, 폴란드어, 스웨덴어. 기기 언어를 따르고, 없는 언어면 영어예요. 왼쪽 아래에서 바꿀 수 있어요.
- **새 글을 더하면 모든 언어에 번역을 넣어요.** 코드에는 한국어로 적고 `tr('한국어')` 로 감싸고, `src/lang/<언어>.json` 에 번역을 넣어요. 하나라도 빠지면 `node test/lang.mjs` 가 실패해요. 규칙은 `src/i18n.js` 맨 위에 있어요.
- 언어를 더하려면 `src/lang/` 과 `pages/` 에 파일을 넣고, `src/i18n.js` 의 `LANGS`, `lang.js` 의 `ALL`, `developers.css` 의 목록에 적어요.
- `lang.js` 가 화면을 그리기 전에 언어를 정하고 그 언어의 번역 파일만 불러와요. 설명 페이지는 `?lang=en` 으로 언어를 정해 링크할 수 있어요.
- 아랍어는 오른쪽에서 왼쪽으로 써요. CSS 에는 `left`, `right` 대신 `inline-start`, `inline-end` 를 써요.
- AI 와 주고받는 글의 표시(`[사진: 이름]`)는 어느 언어에서나 한국어예요. 화면에 보일 때만 바꿔요.

## 개발
```
npm ci
npm run build        # dist/
npm test             # Postgres 와 Playwright 가 필요해요. 운영 DB 는 쓰지 않아요
npm run tauri dev
```

## 설치 파일
로그인 없이 받을 수 있고, 새로 만들어도 주소가 바뀌지 않아요.
- 안드로이드: https://github.com/frenchfries777mc/notepia/releases/latest/download/Notepia-android.apk
- 윈도우: https://github.com/frenchfries777mc/notepia/releases/latest/download/Notepia-windows.exe
- 맥: https://github.com/frenchfries777mc/notepia/releases/latest/download/Notepia-mac.dmg

GitHub Actions 의 `apps` 가 만들어요. main 에서 만든 것만 위 주소에 올라가고, 작업 브랜치에서 만든 것은 실행 화면 아래 Artifacts 에 남아요.
안드로이드 서명 열쇠는 저장소 비밀값 `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD` 에 둬요(열쇠 이름은 `notepia`). 없으면 안드로이드는 빼고 올려요. **열쇠를 잃어버리거나 바꾸면 이미 설치한 사람이 새 버전으로 덮어 설치할 수 없으니** 따로 보관하고, 저장소에는 절대 넣지 마세요.

## 운영 준비
1. `supabase/migrations/` 의 SQL 을 Supabase 에 적용
2. Supabase > Authentication > URL Configuration 의 Redirect URLs 에 `notepia://login` 과 `https://notepia.frenchfries777.com/` 추가
3. 이 저장소의 GitHub Pages 를 켜고 **Custom domain 은 비워 두기**. `notepia.frenchfries777.com` 은 Cloudflare Worker `ff-domain` 이 `frenchfries777mc.github.io/notepia` 를 가져와 보여 줘요. Custom domain 이나 `CNAME` 파일이 있으면 GitHub 이 다시 이 주소로 넘겨서 끝없이 돌아요.
