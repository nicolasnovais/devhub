import { useMemo } from 'react';
import { detectSeparator, parseCsv } from '../csv.ts';
import { extOf } from '../paths.ts';

export function CsvTable({ path, text }: { path: string; text: string }) {
  const { rows, truncated } = useMemo(() => parseCsv(text, detectSeparator(text.split('\n', 1)[0] ?? '', extOf(path))), [path, text]);
  const [head, ...body] = rows;
  if (!head) return <p className="files-msg">Arquivo vazio</p>;
  return (
    <div className="csv">
      {truncated && <div className="band info"><span>Mostrando as primeiras 5.000 linhas.</span></div>}
      <table>
        <thead><tr>{head.map((h, i) => <th key={i} role="columnheader">{h}</th>)}</tr></thead>
        <tbody>{body.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
