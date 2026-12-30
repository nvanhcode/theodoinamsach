import React, { useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Eye } from "lucide-react";
import { sortRows, type ViewerRow } from "@/lib/btv-viewer";
import { fmt } from "@/components/common-ui";
import {
  DaysText,
  NO_INFO,
  ProgressBar,
  StatusTag,
} from "@/components/btv/shared";
import { NoData } from "@/components/btv/charts";

const people = (r: ViewerRow) =>
  [r.task.leader, r.task.owner].filter(Boolean).join(" · ") || NO_INFO;

export function TaskTable({
  rows,
  resetKey,
  onOpen,
}: {
  rows: ViewerRow[];
  /** Changes with the filters, so paging starts over. */
  resetKey: string;
  onOpen: (id: string) => void;
}) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({
    key: "",
    dir: 1,
  });
  const [size, setSize] = useState(20);
  const [paging, setPaging] = useState({ key: resetKey, page: 1 });
  const sorted = sortRows(rows, sort.key, sort.dir);
  const pages = size ? Math.max(1, Math.ceil(rows.length / size)) : 1;
  const page = paging.key === resetKey ? Math.min(paging.page, pages) : 1;
  const start = size ? (page - 1) * size : 0;
  const shown = size ? sorted.slice(start, start + size) : sorted;
  const go = (next: number) => setPaging({ key: resetKey, page: next });

  const head = (key: string, label: string) => {
    const on = sort.key === key;
    const Icon = !on ? ArrowUpDown : sort.dir === 1 ? ArrowUp : ArrowDown;
    return (
      <th
        aria-sort={on ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
      >
        <button
          type="button"
          onClick={() => {
            setSort(
              !on
                ? { key, dir: 1 }
                : sort.dir === 1
                  ? { key, dir: -1 }
                  : { key: "", dir: 1 },
            );
            go(1);
          }}
        >
          {label}
          <Icon size={13} aria-hidden />
        </button>
      </th>
    );
  };

  if (!rows.length)
    return <NoData text="Không có nhiệm vụ phù hợp với điều kiện đang lọc." />;
  return (
    <>
      <div className="btv-table-wrap" tabIndex={0}>
        <table className="btv-table btv-task-table">
          <thead>
            <tr>
              <th>STT</th>
              <th>Số, ký hiệu văn bản</th>
              <th>Ngày ban hành</th>
              <th>Nội dung nhiệm vụ</th>
              {head("unit", "Đơn vị chủ trì")}
              <th>Đơn vị phối hợp</th>
              <th>Lãnh đạo, cá nhân phụ trách</th>
              {head("due", "Thời hạn hoàn thành")}
              {head("progress", "Tiến độ")}
              {head("status", "Trạng thái")}
              <th>Còn lại / quá hạn</th>
              <th className="stick">Chi tiết</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={r.id} className={r.group}>
                <td>{start + i + 1}</td>
                <td>{r.document?.number || NO_INFO}</td>
                <td>{r.document?.issued ? fmt(r.document.issued) : NO_INFO}</td>
                <td className="title">
                  {r.task.title}
                  <CarriedNote row={r} />
                </td>
                <td>{r.unitName}</td>
                <td className="partners">{r.partnerNames.join("; ") || "—"}</td>
                <td>{people(r)}</td>
                <td>{r.task.due ? fmt(r.task.due) : "Không có thời hạn"}</td>
                <td>
                  <ProgressBar row={r} />
                </td>
                <td>
                  <StatusTag row={r} />
                </td>
                <td>
                  <DaysText row={r} />
                </td>
                <td className="stick">
                  <OpenButton
                    onClick={() => onOpen(r.id)}
                    title={r.task.title}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="btv-cards-list">
        {shown.map((r) => (
          <article key={r.id} className={"btv-task-card " + r.group}>
            <StatusTag row={r} />
            <h3>{r.task.title}</h3>
            <CarriedNote row={r} />
            <dl>
              <dt>Văn bản</dt>
              <dd>{r.document?.number || NO_INFO}</dd>
              <dt>Chủ trì</dt>
              <dd>{r.unitName}</dd>
              <dt>Thời hạn</dt>
              <dd>
                {r.task.due ? fmt(r.task.due) : "Không có thời hạn"} ·{" "}
                <DaysText row={r} />
              </dd>
              <dt>Tiến độ</dt>
              <dd>
                <ProgressBar row={r} />
              </dd>
            </dl>
            <OpenButton onClick={() => onOpen(r.id)} title={r.task.title} />
          </article>
        ))}
      </div>
      <div className="btv-pager">
        <span>
          Hiển thị {start + 1}–{start + shown.length} / {rows.length} nhiệm vụ
        </span>
        <label>
          Mỗi trang
          <select
            value={size}
            onChange={(e) => {
              setSize(Number(e.target.value));
              go(1);
            }}
          >
            <option value={20}>20</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
            <option value={0}>Tất cả</option>
          </select>
        </label>
        {pages > 1 && (
          <span className="btv-pages">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => go(page - 1)}
            >
              Trước
            </button>
            Trang {page}/{pages}
            <button
              type="button"
              disabled={page >= pages}
              onClick={() => go(page + 1)}
            >
              Sau
            </button>
          </span>
        )}
      </div>
    </>
  );
}

function CarriedNote({ row }: { row: ViewerRow }) {
  if (!row.carriedTo) return null;
  return (
    <small className="btv-carried">
      Đã chuyển tiếp sang tháng {row.carriedTo.slice(5)}/
      {row.carriedTo.slice(0, 4)}
    </small>
  );
}

export function OpenButton({
  onClick,
  title,
}: {
  onClick: () => void;
  title: string;
}) {
  return (
    <button
      type="button"
      className="btv-open"
      aria-label={"Xem chi tiết: " + title}
      onClick={onClick}
    >
      <Eye size={15} aria-hidden />
      XEM CHI TIẾT
    </button>
  );
}
