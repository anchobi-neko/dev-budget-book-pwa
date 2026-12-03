# 余白 — 予算と支出の管理

月次予算に対する支出と残予算を管理する個人向けPWAです。データは端末に保存し、オプションでClaudeから読めるようCloudflare D1に写しを送れます。

## 主な機能

- 支出入力（カテゴリ、利用先、日付、メモ、支払い方法）
- 割り勘・立替の返金予定を差し引いた実質支出管理
- カテゴリ別の月次予算とダッシュボード
- カテゴリ・支払い方法の追加、編集、削除
- 支出データのCSV出力
- 支出・予算・設定を含む全データのファイルバックアップと復元
- IndexedDBへのローカル保存、オフライン利用
- Claude連携：Cloudflare Worker + D1 に写しを同期し、Claude（Duet・claude.ai）からMCPで読み取り（[worker/README.md](worker/README.md)）

## 開発

```bash
npm install
npm run dev
```

テストと本番ビルド：

```bash
npm test
npm run build
```

`main` ブランチへの反映後、GitHub ActionsからGitHub Pagesへ自動公開されます。
