import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const serverUrl = new URL('../chatgpt-image-mcp-server.mjs', import.meta.url);

function startServer(env = process.env) {
  return spawn(process.execPath, [serverUrl.pathname], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env,
  });
}

async function request(proc, payload) {
  proc.stdin.write(`${JSON.stringify(payload)}\n`);
  const [chunk] = await once(proc.stdout, 'data');
  return JSON.parse(chunk.toString());
}

test('advertises the MCP server and its tool', async (t) => {
  const proc = startServer();
  t.after(() => proc.kill());

  const initialized = await request(proc, { jsonrpc: '2.0', id: 1, method: 'initialize' });
  assert.equal(initialized.result.serverInfo.name, 'chatgpt-image');

  const listed = await request(proc, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(listed.result.tools[0].name, 'chatgpt_image_generate');
});

test('rejects invalid input before invoking Codex', async (t) => {
  const proc = startServer();
  t.after(() => proc.kill());

  const emptyPrompt = await request(proc, {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'chatgpt_image_generate', arguments: { prompt: '  ' } },
  });
  assert.match(emptyPrompt.error.message, /non-empty string/);

  const relativeOutput = await request(proc, {
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: {
      name: 'chatgpt_image_generate',
      arguments: { prompt: 'a test image', output_dir: 'relative/path' },
    },
  });
  assert.match(relativeOutput.error.message, /absolute path/);
});

const THREAD_ID = '01234567-89ab-7cde-8f01-23456789abcd';
const OTHER_THREAD_ID = 'ffffffff-ffff-7fff-8fff-ffffffffffff';

// Sets up a fake `codex` on PATH. `body` is CommonJS run in place of the real CLI.
async function setupFakeCodex(body) {
  const root = await mkdtemp(join(tmpdir(), 'chatgpt-image-mcp-'));
  const binDir = join(root, 'bin');
  const codexHome = join(root, 'codex-home');
  const outputDir = join(root, 'output');
  await mkdir(binDir);
  await mkdir(join(codexHome, 'generated_images'), { recursive: true });

  const fakeCodex = join(binDir, 'codex');
  await writeFile(fakeCodex, `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const images = path.join(process.env.CODEX_HOME, 'generated_images');
const argv = process.argv.slice(2);
function emitThread(id) {
  process.stdout.write(JSON.stringify({ type: 'thread.started', thread_id: id }) + '\\n');
}
function writeImage(id, name) {
  fs.mkdirSync(path.join(images, id), { recursive: true });
  fs.writeFileSync(path.join(images, id, name), 'image');
}
${body}
`);
  await chmod(fakeCodex, 0o755);

  const env = { ...process.env, CODEX_HOME: codexHome, PATH: `${binDir}:${process.env.PATH}` };
  delete env.CHATGPT_IMAGE_ALLOWED_DIRS;
  return { root, codexHome, outputDir, env };
}

function generate(proc, args) {
  return request(proc, {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'chatgpt_image_generate', arguments: args },
  });
}

test('preserves the generated image format in the output filename', async (t) => {
  const { outputDir, env } = await setupFakeCodex(`
emitThread('${THREAD_ID}');
writeImage('${THREAD_ID}', 'generated.webp');
`);
  const proc = startServer(env);
  t.after(() => proc.kill());

  const response = await generate(proc, { prompt: 'a test image', output_dir: outputDir });
  assert.match(response.result.content[0].text, /ai_image_\d+\.webp$/);
  assert.equal(readdirSync(outputDir).length, 1);
});

test('runs Codex with a read-only sandbox and no approvals', async (t) => {
  const { root, outputDir, env } = await setupFakeCodex(`
fs.writeFileSync(path.join(process.env.CODEX_HOME, 'argv.json'), JSON.stringify(argv));
emitThread('${THREAD_ID}');
writeImage('${THREAD_ID}', 'generated.png');
`);
  const proc = startServer(env);
  t.after(() => proc.kill());

  const response = await generate(proc, { prompt: 'a test image', output_dir: outputDir });
  assert.ok(response.result, JSON.stringify(response));

  const { readFileSync } = await import('node:fs');
  const argv = JSON.parse(readFileSync(join(root, 'codex-home', 'argv.json'), 'utf8'));
  assert.equal(argv[argv.indexOf('--sandbox') + 1], 'read-only');
  assert.equal(argv[argv.indexOf('-c') + 1], 'approval_policy="never"');
});

test('only uses the image created by its own Codex session', async (t) => {
  const { outputDir, env } = await setupFakeCodex(`
writeImage('${OTHER_THREAD_ID}', 'other.jpg');
emitThread('${THREAD_ID}');
writeImage('${THREAD_ID}', 'mine.png');
`);
  const proc = startServer(env);
  t.after(() => proc.kill());

  const response = await generate(proc, { prompt: 'a test image', output_dir: outputDir });
  assert.match(response.result.content[0].text, /ai_image_\d+\.png$/);
});

test('does not save anything when Codex fails', async (t) => {
  const { outputDir, env } = await setupFakeCodex(`
emitThread('${THREAD_ID}');
writeImage('${THREAD_ID}', 'generated.png');
process.exit(3);
`);
  const proc = startServer(env);
  t.after(() => proc.kill());

  const response = await generate(proc, { prompt: 'a test image', output_dir: outputDir });
  assert.match(response.error.message, /exited with code 3/);
  assert.equal(existsSync(outputDir), false);
});

test('does not save anything when no image belongs to the session', async (t) => {
  const { outputDir, env } = await setupFakeCodex(`
writeImage('${OTHER_THREAD_ID}', 'other.png');
emitThread('${THREAD_ID}');
`);
  const proc = startServer(env);
  t.after(() => proc.kill());

  const response = await generate(proc, { prompt: 'a test image', output_dir: outputDir });
  assert.match(response.error.message, /no image was produced/);
  assert.equal(existsSync(outputDir), false);
});

test('rejects output directories outside the allowed locations', async (t) => {
  const { root, env } = await setupFakeCodex(`
fs.writeFileSync(path.join(process.env.CODEX_HOME, 'was-called'), '1');
`);
  const proc = startServer(env);
  t.after(() => proc.kill());

  const outside = join(homedir(), 'chatgpt-image-mcp-test-should-not-exist');
  const response = await generate(proc, { prompt: 'a test image', output_dir: outside });
  assert.match(response.error.message, /not allowed/);
  assert.equal(existsSync(outside), false);
  assert.equal(existsSync(join(root, 'codex-home', 'was-called')), false);
});

test('rejects an allowed-looking path that escapes through a symlink', async (t) => {
  const { root, env } = await setupFakeCodex('');
  const { symlink } = await import('node:fs/promises');
  await symlink(homedir(), join(root, 'escape'));
  const proc = startServer(env);
  t.after(() => proc.kill());

  const target = join(root, 'escape', 'chatgpt-image-mcp-test-should-not-exist');
  const response = await generate(proc, { prompt: 'a test image', output_dir: target });
  assert.match(response.error.message, /not allowed/);
  assert.equal(existsSync(join(homedir(), 'chatgpt-image-mcp-test-should-not-exist')), false);
});

test('CHATGPT_IMAGE_ALLOWED_DIRS replaces the default extra locations', async (t) => {
  const { root, outputDir, env } = await setupFakeCodex(`
emitThread('${THREAD_ID}');
writeImage('${THREAD_ID}', 'generated.png');
`);
  const allowed = join(root, 'allowed');
  await mkdir(allowed);
  const proc = startServer({ ...env, CHATGPT_IMAGE_ALLOWED_DIRS: allowed });
  t.after(() => proc.kill());

  const ok = await generate(proc, { prompt: 'a test image', output_dir: join(allowed, 'sub') });
  assert.ok(ok.result, JSON.stringify(ok));

  const denied = await generate(proc, { prompt: 'a test image', output_dir: outputDir });
  assert.match(denied.error.message, /not allowed/);
});
