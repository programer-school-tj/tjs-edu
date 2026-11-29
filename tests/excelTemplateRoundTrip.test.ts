import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { createFallbackFinanceTemplate } from "../helpers/fallbackFinanceTemplate";

const documentTypes = ["tariffing", "payroll", "timetable"] as const;

const normalizeMerges = (merges: unknown[]): string[] => merges.map((merge: any) => typeof merge === "string" ? merge : `${merge.from}:${merge.to}`).sort();
const normalizeAutoFilter = (filter: any): string | undefined => typeof filter === "string" ? filter : filter?.from && filter?.to ? `${filter.from}:${filter.to}` : undefined;

test("fallback finance workbooks retain their structure and formatting after XLSX round-trip", async () => {
  for (const type of documentTypes) {
    const original = createFallbackFinanceTemplate(type, "2026-2027", "2026-11");
    const originalSheet = original.worksheets[0];
    assert.ok(originalSheet);

    const originalSnapshot = {
      sheetNames: original.worksheets.map((sheet) => sheet.name),
      merges: normalizeMerges((originalSheet as any).model.merges as unknown[]),
      columnWidths: Array.from({ length: originalSheet.columnCount }, (_, index) => originalSheet.getColumn(index + 1).width),
      rowHeights: [1, 2, 4, 5, 142].map((row) => originalSheet.getRow(row).height),
      titleFont: originalSheet.getCell(type === "payroll" ? "B1" : "A1").font,
      headerFill: originalSheet.getCell("A4").fill,
      headerAlignment: originalSheet.getCell("A4").alignment,
      border: originalSheet.getCell("A5").border,
      orientation: originalSheet.pageSetup.orientation,
      paperSize: originalSheet.pageSetup.paperSize,
      fitToWidth: originalSheet.pageSetup.fitToWidth,
      frozenRows: originalSheet.views[0]?.state === "frozen" ? originalSheet.views[0].ySplit : 0,
      autoFilter: normalizeAutoFilter(originalSheet.autoFilter),
    };

    const buffer = await original.xlsx.writeBuffer();
    const reopened = new ExcelJS.Workbook();
    await reopened.xlsx.load(buffer);
    const sheet = reopened.worksheets[0];
    assert.ok(sheet);

    assert.deepEqual(reopened.worksheets.map((item) => item.name), originalSnapshot.sheetNames, type);
    assert.deepEqual(normalizeMerges((sheet as any).model.merges as unknown[]), originalSnapshot.merges, type);
    assert.deepEqual(Array.from({ length: sheet.columnCount }, (_, index) => sheet.getColumn(index + 1).width), originalSnapshot.columnWidths, type);
    assert.deepEqual([1, 2, 4, 5, 142].map((row) => sheet.getRow(row).height), originalSnapshot.rowHeights, type);
    assert.deepEqual(sheet.getCell(type === "payroll" ? "B1" : "A1").font, originalSnapshot.titleFont, type);
    assert.deepEqual(sheet.getCell("A4").fill, originalSnapshot.headerFill, type);
    assert.deepEqual(sheet.getCell("A4").alignment, originalSnapshot.headerAlignment, type);
    assert.deepEqual(sheet.getCell("A5").border, originalSnapshot.border, type);
    assert.equal(sheet.pageSetup.orientation, originalSnapshot.orientation, type);
    assert.equal(sheet.pageSetup.paperSize, originalSnapshot.paperSize, type);
    assert.equal(sheet.pageSetup.fitToWidth, originalSnapshot.fitToWidth, type);
    assert.equal(sheet.views[0]?.state === "frozen" ? sheet.views[0].ySplit : 0, originalSnapshot.frozenRows, type);
    assert.equal(normalizeAutoFilter(sheet.autoFilter), originalSnapshot.autoFilter, type);
  }
});

test("ExcelJS XLSX round-trip preserves representative editable workbook features", async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("RoundTrip");
  sheet.getColumn(1).width = 27;
  sheet.getColumn(2).hidden = true;
  sheet.getRow(3).height = 31;
  sheet.getRow(4).hidden = true;
  sheet.getCell("A4").value = "Hidden row content";
  sheet.mergeCells("A1:B1");
  sheet.getCell("A1").value = "Санҷиши нигоҳдории бланк";
  sheet.getCell("A1").font = { name: "Arial", size: 14, bold: true, color: { argb: "FF17365D" } };
  sheet.getCell("A1").alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  sheet.getCell("A2").value = 1250.5;
  sheet.getCell("A2").numFmt = '#,##0.00';
  sheet.getCell("B2").value = { formula: "A2*2", result: 2501 };
  sheet.getCell("A3").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2F0D9" } };
  sheet.getCell("A3").border = { bottom: { style: "double", color: { argb: "FF000000" } } };
  sheet.getCell("A3").dataValidation = { type: "list", allowBlank: true, formulae: ['"ҳа,не"'] };
  sheet.getCell("B3").value = { text: "OpenAI", hyperlink: "https://openai.com" };
  sheet.pageSetup = {
    paperSize: 9,
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printArea: "A1:B4",
    margins: { left: 0.2, right: 0.2, top: 0.35, bottom: 0.35, header: 0.15, footer: 0.15 },
  };

  const buffer = await workbook.xlsx.writeBuffer();
  const reopened = new ExcelJS.Workbook();
  await reopened.xlsx.load(buffer);
  const result = reopened.getWorksheet("RoundTrip");
  assert.ok(result);

  assert.deepEqual((result as any).model.merges, ["A1:B1"]);
  assert.equal(result.getColumn(1).width, 27);
  assert.equal(result.getColumn(2).hidden, true);
  assert.equal(result.getRow(3).height, 31);
  assert.equal(result.getRow(4).hidden, true);
  assert.equal(result.getCell("A1").font.bold, true);
  assert.equal(result.getCell("A1").alignment.horizontal, "center");
  assert.equal(result.getCell("A2").numFmt, '#,##0.00');
  assert.deepEqual(result.getCell("B2").value, { formula: "A2*2", result: 2501 });
  assert.equal((result.getCell("A3").fill as ExcelJS.FillPattern).fgColor?.argb, "FFE2F0D9");
  assert.equal(result.getCell("A3").border.bottom?.style, "double");
  assert.equal(result.getCell("A3").dataValidation?.type, "list");
  assert.equal((result.getCell("B3").value as ExcelJS.CellHyperlink).hyperlink, "https://openai.com");
  assert.equal(result.pageSetup.orientation, "landscape");
  assert.equal(result.pageSetup.fitToWidth, 1);
  assert.deepEqual(result.pageSetup.margins, { left: 0.2, right: 0.2, top: 0.35, bottom: 0.35, header: 0.15, footer: 0.15 });
});
