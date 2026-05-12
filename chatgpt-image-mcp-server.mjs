#!/usr/bin/env node
// MCP server for ChatGPT image generation via Codex CLI
// Uses ChatGPT Plus subscription (no OpenAI API key required)

import { createInterface } from 'readline';
import { spawn } from 'child_process';
import { existsSync, readdirSync, copyFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';

const HOME = homedir();
const CODEX_HOME = process.env.CODEX_HOME || join(HOME, '.codex');
const GENERATED_IMAGES_DIR = join(CODEX_HOME, 'generated_images');
const DEFAULT_OUTPUT_DIR = join(HOME, 'OneDrive/Album/AI_Generated');

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

function getAllImagePaths() {
  const paths = new Set();
  if (!existsSync(GENERATED_IMAGES_DIR)) return paths;
  for (const sessionDir of readdirSync(GENERATED_IMAGES_DIR)) {
    const sessionPath = join(GENERATED_IMAGES_DIR, sessionDir);
    try {
      for (const file of readdirSync(sessionPath)) {
        if (/\.(png|webp|jpg|jpeg)$/i.test(file)) {
          paths.add(join(sessionPath, file));
        }
      }
    } catch { /* skip unreadable dirs */ }
  }
  return paths;
}

function generateImage(prompt, outputDir) {
  const targetDir = outputDir || DEFAULT_OUTPUT_DIR;
  mkdirSync(targetDir, { recursive: true });

  const before = getAllImagePaths();

  const codexPrompt =
    `Use the imagegen skill. Generate a raster image: ${prompt}. ` +
    `The image is for preview only — do not attempt to copy it anywhere.`;

  return new Promise((resolve, reject) => {
    const proc = spawn(
      'codex',
      ['exec', '--skip-git-repo-check', '--enable', 'image_generation', '-C', '/tmp', codexPrompt],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    let output = '';
    proc.stdout.on('data', (d) => { output += d.toString(); });
    proc.stderr.on('data', (d) => { output += d.toString(); });

    const timer = setTimeout(() => {
      proc.kill();
      reject(new Error('Image generation timed out after 3 minutes'));
    }, 180000);

    proc.on('close', () => {
      clearTimeout(timer);
      const after = getAllImagePaths();
      const newImages = [...after].filter((p) => !before.has(p));

      if (newImages.length === 0) {
        reject(new Error(`Image generation failed.\n\nOutput:\n${output}`));
        return;
      }

      const timestamp = Date.now();
      const outputPath = join(targetDir, `ai_image_${timestamp}.png`);
      copyFileSync(newImages[0], outputPath);
      resolve({ path: outputPath, source: newImages[0], codexOutput: output });
    });

    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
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
          description: '保存先ディレクトリの絶対パス（省略時は ~/OneDrive/Album/AI_Generated/）',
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
          serverInfo: { name: 'chatgpt-image', version: '1.0.0' },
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
