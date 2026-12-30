import React, { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { fmt, fulltime } from "@/components/common-ui";
import {
  sortRows,
  type UnitRow,
  type ViewerRow,
  type ViewerSummary,
} from "@/lib/btv-viewer";
import {
  DaysText,
  NOT_UPDATED,
  NO_INFO,
  ProgressBar,
  StatusTag,
} from "@/components/btv/shared";
import { NoData, StatusDonut, UnitCompletion } from "@/components/btv/charts";

const slides = [
  "Tổng quan",
  "Nhiệm vụ quá hạn",
  "Tiến độ theo đơn vị",
  "Chi tiết nhiệm vụ",
];
const perPage = 7;
const unitsPerPage = 14;

export function Presentation({
  rows,
  summary,
  units,
  cards,
  organization,
  scopeLabel,
  updatedAt,
  onExit,
}: {
  rows: ViewerRow[];
  summary: ViewerSummary;
  units: UnitRow[];
  cards: any[];
  organization: string;
  scopeLabel: string;
  updatedAt: string;
  onExit: () => void;
}) {
  const [slide, setSlide] = useState(0);
  const [page, setPage] = useState(0);
  const [taskId, setTaskId] = useState("");
  const sorted = sortRows(rows, "", 1);
  const overdue = sorted.filter((r) => r.group === "overdue");
  const taskIndex = Math.max(
    0,
    sorted.findIndex((r) => r.id === taskId),
  );
  const current = sorted[taskIndex];
  const activeUnits = units.filter((u) => u.given > 0);
  const pages =
    slide === 1
      ? Math.ceil(overdue.length / perPage)
      : slide === 2
        ? Math.ceil(activeUnits.length / unitsPerPage)
        : 1;
  const at = Math.min(page, Math.max(0, pages - 1));

  const show = (index: number) => {
    setSlide((index + slides.length) % slides.length);
    setPage(0);
  };
  // Long lists and the task slide are paged before moving to the next screen.
  const step = (dir: 1 | -1) => {
    if (slide === 3) {
      const next = sorted[taskIndex + dir];
      if (next) return setTaskId(next.id);
    } else if (at + dir >= 0 && at + dir < pages) return setPage(at + dir);
    show(slide + dir);
  };

  useEffect(() => {
    const root = document.documentElement;
    if (root.requestFullscreen && !document.fullscreenElement)
      root.requestFullscreen().catch(() => {});
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, []);
  useEffect(() => {
    // In full screen the browser consumes ESC and only reports the change.
    const changed = () => !document.fullscreenElement && onExit();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onExit();
      else if (["ArrowRight", "PageDown"].includes(e.key)) step(1);
      else if (["ArrowLeft", "PageUp"].includes(e.key)) step(-1);
      else if (/^[1-4]$/.test(e.key)) show(Number(e.key) - 1);
      else return;
      e.preventDefault();
    };
    document.addEventListener("fullscreenchange", changed);
    window.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("fullscreenchange", changed);
      window.removeEventListener("keydown", key);
    };
  });

  return (
    <div className="btv-present" role="dialog" aria-label="Trình chiếu">
      <header>
        <div>
          <b>{organization}</b>
          <span>Tiến độ thực hiện kết luận, chỉ đạo · {scopeLabel}</span>
        </div>
        <div>
          <b>{summary.total} nhiệm vụ</b>
          <span>Cập nhật {fulltime(updatedAt)}</span>
        </div>
        <button type="button" className="btv-btn" onClick={onExit}>
          <X size={18} /> Thoát trình chiếu
        </button>
      </header>
      <main>
        <h1>
          {slides[slide]}
          {slide === 1 && ` (${overdue.length})`}
          {pages > 1 && (
            <small>
              {" "}
              trang {at + 1}/{pages}
            </small>
          )}
          {slide === 3 && current && (
            <small>
              {" "}
              {taskIndex + 1}/{sorted.length}
            </small>
          )}
        </h1>
        {slide === 0 && (
          <div className="p-overview">
            <div className="p-cards">
              {cards.map((c) => (
                <div key={c.title} className={"btv-card " + c.tone}>
                  <span>{c.title}</span>
                  <strong>{c.value}</strong>
                  <small>{c.note}</small>
                </div>
              ))}
            </div>
            <StatusDonut summary={summary} />
          </div>
        )}
        {slide === 1 &&
          (overdue.length ? (
            <table>
              <thead>
                <tr>
                  <th>STT</th>
                  <th>Nội dung nhiệm vụ</th>
                  <th>Đơn vị chủ trì</th>
                  <th>Thời hạn</th>
                  <th>Quá hạn</th>
                </tr>
              </thead>
              <tbody>
                {overdue.slice(at * perPage, (at + 1) * perPage).map((r, i) => (
                  <tr key={r.id}>
                    <td>{at * perPage + i + 1}</td>
                    <td>
                      <button
                        type="button"
                        onClick={() => {
                          setTaskId(r.id);
                          show(3);
                        }}
                      >
                        {r.task.title}
                      </button>
                    </td>
                    <td>{r.unitName}</td>
                    <td>{fmt(r.task.due)}</td>
                    <td className="late">{-(r.days ?? 0)} ngày</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <NoData text="Không có nhiệm vụ quá hạn." />
          ))}
        {slide === 2 && (
          <UnitCompletion
            units={activeUnits.slice(
              at * unitsPerPage,
              (at + 1) * unitsPerPage,
            )}
          />
        )}
        {slide === 3 &&
          (current ? (
            <div className="p-task">
              <h2>{current.task.title}</h2>
              <StatusTag row={current} />
              <dl>
                <dt>Văn bản</dt>
                <dd>{current.document?.number || NO_INFO}</dd>
                <dt>Đơn vị chủ trì</dt>
                <dd>{current.unitName}</dd>
                <dt>Đơn vị phối hợp</dt>
                <dd>{current.partnerNames.join("; ") || "—"}</dd>
                <dt>Lãnh đạo phụ trách</dt>
                <dd>{current.task.leader || NO_INFO}</dd>
                <dt>Thời hạn</dt>
                <dd>
                  {current.task.due
                    ? fmt(current.task.due)
                    : "Không có thời hạn"}{" "}
                  · <DaysText row={current} />
                </dd>
                <dt>Tiến độ</dt>
                <dd>
                  <ProgressBar row={current} />
                </dd>
                <dt>Kết quả đã xác nhận</dt>
                <dd className="pre">{current.task.result || NOT_UPDATED}</dd>
                <dt>Khó khăn, vướng mắc</dt>
                <dd className="pre">{current.task.difficulty || NO_INFO}</dd>
              </dl>
            </div>
          ) : (
            <NoData />
          ))}
      </main>
      <footer>
        <button type="button" aria-label="Trước" onClick={() => step(-1)}>
          <ChevronLeft />
        </button>
        {slides.map((name, i) => (
          <button
            type="button"
            key={name}
            aria-current={i === slide}
            onClick={() => show(i)}
          >
            {name}
          </button>
        ))}
        <button type="button" aria-label="Sau" onClick={() => step(1)}>
          <ChevronRight />
        </button>
      </footer>
    </div>
  );
}
