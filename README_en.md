# chatgpt-image-mcp-server

An MCP server that lets Claude Code generate images using your ChatGPT Plus subscription —
**no OpenAI API key required**.

> 日本語版: [README.md](README.md)

---

## Features

- ✅ **No API key needed** — works with ChatGPT Plus subscription only
- ✅ **No additional charges** — generates images within your monthly plan
- ✅ **Call directly from Claude Code** — just say "generate an image" in a conversation
- ✅ **Auto-save** — generated images are saved to a specified folder

---

## How it works

```
Claude Code (conversation)
    ↓
MCP server (this script)
    ↓
Codex CLI (authenticated as ChatGPT Plus)
    ↓
gpt-image-2 generates the image
    ↓
Temporarily stored in ~/.codex/generated_images/
    ↓
MCP server copies the image to the target folder
```

---

## Requirements

| Item | Detail |
|---|---|
| OS | macOS (Windows/Linux not tested) |
| Node.js | v18.0.0 or later |
| Claude Code | Paid Anthropic plan |
| ChatGPT Plus | Monthly subscription |
| Codex CLI | v0.125.0 or later |

---

## Setup

### 1. Install Codex CLI

```bash
npm install -g @openai/codex@latest
codex --version
```

### 2. Authenticate with ChatGPT

```bash
codex auth login
```

A browser will open. Sign in with your ChatGPT Plus account.

### 3. Clone this repository

```bash
git clone https://github.com/shikataro755/chatgpt-image-mcp-server.git
cd chatgpt-image-mcp-server
```

### 4. Register the MCP server with Claude Code

```bash
claude mcp add --scope user chatgpt-image \
  node "$(pwd)/chatgpt-image-mcp-server.mjs"
```

### 5. Verify

Restart Claude Code and run:

```
/mcp
```

You should see `chatgpt-image` listed as **Connected**.

---

## Usage

Just ask Claude Code in a normal conversation.

**Prompt examples:**
- "Generate a simple logo image in blue and white"
- "Create a thumbnail illustration of a person reading a book"
- "Generate an image of a surprised rabbit character"

Generated images are saved to **`~/OneDrive/Album/AI_Generated/`** by default.

> ⚠️ **OneDrive is not required.** This is just the author's personal default path, hardcoded into the script. Even without OneDrive installed, `~/OneDrive/Album/AI_Generated/` will simply be created as a plain local folder and images will be saved there (no syncing happens). If this is confusing or you don't have OneDrive, change the output location using one of the methods below.

---

## Custom output directory

There are two ways to change the default output location.

**Option 1: Specify it per call**

Specify `output_dir` when calling the tool.

Example (in Claude Code):
> "Save the image to `/Users/yourname/Pictures/` and generate a sunset landscape"

Since v1.1.0, `output_dir` must be under one of these locations (checked after resolving symlinks):

- the default output directory
- `~/Pictures`
- the temp directory (`/tmp`, etc.)

To save somewhere else, set the `CHATGPT_IMAGE_ALLOWED_DIRS` environment variable when registering the MCP server (absolute paths, separated by `:`). When set, these directories replace `~/Pictures` and the temp directory.

```bash
claude mcp add chatgpt-image -s user -e CHATGPT_IMAGE_ALLOWED_DIRS="$HOME/Pictures:$HOME/Documents/images" -- node /path/to/chatgpt-image-mcp-server.mjs
```

**Option 2: Change the default in your own copy**

Edit the following line in `chatgpt-image-mcp-server.mjs` to point to your preferred folder (this only affects your local clone, not the published repo):

```js
const DEFAULT_OUTPUT_DIR = join(HOME, 'OneDrive/Album/AI_Generated');
```

For example, to use `~/Pictures/AI_Generated`:

```js
const DEFAULT_OUTPUT_DIR = join(HOME, 'Pictures/AI_Generated');
```

After editing, re-register the MCP server: `claude mcp remove chatgpt-image -s user`, then run `claude mcp add` again.

---

## Notes

- Requires an active ChatGPT Plus subscription (free plan doesn't work)
- ChatGPT-side daily generation limits apply
- Tested on macOS. Windows/Linux are untested
- Use in accordance with OpenAI's terms of service

---

## Security

- No API keys or credentials are embedded in this script
- Authentication is managed by Codex CLI (via `codex auth login`)
- Prompts are sent to OpenAI's servers. **Never include personal or confidential information in prompts**
- Recommended: turn off "Improve the model for everyone" in your OpenAI dashboard
- Codex CLI is started with a **read-only sandbox and no approvals** (`--sandbox read-only`, `approval_policy="never"`), regardless of your `~/.codex/config.toml` (since v1.1.0)
- Images can only be saved under the allowed directories (see "Custom output directory"). Relative paths and paths that escape through a symlink are rejected
- Only the image created by the request's own Codex session is saved. Nothing is saved when Codex fails or times out, and existing files are never overwritten

## Tests

```bash
npm test
```

The tests use a fake `codex` command, so they do not consume your ChatGPT quota.

---

## License

MIT License - see [LICENSE](LICENSE) for details.

---

## References

- [Claude Code official docs](https://docs.claude.com/claude-code)
- [Codex CLI (OpenAI)](https://github.com/openai/codex)
- [Model Context Protocol spec](https://modelcontextprotocol.io)
