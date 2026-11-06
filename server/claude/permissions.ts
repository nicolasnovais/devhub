/** Tools that read without changing anything run without asking. */
export const AUTO_TOOLS = ['Read', 'Glob', 'Grep', 'TodoWrite', 'WebSearch', 'WebFetch'];
/** Claude Code picks one of these to run a command. */
export const SHELL_TOOLS = ['Bash', 'PowerShell'];
/** Only file edits may be approved for a whole chat. A command is always shown again. */
export const CHAT_TOOLS = new Set(['Edit', 'Write']);

type Input = Record<string, unknown>;
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** `summary` fits one line; `detail` is everything the user must see before approving. */
export function describeTool(name: string, input: Input): { summary: string; detail: string } {
  const path = text(input.file_path);
  if (SHELL_TOOLS.includes(name)) return { summary: text(input.command).split('\n')[0], detail: text(input.command) };
  if (name === 'Edit') return { summary: path, detail: `${path}\n- ${text(input.old_string)}\n+ ${text(input.new_string)}` };
  if (name === 'Write') return { summary: path, detail: `${path}\n${text(input.content)}` };
  const hint = path || text(input.pattern) || text(input.query) || text(input.url);
  return { summary: hint || name, detail: JSON.stringify(input) };
}
