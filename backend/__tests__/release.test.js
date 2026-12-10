const { randomBytes } = require('node:crypto');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { loadConfig } = require('../utils/runtimeConfig');
const { git, githubRemote, githubPushEnv } = require('../utils/git');

function configEnv() {
  return {
    DATABASE_URL: 'mongodb://localhost:27017/example',
    PARSE_MASTER_KEY: randomBytes(32).toString('hex'),
    PARSE_DASHBOARD_USER: 'operator',
    PARSE_DASHBOARD_PASS: randomBytes(32).toString('hex'),
    COOKIE_SESSION_SECRET: randomBytes(32).toString('hex'),
    EDITOR_API_KEY: randomBytes(32).toString('hex'),
  };
}

test('requires independently generated secrets and locks down defaults', () => {
  const env = configEnv();
  expect(() => loadConfig({ ...env, EDITOR_API_KEY: '' })).toThrow('EDITOR_API_KEY');
  expect(() => loadConfig({ ...env, COOKIE_SESSION_SECRET: env.EDITOR_API_KEY })).toThrow('different');
  expect(() => loadConfig({ ...env, PARSE_MASTER_KEY_IPS: '0.0.0.0/0' })).toThrow('every address');
  expect(loadConfig(env)).toMatchObject({
    host: '127.0.0.1',
    masterKeyIps: ['127.0.0.1', '::1'],
    dashboardAllowHttp: false,
    allowClientClassCreation: false,
    editorOrigin: undefined,
  });
});

test('requires an exact HTTP(S) editor origin and accepts a bounded allowlist', () => {
  const env = configEnv();
  expect(() => loadConfig({
    ...env,
    EXPO_PUBLIC_ORDOX_EDITOR_ORIGIN: 'https://editor.example.test/preview',
  })).toThrow('EXPO_PUBLIC_ORDOX_EDITOR_ORIGIN');
  expect(loadConfig({
    ...env,
    EXPO_PUBLIC_ORDOX_EDITOR_ORIGIN: 'https://editor.example.test',
    PARSE_MASTER_KEY_IPS: '192.0.2.5, 2001:db8::/64',
  })).toMatchObject({
    editorOrigin: 'https://editor.example.test',
    masterKeyIps: ['127.0.0.1', '::1', '192.0.2.5', '2001:db8::/64'],
  });
});

test('only accepts GitHub HTTPS remotes and scopes authentication to GitHub', () => {
  expect(githubRemote('https://github.com/example/app.git')).toBe('https://github.com/example/app.git');
  expect(githubRemote('https://example.test/example/app.git')).toBeUndefined();
  expect(githubRemote('https://user@github.com/example/app.git')).toBeUndefined();
  const env = githubPushEnv('test_token');
  expect(env.GIT_CONFIG_KEY_0).toBe('http.https://github.com/.extraHeader');
  expect(env.GIT_CONFIG_VALUE_2).toBe('false');
  expect(env.GIT_TERMINAL_PROMPT).toBe('0');
});

test('Git argument execution preserves ordinary punctuation in snapshots', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ordox-template-git-test-'));
  try {
    await git(directory, ['init']);
    await git(directory, ['config', 'user.email', 'tests@example.test']);
    await git(directory, ['config', 'user.name', 'Template tests']);
    const message = 'Add "Settings" | Update preview';
    await git(directory, ['commit', '--allow-empty', '-m', message]);
    const { stdout } = await git(directory, ['log', '-1', '--format=%s']);
    expect(stdout.trim()).toBe(message);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
