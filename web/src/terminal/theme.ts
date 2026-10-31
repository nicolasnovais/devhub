import type { ShellId } from '../../../shared/types.ts';

export const XTERM_THEME = {
  background: '#050205', foreground: '#f1ecee', cursor: '#fcee0a', cursorAccent: '#050205', selectionBackground: 'rgba(252, 238, 10, 0.3)',
  black: '#07020a', red: '#ff4d6d', green: '#7ee787', yellow: '#fcee0a', blue: '#5ab0ff', magenta: '#ff7edb', cyan: '#00e5f5', white: '#d9d2d5',
  brightBlack: '#8a8086', brightRed: '#ff8099', brightGreen: '#a5f3ab', brightYellow: '#fff56b', brightBlue: '#8ccaff', brightMagenta: '#ffa6e8', brightCyan: '#6ff4ff', brightWhite: '#ffffff',
};

export const SHELL_LABEL: Record<ShellId, string> = { powershell: 'Windows PowerShell', pwsh: 'PowerShell 7', gitbash: 'Git Bash' };
