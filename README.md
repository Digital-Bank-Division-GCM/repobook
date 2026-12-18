# Repobook

Git repo-ийн markdown баримтыг нэвтрэлттэй сайт болгож, текстэн дээр comment, хэлэлцүүлэг үлдээх боломжтой болгоно. Агуулгын repo-д push хийхэд сайт шинэчлэгдэнэ.

## Хэрхэн ажилладаг

| Хэсэг | Юу хийдэг |
|---|---|
| `spaces.json` | Space-уудын жагсаалт: `id` (хаяг `/<id>/`), `title`, `description`, `repo`, `ref`, `exclude` (цэсэнд оруулахгүй файлууд). |
| `fetch-spaces.mjs` | CI-д space бүрийн repo-г `content/<id>`-д татна. Татаж чадаагүй space-ийг алгасаад бусдыг нь гаргана. |
| `build.mjs` | Space бүрийг `/<id>/...` болгож HTML болгоно. Цэс нь repo-ийн `SUMMARY.md`-ээр, байхгүй бол хавтасны бүтэц, файлын эхний `#` гарчгаар автоматаар үүснэ. Эх `.md`, хайлтын индекс нь `/<id>/src-md/`, `/<id>/search.json` — space-ийг Access-ийн path-аар тусад нь хааж болно. `/` нь space-уудын нүүр. |
| `assets/app.js` | Текстийг тэмдэглээд «Comment». Thread, хариулт, «Шийдсэн». Comment тухайн хуудас, тэмдэглэсэн текст (өмнөх, дараах текстийн хамт) дээр уягдана. Текст өөрчлөгдвөл «Тэмдэглэсэн текст өөрчлөгдсөн» гэж харуулна. |
| `assets/cr.js` | Change request. «Засах» дарахад хуудас засварлах горимд орж, блок бүрийг Markdown-оор засна, устгана. Өөрчлөлт Draft change request болж автоматаар хадгалагдана. Draft → In review → Merged / Archived. Review хийх хүн өөрчлөгдсөн блокийг өмнөх хувилбартай нь харьцуулж, хэлэлцүүлэг бичнэ. |
| `functions/api/*` | Comment, change request-ийн API (Cloudflare Pages Functions). |
| `migrations/` | Comment, change request-ийн хүснэгт (Cloudflare D1). |

### Change request ба Git

Repobook агуулгын repo руу юу ч бичдэггүй. «Merge» дарахад шинэ `.md` файл татагдаж, change request «Merged» болно. Тэр файлыг агуулгын repo-д хуулж commit хийнэ (GitLab нь үндсэн repo, GitHub нь толь тул хоёулаа зөрөхгүй).

Блок нь Markdown-ийн дээд түвшний нэгж: догол мөр, гарчиг, хүснэгт, код, жагсаалт бүхэлдээ. Change request үүссэнээс хойш эх файл өөрчлөгдвөл тухайн үеийн хувилбараар харуулж, анхааруулга гаргана.

`EDITORS` (`wrangler.toml` эсвэл Pages-ийн Environment variables) нь «Merge» дарах эрхтэй имэйлүүд, таслалаар тусгаарлана. Хоосон бол нэвтэрсэн бүх хүн merge хийж чадна.
| Cloudflare Access | Зөвшөөрсөн имэйлээр нэг удаагийн кодоор нэвтэрнэ. API нь Access-ийн JWT-г шалгаж, comment бичсэн хүнийг имэйлээр бүртгэнэ. |

### API

| Method | Зам | Тайлбар |
|---|---|---|
| GET | `/api/me` | Нэвтэрсэн хэрэглэгчийн имэйл, merge хийх эрх (`editor`) |
| GET | `/api/threads?page=<file>&status=open\|resolved` | Thread-ууд comment-уудтайгаа. `page`-гүй бол бүгд |
| POST | `/api/threads` | `{page, quote, prefix, suffix, body}` |
| POST | `/api/threads/{id}/comments` | `{body}` |
| PATCH | `/api/threads/{id}` | `{status: "resolved" \| "open"}` |
| GET | `/api/crs?status=draft,in_review&mine=1&page=<file>` | Change request-ийн жагсаалт |
| POST | `/api/crs` | `{page, title, description, edits}`. Эх файлыг сервер өөрөө `/src-md/`-ээс уншина |
| GET | `/api/crs/{id}` | Нэг change request: эх файл, `edits` (блокийн дугаар → шинэ Markdown), хэлэлцүүлэг |
| PATCH | `/api/crs/{id}` | `{title, description, edits}` (зөвхөн үүсгэсэн хүн) эсвэл `{status}` |
| POST | `/api/crs/{id}/comments` | `{body}` |

`page` нь `<space id>/<repo дахь файлын зам>`, жишээ нь `iam/docs/01-product/requirements.md`.

## Шинэ space нэмэх

- `spaces.json`-ийн `discover` жагсаалтад байгаа эзэмшигчийн (одоо `Digital-Bank-Division-GCM`, байгууллага `Grapecity-Mongolia-LLC`) repo: юу ч хийхгүй. Үндсэн хавтсандаа `SUMMARY.md` эсвэл `docs/`-тэй бол дараагийн deploy-д автоматаар нэмэгдэнэ. Тухайн эзэмшигчийн token нь All repositories, Contents: Read-only байна. Хүн нэмэх: байгууллага руу урина (Member privileges-д private repo үүсгэх эрхтэй), имэйлийг Access-ийн policy-д нэмнэ.
- Өөр эзэмшигчийн (жишээ нь байгууллага `Grapecity-Mongolia-LLC`) repo: `spaces.json`-ийн `spaces`-д `owner`, `repo` бүхий мөр нэмнэ. Тэр эзэмшигчийн token-ийг `tokens`-д заасан secret-д (`CONTENT_TOKEN_ORG`) хадгална — Resource owner нь тухайн байгууллага, repo-г сонгосон, Contents: Read-only. Шинэ secret нэр нэмбэл `.github/workflows/deploy.yml`-д мөн дамжуулна.
- Space анхдагчаар нэвтрэлттэй. Нийтэд нээх бол `"public": true`.
- Deploy-ийн `fetch-spaces.mjs` алхам татаж чадаагүй repo-гийн шалтгааныг (git алдаа, API статус) анхааруулгаар бичнэ.

## ERD зураг (`erd`)

Space-д `erd` тохиргоо байвал build нь markdown-ийн хүснэгтээс ERD-ийн SVG-г `erd.mjs`-ээр үүсгэж, repo-д байгаа SVG-г `dist`-д дарж бичнэ. Хүснэгт, багана, түлхүүр өөрчлөгдөхөд зураг script ажиллуулахгүйгээр шинэчлэгдэнэ.

```json
"erd": { "dir": "docs/04-architecture/data-model", "sources": ["entities.md", "tenant.md"], "layout": "erd-layout.json" }
```

- `sources`: `| Entity |` эсвэл `| Хүснэгт |` гэж эхэлсэн хүснэгттэй markdown. Түлхүүр: `PK`, `FK <багана> → <хүснэгт>`, `IAM <багана> → <хүснэгт> (зам)` (тасархай шугам). Модуль нь `## N. … (<нэр> модуль)` гарчгаас.
- `layout`: агуулгын repo дахь JSON өгөгдөл. Зураг бүрийн `file`, `source`, `module`, `title`, `gaps`, `columns` (багана бүрт `хүснэгт: y`), мөн `categories`, `cardinality`, legend-ийн `labels`. Байрлалгүй шинэ хүснэгт зургийн доод мөрөнд автоматаар орно.
- Алдаа гарвал `::warning::` бичээд repo дахь SVG үлдэнэ, build унахгүй.
- Repo дахь SVG-г локалд шинэчлэх: `node erd.mjs <агуулгын repo-ийн хавтас>` (`--dir`, `--layout` заавал биш).

## Локалд ажиллуулах

Node 22 хэрэгтэй.

```
npm install
SPACE_DIRS="iam=../iam;compag=../compag-v2-project-doc" node build.mjs
npm run db:local
npm run dev
```

`SPACE_DIRS` өгөөгүй бол `content/<id>`-ээс уншина (`node fetch-spaces.mjs` татна). `.dev.vars`-д `ACCESS_TEAM_DOMAIN=""`, `ACCESS_AUD=""` тавьж локалд Access-ийг унтраана.

http://localhost:8788 — локалд нэвтрэлтгүй, хэрэглэгч `dev@local` (эсвэл `X-Dev-User` header).

## Cloudflare-д байршуулах (нэг удаа)

1. Cloudflare бүртгэл (багийн нийтлэг имэйлээр), гишүүдээ нэмнэ.
2. D1 сан: `npx wrangler d1 create repobook` → гарсан `database_id`-г `wrangler.toml`-д тавина.
3. Pages project: `npx wrangler pages project create repobook --production-branch main`.
4. Zero Trust → Access → Applications → **Self-hosted**:
   - Domain: `repobook.pages.dev` (мөн `*.repobook.pages.dev`)
   - Policy: Allow → зөвшөөрөх имэйлүүд (эсвэл домэйн)
   - Login method: One-time PIN
   - **Application Audience (AUD) tag**-ийг `wrangler.toml`-ийн `ACCESS_AUD`-д, team domain-ийг (`<team>.cloudflareaccess.com`) `ACCESS_TEAM_DOMAIN`-д тавина. Эдгээр хоосон бол production-д API бүх хүсэлтийг 401-ээр татгалзана.
5. GitHub repo-ийн Settings → Secrets and variables → Actions:
   - Secret `CLOUDFLARE_API_TOKEN` (Pages: Edit, D1: Edit эрхтэй API token)
   - Secret `CLOUDFLARE_ACCOUNT_ID`
   - Secret `CONTENT_TOKEN` — `spaces.json` дахь repo-уудыг унших эрхтэй fine-grained token
   - Variable `SITE_TITLE` (заавал биш)
6. Actions → deploy → Run workflow.

## Синк

`deploy` workflow нь repobook-д push хийхэд, гараар, 6 цаг тутамд, мөн `content-updated` repository_dispatch ирэхэд ажиллана. Агуулгын repo-д push хийхэд шууд шинэчлэхийн тулд тэр repo-д дараах workflow нэмнэ (`REPOBOOK_TOKEN` — repobook-д Contents: write эрхтэй token):

```yaml
name: notify-repobook
on:
  push:
    branches: [master]
jobs:
  notify:
    runs-on: ubuntu-latest
    steps:
      - run: >
          curl -sf -X POST
          -H "Authorization: Bearer ${{ secrets.REPOBOOK_TOKEN }}"
          -H "Accept: application/vnd.github+json"
          https://api.github.com/repos/Digital-Bank-Division-GCM/repobook/dispatches
          -d '{"event_type":"content-updated"}'
```

## Comment-ийг унших (засварлагчид)

```
npx wrangler d1 execute repobook --remote --command "SELECT t.page, t.quote, t.status, c.author, c.body, c.created_at FROM threads t JOIN comments c ON c.thread_id = t.id ORDER BY c.created_at"
```
