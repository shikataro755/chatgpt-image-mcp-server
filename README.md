# chatgpt-image-mcp-server

Claude Code から ChatGPT Plus サブスクリプションで画像生成するための MCP サーバーです。
**OpenAI API キーは不要**で、月額プランの範囲内で画像生成できます。

> English version: see [README_en.md](README_en.md)

---

## 特長

- ✅ **API キー不要**：ChatGPT Plus サブスクリプションだけで動作
- ✅ **追加課金なし**：月額プランの利用枠内で画像生成
- ✅ **Claude Code から直接呼び出し**：会話の中で「画像を作って」だけで完結
- ✅ **生成後の自動保存**：指定フォルダに自動で保存

---

## 仕組み

```
Claude Code（会話）
    ↓
MCP サーバー（このスクリプト）
    ↓
Codex CLI（ChatGPT Plus 認証済み）
    ↓
gpt-image-2 で画像生成
    ↓
~/.codex/generated_images/ に一時保存
    ↓
MCP サーバーが指定フォルダにコピー
```

---

## 必要なもの

| 項目 | 詳細 |
|---|---|
| OS | macOS（Windows・Linux は未検証） |
| Node.js | v18.0.0 以上 |
| Claude Code | Anthropic の有料プラン |
| ChatGPT Plus | 月額サブスクリプション |
| Codex CLI | v0.125.0 以上 |

---

## セットアップ手順

### 1. Codex CLI のインストール

```bash
npm install -g @openai/codex@latest
codex --version
```

### 2. ChatGPT アカウントの連携

```bash
codex auth login
```

ブラウザが開くので、ChatGPT Plus のアカウントでログインします。

### 3. このスクリプトをダウンロード

```bash
# 任意のフォルダにクローン
git clone https://github.com/shikataro755/chatgpt-image-mcp-server.git
cd chatgpt-image-mcp-server
```

### 4. Claude Code に MCP サーバーとして登録

```bash
claude mcp add --scope user chatgpt-image \
  node "$(pwd)/chatgpt-image-mcp-server.mjs"
```

### 5. 動作確認

Claude Code を再起動して、新しい会話で:

```
/mcp
```

`chatgpt-image` が **Connected** と表示されれば成功です。

---

## 使い方

Claude Code との会話で、普通に話しかけるだけです。

**プロンプト例:**
- 「シンプルなロゴ画像を作って。青と白を基調に」
- 「ブログのサムネイル用に、読書している人のイラストを生成して」
- 「ウサギのキャラクターが驚いている画像を作って」

生成された画像は **`~/OneDrive/Album/AI_Generated/`** に自動保存されます。

> ⚠️ **OneDrive は必須ではありません。** これは作者の環境に合わせたデフォルト値で、スクリプト内にそのままのパスとして書かれています。OneDrive を使っていない環境でも、単なるローカルフォルダとして `~/OneDrive/Album/AI_Generated/` が作成され、画像はそこに保存されます（同期はされません）。「画像が同期されない」「保存先がわかりにくい」という場合は、下記の方法で保存先を変更してください。

---

## 保存先の変更

デフォルトの保存先を変更する方法は2つあります。

**方法1：呼び出し時に毎回指定する**

ツール呼び出し時に `output_dir` を指定してください。

例（Claude Code から）:
> 「`/Users/yourname/Pictures/` に画像を保存して、夕日の風景を生成して」

`output_dir` に指定できるのは、次の場所の下だけです（v1.1.0〜。リンクをたどった先で判定します）。

- デフォルトの保存先
- `~/Pictures`
- 一時フォルダ（`/tmp` など）

ほかの場所に保存したいときは、MCP サーバーの登録時に環境変数 `CHATGPT_IMAGE_ALLOWED_DIRS` で許可するフォルダを指定します（絶対パス。複数あるときは `:` で区切る）。指定すると、`~/Pictures` と一時フォルダの代わりに、指定したフォルダが許可されます。

```bash
claude mcp add chatgpt-image -s user -e CHATGPT_IMAGE_ALLOWED_DIRS="$HOME/Pictures:$HOME/Documents/images" -- node /path/to/chatgpt-image-mcp-server.mjs
```

**方法2：デフォルト値を自分の環境に合わせて書き換える**

`chatgpt-image-mcp-server.mjs` 内の以下の行を、お好きな保存先に変更してください（クローンした自分のコピーを編集するだけで、公開元には影響しません）。

```js
const DEFAULT_OUTPUT_DIR = join(HOME, 'OneDrive/Album/AI_Generated');
```

例えば `~/Pictures/AI_Generated` にしたい場合：

```js
const DEFAULT_OUTPUT_DIR = join(HOME, 'Pictures/AI_Generated');
```

編集後は `claude mcp remove chatgpt-image -s user` → 再度 `claude mcp add` で登録し直してください。

---

## 注意点

- ChatGPT Plus のサブスクリプションが必要です（無料プランでは動作しません）
- 1 日あたりの生成枚数には ChatGPT 側の制限があります
- macOS で動作確認済み。Windows・Linux は未検証です
- OpenAI の利用規約に従ってご利用ください

---

## セキュリティ

- このスクリプトに API キーや認証情報は一切含まれていません
- 認証は Codex CLI 側で管理されます（`codex auth login` 経由）
- 画像生成プロンプトは OpenAI のサーバーに送信されます。**個人情報・機密情報をプロンプトに含めないでください**
- OpenAI のダッシュボードで「Improve the model for everyone」を OFF にすることを推奨します
- Codex CLI は**読み取り専用のサンドボックス・承認なし**（`--sandbox read-only`、`approval_policy="never"`）で起動します。`~/.codex/config.toml` の設定には左右されません（v1.1.0〜）
- 保存先は許可したフォルダの下に限られます（上の「保存先の変更」を参照）。相対パスや、リンクで許可外へ抜けるパスは断ります
- その回の Codex セッションが作った画像だけを保存します。Codex が失敗・時間切れになったときは保存しません。既存のファイルは上書きしません

## テスト

```bash
npm test
```

Codex CLI の代わりに偽のコマンドを使うので、ChatGPT の利用枠は消費しません。

---

## ライセンス

MIT License - 詳細は [LICENSE](LICENSE) を参照してください。

---

## 参考リンク

- [Claude Code 公式ドキュメント](https://docs.claude.com/claude-code)
- [Codex CLI（OpenAI）](https://github.com/openai/codex)
- [MCP（Model Context Protocol）仕様](https://modelcontextprotocol.io)
