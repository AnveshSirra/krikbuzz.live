import { useMemo, useState, type ReactNode } from "react";
import { ScorecardView } from "./ScorecardView";
import { CommentaryFeed } from "./CommentaryFeed";
import { InningsSummaryPanel } from "./InningsSummaryPanel";
import { getBallChipMeta, formatDeliveryOverBall } from "../lib/streamParser";
import type { BallDelivery, ConnectionStatus } from "../types/match";
import type { MatchSnapshot } from "../types/cricket";

export type MatchTabId = "info" | "live" | "scorecard" | "squads" | "overs" | "graphs" | "highlights";

const TABS: readonly { id: MatchTabId; label: string }[] = [
  { id: "info", label: "Info" },
  { id: "live", label: "Live" },
  { id: "scorecard", label: "Scorecard" },
  { id: "squads", label: "Squads" },
  { id: "overs", label: "Overs" },
  { id: "graphs", label: "Graphs" },
  { id: "highlights", label: "Highlights" },
];

interface MatchDetails {
  title: string;
  teamA: string;
  teamB: string;
  venue: string;
  status: string;
  oversLimit: number;
}

interface MatchTabsProps {
  snapshot: MatchSnapshot | null;
  deliveries: BallDelivery[];
  details: MatchDetails | null;
  matchId: string;
  connection: ConnectionStatus;
  animatedDeliveryKey: string | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  apiBaseUrl: string;
}

// The demo match squads, the same names as server/src/simulator/players.ts.
const DEMO_SQUADS: Record<string, readonly string[]> = {
  Tigers: ["Arjun Rao", "Kabir Sen", "Vihaan Das", "Rohan Mehta", "Ishaan Kapoor", "Dev Arora", "Nikhil Bhat", "Kunal Sethi", "Sameer Iyer", "Aditya Bose", "Yash Malhotra"],
  Falcons: ["Dev Malhotra", "Ayaan Khanna", "Neil Varma", "Raghav Menon", "Siddharth Rao", "Pranav Joshi", "Manav Gill", "Rehan Dsouza", "Harsh Venkatesh", "Om Prakash", "Aarav Nair"],
};

function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}>{children}</section>;
}

function TabState({ loading, error, onRetry }: { loading: boolean; error: string | null; onRetry: () => void }) {
  if (loading) {
    return (
      <div className="space-y-3" role="status" aria-label="Loading match information">
        <div className="h-20 animate-pulse rounded-2xl bg-[#f5f7fa]" />
        <div className="h-36 animate-pulse rounded-2xl bg-[#f5f7fa]" />
      </div>
    );
  }
  if (error) {
    return (
      <Card>
        <p role="alert" className="text-sm text-rose-700">{error}</p>
        <button type="button" onClick={onRetry} className="mt-3 min-h-11 rounded-xl bg-[#009270] px-4 text-sm font-semibold text-white">Try again</button>
      </Card>
    );
  }
  return <Card><p className="text-sm text-slate-500">Waiting for recorded match data.</p></Card>;
}

function BallList({ balls }: { balls: BallDelivery[] }) {
  if (balls.length === 0) {
    return <p role="status" className="rounded-xl bg-[#f5f7fa] p-4 text-sm text-slate-500">No deliveries recorded yet.</p>;
  }
  return (
    <ol className="space-y-2">
      {balls.map((ball) => {
        const meta = getBallChipMeta(ball);
        const names = [ball.bowler ? `${ball.bowler} to` : "", ball.striker].filter(Boolean).join(" ");
        return (
          <li key={ball.key} className="flex items-start gap-3 rounded-xl border border-slate-100 bg-white p-3">
            <span className="w-8 shrink-0 pt-1 text-[11px] font-semibold tabular-nums text-slate-500">{formatDeliveryOverBall(ball)}</span>
            <span className={`grid h-7 min-w-7 shrink-0 place-items-center rounded-full px-1.5 text-[11px] font-bold tabular-nums ${meta.tone === "wicket" ? "bg-[#e63946] text-white" : meta.tone === "four" || meta.tone === "six" ? "bg-[#009270] text-white" : "bg-[#f5f7fa] text-slate-700"}`}>{meta.label}</span>
            <div className="min-w-0 flex-1">
              {names && <p className="text-xs font-semibold text-slate-700">{names}</p>}
              {ball.commentary && <p className="mt-1 text-sm leading-relaxed text-slate-600">{ball.commentary}</p>}
            </div>
            <span className="shrink-0 text-xs font-bold tabular-nums text-slate-800">{ball.runs_off_bat + ball.extras}</span>
          </li>
        );
      })}
    </ol>
  );
}

function InfoTab({
  snapshot,
  details,
  loading,
  error,
  onRetry,
}: {
  snapshot: MatchSnapshot | null;
  details: MatchDetails | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  const players = useMemo(() => {
    if (!snapshot) return [];
    return [...new Set(snapshot.innings.flatMap((innings) => [
      ...innings.batting.map((player) => player.name),
      ...innings.bowling.map((player) => player.name),
    ]).filter(Boolean))];
  }, [snapshot]);
  if (!details) {
    return error
      ? <TabState loading={false} error={error} onRetry={onRetry} />
      : <TabState loading={loading} error={null} onRetry={onRetry} />;
  }
  const recordedInnings = snapshot?.innings.filter((innings) =>
    snapshot.deliveries.some((delivery) => delivery.innings === innings.innings),
  ) ?? [];
  return (
    <div className="space-y-3">
      <Card>
        <h2 className="text-base font-bold text-slate-900">{details.title}</h2>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-xs text-slate-500">Teams</dt><dd className="mt-1 font-semibold">{[details.teamA, details.teamB].filter(Boolean).join(" · ")}</dd></div>
          {details.oversLimit > 0 && <div><dt className="text-xs text-slate-500">Format</dt><dd className="mt-1 font-semibold">{details.oversLimit} overs</dd></div>}
          <div><dt className="text-xs text-slate-500">Innings recorded</dt><dd className="mt-1 font-semibold tabular-nums">{new Set(snapshot?.deliveries.map((delivery) => delivery.innings)).size}</dd></div>
          {details.status && <div><dt className="text-xs text-slate-500">Status</dt><dd className="mt-1 font-semibold capitalize">{details.status.replace("_", " ")}</dd></div>}
          {details.venue && <div className="col-span-2"><dt className="text-xs text-slate-500">Venue</dt><dd className="mt-1 font-semibold">{details.venue}</dd></div>}
        </dl>
      </Card>
      {players.length > 0 && <Card>
        <h3 className="text-sm font-bold text-slate-900">Players recorded</h3>
        <p className="mt-1 text-xs text-slate-500">Names present in this demo match feed.</p>
        <p className="mt-3 text-sm leading-relaxed text-slate-700">{players.join(" · ")}</p>
      </Card>}
      {recordedInnings.length > 0 && <Card>
        <h3 className="text-sm font-bold text-slate-900">Innings</h3>
        <div className="mt-2 divide-y divide-slate-100">
          {recordedInnings.map((innings) => <p key={innings.innings} className="flex justify-between py-2 text-sm"><span>Innings {innings.innings}</span><strong className="tabular-nums">{innings.runs}/{innings.wickets} ({innings.overs} ov)</strong></p>)}
        </div>
      </Card>}
    </div>
  );
}

function SquadsTab({ details }: { details: MatchDetails | null }) {
  const teams = [details?.teamA, details?.teamB].filter((name): name is string => Boolean(name));
  if (teams.length === 0) return <p role="status" className="rounded-xl bg-[#f5f7fa] p-4 text-sm text-slate-500">No squad details yet.</p>;
  return (
    <div className="space-y-3">
      {teams.map((team) => <Card key={team}>
        <h2 className="text-sm font-bold text-slate-900">{team} squad</h2>
        {DEMO_SQUADS[team] ? <ol className="mt-3 grid grid-cols-2 gap-2">{DEMO_SQUADS[team].map((player, index) => <li key={player} className="flex items-center gap-2 rounded-lg bg-[#eef3f9] px-3 py-2 text-xs font-semibold text-slate-800"><span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#13315c] text-[10px] text-white">{index + 1}</span>{player}</li>)}</ol> : <p role="status" className="mt-2 text-sm text-slate-500">No squad details for this team.</p>}
      </Card>)}
    </div>
  );
}

function OversTab({ deliveries }: { deliveries: BallDelivery[] }) {
  const overs = useMemo(() => {
    const grouped = new Map<string, BallDelivery[]>();
    for (const ball of deliveries) {
      const key = `${ball.innings}:${ball.over_number}`;
      grouped.set(key, [...(grouped.get(key) ?? []), ball]);
    }
    return [...grouped.entries()].sort(([a], [b]) => {
      const [aInnings, aOver] = a.split(":").map(Number);
      const [bInnings, bOver] = b.split(":").map(Number);
      return aInnings - bInnings || aOver - bOver;
    }).map(([key, balls]) => ({ key, balls: balls.sort((a, b) => a.ball_in_over - b.ball_in_over) }));
  }, [deliveries]);
  if (overs.length === 0) return <p role="status" className="rounded-xl bg-[#f5f7fa] p-4 text-sm text-slate-500">No overs recorded yet.</p>;
  return <div className="space-y-3">{overs.map(({ key, balls }) => <Card key={key}>
    <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-bold">Innings {balls[0]!.innings} · Over {balls[0]!.over_number}</h2><strong className="text-sm tabular-nums">{balls.reduce((total, ball) => total + ball.runs_off_bat + ball.extras, 0)} runs</strong></div>
    <div className="flex flex-wrap gap-2">{balls.map((ball) => { const meta = getBallChipMeta(ball); return <span key={ball.key} title={meta.title} className={`grid h-9 min-w-9 place-items-center rounded-full px-2 text-xs font-bold tabular-nums ${meta.tone === "wicket" ? "bg-[#e63946] text-white" : meta.tone === "four" || meta.tone === "six" ? "bg-[#009270] text-white" : "bg-[#f5f7fa] text-slate-700"}`}>{meta.label}</span>; })}</div>
  </Card>)}</div>;
}

function GraphsTab({ deliveries }: { deliveries: BallDelivery[] }) {
  const chart = useMemo(() => {
    const groups = new Map<string, { innings: number; over: number; runs: number }>();
    for (const ball of deliveries) {
      const key = `${ball.innings}:${ball.over_number}`;
      const entry = groups.get(key) ?? { innings: ball.innings, over: ball.over_number, runs: 0 };
      entry.runs += ball.runs_off_bat + ball.extras;
      groups.set(key, entry);
    }
    let cumulative = 0;
    return [...groups.values()].sort((a, b) => a.innings - b.innings || a.over - b.over).map((entry) => {
      cumulative += entry.runs;
      return { ...entry, cumulative };
    });
  }, [deliveries]);
  if (chart.length === 0) return <p role="status" className="rounded-xl bg-[#f5f7fa] p-4 text-sm text-slate-500">Graphs will appear when deliveries are recorded.</p>;
  const maxRuns = Math.max(1, ...chart.map((point) => point.runs));
  const maxCumulative = Math.max(1, ...chart.map((point) => point.cumulative));
  const width = Math.max(300, chart.length * 34);
  const height = 140;
  const points = chart.map((point, index) => `${12 + (index / Math.max(1, chart.length - 1)) * (width - 24)},${height - 12 - (point.cumulative / maxCumulative) * (height - 24)}`).join(" ");
  return <div className="space-y-3"><Card>
    <h2 className="text-sm font-bold">Runs per over</h2>
    <div className="mt-4 flex h-40 items-end gap-2 overflow-x-auto border-b border-slate-200 pb-1" role="img" aria-label="Runs scored in each recorded over">
      {chart.map((point) => <div key={`${point.innings}:${point.over}`} className="flex h-full min-w-6 flex-col items-center justify-end gap-1">
        <span className="text-[9px] tabular-nums text-slate-600">{point.runs}</span>
        <span className={`w-4 rounded-t ${point.runs >= maxRuns ? "bg-[#009270]" : "bg-[#8cc9b8]"}`} style={{ height: `${Math.max(3, point.runs / maxRuns * 95)}px` }} />
        <span className="text-[9px] tabular-nums text-slate-400">{point.innings}.{point.over}</span>
      </div>)}
    </div>
  </Card><Card>
    <h2 className="text-sm font-bold">Cumulative runs</h2>
    <div className="mt-3 overflow-x-auto">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Cumulative runs across recorded overs" className="h-36 min-w-full">
        <polyline points={points} fill="none" stroke="#009270" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
        {chart.map((point, index) => {
          const [x, y] = points.split(" ")[index]!.split(",").map(Number);
          return <circle key={`${point.innings}:${point.over}`} cx={x} cy={y} r="3" fill="#009270"><title>Innings {point.innings}, over {point.over}: {point.cumulative} cumulative runs</title></circle>;
        })}
      </svg>
      <p className="text-xs text-slate-500">Based only on recorded deliveries.</p>
    </div>
  </Card></div>;
}

function HighlightsTab({ deliveries }: { deliveries: BallDelivery[] }) {
  const [filter, setFilter] = useState<"all" | "fours" | "sixes" | "wickets">("all");
  const filtered = useMemo(() => deliveries.filter((ball) => {
    if (filter === "fours") return ball.runs_off_bat === 4;
    if (filter === "sixes") return ball.runs_off_bat === 6;
    if (filter === "wickets") return Boolean(ball.wicket_type);
    return true;
  }), [deliveries, filter]);
  return <div className="space-y-3">
    <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter highlights">
      {(["all", "fours", "sixes", "wickets"] as const).map((option) => <button key={option} type="button" aria-pressed={filter === option} onClick={() => setFilter(option)} className={`min-h-10 shrink-0 rounded-full px-4 text-xs font-semibold capitalize ${filter === option ? "bg-[#009270] text-white" : "border border-slate-200 bg-white text-slate-700"}`}>{option === "fours" ? "Fours" : option === "sixes" ? "Sixes" : option === "wickets" ? "Wickets" : "All"}</button>)}
    </div>
    <BallList balls={filtered} />
  </div>;
}

export function MatchTabs(props: MatchTabsProps) {
  const [selected, setSelected] = useState<MatchTabId>("info");
  const snapshot = props.snapshot;
  const content = (() => {
    switch (selected) {
      case "info": return <InfoTab snapshot={snapshot} details={props.details} loading={props.loading} error={props.error} onRetry={props.onRetry} />;
      case "live": {
        const innings = snapshot?.innings.find((entry) => entry.innings === snapshot.activeInnings);
        return <div className="space-y-3">
          {innings && (innings.striker || innings.nonStriker || innings.currentBowler) && <Card>
            <h2 className="text-sm font-bold">At the crease</h2>
            <dl className="mt-2 grid grid-cols-2 gap-3 text-sm">
              {(innings.striker || innings.nonStriker) && <div><dt className="text-xs text-slate-500">Batters</dt><dd className="mt-1 font-semibold">{[innings.striker, innings.nonStriker].filter(Boolean).join(" · ")}</dd></div>}
              {innings.currentBowler && <div><dt className="text-xs text-slate-500">Bowler</dt><dd className="mt-1 font-semibold">{innings.currentBowler}</dd></div>}
            </dl>
          </Card>}
          <CommentaryFeed deliveries={props.deliveries} status={props.connection} paused={false} matchId={props.matchId} animatedDeliveryKey={props.animatedDeliveryKey} />
          <InningsSummaryPanel
            apiBaseUrl={props.apiBaseUrl}
            matchId={props.matchId}
            latestBall={props.deliveries[0] ?? null}
            inningsComplete={Boolean(innings?.status === "completed")}
          />
        </div>;
      }
      case "scorecard": return snapshot ? <ScorecardView snapshot={snapshot} /> : <p role="status" className="rounded-xl bg-[#f5f7fa] p-4 text-sm text-slate-500">No scorecard data yet.</p>;
      case "squads": return <SquadsTab details={props.details} />;
      case "overs": return <OversTab deliveries={props.deliveries} />;
      case "graphs": return <GraphsTab deliveries={props.deliveries} />;
      case "highlights": return <HighlightsTab deliveries={props.deliveries} />;
    }
  })();
  return <section>
    <div className="no-scrollbar -mx-1 mb-3 flex gap-1 overflow-x-auto border-b border-slate-200 px-1" role="tablist" aria-label="Match sections">
      {TABS.map((tab) => <button key={tab.id} id={`match-tab-${tab.id}`} type="button" role="tab" aria-selected={selected === tab.id} aria-controls="match-tab-panel" onClick={() => setSelected(tab.id)} className={`min-h-11 shrink-0 border-b-2 px-3 text-xs font-semibold ${selected === tab.id ? "border-[#009270] text-[#00795e]" : "border-transparent text-slate-500 hover:text-slate-900"}`}>{tab.label}</button>)}
    </div>
    <div id="match-tab-panel" role="tabpanel" aria-labelledby={`match-tab-${selected}`}>{content}</div>
  </section>;
}
