import { taskImportHeaders, unitKey } from "./task-excel";

/**
 * Turn a Word file into the same rows as the Excel template (header row +
 * data rows), so Excel and Word imports share one validation path.
 *
 * Two layouts are read:
 * - A Word table whose header has "Nội dung nhiệm vụ" (or "Nội dung" with
 *   "Chủ trì"/"Thời hạn"): every row is a task, columns as in the template.
 * - A công văn giao nhiệm vụ: numbered sections ("1. Ban Xây dựng Đảng",
 *   "1.1. Quán triệt…", "a) …"). Each lowest-level section is one task; the
 *   nearest heading naming a unit is the đơn vị chủ trì, deadlines such as
 *   "trước ngày 31/12/2026" or "trong tháng 12/2026" become the thời hạn.
 */
export const docxExtraHeaders = ["Cảnh báo"];

const W_BODY = /<w:body>([\s\S]*)<\/w:body>/;
const norm = (v: any) =>
  String(v ?? "")
    .normalize("NFC")
    .replace(/[ \s]+/g, " ")
    .trim()
    .toLocaleLowerCase("vi");
const decode = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) =>
      String.fromCodePoint(parseInt(n, 16)),
    )
    .replace(/&amp;/g, "&");
const attr = (xml: string, tag: string, name = "w:val") => {
  const m = xml.match(new RegExp(`<${tag}\\b[^>]*\\b${name}="([^"]*)"`));
  return m ? m[1] : "";
};

type Block = { kind: "p"; xml: string } | { kind: "tbl"; xml: string };

/** Split XML into top-level <w:p> and <w:tbl> elements (nesting aware). */
function topBlocks(xml: string): Block[] {
  const out: Block[] = [];
  const re = /<w:(p|tbl)(?=[\s>/])[^>]*?(\/?)>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const tag = m[1] as "p" | "tbl";
    const start = m.index;
    if (m[2] === "/") {
      out.push({ kind: tag, xml: m[0] });
      continue;
    }
    const open = new RegExp(
      `<w:${tag}(?=[\\s>/])[^>]*?(\\/?)>|<\\/w:${tag}>`,
      "g",
    );
    open.lastIndex = re.lastIndex;
    let depth = 1,
      t: RegExpExecArray | null;
    while (depth && (t = open.exec(xml))) {
      if (t[0].startsWith("</")) depth--;
      else if (t[1] !== "/") depth++;
    }
    const end = depth ? xml.length : open.lastIndex;
    out.push({ kind: tag, xml: xml.slice(start, end) });
    re.lastIndex = end;
  }
  return out;
}

/** Children with a given tag one level down (used for w:tr inside w:tbl, w:tc inside w:tr). */
function children(xml: string, tag: string) {
  const inner = xml.replace(/^<[^>]+>/, "").replace(/<\/[^>]+>$/, "");
  const out: string[] = [];
  const re = new RegExp(
    `<w:${tag}(?=[\\s>])[^>]*>|<w:tbl(?=[\\s>])[^>]*>`,
    "g",
  );
  let m: RegExpExecArray | null;
  while ((m = re.exec(inner))) {
    const isTbl = m[0].startsWith("<w:tbl");
    const name = isTbl ? "tbl" : tag;
    const scan = new RegExp(`<w:${name}(?=[\\s>])[^>]*>|<\\/w:${name}>`, "g");
    scan.lastIndex = re.lastIndex;
    let depth = 1,
      t: RegExpExecArray | null;
    while (depth && (t = scan.exec(inner)))
      depth += t[0].startsWith("</") ? -1 : 1;
    const end = depth ? inner.length : scan.lastIndex;
    if (!isTbl) out.push(inner.slice(m.index, end));
    re.lastIndex = end;
  }
  return out;
}

type Numbering = {
  label: (pXml: string) => string;
};

function roman(n: number) {
  const map: [number, string][] = [
    [1000, "M"],
    [900, "CM"],
    [500, "D"],
    [400, "CD"],
    [100, "C"],
    [90, "XC"],
    [50, "L"],
    [40, "XL"],
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ];
  let s = "";
  for (const [v, r] of map)
    while (n >= v) {
      s += r;
      n -= v;
    }
  return s;
}

/** Rebuild automatic list labels ("1.", "1.1.", "a)") from numbering.xml. */
function numbering(xml: string): Numbering {
  const abstract = new Map<
    string,
    Map<number, { fmt: string; text: string; start: number }>
  >();
  for (const a of xml.match(/<w:abstractNum\b[\s\S]*?<\/w:abstractNum>/g) ||
    []) {
    const id = attr(a, "w:abstractNum", "w:abstractNumId");
    const levels = new Map<
      number,
      { fmt: string; text: string; start: number }
    >();
    for (const l of a.match(/<w:lvl\b[\s\S]*?<\/w:lvl>/g) || [])
      levels.set(Number(attr(l, "w:lvl", "w:ilvl")), {
        fmt: attr(l, "w:numFmt") || "decimal",
        text: decode(attr(l, "w:lvlText")),
        start: Number(attr(l, "w:start") || 1),
      });
    abstract.set(id, levels);
  }
  const nums = new Map<string, string>();
  for (const n of xml.match(/<w:num\b[\s\S]*?<\/w:num>/g) || [])
    nums.set(attr(n, "w:num", "w:numId"), attr(n, "w:abstractNumId"));
  const counters = new Map<string, number[]>();
  const format = (fmt: string, n: number) =>
    fmt === "upperRoman"
      ? roman(n)
      : fmt === "lowerRoman"
        ? roman(n).toLowerCase()
        : fmt === "upperLetter"
          ? String.fromCharCode(64 + ((n - 1) % 26) + 1)
          : fmt === "lowerLetter"
            ? String.fromCharCode(96 + ((n - 1) % 26) + 1)
            : String(n);
  return {
    label(p) {
      const pPr = p.match(/<w:pPr>[\s\S]*?<\/w:pPr>/)?.[0] || "";
      const numId = attr(pPr, "w:numId");
      if (!numId || numId === "0") return "";
      const levels = abstract.get(nums.get(numId) || "");
      if (!levels) return "";
      const ilvl = Number(attr(pPr, "w:ilvl") || 0);
      const lvl = levels.get(ilvl);
      if (!lvl || lvl.fmt === "none") return "";
      if (lvl.fmt === "bullet") return "-";
      const c = counters.get(numId) || [];
      c[ilvl] = c[ilvl] === undefined ? lvl.start : c[ilvl] + 1;
      c.length = ilvl + 1;
      counters.set(numId, c);
      return lvl.text.replace(/%(\d)/g, (_, k) => {
        const i = Number(k) - 1;
        const l = levels.get(i);
        return format(l?.fmt || "decimal", c[i] ?? l?.start ?? 1);
      });
    },
  };
}

function paragraphText(p: string) {
  let s = "";
  const re = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>|<w:cr\/>/g;
  let m: RegExpExecArray | null;
  // Skip text inside text boxes/drawings: they are not part of the paragraph flow.
  const flow = p.replace(/<w:txbxContent>[\s\S]*?<\/w:txbxContent>/g, "");
  while ((m = re.exec(flow)))
    s += m[1] !== undefined ? decode(m[1]) : m[0] === "<w:tab/>" ? " " : "\n";
  return s.replace(/[ \t ]+/g, " ").trim();
}

function cellText(tc: string) {
  return topBlocks(tc)
    .filter((b) => b.kind === "p")
    .map((b) => paragraphText(b.xml))
    .filter(Boolean)
    .join("\n");
}

function tableRows(tbl: string) {
  return children(tbl, "tr").map((tr) =>
    children(tr, "tc").flatMap((tc) => {
      const span = Number(attr(tc, "w:gridSpan") || 1);
      const merged = /<w:vMerge(?![^>]*w:val="restart")[^>]*\/>/.test(
        tc.match(/<w:tcPr>[\s\S]*?<\/w:tcPr>/)?.[0] || "",
      );
      const text = merged ? "" : cellText(tc);
      return [text, ...Array(Math.max(0, span - 1)).fill("")];
    }),
  );
}

const pad = (n: number | string) => String(n).padStart(2, "0");
const validDate = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
};
const lastDay = (y: number, m: number) =>
  new Date(Date.UTC(y, m, 0)).getUTCDate();
const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4 };
const DATE = String.raw`(\d{1,2})\s*(?:[/.-]|\s+tháng\s+)\s*(\d{1,2})\s*(?:[/.-]|,?\s+năm\s+)\s*(\d{4})`;
const MONTH = String.raw`(\d{1,2})\s*(?:[/.-]|,?\s+năm\s+)\s*(\d{4})`;

/** Latest deadline written in the text, as dd/mm/yyyy, or "". */
export function findDeadline(text: string) {
  const s = norm(text);
  const found: string[] = [];
  const add = (y: number, m: number, d: number) => {
    if (y >= 2000 && y <= 2100 && validDate(y, m, d))
      found.push(`${y}-${pad(m)}-${pad(d)}`);
  };
  const day = new RegExp(
    String.raw`(?:trước|chậm nhất(?:\s+là)?|hạn(?:\s+chót)?|đến hết|đến|không quá|xong|trong|hoàn thành)\s*(?:ngày\s*)?` +
      DATE,
    "g",
  );
  for (const m of s.matchAll(day)) add(+m[3], +m[2], +m[1]);
  const month = new RegExp(
    String.raw`(?:trong|hết|cuối|đến hết)\s+tháng\s+` + MONTH,
    "g",
  );
  for (const m of s.matchAll(month)) add(+m[2], +m[1], lastDay(+m[2], +m[1]));
  const quarter = new RegExp(
    String.raw`(?:trong|hết|cuối|đến hết)\s+quý\s+(iv|iii|ii|i|[1-4])\s*(?:[/.-]|,?\s+năm\s+)\s*(\d{4})`,
    "g",
  );
  for (const m of s.matchAll(quarter)) {
    const q = ROMAN[m[1]] || Number(m[1]);
    add(+m[2], q * 3, lastDay(+m[2], q * 3));
  }
  const year = /(?:trong|hết|cuối|đến hết)\s+năm\s+(\d{4})/g;
  for (const m of s.matchAll(year)) add(+m[1], 12, 31);
  if (!found.length) return "";
  const last = found.sort().at(-1)!;
  return `${last.slice(8)}/${last.slice(5, 7)}/${last.slice(0, 4)}`;
}

/** Stable short code so uploading the same Word file again updates instead of duplicating. */
function stableCode(month: string, seed: string) {
  let a = 0x811c9dc5,
    b = 0x01000193 ^ 0x5bd1e995;
  for (const ch of seed) {
    const c = ch.codePointAt(0)!;
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return `NVW${month.replace("-", "")}_${a.toString(16).padStart(8, "0")}${b.toString(16).padStart(8, "0")}`;
}

/** Find the unit a heading names: exact, then the longest unit name it contains. */
function unitInHeading(heading: string, units: any[]) {
  const key = unitKey(heading);
  const variants = (name: string) => {
    const k = unitKey(name);
    const v = new Set([k, k.replace(/^cơ quan /, "")]);
    for (const x of [...v]) v.add(x.replace(/ xã$/, ""));
    return [...v].filter((x) => x.length >= 3);
  };
  const exact = units.filter((u) =>
    variants(u.name).some((v) => v === key || v === key.replace(/ xã$/, "")),
  );
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  // "Ủy ban MTTQ Việt Nam xã và các đoàn thể…" → Cơ quan Ủy ban MTTQ Việt Nam xã.
  // Only a heading that starts with the name counts, so a task heading that
  // merely mentions a unit ("Phối hợp với Đoàn Thanh niên…") is not taken.
  const hits = units
    .map((u) => ({
      u,
      len: Math.max(
        0,
        ...variants(u.name)
          .filter((v) => (key + " ").startsWith(v + " "))
          .map((v) => v.length),
      ),
    }))
    .filter((h) => h.len > 0)
    .sort((x, y) => y.len - x.len);
  if (!hits.length || (hits[1] && hits[1].len === hits[0].len)) return null;
  return hits[0].u;
}

const HEADING: [number, RegExp][] = [
  [1, /^([IVXLC]+)\s*[.:-]\s+(.*)$/],
  [4, /^(\d+\.\d+\.\d+)\.?\s+(.*)$/],
  [3, /^(\d+\.\d+)\.?\s+(.*)$/],
  [2, /^(\d+)\s*[.)]\s+(.*)$/],
  [5, /^([a-zđ])\s*\)\s+(.*)$/i],
];
const headingOf = (text: string) => {
  for (const [level, re] of HEADING) {
    const m = text.match(re);
    if (m && m[2].trim()) return { level, num: m[1], text: m[2].trim() };
  }
  return null;
};
const STOP = /^(nơi nhận|phụ lục|t\/m |tm\. |k\/t |kt\. |\(kèm theo)/i;

export async function docxToTaskRows(
  bytes: ArrayBuffer,
  data: any,
  month: string,
  options: { defaultUnitId?: string } = {},
): Promise<any[][]> {
  const xlsx: any = await import("xlsx");
  const X = xlsx.default || xlsx;
  let zip: any;
  try {
    zip = X.CFB.read(new Uint8Array(bytes), { type: "array" });
  } catch {
    throw new Error(
      "Không đọc được file Word. Hãy lưu lại dưới dạng .docx rồi thử lại.",
    );
  }
  const file = (path: string) => {
    const i = zip.FullPaths.findIndex((p: string) => p.endsWith("/" + path));
    return i < 0 ? "" : new TextDecoder().decode(zip.FileIndex[i].content);
  };
  const doc = file("word/document.xml");
  const body = doc.match(W_BODY)?.[1];
  if (!body) throw new Error("File không phải văn bản Word .docx hợp lệ.");
  const num = numbering(file("word/numbering.xml"));
  const units = data.units.filter((u: any) => u.active);
  const headers = [...taskImportHeaders, ...docxExtraHeaders];
  const H = (name: string) => headers.indexOf(name);
  const blocks = topBlocks(body);
  const tables = blocks
    .filter((b) => b.kind === "tbl")
    .map((b) => tableRows(b.xml));

  // Layout 1: a Word table using the template's columns.
  const columnOf = (h: string) => {
    const k = norm(h);
    if (
      [
        "nội dung nhiệm vụ",
        "nội dung",
        "nhiệm vụ",
        "nội dung công việc",
        "tên nhiệm vụ",
      ].includes(k)
    )
      return "Nội dung nhiệm vụ";
    if (k.includes("phối hợp")) return "Đơn vị phối hợp";
    if (k.includes("chủ trì") || k === "đơn vị thực hiện" || k === "đơn vị")
      return "Đơn vị chủ trì";
    if (k === "ngày giao") return "Ngày giao";
    if (
      k.includes("thời hạn") ||
      k.includes("hạn hoàn thành") ||
      k === "hạn" ||
      k === "thời gian hoàn thành"
    )
      return "Thời hạn hoàn thành";
    if (k.includes("ký hiệu") || k === "văn bản" || k === "số văn bản")
      return "Số, ký hiệu văn bản";
    if (k === "ghi chú") return "Ghi chú";
    if (k === "mã nhập") return "Mã nhập";
    return "";
  };
  for (const rows of tables) {
    const hi = rows.findIndex((r) => {
      const cols = r.map(columnOf);
      return (
        cols.includes("Nội dung nhiệm vụ") &&
        (cols.includes("Đơn vị chủ trì") ||
          cols.includes("Thời hạn hoàn thành"))
      );
    });
    if (hi < 0) continue;
    const map = rows[hi].map(columnOf);
    const out: any[][] = [headers];
    rows.slice(hi + 1).forEach((r, i) => {
      const row = Array(headers.length).fill("");
      map.forEach((name, c) => {
        if (name && r[c] && !row[H(name)]) row[H(name)] = r[c];
      });
      const title = String(row[H("Nội dung nhiệm vụ")]).trim();
      const filled = r.filter((c) => String(c).trim()).length;
      // Group rows ("I. Khối Đảng") carry no task.
      if (!title || (filled === 1 && /^[IVXLC]+\s*[.:-]/.test(title))) return;
      const due = String(row[H("Thời hạn hoàn thành")]);
      if (
        due &&
        !/^\d{1,2}\s*[/.-]\s*\d{1,2}\s*[/.-]\s*\d{2,4}$/.test(due.trim())
      )
        row[H("Thời hạn hoàn thành")] = findDeadline(due) || due;
      row[H("Đơn vị phối hợp")] = String(row[H("Đơn vị phối hợp")]).replace(
        /\n/g,
        ";",
      );
      if (!row[H("Mã nhập")])
        row[H("Mã nhập")] = stableCode(month, `t${i}|${title}`);
      out.push(row);
    });
    if (out.length > 1) return out;
  }

  // Layout 2: công văn with numbered sections.
  const paras: string[] = [];
  let headerText = "";
  let started = false;
  for (const b of blocks) {
    if (b.kind === "tbl") {
      const text = tableRows(b.xml).flat().join("\n");
      if (!started) headerText += "\n" + text;
      else if (/(^|\n)\s*nơi nhận/i.test(text)) break;
      continue;
    }
    const label = num.label(b.xml);
    const raw = paragraphText(b.xml);
    const text = label && raw ? `${label} ${raw}` : raw;
    if (!text) continue;
    if (started && STOP.test(text)) break;
    if (!started && headingOf(text)) started = true;
    if (started) paras.push(text);
    else headerText += "\n" + text;
  }
  type Node = {
    level: number;
    num: string;
    text: string;
    body: string[];
    parent: Node | null;
    children: Node[];
  };
  const root: Node = {
    level: 0,
    num: "",
    text: "",
    body: [],
    parent: null,
    children: [],
  };
  let cur = root;
  for (const p of paras) {
    const h = headingOf(p);
    if (!h) {
      cur.body.push(p.replace(/^[-–•]\s*/, "- ").trim());
      continue;
    }
    while (cur !== root && cur.level >= h.level) cur = cur.parent!;
    const node: Node = { ...h, body: [], parent: cur, children: [] };
    cur.children.push(node);
    cur = node;
  }
  const docNo =
    headerText.match(/(?:^|\n)\s*Số[:\s]*([0-9][^\s,;]*\/[^\s,;]+)/i)?.[1] ||
    "";
  const signed = norm(headerText).match(
    /ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(\d{4})/,
  );
  const assigned = signed
    ? `${pad(signed[1])}/${pad(signed[2])}/${signed[3]}`
    : "";
  const subject =
    headerText.match(/(?:^|\n)\s*(V\/v[^\n]*)/i)?.[1]?.trim() || "";
  const knownDoc = docNo
    ? data.documents?.find((d: any) => norm(d.number) === norm(docNo))
    : null;
  const source = [docNo && `Văn bản số ${docNo}`, subject]
    .filter(Boolean)
    .join(" ");
  const monthEnd = `${pad(lastDay(+month.slice(0, 4), +month.slice(5)))}/${month.slice(5)}/${month.slice(0, 4)}`;
  const out: any[][] = [headers];
  const leaves: Node[] = [];
  const walk = (n: Node) =>
    n.children.length ? n.children.forEach(walk) : n !== root && leaves.push(n);
  walk(root);
  for (const leaf of leaves) {
    const chain: Node[] = [];
    for (let n: Node | null = leaf; n && n !== root; n = n.parent)
      chain.unshift(n);
    const unitNode = chain.find((n) => unitInHeading(n.text, units));
    const unit = unitNode ? unitInHeading(unitNode.text, units) : null;
    const isUnitLabel = unitNode === leaf;
    const title = (
      isUnitLabel && leaf.body.length
        ? leaf.body.join("\n")
        : [
            leaf.text.replace(/[:.]$/, "") + (leaf.body.length ? ":" : ""),
            ...leaf.body,
          ].join("\n")
    ).trim();
    const own = [leaf.text, ...leaf.body].join("\n");
    const inherited = chain
      .slice(0, -1)
      .map((n) => n.body.join("\n"))
      .join("\n");
    let due = findDeadline(own) || findDeadline(inherited);
    const warnings: string[] = [];
    if (!due) {
      due = monthEnd;
      warnings.push(
        `Văn bản không nêu hạn cụ thể, tạm lấy hạn cuối kỳ ${monthEnd}; kiểm tra lại trước khi lưu`,
      );
    }
    let unitCell = unit?.name || "";
    if (!unit) {
      // Keep the heading so the error names it; unit accounts fall back to their own unit.
      const top = chain[0];
      unitCell = options.defaultUnitId ? "" : top.text;
      if (options.defaultUnitId)
        warnings.push(
          `Không nhận ra đơn vị trong mục "${top.text}", dùng đơn vị của tài khoản`,
        );
    }
    const section = chain.map((n) => n.num).join(" › ");
    const row = Array(headers.length).fill("");
    row[H("Nội dung nhiệm vụ")] = title;
    row[H("Đơn vị chủ trì")] = unitCell;
    row[H("Ngày giao")] = assigned;
    row[H("Thời hạn hoàn thành")] = due;
    row[H("Số, ký hiệu văn bản")] = knownDoc ? knownDoc.number : "";
    row[H("Ghi chú")] = [!knownDoc && source, `Mục ${section}`]
      .filter(Boolean)
      .join(" · ");
    row[H("Mã nhập")] = stableCode(month, `${docNo}|${section}|${title}`);
    row[H("Cảnh báo")] = warnings.join("\n");
    out.push(row);
  }
  if (out.length < 2)
    throw new Error(
      "Không tìm thấy nhiệm vụ trong file Word. Đánh số nhiệm vụ theo mục (1., 1.1., a)…) hoặc dùng bảng có cột Nội dung nhiệm vụ.",
    );
  return out;
}
