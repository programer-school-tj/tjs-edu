import type ExcelJS from "exceljs";

export type ExcelTemplateValidationOptions = {
  documentType: "tariffing" | "payroll" | "timetable";
  worksheetName: string;
  maxRows: number;
  maxColumns: number;
};

const EXPECTED_WORKBOOK_DIMENSIONS: Record<
  ExcelTemplateValidationOptions["documentType"],
  { rows: number; columns: number }
> = {
  tariffing: { rows: 143, columns: 26 },
  payroll: { rows: 152, columns: 30 },
  // The original timetable sheet has 91 technical columns. Its print area is
  // A1:AA81 (27 columns), so maxColumns is intentionally not its workbook width.
  timetable: { rows: 81, columns: 91 },
};

export function validateTemplateSheet(
  workbook: ExcelJS.Workbook,
  options: ExcelTemplateValidationOptions,
): ExcelJS.Worksheet {
  const worksheet = workbook.getWorksheet(options.worksheetName);
  if (!worksheet) {
    throw new Error(`Бланки ${options.documentType} бояд варақи «${options.worksheetName}»-ро дошта бошад.`);
  }

  const actualRows = worksheet.rowCount;
  const actualColumns = worksheet.columnCount;
  const expected = EXPECTED_WORKBOOK_DIMENSIONS[options.documentType];

  if (
    actualRows !== expected.rows ||
    actualColumns !== expected.columns ||
    options.maxRows > expected.rows ||
    options.maxColumns > expected.columns
  ) {
    throw new Error(
      `Андозаи бланк нодуруст аст: ${actualRows}×${actualColumns}; ` +
      `барои ${options.documentType} андозаи аслии ${expected.rows}×${expected.columns} лозим аст.`
    );
  }

  return worksheet;
}
