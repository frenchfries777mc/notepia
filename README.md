# Notepia

표, 수식, 사진을 담고 여러 사람이 함께 편집하는 메모장. 탈로릭 AI로 고른 글에 물어보고, 요약·분석·다듬기와 사진 글자 읽기를 할 수 있어요.
아이폰을 뺀 안드로이드, 윈도우, 맥 설치 파일을 만들어요. 아이폰 앱은 Apple 개발자 계정이 있어야 만들 수 있어요.

## 구조
- `src/`: 화면. Tiptap 편집기 + Yjs. `sync.js` 가 실시간 편집, `ai.js` 가 탈로릭 AI(ff-ai), `shell.js` 가 설치한 앱에서만 다른 일을 맡아요.
- `supabase/migrations/`: 표, 권한, 파일 저장소. **권한은 전부 DB 가 정해요.** 화면은 `notepia_*` 함수로만 읽고 써요.
- `src-tauri/`: 설치하는 앱의 껍데기(Tauri 2). 웹 주소를 그대로 열어서, 화면을 고치면 앱을 다시 설치하지 않아도 바뀌어요. 대신 인터넷이 있어야 켜져요.
- `dist/`: 빌드 결과. 웹 주소로도 열 수 있게 커밋해요. `src/` 를 고치면 `node build.mjs` 를 다시 돌려 주세요.

## 개발
```
npm ci
npm run build        # dist/
npm test             # Postgres 와 Playwright 가 필요해요. 운영 DB 는 쓰지 않아요
npm run tauri dev
```

## 설치 파일
작업 브랜치나 main 에 올리면 GitHub Actions 의 `apps` 가 만들고, 실행 화면 아래 Artifacts 에 올려요.
안드로이드를 새 버전으로 덮어 설치하려면 저장소 비밀값 `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD` 가 필요해요(열쇠 이름은 `notepia`). 없으면 매번 임시 열쇠로 서명해요.

## 운영 준비
1. `supabase/migrations/` 의 SQL 을 Supabase 에 적용
2. Supabase > Authentication > URL Configuration 의 Redirect URLs 에 `notepia://login` 과 `https://notepia.frenchfries777.com/` 추가
3. 이 저장소의 GitHub Pages 를 켜고 **Custom domain 은 비워 두기**. `notepia.frenchfries777.com` 은 Cloudflare Worker `ff-domain` 이 `frenchfries777mc.github.io/notepia` 를 가져와 보여 줘요. Custom domain 이나 `CNAME` 파일이 있으면 GitHub 이 다시 이 주소로 넘겨서 끝없이 돌아요.
