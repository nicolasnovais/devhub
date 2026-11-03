import { rawUrl } from '../../lib/api.ts';
import { baseName } from '../paths.ts';

export const PdfView = ({ path }: { path: string }) => <iframe className="pdf" title={baseName(path)} src={rawUrl(path)} />;
