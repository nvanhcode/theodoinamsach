import React from "react";
import {
  monthRows,
  type UnitRow,
  type ViewerRow,
  type ViewerSummary,
} from "@/lib/btv-viewer";
import { percent } from "@/components/btv/shared";

type Open = (patch: Record<string, string>) => void;

const segments = [
  ["done", "Đã hoàn thành"],
  ["onTime", "Trong hạn"],
  ["soon", "Sắp đến hạn"],
  ["overdue", "Quá hạn"],
  ["noDue", "Không có thời hạn"],
  ["paused", "Tạm dừng"],
  ["cancelled", "Kết thúc / hủy"],
] as const;

export function NoData({ text = "Không có dữ liệu trong phạm vi đang lọc." }) {
  return <p className="btv-empty">{text}</p>;
}

/** Status structure: donut with every count and share listed beside it. */
export function StatusDonut({
  summary,
  open,
}: {
  summary: ViewerSummary;
  open?: Open;
}) {
  if (!summary.total) return <NoData />;
  const parts = segments
    .map(([key, label]) => ({ key, label, value: summary[key] }))
    .filter((p) => p.value > 0);
  const radius = 40;
  const length = 2 * Math.PI * radius;
  const gap = parts.length > 1 ? 1.5 : 0;
  const arcs = parts.map((p, i) => {
    const size = (p.value / summary.total) * length;
    const before = parts
      .slice(0, i)
      .reduce((n, x) => n + (x.value / summary.total) * length, 0);
    return { ...p, size: Math.max(0.5, size - gap), before };
  });
  return (
    <div className="btv-donut">
      <svg viewBox="0 0 100 100" aria-hidden>
        <g transform="rotate(-90 50 50)">
          {arcs.map((a) => (
            <circle
              key={a.key}
              className={"arc " + a.key}
              cx="50"
              cy="50"
              r={radius}
              strokeDasharray={`${a.size} ${length - a.size}`}
              strokeDashoffset={-a.before}
              onClick={() => open?.({ status: a.key, flag: "" })}
            >
              <title>
                {`${a.label}: ${a.value} (${percent(a.value, summary.total)}%)`}
              </title>
            </circle>
          ))}
        </g>
        <text x="50" y="49" className="big">
          {summary.rate === null ? "—" : summary.rate + "%"}
        </text>
        <text x="50" y="61" className="small">
          hoàn thành
        </text>
      </svg>
      <ul>
        {parts.map((p) => (
          <li key={p.key}>
            <button
              type="button"
              disabled={!open}
              onClick={() => open?.({ status: p.key, flag: "" })}
            >
              <i className={"dot " + p.key} />
              <span>{p.label}</span>
              <b>{p.value}</b>
              <small>{percent(p.value, summary.total)}%</small>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function UnitCompletion({
  units,
  open,
}: {
  units: UnitRow[];
  open?: Open;
}) {
  const list = units.filter((u) => u.given > 0);
  if (!list.length) return <NoData />;
  return (
    <div className="btv-unit-bars">
      {list.map((u) => (
        <button
          type="button"
          key={u.id}
          disabled={!open}
          title={`${u.name}: ${u.done}/${u.given} nhiệm vụ, ${u.rate}%`}
          onClick={() => open?.({ unit: u.id, status: "", flag: "" })}
        >
          <span>{u.name}</span>
          <b>
            {u.done}/{u.given} <small>({u.rate}%)</small>
          </b>
          <span className="btv-track">
            <span className="fill done" style={{ width: u.rate + "%" }} />
          </span>
        </button>
      ))}
    </div>
  );
}

export function UnitCompare({ units, open }: { units: UnitRow[]; open: Open }) {
  const list = units.filter((u) => u.given > 0);
  if (!list.length) return <NoData />;
  const max = Math.max(...list.map((u) => u.given));
  return (
    <>
      <Legend
        items={[
          ["given", "Được giao"],
          ["done", "Đã hoàn thành"],
        ]}
      />
      <div className="btv-bars">
        {list.map((u) => (
          <button
            type="button"
            key={u.id}
            title={`${u.name}: được giao ${u.given}, hoàn thành ${u.done} (${u.rate}%)`}
            onClick={() => open({ unit: u.id, status: "", flag: "" })}
          >
            <span className="name">{u.name}</span>
            <span className="pair">
              <Bar tone="given" value={u.given} max={max} />
              <Bar tone="done" value={u.done} max={max} />
            </span>
          </button>
        ))}
      </div>
    </>
  );
}

export function UnitOverdue({
  units,
  open,
}: {
  units: UnitRow[];
  open?: Open;
}) {
  const list = units
    .filter((u) => u.overdue > 0)
    .sort((a, b) => b.overdue - a.overdue);
  if (!list.length)
    return <NoData text="Không có nhiệm vụ quá hạn trong phạm vi đang lọc." />;
  return (
    <div className="btv-bars">
      {list.map((u) => (
        <button
          type="button"
          key={u.id}
          disabled={!open}
          title={`${u.name}: ${u.overdue} nhiệm vụ quá hạn`}
          onClick={() => open?.({ unit: u.id, status: "overdue", flag: "" })}
        >
          <span className="name">{u.name}</span>
          <Bar
            tone="overdue"
            value={u.overdue}
            max={list[0].overdue}
            note={`${percent(u.overdue, u.given)}% việc được giao`}
          />
        </button>
      ))}
    </div>
  );
}

export function MonthlyResults({
  rows,
  open,
}: {
  rows: ViewerRow[];
  open: Open;
}) {
  const months = monthRows(rows).filter((m) => m.given > 0);
  if (!months.length) return <NoData />;
  const max = Math.max(...months.map((m) => m.given));
  return (
    <>
      <Legend
        items={[
          ["given", "Được giao"],
          ["done", "Đã hoàn thành"],
        ]}
      />
      <div className="btv-columns">
        {months.map((m) => (
          <button
            type="button"
            key={m.month}
            title={`Tháng ${m.label}: được giao ${m.given}, hoàn thành ${m.done} (${m.rate}%)`}
            onClick={() =>
              open({
                year: m.month.slice(0, 4),
                month: m.month.slice(5),
                quarter: "",
                status: "",
                flag: "",
              })
            }
          >
            <span className="cols">
              {(["given", "done"] as const).map((tone) => (
                <span key={tone}>
                  <small>{m[tone]}</small>
                  <i
                    className={"fill " + tone}
                    style={{ height: (m[tone] / max) * 100 + "%" }}
                  />
                </span>
              ))}
            </span>
            <b>{m.rate}%</b>
            <span>{m.label}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function Bar({
  tone,
  value,
  max,
  note,
}: {
  tone: string;
  value: number;
  max: number;
  note?: string;
}) {
  return (
    <span className="bar">
      <span className="lane">
        <i
          className={"fill " + tone}
          style={{ width: (value / Math.max(1, max)) * 100 + "%" }}
        />
      </span>
      <b>{value}</b>
      {note && <small>{note}</small>}
    </span>
  );
}

function Legend({ items }: { items: [string, string][] }) {
  return (
    <div className="btv-legend">
      {items.map(([tone, label]) => (
        <span key={tone}>
          <i className={"dot " + tone} />
          {label}
        </span>
      ))}
    </div>
  );
}
