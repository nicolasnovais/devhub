import { useEffect } from 'react';
import { openApp } from '../shell/transitions.ts';
import { useProfile } from './store.ts';

export function LevelChip() {
  const profile = useProfile((s) => s.profile);
  useEffect(() => {
    void useProfile.getState().load();
  }, []);
  if (!profile) return null;
  return <button className="chip" aria-label={`Perfil: nível ${profile.level}, ${profile.rank}`} onClick={() => openApp('perfil')}>NV <b>{profile.level}</b> {profile.rank}</button>;
}
