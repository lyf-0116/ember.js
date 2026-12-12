import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');
const port = Number(process.env.REACTIVE_LIFECYCLE_PORT ?? 5197);
const debugPort = Number(process.env.REACTIVE_LIFECYCLE_DEBUG_PORT ?? 9331);
const timeoutMs = Number(process.env.REACTIVE_LIFECYCLE_TIMEOUT_MS ?? 600_000);
const pageUrl = `http://127.0.0.1:${port}/tests/reactive-lifecycle/acceptance.html`;
const chromeBinary =
  process.env.CHROME_BIN ??
  (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : 'google-chrome');
const viteMode = process.env.REACTIVE_LIFECYCLE_VITE_MODE ?? 'production';

let viteProcess;
let chromeProcess;
let profileDirectory;
let isCleaningUp = false;

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

async function waitForHttp(url, timeout = 60_000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeout) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      if (response.ok) return;
    } catch {
      // Vite is still starting.
    }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function findChromeTarget() {
  const startedAt = Date.now();
  while (Date.now() - startedAt < 30_000) {
    try {
      const response = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      const targets = await response.json();
      const target = targets.find(
        (candidate) => candidate.type === 'page' && candidate.webSocketDebuggerUrl
      );
      if (target) return target;
    } catch {
      // Chrome is still starting.
    }
    await sleep(200);
  }
  throw new Error(`Chrome did not expose a DevTools target on port ${debugPort}`);
}

function terminateProcessGroup(child) {
  if (!child || child.killed) return;
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    child.kill('SIGTERM');
  }
}

function startVite() {
  const viteBin = resolve(repoRoot, 'node_modules/vite/bin/vite.js');
  const child = spawn(
    process.execPath,
    [
      viteBin,
      '--config',
      'vite.config.mjs',
      '--mode',
      viteMode,
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--strictPort',
    ],
    {
      cwd: repoRoot,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, FORCE_COLOR: '0' },
    }
  );
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    output += chunk.toString();
  });
  child.on('exit', (code) => {
    if (isCleaningUp) return;
    if (code !== 0 && !viteProcess.killed) {
      console.error(output.slice(-4000));
    }
  });
  return child;
}

function startChrome() {
  const child = spawn(
    chromeBinary,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--js-flags=--expose-gc',
      '--enable-precise-memory-info',
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${profileDirectory}`,
      'about:blank',
    ],
    {
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );
  let chromeLog = '';
  child.stderr.on('data', (chunk) => {
    chromeLog += chunk.toString();
    if (chromeLog.length > 20_000) chromeLog = chromeLog.slice(-20_000);
  });
  child.on('exit', (code) => {
    if (isCleaningUp) return;
    if (code !== 0 && !chromeProcess?.killed) {
      console.error(chromeLog.slice(-4000));
    }
  });
  return child;
}

async function evaluate(socket, id, expression) {
  const message = await sendCdp(socket, id, 'Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (message.exceptionDetails) {
    throw new Error(
      message.exceptionDetails.exception?.description ?? message.exceptionDetails.text
    );
  }
  return message.result?.value;
}

function sendCdp(socket, nextId, method, params = {}) {
  return new Promise((resolvePromise, reject) => {
    const id = nextId();
    const onMessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== id) return;
      socket.removeEventListener('message', onMessage);
      if (message.error) {
        reject(new Error(`${method}: ${message.error.message}`));
      } else {
        resolvePromise(message.result);
      }
    };
    socket.addEventListener('message', onMessage);
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function main() {
  profileDirectory = await mkdtemp(resolve(tmpdir(), 'ember-reactive-lifecycle-'));
  const hardTimeout = setTimeout(() => {
    console.error(`Runner hard timeout after ${timeoutMs + 180_000}ms`);
    process.exit(2);
  }, timeoutMs + 180_000);
  hardTimeout.unref?.();
  viteProcess = startVite();
  await waitForHttp(pageUrl);

  chromeProcess = startChrome();
  const target = await findChromeTarget();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolvePromise, reject) => {
    socket.addEventListener('open', resolvePromise, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });

  let nextId = 0;
  const send = (method, params) => sendCdp(socket, () => ++nextId, method, params);
  const consoleLogs = [];
  const pageErrors = [];

  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.consoleAPICalled') {
      const text = (message.params.args ?? [])
        .map((arg) => arg.value ?? arg.description ?? arg.unserializableValue ?? '')
        .join(' ');
      if (text) consoleLogs.push(`[console.${message.params.type}] ${text}`);
    } else if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params.exceptionDetails;
      pageErrors.push(details.exception?.description ?? details.text);
    }
  });

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');
  await send('Page.navigate', { url: pageUrl });

  const resultExpression = `new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const timer = setInterval(() => {
      const current = window.__reactiveLifecycleResult;
      if (current && (current.status === 'completed' || current.status === 'failed')) {
        clearInterval(timer);
        resolve(current);
      } else if (Date.now() - startedAt > ${timeoutMs}) {
        clearInterval(timer);
        reject(new Error('Acceptance page timed out'));
      }
    }, 500);
  })`;
  const result = await evaluate(socket, () => ++nextId, resultExpression);
  clearTimeout(hardTimeout);

  const summary = {
    url: pageUrl,
    ok: result.ok && result.status === 'completed',
    status: result.status,
    checkCount: result.checks?.length ?? 0,
    passedChecks: result.checks?.filter((check) => check.pass).length ?? 0,
    failedChecks: result.checks?.filter((check) => !check.pass) ?? [],
    stats: result.stats ?? {},
    error: result.error ?? null,
    pageErrors,
    consoleTail: consoleLogs.slice(-20),
  };

  console.log('__REACTIVE_LIFECYCLE_RESULT_START__');
  console.log(JSON.stringify(summary, null, 2));
  console.log('__REACTIVE_LIFECYCLE_RESULT_END__');

  socket.close();
  if (!summary.ok) {
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error(error?.stack ?? error);
    process.exitCode = 1;
  })
  .finally(async () => {
    isCleaningUp = true;
    terminateProcessGroup(chromeProcess);
    terminateProcessGroup(viteProcess);
    if (profileDirectory) {
      await rm(profileDirectory, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 100,
      }).catch(() => {});
    }
    setTimeout(() => process.exit(process.exitCode ?? 0), 500);
  });
