import * as os from 'os';
import * as path from 'path';
import { searchSoftwareFiles, type SearchResult } from './fileSearch';
import { executeCli, type CliResult } from './cliExecutor';
import { createLogger } from '../log/logger';

const log = createLogger('tools');

// Software-specific knowledge: what to search for and what CLI commands are available
type SoftwareProfile = {
  name: string;
  keywords: string[];              // title bar keywords to match
  searchPaths: string[];           // directories to search for config/project files
  searchPatterns: string[];        // file patterns to find
  cliCommands?: CliCommand[];      // CLI commands that can provide more info
};

type CliCommand = {
  name: string;
  description: string;
  command: string;
  args: string[];
  timeout?: number;
};

// Common user directories
const HOME = os.homedir();
const DESKTOP = path.join(HOME, 'Desktop');
const DOCUMENTS = path.join(HOME, 'Documents');
const DOWNLOADS = path.join(HOME, 'Downloads');

// Software profiles - map detected software to useful context
const SOFTWARE_PROFILES: SoftwareProfile[] = [
  {
    name: 'VSCode',
    keywords: ['visual studio code', 'vscode', '.vscode'],
    searchPaths: [DESKTOP, DOCUMENTS, HOME],
    searchPatterns: ['.vscode/**', '*.vscodeignore', 'tsconfig.json', 'package.json'],
    cliCommands: [
      { name: 'code-version', description: 'VS Code version', command: 'code', args: ['--version'] },
      { name: 'list-extensions', description: 'Installed extensions', command: 'code', args: ['--list-extensions'] },
    ],
  },
  {
    name: 'Chrome',
    keywords: ['google chrome', 'chrome'],
    searchPaths: [
      path.join(HOME, 'AppData', 'Local', 'Google', 'Chrome', 'User Data', 'Default'),
    ],
    searchPatterns: ['Bookmarks', 'Preferences', 'History'],
    cliCommands: [
      { name: 'chrome-profile', description: 'Chrome profile info', command: 'dir', args: ['/s', '/b', path.join(HOME, 'AppData', 'Local', 'Google', 'Chrome', 'User Data')], timeout: 5000 },
    ],
  },
  {
    name: 'Firefox',
    keywords: ['firefox', 'mozilla'],
    searchPaths: [
      path.join(HOME, 'AppData', 'Roaming', 'Mozilla', 'Firefox', 'Profiles'),
    ],
    searchPatterns: ['prefs.js', 'places.sqlite', 'handlers.json'],
  },
  {
    name: 'Word',
    keywords: ['microsoft word', 'word'],
    searchPaths: [DESKTOP, DOCUMENTS, DOWNLOADS],
    searchPatterns: ['*.docx', '*.doc', '*.dotx'],
    cliCommands: [
      { name: 'recent-docs', description: 'Recent Word documents', command: 'powershell', args: ['-Command', `Get-ChildItem "${DOCUMENTS}" -Filter *.docx -Recurse | Sort-Object LastWriteTime -Descending | Select-Object -First 10 FullName,LastWriteTime | Format-Table -AutoSize`], timeout: 8000 },
    ],
  },
  {
    name: 'Excel',
    keywords: ['microsoft excel', 'excel'],
    searchPaths: [DESKTOP, DOCUMENTS, DOWNLOADS],
    searchPatterns: ['*.xlsx', '*.xls', '*.xlsm', '*.csv'],
    cliCommands: [
      { name: 'recent-sheets', description: 'Recent Excel files', command: 'powershell', args: ['-Command', `Get-ChildItem "${DOCUMENTS}" -Include *.xlsx,*.csv -Recurse | Sort-Object LastWriteTime -Descending | Select-Object -First 10 FullName,LastWriteTime | Format-Table -AutoSize`], timeout: 8000 },
    ],
  },
  {
    name: 'PowerPoint',
    keywords: ['microsoft powerpoint', 'powerpoint', 'ppt'],
    searchPaths: [DESKTOP, DOCUMENTS, DOWNLOADS],
    searchPatterns: ['*.pptx', '*.ppt'],
  },
  {
    name: 'Photoshop',
    keywords: ['photoshop', 'ps'],
    searchPaths: [DESKTOP, DOCUMENTS, DOWNLOADS],
    searchPatterns: ['*.psd', '*.psb', '*.xcf'],
    cliCommands: [
      { name: 'adobe-modules', description: 'Adobe modules', command: 'powershell', args: ['-Command', 'Get-ChildItem "C:\\Program Files\\Adobe" -Directory | Select-Object Name | Format-Table -AutoSize'], timeout: 5000 },
    ],
  },
  {
    name: 'Blender',
    keywords: ['blender'],
    searchPaths: [DESKTOP, DOCUMENTS, DOWNLOADS],
    searchPatterns: ['*.blend', '*.blend1', '*.obj', '*.fbx'],
    cliCommands: [
      { name: 'blender-version', description: 'Blender version', command: 'blender', args: ['--version'], timeout: 5000 },
    ],
  },
  {
    name: 'GIMP',
    keywords: ['gimp'],
    searchPaths: [DESKTOP, DOCUMENTS, DOWNLOADS],
    searchPatterns: ['*.xcf', '*.xcf.gz'],
    cliCommands: [
      { name: 'gimp-version', description: 'GIMP version', command: 'gimp', args: ['--version'], timeout: 5000 },
    ],
  },
  {
    name: 'FileExplorer',
    keywords: ['文件资源管理器', 'file explorer', 'explorer'],
    searchPaths: [DESKTOP, DOCUMENTS, DOWNLOADS],
    searchPatterns: ['*'],
    cliCommands: [
      { name: 'disk-usage', description: 'Disk usage', command: 'powershell', args: ['-Command', 'Get-PSDrive -PSProvider FileSystem | Select-Object Name,@{N="Used(GB)";E={[math]::Round($_.Used/1GB,2)}},@{N="Free(GB)";E={[math]::Round($_.Free/1GB,2)}} | Format-Table -AutoSize'], timeout: 5000 },
    ],
  },
  {
    name: 'Terminal',
    keywords: ['terminal', 'cmd', 'powershell', 'windows terminal', 'wt'],
    searchPaths: [HOME],
    searchPatterns: ['.bashrc', '.zshrc', 'powershell_profile.ps1', '.gitconfig'],
    cliCommands: [
      { name: 'env-info', description: 'Environment info', command: 'powershell', args: ['-Command', 'Write-Output "OS: $([System.Environment]::OSVersion)"; Write-Output "PS: $($PSVersionTable.PSVersion)"; Write-Output "Shell: $env:SHELL"'], timeout: 5000 },
    ],
  },
  {
    name: 'Git',
    keywords: ['git', 'github', 'gitkraken', 'sourcetree'],
    searchPaths: [HOME, DESKTOP, DOCUMENTS],
    searchPatterns: ['.gitconfig', '.gitignore', '.ssh/*'],
    cliCommands: [
      { name: 'git-version', description: 'Git version', command: 'git', args: ['--version'] },
      { name: 'git-repos', description: 'Recent git repos', command: 'powershell', args: ['-Command', `Get-ChildItem "${HOME}" -Directory -Recurse -Depth 2 -Filter .git -ErrorAction SilentlyContinue | Select-Object -First 10 @{N="Repo";E={$_.Parent.FullName}} | Format-Table -AutoSize`], timeout: 8000 },
    ],
  },
];

// Detect software from window title
function detectSoftware(windowTitle: string): SoftwareProfile | undefined {
  const lower = windowTitle.toLowerCase();
  for (const profile of SOFTWARE_PROFILES) {
    for (const keyword of profile.keywords) {
      if (lower.includes(keyword)) {
        return profile;
      }
    }
  }
  return undefined;
}

export type ToolContext = {
  software: string;
  files: SearchResult[];
  cliOutputs: CliResult[];
};

// Main function: gather context for detected software
export async function gatherSoftwareContext(
  windowTitle: string,
): Promise<ToolContext | null> {
  const profile = detectSoftware(windowTitle);
  if (!profile) {
    log.info('No software profile matched for:', windowTitle);
    return null;
  }

  log.info('Matched software:', profile.name);

  // Run file search and CLI commands in parallel
  const [files, cliOutputs] = await Promise.all([
    searchSoftwareFiles(profile.name, profile.searchPaths, profile.searchPatterns),
    runCliCommands(profile.cliCommands ?? []),
  ]);

  log.info(`Found ${files.length} files, ${cliOutputs.length} CLI outputs`);
  return { software: profile.name, files, cliOutputs };
}

// Run multiple CLI commands in parallel
async function runCliCommands(commands: CliCommand[]): Promise<CliResult[]> {
  const results = await Promise.all(
    commands.map(cmd =>
      executeCli(cmd.command, cmd.args, { timeout: cmd.timeout ?? 10000 })
    )
  );
  return results.filter(r => r.exitCode === 0 && r.stdout.trim().length > 0);
}

// Format tool context — quality-first, no hard truncation
// Strategy: short paths, dedup, strip formatting noise, sort by relevance
export function formatToolContext(context: ToolContext): string {
  const parts: string[] = [];

  parts.push(`\n[System:${context.software}]`);

  // Files — deduplicate by name, group by extension
  if (context.files.length > 0) {
    const files = deduplicateFiles(context.files);
    parts.push('Files:');
    for (const file of files) {
      const shortPath = shortenPath(file.path);
      const tag = file.isDir ? 'd' : 'f';
      parts.push(` ${tag} ${shortPath}`);
    }
  }

  // CLI outputs — strip formatting noise, keep raw data
  if (context.cliOutputs.length > 0) {
    for (const output of context.cliOutputs) {
      const label = output.command.split(' ')[0];
      const cleaned = cleanCliOutput(output.stdout);
      if (!cleaned) continue;
      parts.push(`\n ${label}: ${cleaned}`);
    }
  }

  return parts.join('');
}

// Deduplicate files: keep latest per filename, max 10 results
function deduplicateFiles(files: SearchResult[]): SearchResult[] {
  const byName = new Map<string, SearchResult>();
  for (const f of files) {
    const existing = byName.get(f.name);
    if (!existing || f.size > existing.size) {
      byName.set(f.name, f);
    }
  }
  return Array.from(byName.values()).slice(0, 10);
}

// Strip PowerShell formatting noise (headers, separators, blank lines)
function cleanCliOutput(stdout: string): string {
  return stdout
    .split('\n')
    .filter(line => {
      const t = line.trim();
      if (!t) return false;
      if (/^[-=]+$/.test(t)) return false;           // separator lines
      if (/^\s*\.{3,}\s*$/.test(t)) return false;    // dotted lines
      if (t.startsWith('Name ')) return false;        // PS table header
      return true;
    })
    .join('\n')
    .trim();
}

// Shorten path: keep last 2 segments + home shortcut
function shortenPath(fullPath: string): string {
  const normalized = fullPath.replace(/\\/g, '/');
  const segments = normalized.split('/').filter(Boolean);
  if (segments.length <= 2) return normalized;
  const last2 = segments.slice(-2).join('/');
  const home = HOME.replace(/\\/g, '/');
  if (normalized.startsWith(home)) {
    return '~/' + last2;
  }
  return '.../' + last2;
}

// Export profiles for external use
export { SOFTWARE_PROFILES, detectSoftware };
