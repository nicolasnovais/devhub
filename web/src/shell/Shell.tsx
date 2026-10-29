import { CommandPalette } from '../actions/CommandPalette.tsx';
import { Toasts } from '../notify/Toasts.tsx';
import { Desktop } from '../wm/Desktop.tsx';
import { ConnectionOverlay } from './ConnectionOverlay.tsx';
import { Dock } from './Dock.tsx';
import { useCoreActions, useShortcuts } from './shortcuts.ts';
import { Sweep } from './Sweep.tsx';
import { Topbar } from './Topbar.tsx';

export function Shell() {
  useShortcuts();
  useCoreActions();
  return (
    <div className="shell">
      <Topbar />
      <Dock />
      <Desktop />
      <Sweep />
      <Toasts />
      <CommandPalette />
      <ConnectionOverlay />
    </div>
  );
}
