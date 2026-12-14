<p align="center"><img src="design/icon.svg" width="128" alt="Floating Image Viewer for GitHub 아이콘"></p>

# Floating Image Viewer for GitHub

<p align="center">
  <a href="https://chromewebstore.google.com/detail/moigncbnjljcfokcngkjdaldfcopckio">
    <img src="https://img.shields.io/badge/Chrome%20Web%20Store-설치하기-7c4fd6?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Chrome 웹 스토어에서 설치하기">
  </a>
</p>

[English](README.md) | **한국어**

Pull request, 이슈, 코멘트의 이미지를 클릭하면 확대/축소 가능한 플로팅 뷰어로 보여주는 비공식
Chrome(Manifest V3) 확장 프로그램입니다. 비슷한 확장 프로그램과 달리, 직접 활성화한 **사내
GitHub(GitHub Enterprise) 도메인**에서도 동작합니다. GitHub, Inc.와 제휴하지 않은 비공식 프로젝트입니다.

## 스크린샷

![플로팅 뷰어 동작 화면](store/screenshot-1-viewer.png)
![사내 GitHub Enterprise 지원](store/screenshot-2-enterprise.png)
![옵션 및 개인정보 보호](store/screenshot-3-options.png)

## 기능
- 이미지를 클릭하면 뷰어가 열립니다. `←`/`→` 이동, `Esc` 닫기, 마우스 휠 또는 `+`/`-` 확대·축소,
  드래그로 이동, 더블클릭으로 2배 토글, `0`으로 초기화. Cmd/Ctrl/Shift/Alt 클릭은 기본 동작을 유지합니다.
- 이미지에 원래 있는 대체 텍스트(alt)를 이미지 아래, 번호 위에 설명으로 보여 줍니다. 긴 설명은 두 줄까지만
  보이고 **더 보기**/**접기**로 펼칩니다(펼친 설명은 창 높이의 약 3분의 1까지 쓰고 스크롤됩니다).
  대체 텍스트가 없는 이미지는 설명을 표시하지 않습니다.
- 링크가 걸린 이미지(외부 링크·배지·GitHub 원본 이미지 링크 등)는 마우스를 올렸을 때와 뷰어 상단에
  `↗` 버튼이 표시되어, 플로팅 뷰어 경험을 유지하면서도 원클릭으로 원래 링크를 열 수 있습니다.
- `github.com`은 설치만 하면 바로 동작합니다.
- 다른 GitHub 호스트는 필요할 때 켭니다. 해당 페이지에서 툴바 아이콘을 우클릭 →
  **이 도메인에서 사용**(영어 UI: *Enable on this domain*). 그 호스트에 대한 권한만 요청하며
  (`optional_host_permissions`), 활성 목록은 Chrome의 권한 목록이 기준입니다.
  **이 도메인에서 사용 안 함**(*Disable on this domain*)으로 해제합니다.
- 옵션 페이지와 툴바 메뉴는 Chrome UI 언어가 한국어면 한국어로, 그 밖의 언어에서는 영어로 표시됩니다.
- 뷰어가 활성인 페이지에서는 툴바 아이콘이 컬러, 그 외에는 회색으로 보입니다.
- 툴바 아이콘을 좌클릭하면 **옵션**에서 정한 주소를 엽니다(기본값: 이 프로젝트 페이지).
  `www.example.com`처럼 스킴 없이 입력해도 되며, `http(s)`만 허용합니다.
- 이미지를 `<img>`로 표시하므로 이미지 도메인이 따로 있어도 추가 권한이 필요 없습니다.

## 설치 / 개발
[Chrome 웹 스토어](https://chromewebstore.google.com/detail/moigncbnjljcfokcngkjdaldfcopckio)에서
설치하거나, 빌드 없이 로컬로 로드할 수 있습니다. `chrome://extensions`에서 개발자 모드를 켜고
**압축해제된 확장 프로그램을 로드**로 이 폴더를 선택하세요.

테스트(개발용, 패키지에 포함되지 않음): `npm install`, `npx playwright install chromium` 후 `npm test`.
이 폴더를 압축해제된 확장 프로그램으로 Playwright Chromium의 임시 프로필에 로드하고, `github.com` 대신
로컬 fixture를 응답하며 네트워크에 접속하지 않습니다.

## 배포
원본 아트워크는 `design/*.svg`, PNG는 `icons/`, 스토어용 이미지는 `store/`에 있습니다.
`manifest.json`, `_locales/`, `src/`, `icons/`를 zip으로 묶어 Chrome 웹 스토어에 올립니다.
개인정보처리방침은 [PRIVACY.md](PRIVACY.md)를 사용합니다.

### 릴리스 체크리스트
`Release & Publish to Chrome Web Store` 워크플로는 `v*` 태그를 푸시하면 실행됩니다.
1. `manifest.json`의 `version`을 올립니다.
2. 사용자를 위한 `release-notes/vX.Y.Z.md`를 작성합니다. 바뀐 점, 새 권한이 필요한지,
   비교 링크(`https://github.com/plaonn/floating-image-viewer-for-github/compare/vPREV...vX.Y.Z`)를
   적습니다. 이 파일이 GitHub 릴리스 본문이 됩니다. 파일이 없거나, 비었거나, `TODO`가 있거나,
   링크만 있으면 아무것도 게시하기 전에 워크플로가 실패합니다.
3. 둘 다 커밋해 푸시한 뒤 `vX.Y.Z` 태그를 만들어 푸시합니다.
4. 다시 실행하면 본문이 파일과 같거나, 비었거나, 비교 링크만 있을 때는 안전하게 갱신합니다.
   GitHub에서 본문을 직접 고쳤다면 덮어쓰지 않고 중단합니다. 실제 본문을 노트 파일에 옮겨
   커밋한 뒤 다시 실행하세요.
5. 스토어 단계는 게시된 릴리스에 읽을 수 있는 노트와 zip이 있을 때만 실행됩니다.
   수동 실행의 `skip_github_release`는 스토어 전용 재시도로, GitHub에는 아무것도 바꾸지 않고
   역시 게시된 릴리스를 요구합니다.

## 라이선스
[MIT](LICENSE)
