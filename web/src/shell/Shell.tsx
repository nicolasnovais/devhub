import { Jarvis } from '../jarvis/Jarvis.tsx';
import { CommandPalette } from '../actions/CommandPalette.tsx';
import { useFileActions } from '../files/actions.ts';
import { Toasts } from '../notify/Toasts.tsx';
import { useProjectActions } from '../projects/actions.ts';
import { Desktop } from '../wm/Desktop.tsx';
import { ConnectionOverlay } from './ConnectionOverlay.tsx';
import { Dock } from './Dock.tsx';
import { useCoreActions, useShortcuts } from './shortcuts.ts';
import { Sweep } from './Sweep.tsx';
import { Topbar } from './Topbar.tsx';

export function Shell() {
  useShortcuts();
  useCoreActions();
  useProjectActions();
  useFileActions();
  return (
    <div className="shell">
      <Topbar />
      <Dock />
      <Desktop />
      <Sweep />
      <Toasts />
      <CommandPalette />
      <Jarvis />
      <ConnectionOverlay />
    </div>
  );
}
