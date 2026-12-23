# ProjectFlow

個人開発者・小規模チーム（2〜10 人）向けのプロジェクト管理 Web アプリケーションです。
プロジェクト単位でタスクを管理し、進捗・優先度・期限を把握できます。

> **開発状況**: Phase 1〜5 すべて完了（2026-11-01）。本番公開済みで、資料作成・デモアカウントも本番に反映済みです。
> 公開後の運用改善として、本番 DB の自動バックアップを追加しました（2026-11-04。毎日の定期実行は 2026-11-05 に初回の予定）。
> 本番 URL: https://projectflow.art-full-stack.com
> 詳細は [docs/progress.md](docs/progress.md) を参照してください。

## 主な機能

- ユーザー登録・ログイン・ログアウト・パスワード再設定（メール）・パスワード変更
- プロジェクトの作成・編集・削除、名前検索・ステータス絞り込み・並べ替え・ページネーション、進捗率表示
- ダッシュボード（プロジェクト数・未完了 / 期限切れタスク数、直近のタスク、プロジェクトごとの進捗率）
- カンバンボード（未着手 / 進行中 / 完了）：ドラッグ＆ドロップで列の移動・並べ替え（マウス・タッチ・キーボード対応）
- タスクの作成・編集・削除・詳細表示（ステータス・優先度・担当者・開始日・期限）、期限切れ・期限間近の表示
- メンバー管理（登録済みユーザーをメールアドレスで追加・削除。削除時は担当タスクを自動で未割り当てに）
- タスクへのコメント（自分のコメントのみ編集・削除可）と更新履歴（誰が・いつ・何を変更したか）
- Owner / Member の権限管理、ユーザー間のデータ分離
- ダークモード、レスポンシブ対応（スマートフォンではサイドバーをドロワー表示、カンバンは長押しでドラッグ）
- デモ: ログイン画面の「登録せずにデモを試す」で、サンプルデータ入りの一時的なアカウントを作成（1〜2 日後に自動で削除）
- アクセシビリティ: キーボードだけでカンバンを操作可能、全主要画面で WCAG 2.1 AA の自動チェック（axe-core）を実施

## 技術構成

| 分類 | 技術 |
|---|---|
| フレームワーク | Next.js 16（App Router、Server Components、Server Actions） |
| 言語 / UI | TypeScript 5.9、React 19、Tailwind CSS v4、shadcn/ui、Lucide React |
| DB / ORM | PostgreSQL 18、Prisma 7（`@prisma/adapter-pg`） |
| 認証 | Better Auth（メール＋パスワード、DB セッション。デモは anonymous プラグインの一時ユーザー） |
| バリデーション / フォーム | Zod 4、React Hook Form |
| ドラッグ＆ドロップ | dnd-kit（core / sortable） |
| テスト | Vitest（単体・統合）、Playwright（E2E） |
| CI / マイグレーション | GitHub Actions |
| 本番環境 | Vercel（デモの削除は Vercel Cron）、Neon（PostgreSQL）、MailPort / Resend（メール） |
| バックアップ | GitHub Actions、`pg_dump` / `pg_restore`、GnuPG（暗号化）、Cloudflare R2（保管） |

バージョンはすべて `package.json` で固定しています。選定理由（Auth.js から Better Auth への変更など）は [docs/design.md](docs/design.md) を参照してください。

## アーキテクチャ概要

```
ブラウザ ─▶ proxy.ts（Cookie が無ければ /login へ誘導するだけ）
        ─▶ Server Components ─▶ requireUser()（DB でセッション検証）─▶ queries.ts ─▶ Prisma ─▶ PostgreSQL
        ─▶ Server Actions    ─▶ 認証 → Zod 検証 → service.ts（認可 + トランザクション）─▶ Prisma
        ─▶ /api/auth/*（Better Auth）
```

- ビジネスロジック（権限表・進捗率・日付判定）は `src/domain/` に純粋関数として分離
- 所属していないプロジェクトへのアクセスは「存在しない」（404）として扱う
- 「各プロジェクトの Owner はちょうど 1 人」を DB トリガーでも保証
- nonce 付きの Content-Security-Policy、認証 API のレート制限（DB 保存）
- Vercel 上ではビルド時と起動時に環境変数を検証し、誤りがあればデプロイを失敗させる（本番と Preview の DB の取り違え、本番ドメインと一致しない `BETTER_AUTH_URL` など）

詳細: [設計書](docs/design.md) / [アーキテクチャ図](docs/architecture.md) / [Server Actions 一覧（API 設計資料）](docs/server-actions.md) / [ER 図](docs/er-diagram.md)

## ローカル環境での起動

### 必要なもの

- Node.js 24.x（`.nvmrc`、`package.json` の `engines`）
- Docker（PostgreSQL 用）

### 手順

```bash
# 1. 依存関係のインストール（Prisma Client も生成されます）
npm install

# 2. 環境変数（BETTER_AUTH_SECRET はランダムな文字列に変更してください）
cp .env.example .env
#   例: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"

# 3. PostgreSQL の起動（ホストのポート 5433。開発用とテスト用の 2 DB を作成）
docker compose up -d

# 4. マイグレーションとサンプルデータ
npm run db:migrate
npm run db:seed        # demo@example.com / demo-password（Owner）、member@example.com / demo-password（Member）

# 5. 開発サーバー
npm run dev            # http://localhost:3000
```

開発環境ではパスワード再設定メールは送信されず、リセット URL がサーバーのコンソールに出力されます。

### 環境変数

| 変数 | 説明 |
|---|---|
| `DATABASE_URL` | アプリの DB 接続文字列（本番は Neon の Pooled Connection） |
| `DIRECT_URL` | Prisma のマイグレーション用（Neon の Direct Connection）。ローカルでは不要 |
| `TEST_DATABASE_URL` | 統合テスト・E2E 用 DB（テスト実行時にデータが削除されます。`DATABASE_URL` と同じ値は不可） |
| `BETTER_AUTH_SECRET` | セッション署名用の秘密鍵（32 文字以上） |
| `BETTER_AUTH_URL` | アプリの URL（ローカルは `http://localhost:3000`）。本番は本番ドメインと完全に一致させる（一致しないとビルドが失敗する）。Preview では設定しない |
| `MAILPORT_API_KEY` / `MAILPORT_ENDPOINT` | パスワード再設定メールを MailPort で送信する（2 つとも設定する） |
| `RESEND_API_KEY` | MailPort が未設定のとき、または MailPort での送信に失敗したときに Resend で送信する |
| `MAIL_FROM` | 送信元（本番では必須。本番では MailPort か Resend のどちらかも必須） |
| `CRON_SECRET` | 期限切れのデモを削除する定期処理の認証（32 文字以上）。Vercel 上では未設定だとデモを開始できない。ローカルでは不要 |

本番・Preview の環境変数（`PRODUCTION_DB_ENDPOINT_ID`、`PREVIEW_MAIL_ALLOWED_RECIPIENTS` を含む）と設定手順は [docs/deployment.md](docs/deployment.md) を参照してください。

## スクリプト

| コマンド | 内容 |
|---|---|
| `npm run dev` / `build` / `start` | 開発サーバー / 本番ビルド / 本番サーバー |
| `npm run lint` / `typecheck` | ESLint / TypeScript 型チェック |
| `npm test` | 単体テスト + 統合テスト |
| `npm run test:unit` | 単体テスト（DB 不要） |
| `npm run test:coverage` | 単体 + 統合テストのカバレッジ（`coverage/index.html`） |
| `npm run test:integration` | 統合テスト（テスト用 DB にマイグレーションを適用してから実行） |
| `npm run test:e2e` | E2E テスト（本番ビルドをポート 3100 で起動して実行。初回は `npx playwright install chromium`） |
| `npm run db:migrate` / `db:deploy` / `db:seed` / `db:studio` | マイグレーション作成・適用 / 適用のみ / サンプルデータ（localhost のみ）/ Prisma Studio |

## ディレクトリ構成

```
src/
├── app/            # ルーティング（(auth): 認証画面、(app): ログイン必須画面）
├── components/     # 共通 UI（ui/ は shadcn/ui の生成物）
├── domain/         # 純粋関数のビジネスロジック + 単体テスト
├── features/       # 機能ごとの actions / service / queries / schemas / components
├── hooks/          # 共通の React フック
├── i18n/           # UI 文言・日付書式（将来の英語対応に備えて集約）
├── lib/            # DB、認証、エラー処理などの基盤
└── proxy.ts
prisma/             # スキーマ、マイグレーション、シード、CLI の接続先の決定（migration-url.ts）
scripts/            # GitHub Actions から実行するスクリプト（backup/: バックアップの取得・暗号化・保管）
tests/integration/  # 統合テスト（実 DB）
e2e/                # E2E テスト
docs/               # 設計書・アーキテクチャ図・Server Actions 一覧・ER 図・本番環境の手順・進捗報告
```

## CI

Pull Request と main への push で GitHub Actions が以下を実行します（[.github/workflows/ci.yml](.github/workflows/ci.yml)）。

1. 依存関係のインストール → ESLint → 型チェック → 単体テスト → ビルド
2. 統合テスト（PostgreSQL サービスコンテナ）
3. E2E テスト（PostgreSQL サービスコンテナ + Chromium）

本番 DB へのマイグレーションと本番デプロイは、手動実行・承認付きのワークフロー（[.github/workflows/migrate.yml](.github/workflows/migrate.yml)）で行います。手順は [docs/deployment.md](docs/deployment.md) を参照してください。

## バックアップ

本番 DB の論理バックアップを、毎日 04:00 JST（19:00 UTC）に GitHub Actions で取得します（[.github/workflows/backup.yml](.github/workflows/backup.yml)）。GitHub の定期実行は遅れることがあります。Preview と本番は手動でも実行できます。

1. 実行元のブランチ・接続先・ロールを検査（本番は `main` からのみ。接続は読み取り専用ロール `backup_reader`）
2. `pg_dump` で取得し、ジョブ内の空の PostgreSQL 18 に復元して、行数・スキーマ・マイグレーション履歴が取得元と一致することを確認
3. 公開鍵で暗号化し、Cloudflare R2 にアップロードしてサイズを確認（秘密鍵は GitHub に置きません）
4. 31 日を過ぎたものを削除（アップロードの成功後のみ。最新の 1 つは残します）

Neon の Free プランの履歴保持は 6 時間のため、それより前の状態に戻す手段はこのバックアップです。取得後のデータは復元できません。設定・復旧の手順と安全策の限界は [docs/deployment.md](docs/deployment.md) の 8 章を参照してください。
