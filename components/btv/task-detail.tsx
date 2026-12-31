import React, { useEffect, useState } from "react";
import { Download, Eye, FileText, X } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { api, fmt, fulltime, stateNames } from "@/components/common-ui";
import { normalizePercentageReport } from "@/lib/progress-mode";
import type { ViewerRow } from "@/lib/btv-viewer";
import {
  DaysText,
  NO_INFO,
  NOT_UPDATED,
  ProgressBar,
  StatusTag,
} from "@/components/btv/shared";

const priorities: Record<string, string> = {
  normal: "Bình thường",
  high: "Trọng tâm",
  urgent: "Khẩn",
};
const reportStates: Record<string, string> = {
  submitted: "Chờ phê duyệt",
  confirmed: "Đã phê duyệt",
  returned: "Yêu cầu bổ sung",
};

export function Info({
  label,
  children,
  wide,
}: {
  label: string;
  children?: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={wide ? "wide" : ""}>
      <dt>{label}</dt>
      <dd>{children || <span className="btv-muted">{NO_INFO}</span>}</dd>
    </div>
  );
}

export function TaskDetail({
  row,
  data,
  onClose,
}: {
  row: ViewerRow | null;
  data: any;
  onClose: () => void;
}) {
  return (
    <Sheet open={!!row} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        showCloseButton={false}
        className="btv-detail w-full gap-0 p-0 sm:max-w-3xl"
      >
        {row && (
          <>
            <header>
              <div>
                <SheetTitle>Chi tiết nhiệm vụ</SheetTitle>
                <SheetDescription>
                  {row.document?.number || "Chưa gắn văn bản"} · {row.unitName}
                </SheetDescription>
              </div>
              <button type="button" aria-label="Đóng" onClick={onClose}>
                <X size={20} />
              </button>
            </header>
            <div className="btv-detail-body">
              <DetailBody key={row.id} row={row} data={data} />
            </div>
            <footer>
              <button type="button" className="btv-btn main" onClick={onClose}>
                ĐÓNG
              </button>
            </footer>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function DetailBody({ row, data }: { row: ViewerRow; data: any }) {
  const t = row.task;
  const d = row.document;
  const [timeline, setTimeline] = useState<any[] | null>(null);
  const [error, setError] = useState("");
  // Reload when the unit or the office has changed anything on the task.
  const reports = data.reports
    .filter((r: any) => r.taskId === t.id)
    .map((r: any) => normalizePercentageReport(t, r))
    .sort((a: any, b: any) =>
      String(b.submitted).localeCompare(String(a.submitted)),
    );
  const stamp = [t.updated, ...reports.map((r: any) => r.updated)].join();
  useEffect(() => {
    let live = true;
    api("btv-task?id=" + encodeURIComponent(t.id))
      .then((r) => {
        if (!live) return;
        setTimeline(r.events);
        setError("");
      })
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [t.id, stamp]);
  const waiting = reports.find((r: any) => r.state === "submitted");
  const files = data.files.filter((f: any) => f.taskId === t.id);
  const originals = d
    ? data.files.filter((f: any) => f.documentId === d.id)
    : [];
  const difficulty = waiting?.difficulty || t.difficulty;
  const proposal = waiting?.proposal || t.proposal;
  return (
    <>
      <section className="btv-detail-lead">
        <h2>{t.title}</h2>
        <StatusTag row={row} />
        <DaysText row={row} />
      </section>
      <section>
        <h3>A. Thông tin văn bản</h3>
        <dl>
          <Info label="Số, ký hiệu văn bản">{d?.number}</Info>
          <Info label="Ngày ban hành">{d?.issued && fmt(d.issued)}</Info>
          <Info label="Loại văn bản">{d?.type}</Info>
          <Info label="Cơ quan ban hành">{d?.issuer}</Info>
          <Info label="Người ký">{d?.signer}</Info>
          <Info label="Văn bản gốc">
            {originals.length > 0 && <Files files={originals} />}
          </Info>
          <Info label="Trích yếu nội dung" wide>
            {d && (
              <>
                {d.title}
                {d.content && d.content !== d.title && (
                  <details>
                    <summary>Xem toàn bộ nội dung</summary>
                    <p className="pre">{d.content}</p>
                  </details>
                )}
              </>
            )}
          </Info>
        </dl>
      </section>
      <section>
        <h3>B. Thông tin nhiệm vụ</h3>
        <dl>
          <Info label="Nội dung nhiệm vụ" wide>
            <span className="pre">{t.title}</span>
          </Info>
          <Info label="Sản phẩm, kết quả yêu cầu" wide>
            {t.output && <span className="pre">{t.output}</span>}
          </Info>
          <Info label="Đơn vị chủ trì">{row.unitName}</Info>
          <Info label="Đơn vị phối hợp">{row.partnerNames.join("; ")}</Info>
          <Info label="Lãnh đạo phụ trách">{t.leader}</Info>
          <Info label="Cá nhân trực tiếp thực hiện">{t.owner}</Info>
          <Info label="Ngày giao nhiệm vụ">
            {t.assignedDate &&
              fmt(t.assignedDate) +
                (t.assignedTime ? " " + t.assignedTime : "")}
          </Info>
          <Info label="Ngày gửi dự thảo văn bản">
            {t.draftSentDate && fmt(t.draftSentDate)}
          </Info>
          <Info label="Mức độ ưu tiên">
            {priorities[t.priority] || t.priority}
          </Info>
          <Info label="Thời hạn ban đầu">
            {(t.originalDue || t.due) && fmt(t.originalDue || t.due)}
          </Info>
          <Info
            label={
              row.extended ? "Thời hạn sau gia hạn" : "Thời hạn sau điều chỉnh"
            }
          >
            {t.originalDue && t.due !== t.originalDue
              ? fmt(t.due)
              : "Không điều chỉnh"}
          </Info>
        </dl>
      </section>
      <section>
        <h3>C. Tiến độ và kết quả thực hiện</h3>
        <dl>
          <Info label="Trạng thái hiện tại">
            {stateNames[t.status] || t.status}
          </Info>
          <Info label="Thời hạn còn lại">
            <DaysText row={row} />
          </Info>
          <Info label="Tỷ lệ hoàn thành đã xác nhận">
            <ProgressBar row={row} />
          </Info>
          <Info label="Đơn vị báo cáo, chờ phê duyệt">
            {waiting ? `${waiting.progress}%` : "Không có"}
          </Info>
          <Info label="Kết quả đã xác nhận" wide>
            {t.result ? (
              <span className="pre">{t.result}</span>
            ) : (
              <span className="btv-muted">{NOT_UPDATED}</span>
            )}
          </Info>
          {waiting && (
            <Info label="Kết quả đơn vị báo cáo, chờ phê duyệt" wide>
              <span className="pre">{waiting.result}</span>
            </Info>
          )}
          <Info label="Khó khăn, vướng mắc" wide>
            {difficulty && <span className="pre">{difficulty}</span>}
          </Info>
          <Info label="Kiến nghị, đề xuất của đơn vị" wide>
            {proposal && <span className="pre">{proposal}</span>}
          </Info>
          {/* The reporting form has no such fields yet; never infer them. */}
          <Info label="Nội dung chưa hoàn thành" />
          <Info label="Nguyên nhân chậm tiến độ" />
          <Info label="Giải pháp khắc phục" />
          <Info label="Thời gian dự kiến hoàn thành" />
        </dl>
        {reports.length > 0 && (
          <ul className="btv-report-list">
            {reports.map((r: any) => (
              <li key={r.id}>
                <b>Báo cáo {fulltime(r.submitted)}</b>
                <span>
                  {r.progress}% · {reportStates[r.state] || r.state}
                </span>
                {r.result && <p className="pre">{r.result}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h3>D. Lịch sử thực hiện</h3>
        {error ? (
          <p className="btv-error">{error}</p>
        ) : !timeline ? (
          <p className="btv-muted">Đang tải lịch sử…</p>
        ) : timeline.length ? (
          <ol className="btv-timeline">
            {timeline.map((e, i) => (
              <li key={i} className={e.type}>
                <time>{e.dateOnly ? fmt(e.time) : fulltime(e.time)}</time>
                <b>
                  {e.title}
                  {e.progress !== undefined && ` · ${e.progress}%`}
                </b>
                {e.actor && <small>{e.actor}</small>}
                {e.toDue && (
                  <p>
                    Từ {fmt(e.fromDue)} đến {fmt(e.toDue)}
                  </p>
                )}
                {e.text && <p className="pre">{e.text}</p>}
              </li>
            ))}
          </ol>
        ) : (
          <p className="btv-muted">{NO_INFO}</p>
        )}
      </section>
      <section>
        <h3>E. Tài liệu minh chứng</h3>
        {files.length ? (
          <Files files={files} />
        ) : (
          <p className="btv-muted">Chưa có tài liệu đính kèm.</p>
        )}
      </section>
    </>
  );
}

function Files({ files }: { files: any[] }) {
  return (
    <ul className="btv-files">
      {files.map((f) => {
        const url = "/api/file?id=" + encodeURIComponent(f.id);
        const preview =
          f.mime?.startsWith("image/") || f.mime === "application/pdf";
        return (
          <li key={f.id}>
            <FileText size={16} aria-hidden />
            <span>{f.name}</span>
            {preview ? (
              <a href={url + "&preview=1"} target="_blank" rel="noreferrer">
                <Eye size={14} aria-hidden /> Xem trước
              </a>
            ) : (
              <a href={url} download={f.name}>
                <Download size={14} aria-hidden /> Mở tài liệu
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}
