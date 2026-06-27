import { execFile } from 'child_process';
import { promisify } from 'util';
import { createLogger } from '../log/logger';

const execFileAsync = promisify(execFile);
const log = createLogger('cli');

export type CliResult = {
  command: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  timedOut: boolean;
};

type CliOptions = {
  timeout?: number;   // ms, default 10000
  maxOutput?: number; // max chars of stdout+stderr, default 4000
  cwd?: string;
  env?: Record<string, string>;
};

// Execute a CLI command with timeout and output limiting
export async function executeCli(
  command: string,
  args: string[],
  options: CliOptions = {},
): Promise<CliResult> {
  const timeout = options.timeout ?? 10000;
  const maxOutput = options.maxOutput ?? 4000;

  log.info('Running:', command, args.join(' '));

  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      timeout,
      maxBuffer: maxOutput * 2,
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      windowsHide: true,
    });

    const result: CliResult = {
      command: `${command} ${args.join(' ')}`,
      stdout: stdout.slice(0, maxOutput),
      stderr: stderr.slice(0, maxOutput),
      exitCode: 0,
      timedOut: false,
    };
    log.info('Success, stdout length:', result.stdout.length);
    return result;
  } catch (err: unknown) {
    const e = err instanceof Error ? err : new Error(String(err));
    const execErr = e as NodeJS.ErrnoException & { stdout?: string; stderr?: string; killed?: boolean };
    const timedOut = execErr.killed === true || execErr.code === 'ETIMEDOUT';
    const result: CliResult = {
      command: `${command} ${args.join(' ')}`,
      stdout: (execErr.stdout ?? '').slice(0, maxOutput),
      stderr: (execErr.stderr ?? e.message ?? '').slice(0, maxOutput),
      exitCode: execErr.code ?? 1,
      timedOut,
    };
    log.info('Failed, exitCode:', result.exitCode, 'timedOut:', timedOut);
    return result;
  }
}
