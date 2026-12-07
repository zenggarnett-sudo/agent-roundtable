# Agent Roundtable

Codex、Claude Code、Antigravity CLI を一つのチャットで動かす、macOS 向けの対話型アプリです。ユーザーが相談を投げかけると、各エージェントが先行する発言や添付資料を参照しながら、案を出したり、互いの回答をレビューしたりできます。

個人開発のポートフォリオ作品です。要件を対話で具体化し、AI の支援を受けながら実装と検証を繰り返すバイブコーディングで制作しました。[制作背景・技術上の工夫・職務経歴書用の紹介文](docs/portfolio.md)を掲載しています。

![画像と2ページのPDFを添付し、3つのエージェントが順番に回答している画面](docs/roundtable-preview.jpg)

*中国語の画面で、サンプル画像と PDF を3つのエージェントに確認させた例です。*

## できること

- **全員に相談する** — メンションなしで送信すると3つのエージェントが順番に回答します。2ラウンドを選ぶと、次のラウンドで先行する回答をレビューできます。
- **相手を指定する** — `@codex`、`@claude`、`@gemini` で発言者を指定します。複数指定した場合はメンション順に回答します。
- **回答の途中で話しかける** — 回答が生成される様子を画面で確認できます。途中でメッセージを送ると、その時点までの発言を残して現在の議論を中断し、新しい指示に切り替えます。
- **画像や文書を見せる** — 画像や PDF を添付し、特定のエージェントや全員に確認を依頼できます。送信済みの添付ファイル名をクリックすると原本をダウンロードできます。

## 起動方法

macOS、Node.js 20 以降、Apple のコマンドライン・デベロッパツールが必要です。画像と PDF の処理には Swift、ImageIO、PDFKit を使用します。必要に応じて `xcode-select --install` でデベロッパツールを導入してください。

各 CLI をインストールし、事前にそれぞれログインします。

| エージェント | メンション | ローカルコマンド |
| --- | --- | --- |
| [Codex](https://developers.openai.com/codex/cli) | `@codex` | `codex` |
| [Claude Code](https://code.claude.com/docs/en/quickstart) | `@claude` | `claude` |
| [Antigravity CLI](https://antigravity.google/download) | `@gemini` | `~/.local/bin/agy` |

```sh
git clone https://github.com/zenggarnett-sudo/agent-roundtable.git
cd agent-roundtable
node server.mjs
```

ブラウザで <http://127.0.0.1:4173> を開きます。ポートが使用中の場合は `AGENT_CHAT_PORT=4180 node server.mjs` で変更できます。停止するにはターミナルで Ctrl+C を押します。

## 操作例

`@claude @gemini` と入力して画像と PDF を添付し、「画像と PDF の2ページ目を見比べて、共通点と違いを教えて」と送信します。この例では、Claude Code の回答を読んだ Antigravity CLI が続けて発言します。

## 添付ファイルとデータの扱い

- 対応形式は PNG、JPEG、WebP、PDF、UTF-8 テキスト（Markdown、CSV、ソースコードなど）です。
- 1メッセージにつき3ファイルまで添付できます。画像と PDF は各 8 MiB、合計 12 MiB までです。PDF は1ファイル8ページまでで、画像と PDF のページ数は合計12までです。テキストは各 24 KB、合計 48 KB までです。
- PDF はページごとの画像と、抽出できたテキストをエージェントに渡します。スキャン文書もページ画像として確認できます。パスワード保護された PDF は事前にロックを解除してください。
- Web サーバーは `127.0.0.1` で待ち受けます。会話履歴は `.chat-history.json`、添付の原本は `.chat-attachments/` に保存し、Git の管理対象から除外しています。会話の文脈や関連する添付データは、回答を担当する CLI が利用するモデルサービスに送信されます。
