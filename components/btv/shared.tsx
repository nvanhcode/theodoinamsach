import React from "react";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock3,
  Hourglass,
  PauseCircle,
  PlayCircle,
  ShieldQuestion,
} from "lucide-react";
import { daysLabel, groupLabels, type ViewerRow } from "@/lib/btv-viewer";

export const NO_INFO = "Chưa có thông tin";
export const NOT_UPDATED = "Chưa cập nhật";

const icons: Record<string, any> = {
  done: CheckCircle2,
  onTime: PlayCircle,
  soon: Clock3,
  overdue: AlertTriangle,
  noDue: ShieldQuestion,
  paused: PauseCircle,
  cancelled: Ban,
  notAssigned: Hourglass,
};

export function StatusTag({ row }: { row: ViewerRow }) {
  const Icon = icons[row.group];
  return (
    <span className="btv-tags">
      <span className={"btv-tag " + row.group}>
        <Icon size={14} aria-hidden />
        {groupLabels[row.group]}
      </span>
      {row.pending && (
        <span className="btv-tag pending">
          <Hourglass size={14} aria-hidden />
          {row.reportedDone
            ? "Báo cáo hoàn thành, chờ phê duyệt"
            : "Chờ phê duyệt"}
        </span>
      )}
      {row.task.status === "returned" && (
        <span className="btv-tag paused">Cần bổ sung báo cáo</span>
      )}
    </span>
  );
}

export function ProgressBar({ row }: { row: ViewerRow }) {
  if (!row.hasProgress) return <span className="btv-muted">{NOT_UPDATED}</span>;
  return (
    <div className={"btv-progress " + row.group}>
      <b>{row.progress}%</b>
      <span className="btv-track">
        <span style={{ width: Math.min(100, row.progress) + "%" }} />
      </span>
    </div>
  );
}

export function DaysText({ row }: { row: ViewerRow }) {
  const tone =
    row.group === "done" && row.timing === "late" ? "late" : row.group;
  return <span className={"btv-days " + tone}>{daysLabel(row)}</span>;
}

export const percent = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 100) : 0;
