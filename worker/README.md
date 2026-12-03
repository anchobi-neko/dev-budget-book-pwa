# 余白 API（Cloudflare Worker + D1）

PWAの家計データの写しをD1に置き、Claude（Claude Duet・claude.ai）からMCPで読めるようにするWorkerです。

- **正本は端末のIndexedDB**。PWAは変更のたびに全データを `PUT /api/snapshot` で送り、Workerは差分だけをD1に書き込みます
- **Claudeは読み取り専用**。`/mcp` に4つのツールがあります（`get_overview` / `get_month_summary` / `list_expenses` / `get_monthly_trend`）
- 端末のデータが消えたときは、PWAの「クラウドから復元」で `GET /api/snapshot` から戻せます
- 支出0件の端末からの上書きは拒否します（Safariのストレージ消去でクラウドの写しまで消えないように）

| パス | 認証 | 用途 |
|---|---|---|
| `POST /mcp` | `X-API-Key: <MCP_TOKEN>`（または `Authorization: Bearer`） | Claude用MCP（Streamable HTTP、ステートレス） |
| `PUT /api/snapshot` | `Authorization: Bearer <SYNC_TOKEN>` | PWAからの同期 |
| `GET /api/snapshot` | 同上 | クラウドから復元 |

キーは2本に分けています。Claudeに渡す `MCP_TOKEN` では読み取りしかできません。

## 初回デプロイ

```bash
cd worker
npm install
npx wrangler login                       # ブラウザでCloudflareにログイン
npx wrangler d1 create yohaku-budget     # 表示された database_id を wrangler.jsonc に貼る
npm run db:migrate:remote

# キーを2本作って登録（値は控えておく）
openssl rand -hex 32 | tee /dev/stderr | npx wrangler secret put SYNC_TOKEN
openssl rand -hex 32 | tee /dev/stderr | npx wrangler secret put MCP_TOKEN

npm run deploy                           # https://yohaku-budget-api.<account>.workers.dev が表示される
```

## つなぐ

1. **PWA**：設定 →「Claude連携」に Worker のURLと `SYNC_TOKEN` を入れて「接続して同期する」
2. **Claude**：claude.ai の 設定 → コネクタ → カスタムコネクタを追加
   - URL：`https://yohaku-budget-api.<account>.workers.dev/mcp`
   - 認証：「サインインなし」
   - リクエストヘッダー：`X-API-Key` = `MCP_TOKEN` の値
3. **確認**：`npm run tail` を開いたまま Duet に「今月あといくら使える？」と聞き、`mcp tools/call get_month_summary` のログが出れば本当に呼ばれています

## ローカル開発

```bash
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run dev            # http://localhost:8787
npm run test:e2e       # 別ターミナルで通しテスト
npm run typecheck
```

PWA（`npm run dev`、http://localhost:5173）の設定画面で `http://localhost:8787` と `local-sync-token` を入れると、ローカルのD1に同期されます。

## 運用メモ

- 無料枠（書き込み1日10万行）に対し、同期は変わった行しか書かないので個人利用なら余裕です
- 誤って消した場合は D1 の Time Travel（無料プランは7日）で戻せます：`npx wrangler d1 time-travel restore yohaku-budget --timestamp <ISO日時>`
- PWAを別のドメインに移したら `wrangler.jsonc` の `ALLOWED_ORIGINS` を更新してください
