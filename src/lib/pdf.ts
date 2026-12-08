import type { jsPDF } from "jspdf";
import type { CellHookData } from "jspdf-autotable";
import { BANK_DETAILS } from "./services";

const BRAND: [number, number, number] = [218, 31, 38];
const logoUrl = "/pdf-header-logo.jpeg";

function getImageTypeFromDataUrl(dataUrl: string) {
  const match = /^data:image\/(png|jpeg|jpg|webp|bmp)(?:;[^,]*)?,/.exec(dataUrl);
  if (!match) return "JPEG";
  const type = match[1].toUpperCase();
  return type === "JPG" ? "JPEG" : type;
}

function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function convertBlobToPngDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error("Cannot create canvas context"));
        return;
      }
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to load image for conversion"));
    };
    img.src = url;
  });
}

async function urlToDataUrl(url?: string) {
  if (!url) return "";
  if (url.startsWith("data:image/")) return url;

  try {
    const resolvedUrl =
      typeof window !== "undefined" ? new URL(url, window.location.href).href : url;
    const res = await fetch(resolvedUrl, { mode: "cors" });
    if (!res.ok) {
      console.error(`Failed to fetch image URL (${res.status}): ${resolvedUrl}`);
      return "";
    }
    const contentType = res.headers.get("content-type")?.toLowerCase() ?? "";
    if (!contentType.startsWith("image/")) {
      console.error(`Unexpected image content type: ${contentType} for ${resolvedUrl}`);
      return "";
    }
    const blob = await res.blob();
    const type = blob.type.toLowerCase();
    if (type === "image/png" || type === "image/jpeg" || type === "image/jpg") {
      return await blobToDataUrl(blob);
    }
    return await convertBlobToPngDataUrl(blob);
  } catch (error) {
    console.error("Failed to convert image URL to data URL:", error, url);
    return "";
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const i = cursor++;
      results[i] = await fn(items[i], i);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

async function fetchWithRetry(url: string, retries = 2, timeoutMs = 15000): Promise<Response> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { mode: "cors", signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (err) {
      clearTimeout(timer);
      if (attempt === retries) throw err;
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  throw new Error("unreachable");
}

interface CompressedImage {
  data: string;
  width: number;
  height: number;
}

function compressImageDataUrl(
  dataUrl: string,
  maxDim = 1200,
  quality = 0.82,
): Promise<CompressedImage> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("no canvas context"));
      // JPEG has no alpha: paint white first so transparent PNGs don't turn black.
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      resolve({ data: canvas.toDataURL("image/jpeg", quality), width, height });
    };
    img.onerror = () => reject(new Error("image decode failed"));
    img.src = dataUrl;
  });
}

async function urlToCompressedDataUrl(
  url?: string,
  maxDim?: number,
  quality?: number,
): Promise<{ data: string; width: number; height: number; error?: string }> {
  if (!url) return { data: "", width: 0, height: 0 };
  try {
    let raw: string;
    if (url.startsWith("data:image/")) {
      raw = url;
    } else {
      const resolvedUrl =
        typeof window !== "undefined" ? new URL(url, window.location.href).href : url;
      const res = await fetchWithRetry(resolvedUrl);
      const contentType = res.headers.get("content-type")?.toLowerCase() ?? "";
      if (!contentType.startsWith("image/")) throw new Error(`bad content-type: ${contentType}`);
      const blob = await res.blob();
      raw = await blobToDataUrl(blob);
    }
    return await compressImageDataUrl(raw, maxDim, quality);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("Image failed:", url, msg);
    return { data: "", width: 0, height: 0, error: msg };
  }
}

async function header(doc: jsPDF, title: string, subtitle?: string) {
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setDrawColor(BRAND[0], BRAND[1], BRAND[2]);

  doc.setLineWidth(2);
  doc.line(0, 2, pageWidth, 2);

  doc.setLineWidth(0.5);
  doc.line(0, 6, pageWidth, 6);

  try {
    if (typeof window !== "undefined") {
      const logoData = await urlToDataUrl(logoUrl);
      if (logoData) {
        doc.addImage(logoData, getImageTypeFromDataUrl(logoData), 14, 6.4, 70, 18);
      }
    }
  } catch (err) {
    // Non-fatal — continue without logo
    console.error("Header logo not added:", err);
  }

  // doc.setFontSize(20);
  // doc.setTextColor(BRAND[0], BRAND[1], BRAND[2]);
  // doc.text("FUSIONPRO", 14, 18);
  // doc.setFontSize(9);
  // doc.setTextColor(110);
  // doc.text("RealArc Estates · Operations", 14, 23);
  doc.setFontSize(13);
  doc.setTextColor(20);
  doc.text(title, 200, 18, { align: "right" });
  if (subtitle) {
    doc.setFontSize(9);
    doc.setTextColor(110);
    doc.text(subtitle, 200, 23, { align: "right" });
  }
  doc.setDrawColor(220);
  doc.line(14, 28, 200, 28);
}

function getY(doc: jsPDF) {
  return (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
}

// ---------------- QUOTATION ----------------
export interface QuoteItem {
  type: "item" | "subtitle";
  description: string;
  unit?: string | null;
  qty: number;
  unit_cost: number;
  amount: number;
}
export interface QuotePdfInput {
  vatRate: number;
  vatAmount: number;
  projectTitle: string;
  service: string;
  location?: string | null;
  billTo?: string;
  quoteNo?: string;
  date: string;
  to?: string;
  forText?: string;
  items: QuoteItem[];
  labour: number;
  subtotal: number;
  grandTotal: number;
  authorisedBy?: string;
  notes?: string | null;
}

export async function generateQuotationPdf(doc: jsPDF, q: QuotePdfInput) {
  const { default: autoTable } = await import("jspdf-autotable");
  // const doc = new jsPDF();
  await header(doc, "QUOTATION", `No: ${q.quoteNo || "DRAFT"}  •  ${q.date}`);

  const y = 34;
  doc.setFontSize(10);
  doc.setTextColor(20);
  doc.text(`Bill To: ${q.billTo || "—"}`, 14, y);
  doc.text(`To: ${q.to || "—"}`, 14, y + 6);
  doc.text(`For: ${q.forText || "—"}`, 14, y + 12);
  doc.text(`Project: ${q.projectTitle}`, 120, y);
  doc.text(`Service: ${q.service}`, 120, y + 6);
  if (q.location) doc.text(`Location: ${q.location}`, 120, y + 12);

  autoTable(doc, {
    startY: y + 20,
    head: [["Description / Detail", "Unit", "Quantity", "Unit Cost (KES)", "Amount (KES)"]],
    body: q.items.map((i) => {
      if (i.type === "subtitle") {
        return [
          {
            content: i.description,
            colSpan: 5,
            styles: {
              // fillColor: [235, 235, 235],
              textColor: [30, 30, 30],
              fontStyle: "bold",
              halign: "center",
              valign: "middle",
              fontSize: 10,
            },
          },
        ];
      }

      return [
        i.description,
        i.unit ?? "",
        String(i.qty),
        i.unit_cost.toFixed(2),
        i.amount.toFixed(2),
      ];
    }),
    theme: "grid",

    styles: {
      fontSize: 9,
      cellPadding: 3,
      lineColor: [220, 220, 220],
      lineWidth: 0.2,
      valign: "middle",
    },

    headStyles: { fillColor: BRAND, textColor: 255, fontStyle: "bold", halign: "center" },
    columnStyles: {
      0: { cellWidth: 82 },
      1: { cellWidth: 22, halign: "center" },
      2: { cellWidth: 24, halign: "right" },
      3: { cellWidth: 32, halign: "right" },
      4: { cellWidth: 30, halign: "right" },
    },
    alternateRowStyles: {
      fillColor: [252, 252, 252],
    },
  });

  let fy = getY(doc) + 8;
  doc.setFontSize(10);
  doc.text(`Labour: KES ${q.labour.toFixed(2)}`, 200, fy, { align: "right" });
  doc.text(`Sub-total: KES ${q.subtotal.toFixed(2)}`, 200, fy + 7, { align: "right" });
  doc.text(`VAT (${q.vatRate}%): KES ${q.vatAmount.toFixed(2)}`, 200, fy + 14, { align: "right" });
  doc.setFontSize(12);
  doc.setFont("helvetica", "bold");
  doc.text(`Grand Total: KES ${q.grandTotal.toFixed(2)}`, 200, fy + 26, { align: "right" });
  doc.setFont("helvetica", "normal");

  fy += 24;
  doc.setFontSize(10);
  doc.text("Authorised By:", 14, fy);
  doc.setTextColor(90);
  doc.text(q.authorisedBy || "_______________________", 45, fy);
  doc.setTextColor(20);

  const paybillLines = [
    `Paybill Number: ${BANK_DETAILS.paybill_number}`,
    `Account Number: ${BANK_DETAILS.paybill_account_number}`,
  ];
  const bankLines = [
    `Bank Name: ${BANK_DETAILS.bank}`,
    `Branch: ${BANK_DETAILS.branch}`,
    `Account Name: ${BANK_DETAILS.account_name}`,
    `Account No.: ${BANK_DETAILS.account_number}`,
    `Bank Code: ${BANK_DETAILS.bank_code}`,
    `Swift Code: ${BANK_DETAILS.swift_code}`,
  ];

  const paymentHeight = 32 + Math.max(paybillLines.length, bankLines.length) * 6;
  const pageBottom = doc.internal.pageSize.getHeight() - 14;
  fy += 12;

  if (fy + paymentHeight > pageBottom) {
    doc.addPage();
    await header(doc, "QUOTATION", `No: ${q.quoteNo || "DRAFT"}  •  ${q.date}`);
    fy = 34;
  }

  doc.setFillColor(245, 245, 245);
  doc.rect(14, fy, 186, paymentHeight, "F");
  doc.setFontSize(10);
  doc.setTextColor(20);
  doc.text("Payment Details", 18, fy + 6);
  doc.setFontSize(9);
  doc.setTextColor(60);

  const paybillX = 18;
  const bankX = 110;

  doc.text("Paybill Payments", paybillX, fy + 16);
  paybillLines.forEach((line, index) => doc.text(line, paybillX, fy + 24 + index * 6));

  doc.text("Bank Payments", bankX, fy + 16);
  bankLines.forEach((line, index) => doc.text(line, bankX, fy + 24 + index * 6));

  if (q.notes) {
    doc.setTextColor(80);
    const noteLines = doc.splitTextToSize("Notes: " + q.notes, 186);
    let notesY = fy + paymentHeight + 8;
    if (notesY + noteLines.length * 5 > pageBottom) {
      doc.addPage();
      await header(doc, "QUOTATION", `No: ${q.quoteNo || "DRAFT"}  •  ${q.date}`);
      notesY = 34;
    }
    doc.text(noteLines, 14, notesY, { lineHeightFactor: 1.4 });
  }

  // doc.save(`Quotation-${(q.quoteNo || "draft").replace(/\W+/g, "_")}.pdf`);
}

// ---------------- INSPECTION ----------------
export interface InspectionPdfInput {
  workCategory: string;
  projectName: string;
  clientName: string;
  siteLocation: string;
  inspectionDate: string;
  inspectorName: string;
  technician: string;
  checklist: Array<{ item: string; remark?: string; pass: boolean }>;
  photoEvidence: InspectionPhotoRow[];
  /** Show the "During" section. Defaults to true only when at least one During photo exists. */
  includeDuring?: boolean;
  signatures: {
    client_name?: string;
    inspector_name?: string;
    technician_name?: string;
  };
}

export interface InspectionPhotoRow {
  before?: string;
  during?: string;
  after?: string;
  note?: string;
}

type PhotoStageKey = "before" | "during" | "after";

const INSPECTION_PHOTO_STAGES: Array<{
  key: PhotoStageKey;
  label: string;
  color: [number, number, number];
}> = [
  { key: "before", label: "Before", color: BRAND },
  { key: "during", label: "During", color: [217, 119, 6] },
  { key: "after", label: "After", color: [22, 138, 70] },
];

export function hasDuringPhotos(rows: InspectionPhotoRow[]) {
  return rows.some((r) => !!r.during);
}

interface PlacedPhoto {
  data: string;
  width: number;
  height: number;
  failed: boolean;
  caption?: string;
  label: string;
}

// Photo grid geometry (mm, A4 portrait): 2 per row, 14mm side margins.
const PHOTO_MARGIN_X = 14;
const PHOTO_GAP = 6;
const PHOTO_MAX_H = 100;
const PHOTO_BAR_H = 8;
const PHOTO_CAPTION_LINE = 3.8;

async function drawPhotoEvidence(
  doc: jsPDF,
  rows: InspectionPhotoRow[],
  stages: typeof INSPECTION_PHOTO_STAGES,
  startY: number,
): Promise<number> {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const bottom = pageH - 15;
  const cellW = (pageW - PHOTO_MARGIN_X * 2 - PHOTO_GAP) / 2;
  const failedImages: string[] = [];

  // Flatten rows into one photo list per stage. A row's note goes under its first shown photo.
  const jobs: Array<{ stage: number; url: string; caption?: string; label: string }> = [];
  rows.forEach((row, ri) => {
    let noteUsed = !row.note;
    stages.forEach((st, si) => {
      const url = row[st.key];
      if (!url) return;
      jobs.push({
        stage: si,
        url,
        caption: noteUsed ? undefined : row.note,
        label: `${st.label} #${ri + 1}`,
      });
      noteUsed = true;
    });
  });
  const loaded = await mapWithConcurrency(jobs, 6, async (j) => {
    const img = await urlToCompressedDataUrl(j.url, 1600, 0.8);
    if (img.error) failedImages.push(j.label);
    return { ...j, ...img };
  });
  const perStage: PlacedPhoto[][] = stages.map(() => []);
  for (const l of loaded) {
    perStage[l.stage].push({
      data: l.data,
      width: l.width,
      height: l.height,
      failed: !!l.error,
      caption: l.caption,
      label: l.label,
    });
  }

  let y = startY;
  doc.setFontSize(11);
  doc.setTextColor(20);
  doc.setFont("helvetica", "bold");
  if (y + 14 > bottom) {
    doc.addPage();
    y = 20;
  }
  doc.text("Photo Evidence", PHOTO_MARGIN_X, y);
  doc.setFont("helvetica", "normal");
  y += 4;

  const drawBar = (label: string, color: [number, number, number]) => {
    doc.setFillColor(color[0], color[1], color[2]);
    doc.rect(PHOTO_MARGIN_X, y, pageW - PHOTO_MARGIN_X * 2, PHOTO_BAR_H, "F");
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(255, 255, 255);
    doc.text(label, PHOTO_MARGIN_X + 3, y + 5.4);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(20);
    y += PHOTO_BAR_H + 4;
  };

  // Fit each photo inside its cell: never stretched or cropped.
  const measure = (p: PlacedPhoto) => {
    let w = cellW;
    let h = 40;
    if (!p.failed && p.width > 0 && p.height > 0) {
      const scale = Math.min(cellW / p.width, PHOTO_MAX_H / p.height);
      w = p.width * scale;
      h = p.height * scale;
    }
    doc.setFontSize(8);
    const lines = p.caption ? (doc.splitTextToSize(p.caption, cellW) as string[]) : [];
    return { w, h, lines, total: h + (lines.length ? lines.length * PHOTO_CAPTION_LINE + 2 : 0) };
  };

  for (let si = 0; si < stages.length; si++) {
    const st = stages[si];
    const photos = perStage[si];
    const sizes = photos.map(measure);
    // keep the bar together with at least its first row
    const firstRowH = Math.max(0, ...sizes.slice(0, 2).map((m) => m.total));
    if (y + PHOTO_BAR_H + 4 + (firstRowH || 10) > bottom) {
      doc.addPage();
      y = 20;
    } else if (si > 0) {
      y += 3;
    }
    drawBar(st.label, st.color);

    if (!photos.length) {
      doc.setFontSize(9);
      doc.setTextColor(120);
      doc.text(`No ${st.label.toLowerCase()} photos`, PHOTO_MARGIN_X + 2, y + 3);
      doc.setTextColor(20);
      y += 10;
      continue;
    }

    for (let i = 0; i < photos.length; i += 2) {
      const rowSizes = sizes.slice(i, i + 2);
      const rowH = Math.max(...rowSizes.map((m) => m.total));
      if (y + rowH > bottom) {
        doc.addPage();
        y = 20;
        drawBar(`${st.label} (continued)`, st.color);
      }
      rowSizes.forEach((m, c) => {
        const p = photos[i + c];
        const cellX = PHOTO_MARGIN_X + c * (cellW + PHOTO_GAP);
        const x = cellX + (cellW - m.w) / 2;
        if (p.failed || !p.data) {
          doc.setDrawColor(200);
          doc.setFillColor(245, 245, 245);
          doc.rect(cellX, y, cellW, m.h, "FD");
          doc.setFontSize(8);
          doc.setTextColor(150);
          doc.text("Image unavailable", cellX + cellW / 2, y + m.h / 2, { align: "center" });
          doc.setTextColor(20);
        } else {
          try {
            doc.addImage(p.data, "JPEG", x, y, m.w, m.h);
          } catch (err) {
            console.error("Failed to draw image:", err);
            failedImages.push(`${p.label} - render error`);
          }
        }
        if (m.lines.length) {
          doc.setFontSize(8);
          doc.setTextColor(60);
          doc.text(m.lines, cellX, y + m.h + 4);
          doc.setTextColor(20);
        }
      });
      y += rowH + 5;
    }
  }

  if (failedImages.length) {
    doc.setFontSize(8);
    doc.setTextColor(200, 0, 0);
    const msg = `Note: ${failedImages.length} image(s) could not be embedded: ${failedImages.join(", ")}`;
    const lines = doc.splitTextToSize(msg, pageW - PHOTO_MARGIN_X * 2) as string[];
    if (y + lines.length * 4 > bottom) {
      doc.addPage();
      y = 20;
    }
    doc.text(lines, PHOTO_MARGIN_X, y);
    doc.setTextColor(20);
    y += lines.length * 4 + 4;
  }
  return y;
}

export async function generateInspectionPdf(doc: jsPDF, input: InspectionPdfInput) {
  const { default: autoTable } = await import("jspdf-autotable");
  // const doc = new jsPDF();
  await header(doc, "INSPECTION REPORT", input.inspectionDate);
  const y = 34;
  doc.setFontSize(10);
  doc.setTextColor(20);
  const left = [
    `Work Category: ${input.workCategory}`,
    `Project Name: ${input.projectName}`,
    `Client Name: ${input.clientName}`,
    `Site Location: ${input.siteLocation}`,
  ];
  const right = [
    `Inspection Date: ${input.inspectionDate}`,
    `Inspector: ${input.inspectorName}`,
    `Technician: ${input.technician}`,
  ];
  left.forEach((l, i) => doc.text(l, 14, y + i * 6));
  right.forEach((l, i) => doc.text(l, 120, y + i * 6));

  const passCount = input.checklist.filter((c) => c.pass).length;
  const failCount = input.checklist.filter((c) => !c.pass).length;
  const boxWidth = 50;
  const boxHeight = 10;
  const boxY = y + 28;
  const tableLeft = 14;
  const tableRight = doc.internal.pageSize.getWidth() - 14;

  doc.setDrawColor(BRAND[0], BRAND[1], BRAND[2]);
  doc.setLineWidth(1);
  doc.line(tableLeft, boxY - 2, tableRight, boxY - 2);

  doc.setFillColor(0, 128, 0);
  doc.rect(tableLeft, boxY, boxWidth, boxHeight, "F");
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text(`Passed: ${passCount}`, tableLeft + 2, boxY + 7);

  doc.setFillColor(BRAND[0], BRAND[1], BRAND[2]);
  doc.rect(tableLeft + boxWidth + 8, boxY, boxWidth, boxHeight, "F");
  doc.text(`Failed: ${failCount}`, tableLeft + boxWidth + 10, boxY + 7);

  const tableStartY = boxY + boxHeight + 8;
  autoTable(doc, {
    startY: tableStartY,
    head: [["Work Item", "Remarks", "Status"]],
    body: input.checklist.map((c) => [c.item, c.remark ?? "", c.pass ? "PASS" : "FAIL"]),
    styles: { fontSize: 9 },
    headStyles: { fillColor: BRAND, textColor: 255 },
    columnStyles: { 2: { halign: "center", cellWidth: 22 } },
    didParseCell: (data: CellHookData) => {
      if (data.section !== "body" || data.column.index !== 2) return;
      const statusText = String(data.cell.text?.[0] ?? "");
      if (statusText === "PASS") {
        data.cell.styles.textColor = [0, 128, 0];
      } else if (statusText === "FAIL") {
        data.cell.styles.textColor = [255, 0, 0];
      }
    },
  });

  let fy = getY(doc) + 6;
  const stages = INSPECTION_PHOTO_STAGES.filter(
    (st) => st.key !== "during" || (input.includeDuring ?? hasDuringPhotos(input.photoEvidence)),
  );
  if (input.photoEvidence.length) {
    fy = (await drawPhotoEvidence(doc, input.photoEvidence, stages, fy)) + 4;
  }

  if (fy > 240) {
    doc.addPage();
    fy = 20;
  }
  doc.setFontSize(11);
  doc.text("Sign-off", 14, fy);
  fy += 6;
  doc.setFontSize(9);
  doc.setTextColor(80);
  const sigs = [
    { role: "Client", name: input.signatures.client_name ?? "—" },
    { role: "Inspector", name: input.signatures.inspector_name ?? "—" },
    { role: "Technician", name: input.signatures.technician_name ?? "—" },
  ];
  for (let i = 0; i < sigs.length; i++) {
    const s = sigs[i];
    const x = 14 + i * 62;
    // draw role label
    doc.text(`${s.role}:`, x, fy);
    const sigY = fy + 6;
    const sigW = 55;
    const sigH = 20;
    // if this looks like an image data URL, attempt to render it
    try {
      const val = s.name ?? "";
      if (typeof val === "string" && val.startsWith("data:image/")) {
        const imgData = await urlToDataUrl(val);
        if (imgData) {
          try {
            doc.addImage(imgData, getImageTypeFromDataUrl(imgData), x, sigY, sigW, sigH);
          } catch (err) {
            console.error("Failed to add signature image to PDF", err);
            doc.line(x, sigY + sigH + 4, x + sigW, sigY + sigH + 4);
          }
        } else {
          doc.line(x, sigY + sigH + 4, x + sigW, sigY + sigH + 4);
        }
      } else {
        doc.text(val || "—", x, sigY + 6);
        doc.line(x, sigY + sigH + 4, x + sigW, sigY + sigH + 4);
      }
    } catch (err) {
      console.error("Error rendering signature:", err);
      doc.line(x, sigY + sigH + 4, x + sigW, sigY + sigH + 4);
    }
    doc.text("Signature", x, sigY + sigH + 12);
  }

  // doc.save(`Inspection-${input.projectName.replace(/\W+/g, "_")}-${Date.now()}.pdf`);
}

// ---------------- WORKSHEET ----------------
export interface WorksheetPdfInput {
  clientName: string;
  jobNo: string;
  jobLocation: string;
  jobDate: string;
  jobType: string;
  technician: string;
  personInCharge: string;
  jobDescription: string;
  observations: Array<{ observation: string; action: string }>;
  imagesBefore: string[];
  signatures: { technician_name?: string; supervisor_name?: string; client_name?: string };
}

export async function generateWorksheetPdf(doc: jsPDF, w: WorksheetPdfInput) {
  const { default: autoTable } = await import("jspdf-autotable");
  // const doc = new jsPDF();
  await header(doc, "WORKSHEET", `Job ${w.jobNo}  •  ${w.jobDate}`);
  let y = 34;
  doc.setFontSize(10);
  doc.setTextColor(20);
  const rows: Array<[string, string]> = [
    ["Client Name", w.clientName],
    ["Job No.", w.jobNo],
    ["Job Location", w.jobLocation],
    ["Job Date", w.jobDate],
    ["Job Type", w.jobType],
    ["Technician", w.technician],
    ["Person in Charge", w.personInCharge],
  ];
  rows.forEach((r, i) => {
    const x = 14 + (i % 2) * 95;
    const yy = y + Math.floor(i / 2) * 6;
    doc.text(`${r[0]}: ${r[1]}`, x, yy);
  });
  y = y + Math.ceil(rows.length / 2) * 6 + 4;
  doc.setFontSize(9);
  doc.setTextColor(80);
  doc.text("Job Description:", 14, y);
  doc.setTextColor(20);
  doc.text(doc.splitTextToSize(w.jobDescription || "—", 186), 14, y + 5);

  autoTable(doc, {
    startY: y + 5 + Math.max(6, doc.splitTextToSize(w.jobDescription || "—", 186).length * 5),
    head: [["Technician's Observation", "Action to Be Taken"]],
    body: w.observations.map((o) => [o.observation, o.action]),
    styles: { fontSize: 9 },
    headStyles: { fillColor: BRAND, textColor: 255 },
  });
  let fy = getY(doc) + 8;
  if (w.imagesBefore.length) {
    doc.setFontSize(10);
    doc.text(`Images Before: ${w.imagesBefore.length} attached`, 14, fy);
    fy += 6;

    const imgData = await Promise.all(w.imagesBefore.map((img) => urlToDataUrl(img)));
    // Layout: 3 columns across the 186mm text width. Each image is fitted inside its
    // cell with its aspect ratio kept (never stretched/cropped). Before each row we check
    // the room left on the page and start a new page when it will not fit.
    const pageH = doc.internal.pageSize.getHeight();
    const bottomMargin = 15;
    const topMargin = 20;
    const cols = 3;
    const gap = 6;
    const cellW = (186 - gap * (cols - 1)) / cols;
    const cellH = 58;
    const valid = imgData.filter((d): d is string => !!d);
    for (let i = 0; i < valid.length; i += cols) {
      if (fy + cellH > pageH - bottomMargin) {
        doc.addPage();
        fy = topMargin;
      }
      for (let c = 0; c < cols && i + c < valid.length; c++) {
        const img = valid[i + c];
        const cellX = 14 + c * (cellW + gap);
        try {
          const props = doc.getImageProperties(img);
          const scale = Math.min(cellW / props.width, cellH / props.height);
          const w2 = props.width * scale;
          const h2 = props.height * scale;
          doc.addImage(
            img,
            getImageTypeFromDataUrl(img),
            cellX + (cellW - w2) / 2,
            fy + (cellH - h2) / 2,
            w2,
            h2,
          );
        } catch (err) {
          console.error("Failed to draw worksheet image:", err);
        }
      }
      fy += cellH + gap;
    }
  }
  if (fy > 240) {
    doc.addPage();
    fy = 20;
  }
  doc.setFontSize(11);
  doc.text("Signatures", 14, fy);
  fy += 6;
  doc.setFontSize(9);
  const sigs = [
    { role: "Technician", name: w.signatures.technician_name ?? "—" },
    { role: "Supervisor", name: w.signatures.supervisor_name ?? "—" },
    { role: "Client", name: w.signatures.client_name ?? "—" },
  ];
  sigs.forEach((s, i) => {
    const x = 14 + i * 62;
    doc.text(`${s.role}: ${s.name}`, x, fy);
    doc.line(x, fy + 14, x + 55, fy + 14);
    doc.text("Signature", x, fy + 19);
  });
  // doc.save(`Worksheet-${w.jobNo.replace(/\W+/g, "_") || "job"}-${Date.now()}.pdf`);
}

export async function generateProjectPdf({
  project,
  quotation,
  inspection,
  worksheet,
}: {
  project: {
    title: string;
    location?: string | null;
    service: string;
  };
  quotation: QuotePdfInput;
  inspection: InspectionPdfInput;
  worksheet: WorksheetPdfInput;
}) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF();

  //
  // Cover Page
  //

  await header(doc, "PROJECT REPORT");

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  const centerX = pageWidth / 2;
  const centerY = pageHeight / 2;

  // Vertical spacing
  const titleY = centerY - 25;
  const projecttitleY = centerY - 8;
  const locationY = centerY + 8;
  const serviceY = centerY + 20;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(40);
  doc.text("Overall Project Report", centerX, titleY, {
    align: "center",
  });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(16);
  doc.text(`Project Title: ${project.title}`, centerX, projecttitleY, {
    align: "center",
  });
  doc.text(`Location: ${project.location ?? "-"}`, centerX, locationY, {
    align: "center",
  });

  doc.text(`Service: ${project.service}`, centerX, serviceY, {
    align: "center",
  });

  //
  // Quotation
  //

  doc.addPage();
  await generateQuotationPdf(doc, quotation);

  //
  // Inspection
  //

  doc.addPage();
  await generateInspectionPdf(doc, inspection);

  //
  // Worksheet
  //

  doc.addPage();
  await generateWorksheetPdf(doc, worksheet);

  doc.save(`${project.title}-Project-Report.pdf`);
}

// ---------------- CSV ----------------
export function downloadCsv(filename: string, rows: Array<Record<string, unknown>>) {
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))].join(
    "\n",
  );
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
