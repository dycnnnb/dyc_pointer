import * as fs from 'fs';
import * as path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { createLogger } from '../log/logger';

const execFileAsync = promisify(execFile);
const log = createLogger('fileSearch');

// FF.exe (FastFileFinder) is ~30% faster than single-threaded Node.js
// recursive directory traversal on Windows. We use it when available.
const FF_PATH = path.join(__dirname, '../../开源项目/FF.exe');

export type SearchResult = {
  path: string;
  name: string;
  isDir: boolean;
  size: number;
};

type SearchOptions = {
  root: string;
  patterns: string[];       // glob patterns like "*.config", "settings.*"
  maxDepth?: number;        // max recursion depth (default 5)
  maxResults?: number;      // max results to return (default 30)
  includeDirs?: boolean;    // include directories in results
  onlyNames?: boolean;      // match against dir/file names only (faster)
};

// Convert simple glob pattern to regex
// Supports: *, ?, ** (multi-level wildcard)
function globToRegex(pattern: string): RegExp {
  let regexStr = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&') // escape special regex chars
    .replace(/\*\*/g, '{{GLOBSTAR}}')       // placeholder for **
    .replace(/\*/g, '[^/]*')                // * matches within one segment
    .replace(/\?/g, '[^/]')                 // ? matches single char
    .replace(/\{\{GLOBSTAR\}\}/g, '.*');    // ** matches across segments
  return new RegExp(`^${regexStr}$`, 'i');
}

// Check if a filename matches any of the patterns
function matchesPatterns(name: string, regexes: RegExp[]): boolean {
  return regexes.some(re => re.test(name));
}

// FF.exe is available on Windows and much faster than Node.js recursion.
// It supports DOS wildcards natively and runs multi-threaded.
async function searchWithFF(options: Required<SearchOptions>): Promise<SearchResult[] | null> {
  if (process.platform !== 'win32') return null;
  if (!fs.existsSync(FF_PATH)) return null;

  const results: SearchResult[] = [];
  // FF.exe args: -path <dir> [-includedir] [-nostats] pattern*
  const args = ['-path', options.root, '-nostats'];
  if (options.includeDirs) args.push('-includedir');
  // FF.exe uses DOS wildcards; our patterns are already DOS-style globs
  for (const p of options.patterns) {
    args.push(p);
  }

  try {
    const { stdout } = await execFileAsync(FF_PATH, args, {
      timeout: 5000,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
    });

    const lines = stdout.split('\n').filter(l => l.trim());
    for (const line of lines) {
      if (results.length >= options.maxResults) break;
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('Search') || trimmed.startsWith('Total')) continue;
      try {
        const stat = fs.statSync(trimmed);
        results.push({
          path: trimmed,
          name: path.basename(trimmed),
          isDir: stat.isDirectory(),
          size: stat.isFile() ? stat.size : 0,
        });
      } catch {
        // Skip inaccessible files
      }
    }
    log.info(`FF.exe found ${results.length} results`);
    return results;
  } catch (err) {
    log.debug('FF.exe failed, falling back to Node.js:', (err as Error).message);
    return null;
  }
}

// Fast recursive directory walk (fallback when FF.exe is unavailable)
async function walkDir(
  dir: string,
  regexes: RegExp[],
  options: Required<SearchOptions>,
  results: SearchResult[],
  currentDepth: number,
): Promise<void> {
  if (results.length >= options.maxResults) return;
  if (currentDepth > options.maxDepth) return;

  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return; // skip inaccessible directories
  }

  for (const entry of entries) {
    if (results.length >= options.maxResults) return;

    const fullPath = path.join(dir, entry.name);
    const isDir = entry.isDirectory();

    // Check name match
    if (matchesPatterns(entry.name, regexes)) {
      let size = 0;
      if (!isDir) {
        try {
          const stat = await fs.promises.stat(fullPath);
          size = stat.size;
        } catch { /* ignore */ }
      }
      results.push({
        path: fullPath,
        name: entry.name,
        isDir,
        size,
      });
    }

    // Recurse into directories
    if (isDir && currentDepth < options.maxDepth) {
      // Skip common uninteresting directories
      const skipDirs = new Set([
        'node_modules', '.git', '.svn', '__pycache__',
        '.DS_Store', 'Thumbs.db', '$Recycle.Bin',
        'AppData\\Local\\Temp', 'Temp',
      ]);
      if (!skipDirs.has(entry.name)) {
        await walkDir(fullPath, regexes, options, results, currentDepth + 1);
      }
    }
  }
}

// Main search function — tries FF.exe first, falls back to Node.js walk
export async function searchFiles(options: SearchOptions): Promise<SearchResult[]> {
  const opts: Required<SearchOptions> = {
    root: options.root,
    patterns: options.patterns,
    maxDepth: options.maxDepth ?? 5,
    maxResults: options.maxResults ?? 30,
    includeDirs: options.includeDirs ?? true,
    onlyNames: options.onlyNames ?? true,
  };

  log.info('Searching', opts.root, 'for', opts.patterns.join(', '));
  const start = Date.now();

  // Try FF.exe first (much faster on Windows)
  const ffResults = await searchWithFF(opts);
  if (ffResults !== null) {
    log.info(`FF.exe completed in ${Date.now() - start}ms`);
    return ffResults;
  }

  // Fallback: Node.js recursive walk
  const regexes = opts.patterns.map(globToRegex);
  const results: SearchResult[] = [];
  await walkDir(opts.root, regexes, opts, results, 0);

  log.info(`Node.js walk found ${results.length} results in ${Date.now() - start}ms`);
  return results;
}

// Search for software-specific files (configs, project files, etc.)
export async function searchSoftwareFiles(
  softwareName: string,
  searchPaths: string[],
  patterns: string[],
): Promise<SearchResult[]> {
  const allResults: SearchResult[] = [];

  for (const searchRoot of searchPaths) {
    try {
      const stat = await fs.promises.stat(searchRoot);
      if (!stat.isDirectory()) continue;
    } catch {
      continue;
    }

    const results = await searchFiles({
      root: searchRoot,
      patterns,
      maxDepth: 3,
      maxResults: 10,
    });
    allResults.push(...results);
  }

  // Deduplicate by path
  const seen = new Set<string>();
  return allResults.filter(r => {
    if (seen.has(r.path)) return false;
    seen.add(r.path);
    return true;
  });
}
