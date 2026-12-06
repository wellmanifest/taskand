#!/usr/bin/env node
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, posix, relative, resolve, sep } from 'node:path';

const args = process.argv.slice(2);
const updateMode = args.includes('--generate');
const verifyOnly = args.includes('--verify');
const targetArg = args.find(a => !a.startsWith('--')) || '.';
const pkgDir = resolve(targetArg);
const catalogPath = join(pkgDir, 'proc-catalog.json');

function resolveBindingDir(relPath) {
  if (
    typeof relPath !== 'string' ||
    !relPath ||
    relPath.startsWith('/') ||
    relPath.includes('\\') ||
    posix.normalize(relPath) !== relPath ||
    relPath.split('/').includes('..')
  ) {
    throw new Error(`Nieprawidłowa ścieżka procesu w katalogu: ${relPath}`);
  }
  return join(pkgDir, relPath);
}

// Lista procesów jest wyprowadzana z systemu plików. Ręczna lista czterech
// wpisów po cichu wyrzucała z katalogu procesy dodane później.
function discoverProcs(root) {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name === 'proc.yaml') {
        const uri = /^uri:\s*(\S+)\s*$/m.exec(readFileSync(full, 'utf8'))?.[1];
        const relPath = relative(root, dir).split(sep).join('/');
        if (uri && relPath.startsWith('proc/')) found.push({ uri, path: relPath });
      }
    }
  };
  const procRoot = join(root, 'proc');
  if (existsSync(procRoot)) walk(procRoot);
  return found.sort((left, right) => left.path.localeCompare(right.path));
}

if (updateMode || (!verifyOnly && !existsSync(catalogPath))) {
  const procs = discoverProcs(pkgDir);
  if (existsSync(catalogPath)) {
    const previous = JSON.parse(readFileSync(catalogPath, 'utf8')).bindings || [];
    const discovered = new Set(procs.map(p => p.path));
    const missing = previous.filter(b => !discovered.has(b.path));
    if (missing.length > 0) {
      console.error('✗ Odmowa zapisu katalogu: skan nie zawiera wiązań ' + missing.map(b => b.path).join(', '));
      process.exit(2);
    }
  }
  const catalog = {
    version: 1,
    standard: 'taskand-v1.0',
    generatedAt: new Date().toISOString(),
    bindings: procs.map(p => {
      const procDir = resolveBindingDir(p.path);
      const binContent = readFileSync(join(procDir, 'bin.mjs'));
      const yamlContent = readFileSync(join(procDir, 'proc.yaml'));
      const testContent = readFileSync(join(procDir, 'test.mjs'));
      return {
        uri: p.uri,
        path: p.path,
        binSha256: createHash('sha256').update(binContent).digest('hex'),
        yamlSha256: createHash('sha256').update(yamlContent).digest('hex'),
        testSha256: createHash('sha256').update(testContent).digest('hex')
      };
    })
  };
  writeFileSync(catalogPath, JSON.stringify(catalog, null, 2) + '\n');
  console.log('✓ proc-catalog.json zaktualizowany (' + procs.length + ' procesów)');
  process.exit(0);
}

// Tryb weryfikacji hashy
try {
  const catalog = JSON.parse(readFileSync(catalogPath, 'utf8'));
  let errCount = 0;

  for (const b of catalog.bindings) {
    const procDir = resolveBindingDir(b.path);
    const binFile = join(procDir, 'bin.mjs');
    const yamlFile = join(procDir, 'proc.yaml');
    const testFile = join(procDir, 'test.mjs');
    if (!existsSync(binFile) || !existsSync(yamlFile) || (b.testSha256 && !existsSync(testFile))) {
      console.error(`Brak pliku w wiązaniu: ${b.path}`);
      errCount++;
      continue;
    }
    const curBinHash = createHash('sha256').update(readFileSync(binFile)).digest('hex');
    const curYamlHash = createHash('sha256').update(readFileSync(yamlFile)).digest('hex');

    if (curBinHash !== b.binSha256) {
      console.error(`Błąd hash dla ${b.uri} bin.mjs: oczekiwano ${b.binSha256}, otrzymano ${curBinHash}`);
      errCount++;
    }
    if (curYamlHash !== b.yamlSha256) {
      console.error(`Błąd hash dla ${b.uri} proc.yaml: oczekiwano ${b.yamlSha256}, otrzymano ${curYamlHash}`);
      errCount++;
    }
    if (b.testSha256) {
      const curTestHash = createHash('sha256').update(readFileSync(testFile)).digest('hex');
      if (curTestHash !== b.testSha256) {
        console.error(`Błąd hash dla ${b.uri} test.mjs: oczekiwano ${b.testSha256}, otrzymano ${curTestHash}`);
        errCount++;
      }
    }
  }

  if (errCount > 0) {
    console.error(`✗ Weryfikacja katalogu nie powiodła się: ${errCount} błędów.`);
    process.exit(1);
  }

  console.log(`catalog ✓ (${catalog.bindings.length} procesów zweryfikowanych pomyślnie)`);
  process.exit(0);
} catch (e) {
  console.error('Błąd odczytu katalogu:', e.message);
  process.exit(1);
}
