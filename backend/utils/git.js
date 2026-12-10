const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

function git(cwd, args, env = process.env) {
  return execFileAsync('git', [
    '-c', `safe.directory=${cwd}`,
    '-c', 'core.hooksPath=/dev/null',
    ...args,
  ], { cwd, env, timeout: 60_000 });
}

function githubRemote(value) {
  if (typeof value !== 'string') return;
  const match = /^https:\/\/github\.com\/[a-z\d][a-z\d-]*\/[a-z\d_.-]+$/i.exec(value);
  if (!match || match[0] !== value) return;
  const url = new URL(value);
  if (url.pathname.split('/').length !== 3 || url.pathname.endsWith('/')) return;
  return url.href;
}

function githubPushEnv(token) {
  const basicAuth = Buffer.from(`x-access-token:${token}`, 'utf8').toString('base64');
  return {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_COUNT: '5',
    GIT_CONFIG_KEY_0: 'http.https://github.com/.extraHeader',
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${basicAuth}`,
    GIT_CONFIG_KEY_1: 'credential.helper',
    GIT_CONFIG_VALUE_1: '',
    GIT_CONFIG_KEY_2: 'http.followRedirects',
    GIT_CONFIG_VALUE_2: 'false',
    GIT_CONFIG_KEY_3: 'protocol.allow',
    GIT_CONFIG_VALUE_3: 'never',
    GIT_CONFIG_KEY_4: 'protocol.https.allow',
    GIT_CONFIG_VALUE_4: 'always',
  };
}

module.exports = { git, githubRemote, githubPushEnv };
