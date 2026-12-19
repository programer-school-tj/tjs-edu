import type ExcelJS from "exceljs";

export type ExcelTemplateValidationOptions = {
  documentType: "tariffing" | "payroll" | "timetable";
  worksheetName: string;
  maxRows: number;
  maxColumns: number;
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
  if (actualRows < options.maxRows || actualColumns < options.maxColumns) {
    throw new Error(
      `Андозаи бланк нодуруст аст: ${actualRows}×${actualColumns}; ` +
      `барои ${options.documentType} ҳадди ақал ${options.maxRows}×${options.maxColumns} лозим аст.`
    );
  }
  return worksheet;
}
