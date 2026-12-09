import { build } from "vite";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import {
  Document,
  Packer,
  Paragraph,
  Table,
  TableRow,
  TableCell,
  TextRun,
  AlignmentType,
  LevelFormat,
} from "docx";
await build({
  configFile: false,
  logLevel: "warn",
  build: {
    ssr: "lib/task-excel.ts",
    outDir: ".sites-runtime/docx-test",
    rollupOptions: { output: { entryFileNames: "import.mjs" } },
  },
});
const { parseTaskDocx, parseTaskFile } = await import(
  pathToFileURL(process.cwd() + "/.sites-runtime/docx-test/import.mjs")
);
const data = {
  tasks: [],
  units: [
    { id: "vp", name: "Văn phòng Đảng ủy", active: true },
    { id: "xd", name: "Ban Xây dựng Đảng", active: true },
    { id: "kt", name: "Cơ quan Ủy ban Kiểm tra Đảng ủy", active: true },
    { id: "mt", name: "Cơ quan Ủy ban MTTQ Việt Nam xã", active: true },
    { id: "dtn", name: "Đoàn Thanh niên", active: true },
  ],
  documents: [],
  periods: [],
  settings: {},
};
const p = (text) => new Paragraph({ children: [new TextRun(text)] });
const cell = (text) => new TableCell({ children: [p(text)] });
const bytes = async (children, extra = {}) => {
  const buf = await Packer.toBuffer(
    new Document({ ...extra, sections: [{ children }] }),
  );
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
};

// 1. Công văn: numbered unit sections, sub-sections, deadlines, stop at "Nơi nhận".
const header = new Table({
  rows: [
    new TableRow({
      children: [
        cell("ĐẢNG ỦY XÃ NAM SÁCH\nSố 12-CV/ĐU"),
        cell("Nam Sách, ngày 05 tháng 12 năm 2026"),
      ],
    }),
  ],
});
let rows = await parseTaskDocx(
  await bytes([
    header,
    p("Số 12-CV/ĐU"),
    p("V/v triển khai sinh hoạt trực tuyến"),
    p("Thực hiện Quy định số 228-QĐ/TW, ngày 03/11/2026, yêu cầu như sau:"),
    p("1. Các Tổ chức Đảng trực thuộc Đảng ủy xã"),
    p("1.1. Quán triệt"),
    p("Quán triệt đến toàn thể đảng viên trong tháng 12/2026."),
    p("2. Ủy ban MTTQ Việt Nam xã và các đoàn thể chính trị - xã hội"),
    p("Phối hợp tuyên truyền; phối hợp với Đoàn Thanh niên hỗ trợ đảng viên."),
    p("3. Văn phòng Đảng ủy xã"),
    p("Bảo đảm hạ tầng, hoàn thành chậm nhất ngày 20/12/2026."),
    p("4. Ủy ban Kiểm tra Đảng ủy xã"),
    p("Kiểm tra việc thực hiện."),
    p("5. Ban Xây dựng Đảng"),
    p("a) Lập sổ theo dõi trước ngày 15/12/2026."),
    p("b) Tổng hợp, báo cáo hằng quý."),
    new Table({
      rows: [new TableRow({ children: [cell("Nơi nhận:"), cell("BÍ THƯ")] })],
    }),
    p("Phụ lục 01"),
    p("1. Tên chi bộ"),
  ]),
  data,
  "2026-12",
);
assert.equal(rows.length, 6, "five sections → six tasks, appendix ignored");
const [r1, r2, r3, r4, r5, r6] = rows;
assert.match(r1.errors.join(), /Các Tổ chức Đảng trực thuộc/);
assert.equal(r1.payload.due, "2026-12-31");
assert.match(r1.payload.title, /^Quán triệt:\nQuán triệt đến toàn thể/);
assert.equal(r1.payload.assignedDate, "2026-12-05");
assert.match(r1.payload.note, /12-CV\/ĐU.*Mục 1 › 1\.1/);
assert.equal(r2.payload.unit, "mt", "heading starting with a unit name");
assert.deepEqual(r2.errors, []);
assert.match(r2.warnings.join(), /không nêu hạn/);
assert.equal(r2.payload.due, "2026-12-31");
assert.equal(
  r3.payload.unit,
  "vp",
  "'Văn phòng Đảng ủy xã' → Văn phòng Đảng ủy",
);
assert.equal(r3.payload.due, "2026-12-20");
assert.equal(r4.payload.unit, "kt");
assert.equal(r5.payload.unit, "xd");
assert.equal(r5.payload.due, "2026-12-15");
assert.match(r5.payload.title, /^Lập sổ theo dõi/);
assert.equal(r6.payload.unit, "xd");

// Same file again gives the same import codes (re-upload updates, no duplicates).
const again = await parseTaskDocx(
  await bytes([p("1. Ban Xây dựng Đảng"), p("Việc A trước ngày 10/12/2026.")]),
  data,
  "2026-12",
);
const again2 = await parseTaskDocx(
  await bytes([p("1. Ban Xây dựng Đảng"), p("Việc A trước ngày 10/12/2026.")]),
  data,
  "2026-12",
);
assert.equal(again[0].payload.importCode, again2[0].payload.importCode);
assert.match(again[0].payload.importCode, /^NVW202612_[0-9a-f]{16}$/);

// Unit accounts: unknown heading falls back to the account's unit.
rows = await parseTaskDocx(
  await bytes([p("1. Các chi bộ thôn"), p("Rà soát trước ngày 31/12/2026.")]),
  data,
  "2026-12",
  { defaultUnitId: "dtn", unitProposal: true },
);
assert.equal(rows[0].payload.unit, "dtn");
assert.deepEqual(rows[0].errors, []);

// 2. Auto-numbered lists (Word numbering, no typed "1.").
rows = await parseTaskDocx(
  await bytes(
    [
      new Paragraph({
        text: "Ban Xây dựng Đảng",
        numbering: { reference: "n", level: 0 },
      }),
      new Paragraph({
        text: "Hướng dẫn chi bộ trước ngày 18/12/2026.",
        numbering: { reference: "n", level: 1 },
      }),
      new Paragraph({
        text: "Văn phòng Đảng ủy",
        numbering: { reference: "n", level: 0 },
      }),
      p("Chuẩn bị phòng họp trong quý IV/2026."),
    ],
    {
      numbering: {
        config: [
          {
            reference: "n",
            levels: [
              {
                level: 0,
                format: LevelFormat.DECIMAL,
                text: "%1.",
                alignment: AlignmentType.LEFT,
              },
              {
                level: 1,
                format: LevelFormat.DECIMAL,
                text: "%1.%2.",
                alignment: AlignmentType.LEFT,
              },
            ],
          },
        ],
      },
    },
  ),
  data,
  "2026-12",
);
assert.equal(rows.length, 2);
assert.equal(rows[0].payload.unit, "xd");
assert.equal(rows[0].payload.due, "2026-12-18");
assert.equal(rows[1].payload.unit, "vp");
assert.equal(rows[1].payload.due, "2026-12-31");

// 3. Word table using the template's columns.
rows = await parseTaskFile(
  "giao-viec.docx",
  await bytes([
    new Table({
      rows: [
        new TableRow({
          children: [
            "STT",
            "Nội dung nhiệm vụ",
            "Đơn vị chủ trì",
            "Đơn vị phối hợp",
            "Thời hạn",
          ].map(cell),
        }),
        new TableRow({ children: ["I.", "", "", "", ""].map(cell) }),
        new TableRow({
          children: [
            "1",
            "Tổng kết công tác năm",
            "Ban Xây dựng Đảng",
            "Văn phòng Đảng ủy",
            "25/12/2026",
          ].map(cell),
        }),
        new TableRow({
          children: [
            "2",
            "Báo cáo chuyên đề",
            "Văn phòng Đảng ủy",
            "",
            "hoàn thành trước ngày 28/12/2026",
          ].map(cell),
        }),
      ],
    }),
  ]),
  data,
  "2026-12",
);
assert.equal(rows.length, 2);
assert.equal(rows[0].payload.unit, "xd");
assert.deepEqual(rows[0].payload.partners, ["vp"]);
assert.equal(rows[0].payload.due, "2026-12-25");
assert.equal(rows[1].payload.due, "2026-12-28");
assert.deepEqual(rows[1].errors, []);

// Nothing recognisable → clear message.
await assert.rejects(
  parseTaskDocx(await bytes([p("Chỉ là một đoạn văn.")]), data, "2026-12"),
  /Không tìm thấy nhiệm vụ trong file Word/,
);
console.log("task-docx: ok");
