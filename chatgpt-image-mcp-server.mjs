#!/usr/bin/env node
// MCP server for ChatGPT image generation via Codex CLI
// Uses ChatGPT Plus subscription (no OpenAI API key required)

import { createInterface } from 'readline';
import { spawn } from 'child_process';
import {
  existsSync, readdirSync, copyFileSync, mkdirSync, lstatSync, realpathSync, constants,
} from 'fs';
import { join, resolve, dirname, isAbsolute, extname, sep, delimiter } from 'path';
import { homedir, tmpdir } from 'os';

const HOME = homedir();
const CODEX_HOME = process.env.CODEX_HOME || join(HOME, '.codex');
const GENERATED_IMAGES_DIR = join(CODEX_HOME, 'generated_images');
const DEFAULT_OUTPUT_DIR = join(HOME, 'OneDrive/Album/AI_Generated');
const TIMEOUT_MS = 180000;
const MAX_LOG_CHARS = 20000;

// Directories images may be saved under (checked after resolving symlinks).
// Override with CHATGPT_IMAGE_ALLOWED_DIRS (absolute paths separated by ":" on macOS/Linux, ";" on Windows).
// The default output directory is always allowed.
const EXTRA_ALLOWED = (process.env.CHATGPT_IMAGE_ALLOWED_DIRS || '')
  .split(delimiter)
  .map((p) => p.trim())
  .filter((p) => p && isAbsolute(p));
const ALLOWED_ROOTS = [
  DEFAULT_OUTPUT_DIR,
  ...(EXTRA_ALLOWED.length ? EXTRA_ALLOWED : [join(HOME, 'Pictures'), tmpdir(), '/tmp']),
];

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

function realOrSelf(p) {
  try { return realpathSync(p); } catch { return p; }
}

function isInside(child, root) {
  return child === root || child.startsWith(root.endsWith(sep) ? root : root + sep);
}

// Decide where to save. Relative paths and anything outside the allowed directories are
// rejected before any directory is created.
function resolveOutputDir(outputDir) {
  const requested = outputDir || DEFAULT_OUTPUT_DIR;
  if (typeof requested !== 'string' || !isAbsolute(requested)) {
    throw new Error('output_dir must be an absolute path');
  }
  const target = resolve(requested);
  // For a directory that does not exist yet, resolve the nearest existing parent first
  let existing = target;
  while (!existsSync(existing) && dirname(existing) !== existing) existing = dirname(existing);
  const real = join(realpathSync(existing), target.slice(existing.length));
  const roots = ALLOWED_ROOTS.map(realOrSelf);
  if (!roots.some((root) => isInside(real, root))) {
    throw new Error(
      'output_dir is not allowed. Allowed directories: ' + roots.join(', ') +
      ' (set CHATGPT_IMAGE_ALLOWED_DIRS to change this)'
    );
  }
  return real;
}

// Only look at images created by this request's Codex session, so an image from another
// session is never picked up by mistake.
function findSessionImage(threadId) {
  const sessionPath = join(GENERATED_IMAGES_DIR, threadId);
  let newest = null;
  let files = [];
  try { files = readdirSync(sessionPath); } catch { return null; }
  for (const file of files) {
    if (!/\.(png|webp|jpg|jpeg)$/i.test(file)) continue;
    const full = join(sessionPath, file);
    let st;
    try { st = lstatSync(full); } catch { continue; }
    if (!st.isFile()) continue; // skip symlinks and directories
    if (!newest || st.mtimeMs > newest.mtimeMs) newest = { path: full, mtimeMs: st.mtimeMs };
  }
  return newest ? newest.path : null;
}

function generateImage(prompt, outputDir) {
  if (typeof prompt !== 'string' || !prompt.trim()) {
    return Promise.reject(new Error('prompt must be a non-empty string'));
  }
  let targetDir;
  try { targetDir = resolveOutputDir(outputDir); } catch (err) { return Promise.reject(err); }

  const codexPrompt =
    `Use the imagegen skill. Generate a raster image: ${prompt}. ` +
    `The image is for preview only — do not attempt to copy it anywhere.`;

  return new Promise((resolvePromise, reject) => {
    // Pin the permissions here instead of relying on ~/.codex/config.toml:
    //   read-only sandbox: commands run by Codex cannot write files
    //   approval never:    anything that would need approval simply fails
    const proc = spawn(
      'codex',
      [
        'exec', '--skip-git-repo-check', '--enable', 'image_generation',
        '--sandbox', 'read-only', '-c', 'approval_policy="never"',
        '--json', '-C', '/tmp', codexPrompt,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    let threadId = null;
    let pending = '';
    let log = '';
    let timedOut = false;
    let settled = false;
    const fail = (message) => {
      if (settled) return;
      settled = true;
      reject(new Error(message));
    };
    const keep = (text) => { log = (log + text).slice(-MAX_LOG_CHARS); };

    proc.stdout.on('data', (d) => {
      pending += d.toString();
      let nl;
      while ((nl = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, nl);
        pending = pending.slice(nl + 1);
        try {
          const ev = JSON.parse(line);
          if (ev.type === 'thread.started' && /^[0-9a-f-]{36}$/.test(ev.thread_id || '')) {
            threadId = ev.thread_id;
          }
        } catch { keep(line + '\n'); }
      }
      if (pending.length > MAX_LOG_CHARS) pending = pending.slice(-MAX_LOG_CHARS);
    });
    proc.stderr.on('data', (d) => { keep(d.toString()); });

    const timer = setTimeout(() => {
      timedOut = true;
      proc.kill();
    }, TIMEOUT_MS);

    proc.on('close', (code) => {
      clearTimeout(timer);
      const tail = log.trim().slice(-500);
      if (timedOut) return fail('Image generation timed out after 3 minutes');
      if (code !== 0) return fail(`Image generation failed (codex exited with code ${code})\n${tail}`);
      if (!threadId) return fail('Image generation failed (could not identify the Codex session)');

      const source = findSessionImage(threadId);
      if (!source) return fail(`Image generation failed (no image was produced)\n${tail}`);

      try {
        mkdirSync(targetDir, { recursive: true });
        const ext = extname(source).toLowerCase() || '.png';
        const outputPath = join(targetDir, `ai_image_${Date.now()}${ext}`);
        copyFileSync(source, outputPath, constants.COPYFILE_EXCL); // never overwrite an existing file
        settled = true;
        resolvePromise({ path: outputPath, source });
      } catch (err) {
        fail(`Failed to save the image: ${err.message}`);
      }
    });

    proc.on('error', (err) => {
      clearTimeout(timer);
      fail(`Could not start codex: ${err.message}`);
    });
  });
}

const TOOLS = [
  {
    name: 'chatgpt_image_generate',
    description:
      'ChatGPT Plus サブスクリプションを使って画像を生成します（OpenAI APIキー不要）。' +
      'Codex CLI の内蔵 imagegen スキルを使用し、生成した画像を OneDrive/Album/AI_Generated/ に保存します。',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description: '生成する画像の説明（英語推奨）。例: "a serene mountain lake at sunset"',
        },
        output_dir: {
          type: 'string',
          description: '保存先ディレクトリの絶対パス（省略時は ~/OneDrive/Album/AI_Generated/）。既定の保存先・~/Pictures・一時フォルダの下だけ指定できます（環境変数 CHATGPT_IMAGE_ALLOWED_DIRS で変更可）',
        },
      },
      required: ['prompt'],
    },
  },
];

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let req;
  try { req = JSON.parse(trimmed); } catch { return; }

  const { id, method, params } = req;
  if (id === undefined || id === null) return;

  try {
    if (method === 'initialize') {
      send({
        jsonrpc: '2.0', id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'chatgpt-image', version: '1.1.0' },
        },
      });
    } else if (method === 'tools/list') {
      send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    } else if (method === 'tools/call') {
      const { name, arguments: args = {} } = params;
      if (name !== 'chatgpt_image_generate') throw new Error(`Unknown tool: ${name}`);

      const { path: imagePath } = await generateImage(args.prompt, args.output_dir);
      send({
        jsonrpc: '2.0', id,
        result: {
          content: [{ type: 'text', text: `画像を生成しました。\n保存先: ${imagePath}` }],
        },
      });
    } else {
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (err) {
    send({ jsonrpc: '2.0', id, error: { code: -32603, message: err.message } });
  }
});
