import { useState } from 'react';
import { rawUrl } from '../../lib/api.ts';
import { baseName } from '../paths.ts';

export function ImageView({ path }: { path: string }) {
  const [scale, setScale] = useState(1);
  return (
    <div
      className="img-stage"
      data-testid="image-stage"
      tabIndex={0}
      onWheel={(e) => setScale((s) => Math.min(16, Math.max(0.1, s * (e.deltaY < 0 ? 1.15 : 1 / 1.15))))}
      onKeyDown={(e) => { if (e.key === '0') setScale(1); }}
    >
      <img src={rawUrl(path)} alt={baseName(path)} style={{ transform: `scale(${Math.round(scale * 100) / 100})` }} draggable={false} />
      <span className="img-zoom">{Math.round(scale * 100)}% · roda do mouse para zoom, 0 para ajustar</span>
    </div>
  );
}
