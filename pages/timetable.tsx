import React, { useEffect, useState } from "react";
import ExcelJS from "exceljs";
import { useNavigate } from "react-router-dom";
import { getInstitutions } from "../endpoints/institutions/create_POST.schema";
import { getClasses } from "../helpers/educationClient";
import { getStaff } from "../helpers/staffClient";
import { getTimetable, addTimetable, getTeachingLoads, addTeachingLoad, generateTimetable, importTimetableRows, getStaffAvailability, saveStaffAvailability, getTimetableSettings, saveTimetableSettings, syncTimetableSettingsOutbox, syncFinanceMutationOutbox } from "../helpers/financeScheduleClient";
import { PlanQuotaNotice } from "../components/PlanQuotaNotice";
import { ExcelTemplateEditor } from "../components/ExcelTemplateEditor";
import styles from "./timetable.module.css";
import { LanguageSwitcher } from "../components/LanguageSwitcher";
import { useLanguage } from "../helpers/i18n";
import { useAuth } from "../helpers/useAuth";

type QuotaNotice = "warning" | "limit" | null;

export default function TimetablePage() {
  const nav = useNavigate();
  const { t } = useLanguage();
  const { authState } = useAuth();
  const userId = authState.type === "authenticated" ? authState.user.id : null;
  const days = ["", t("common.monday"), t("common.tuesday"), t("common.wednesday"), t("common.thursday"), t("common.friday"), t("common.saturday")];
  const [schools, setSchools] = useState<any[]>([]);
  const [school, setSchool] = useState("");
  const [classes, setClasses] = useState<any[]>([]);
  const [staff, setStaff] = useState<any[]>([]);
  const [rows, setRows] = useState<any[]>([]);
  const [loads, setLoads] = useState<any[]>([]);
  const [availabilitySlots, setAvailabilitySlots] = useState<any[]>([]);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [timetableSettings, setTimetableSettings] = useState<any>({
    schoolDays: 6, maxLessonsPerDay: 6, teacherDailyLimit: 6, classDailyLimit: 6,
    shiftSplitGrade: 7, teacherDailyLimits: {}, classDailyLimits: {},
  });
  const [availabilityStaffId, setAvailabilityStaffId] = useState("");
  const [availabilityWeekday, setAvailabilityWeekday] = useState("5");
  const [availabilityShift, setAvailabilityShift] = useState("0");
  const [availabilityLesson, setAvailabilityLesson] = useState("0");
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [loadBusy, setLoadBusy] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [importStatus, setImportStatus] = useState("");
  const [loadForm, setLoadForm] = useState({ classId: "", staffId: "", subject: "", weeklyHours: "1" });
  const [year, setYear] = useState("2026-2027");
  const [gridClassId, setGridClassId] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [quotaNotice, setQuotaNotice] = useState<QuotaNotice>(null);
  const [f, setF] = useState({ classId: "", staffId: "", subject: "", weekday: "1", lessonNumber: "1", room: "" });

  useEffect(() => {
    const sync = () => { if (userId !== null) { void Promise.all([syncTimetableSettingsOutbox(userId), syncFinanceMutationOutbox(userId, "timetable")]).then((results) => { const failed = results[1].permanentFailures[0]; if (failed) setErr(failed.lastError || "Сабти офлайн рад карда шуд."); else if (school) void getTimetable(school, year, userId ?? undefined).then(setRows).catch(() => undefined); }).catch(() => undefined); } };
    sync();
    window.addEventListener("online", sync);
    return () => window.removeEventListener("online", sync);
  }, [userId, school, year]);

  useEffect(() => {
    if (userId === null) return;
    void getInstitutions(userId).then((items) => {
      const approved = items.filter((item: any) => item.status === "approved");
      setSchools(approved);
      if (approved[0]) setSchool(approved[0].id);
    }).catch((error) => setErr(error.message));
  }, [userId]);

  useEffect(() => {
    if (!school || userId === null) return;
    void Promise.all([getClasses(school, userId ?? undefined), getStaff(school, userId ?? undefined)]).then(([classRows, staffRows]) => {
      setClasses(classRows);
      setGridClassId((current) => current || classRows[0]?.id || "");
      setStaff(staffRows.filter((item: any) => item.isActive));
      setAvailabilityStaffId(staffRows.find((item: any) => item.isActive)?.id || "");
      setF((value) => ({ ...value, classId: classRows[0]?.id || "", staffId: staffRows.find((item: any) => item.isActive)?.id || "" }));
      setLoadForm((value) => ({ ...value, classId: classRows[0]?.id || "", staffId: staffRows.find((item: any) => item.isActive)?.id || "" }));
    }).catch((error) => setErr(error.message));
  }, [school, userId]);

  useEffect(() => {
    if (school && userId !== null) void Promise.all([getTimetable(school, year, userId), getTeachingLoads(school, year, userId), getStaffAvailability(school, year, userId), getTimetableSettings(school, year, userId)]).then(([entries, allocations, availability, settings]) => { setRows(entries); setLoads(allocations); setAvailabilitySlots(availability); setTimetableSettings(settings); }).catch((error) => setErr(error.message));
  }, [school, year, userId]);

  const selectedTeacher = staff.find((item) => item.id === f.staffId);
  const selectedGridClass = classes.find((item) => item.id === gridClassId);
  const classGridRows = rows.filter((row) => row.classId === gridClassId);
  const gridCell = (weekday: number, lessonNumber: number) => classGridRows.find((row) => row.weekday === weekday && row.lessonNumber === lessonNumber);
  const teacherScheduledHours = rows.filter((row) => row.staffId === f.staffId).length;
  const teacherRemainingHours = selectedTeacher?.workloadHours === null || selectedTeacher?.workloadHours === undefined
    ? null
    : Math.max(0, Number(selectedTeacher.workloadHours) - teacherScheduledHours);

  const set = (key: string, value: string) => setF((current) => ({ ...current, [key]: value }));
  const setLoad = (key: string, value: string) => setLoadForm((current) => ({ ...current, [key]: value }));
  const updateDailyLimit = (kind: "teacherDailyLimits" | "classDailyLimits", id: string, value: string) => setTimetableSettings((current: any) => {
    const next = { ...current, [kind]: { ...(current[kind] || {}) } };
    if (value === "default") delete next[kind][id];
    else next[kind][id] = Number(value);
    return next;
  });
  const saveSettings = async (event: React.FormEvent) => {
    event.preventDefault(); setSettingsBusy(true); setErr("");
    try {
      if (userId === null) throw new Error("Барои сабти танзимот ворид шудан лозим аст.");
      const result = await saveTimetableSettings({ institutionId: school, academicYear: year, ...timetableSettings }, userId);
      window.alert(result.queued
        ? "Танзимот дар дастгоҳ нигоҳ дошта шуд. Пас аз барқарор шудани интернет худкор ҳамоҳанг мешавад."
        : "Танзимоти ҷадвали дарсӣ сабт шуд.");
    } catch (error) { setErr(error instanceof Error ? error.message : "Танзимот сабт нашуд."); }
    finally { setSettingsBusy(false); }
  };
  const saveLoad = async (event: React.FormEvent) => { event.preventDefault(); setLoadBusy(true); setErr(""); try { await addTeachingLoad({ institutionId: school, ...loadForm, weeklyHours: Number(loadForm.weeklyHours), academicYear: year }); setLoads(await getTeachingLoads(school, year, userId ?? undefined)); } catch (error) { setErr(error instanceof Error ? error.message : t("timetable.errorLoad")); } finally { setLoadBusy(false); } };
  const saveAvailability = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!availabilityStaffId) return;
    setAvailabilityBusy(true); setErr("");
    try {
      const weekday = Number(availabilityWeekday);
      const shiftNumber = Number(availabilityShift);
      const lessonNumber = Number(availabilityLesson);
      const current = availabilitySlots.flatMap((slot) => {
        if (slot.staffId !== availabilityStaffId || slot.weekday > timetableSettings.schoolDays || slot.lessonNumber > timetableSettings.maxLessonsPerDay) return [];
        const existingShift = Number(slot.shiftNumber ?? 0);
        const sameDay = slot.weekday === weekday;
        const shiftsOverlap = existingShift === 0 || shiftNumber === 0 || existingShift === shiftNumber;
        const lessonsOverlap = lessonNumber === 0 || slot.lessonNumber === 0 || slot.lessonNumber === lessonNumber;
        if (!(sameDay && shiftsOverlap && lessonsOverlap)) return [slot];
        // Narrowing a both-shifts rule to one shift must preserve the other shift's restriction.
        if (existingShift === 0 && shiftNumber !== 0) return [{ ...slot, shiftNumber: shiftNumber === 1 ? 2 : 1 }];
        return [];
      });
      const next = [...current, { weekday, shiftNumber, lessonNumber }];
      await saveStaffAvailability({ institutionId: school, staffId: availabilityStaffId, academicYear: year,
        slots: next.map((slot) => ({ weekday: slot.weekday, shiftNumber: Number(slot.shiftNumber ?? 0), lessonNumber: slot.lessonNumber })) });
      setAvailabilitySlots(await getStaffAvailability(school, year, userId ?? undefined));
    } catch (error) { setErr(error instanceof Error ? error.message : t("timetable.errorAvailability")); }
    finally { setAvailabilityBusy(false); }
  };
  const removeAvailability = async (slot: any) => {
    setAvailabilityBusy(true); setErr("");
    try {
      const next = availabilitySlots.filter((item) => item.staffId === slot.staffId && item.id !== slot.id && item.weekday <= timetableSettings.schoolDays && item.lessonNumber <= timetableSettings.maxLessonsPerDay);
      await saveStaffAvailability({ institutionId: school, staffId: slot.staffId, academicYear: year,
        slots: next.map((item) => ({ weekday: item.weekday, shiftNumber: Number(item.shiftNumber ?? 0), lessonNumber: item.lessonNumber })) });
      setAvailabilitySlots(await getStaffAvailability(school, year, userId ?? undefined));
    } catch (error) { setErr(error instanceof Error ? error.message : t("timetable.errorRemove")); }
    finally { setAvailabilityBusy(false); }
  };
  const generate = async () => { setLoadBusy(true); setErr(""); try { const result = await generateTimetable({ institutionId: school, academicYear: year }); setRows(await getTimetable(school, year, userId ?? undefined)); window.alert(t("timetable.generated").replace("{count}", String(result.created))); } catch (error) { setErr(error instanceof Error ? error.message : t("timetable.errorGenerate")); } finally { setLoadBusy(false); } };

  const downloadImportTemplate = async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Ҷадвали дарсӣ");
    sheet.columns = [
      { header: "Синф", key: "class", width: 14 },
      { header: `Рӯз (1-${timetableSettings.schoolDays})`, key: "day", width: 14 },
      { header: `Соати дарс (1-${timetableSettings.maxLessonsPerDay})`, key: "lesson", width: 18 },
      { header: "Фан", key: "subject", width: 24 },
      { header: "Омӯзгор (ному насаб)", key: "teacher", width: 32 },
      { header: "Кабинет", key: "room", width: 14 },
    ];
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2459A6" } };
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.autoFilter = { from: "A1", to: "F1" };
    const buffer = await workbook.xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([buffer as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "TJS-Edu-namunai-voridoti-jadval.xlsx";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const importExcel = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setImportBusy(true); setImportStatus(""); setErr("");
    try {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(await file.arrayBuffer());
      const sheet = workbook.worksheets[0];
      if (!sheet || sheet.rowCount < 2) throw new Error("Файл варақи маълумотдор надорад.");
      const headers = sheet.getRow(1).values as Array<ExcelJS.CellValue>;
      const headerIndex = new Map<string, number>();
      headers.forEach((value, index) => {
        const label = String(value ?? "").trim().toLocaleLowerCase();
        if (label) headerIndex.set(label, index);
      });
      const column = (...names: string[]) => {
        for (const name of names) {
          const found = headerIndex.get(name.toLocaleLowerCase());
          if (found !== undefined) return found;
        }
        return -1;
      };
      const classCol = column("синф", "class");
      const dayCol = column("рӯз (1-6)", `рӯз (1-${timetableSettings.schoolDays})`, "рӯз", "weekday", "day");
      const lessonCol = column("соати дарс (1-6)", `соати дарс (1-${timetableSettings.maxLessonsPerDay})`, "соати дарс", "lesson", "lesson number");
      const subjectCol = column("фан", "subject");
      const teacherCol = column("омӯзгор (ному насаб)", "омӯзгор", "teacher", "teacher name");
      const roomCol = column("кабинет", "room");
      if ([classCol, dayCol, lessonCol, subjectCol, teacherCol].some((index) => index < 0)) {
        throw new Error("Сарлавҳаҳои сутунҳо нодурустанд. Намунаи TJS Edu-ро истифода баред.");
      }
      const dayNames = ["душанбе", "сешанбе", "чоршанбе", "панҷшанбе", "ҷумъа", "шанбе"];
      const rowsToImport: Array<{ grade: number; section: string; weekday: number; lessonNumber: number; subject: string; teacherName: string; room?: string }> = [];
      for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
        const row = sheet.getRow(rowNumber);
        const read = (index: number) => index < 0 ? "" : String(row.getCell(index).text || "").trim();
        const classValue = read(classCol).replace(/\s+/g, "").toLocaleUpperCase();
        if (!classValue) continue;
        const classMatch = /^(\d{1,2})([А-ЯA-ZҒӢҚӮҲҶЭЮЯ])$/.exec(classValue);
        if (!classMatch) throw new Error("Номи синф дар сатри " + rowNumber + " нодуруст аст. Намуна: 5А.");
        const dayValue = read(dayCol).toLocaleLowerCase();
        const weekday = /^\d+$/.test(dayValue) ? Number(dayValue) : dayNames.indexOf(dayValue) + 1;
        const lessonNumber = Number(read(lessonCol));
        const subject = read(subjectCol);
        const teacherName = read(teacherCol);
        if (weekday < 1 || weekday > timetableSettings.schoolDays || !Number.isInteger(lessonNumber) || lessonNumber < 1 || lessonNumber > timetableSettings.maxLessonsPerDay || subject.length < 2 || teacherName.length < 2) {
          throw new Error("Маълумоти сатри " + rowNumber + " пурра ё дуруст нест.");
        }
        rowsToImport.push({ grade: Number(classMatch[1]), section: classMatch[2], weekday, lessonNumber, subject, teacherName, room: read(roomCol) });
      }
      if (!rowsToImport.length) throw new Error("Дар файл ягон сатри пуршуда ёфт нашуд.");
      const result = await importTimetableRows({ institutionId: school, academicYear: year, rows: rowsToImport });
      setRows(await getTimetable(school, year, userId ?? undefined));
      setImportStatus(t("timetable.importSuccess").replace("{count}", String(result.imported)));
    } catch (error) {
      setErr(error instanceof Error ? error.message : t("timetable.errorImport"));
    } finally {
      setImportBusy(false);
      event.target.value = "";
    }
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setErr("");
    try {
      if (userId === null) throw new Error("Ҳисоби корбар тасдиқ нашудааст.");
      const result = await addTimetable({ institutionId: school, ...f, weekday: Number(f.weekday), lessonNumber: Number(f.lessonNumber), academicYear: year }, userId);
      if (result.queued) { setErr("Сабти дарс дар дастгоҳ нигоҳ дошта шуд. Пас аз барқарор шудани интернет худкор ҳамоҳанг мешавад."); }
      else {
        if (result.plan === "free" && result.operationCount >= 4) setQuotaNotice(result.operationCount >= 5 ? "limit" : "warning");
        setRows(await getTimetable(school, year, userId ?? undefined));
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("Ҳадди 5 амалиёти ройгони")) setQuotaNotice("limit");
      setErr(error instanceof Error ? error.message : t("timetable.errorSaveLesson"));
    } finally { setBusy(false); }
  };

  return <main className={styles.page}><div className={styles.wrap}>
    <header><div><small>TJS EDU · ТАШКИЛИ РАВАНДИ ТАЪЛИМ</small><h1>{t("finance.timetableTitle")}</h1><p>{t("finance.timetableSubtitle")}</p></div><div className={styles.actions}><LanguageSwitcher /><button className={styles.printButton} onClick={() => window.print()}>🖨 {t("common.printA4")}</button><button onClick={() => nav("/")}>← {t("common.mainDashboard")}</button></div></header>
    {err && <p className={styles.error}>{err}</p>}
    <section className={styles.panel}><div className={styles.filters}><label>{t("timetable.institution")}<select value={school} onChange={(event) => setSchool(event.target.value)}>{schools.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>{t("timetable.academicYear")}<input value={year} onChange={(event) => setYear(event.target.value)} /></label></div></section>
    <section className={styles.panel}>
      <h2>Танзимоти чандири ҷадвали дарсӣ</h2>
      <p className={styles.note}>Шумораи рӯзҳо ва соатҳои синфу омӯзгорро барои соли таҳсили интихобшуда муайян кунед. Меъёрҳои инфиродӣ аз меъёри умумӣ бартарӣ доранд.</p>
      <form onSubmit={saveSettings}>
        <div className={styles.filters}>
          <label>Рӯзҳои таҳсил<select value={timetableSettings.schoolDays} onChange={(event) => setTimetableSettings((v: any) => ({ ...v, schoolDays: Number(event.target.value) }))}><option value={5}>5 рӯз</option><option value={6}>6 рӯз</option></select></label>
          <label>Ҳадди дарси синф дар як рӯз<select value={timetableSettings.classDailyLimit} onChange={(event) => setTimetableSettings((v: any) => ({ ...v, classDailyLimit: Number(event.target.value) }))}>{Array.from({ length: 12 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} соат</option>)}</select></label>
          <label>Ҳадди дарси омӯзгор дар як рӯз<select value={timetableSettings.teacherDailyLimit} onChange={(event) => setTimetableSettings((v: any) => ({ ...v, teacherDailyLimit: Number(event.target.value) }))}>{Array.from({ length: 12 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} соат</option>)}</select></label>
          <label>Шумораи соатҳои рӯз<select value={timetableSettings.maxLessonsPerDay} onChange={(event) => setTimetableSettings((v: any) => ({ ...v, maxLessonsPerDay: Number(event.target.value) }))}>{Array.from({ length: 12 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} соат</option>)}</select></label>
          <label>Синфи охирини басти 2<select value={timetableSettings.shiftSplitGrade} onChange={(event) => setTimetableSettings((v: any) => ({ ...v, shiftSplitGrade: Number(event.target.value) }))}>{Array.from({ length: 10 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}-ум</option>)}</select></label>
        </div>
        <div className={styles.table}><h3>Меъёри инфиродии омӯзгорон</h3><table><thead><tr><th>Омӯзгор</th><th>Ҳадди дарс дар як рӯз</th></tr></thead><tbody>{staff.map((teacher) => <tr key={teacher.id}><td>{teacher.fullName}</td><td><select value={timetableSettings.teacherDailyLimits?.[teacher.id] ?? "default"} onChange={(event) => updateDailyLimit("teacherDailyLimits", teacher.id, event.target.value)}><option value="default">Аз меъёри умумӣ ({timetableSettings.teacherDailyLimit})</option>{Array.from({ length: 12 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} соат</option>)}</select></td></tr>)}</tbody></table></div>
        <div className={styles.table}><h3>Меъёри инфиродии синфҳо</h3><table><thead><tr><th>Синф</th><th>Ҳадди дарс дар як рӯз</th></tr></thead><tbody>{classes.filter((cls) => cls.academicYear === year).slice().sort((a,b) => a.grade-b.grade || a.section.localeCompare(b.section)).map((cls) => <tr key={cls.id}><td>{cls.grade}{cls.section}</td><td><select value={timetableSettings.classDailyLimits?.[cls.id] ?? "default"} onChange={(event) => updateDailyLimit("classDailyLimits", cls.id, event.target.value)}><option value="default">Аз меъёри умумӣ ({timetableSettings.classDailyLimit})</option>{Array.from({ length: 12 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} соат</option>)}</select></td></tr>)}</tbody></table></div>
        <button disabled={settingsBusy || !school}>{settingsBusy ? "Сабт шуда истодааст..." : "Сабти танзимоти ҷадвал"}</button>
      </form>
    </section>
    {school && <div className={styles.templateArea}><ExcelTemplateEditor title="Ҷадвали дарсӣ · соли таҳсили 2026–2027" templateUrl="/_cdn/static/8013df35-8713-4a50-a42b-3a152917199a-timetable-template.xlsx" documentType="timetable" institutionId={school} academicYear={year} worksheetName="Лист3" headerRows={3} maxRows={81} maxColumns={91} orientation="portrait" printScale={0.55} /></div>}
    <section className={styles.panel}><h2>{t("timetable.importTitle")}</h2><p className={styles.note}>{t("timetable.importNote")}</p><div className={styles.importActions}><button type="button" className={styles.secondaryButton} onClick={() => void downloadImportTemplate()} disabled={!school || importBusy}>{t("timetable.downloadTemplate")}</button><label className={styles.importFile}>{t("timetable.chooseFile")}<input type="file" accept=".xlsx" onChange={importExcel} disabled={!school || importBusy} /></label></div>{importBusy && <p className={styles.note}>{t("timetable.importing")}</p>}{importStatus && <p className={styles.importSuccess}>{importStatus}</p>}</section>
    <section className={styles.panel}><h2>{t("timetable.loadTitle")}</h2><p className={styles.note}>{t("timetable.loadNote")}</p><form onSubmit={saveLoad}>
      <label>{t("timetable.class")}<select required value={loadForm.classId} onChange={(event) => setLoad("classId", event.target.value)}>{classes.map((item) => <option key={item.id} value={item.id}>{item.grade}{item.section}</option>)}</select></label>
      <label>{t("timetable.teacher")}<select required value={loadForm.staffId} onChange={(event) => setLoad("staffId", event.target.value)}>{staff.map((item) => <option key={item.id} value={item.id}>{item.fullName}</option>)}</select></label>
      <label>{t("timetable.subject")}<input required value={loadForm.subject} onChange={(event) => setLoad("subject", event.target.value)} placeholder={t("timetable.subjectExample")} /></label>
      <label>{t("timetable.hoursWeek")}<input required type="number" min="1" max="36" step="1" value={loadForm.weeklyHours} onChange={(event) => setLoad("weeklyHours", event.target.value)} /></label>
      <button disabled={loadBusy || !school || !loadForm.classId || !loadForm.staffId || loadForm.subject.trim().length < 2}>{loadBusy ? t("timetable.saving") : t("timetable.saveLoadButton")}</button>
    </form><div className={styles.table}><table><thead><tr><th>{t("timetable.class").toLocaleUpperCase()}</th><th>{t("timetable.subject").toLocaleUpperCase()}</th><th>{t("timetable.teacher").toLocaleUpperCase()}</th><th>{t("timetable.hoursWeek").toLocaleUpperCase()}</th></tr></thead><tbody>{loads.map((row) => <tr key={row.id}><td>{row.grade}{row.section}</td><td>{row.subject}</td><td>{row.teacherName}</td><td>{Number(row.weeklyHours)}</td></tr>)}</tbody></table>{!loads.length && <p>{t("timetable.noLoads")}</p>}</div><button type="button" disabled={loadBusy || !loads.length} onClick={generate}>{t("timetable.autoGenerate")}</button></section>
    <section className={styles.panel}><h2>{t("timetable.availabilityTitle")}</h2><p className={styles.note}>{t("timetable.availabilityNote")}</p><form onSubmit={saveAvailability}>
      <label>{t("timetable.teacher")}<select required value={availabilityStaffId} onChange={(event) => setAvailabilityStaffId(event.target.value)}>{staff.map((item) => <option key={item.id} value={item.id}>{item.fullName}</option>)}</select></label>
      <label>{t("timetable.weekday")}<select value={availabilityWeekday} onChange={(event) => setAvailabilityWeekday(event.target.value)}>{days.slice(1, timetableSettings.schoolDays + 1).map((day, index) => <option key={day} value={index + 1}>{day}</option>)}</select></label>
      <label>{t("timetable.shiftScope")}<select value={availabilityShift} onChange={(event) => setAvailabilityShift(event.target.value)}><option value="0">{t("timetable.bothShifts")}</option><option value="1">{t("timetable.onlyFirstShift")}</option><option value="2">{t("timetable.onlySecondShift")}</option></select></label>
      <label>{t("timetable.blockedTime")}<select value={availabilityLesson} onChange={(event) => setAvailabilityLesson(event.target.value)}><option value="0">{t("timetable.allDayOff")}</option>{Array.from({ length: timetableSettings.maxLessonsPerDay }, (_, index) => index + 1).map((n) => <option key={n} value={n}>{n}{t("timetable.periodSuffix")}</option>)}</select></label>
      <button disabled={availabilityBusy || !availabilityStaffId}>{availabilityBusy ? t("timetable.saving") : t("timetable.saveRestriction")}</button>
    </form><div className={styles.table}><table><thead><tr><th>{t("timetable.teacher").toLocaleUpperCase()}</th><th>{t("timetable.weekday").toLocaleUpperCase()}</th><th>{t("timetable.shiftScope").toLocaleUpperCase()}</th><th>{t("timetable.blockedTime").toLocaleUpperCase()}</th><th>{t("timetable.remove").toLocaleUpperCase()}</th></tr></thead><tbody>{availabilitySlots.map((slot) => <tr key={slot.id}><td>{slot.teacherName}</td><td>{days[slot.weekday]}</td><td>{Number(slot.shiftNumber ?? 0) === 0 ? t("timetable.bothShifts") : Number(slot.shiftNumber) === 1 ? t("timetable.onlyFirstShift") : t("timetable.onlySecondShift")}</td><td>{slot.lessonNumber === 0 ? t("timetable.allDayOff") : slot.lessonNumber + t("timetable.periodSuffix")}</td><td><button type="button" disabled={availabilityBusy} onClick={() => void removeAvailability(slot)}>{t("timetable.remove")}</button></td></tr>)}</tbody></table>{!availabilitySlots.length && <p>{t("timetable.noAvailability")}</p>}</div></section>
    <section className={styles.panel}><h2>{t("timetable.addLesson")}</h2><form onSubmit={save}>
      <label>{t("timetable.class")}<select required value={f.classId} onChange={(event) => set("classId", event.target.value)}>{classes.map((item) => <option key={item.id} value={item.id}>{item.grade}{item.section}</option>)}</select></label>
      <label>{t("timetable.teacher")}<select required value={f.staffId} onChange={(event) => set("staffId", event.target.value)}>{staff.map((item) => <option key={item.id} value={item.id}>{item.fullName}</option>)}</select>{selectedTeacher && teacherRemainingHours !== null && <small className={styles.note}>{t("timetable.approvedLoadInfo").replace("{approved}", String(Number(selectedTeacher.workloadHours))).replace("{scheduled}", String(teacherScheduledHours)).replace("{remaining}", String(teacherRemainingHours))}</small>}</label>
      <label>{t("timetable.subject")}<input required value={f.subject} onChange={(event) => set("subject", event.target.value)} placeholder={t("timetable.subjectExample")} /></label>
      <label>{t("timetable.weekday")}<select value={f.weekday} onChange={(event) => set("weekday", event.target.value)}>{days.slice(1, timetableSettings.schoolDays + 1).map((day, index) => <option key={day} value={index + 1}>{day}</option>)}</select></label>
      <label>{t("timetable.lessons")}<select value={f.lessonNumber} onChange={(event) => set("lessonNumber", event.target.value)}>{Array.from({ length: timetableSettings.maxLessonsPerDay }, (_, index) => index + 1).map((number) => <option key={number} value={number}>{number}-ум</option>)}</select></label>
      <label>{t("timetable.roomShort")}<input value={f.room} onChange={(event) => set("room", event.target.value)} /></label>
      <button disabled={busy || !school || !f.classId || !f.staffId || teacherRemainingHours === 0}>{busy ? t("timetable.saving") : t("timetable.addLesson")}</button>
    </form></section>
    <section className={`${styles.panel} ${styles.weekGridPrint}`}><h2>{t("timetable.weekGrid")}</h2><p className={styles.note}>{t("timetable.printHint")}</p><label className={styles.gridClassPicker}>{t("timetable.selectClass")}<select value={gridClassId} onChange={(event) => setGridClassId(event.target.value)}><option value="">{t("timetable.noClassSelected")}</option>{classes.slice().sort((a,b) => a.grade-b.grade || a.section.localeCompare(b.section)).map((item) => <option key={item.id} value={item.id}>{item.grade}{item.section}</option>)}</select></label>{gridClassId && <><h3 className={styles.gridHeading}>{t("timetable.classGridHeading").replace("{className}", `${selectedGridClass?.grade}${selectedGridClass?.section}`).replace("{year}", year)}</h3><div className={styles.weekGridWrap}><table className={styles.weekGrid}><thead><tr><th>{t("timetable.weekdays")}</th>{Array.from({ length: timetableSettings.maxLessonsPerDay }, (_, index) => index + 1).map((n) => <th key={n}>{n}{t("timetable.period")}</th>)}</tr></thead><tbody>{days.slice(1, timetableSettings.schoolDays + 1).map((day, index) => <tr key={day}><th>{day}</th>{Array.from({ length: timetableSettings.maxLessonsPerDay }, (_, lessonIndex) => lessonIndex + 1).map((lesson) => { const item = gridCell(index + 1, lesson); return <td key={lesson}>{item ? <div className={styles.lessonCard}><strong>{item.subject}</strong><span>{item.teacherName}</span>{item.room && <small>{t("timetable.roomShort")} {item.room}</small>}</div> : <span className={styles.emptySlot}>—</span>}</td>; })}</tr>)}</tbody></table></div><p className={styles.gridCount}>{t("timetable.lessonCount").replace("{count}", String(classGridRows.length)).replace("{shift}", t(Number(selectedGridClass?.grade) > timetableSettings.shiftSplitGrade ? "timetable.shiftOne" : "timetable.shiftTwo"))}</p></>}</section>
    <section className={styles.panel}><h2>{t("timetable.lessonList").replace("{count}", String(rows.length))}</h2><div className={styles.table}><table><thead><tr><th>{t("timetable.shiftOne").toLocaleUpperCase()}</th><th>{t("timetable.weekdays").toLocaleUpperCase()}</th><th>{t("timetable.lessons").toLocaleUpperCase()}</th><th>{t("timetable.class").toLocaleUpperCase()}</th><th>{t("timetable.subject").toLocaleUpperCase()}</th><th>{t("timetable.teacher").toLocaleUpperCase()}</th><th>{t("timetable.roomShort").toLocaleUpperCase()}</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><td>{row.shiftNumber === 2 ? "2" : "1"}</td><td>{days[row.weekday]}</td><td>{row.lessonNumber}</td><td>{row.grade}{row.section}</td><td>{row.subject}</td><td>{row.teacherName}</td><td>{row.room || "—"}</td></tr>)}</tbody></table>{!rows.length && <p>{t("timetable.empty")}</p>}</div></section>
    <footer>© 2026 TJS Edu · {t("timetable.conflictFooter")}</footer>
  </div><PlanQuotaNotice status={quotaNotice} onClose={() => setQuotaNotice(null)} /></main>;
}