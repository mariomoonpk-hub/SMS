"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import {
  Bell,
  Search,
  Building2,
  Calendar,
  Users,
  UserRound,
  Wallet,
  ClipboardList,
  CalendarCheck,
  BarChart3,
  GraduationCap,
  FileText,
  Layers,
  FolderOpen,
  Upload,
  Download,
  Lock,
} from "lucide-react";
import { campuses } from "@/components/campusData";
import { supabase } from "@/components/supabaseClient";
import { studentTable } from "@/components/studentColumns";
import { GRADES } from "@/components/gradeData";
import { useProfile } from "@/components/profileContext";

const PASS_PERCENT = 40;
const card = "rounded-xl bg-white p-4 shadow-sm";
const field = "rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs outline-none";
const btn = "flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-brand hover:bg-blue-50";
const GRADE_COLORS: Record<string, string> = { "A+": "#1a6dff", A: "#12a150", B: "#f5a623", C: "#ef4444", D: "#9b4dff", F: "#64748b" };

const REPORT_TYPES = [
  "Student Report",
  "Teacher Report",
  "Fee Report",
  "Examination Report",
  "Student Attendance Report",
  "Teacher Attendance Report",
  "Expense Report",
];

// ---------- helpers ----------
function toISO(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function sameText(a: unknown, b: unknown) {
  return String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
}

// "3" or "Grade 3" both become "Grade 3". P.G, Nursery and Prep stay as they are.
function normGrade(g: unknown): string {
  const v = String(g ?? "").trim();
  if (!v) return "";
  const m = v.match(/^(?:grade\s*)?(\d+)$/i);
  return m ? "Grade " + m[1] : v;
}
function day(v: unknown) {
  return String(v ?? "").slice(0, 10);
}
function pct(n: number, total: number) {
  return total ? (n / total) * 100 : 0;
}
function growth(cur: number, prev: number): number | null {
  return prev ? ((cur - prev) / prev) * 100 : null;
}
function compact(n: number) {
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(".0", "") + "M";
  if (n >= 1e3) return Math.round(n / 1e3) + "K";
  return String(Math.round(n));
}
function money(n: number) {
  return "Rs. " + Math.round(n).toLocaleString("en-US");
}
function letterGrade(p: number) {
  if (p >= 90) return "A+";
  if (p >= 80) return "A";
  if (p >= 70) return "B";
  if (p >= 60) return "C";
  if (p >= 50) return "D";
  return "F";
}
function periodRange(p: string): [string, string] | null {
  const now = new Date();
  if (p === "This Month") return [toISO(new Date(now.getFullYear(), now.getMonth(), 1)), toISO(new Date(now.getFullYear(), now.getMonth() + 1, 0))];
  if (p === "Last Month") return [toISO(new Date(now.getFullYear(), now.getMonth() - 1, 1)), toISO(new Date(now.getFullYear(), now.getMonth(), 0))];
  return null;
}
function inRange(date: string, r: [string, string] | null) {
  return !r || (date >= r[0] && date <= r[1]);
}

function Sparkline({ values, color }: { values: number[]; color: string }) {
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 120},${36 - (v / max) * 30}`).join(" ");
  return (
        <svg viewBox="0 0 120 40" className="h-6 w-full">
      <polyline fill="none" stroke={color} strokeWidth="2" points={pts} />
    </svg>
  );
}

function Donut({ parts, center, sub, size = 128 }: { parts: { v: number; c: string }[]; center: string; sub: string; size?: number }) {
  const total = parts.reduce((s, p) => s + p.v, 0);
  let acc = 0;
  const bg = total
    ? "conic-gradient(" + parts.map((p) => { const s = acc; acc += (p.v / total) * 100; return `${p.c} ${s}% ${acc}%`; }).join(", ") + ")"
    : "#e2e8f0";
  return (
    <div className="grid shrink-0 place-items-center rounded-full" style={{ width: size, height: size, background: bg }}>
      <span className="grid place-content-center rounded-full bg-white text-center text-[0.6rem] text-slate-700" style={{ width: size * 0.65, height: size * 0.65 }}>
        <b className="text-lg text-navy">{center}</b>
        {sub}
      </span>
    </div>
  );
}
// Reads the real attendance from the "attendance" table (the same table the Attendance pages save into)
// and gives the rows the field names that this page already uses.
async function fetchAttendance(): Promise<any[]> {
  const from = new Date();
  from.setDate(from.getDate() - 400);
  const rows: any[] = [];
  for (let p = 0; p < 40; p++) {
    const { data, error } = await supabase
      .from("attendance")
      .select("*")
      .gte("date", toISO(from))
      .order("date", { ascending: false })
      .order("id", { ascending: true })
      .range(p * 1000, p * 1000 + 999);
    if (error) {
      console.log(error);
      break;
    }
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows.map((r) => ({
    ...r,
    att_date: String(r.date ?? "").slice(0, 10),
    student_name: r.person_name,
    teacher_name: r.person_name,
  }));
}

export default function Reports() {
  const fileRef = useRef<HTMLInputElement>(null);

  const [students, setStudents] = useState<any[]>([]);
  const [teachers, setTeachers] = useState<any[]>([]);
  const [ledger, setLedger] = useState<any[]>([]);
  const [results, setResults] = useState<any[]>([]);
  const [stAtt, setStAtt] = useState<any[]>([]);
  const [tAtt, setTAtt] = useState<any[]>([]);
  const [pendingApps, setPendingApps] = useState(0);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState<Date | null>(null);

  // who is logged in: the admin starts on All Campuses, a campus user starts on their own campus.
  // Everyone can switch the dropdown to look at other campuses (reports are read only).
  const { profile, isAdmin, campus: myCampus } = useProfile();
  // the administrator, and any user whose campus is "All Campuses", is not tied to one campus
  const seeAll = isAdmin || !myCampus;
  // null = nothing picked yet, so the default is used (admin: All Campuses, campus user: own campus)
  const [campusSel, setCampusSel] = useState<string | null>(null);
  const campus = campusSel ?? (seeAll ? "" : myCampus);
  // true while a campus user is looking at other campuses (or All Campuses)
  const viewingOthers = !seeAll && !sameText(campus, myCampus);
  const [perfClass, setPerfClass] = useState("");
  const [perfPeriod, setPerfPeriod] = useState("This Month");
  const [attPeriod, setAttPeriod] = useState("This Month");
  const [feePeriod, setFeePeriod] = useState("This Month");

  const nowD = new Date();
  const [gType, setGType] = useState("");
  const [gCategory, setGCategory] = useState("All");
  const [gClass, setGClass] = useState("");
  const [gFrom, setGFrom] = useState(toISO(new Date(nowD.getFullYear(), nowD.getMonth(), 1)));
  const [gTo, setGTo] = useState(toISO(new Date(nowD.getFullYear(), nowD.getMonth() + 1, 0)));

  // every user receives the data of ALL campuses (reports are read only)
    // every user receives the data of ALL campuses (reports are read only)
  async function loadAll() {
    const [s, t, l, r, att, a] = await Promise.all([
      supabase.from("students").select("*"),
      supabase.from("teachers").select("*"),
      supabase.from("ledger_entries").select("*"),
      supabase.from("exam_results").select("*"),
      fetchAttendance(),
      supabase.from("applications").select("status,campus"),
    ]);
    setStudents(s.data || []);
    setTeachers(t.data || []);
    setLedger(l.data || []);
    setResults(r.data || []);
    setStAtt(att.filter((x) => x.person_type !== "teacher"));
    setTAtt(att.filter((x) => x.person_type === "teacher"));
    setPendingApps((a.data || []).filter((x: any) => x.status === "Pending" && (seeAll || sameText(x.campus, myCampus))).length);
    setLoading(false);
  }

  useEffect(() => {
    setNow(new Date());
  }, []);

  useEffect(() => {
    // wait until we know who is logged in
    if (!profile) return;
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, myCampus]);

  const inCampus = (r: any) => !campus || sameText(r.campus, campus);
  const cStudents = students.filter(inCampus);
  const cTeachers = teachers.filter(inCampus);
  const cLedger = ledger.filter(inCampus);
  const cResults = results.filter(inCampus);
  const cStAtt = stAtt.filter(inCampus);
  const cTAtt = tAtt.filter(inCampus);

  // ---------- 6-month series ----------
  const months = Array.from({ length: 6 }, (_, i) => toISO(new Date(nowD.getFullYear(), nowD.getMonth() - (5 - i), 1)).slice(0, 7));
  const cum = (dates: string[]) => months.map((m) => dates.filter((d) => d && d.slice(0, 7) <= m).length);
  const attSeries = (rows: any[]) =>
    months.map((m) => {
      const list = rows.filter((r) => day(r.att_date).slice(0, 7) === m);
      return pct(list.filter((r) => r.status !== "Absent").length, list.length);
    });

  const feeEntries = cLedger.filter((e) => e.type === "Income" && /fee/i.test(String(e.category ?? "")));
  const examFirst = new Map<string, string>();
  cResults.forEach((r) => {
    const k = `${r.exam_name}|${r.grade}|${r.section}`.toLowerCase();
    const d = day(r.created_at);
    if (!examFirst.has(k) || d < (examFirst.get(k) as string)) examFirst.set(k, d);
  });

  const sSeries = cum(cStudents.map((s) => day(s.created_at)));
  const tSeries = cum(cTeachers.map((s) => day(s.created_at)));
  const fSeries = cum(feeEntries.map((e) => day(e.entry_date)));
  const eSeries = cum(Array.from(examFirst.values()));
  const aSeries = attSeries([...cStAtt, ...cTAtt]);
  const attNow = aSeries[5];
  const attPrev = aSeries[4];

  const topCards = [
    { title: "Student Reports", value: cStudents.length.toLocaleString(), series: sSeries, ch: growth(sSeries[5], sSeries[4]), unit: "%", color: "#9b4dff", icon: Users, bg: "bg-violet-600" },
    { title: "Teacher Reports", value: cTeachers.length.toLocaleString(), series: tSeries, ch: growth(tSeries[5], tSeries[4]), unit: "%", color: "#0ea5e9", icon: UserRound, bg: "bg-sky-500" },
    { title: "Fee Reports", value: feeEntries.length.toLocaleString(), series: fSeries, ch: growth(fSeries[5], fSeries[4]), unit: "%", color: "#12a150", icon: Wallet, bg: "bg-emerald-600" },
    { title: "Examination Reports", value: examFirst.size.toLocaleString(), series: eSeries, ch: growth(eSeries[5], eSeries[4]), unit: "%", color: "#f5a623", icon: ClipboardList, bg: "bg-amber-500" },
    { title: "Attendance Reports", value: attNow ? attNow.toFixed(0) + "%" : "-", series: aSeries, ch: attNow && attPrev ? attNow - attPrev : null, unit: " pts", color: "#ec4899", icon: CalendarCheck, bg: "bg-pink-500" },
  ];

  // ---------- Results per student (for performance + grades) ----------
  const perfRange = periodRange(perfPeriod);
  const perfResults = cResults.filter(
       (r) => (!perfClass || normGrade(r.grade) === perfClass) && inRange(day(r.created_at), perfRange)
  );
  const pctOf = (r: any) => (Number(r.total_marks) ? (Number(r.marks_obtained) / Number(r.total_marks)) * 100 : 0);

  const subjMap = new Map<string, { sum: number; n: number; pass: number }>();
  perfResults.filter((r) => !r.is_absent).forEach((r) => {
    const cur = subjMap.get(r.subject) || { sum: 0, n: 0, pass: 0 };
    cur.sum += pctOf(r);
    cur.n += 1;
    if (pctOf(r) >= PASS_PERCENT) cur.pass += 1;
    subjMap.set(r.subject, cur);
  });
  const subjects = Array.from(subjMap.entries())
    .map(([name, v]) => ({ name, avg: v.sum / v.n, pass: pct(v.pass, v.n) }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const perStudent = new Map<string, { o: number; t: number }>();
  perfResults.filter((r) => !r.is_absent).forEach((r) => {
        const k = `${r.roll_no}|${r.student_name}|${normGrade(r.grade)}`.toLowerCase();
    const cur = perStudent.get(k) || { o: 0, t: 0 };
    cur.o += Number(r.marks_obtained);
    cur.t += Number(r.total_marks);
    perStudent.set(k, cur);
  });
  const gradeCount: Record<string, number> = { "A+": 0, A: 0, B: 0, C: 0, D: 0, F: 0 };
  perStudent.forEach((v) => { gradeCount[letterGrade(pct(v.o, v.t))] += 1; });
  const gradeTotal = perStudent.size;

  // chart geometry
  const W = 600, H = 240, L = 34, B = 34, T = 14;
  const plotH = H - B - T;
  const plotW = W - L - 8;
  const step = subjects.length ? plotW / subjects.length : plotW;
  const cx = (i: number) => L + step * i + step / 2;
  const yOf = (v: number) => T + plotH - (v / 100) * plotH;

  // ---------- Attendance ----------
  const attRange = periodRange(attPeriod);
  const stPeriod = cStAtt.filter((r) => inRange(day(r.att_date), attRange));
  const tPeriod = cTAtt.filter((r) => inRange(day(r.att_date), attRange));
  const attBlock = (rows: any[]) => {
    const total = rows.length;
    const absent = rows.filter((r) => r.status === "Absent").length;
    const present = total - absent;
    return { total, present, absent };
  };
  const stBlock = attBlock(stPeriod);
  const tBlock = attBlock(tPeriod);

  // ---------- Fee collection (last 7 months) ----------
  const feeMonths = Array.from({ length: 7 }, (_, i) => new Date(nowD.getFullYear(), nowD.getMonth() - (6 - i), 1));
  const feeData = feeMonths.map((d) => {
    const key = toISO(d).slice(0, 7);
    return {
      name: d.toLocaleDateString("en-US", { month: "short" }),
      paid: feeEntries.filter((e) => day(e.entry_date).slice(0, 7) === key).reduce((s, e) => s + Number(e.amount || 0), 0),
    };
  });
  const feeMax = Math.max(1, ...feeData.map((f) => f.paid));
  const feeTotal = feeData.reduce((s, f) => s + f.paid, 0);

  // ---------- Generate report ----------
  // Every class is listed (also the classes that have no student yet, and P.G / Nursery / Prep).
  // For each class: "All Sections" first, then the sections that exist in the data.
  const classPairs = (() => {
    const sections = new Map<string, Map<string, string>>(); // class -> (section key -> section name)
    [...cStudents, ...cResults].forEach((r) => {
      const g = normGrade(r.grade);
      const sec = String(r.section ?? "").trim();
      if (!g || !sec) return;
      const m = sections.get(g) || new Map<string, string>();
      if (!m.has(sec.toLowerCase())) m.set(sec.toLowerCase(), sec);
      sections.set(g, m);
    });
    const list: { key: string; label: string }[] = [];
    GRADES.forEach((g) => {
      list.push({ key: `${g}|*`, label: `${g} - All Sections` });
      Array.from((sections.get(g) || new Map<string, string>()).entries())
        .sort((x, y) => x[1].localeCompare(y[1]))
        .forEach(([k, name]) => list.push({ key: `${g}|${k}`, label: `${g} - ${name}` }));
    });
    return list;
  })();

  function categoryOptions(): string[] {
    switch (gType) {
      case "Student Report": return ["All", "Active", "Inactive", "New Admission", "Dropped"];
      case "Teacher Report": return ["All", "Active", "On Leave", "Inactive"];
      case "Examination Report": return ["All", "Passed", "Failed", "Absent"];
      case "Student Attendance Report":
      case "Teacher Attendance Report": return ["All", "Present", "Absent", "Late"];
      case "Fee Report": return ["All", ...Array.from(new Set(cLedger.filter((e) => e.type === "Income").map((e) => e.category || "Uncategorized")))];
      case "Expense Report": return ["All", ...Array.from(new Set(cLedger.filter((e) => e.type === "Expense").map((e) => e.category || "Uncategorized")))];
      default: return ["All"];
    }
  }

  function generate() {
    if (!gType) return alert("Please select a report type.");
    if (gFrom > gTo) return alert("The start date must be before the end date.");
    const inDates = (d: string) => d >= gFrom && d <= gTo;
    const okCat = (v: unknown) => gCategory === "All" || sameText(v, gCategory);
    const okClass = (r: any) => {
      if (!gClass) return true;
      const [g, sec] = gClass.split("|");
      return normGrade(r.grade) === g && (sec === "*" || String(r.section ?? "").trim().toLowerCase() === sec);
    };
    let header: string[] = [];
    let rows: unknown[][] = [];

    if (gType === "Student Report") {
      // every column of the students table
      const list = cStudents.filter((s) => inDates(day(s.created_at)) && okClass(s) && okCat(s.status || "Active"));
      const t = studentTable(list);
      header = t.header;
      rows = t.rows;
    } else if (gType === "Teacher Report") {
      header = ["Name", "Employee ID", "Gender", "Designation", "Subject", "Status", "Campus"];
      rows = cTeachers.filter((t) => inDates(day(t.created_at)) && okCat(t.status || "Active"))
        .map((t) => [t.name ?? t.full_name ?? t.teacher_name, t.employee_id ?? t.emp_id, t.gender, t.designation, t.subject, t.status || "Active", t.campus]);
    } else if (gType === "Fee Report" || gType === "Expense Report") {
      const type = gType === "Fee Report" ? "Income" : "Expense";
      header = ["Date", "Campus", "Description", "Category", "Amount"];
      rows = cLedger.filter((e) => e.type === type && inDates(day(e.entry_date)) && okCat(e.category || "Uncategorized"))
        .map((e) => [e.entry_date, e.campus, e.description, e.category, e.amount]);
    } else if (gType === "Examination Report") {
      header = ["Roll No", "Student", "Class", "Section", "Subject", "Exam", "Marks", "Total", "Percentage", "Status", "Campus"];
      rows = cResults.filter((r) => inDates(day(r.created_at)) && okClass(r))
        .map((r) => ({ r, st: r.is_absent ? "Absent" : pctOf(r) >= PASS_PERCENT ? "Passed" : "Failed" }))
        .filter((x) => okCat(x.st))
        .map(({ r, st }) => [r.roll_no, r.student_name, r.grade, r.section, r.subject, r.exam_name, r.is_absent ? "" : r.marks_obtained, r.total_marks, r.is_absent ? "" : pctOf(r).toFixed(1) + "%", st, r.campus]);
    } else if (gType === "Student Attendance Report") {
      header = ["Date", "Student", "Roll No", "Class", "Section", "Status", "Campus"];
      rows = cStAtt.filter((r) => inDates(day(r.att_date)) && okClass(r) && okCat(r.status))
        .map((r) => [r.att_date, r.student_name, r.roll_no, r.grade, r.section, r.status, r.campus]);
    } else if (gType === "Teacher Attendance Report") {
      header = ["Date", "Teacher", "Status", "Campus"];
      rows = cTAtt.filter((r) => inDates(day(r.att_date)) && okCat(r.status)).map((r) => [r.att_date, r.teacher_name, r.status, r.campus]);
    }

    if (rows.length === 0) return alert("No records found for these options. Check the date range: students are matched by the date they were added.");
    const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = [header.map(q).join(","), ...rows.map((r) => r.map(q).join(","))].join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${gType.replace(/\s+/g, "_").toLowerCase()}_${gFrom}_to_${gTo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ---------- Top buttons: Export + Bulk Upload ----------
  // Export downloads the numbers shown on this dashboard (for the selected campus) as one CSV file
  function exportSummary() {
    if (loading) return alert("Data is still loading. Please try again in a moment.");
    const rows: unknown[][] = [];
    rows.push(["General", "Campus", campus || "All Campuses"]);
    rows.push(["General", "Date", now ? toISO(now) : ""]);
    rows.push(["Summary", "Total Students", cStudents.length]);
    rows.push(["Summary", "Total Teachers", cTeachers.length]);
    rows.push(["Summary", "Fee Entries", feeEntries.length]);
    rows.push(["Summary", "Examinations", examFirst.size]);
    rows.push(["Summary", "Attendance This Month", attNow ? attNow.toFixed(1) + "%" : "-"]);
    rows.push([`Student Attendance (${attPeriod})`, "Total Records", stBlock.total]);
    rows.push([`Student Attendance (${attPeriod})`, "Present", stBlock.present]);
    rows.push([`Student Attendance (${attPeriod})`, "Absent", stBlock.absent]);
    rows.push([`Teacher Attendance (${attPeriod})`, "Total Records", tBlock.total]);
    rows.push([`Teacher Attendance (${attPeriod})`, "Present", tBlock.present]);
    rows.push([`Teacher Attendance (${attPeriod})`, "Absent", tBlock.absent]);
    feeData.forEach((f) => rows.push(["Fee Collection (last 7 months)", f.name, f.paid]));
    subjects.forEach((s) => rows.push([`Subject Performance (${perfClass || "All Classes"}, ${perfPeriod})`, s.name, `Average ${s.avg.toFixed(1)}% | Pass ${s.pass.toFixed(1)}%`]));
    Object.entries(gradeCount).forEach(([g, v]) => rows.push(["Class Result Summary", "Grade " + g, v]));

    const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = [["Section", "Item", "Value"].map(q).join(","), ...rows.map((r) => r.map(q).join(","))].join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "reports_summary.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  // Bulk Upload adds students from a CSV file (header must contain: name).
  // A campus user can only upload students into their own campus.
  async function handleBulkUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) {
      alert("The CSV file needs a header row and at least one data row.");
      return;
    }
    const header = lines[0].replace(/^\uFEFF/, "").split(",").map((h) => h.trim().toLowerCase());
    const idx = (n: string) => header.indexOf(n);
    if (idx("name") < 0) {
      alert("The header row must contain: name (optional: father_name, grade, section, gender, campus, status).");
      return;
    }

    // use the real column names of your students table
    const sample = students[0];
    const pick = (opts: string[], fallback: string) => (sample ? opts.find((k) => k in sample) : undefined) || fallback;
    const nameKey = pick(["name", "full_name", "student_name"], "name");
    const fatherKey = pick(["father_name", "father"], "father_name");
    const gradeKey = pick(["grade", "class", "class_name"], "grade");
    const genderKey = pick(["gender"], "gender");

    const out: Record<string, any>[] = [];
    for (const line of lines.slice(1)) {
      const cols = line.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
      const get = (n: string) => (idx(n) >= 0 ? cols[idx(n)] || "" : "");
      if (!get("name")) continue;
      const g = normGrade(get("grade"));
      out.push({
        [nameKey]: get("name"),
        [fatherKey]: get("father_name"),
        ...(GRADES.includes(g) ? { [gradeKey]: g } : {}),
        section: get("section"),
        [genderKey]: get("gender"),
        campus: seeAll ? get("campus") || campus : myCampus,
        status: get("status") || "Active",
      });
    }
    if (out.length === 0) {
      alert("No valid rows found. Each row needs a name.");
      return;
    }
    const { error } = await supabase.from("students").insert(out);
    if (error) {
      alert("Upload failed: " + error.message);
      return;
    }
    alert(out.length + " student(s) uploaded" + (!seeAll ? " into " + myCampus : "") + ".");
    loadAll();
  }

  const PeriodSelect = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <select className={field} value={value} onChange={(e) => onChange(e.target.value)}>
      <option>This Month</option>
      <option>Last Month</option>
      <option>All Time</option>
    </select>
  );

  return (
        <main className="flex flex-col gap-4 px-4 pb-4 pt-2">
      <input ref={fileRef} type="file" accept=".csv" className="hidden" onChange={handleBulkUpload} />

      

      {/* Title */}
            <section className="flex items-start justify-between gap-3 pb-4">
        <div>
                    <h1 className="text-4xl font-bold leading-tight text-navy">Reports Dashboard</h1>
          <p className="mt-2 text-base text-slate-700">View and analyze detailed reports for better decision making.</p>
        </div>
                <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-2">
            <div className="grid size-10 place-items-center rounded-full bg-navy text-white">{(profile?.fullName || "A").trim()[0]?.toUpperCase()}</div>
            <div className="leading-tight">
              <b className="text-sm text-navy">{profile?.fullName || "Admin"}</b>
              <small className="block text-xs text-slate-700">{seeAll ? "Administrator" : "Campus Staff"}</small>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <span className={field + " flex items-center gap-2 bg-white py-2 text-navy"}>
              <Calendar className="size-4 text-brand" />
              {now ? now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", year: "numeric" }) : ""}
            </span>
            {/* every user gets the dropdown; a campus user starts on their own campus */}
            <label className="flex items-center gap-1 rounded-lg bg-violet-600 px-3 py-2 text-white">
              <Building2 className="size-4" />
              <select className="bg-transparent text-xs font-medium outline-none" value={campus} onChange={(e) => setCampusSel(e.target.value)}>
                <option value="" className="text-black">All Campuses</option>
                {campuses.filter((c) => !/^\s*all\b/i.test(c.name)).map((c) => <option key={c.name} value={c.name} className="text-black">{c.name}</option>)}
              </select>
            </label>
          </div>
          <div className="flex gap-2">
            {/* Bulk Upload always saves into the user's own campus */}
            <button type="button" className={btn} onClick={() => fileRef.current?.click()}><Upload className="size-4" /> Bulk Upload</button>
            <button type="button" className={btn} onClick={exportSummary}><Download className="size-4" /> Export</button>
          </div>
        </div>
      </section>

      {viewingOthers && (
        <section className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <Lock className="size-4 shrink-0" />
          <span>
            You are viewing {campus ? <b>{campus}</b> : <b>all campuses</b>}. Reports of other campuses are view only.
            Bulk Upload always adds students to <b>{myCampus}</b>.
          </span>
        </section>
      )}

      {/* Top cards */}
            <section className="grid grid-cols-5 gap-3">
        {topCards.map((c) => (
          <div key={c.title} className="rounded-xl bg-white p-3 shadow-sm">
            <div className="flex items-center gap-3">
              <div className={"grid size-11 shrink-0 place-items-center rounded-full text-white " + c.bg}>
                <c.icon className="size-5" />
              </div>
              <div>
                <h4 className="text-base text-navy">{c.title}</h4>
                <div className="text-2xl font-bold leading-tight text-navy">{loading ? "-" : c.value}</div>
              </div>
            </div>
            <div className="mt-1 text-[0.65rem]">
              {c.ch === null ? (
                <span className="whitespace-nowrap text-slate-700">No last month data</span>
              ) : (
                <>
                  <span className={"font-semibold " + (c.ch >= 0 ? "text-emerald-600" : "text-pinky")}>
                    {c.ch >= 0 ? "↑ +" : "↓ "}{c.ch.toFixed(0)}{c.unit}
                  </span>{" "}
                  <span className="text-slate-700">vs. last month</span>
                </>
              )}
            </div>
            <Sparkline values={c.series} color={c.color} />
          </div>
        ))}
      </section>
      <section className="grid grid-cols-[1.5fr_1fr_0.8fr] gap-4">
        <div className="col-span-2 flex flex-col gap-4">
          <div className="grid grid-cols-[1.5fr_1fr] gap-4">
            {/* Student performance */}
            <div className={card}>
              <div className="mb-2 flex items-center gap-2">
                <h3 className="mr-auto flex items-center gap-2 text-sm font-semibold text-navy"><BarChart3 className="size-4 text-brand" /> Student Performance Report</h3>
                <select className={field} value={perfClass} onChange={(e) => setPerfClass(e.target.value)}>
                  <option value="">All Classes</option>
                                    {GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
                <PeriodSelect value={perfPeriod} onChange={setPerfPeriod} />
              </div>
              {subjects.length === 0 ? (
                <div className="grid h-52 place-items-center text-xs text-slate-700">No marks entered for these filters.</div>
              ) : (
                <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
                  {[0, 20, 40, 60, 80, 100].map((g) => (
                    <g key={g}>
                      <line x1={L} x2={W - 8} y1={yOf(g)} y2={yOf(g)} stroke="#e2e8f0" />
                      <text x={L - 6} y={yOf(g) + 3} fontSize="9" textAnchor="end" fill="#64748b">{g}</text>
                    </g>
                  ))}
                  {subjects.map((s, i) => (
                    <g key={s.name}>
                      <rect x={cx(i) - 18} y={yOf(s.avg)} width={36} height={yOf(0) - yOf(s.avg)} rx="3" fill="#1a6dff" />
                      <text x={cx(i)} y={yOf(s.avg) + 12} fontSize="9" textAnchor="middle" fill="#fff">{s.avg.toFixed(0)}</text>
                      <text x={cx(i)} y={H - 14} fontSize="9" textAnchor="middle" fill="#334155">{s.name.length > 11 ? s.name.slice(0, 10) + "." : s.name}</text>
                    </g>
                  ))}
                  <polyline fill="none" stroke="#12a150" strokeWidth="2" points={subjects.map((s, i) => `${cx(i)},${yOf(s.pass)}`).join(" ")} />
                  {subjects.map((s, i) => (
                    <g key={"p" + s.name}>
                      <circle cx={cx(i)} cy={yOf(s.pass)} r="3.5" fill="#12a150" />
                      <text x={cx(i)} y={yOf(s.pass) - 7} fontSize="9" textAnchor="middle" fill="#334155">{s.pass.toFixed(0)}%</text>
                    </g>
                  ))}
                </svg>
              )}
              <div className="flex justify-center gap-5 text-[0.65rem] text-slate-700">
                <span className="flex items-center gap-1"><i className="size-2.5 rounded-full bg-[#1a6dff]" /> Average Marks</span>
                <span className="flex items-center gap-1"><i className="size-2.5 rounded-full bg-[#12a150]" /> Pass Percentage</span>
              </div>
            </div>

            {/* Class result summary */}
            <div className={card}>
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy"><GraduationCap className="size-4 text-brand" /> Class Result Summary</h3>
              <div className="flex items-center gap-4">
                <Donut
                  parts={Object.entries(gradeCount).map(([g, v]) => ({ v, c: GRADE_COLORS[g] }))}
                  center={String(gradeTotal)}
                  sub="Total Students"
                />
                <ul className="flex-1 space-y-2 text-xs">
                  {Object.entries(gradeCount).map(([g, v]) => (
                    <li key={g} className="flex items-center gap-2">
                      <i className="size-2.5 rounded-full" style={{ background: GRADE_COLORS[g] }} />
                      <span className="w-6 text-navy">{g}</span>
                      <b className="w-6 text-right text-navy">{v}</b>
                      <span className="text-slate-700">({pct(v, gradeTotal).toFixed(0)}%)</span>
                    </li>
                  ))}
                </ul>
              </div>
              <p className="mt-2 text-[0.65rem] text-slate-700">Uses the Class and Month filters of the performance report.</p>
            </div>
          </div>

          <div className="grid grid-cols-[1fr_1fr] gap-4">
            {/* Attendance report */}
            <div className={card}>
              <div className="mb-3 flex items-center">
                <h3 className="mr-auto flex items-center gap-2 text-sm font-semibold text-navy"><CalendarCheck className="size-4 text-brand" /> Attendance Report</h3>
                <PeriodSelect value={attPeriod} onChange={setAttPeriod} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { n: "Students", b: stBlock },
                  { n: "Teachers", b: tBlock },
                ].map(({ n, b }) => (
                  <div key={n}>
                    <b className="text-sm text-navy">{n}</b>
                    <div className="mt-2 flex items-center gap-3">
                      <Donut parts={[{ v: b.present, c: "#12a150" }, { v: b.absent, c: "#ef4444" }]} center={b.total.toLocaleString()} sub={b.total ? pct(b.present, b.total).toFixed(0) + "% present" : "No data"} size={110} />
                      <ul className="space-y-2 text-[0.7rem]">
                        <li><i className="mr-1 inline-block size-2 rounded-full bg-[#12a150]" />Present<br /><span className="text-slate-700">{b.present} ({pct(b.present, b.total).toFixed(0)}%)</span></li>
                        <li><i className="mr-1 inline-block size-2 rounded-full bg-[#ef4444]" />Absent<br /><span className="text-slate-700">{b.absent} ({pct(b.absent, b.total).toFixed(0)}%)</span></li>
                      </ul>
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[0.65rem] text-slate-700">Late counts as present. Each record is one student or teacher marked on one day.</p>
            </div>

            {/* Fee collection */}
            <div className={card}>
              <div className="mb-3 flex items-center">
                <h3 className="mr-auto flex items-center gap-2 text-sm font-semibold text-navy"><Wallet className="size-4 text-brand" /> Fee Collection Report</h3>
                <PeriodSelect value={feePeriod} onChange={setFeePeriod} />
              </div>
              <div className="flex h-36 items-end justify-around gap-2 border-b border-l border-slate-200 px-2">
                {feeData.map((f, i) => {
                  const hl = feePeriod === "All Time" || (feePeriod === "This Month" && i === 6) || (feePeriod === "Last Month" && i === 5);
                  return (
                    <div key={f.name + i} className="flex h-full flex-1 flex-col items-center justify-end gap-0.5">
                      <span className="text-[0.55rem] text-slate-700">{f.paid ? compact(f.paid) : ""}</span>
                      <div className="w-full max-w-8 rounded-t" style={{ height: Math.max((f.paid / feeMax) * 100, f.paid ? 3 : 0) + "%", background: hl ? "#1a6dff" : "#bcd4ff" }} />
                    </div>
                  );
                })}
              </div>
              <div className="flex justify-around gap-2 px-2 pt-1">
                {feeData.map((f, i) => <span key={f.name + i} className="flex-1 text-center text-[0.6rem] text-slate-700">{f.name}</span>)}
              </div>
              <div className="mt-2 flex items-center justify-center gap-4 text-[0.65rem] text-slate-700">
                <span className="flex items-center gap-1"><i className="size-2.5 rounded-full bg-[#1a6dff]" /> Paid (fee income)</span>
                <span>Last 7 months: <b className="text-navy">{money(feeTotal)}</b></span>
              </div>
            </div>
          </div>
        </div>

        {/* Generate report */}
        <div className={card + " self-start"}>
          <h3 className="flex items-center gap-2 text-base font-semibold text-navy"><FileText className="size-5 text-brand" /> Generate Report</h3>
          <p className="mb-3 text-[0.65rem] text-slate-700">Select a report type and download the detailed report as a CSV file.</p>

          <label className="mb-1 mt-2 block text-xs font-semibold text-navy">Report Type</label>
          <div className={field + " flex items-center gap-2 py-2.5"}>
            <FileText className="size-4 text-brand" />
            <select className="w-full bg-transparent outline-none" value={gType} onChange={(e) => { setGType(e.target.value); setGCategory("All"); }}>
              <option value="">Select Report Type</option>
              {REPORT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>

          <label className="mb-1 mt-3 block text-xs font-semibold text-navy">Category</label>
          <div className={field + " flex items-center gap-2 py-2.5"}>
            <FolderOpen className="size-4 text-brand" />
            <select className="w-full bg-transparent outline-none" value={gCategory} onChange={(e) => setGCategory(e.target.value)}>
              {categoryOptions().map((c) => <option key={c} value={c}>{c === "All" ? "All" : c}</option>)}
            </select>
          </div>

          <label className="mb-1 mt-3 block text-xs font-semibold text-navy">Class / Section</label>
          <div className={field + " flex items-center gap-2 py-2.5"}>
            <Layers className="size-4 text-brand" />
            <select className="w-full bg-transparent outline-none" value={gClass} onChange={(e) => setGClass(e.target.value)}>
              <option value="">All Classes / Sections</option>
              {classPairs.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </div>

          <label className="mb-1 mt-3 block text-xs font-semibold text-navy">Date Range</label>
          <div className={field + " flex items-center gap-1 py-2.5"}>
            <Calendar className="size-4 text-brand" />
            <input type="date" className="w-full bg-transparent outline-none" value={gFrom} max={gTo} onChange={(e) => e.target.value && setGFrom(e.target.value)} />
            <span>-</span>
            <input type="date" className="w-full bg-transparent outline-none" value={gTo} min={gFrom} onChange={(e) => e.target.value && setGTo(e.target.value)} />
          </div>

          <button type="button" onClick={generate} className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-brand py-3 text-sm font-medium text-white hover:opacity-90">
            <FileText className="size-4" /> Generate Report
          </button>
          <p className="mt-2 text-[0.65rem] text-slate-700">The campus selected at the top is applied to the report.</p>
        </div>
      </section>
    </main>
  );
}