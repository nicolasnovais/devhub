import { useEffect, useMemo, useState } from 'react';
import type { Disk, HistoryRange, Sample } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { gb, mb, procRows } from '../projects/format.ts';
import { useProjects } from '../projects/store.ts';
import { Chart } from '../telemetry/Chart.tsx';
import { useTelemetry } from '../telemetry/store.ts';

const RANGES: { id: HistoryRange; label: string }[] = [
  { id: '5m', label: '5 min' },
  { id: '1h', label: '1 h' },
  { id: '24h', label: '24 h' },
];
const CYAN = '#00e5f5';
const YELLOW = '#fcee0a';
const gbn = (b: number) => (b / 1024 ** 3).toFixed(1);
const mbs = (b: number) => (b / 1024 ** 2).toFixed(1);

export const diskLevel = (usedPct: number): '' | 'warn' | 'bad' => (usedPct >= 95 ? 'bad' : usedPct >= 85 ? 'warn' : '');
const fullest = (disks: Disk[] | null): Disk | null =>
  disks && disks.length > 0 ? [...disks].sort((a, b) => b.used / b.total - a.used / a.total)[0] : null;

function Card({ label, value, hint, level = '' }: { label: string; value: string; hint: string; level?: string }) {
  return (
    <div className={`k ${level}`}>
      <small>{label}</small>
      <b>{value}</b>
      <span className="hint">{hint}</span>
    </div>
  );
}

export function TelemetryApp(_: { winId: string }) {
  const data = useTelemetry((s) => s.data);
  const procs = useTelemetry((s) => s.procs);
  const projects = useProjects((s) => s.projects);
  const [range, setRange] = useState<HistoryRange>('1h');
  const [hist, setHist] = useState<Sample[]>([]);
  const [histError, setHistError] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api.history(range).then(
        (rows) => {
          if (!alive) return;
          setHist(rows);
          setHistError(false);
        },
        () => {
          if (alive) setHistError(true);
        },
      );
    void load();
    const timer = setInterval(load, 10_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [range]);

  const series = useMemo(
    () => [
      { values: hist.map((s) => s.cpu), color: CYAN },
      { values: hist.map((s) => (s.ramUsed / s.ramTotal) * 100), color: YELLOW },
    ],
    [hist],
  );
  const disk = fullest(data?.disks ?? null);
  const diskPct = disk ? Math.round((disk.used / disk.total) * 100) : 0;
  const rows = procRows(procs, projects).sort((a, b) => b.ram - a.ram);
  const rangeLabel = RANGES.find((r) => r.id === range)!.label;

  return (
    <div className="app telemetry">
      <div className="kcards">
        <Card label="CPU" value={data ? `${data.cpu}%` : '--'} hint={data ? `${data.cores.length} núcleos` : ''} />
        <Card label="RAM" value={data ? `${Math.round((data.ramUsed / data.ramTotal) * 100)}%` : '--'} hint={data ? `${gbn(data.ramUsed)} / ${gbn(data.ramTotal)} GB` : ''} />
        <Card label={disk ? `DISCO ${disk.mount}` : 'DISCO'} value={disk ? `${diskPct}%` : '--'} hint={disk ? `${gb(disk.total - disk.used)} livres` : 'indisponível'} level={disk ? diskLevel(diskPct) : ''} />
        <Card label="REDE" value={data?.netRx != null ? `↓${mbs(data.netRx)}` : '--'} hint={data?.netTx != null ? `↑${mbs(data.netTx)} MB/s` : 'indisponível'} />
        {data?.tempC != null && <Card label="TEMPERATURA" value={`${data.tempC}°C`} hint="sensor da placa" />}
      </div>

      <div className="rng">
        {RANGES.map((r) => (
          <button key={r.id} className={range === r.id ? 'act' : ''} aria-pressed={range === r.id} onClick={() => setRange(r.id)}>{r.label}</button>
        ))}
        <em><span style={{ color: CYAN }}>── CPU</span> · <span style={{ color: YELLOW }}>── RAM</span></em>
      </div>
      {histError ? <p className="sub">Histórico indisponível.</p> : <Chart series={series} label={`CPU e RAM, últimos ${rangeLabel}`} />}

      {data && (
        <div className="cores" aria-label="Uso por núcleo">
          {data.cores.map((c, i) => <i key={i} title={`Núcleo ${i + 1}: ${c}%`} style={{ ['--h' as string]: `${c}%` }} />)}
        </div>
      )}

      <h3>Processos dos projetos</h3>
      {procs && !procs.available && <p className="sub">Processos indisponíveis no momento (o PowerShell não respondeu).</p>}
      {rows.length === 0 ? (
        <p className="sub">Nenhum processo rodando nos terminais do DEVHUB.</p>
      ) : (
        <table className="ptable">
          <thead>
            <tr><th>Projeto</th><th>Processo</th><th>CPU</th><th>RAM</th><th>Portas</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{r.project}</td>
                <td>{r.name}</td>
                <td>{r.cpu}%</td>
                <td>{mb(r.ram)}</td>
                <td>{r.ports.length === 0 ? '—' : r.ports.map((p) => <a key={p} href={`http://localhost:${p}`} target="_blank" rel="noreferrer">:{p}</a>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
