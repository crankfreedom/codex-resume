import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('..', import.meta.url));
const packagePath = join(project, 'package.json');
const releaseDirectory = join(project, 'release');
const cleanupPath = join(releaseDirectory, '.r2-cleanup.json');
const bucket = 'codex-resume-updates';
const [mode, option, ...extra] = process.argv.slice(2);
const dryRun = mode === 'publish' && option === '--dry-run';
const releaseVersion = /^\d+\.\d+\.\d+$/;

function run(command: string, ...args: string[]) {
  // 所有命令、路径和参数均由脚本生成，版本号只允许数字和点。
  const result = spawnSync([command, ...args].join(' '), { cwd: project, shell: true, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} 执行失败（${result.status ?? result.signal}）`);
}

function versionParts(version: string) {
  if (!releaseVersion.test(version)) throw new Error(`发布版本必须为 x.y.z，实际为 ${version}`);
  return version.split('.').map(Number);
}

function compareVersions(left: string, right: string) {
  const rightParts = versionParts(right);
  for (const [index, part] of versionParts(left).entries()) {
    const difference = part - rightParts[index]!;
    if (difference) return difference;
  }
  return 0;
}

function nextPatch(version: string) {
  const [major, minor, patch] = versionParts(version);
  return `${major}.${minor}.${patch! + 1}`;
}

function installerName(version: string) { return `Codex-Resume-${version}-Setup.exe`; }

async function remoteFile(feed: string, name: string, method: 'GET' | 'HEAD') {
  const response = await fetch(new URL(name, feed), { method, cache: 'no-store', signal: AbortSignal.timeout(30000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`无法读取 R2 上的 ${name}（HTTP ${response.status}）`);
  return response;
}

async function remoteVersion(feed: string) {
  const response = await remoteFile(feed, 'latest.yml', 'GET');
  if (!response) return null;
  const version = /^version:\s*(.+)$/m.exec(await response.text())?.[1]?.trim() ?? '';
  versionParts(version);
  return version;
}

async function availableVersion(feed: string, version: string, occupied: string[] = []) {
  while (true) {
    const name = installerName(version);
    const existing = await Promise.all([remoteFile(feed, name, 'HEAD'), remoteFile(feed, `${name}.blockmap`, 'HEAD')]);
    if (!existing.some(Boolean)) return version;
    occupied.push(version);
    console.log(`R2 已有 ${version} 的文件，继续检查下一版本。`);
    version = nextPatch(version);
  }
}

async function verifyBuild(output: string, version: string) {
  const name = installerName(version);
  const installer = join(output, name);
  const manifest = await readFile(join(output, 'latest.yml'), 'utf8');
  const installerSize = (await stat(installer)).size;
  const blockmapSize = (await stat(join(output, `${name}.blockmap`))).size;
  const hash = createHash('sha512');
  for await (const chunk of createReadStream(installer)) hash.update(chunk);
  const digest = hash.digest('base64');
  const contains = (line: string) => manifest.split(/\r?\n/).includes(line);
  if (!installerSize || !blockmapSize || !contains(`version: ${version}`) || !contains(`path: ${name}`)
    || !contains(`  - url: ${name}`) || !contains(`    size: ${installerSize}`)
    || !contains(`    sha512: ${digest}`) || !contains(`sha512: ${digest}`)) {
    throw new Error('安装包、差分索引或 latest.yml 校验失败');
  }
  return { manifest, installerSize, blockmapSize };
}

function upload(output: string, name: string, type: string, cacheControl: string) {
  run('wrangler', 'r2', 'object', 'put', `${bucket}/${name}`, '--remote', '--file',
    relative(project, join(output, name)), '--content-type', type, '--cache-control', `"${cacheControl}"`);
}

async function trackReleases(versions: string[]) {
  const recorded = await readFile(cleanupPath, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return '[]';
    throw error;
  });
  const pending = new Set<string>([...JSON.parse(recorded), ...versions]);
  for (const version of pending) versionParts(version);
  await writeFile(cleanupPath, JSON.stringify([...pending]) + '\n');
  return pending;
}

async function cleanOldReleases(feed: string, current: string, pending: Set<string>) {
  for (const version of pending) {
    if (compareVersions(version, current) >= 0) continue;
    const installer = installerName(version);
    try {
      for (const file of [installer, `${installer}.blockmap`]) {
        if (await remoteFile(feed, file, 'HEAD')) run('wrangler', 'r2', 'object', 'delete', `${bucket}/${file}`, '--remote');
      }
      pending.delete(version);
      console.log(`已清理 R2 旧版 ${version} 的安装包和差分索引。`);
    } catch (error) {
      console.warn(`新版已发布，旧版 ${version} 清理失败，下次发布会重试：${(error as Error).message}`);
    }
  }
  await writeFile(cleanupPath, JSON.stringify([...pending]) + '\n');
}

async function release() {
  if (!['pack', 'publish'].includes(mode ?? '') || (option && !dryRun) || extra.length) {
    throw new Error('用法：npm run pack 或 npm run publish [-- --dry-run]');
  }
  if (process.platform !== 'win32') throw new Error('请在 Windows 上构建 codex-resume 的 NSIS 安装包');
  const packageText = await readFile(packagePath, 'utf8');
  const config = JSON.parse(packageText);
  const feed: string = config.build.publish.url;
  const current: string = config.version;
  versionParts(current);
  const online = mode === 'publish' ? await remoteVersion(feed) : null;
  const occupied: string[] = [];
  const version = mode === 'pack' ? current : await availableVersion(feed,
    nextPatch(online && compareVersions(online, current) > 0 ? online : current), occupied);
  const output = mode === 'pack' ? releaseDirectory : join(releaseDirectory, version);

  run('pnpm', 'build');
  run('pnpm', 'install:electron');
  run('pnpm', 'exec', 'electron-builder', '--win', 'nsis', '--x64', '--publish', 'never',
    `--config.extraMetadata.version=${version}`, `--config.directories.output=${relative(project, output)}`);
  const name = installerName(version);
  const { manifest, installerSize, blockmapSize } = await verifyBuild(output, version);
  console.log(`安装包已生成：${join(output, name)}`);
  if (mode === 'pack' || dryRun) return;

  if (await availableVersion(feed, version) !== version) throw new Error('该版本已存在，请重新运行发布命令');
  const pending = await trackReleases(online ? [online, ...occupied, version] : [...occupied, version]);
  const immutable = 'public, max-age=31536000, immutable';
  upload(output, name, 'application/octet-stream', immutable);
  upload(output, `${name}.blockmap`, 'application/octet-stream', immutable);
  const uploaded = await Promise.all([remoteFile(feed, name, 'HEAD'), remoteFile(feed, `${name}.blockmap`, 'HEAD')]);
  if (Number(uploaded[0]?.headers.get('content-length')) !== installerSize
    || Number(uploaded[1]?.headers.get('content-length')) !== blockmapSize) {
    throw new Error('R2 文件大小和本地构建不一致，版本清单未更新');
  }
  if (await remoteVersion(feed) !== online) throw new Error('线上版本已变动，请重新运行发布命令');
  upload(output, 'latest.yml', 'application/yaml', 'no-store');
  const published = await remoteFile(feed, 'latest.yml', 'GET');
  if ((await published?.text()) !== manifest) throw new Error('请核对 R2 上的版本清单，线上内容与本地不一致');

  const latestPackageText = await readFile(packagePath, 'utf8');
  if (JSON.parse(latestPackageText).version === current) {
    await writeFile(packagePath, latestPackageText.replace(/("version"\s*:\s*")[^"]+(")/,
      (_, before, after) => `${before}${version}${after}`));
  } else {
    console.log('package.json 版本已由其他操作改动，请核对本地版本。');
  }
  console.log(`已发布：${new URL(name, feed)}`);
  await cleanOldReleases(feed, version, pending);
}

await mkdir(releaseDirectory, { recursive: true });
const lockPath = join(releaseDirectory, '.release.lock');
let lock;
try {
  lock = await open(lockPath, 'wx');
  await release();
} catch (error) {
  console.error(!lock && (error as NodeJS.ErrnoException).code === 'EEXIST'
    ? '另一个打包或发布命令正在运行。' : (error as Error).message);
  process.exitCode = 1;
} finally {
  if (lock) {
    await lock.close();
    await unlink(lockPath);
  }
}
