"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Download,
  Eye,
  Hourglass,
  LogOut,
  MonitorPlay,
  PlayCircle,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { Toaster, toast } from "sonner";
import {
  api,
  defaults,
  fmt,
  fulltime,
  localDate,
} from "@/components/common-ui";
import { exportReport } from "@/lib/exports";
import {
  baseRows,
  emptyFilters,
  flagOptions,
  groupLabels,
  matches,
  sortRows,
  statusOptions,
  summarize,
  unitRows,
  viewerRows,
  type UnitRow,
  type ViewerFilters,
  type ViewerRow,
} from "@/lib/btv-viewer";
import {
  MonthlyResults,
  NoData,
  StatusDonut,
  UnitCompare,
  UnitCompletion,
  UnitOverdue,
} from "@/components/btv/charts";
import { DaysText, percent } from "@/components/btv/shared";
import { OpenButton, TaskTable } from "@/components/btv/task-table";
import { TaskDetail } from "@/components/btv/task-detail";
import { Presentation } from "@/components/btv/presentation";
import "@/app/btv.css";

const views = [
  ["tong-quan", "Tổng quan"],
  ["nhiem-vu", "Danh sách nhiệm vụ"],
  ["van-ban", "Theo dõi văn bản kết luận"],
  ["don-vi", "Tiến độ theo đơn vị"],
  ["qua-han", "Nhiệm vụ quá hạn"],
  ["bao-cao", "Báo cáo, thống kê"],
  ["xep-hang", "Xếp hạng đơn vị"],
] as const;
const viewFromHash = () => {
  const key = window.location.hash.slice(1);
  return views.some(([v]) => v === key) ? key : "tong-quan";
};
const reportStates: Record<string, string> = {
  submitted: "Chờ phê duyệt",
  confirmed: "Đã phê duyệt",
  returned: "Yêu cầu bổ sung",
};
type Patch = Partial<ViewerFilters>;
const exportedColumns = [
  "number",
  "document",
  "title",
  "assignedDate",
  "assignedTime",
  "draftSentDate",
  "due",
  "unit",
  "partners",
  "leader",
  "owner",
  "progress",
  "status",
  "result",
  "difficulty",
  "proposal",
  "note",
];

export function BtvPortal({
  data,
  load,
  onLogout,
}: {
  data: any;
  load: () => Promise<any>;
  onLogout: () => void;
}) {
  const [view, setView] = useState<string>(viewFromHash);
  const [filters, setFilters] = useState<ViewerFilters>(emptyFilters);
  const [selected, setSelected] = useState("");
  const [presenting, setPresenting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const listRef = useRef<HTMLElement>(null);
  const cfg = { ...defaults, ...data.settings };

  useEffect(() => {
    const changed = () => setView(viewFromHash());
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);

  // Reading never writes, so tell the server that somebody is still here.
  // An untouched page still expires after the configured idle time.
  useEffect(() => {
    let last = Date.now();
    const touch = () => {
      if (Date.now() - last < 240000) return;
      last = Date.now();
      api("me", {}).catch(() => {});
    };
    const events = ["pointerdown", "keydown", "wheel", "touchmove"];
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const timer = presenting ? setInterval(touch, 60000) : undefined;
    return () => {
      events.forEach((e) => window.removeEventListener(e, touch));
      clearInterval(timer);
    };
  }, [presenting]);

  const rows = useMemo(() => viewerRows(data), [data]);
  const base = useMemo(() => baseRows(rows, filters), [rows, filters]);
  const summary = useMemo(() => summarize(base), [base]);
  const units = useMemo(() => unitRows(base, data.units), [base, data.units]);
  const overduePage = view === "qua-han";
  const list = base.filter((r) =>
    matches(
      r,
      overduePage && !filters.status.startsWith("overdue")
        ? "overdue"
        : filters.status,
      filters.flag,
    ),
  );
  const open = rows.find((r) => r.id === selected) || null;

  const go = (key: string) => {
    if (viewFromHash() !== key) window.location.hash = key;
    setView(key);
  };
  const patch = (p: Patch) => setFilters((f) => ({ ...f, ...p }));
  const toList = () =>
    requestAnimationFrame(() =>
      listRef.current?.scrollIntoView({ block: "start" }),
    );
  /** From a chart, a figure or a unit name to the matching task list. */
  const openList = (p: Patch) => {
    patch(p);
    if (view !== "tong-quan") go("nhiem-vu");
    toList();
  };
  const filtered = Object.values(filters).some(Boolean);
  const scopeLabel = periodLabel(filters);

  const share = (n: number) => `${percent(n, summary.total)}% tổng số nhiệm vụ`;
  const cards = [
    {
      title: "Tổng số nhiệm vụ",
      value: summary.total,
      note: "100% trong phạm vi đang lọc",
      tone: "total",
      Icon: ClipboardList,
      patch: { status: "", flag: "" },
    },
    {
      title: "Đã hoàn thành",
      value: summary.done,
      note:
        summary.rate === null
          ? "Chưa có nhiệm vụ được giao"
          : `Tỷ lệ hoàn thành ${summary.rate}%`,
      tone: "done",
      Icon: CheckCircle2,
      patch: { status: "done", flag: "" },
    },
    {
      title: "Đang thực hiện trong hạn",
      value: summary.onTime,
      note: share(summary.onTime),
      tone: "onTime",
      Icon: PlayCircle,
      patch: { status: "onTime", flag: "" },
    },
    {
      title: "Sắp đến hạn",
      value: summary.soon,
      note: share(summary.soon),
      tone: "soon",
      Icon: Clock3,
      patch: { status: "soon", flag: "" },
    },
    {
      title: "Quá hạn",
      value: summary.overdue,
      note: share(summary.overdue),
      tone: "overdue",
      Icon: AlertTriangle,
      patch: { status: "overdue", flag: "" },
    },
    {
      title: "Chờ phê duyệt",
      value: summary.pending,
      note: `${share(summary.pending)}, theo dõi riêng`,
      tone: "pending",
      Icon: Hourglass,
      patch: { status: "", flag: "pending" },
    },
  ];
  const others = (
    [
      ["noDue", "không có thời hạn"],
      ["paused", "tạm dừng"],
      ["cancelled", "đã kết thúc / hủy"],
    ] as const
  ).filter(([key]) => summary[key] > 0);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await load();
      toast.success("Đã làm mới dữ liệu.");
    } catch (e: any) {
      toast.error("Chưa làm mới được dữ liệu: " + e.message);
    } finally {
      setRefreshing(false);
    }
  };

  const listTitle =
    filters.flag || filters.status
      ? [
          statusOptions.find(([k]) => k === filters.status)?.[1],
          flagOptions.find(([k]) => k === filters.flag)?.[1],
        ]
          .filter(Boolean)
          .join(" · ")
      : overduePage
        ? "Nhiệm vụ quá hạn"
        : "Danh sách nhiệm vụ";
  /** Every task of the list as filtered on screen, not only the open page. */
  const exportList = async () => {
    setExporting(true);
    try {
      await exportReport(
        "xls",
        sortRows(list, "", 1).map((r) => ({
          ...r.task,
          statusLabel:
            groupLabels[r.group] + (r.pending ? " · Chờ phê duyệt" : ""),
        })),
        exportedColumns,
        { ...data, settings: cfg },
        "",
        "",
        {
          period: `${listTitle} · ${scopeLabel}`,
          filename: "Nhiem-vu-Nam-Sach-" + localDate(),
        },
      );
      toast.success(`Đã xuất ${list.length} nhiệm vụ ra file Excel.`);
    } catch (e: any) {
      toast.error("Chưa xuất được file: " + e.message);
    } finally {
      setExporting(false);
    }
  };
  const exportButton = (
    <button
      type="button"
      className="btv-btn"
      disabled={exporting || !list.length}
      onClick={exportList}
    >
      <Download size={16} aria-hidden />
      Xuất Excel ({list.length} nhiệm vụ)
    </button>
  );
  const taskList = (
    <section className="btv-panel" ref={listRef}>
      <header>
        <h2>
          {listTitle} ({list.length})
        </h2>
        <div className="btv-actions">
          {(filters.status || filters.flag) && (
            <button
              type="button"
              className="btv-btn"
              onClick={() => {
                patch({ status: "", flag: "" });
                if (view === "nhiem-vu") go("tong-quan");
              }}
            >
              Bỏ lọc, về tổng quan
            </button>
          )}
          {exportButton}
        </div>
      </header>
      <TaskTable
        rows={list}
        resetKey={view + JSON.stringify(filters)}
        onOpen={setSelected}
      />
    </section>
  );
  const chart = (title: string, body: React.ReactNode, wide = false) => (
    <section className={"btv-panel" + (wide ? " wide" : "")}>
      <header>
        <h2>{title}</h2>
      </header>
      <div className="btv-panel-body">{body}</div>
    </section>
  );
  const structure = chart(
    "Cơ cấu trạng thái nhiệm vụ",
    <StatusDonut summary={summary} open={openList} />,
  );
  const completion = chart(
    "Tỷ lệ hoàn thành từng đơn vị",
    <UnitCompletion units={units} open={openList} />,
  );
  const moreCharts = (
    <div className="btv-grid">
      {chart(
        "Nhiệm vụ được giao và đã hoàn thành",
        <UnitCompare units={units} open={openList} />,
      )}
      {chart(
        "Nhiệm vụ quá hạn theo đơn vị",
        <UnitOverdue units={units} open={openList} />,
      )}
      {chart(
        "Kết quả thực hiện theo tháng",
        <MonthlyResults rows={base} open={openList} />,
        true,
      )}
    </div>
  );
  const alerts = (
    <Attention
      rows={base}
      units={units}
      openList={openList}
      openTask={setSelected}
    />
  );

  return (
    <div className="btv">
      <Toaster richColors position="top-right" />
      <header className="btv-top">
        <div className="btv-brand">
          <img src={cfg.logo} alt="Biểu trưng búa liềm" />
          <div>
            <b>{cfg.organization}</b>
            <span>Hệ thống theo dõi kết luận, chỉ đạo</span>
          </div>
        </div>
        <div className="btv-account">
          <b>BAN THƯỜNG VỤ ĐẢNG ỦY</b>
          <span className="btv-readonly">
            <Eye size={16} aria-hidden />
            CHỈ XEM
          </span>
          <button type="button" onClick={onLogout}>
            <LogOut size={16} aria-hidden />
            Đăng xuất
          </button>
        </div>
      </header>
      <nav className="btv-nav" aria-label="Chức năng">
        <div>
          {views.map(([key, label]) => (
            <button
              type="button"
              key={key}
              aria-current={view === key ? "page" : undefined}
              onClick={() => {
                if (key === "qua-han") patch({ status: "", flag: "" });
                go(key);
                window.scrollTo({ top: 0 });
              }}
            >
              {label}
            </button>
          ))}
          <button type="button" onClick={() => setPresenting(true)}>
            <MonitorPlay size={16} aria-hidden />
            Chế độ trình chiếu
          </button>
        </div>
      </nav>
      <main className="btv-main">
        <div className="btv-heading">
          <div>
            <p>BAN THƯỜNG VỤ ĐẢNG ỦY</p>
            <h1>Bảng theo dõi tiến độ thực hiện nhiệm vụ</h1>
            <span>
              Hôm nay {fmt(localDate())} · {scopeLabel} · Cập nhật lúc{" "}
              {fulltime(data.generatedAt)}
            </span>
          </div>
          <div className="btv-actions">
            <button
              type="button"
              className="btv-btn"
              disabled={refreshing}
              onClick={refresh}
            >
              <RefreshCw size={16} aria-hidden />
              Làm mới dữ liệu
            </button>
            {exportButton}
            <button
              type="button"
              className="btv-btn main"
              onClick={() => setPresenting(true)}
            >
              <MonitorPlay size={16} aria-hidden />
              Trình chiếu toàn màn hình
            </button>
          </div>
        </div>

        <Filters
          data={data}
          rows={rows}
          filters={filters}
          patch={patch}
          active={filtered}
          statuses={
            overduePage
              ? statusOptions.filter(([k]) => k.startsWith("overdue"))
              : statusOptions
          }
          reset={() => setFilters(emptyFilters)}
        />

        {["tong-quan", "nhiem-vu", "bao-cao"].includes(view) && (
          <>
            <section className="btv-cards" aria-label="Thống kê tổng quan">
              {cards.map(({ Icon, ...c }) => {
                const on =
                  c.patch.status === filters.status &&
                  c.patch.flag === filters.flag;
                return (
                  <button
                    type="button"
                    key={c.title}
                    className={"btv-card " + c.tone}
                    aria-pressed={on}
                    onClick={() => openList(c.patch)}
                  >
                    <span>
                      <Icon size={18} aria-hidden />
                      {c.title}
                    </span>
                    <strong>{c.value}</strong>
                    <small>{c.note}</small>
                  </button>
                );
              })}
            </section>
            {others.length > 0 && (
              <p className="btv-note">
                Ngoài các nhóm trên:{" "}
                {others.map(([key, label], i) => (
                  <React.Fragment key={key}>
                    {i > 0 && " · "}
                    <button
                      type="button"
                      onClick={() => openList({ status: key, flag: "" })}
                    >
                      {summary[key]} {label}
                    </button>
                  </React.Fragment>
                ))}
              </p>
            )}
          </>
        )}

        {view === "tong-quan" && (
          <>
            <div className="btv-grid lead">
              {structure}
              {completion}
            </div>
            {alerts}
            {taskList}
            {moreCharts}
          </>
        )}
        {view === "nhiem-vu" && taskList}
        {overduePage && (
          <>
            {alerts}
            {taskList}
          </>
        )}
        {view === "van-ban" && (
          <Documents
            data={data}
            rows={base}
            filters={filters}
            openList={openList}
          />
        )}
        {view === "don-vi" && (
          <>
            <UnitTable units={units} openList={openList} />
            {completion}
          </>
        )}
        {view === "xep-hang" && (
          <UnitTable units={units} openList={openList} ranked />
        )}
        {view === "bao-cao" && (
          <>
            <div className="btv-grid lead">
              {structure}
              {completion}
            </div>
            {moreCharts}
            <Reports data={data} rows={base} openTask={setSelected} />
          </>
        )}
        <footer className="btv-foot">
          {cfg.organization} · {cfg.city} · Giờ Việt Nam
        </footer>
      </main>
      <TaskDetail row={open} data={data} onClose={() => setSelected("")} />
      {presenting && (
        <Presentation
          rows={base}
          summary={summary}
          units={units}
          cards={cards}
          organization={cfg.organization}
          scopeLabel={scopeLabel}
          updatedAt={data.generatedAt}
          onExit={() => setPresenting(false)}
        />
      )}
    </div>
  );
}

function periodLabel(f: ViewerFilters) {
  const year = f.year || localDate().slice(0, 4);
  const range =
    f.from || f.to
      ? `Ngày giao ${f.from ? "từ " + fmt(f.from) : ""} ${f.to ? "đến " + fmt(f.to) : ""}`.trim()
      : "";
  const part = f.month
    ? `Tháng ${f.month}`
    : f.quarter
      ? `Quý ${f.quarter}`
      : "";
  const base =
    f.year === "all" || (range && !f.year)
      ? [part, f.year === "all" ? "Tất cả các năm" : ""]
          .filter(Boolean)
          .join(", ")
      : part
        ? `${part}/${year}`
        : f.year
          ? `Năm ${year}`
          : `Năm ${year} và việc tồn đọng năm trước`;
  return [base, range].filter(Boolean).join(" · ");
}

function Filters({
  data,
  rows,
  filters,
  patch,
  reset,
  active,
  statuses,
}: {
  data: any;
  rows: ViewerRow[];
  filters: ViewerFilters;
  patch: (p: Patch) => void;
  reset: () => void;
  active: boolean;
  statuses: [string, string][];
}) {
  const [more, setMore] = useState(false);
  const values = (pick: (r: ViewerRow) => string) =>
    [...new Set(rows.map(pick).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, "vi"),
    );
  const asOptions = (list: string[]) =>
    list.map((v) => [v, v] as [string, string]);
  const unitsWith = (ids: Set<string>) =>
    data.units
      .filter((u: any) => ids.has(u.id))
      .map((u: any) => [u.id, u.name] as [string, string]);
  const current = localDate().slice(0, 4);
  const years = [
    ...new Set([current, ...values((r) => String(r.task.month).slice(0, 4))]),
  ]
    .sort()
    .reverse();
  const select = (
    key: keyof ViewerFilters,
    label: string,
    all: string,
    options: [string, string][],
    also: Patch = {},
  ) => (
    <label>
      <span>{label}</span>
      <select
        value={filters[key]}
        onChange={(e) => patch({ [key]: e.target.value, ...also })}
      >
        <option value="">{all}</option>
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
  const advanced = [
    "number",
    "docType",
    "partner",
    "leader",
    "owner",
    "quarter",
    "month",
    "from",
    "to",
  ].filter((k) => filters[k as keyof ViewerFilters]).length;
  const document = data.documents.find((d: any) => d.id === filters.documentId);
  return (
    <section className="btv-filters" aria-label="Bộ lọc">
      <div className="row">
        <label className="q">
          <span>Tìm kiếm</span>
          <Search size={16} aria-hidden />
          <input
            type="search"
            placeholder="Nhiệm vụ, số văn bản, đơn vị, người phụ trách"
            value={filters.q}
            onChange={(e) => patch({ q: e.target.value })}
          />
        </label>
        {select(
          "unit",
          "Đơn vị chủ trì",
          "Tất cả đơn vị",
          unitsWith(new Set(rows.map((r) => r.task.unit))),
        )}
        {select("status", "Trạng thái", "Tất cả trạng thái", statuses)}
        {select("flag", "Theo dõi thêm", "Không chọn", flagOptions)}
        {select("year", "Năm", `Năm ${current} và việc tồn đọng`, [
          ...years.map((y) => [y, "Riêng năm " + y] as [string, string]),
          ["all", "Tất cả các năm"],
        ])}
        <div className="buttons">
          <button
            type="button"
            className="btv-btn"
            aria-expanded={more}
            onClick={() => setMore(!more)}
          >
            <SlidersHorizontal size={16} aria-hidden />
            Bộ lọc khác{advanced ? ` (${advanced})` : ""}
          </button>
          <button
            type="button"
            className="btv-btn"
            disabled={!active}
            onClick={reset}
          >
            Đặt lại bộ lọc
          </button>
        </div>
      </div>
      {more && (
        <div className="row more">
          <label>
            <span>Số, ký hiệu văn bản</span>
            <input
              value={filters.number}
              onChange={(e) => patch({ number: e.target.value })}
            />
          </label>
          {select(
            "docType",
            "Loại văn bản",
            "Tất cả loại văn bản",
            asOptions(values((r) => r.document?.type)),
          )}
          {select(
            "partner",
            "Đơn vị phối hợp",
            "Tất cả đơn vị",
            unitsWith(new Set(rows.flatMap((r) => r.task.partners || []))),
          )}
          {select(
            "leader",
            "Lãnh đạo phụ trách",
            "Tất cả",
            asOptions(values((r) => r.task.leader)),
          )}
          {select(
            "owner",
            "Cá nhân thực hiện",
            "Tất cả",
            asOptions(values((r) => r.task.owner)),
          )}
          {select(
            "quarter",
            "Quý",
            "Cả năm",
            ["1", "2", "3", "4"].map((q) => [q, "Quý " + q]),
            { month: "" },
          )}
          {select(
            "month",
            "Tháng",
            "Tất cả các tháng",
            Array.from({ length: 12 }, (_, i) => {
              const m = String(i + 1).padStart(2, "0");
              return [m, "Tháng " + m];
            }),
            { quarter: "" },
          )}
          <label>
            <span>Ngày giao từ</span>
            <input
              type="date"
              value={filters.from}
              max={filters.to || undefined}
              onChange={(e) => patch({ from: e.target.value })}
            />
          </label>
          <label>
            <span>Đến ngày</span>
            <input
              type="date"
              value={filters.to}
              min={filters.from || undefined}
              onChange={(e) => patch({ to: e.target.value })}
            />
          </label>
        </div>
      )}
      {document && (
        <p className="btv-note">
          Đang xem văn bản {document.number}.{" "}
          <button type="button" onClick={() => patch({ documentId: "" })}>
            Bỏ chọn văn bản
          </button>
        </p>
      )}
    </section>
  );
}

function Attention({
  rows,
  units,
  openList,
  openTask,
}: {
  rows: ViewerRow[];
  units: UnitRow[];
  openList: (p: Patch) => void;
  openTask: (id: string) => void;
}) {
  const groups: [string, Patch, string][] = [
    ["Quá hạn từ 01 đến 07 ngày", { status: "overdue1", flag: "" }, "overdue"],
    ["Quá hạn từ 08 đến 15 ngày", { status: "overdue8", flag: "" }, "overdue"],
    ["Quá hạn từ 16 đến 30 ngày", { status: "overdue16", flag: "" }, "overdue"],
    ["Quá hạn trên 30 ngày", { status: "overdue31", flag: "" }, "overdue"],
    ["Đến hạn hôm nay", { status: "today", flag: "" }, "soon"],
    [
      "Sắp đến hạn trong 03 ngày, gồm hôm nay",
      { status: "soon", flag: "" },
      "soon",
    ],
    ["Chưa có báo cáo tiến độ", { status: "", flag: "noReport" }, "pending"],
    [
      "Đã gia hạn, chưa hoàn thành",
      { status: "", flag: "extended" },
      "pending",
    ],
  ];
  const oldest = sortRows(
    rows.filter((r) => r.group === "overdue"),
    "",
    1,
  ).slice(0, 10);
  const most = units
    .filter((u) => u.overdue > 0)
    .sort((a, b) => b.overdue - a.overdue)
    .slice(0, 5);
  return (
    <section className="btv-panel btv-attention">
      <header>
        <h2>Những nhiệm vụ cần quan tâm, đôn đốc</h2>
      </header>
      <div className="btv-panel-body">
        <div className="groups">
          {groups.map(([label, p, tone]) => {
            const n = rows.filter((r) =>
              matches(r, p.status || "", p.flag),
            ).length;
            return (
              <button
                type="button"
                key={label}
                className={n ? tone : "none"}
                onClick={() => openList(p)}
              >
                <b>{n}</b>
                <span>{label}</span>
              </button>
            );
          })}
        </div>
        <div className="lists">
          <div>
            <h3>10 nhiệm vụ quá hạn lâu nhất</h3>
            {oldest.length ? (
              <ol>
                {oldest.map((r) => (
                  <li key={r.id}>
                    <button type="button" onClick={() => openTask(r.id)}>
                      <span>{r.task.title}</span>
                      <small>
                        {r.unitName} · hạn {fmt(r.task.due)}
                      </small>
                    </button>
                    <DaysText row={r} />
                  </li>
                ))}
              </ol>
            ) : (
              <NoData text="Không có nhiệm vụ quá hạn." />
            )}
          </div>
          <div>
            <h3>Đơn vị có nhiều nhiệm vụ quá hạn nhất</h3>
            <UnitOverdue units={most} open={openList} />
          </div>
        </div>
      </div>
    </section>
  );
}

function UnitTable({
  units,
  openList,
  ranked = false,
}: {
  units: UnitRow[];
  openList: (p: Patch) => void;
  ranked?: boolean;
}) {
  const list = ranked
    ? [...units].sort(
        (a, b) =>
          (a.rank ?? 999) - (b.rank ?? 999) ||
          b.done - a.done ||
          a.name.localeCompare(b.name, "vi"),
      )
    : units;
  const cell = (u: UnitRow, value: number, p: Patch) => (
    <td>
      {value ? (
        <button
          type="button"
          onClick={() => openList({ unit: u.id, status: "", flag: "", ...p })}
        >
          {value}
        </button>
      ) : (
        0
      )}
    </td>
  );
  const total = (key: keyof UnitRow) =>
    units.reduce((n, u) => n + Number(u[key]), 0);
  return (
    <section className="btv-panel">
      <header>
        <h2>{ranked ? "Xếp hạng đơn vị" : "Kết quả theo từng đơn vị"}</h2>
      </header>
      <p className="btv-note pad">
        Mỗi nhiệm vụ tính một lần cho đơn vị chủ trì. Thứ hạng xếp theo tỷ lệ
        hoàn thành trong phạm vi đang lọc, các đơn vị bằng tỷ lệ có cùng thứ
        hạng; không thay thế kết quả đánh giá chính thức.
      </p>
      {!list.length ? (
        <NoData />
      ) : (
        <div className="btv-table-wrap" tabIndex={0}>
          <table className="btv-table btv-unit-table">
            <thead>
              <tr>
                <th>STT</th>
                <th>Cơ quan, đơn vị</th>
                <th>Tổng số</th>
                <th>Đã hoàn thành</th>
                <th>Đúng hạn</th>
                <th>Hoàn thành quá hạn</th>
                <th>Đang thực hiện</th>
                <th>Sắp đến hạn</th>
                <th>Quá hạn</th>
                <th>Chờ phê duyệt</th>
                <th>Tỷ lệ hoàn thành</th>
                <th>Xếp hạng</th>
                <th className="stick">Chi tiết</th>
              </tr>
            </thead>
            <tbody>
              {list.map((u, i) => (
                <tr key={u.id}>
                  <td>{i + 1}</td>
                  <td className="unit">
                    <button
                      type="button"
                      onClick={() =>
                        openList({ unit: u.id, status: "", flag: "" })
                      }
                    >
                      {u.name}
                    </button>
                  </td>
                  {cell(u, u.total, {})}
                  {cell(u, u.done, { status: "done" })}
                  {cell(u, u.doneOnTime, { status: "doneOnTime" })}
                  {cell(u, u.doneLate, { status: "doneLate" })}
                  {cell(u, u.running, { status: "running" })}
                  {cell(u, u.soon, { status: "soon" })}
                  {cell(u, u.overdue, { status: "overdue" })}
                  {cell(u, u.pending, { flag: "pending" })}
                  <td>{u.rate === null ? "—" : u.rate + "%"}</td>
                  <td>{u.rank ?? "—"}</td>
                  <td className="stick">
                    <OpenButton
                      title={u.name}
                      onClick={() =>
                        openList({ unit: u.id, status: "", flag: "" })
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td />
                <td className="unit">Tổng cộng</td>
                {(
                  [
                    "total",
                    "done",
                    "doneOnTime",
                    "doneLate",
                    "running",
                    "soon",
                    "overdue",
                    "pending",
                  ] as const
                ).map((key) => (
                  <td key={key}>{total(key)}</td>
                ))}
                <td>
                  {total("given")
                    ? percent(total("done"), total("given")) + "%"
                    : "—"}
                </td>
                <td />
                <td className="stick" />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}

function Documents({
  data,
  rows,
  filters,
  openList,
}: {
  data: any;
  rows: ViewerRow[];
  filters: ViewerFilters;
  openList: (p: Patch) => void;
}) {
  // With any filter on, list only documents that still have matching tasks.
  const narrowed = Object.values(filters).some(Boolean);
  const list = data.documents
    .map((d: any) => ({
      d,
      s: summarize(rows.filter((r) => r.task.documentId === d.id)),
    }))
    .filter((x: any) => !narrowed || x.s.total)
    .sort((a: any, b: any) =>
      String(b.d.issued || b.d.month).localeCompare(
        String(a.d.issued || a.d.month),
      ),
    );
  const loose = rows.filter((r) => !r.document).length;
  return (
    <section className="btv-panel">
      <header>
        <h2>Văn bản kết luận ({list.length})</h2>
      </header>
      {loose > 0 && (
        <p className="btv-note pad">
          {loose} nhiệm vụ trong phạm vi đang lọc chưa gắn văn bản.
        </p>
      )}
      {!list.length ? (
        <NoData text="Chưa có văn bản kết luận trong phạm vi đang lọc." />
      ) : (
        <div className="btv-table-wrap" tabIndex={0}>
          <table className="btv-table">
            <thead>
              <tr>
                <th>STT</th>
                <th>Số, ký hiệu</th>
                <th>Ngày ban hành</th>
                <th>Loại văn bản</th>
                <th>Trích yếu</th>
                <th>Cơ quan ban hành</th>
                <th>Nhiệm vụ</th>
                <th>Hoàn thành</th>
                <th>Quá hạn</th>
                <th className="stick">Chi tiết</th>
              </tr>
            </thead>
            <tbody>
              {list.map(({ d, s }: any, i: number) => (
                <tr key={d.id}>
                  <td>{i + 1}</td>
                  <td>{d.number}</td>
                  <td>{d.issued ? fmt(d.issued) : "Chưa có thông tin"}</td>
                  <td>{d.type || "Chưa có thông tin"}</td>
                  <td className="title">{d.title}</td>
                  <td>{d.issuer || "Chưa có thông tin"}</td>
                  <td>{s.total}</td>
                  <td>{s.done}</td>
                  <td>{s.overdue}</td>
                  <td className="stick">
                    <OpenButton
                      title={d.number}
                      onClick={() =>
                        openList({ documentId: d.id, status: "", flag: "" })
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Reports({
  data,
  rows,
  openTask,
}: {
  data: any;
  rows: ViewerRow[];
  openTask: (id: string) => void;
}) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const list = data.reports
    .filter((r: any) => byId.has(r.taskId))
    .sort((a: any, b: any) =>
      String(b.submitted).localeCompare(String(a.submitted)),
    );
  return (
    <section className="btv-panel">
      <header>
        <h2>Báo cáo kết quả của các đơn vị ({list.length})</h2>
      </header>
      {!list.length ? (
        <NoData text="Chưa có báo cáo trong phạm vi đang lọc." />
      ) : (
        <div className="btv-table-wrap" tabIndex={0}>
          <table className="btv-table">
            <thead>
              <tr>
                <th>STT</th>
                <th>Thời điểm báo cáo</th>
                <th>Đơn vị</th>
                <th>Nhiệm vụ</th>
                <th>Tiến độ báo cáo</th>
                <th>Tình trạng</th>
                <th className="stick">Chi tiết</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r: any, i: number) => {
                const row = byId.get(r.taskId)!;
                return (
                  <tr key={r.id}>
                    <td>{i + 1}</td>
                    <td>{fulltime(r.submitted)}</td>
                    <td>{row.unitName}</td>
                    <td className="title">{row.task.title}</td>
                    <td>{r.progress}%</td>
                    <td>{reportStates[r.state] || r.state}</td>
                    <td className="stick">
                      <OpenButton
                        title={row.task.title}
                        onClick={() => openTask(row.id)}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
