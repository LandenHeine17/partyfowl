// Optional AI via the locally logged-in `claude` CLI (headless `claude -p`).
// Every caller must have a non-AI fallback: these methods return null on any failure.

import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

const CLAUDE_BIN = process.env.PARTYFOWL_CLAUDE_BIN || 'claude';
const MODEL = process.env.PARTYFOWL_AI_MODEL || 'haiku';

export class Ai {
  available = false;

  async detect(): Promise<boolean> {
    if (process.env.PARTYFOWL_NO_AI) return (this.available = false);
    const out = await run(CLAUDE_BIN, ['--version'], 10_000);
    this.available = out !== null;
    return this.available;
  }

  /** Ask for plain text. Returns null on error or timeout. */
  async text(prompt: string, timeoutMs = 30_000): Promise<string | null> {
    if (!this.available) return null;
    const out = await run(
      CLAUDE_BIN,
      [
        '-p', prompt,
        '--output-format', 'text',
        '--model', MODEL,
        '--tools', '',
        '--no-session-persistence',
        '--strict-mcp-config',
      ],
      timeoutMs,
    );
    return out?.trim() || null;
  }

  /** Ask for a JSON array of strings, e.g. a batch of prompts. */
  async list(prompt: string, count: number, timeoutMs = 45_000): Promise<string[] | null> {
    const out = await this.text(
      `${prompt}\n\nReply with ONLY a JSON array of exactly ${count} strings. No commentary, no code fences.`,
      timeoutMs,
    );
    if (!out) return null;
    const start = out.indexOf('[');
    const end = out.lastIndexOf(']');
    if (start < 0 || end <= start) return null;
    try {
      const parsed = JSON.parse(out.slice(start, end + 1));
      if (!Array.isArray(parsed)) return null;
      const items = parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((s) => s.trim());
      return items.length >= count ? items.slice(0, count) : null;
    } catch {
      return null;
    }
  }
}

function run(cmd: string, args: string[], timeoutMs: number): Promise<string | null> {
  return new Promise((resolve) => {
    let stdout = '';
    let settled = false;
    const done = (v: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(v);
    };
    let child;
    try {
      // Run outside the project so no project CLAUDE.md / settings get pulled in.
      child = spawn(cmd, args, { cwd: tmpdir(), stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return resolve(null);
    }
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      done(null);
    }, timeoutMs);
    child.stdout.on('data', (d) => (stdout += d));
    child.on('error', () => done(null));
    child.on('close', (code) => done(code === 0 ? stdout : null));
  });
}
