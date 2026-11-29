import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getInstitutions } from "../endpoints/institutions/create_POST.schema";
import { getTariffs, addTariff, adjustTariffs, syncFinanceMutationOutbox } from "../helpers/financeScheduleClient";
import { getStaff } from "../helpers/staffClient";
import { PlanQuotaNotice } from "../components/PlanQuotaNotice";
import { ExcelTemplateEditor } from "../components/ExcelTemplateEditor";
import { buildTariffTemplateCells } from "../helpers/financeTemplateMapping";
import styles from "./tariffs.module.css";
import { LanguageSwitcher } from "../components/LanguageSwitcher";
import { useLanguage } from "../helpers/i18n";
import { useAuth } from "../helpers/useAuth";

type QuotaNotice = "warning" | "limit" | null;

export default function TariffsPage() {
  const nav = useNavigate();
  const { t } = useLanguage();
  const { authState } = useAuth();
  const userId = authState.type === "authenticated" ? authState.user.id : null;
  const [schools, setSchools] = useState<any[]>([]);
  const [school, setSchool] = useState("");
  const [rows, setRows] = useState<any[]>([]);
  const [staff, setStaff] = useState<any[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [quotaNotice, setQuotaNotice] = useState<QuotaNotice>(null);
  const [f, setF] = useState({ staffId: "", positionTitle: "Омӯзгор", educationLevel: "Маълумоти олӣ", qualificationCategory: "Бе категория", weeklyHours: "18", monthlyBase: "", effectiveFrom: "2026-09-01", effectiveTo: "", academicYear: "2026-2027", sourceTitle: "", sourceReference: "", notes: "" });
  const [adjustment, setAdjustment] = useState({ percent: "", effectiveFrom: "", positionTitle: "", sourceTitle: "", sourceReference: "", notes: "" });
  const [adjustmentBusy, setAdjustmentBusy] = useState(false);
  useEffect(() => {
    if (userId === null) return;
    const sync = () => { void syncFinanceMutationOutbox(userId, "tariffs").then((result) => { const failed = result.permanentFailures[0]; if (failed) setErr(failed.lastError || "Сабти офлайн рад карда шуд."); else if (school) void getTariffs(school, userId ?? undefined).then(setRows).catch(() => undefined); }).catch(() => undefined); };
    sync();
    window.addEventListener("online", sync);
    return () => window.removeEventListener("online", sync);
  }, [userId, school]);


  useEffect(() => {
    if (userId === null) return;
    void getInstitutions(userId).then((items) => {
      const approved = items.filter((item: any) => item.status === "approved");
      setSchools(approved);
      if (approved[0]) setSchool(approved[0].id);
    }).catch((error) => setErr(error.message));
  }, [userId]);
  useEffect(() => { if (school && userId !== null) { setF({ staffId: "", positionTitle: "Омӯзгор", educationLevel: "Маълумоти олӣ", qualificationCategory: "Бе категория", weeklyHours: "18", monthlyBase: "", effectiveFrom: "2026-09-01", effectiveTo: "", academicYear: "2026-2027", sourceTitle: "", sourceReference: "", notes: "" }); setErr(""); void Promise.all([getTariffs(school, userId ?? undefined), getStaff(school, userId ?? undefined)]).then(([tariffRows, staffRows]) => { setRows(tariffRows); setStaff(staffRows.filter((item: any) => item.isActive)); }).catch((error) => setErr(error.message)); } }, [school]);
  const templateCells = useMemo(() => buildTariffTemplateCells(staff, rows, f.academicYear, new Date(`${f.effectiveFrom}T00:00:00`)), [staff, rows, f.academicYear, f.effectiveFrom]);
  const set = (key: string, value: string) => setF((current) => ({ ...current, [key]: value }));
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setErr("");
    try {
      if (userId === null) throw new Error("Ҳисоби корбар тасдиқ нашудааст.");
      const result = await addTariff({ institutionId: school, ...f, staffId: f.staffId || undefined, weeklyHours: f.weeklyHours ? Number(f.weeklyHours) : undefined, monthlyBase: Number(f.monthlyBase), effectiveTo: f.effectiveTo || undefined }, userId);
      if (result.queued) { setErr("Маълумоти тарификатсия дар дастгоҳ нигоҳ дошта шуд. Пас аз барқарор шудани интернет худкор ҳамоҳанг мешавад."); }
      else {
        if (result.plan === "free" && result.operationCount >= 4) setQuotaNotice(result.operationCount >= 5 ? "limit" : "warning");
        setRows(await getTariffs(school, userId ?? undefined));
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("Ҳадди 5 амалиёти ройгони")) setQuotaNotice("limit");
      setErr(error instanceof Error ? error.message : t("finance.tariffSaveError"));
    } finally { setBusy(false); }
  };

  const applyAdjustment = async (event: React.FormEvent) => {
    event.preventDefault();
    const percent = Number(adjustment.percent);
    if (!school || !adjustment.effectiveFrom || !Number.isFinite(percent) || percent <= -100 || percent > 500 || !adjustment.sourceTitle.trim()) {
      setErr("Фоиз, сана ва манбаи тағйиротро дуруст ворид кунед.");
      return;
    }
    const scopeText = adjustment.positionTitle ? `вазифаи «${adjustment.positionTitle}»` : "ҳамаи тарифҳои муассиса";
    const accepted = window.confirm(`Оё ${percent}% тағйиротро барои ${scopeText} аз ${adjustment.effectiveFrom} татбиқ мекунед? Тарифҳои пешина нигоҳ дошта мешаванд. Сабтҳои маоши аллакай ҳисобшуда тағйир намеёбанд.`);
    if (!accepted) return;
    setAdjustmentBusy(true); setErr("");
    try {
      const result = await adjustTariffs({
        institutionId: school,
        academicYear: f.academicYear,
        effectiveFrom: adjustment.effectiveFrom,
        adjustmentPercent: percent,
        positionTitle: adjustment.positionTitle || undefined,
        sourceTitle: adjustment.sourceTitle.trim(),
        sourceReference: adjustment.sourceReference.trim() || undefined,
        notes: adjustment.notes.trim() || undefined,
      });
      if (result.plan === "free" && result.operationCount >= 4) setQuotaNotice(result.operationCount >= 5 ? "limit" : "warning");
      setRows(await getTariffs(school, userId ?? undefined));
      setAdjustment({ percent: "", effectiveFrom: "", positionTitle: "", sourceTitle: "", sourceReference: "", notes: "" });
      setErr("");
      window.alert(`Тағйирот сабт шуд. ${result.changedCount} тариф аз санаи ${adjustment.effectiveFrom} нав карда шуд.`);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Тағйироти тариф сабт нашуд.");
    } finally {
      setAdjustmentBusy(false);
    }
  };

  return <main className={styles.page}><div className={styles.wrap}>
    <header><div><small>TJS EDU · МОЛИЯ ВА КАДРҲО</small><h1>{t("finance.tariffsTitle")}</h1><p>{t("finance.tariffsSubtitle")}</p></div><div className={styles.actions}><LanguageSwitcher /><button className={styles.printButton} onClick={() => window.print()}>🖨 {t("common.printA4")}</button><button onClick={() => nav("/")}>← {t("common.mainDashboard")}</button></div></header>
    {err && <p className={styles.error}>{err}</p>}
    <section className={styles.panel}><label>{t("finance.institution")}<select value={school} onChange={(event) => setSchool(event.target.value)}>{schools.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></section>
    {school && <div className={styles.templateArea}><ExcelTemplateEditor title={`${t("finance.tariffsTitle")} · ${f.academicYear}`} templateUrl="/_cdn/static/a382c6d0-9133-4a64-8245-dcdbce4a8828-tariffing-template.xlsx" documentType="tariffing" institutionId={school} academicYear={f.academicYear} worksheetName="Лист1" headerRows={4} maxRows={143} maxColumns={26} editableThroughRow={142} prefillCells={templateCells} orientation="landscape" printScale={0.7} /></div>}
    <section className={styles.panel}><h2>{t("finance.tariffEntry")}</h2><p className={styles.note}>{t("finance.officialNote")}</p><form onSubmit={save}>
      <label>{t("finance.staffOptional")}<select value={f.staffId} onChange={(event) => { const staffId = event.target.value; const selected = staff.find((item) => item.id === staffId); setF((value) => ({ ...value, staffId, positionTitle: selected?.positionTitle || value.positionTitle })); }}><option value="">{t("finance.genericTariff")}</option>{staff.map((item) => <option key={item.id} value={item.id}>{item.fullName} · {item.positionTitle}</option>)}</select></label>
      <label>{t("finance.position")}<input required value={f.positionTitle} onChange={(event) => set("positionTitle", event.target.value)} /></label>
      <label>{t("finance.education")}<select value={f.educationLevel} onChange={(event) => set("educationLevel", event.target.value)}><option>{t("finance.higher")}</option><option>{t("finance.specialSecondary")}</option><option>{t("finance.secondary")}</option></select></label>
      <label>{t("finance.category")}<input value={f.qualificationCategory} onChange={(event) => set("qualificationCategory", event.target.value)} /></label>
      <label>{t("finance.weeklyHours")}<input type="number" min="0.5" max="60" step="0.5" value={f.weeklyHours} onChange={(event) => set("weeklyHours", event.target.value)} /></label>
      <label>{t("finance.baseSalary")}<input required type="number" min="0.01" step="0.01" value={f.monthlyBase} onChange={(event) => set("monthlyBase", event.target.value)} /></label>
      <label>{t("finance.academicYear")}<input required value={f.academicYear} onChange={(event) => set("academicYear", event.target.value)} /></label>
      <label>{t("finance.fromDate")}<input required type="date" value={f.effectiveFrom} onChange={(event) => set("effectiveFrom", event.target.value)} /></label>
      <label>{t("finance.toDate")}<input type="date" value={f.effectiveTo} onChange={(event) => set("effectiveTo", event.target.value)} /></label>
      <label>{t("finance.sourceTitle")}<input value={f.sourceTitle} onChange={(event) => set("sourceTitle", event.target.value)} /></label>
      <label className={styles.wide}>{t("finance.sourceReference")}<input value={f.sourceReference} onChange={(event) => set("sourceReference", event.target.value)} /></label>
      <label className={styles.wide}>{t("finance.notes")}<textarea value={f.notes} onChange={(event) => set("notes", event.target.value)} /></label>
      <button disabled={busy || !school}>{busy ? "Сабт..." : "Сабти тариф"}</button>
    </form></section>
    <section className={styles.panel}>
      <h2>Тағйир додани фоизи маош</h2>
      <p className={styles.note}>Барои зиёд ё кам шудани маош аз тарафи Ҳукумат, фоиз ва санаи оғози амалро ворид кунед. Барнома тарифҳои нав месозад ва версияи пешинаро нигоҳ медорад. Агар маблағи тарифи ҷорӣ аллакай тағйироти мазкурро дар бар гирад, ин амалиётро такроран иҷро накунед.</p>
      <form onSubmit={applyAdjustment}>
        <label>Фоизи тағйирот (+ зиёд, - кам)<input required type="number" min="-99.99" max="500" step="0.01" value={adjustment.percent} onChange={(event) => setAdjustment((value) => ({ ...value, percent: event.target.value }))} placeholder="Масалан: 25" /></label>
        <label>Санаи оғози амал<input required type="date" value={adjustment.effectiveFrom} onChange={(event) => setAdjustment((value) => ({ ...value, effectiveFrom: event.target.value }))} /></label>
        <label>Доираи татбиқ<select value={adjustment.positionTitle} onChange={(event) => setAdjustment((value) => ({ ...value, positionTitle: event.target.value }))}><option value="">Ҳамаи тарифҳои муассиса</option>{Array.from(new Set(rows.map((row) => row.positionTitle).filter(Boolean))).sort().map((position) => <option key={position} value={position}>{position}</option>)}</select></label>
        <label>Санад / манбаи тағйирот<input required value={adjustment.sourceTitle} onChange={(event) => setAdjustment((value) => ({ ...value, sourceTitle: event.target.value }))} placeholder="Ном ё рақами қарор" /></label>
        <label className={styles.wide}>Пайванд ё рақами санад<input value={adjustment.sourceReference} onChange={(event) => setAdjustment((value) => ({ ...value, sourceReference: event.target.value }))} /></label>
        <label className={styles.wide}>Эзоҳ<textarea value={adjustment.notes} onChange={(event) => setAdjustment((value) => ({ ...value, notes: event.target.value }))} /></label>
        <button type="submit" disabled={adjustmentBusy || !school || !rows.length}>{adjustmentBusy ? "Ҳисоб ва сабт..." : "Татбиқи тағйироти фоизӣ"}</button>
      </form>
      <p className={styles.note}>Намуна: агар тарифи ҷорӣ 2 000 сомонӣ бошад ва 25% зиёд шавад, тарифи нав 2 500 сомонӣ мешавад. Тағйирот танҳо ба маошҳои наве таъсир мекунад, ки аз санаи амал баъд ҳисоб карда мешаванд.</p>
    </section>
    <section className={styles.panel}><h2>{t("finance.tariffsEntered")} ({rows.length})</h2><div className={styles.table}><table><thead><tr><th>{t("finance.employee")}</th><th>{t("finance.positionUpper")}</th><th>{t("finance.educationCategory")}</th><th>{t("finance.hours")}</th><th>{t("finance.totalSomoni")}</th><th>СОЛ</th><th>{t("finance.source")}</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><td>{staff.find((item) => item.id === row.staffId)?.fullName || "Умумӣ"}</td><td>{row.positionTitle}</td><td>{row.educationLevel || "—"} · {row.qualificationCategory || "—"}</td><td>{row.weeklyHours || "—"}</td><td>{Number(row.monthlyBase).toFixed(2)}</td><td>{row.academicYear}</td><td>{row.sourceTitle || "Манбаъ нишон дода нашудааст"}</td></tr>)}</tbody></table>{!rows.length && <p>{t("finance.noTariffs")}</p>}</div></section>
    <footer>© 2026 TJS Edu · Тарифҳои воридшуда худкор расмӣ ҳисобида намешаванд.</footer>
  </div><PlanQuotaNotice status={quotaNotice} onClose={() => setQuotaNotice(null)} /></main>;
}