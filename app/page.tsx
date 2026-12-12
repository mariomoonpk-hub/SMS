"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { Bell, Building2, Calendar, ChevronDown, Zap, FileText, Eye, User, Users, Wallet, Receipt, Lock, X, Search } from "lucide-react";
import { campuses } from "@/components/campusData";
import { supabase } from "@/components/supabaseClient";
import { GRADES, normGrade } from "@/components/gradeData";
import { useProfile } from "@/components/profileContext";

const card = "rounded-xl bg-white p-3 shadow-sm";
const clickCard = "block rounded-xl bg-white p-3 shadow-sm transition hover:shadow-md";
const field = "rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs outline-none";
const campusList = campuses.filter((c) => !/^\s*all\b/i.test(c.name));
const FEE_COLORS = ["#1a6dff", "#f5a623", "#12c47a", "#9b4dff", "#ec4899", "#06b6d4"];
const PERIODS = [
  { v: "day", t: "Selected Date" },
  { v: "1", t: "Last 30 Days" },
  { v: "3", t: "Last 3 Months" },
  { v: "6", t: "Last 6 Months" },
  { v: "12", t: "Last 12 Months" },
  { v: "all", t: "All Time" },
];
// the ranges of the Fee Collection and the Expenses boxes
const RANGES = [
  { v: "day", t: "Today" },
  { v: "week", t: "Last 7 Days" },
  { v: "month", t: "This Month" },
  { v: "lastmonth", t: "Last Month" },
  { v: "all", t: "All Time" },
];

// Where each dashboard card opens. Change a path here if your page has a different address.
const ROUTES = {
  classes: "/classes",
  expenses: "/ledger",
  studentAttendance: "/attendance",
  teacherAttendance: "/attendance/teachers",
  fees: "/fee-management",
  feeMonths: "/fee-management/student-months",
};

const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();
const num = (v: unknown) => Number(v) || 0;
const money = (n: number) => "Rs. " + Math.round(n).toLocaleString("en-US");
const pctOf = (n: number, t: number) => (t ? (n / t) * 100 : 0);
const toISO = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const gradeKey = (g: unknown) => (/^\d+$/.test(String(g ?? "").trim()) ? "Grade " + String(g).trim() : String(g ?? "").trim());
const feeDate = (r: any) => String(r.due_date || r.created_at || "").slice(0, 10);
// the month a fee belongs to (its period, YYYY-MM), or the month of its due date when the period is empty
const feeMonthOfRow = (r: any) => (/^\d{4}-\d{2}$/.test(String(r.period ?? "")) ? String(r.period) : feeDate(r).slice(0, 7));
const pendingOf = (r: any) =>
  norm(r.status) === "paid" || (num(r.amount) > 0 && num(r.paid_amount) >= num(r.amount)) ? 0 : Math.max(0, num(r.amount) - num(r.paid_amount));

// the campus name as it is shown: "Badar Colony", "Abbas Park", "Mega Road"
const campusShort = (c: unknown) => String(c ?? "").replace(/bader/gi, "Badar").replace(/\s*campus\s*$/i, "").trim();
// one key for a campus, whatever the spelling or the word "Campus" in the database
const ck = (c: unknown) => norm(campusShort(c));
// each campus has its own color, the same everywhere on the dashboard
const campusColor = (c: unknown) => {
  const i = campusList.findIndex((x) => ck(x.name) === ck(c));
  return FEE_COLORS[(i < 0 ? 0 : i) % FEE_COLORS.length];
};

// students who passed out, left or are inactive are not counted
const isActiveStudent = (s: any) => !["passed out", "inactive", "left"].includes(norm(s.status));
const fatherOf = (s: any) => String(s?.father_name ?? s?.father ?? "");
// the phone number of the parent: the students table may call the column differently
const PHONE_NAMES = ["fatherphone", "contact", "contactno", "contactnumber", "phone", "phoneno", "mobile", "mobileno", "whatsapp", "guardianphone", "parentphone"];
function phoneOf(s: any): string {
  if (!s) return "";
  const keys = Object.keys(s);
  for (const name of PHONE_NAMES) {
    const k = keys.find((x) => x.toLowerCase().replace(/[^a-z0-9]/g, "") === name);
    if (k && String(s[k] ?? "").trim()) return String(s[k]).trim();
  }
  const loose = keys.find((x) => /phone|mobile|contact|whatsapp/i.test(x) && String(s[x] ?? "").trim());
  return loose ? String(s[loose]).trim() : "";
}

// every user receives the rows of ALL campuses (the dashboard is read only).
// The rows are read page by page (the database gives at most 1000 rows at a time); a sorted read keeps the pages from overlapping.
async function fetchAll(table: string, cols: string, orderBy?: string): Promise<{ rows: any[]; error: string }> {
  const rows: any[] = [];
  for (let p = 0; p < 60; p++) {
    let req = supabase.from(table).select(cols);
    if (orderBy) req = req.order(orderBy);
    const { data, error } = await req.range(p * 1000, p * 1000 + 999);
    if (error) return { rows, error: table + ": " + error.message };
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return { rows, error: "" };
}

// the classes table may not have a campus column yet, so try again without it
async function fetchClasses(): Promise<{ rows: any[]; error: string }> {
  const withCampus = await fetchAll("classes", "grade,section,campus,created_at");
  if (!withCampus.error) return withCampus;
  return fetchAll("classes", "grade,section,created_at");
}

// the expenses: with the category and the description if the ledger has them
async function fetchLedger(): Promise<{ rows: any[]; error: string }> {
  const full = await fetchAll("ledger_entries", "id,entry_date,campus,type,amount,category,description", "id");
  if (!full.error) return full;
  return fetchAll("ledger_entries", "entry_date,campus,type,amount");
}

async function fetchAttendance(fromIso: string): Promise<{ rows: any[]; error: string }> {
  const rows: any[] = [];
  for (let p = 0; p < 40; p++) {
    const { data, error } = await supabase
      .from("attendance")
      .select("person_type,status,campus,date")
      .gte("date", fromIso)
      .order("date", { ascending: false })
      .range(p * 1000, p * 1000 + 999);
    if (error) return { rows, error: "attendance: " + error.message };
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return { rows, error: "" };
}

function Donut({ parts, size = "size-24", inner = "size-16", children }: { parts: [number, string][]; size?: string; inner?: string; children: React.ReactNode }) {
  const sum = parts.reduce((s, p) => s + p[0], 0);
  let acc = 0;
  const bg = sum
    ? `conic-gradient(${parts.filter((p) => p[0] > 0).map(([v, c]) => { const s = acc; acc += (v / sum) * 100; return `${c} ${s}% ${acc}%`; }).join(", ")})`
    : "conic-gradient(#e2e8f0 0 100%)";
  return (
    <div className={"grid shrink-0 place-items-center rounded-full " + size} style={{ background: bg }}>
      <span className={"grid place-content-center rounded-full bg-white text-center " + inner}>{children}</span>
    </div>
  );
}

function AttendanceCard({ title, icon, rows, loading, href, today, day }: { title: string; icon?: React.ReactNode; rows: any[]; loading: boolean; href: string; today: string; day: string }) {
  // "day" = the date chosen at the top of the dashboard, otherwise a whole month
  const [mode, setMode] = useState("day");
  const base = today ? new Date(today + "T12:00:00") : new Date();
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(base.getFullYear(), base.getMonth() - i, 1);
    return {
      v: d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"),
      t: d.toLocaleDateString("en-GB", { month: "long", year: "numeric" }),
    };
  });

  const shown = mode === "day" ? rows.filter((r) => String(r.date) === day) : rows.filter((r) => String(r.date).slice(0, 7) === mode);

  const count = (s: string) => shown.filter((r) => norm(r.status) === s).length;
  const present = count("present"), absent = count("absent"), late = count("late"), leave = count("leave");
  const total = shown.length;
  const days = new Set(shown.map((r) => String(r.date))).size;
  const dayText = day ? new Date(day + "T12:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "";
  const sub = loading
    ? "\u00A0"
    : mode === "day"
      ? day === today ? "Today" : dayText
      : days + (days === 1 ? " day" : " days") + " marked";

  return (
    <div className={clickCard + " h-full"}>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-base font-semibold text-navy">{icon}{title}</h3>
        <select className={field} value={mode} onChange={(e) => setMode(e.target.value)} aria-label="Select period">
          <option value="day">Selected Date</option>
          {months.map((m) => <option key={m.v} value={m.v}>{m.t}</option>)}
        </select>
      </div>
      <Link href={href} className="block">
        <p className="mb-2 text-[0.65rem] text-slate-700">{sub}</p>
        {!loading && total === 0 ? (
          <p className="py-8 text-center text-xs text-slate-700">{mode === "day" ? "No attendance was marked on this date." : "No attendance marked in this month."}</p>
        ) : (
          <div className="flex items-center justify-around">
            <Donut parts={[[present, "#12c47a"], [late, "#f5a623"], [absent, "#ef4444"], [leave, "#1a6dff"]]}>
              <span className="text-[0.55rem] text-slate-700">Total</span>
              <b className="text-base text-navy">{loading ? "-" : total.toLocaleString()}</b>
            </Donut>
            <ul className="space-y-2 text-xs">
              <li className="flex items-center gap-1.5"><i className="inline-block size-2.5 rounded-full bg-emerald-500" />Present <b className="ml-1">{present} ({pctOf(present, total).toFixed(0)}%)</b></li>
              <li className="flex items-center gap-1.5"><i className="inline-block size-2.5 rounded-full bg-red-500" />Absent <b className="ml-1">{absent} ({pctOf(absent, total).toFixed(0)}%)</b></li>
              <li className="flex items-center gap-1.5"><i className="inline-block size-2.5 rounded-full bg-amber-400" />Late <b className="ml-1">{late} ({pctOf(late, total).toFixed(0)}%)</b></li>
              {leave > 0 && <li className="flex items-center gap-1.5"><i className="inline-block size-2.5 rounded-full bg-blue-500" />Leave <b className="ml-1">{leave}</b></li>}
            </ul>
          </div>
        )}
      </Link>
    </div>
  );
}

// ---------- A bar chart: day by day, one bar for each campus ----------
// a rounded step for the side scale (so the scale reads like 60K, 120K, 180K, 240K)
function niceStep(max: number) {
  if (max <= 0) return 15000;
  const rough = max / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * mag >= rough) return m * mag;
  return 10 * mag;
}
const axisText = (n: number) => (n >= 1000000 ? +(n / 1000000).toFixed(1) + "M" : n >= 1000 ? +(n / 1000).toFixed(1) + "K" : String(n));

function BarChart({
  data,
  names,
  loading,
  selected,
  onBarClick,
  unit = "money",
  highlightKey,
}: {
  data: { key: string; label: string; values: number[] }[];
  names: string[];
  loading: boolean;
  selected?: { key: string; idx: number } | null;
  onBarClick?: (key: string, idx: number) => void;
  unit?: "money" | "count";
  highlightKey?: string;
}) {
  const max = Math.max(0, ...data.flatMap((m) => m.values));
  const step = niceStep(max);
  const axisMax = step * 4;
  const ticks = [0, 1, 2, 3, 4].map((i) => i * step);
  const H = 170;
  return (
    <div>
      <div className="flex">
        <div className="relative mr-2 w-10 shrink-0" style={{ height: H }}>
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 translate-y-1/2 text-[0.6rem] text-slate-700" style={{ bottom: (t / axisMax) * 100 + "%" }}>
              {axisText(t)}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative border-b border-l border-slate-300" style={{ height: H }}>
            {ticks.slice(1).map((t) => (
              <div key={t} className="absolute inset-x-0 border-t border-slate-200" style={{ bottom: (t / axisMax) * 100 + "%" }} />
            ))}
            <div className="absolute inset-0 flex">
              {data.map((m) => (
                <div key={m.key} className={"flex h-full min-w-0 flex-1 items-end justify-center gap-0.5 px-0.5" + (highlightKey === m.key ? " rounded-t bg-blue-100/70" : "")}>
                  {m.values.map((v, i) => {
                    const isSel = !!selected && selected.key === m.key && selected.idx === i;
                    return (
                      <div
                        key={i}
                        title={`${names[i]} - ${m.label}: ${unit === "count" ? v.toLocaleString() : money(v)}`}
                        onClick={onBarClick ? () => onBarClick(m.key, i) : undefined}
                        className={"w-2.5 max-w-[30%] rounded-t " + (onBarClick ? "cursor-pointer hover:opacity-80 " : "") + (isSel ? "outline outline-2 outline-offset-1 outline-slate-700" : "")}
                        style={{ height: loading ? 0 : (v / axisMax) * 100 + "%", minHeight: v > 0 ? 2 : 0, background: campusColor(names[i]) }}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <div className="flex">
            {data.map((m) => (
              <div key={m.key} className={"min-w-0 flex-1 whitespace-nowrap pt-1 text-center text-[0.58rem] " + (highlightKey === m.key ? "font-bold text-navy" : "text-slate-700")}>{m.label}</div>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-navy">
        {names.map((n) => (
          <span key={n} className="flex items-center gap-1.5">
            <i className="inline-block size-2.5 rounded-full" style={{ background: campusColor(n) }} />
            {n}
          </span>
        ))}
      </div>
    </div>
  );
}

interface Activity { title: string; name: string; ts: string; hasTime: boolean; tag: string; tagColor: string; campus: string }

export default function Dashboard() {
  // who is logged in: the admin starts on All Campuses, a campus user starts on their own campus.
  // Everyone can switch the dropdown to look at other campuses (the dashboard is read only).
  const { profile, isAdmin, campus: myCampus } = useProfile();

  const [teachers, setTeachers] = useState<any[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [fees, setFees] = useState<any[]>([]);
  const [attendance, setAttendance] = useState<any[]>([]);
  const [apps, setApps] = useState<any[]>([]);
  const [ledger, setLedger] = useState<any[]>([]);
  // the monthly fee of every class (from the Fee Structure)
  const [structure, setStructure] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);
  const [now, setNow] = useState<Date | null>(null);
  // null = nothing picked yet, so the default is used (admin: All Campuses, campus user: own campus)
  const [campusSel, setCampusSel] = useState<string | null>(null);
  const campus = campusSel ?? (isAdmin ? "" : myCampus);
  // true while a campus user is looking at any campus other than their own (or at All Campuses)
  const viewingOthers = !isAdmin && norm(campus) !== norm(myCampus);
  // the Class-wise Fee Collection table at the bottom
  const [period, setPeriod] = useState("day");
  // the date chosen at the top of the dashboard ("" = today)
  const [dateSel, setDateSel] = useState("");
  // the range of the Fee Collection box and of the Expenses box
  const [colRange, setColRange] = useState("day");
  const [expRange, setExpRange] = useState("day");
  // how many days the two charts show (the days end at the chosen date)
  const [chartDays, setChartDays] = useState("10");
  // the bar of the expenses chart that was clicked (to see which expenses it is made of)
  const [expSel, setExpSel] = useState<{ key: string; idx: number } | null>(null);
  // the Fees Received by Month chart: the month the fee belongs to, the month it was received in ("" = the default), and what the bars show
  const [feeSelState, setFeeSelState] = useState("");
  const [rcvSelState, setRcvSelState] = useState("");
  const [lateMetric, setLateMetric] = useState<"count" | "amount">("count");
  // the list of students that is open on the screen: all students, or the students of one campus
  const [studentList, setStudentList] = useState<{ title: string; campusKey: string } | null>(null);
  const [listSearch, setListSearch] = useState("");
  const [listLimit, setListLimit] = useState(100);

  useEffect(() => {
    setNow(new Date());
  }, []);

  const todayIso = now ? toISO(now) : "";
  const day = dateSel || todayIso;
  const isToday = day === todayIso;
  const dayLabel = day ? new Date(day + "T12:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "";
  const dayShort = day ? new Date(day + "T12:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "";

  useEffect(() => {
    // wait until we know who is logged in
    if (!profile) return;
    async function load() {
      setLoading(true);
      const from = new Date();
      from.setDate(from.getDate() - 365);
      const [t, c, f, a, ap, le, st, fs] = await Promise.all([
        fetchAll("teachers", "*"),
        fetchClasses(),
        fetchAll("student_fees", "id,student_name,grade,campus,fee_type,period,amount,paid_amount,status,due_date,paid_date,receipt_no,created_at", "id"),
        fetchAttendance(toISO(from)),
        fetchAll("applications", "name,grade,status,campus,created_at"),
        fetchLedger(),
        fetchAll("students", "*", "id"),
        fetchAll("fee_structure", "grade,monthly_fee"),
      ]);
      setTeachers(t.rows);
      setClasses(c.rows);
      setFees(f.rows);
      setApps(ap.rows);
      setLedger(le.rows);
      setStudents(st.rows);
      setAttendance(a.rows);
      const s: Record<string, number> = {};
      fs.rows.forEach((r) => {
        s[normGrade(r.grade)] = num(r.monthly_fee);
      });
      setStructure(s);
      setErrors([t.error, c.error, f.error, a.error, ap.error, le.error, st.error, fs.error].filter(Boolean));
      setLoading(false);
    }
    load();
  }, [profile?.id, isAdmin, myCampus]);

  const inCampus = (r: any) => !campus || ck(r.campus) === ck(campus);
  const show = (n: number) => (loading ? "-" : n.toLocaleString());
  // true if a fee record was paid on the chosen date
  const paidOnDay = (r: any) => String(r.paid_date || "").slice(0, 10) === day;

  // ---- date ranges (everything is counted by the date the fee was paid, or the date of the expense) ----
  const monthKeyOf = (y: number, m: number) => new Date(y, m, 1).getFullYear() + "-" + String(new Date(y, m, 1).getMonth() + 1).padStart(2, "0");
  const dayY = day ? Number(day.slice(0, 4)) : new Date().getFullYear();
  const dayM = day ? Number(day.slice(5, 7)) - 1 : new Date().getMonth();
  const dayD = day ? Number(day.slice(8, 10)) : new Date().getDate();
  const weekStart = toISO(new Date(dayY, dayM, dayD - 6));
  const thisMonthKey = monthKeyOf(dayY, dayM);
  const lastMonthKey = monthKeyOf(dayY, dayM - 1);
  const makeRange = (range: string) => (dateStr: string) => {
    const d = String(dateStr || "").slice(0, 10);
    if (!d) return false;
    if (range === "week") return d >= weekStart && d <= day;
    if (range === "month") return d.slice(0, 7) === thisMonthKey && d <= day;
    if (range === "lastmonth") return d.slice(0, 7) === lastMonthKey;
    if (range === "all") return d <= day;
    return d === day;
  };
  const monthName = (key: string) => new Date(key + "-01T12:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const rangeText = (range: string) =>
    range === "week" ? "in the last 7 days"
    : range === "month" ? "in " + monthName(thisMonthKey)
    : range === "lastmonth" ? "in " + monthName(lastMonthKey)
    : range === "all" ? "so far"
    : isToday ? "today" : "on " + dayShort;
  const inColRange = makeRange(colRange);
  const inExpRange = makeRange(expRange);
  const cutoff = (() => {
    if (period === "all" || period === "day" || !now) return "";
    const d = new Date(now);
    d.setMonth(d.getMonth() - Number(period));
    return toISO(d);
  })();

  // the campuses that are shown (all of them, or the one chosen at the top)
  const shownCampuses = campusList.filter((c) => !campus || ck(c.name) === ck(campus));
  const campusNames = shownCampuses.map((c) => campusShort(c.name));

  // ---------- Students ----------
  const activeStudents = students.filter(isActiveStudent);
  const totalActive = activeStudents.filter(inCampus).length;
  const activeOf = (c: unknown) => activeStudents.filter((s) => ck(s.campus) === ck(c));
  // classes and sections (from the classes table; if it has no campus column, every class is counted)
  const classesHaveCampus = classes.some((c) => "campus" in c);
  const scopedClasses = classesHaveCampus ? classes.filter(inCampus) : classes;
  const totalClasses = new Set(scopedClasses.map((c) => gradeKey(c.grade)).filter(Boolean)).size;
  const totalSections = new Set(scopedClasses.map((c) => gradeKey(c.grade) + "|" + norm(c.section)).filter((k) => !k.startsWith("|"))).size;

  // ---------- Fee Collection of the three campuses, with the percentage ----------
  // percentage = the fees collected in this month / the monthly fee of the active students of the campus (Free students pay nothing)
  const campusStats = shownCampuses.map((c) => {
    const mine = activeOf(c.name);
    const expected = mine.filter((s) => !s.is_free).reduce((t, s) => t + num(s.monthly_fee), 0);
    const ofCampus = fees.filter((r) => ck(r.campus) === ck(c.name));
    const collected = ofCampus.filter((r) => inColRange(r.paid_date)).reduce((t, r) => t + num(r.paid_amount), 0);
       // the percentage follows the range chosen in the dropdown: what was collected in that range / the monthly fee of the campus
    // (All Time: the monthly fee is counted for every month of the session so far, March to the chosen month)
    const monthsInRange = colRange === "all" ? Math.max(1, dayY * 12 + dayM - (2026 * 12 + 2) + 1) : 1;
    return { name: campusShort(c.name), students: mine.length, expected, collected, pct: pctOf(collected, expected * monthsInRange) };
  });
  const totalCollected = campusStats.reduce((t, c) => t + c.collected, 0);
  

  // ---------- Expenses of the three campuses ----------
  const isExpense = (e: any) => norm(e.type) === "expense";
  const expenseStats = shownCampuses.map((c) => ({
    name: campusShort(c.name),
    amount: ledger.filter((e) => isExpense(e) && ck(e.campus) === ck(c.name) && inExpRange(e.entry_date)).reduce((t, e) => t + num(e.amount), 0),
  }));
  const totalExpenses = expenseStats.reduce((t, c) => t + c.amount, 0);
  const maxExpense = Math.max(1, ...expenseStats.map((c) => c.amount));

  // ---------- The two charts: the last days up to the chosen date, one bar for each campus ----------
  const nDays = Number(chartDays) || 10;
  const dayList = Array.from({ length: nDays }, (_, i) => {
    const d = new Date(dayY, dayM, dayD - (nDays - 1 - i));
    return { key: toISO(d), label: d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) };
  });
  const feeByDay = new Map<string, number>();
  fees.forEach((r) => {
    const d = String(r.paid_date || "").slice(0, 10);
    if (!d || num(r.paid_amount) <= 0) return;
    const k = ck(r.campus) + "|" + d;
    feeByDay.set(k, (feeByDay.get(k) || 0) + num(r.paid_amount));
  });
  const expByDay = new Map<string, number>();
  ledger.forEach((e) => {
    if (!isExpense(e)) return;
    const d = String(e.entry_date || "").slice(0, 10);
    if (!d) return;
    const k = ck(e.campus) + "|" + d;
    expByDay.set(k, (expByDay.get(k) || 0) + num(e.amount));
  });
  const feeChart = dayList.map((d) => ({ ...d, values: shownCampuses.map((c) => feeByDay.get(ck(c.name) + "|" + d.key) || 0) }));
  const expChart = dayList.map((d) => ({ ...d, values: shownCampuses.map((c) => expByDay.get(ck(c.name) + "|" + d.key) || 0) }));
  // the expenses that make the bar that was clicked
  const expDetail = (() => {
    if (!expSel) return null;
    const c = shownCampuses[expSel.idx];
    if (!c) return null;
    const rows = ledger
      .filter((e) => isExpense(e) && ck(e.campus) === ck(c.name) && String(e.entry_date || "").slice(0, 10) === expSel.key)
      .sort((a, b) => num(b.amount) - num(a.amount));
    return { campus: campusShort(c.name), key: expSel.key, rows, total: rows.reduce((t, e) => t + num(e.amount), 0) };
  })();

  // ---------- Fees Received by Month: the fees of one month, and the month each of them was received in ----------
  // default: last month's fees, received this month
  const feeSel = feeSelState || lastMonthKey;
  const rcvSel = rcvSelState || thisMonthKey;
  // received month -> campus -> how many fees and how much money (only the fees of the chosen fee month)
  const lateData = useMemo(() => {
    const out = new Map<string, Map<string, { count: number; amount: number }>>();
    fees.forEach((r) => {
      const paid = num(r.paid_amount);
      const rm = String(r.paid_date || "").slice(0, 7);
      if (paid <= 0 || !/^\d{4}-\d{2}$/.test(rm) || feeMonthOfRow(r) !== feeSel) return;
      const byCampus = out.get(rm) || new Map<string, { count: number; amount: number }>();
      const cur = byCampus.get(ck(r.campus)) || { count: 0, amount: 0 };
      cur.count += 1;
      cur.amount += paid;
      byCampus.set(ck(r.campus), cur);
      out.set(rm, byCampus);
    });
    return out;
  }, [fees, feeSel]);
  // the months of the two dropdowns: every month that has a fee or a payment
  const monthChoices = useMemo(() => {
    const a = new Set<string>();
    fees.forEach((r) => {
      const fm = feeMonthOfRow(r);
      if (/^\d{4}-\d{2}$/.test(fm)) a.add(fm);
      const rm = String(r.paid_date || "").slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(rm)) a.add(rm);
    });
    return Array.from(a);
  }, [fees]);
  const monthList = Array.from(new Set([...monthChoices, feeSel, rcvSel])).sort();
  const lateMonths = Array.from(new Set([...Array.from(lateData.keys()), rcvSel])).sort().slice(-12);
  const lateAgg = (rm: string, c: { name: string }) => lateData.get(rm)?.get(ck(c.name)) || { count: 0, amount: 0 };
  const lateChart = lateMonths.map((rm) => ({
    key: rm,
    label: new Date(rm + "-01T12:00:00").toLocaleDateString("en-GB", { month: "short", year: "2-digit" }),
    values: shownCampuses.map((c) => (lateMetric === "count" ? lateAgg(rm, c).count : lateAgg(rm, c).amount)),
  }));
  const lateSel = shownCampuses.map((c) => ({ name: campusShort(c.name), ...lateAgg(rcvSel, c) }));
  const lateCount = lateSel.reduce((t, c) => t + c.count, 0);
  const lateAmount = lateSel.reduce((t, c) => t + c.amount, 0);

  // ---------- Teachers ----------
  const activeTeachers = teachers.filter((t) => !["left", "inactive", "resigned", "terminated"].includes(norm(t.status)));
  const teachersOf = (c: unknown) => activeTeachers.filter((t) => ck(t.campus) === ck(c));

  // ---------- Attendance (the chosen date, or a month chosen inside the card) ----------
  const attOf = (type: string) =>
    attendance.filter((r) => inCampus(r) && (r.person_type || "student") === type && String(r.date) <= todayIso);
  const studentAtt = attOf("student");
  const teacherAtt = attOf("teacher");
  const teachersPresent = teacherAtt.filter((r) => String(r.date) === day && norm(r.status) === "present").length;

  // ---------- Class-wise fee collection ----------
  const periodFees =
    period === "day"
      ? fees.filter((r) => inCampus(r) && paidOnDay(r) && num(r.paid_amount) > 0)
      : fees.filter((r) => inCampus(r) && (!cutoff || feeDate(r) >= cutoff));
  const byClass = new Map<string, { total: number; paid: number; pending: number }>();
  periodFees.forEach((r) => {
    const k = gradeKey(r.grade) || "No Class";
    const cur = byClass.get(k) || { total: 0, paid: 0, pending: 0 };
    cur.total += num(r.amount);
    cur.paid += num(r.paid_amount);
    cur.pending += pendingOf(r);
    byClass.set(k, cur);
  });
  const classFees = Array.from(byClass.entries()).sort((a, b) => {
    const ia = GRADES.indexOf(a[0]), ib = GRADES.indexOf(b[0]);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
  });

  // ---------- The list of students that is open on the screen ----------
  const listRows = (() => {
    if (!studentList) return [];
    const q = listSearch.trim().toLowerCase();
    return activeStudents
      .filter((s) => !studentList.campusKey || ck(s.campus) === studentList.campusKey)
      .filter((s) => !q || [String(s.name ?? ""), fatherOf(s), String(s.registration_number ?? "")].some((v) => v.toLowerCase().includes(q)))
      .sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? "")));
  })();
  // the actual fee of a student and the discount (the Fee Structure fee minus the fee of the student)
  const feeInfo = (s: any) => {
    if (s.is_free) return { fee: "Free", discount: "-" };
    const own = num(s.monthly_fee);
    const full = structure[normGrade(s.grade)];
    const discount = full != null && own < full ? money(full - own) : "-";
    return { fee: own > 0 ? money(own) : "-", discount };
  };
  function openList(title: string, campusKey: string) {
    setStudentList({ title, campusKey });
    setListSearch("");
    setListLimit(100);
  }

  // ---------- Recent activity of the chosen date (real records) ----------
  const activity: Activity[] = [];
  const receipts = new Map<string, { name: string; grade: string; total: number; date: string; campus: string }>();
  fees.filter((r) => inCampus(r) && r.paid_date && num(r.paid_amount) > 0).forEach((r) => {
    const k = r.receipt_no || r.id;
    const cur = receipts.get(k) || { name: r.student_name, grade: gradeKey(r.grade), total: 0, date: String(r.paid_date), campus: String(r.campus ?? "") };
    cur.total += num(r.paid_amount);
    receipts.set(k, cur);
  });
  receipts.forEach((r) =>
    activity.push({ title: "Fee Received", name: `${r.name} (${r.grade || "-"}) - ${money(r.total)}`, ts: r.date, hasTime: false, tag: "Paid", tagColor: "bg-emerald-100 text-emerald-700", campus: r.campus })
  );
  apps.filter(inCampus).forEach((a) =>
    activity.push({
      title: "New Application",
      name: `${a.name} (${gradeKey(a.grade) || "-"})`,
      ts: String(a.created_at || ""),
      hasTime: true,
      tag: a.status === "Approved" ? "Admitted" : a.status || "Pending",
      tagColor: a.status === "Approved" ? "bg-blue-100 text-brand" : "bg-violet-100 text-violet-700",
      campus: String(a.campus ?? ""),
    })
  );
  teachers.filter(inCampus).forEach((t) =>
    activity.push({ title: "New Teacher Added", name: String(t.name ?? t.full_name ?? t.teacher_name ?? "Teacher"), ts: String(t.created_at || ""), hasTime: true, tag: "Staff", tagColor: "bg-blue-100 text-brand", campus: String(t.campus ?? "") })
  );
  // the local date of an activity (a time stamp is converted to the local date, so night entries stay on the right day)
  const activityDay = (a: Activity) => {
    if (!a.hasTime) return a.ts.slice(0, 10);
    const d = new Date(a.ts);
    return isNaN(d.getTime()) ? "" : toISO(d);
  };
  const recent = activity.filter((a) => a.ts && activityDay(a) === day).sort((a, b) => (a.ts < b.ts ? 1 : -1)).slice(0, 50);
  const fmtWhen = (a: Activity) => {
    const d = new Date(a.hasTime ? a.ts : a.ts + "T12:00:00");
    if (isNaN(d.getTime())) return "";
    const date = d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    return a.hasTime ? d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }) + "\n" + date : date;
  };

  const rangeSelect = (value: string, onChange: (v: string) => void) => (
    <select className={field} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Select range">
      {RANGES.map((r) => (
        <option key={r.v} value={r.v}>{r.v === "day" && !isToday ? "Selected Date" : r.t}</option>
      ))}
    </select>
  );

  return (
    <main className="flex flex-col gap-3 px-4 pb-4 pt-2">
      {/* One row: welcome on the left, date + campus + bell + profile on the right */}
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0 shrink">
          <h1 className="text-2xl font-bold leading-tight text-navy">Welcome Back, {profile?.fullName || "Admin"}!</h1>
          <p className="text-xs text-slate-700">Here&apos;s what&apos;s happening at Muslim Model High School Pattoki.</p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {/* date button: choose a date and the whole dashboard shows the data of that date */}
          <label className="relative flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-navy hover:bg-blue-50">
            <Calendar className="size-3.5 text-brand" />
            <span>{dayLabel}{isToday ? " (Today)" : ""}</span>
            <ChevronDown className="size-3.5 text-slate-700" />
            <input
              type="date"
              aria-label="Select date"
              value={day}
              max={todayIso}
              onChange={(e) => setDateSel(e.target.value)}
              onClick={(e) => {
                try {
                  (e.currentTarget as any).showPicker?.();
                } catch {
                  /* the browser does not support showPicker, the normal date field still works */
                }
              }}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
          </label>
          {!isToday && (
            <button type="button" onClick={() => setDateSel("")} className="rounded-lg border border-brand px-2 py-1.5 text-xs font-medium text-brand hover:bg-blue-50">
              Today
            </button>
          )}
          {/* every user gets the dropdown; a campus user starts on their own campus */}
          <label className="flex items-center gap-1 rounded-lg border border-violet-600 bg-violet-600 px-2 py-1.5 text-xs font-medium text-white">
            <Building2 className="size-3.5 text-white" />
            <select className="bg-transparent text-white outline-none" value={campus} onChange={(e) => { setCampusSel(e.target.value); setExpSel(null); }}>
              <option value="" className="text-black">All Campuses</option>
              {campusList.map((c) => <option key={c.name} value={c.name} className="text-black">{c.name}</option>)}
            </select>
          </label>
          <Bell className="size-5 text-navy" />
          <div className="flex items-center gap-2">
            <div className="grid size-10 place-items-center rounded-full bg-navy text-white">{(profile?.fullName || "A").trim()[0]?.toUpperCase()}</div>
            <div className="leading-tight">
              <b className="text-sm">{profile?.fullName || "Admin"}</b>
              <small className="block text-xs text-slate-700">{isAdmin ? "Administrator" : "Campus Staff"}</small>
            </div>
          </div>
        </div>
      </header>

      {viewingOthers && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <Lock className="size-4 shrink-0" />
          <span>
            You are viewing {campus ? <b>{campus}</b> : <b>all campuses</b>}. You can only view the data of other campuses.
            Only <b>{myCampus}</b> can be changed.
          </span>
        </div>
      )}

      {errors.length > 0 && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          Some data could not be loaded: {errors.join(" | ")}
        </div>
      )}

      {/* The six main boxes (3 rows x 2) on the left, Quick Actions and Recent Activity on the right */}
      <section className="grid grid-cols-[1fr_1fr_0.75fr] gap-3">
        {/* Row 1, left: Fee Collection of the three campuses */}
        <div className={clickCard + " col-start-1 row-start-1 flex h-full flex-col"}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-semibold text-navy"><Wallet className="size-4 text-brand" /> Fee Collection</h3>
            {rangeSelect(colRange, setColRange)}
          </div>
          <Link href={ROUTES.fees} className="flex flex-1 flex-col justify-center">
            <div className="text-3xl font-bold text-navy">{loading ? "-" : money(totalCollected)}</div>
            <p className="mb-3 text-[0.65rem] text-slate-700">Fees collected {rangeText(colRange)} - {campus ? campusShort(campus) : "all campuses"}</p>
            <div className="flex flex-col gap-2.5">
              {campusStats.map((c) => (
                <div key={c.name} className="text-xs">
                  <div className="mb-0.5 flex items-center justify-between gap-2 text-navy">
                    <span className="flex items-center gap-1.5 font-medium">
                      <i className="inline-block size-2.5 rounded-full" style={{ background: campusColor(c.name) }} />
                      {c.name}
                    </span>
                    <span className="flex items-center gap-2">
                      <b>{loading ? "-" : money(c.collected)}</b>
                      <span
                        className="rounded-full px-1.5 py-0.5 text-[0.62rem] font-medium"
                        style={{ background: campusColor(c.name) + "22", color: campusColor(c.name) }}
                        title="Fees collected this month / monthly fee of the active students of the campus"
                      >
                        {loading ? "-" : c.pct.toFixed(0) + "%"}
                      </span>
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                                       <div className="h-full rounded-full" style={{ width: Math.min(100, c.pct) + "%", background: campusColor(c.name) }} />
                  </div>
                  <div className="mt-0.5 text-[0.6rem] text-slate-600">{c.students.toLocaleString()} active students</div>
                </div>
              ))}
            </div>
                        <p className="mt-2 text-[0.6rem] text-slate-600">
              % = fees collected {rangeText(colRange)} / monthly fee of the active students of the campus{colRange === "all" ? " (for all the months so far)" : ""}.
            </p>
          </Link>
        </div>

        {/* Row 1, middle: Expenses of the three campuses */}
        <div className={clickCard + " col-start-2 row-start-1 flex h-full flex-col"}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-semibold text-navy"><Receipt className="size-4 text-brand" /> Expenses</h3>
            {rangeSelect(expRange, setExpRange)}
          </div>
          <Link href={ROUTES.expenses} className="flex flex-1 flex-col justify-center">
            <div className="text-3xl font-bold text-navy">{loading ? "-" : money(totalExpenses)}</div>
            <p className="mb-3 text-[0.65rem] text-slate-700">Expenses {rangeText(expRange)} - {campus ? campusShort(campus) : "all campuses"} (from the Ledger)</p>
            <div className="flex flex-col gap-2.5">
              {expenseStats.map((c) => (
                <div key={c.name} className="text-xs">
                  <div className="mb-0.5 flex items-center justify-between text-navy">
                    <span className="flex items-center gap-1.5 font-medium">
                      <i className="inline-block size-2.5 rounded-full" style={{ background: campusColor(c.name) }} />
                      {c.name}
                    </span>
                    <b>{loading ? "-" : money(c.amount)}</b>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full" style={{ width: (c.amount / maxExpense) * 100 + "%", background: campusColor(c.name) }} />
                  </div>
                </div>
              ))}
            </div>
          </Link>
        </div>

        {/* Right column (3 rows tall): Quick Actions + Recent Activity. Recent Activity scrolls inside its own box. */}
        <div className="relative col-start-3 row-span-4 row-start-1">
          <div className="absolute inset-0 flex flex-col gap-3">
            <div className={card + " shrink-0"}>
              <h3 className="mb-2 flex items-center gap-2 text-base font-semibold text-navy"><Zap className="size-4" /> Quick Actions</h3>
              <div className="flex flex-col gap-2">
                {/* 1) Collect Fee: the main action, bigger and bold so it stands out */}
                <Link href="/fee-management/collect" className="flex items-center gap-3 rounded-lg border-2 border-brand bg-blue-100 p-4 text-left shadow-sm transition hover:shadow-md">
                  <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-brand text-white"><FileText className="size-6" /></span>
                  <div>
                    <b className="block text-base font-bold text-navy">Collect Fee</b>
                    <small className="block text-[0.7rem] font-medium leading-tight text-slate-800">Record and manage fee payments.</small>
                  </div>
                </Link>
                {/* 2) Student Fee Months */}
                <Link href={ROUTES.feeMonths} className="flex items-center gap-3 rounded-lg bg-violet-50 p-3 text-left">
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-violet-600 text-white"><Wallet className="size-5" /></span>
                  <div>
                    <b className="block text-xs text-navy">Student Fee Months</b>
                    <small className="block text-[0.65rem] leading-tight text-slate-700">See the paid and unpaid months of a student.</small>
                  </div>
                </Link>
                {/* 3) View Attendance */}
                <Link href="/attendance" className="flex items-center gap-3 rounded-lg bg-emerald-50 p-3 text-left">
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-emerald-600 text-white"><Eye className="size-5" /></span>
                  <div>
                    <b className="block text-xs text-navy">View Attendance</b>
                    <small className="block text-[0.65rem] leading-tight text-slate-700">Check student &amp; teacher attendance.</small>
                  </div>
                </Link>
              </div>
            </div>

            <div className={card + " flex min-h-0 flex-1 flex-col"}>
              <h3 className="shrink-0 text-base font-semibold text-navy">Recent Activity</h3>
              <p className="mb-2 shrink-0 text-[0.65rem] text-slate-700">{isToday ? "Today" : dayShort}</p>
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
                {!loading && recent.length === 0 && <p className="py-4 text-center text-xs text-slate-700">No activity on this date.</p>}
                {recent.map((a, i) => (
                  <div key={i} className="flex items-start justify-between gap-2 border-b border-slate-100 py-2 text-xs last:border-0">
                    <div className="min-w-0">
                      <b className="text-navy">{a.title}</b>
                      <div className="text-[0.65rem] text-slate-700">{a.name}</div>
                      {/* the admin sees at which campus each activity happened */}
                      {isAdmin && a.campus && (
                        <span
                          className="mt-1 inline-block rounded-full px-2 py-0.5 text-[0.6rem] font-medium"
                          style={{ background: campusColor(a.campus) + "22", color: campusColor(a.campus) }}
                        >
                          {campusShort(a.campus)}
                        </span>
                      )}
                    </div>
                    <div className="text-right">
                      <div className="whitespace-pre-line text-[0.6rem] text-slate-700">{fmtWhen(a)}</div>
                      <span className={"mt-1 inline-block rounded-full px-2 py-0.5 text-[0.6rem] " + a.tagColor}>{a.tag}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Row 2, left: Fee chart, day by day, one bar for each campus */}
        <div className={clickCard + " col-start-1 row-start-2 flex h-full flex-col"}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-semibold text-navy"><Zap className="size-4 text-brand" /> Fee Collection - Day by Day</h3>
            <select className={field} value={chartDays} onChange={(e) => { setChartDays(e.target.value); setExpSel(null); }} aria-label="Select days">
              <option value="10">Last 10 Days</option>
              <option value="15">Last 15 Days</option>
              <option value="30">Last 30 Days</option>
            </select>
          </div>
          <Link href={ROUTES.fees} className="block flex-1">
            <BarChart data={feeChart} names={campusNames} loading={loading} />
          </Link>
        </div>

        {/* Row 2, middle: Expenses chart. Click a bar to see which expenses it is made of. */}
        <div className={card + " col-start-2 row-start-2 flex h-full flex-col"}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-semibold text-navy"><Receipt className="size-4 text-brand" /> Expenses - Day by Day</h3>
            <span className="text-[0.65rem] text-slate-700">Click a bar to see the expenses</span>
          </div>
          <BarChart
            data={expChart}
            names={campusNames}
            loading={loading}
            selected={expSel}
            onBarClick={(key, idx) => setExpSel(expSel && expSel.key === key && expSel.idx === idx ? null : { key, idx })}
          />
          {expDetail && (
            <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <b className="text-navy">
                  {expDetail.campus} - {new Date(expDetail.key + "T12:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                </b>
                <span className="flex items-center gap-2">
                  <b className="text-navy">{money(expDetail.total)}</b>
                  <button type="button" onClick={() => setExpSel(null)} className="text-slate-600 hover:text-red-500" aria-label="Close"><X className="size-3.5" /></button>
                </span>
              </div>
              {expDetail.rows.length === 0 ? (
                <p className="py-1 text-xs text-slate-700">No expense on this day.</p>
              ) : (
                <div className="max-h-40 overflow-y-auto">
                  {expDetail.rows.map((e, i) => (
                    <div key={e.id ?? i} className="flex items-start justify-between gap-3 border-b border-slate-200 py-1.5 text-xs last:border-0">
                      <span className="min-w-0 text-slate-800">
                        <b className="text-navy">{String(e.category ?? "").trim() || "Expense"}</b>
                        {String(e.description ?? "").trim() && <span className="block text-[0.68rem] text-slate-700">{String(e.description)}</span>}
                      </span>
                      <b className="shrink-0 text-navy">{money(num(e.amount))}</b>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Row 3, wide (right above Classes and Teachers): the fees of one month, by the month they were received in */}
        <div className={card + " col-span-2 col-start-1 row-start-3"}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-semibold text-navy"><Calendar className="size-4 text-brand" /> Fees Received by Month</h3>
            <div className="flex flex-wrap items-center gap-2 text-xs text-navy">
              <span>Fee of</span>
              <select className={field} value={feeSel} onChange={(e) => setFeeSelState(e.target.value)} aria-label="Fee of the month">
                {monthList.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
              </select>
              <span>received in</span>
              <select className={field} value={rcvSel} onChange={(e) => setRcvSelState(e.target.value)} aria-label="Received in the month">
                {monthList.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
              </select>
              <div className="flex overflow-hidden rounded-lg border border-slate-300 text-[0.7rem]">
                {([["count", "No. of fees"], ["amount", "Amount"]] as const).map(([v, t]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setLateMetric(v)}
                    className={"px-2.5 py-1.5 " + (lateMetric === v ? "bg-brand text-white" : "bg-white text-navy hover:bg-blue-50")}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-[15rem_1fr] gap-4">
            <div className="flex flex-col justify-center rounded-xl bg-blue-50 p-3">
              <p className="text-xs font-medium text-navy">
                {monthName(feeSel)} fees received in {monthName(rcvSel)}
              </p>
              <p className="mb-2 text-[0.65rem] text-slate-700">{campus ? campusShort(campus) : "All campuses"}</p>
              <div>
                <b className="text-3xl text-navy">{loading ? "-" : lateCount.toLocaleString()}</b>
                <span className="ml-1 text-xs text-slate-700">fees</span>
              </div>
              <b className="text-lg text-navy">{loading ? "-" : money(lateAmount)}</b>
              {shownCampuses.length > 1 && (
                <div className="mt-2 flex flex-col gap-1 text-[0.68rem] text-navy">
                  {lateSel.map((c) => (
                    <span key={c.name} className="flex items-center gap-1.5">
                      <i className="inline-block size-2 shrink-0 rounded-full" style={{ background: campusColor(c.name) }} />
                      {c.name}: <b>{loading ? "-" : c.count.toLocaleString()}</b> ({loading ? "-" : money(c.amount)})
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="min-w-0">
              <BarChart
                data={lateChart}
                names={campusNames}
                loading={loading}
                unit={lateMetric === "count" ? "count" : "money"}
                highlightKey={rcvSel}
                onBarClick={(key) => setRcvSelState(key)}
              />
              <p className="mt-2 text-center text-[0.62rem] text-slate-600">
                The bars show in which month the fees of {monthName(feeSel)} were received. Click a bar to choose that month.
              </p>
            </div>
          </div>
        </div>

        {/* Row 4, left: Classes - the active students of the school and of every campus */}
        <div className={card + " col-start-1 row-start-4 flex h-full flex-col"}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-semibold text-navy"><Users className="size-4 text-brand" /> Classes &amp; Students</h3>
            <Link href={ROUTES.classes} className="text-[0.7rem] font-medium text-brand hover:underline">Open Classes</Link>
          </div>
          {/* click: all the active students (of the campus chosen at the top) */}
          <button
            type="button"
            onClick={() => openList(campus ? campusShort(campus) : "All Campuses", campus ? ck(campus) : "")}
            className="w-full rounded-xl bg-blue-50 p-3 text-center transition hover:bg-blue-100"
          >
            <span className="block text-xs font-semibold text-navy">Active Students {campus ? "- " + campusShort(campus) : "(whole school)"}</span>
            <span className="block text-3xl font-bold text-navy">{show(totalActive)}</span>
            <span className="block text-[0.65rem] text-slate-700">
              {show(totalClasses)} classes | {show(totalSections)} sections | click to see the list
            </span>
          </button>
          {!campus && (
          <div className="mt-2 grid grid-cols-3 gap-2">
            {shownCampuses.map((c) => (
              <button
                key={c.name}
                type="button"
                onClick={() => openList(campusShort(c.name), ck(c.name))}
                className="rounded-lg border p-2 text-center transition hover:shadow-md"
                style={{ borderColor: campusColor(c.name) + "66", background: campusColor(c.name) + "12" }}
              >
                <span className="block text-[0.68rem] font-medium text-navy">{campusShort(c.name)}</span>
                <span className="block text-xl font-bold" style={{ color: campusColor(c.name) }}>{show(activeOf(c.name).length)}</span>
                <span className="block text-[0.58rem] text-slate-600">students</span>
              </button>
            ))}
          </div>
          )}
        </div>

        {/* Row 4, middle: Teachers */}
        <div className={card + " col-start-2 row-start-4 flex h-full flex-col"}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-semibold text-navy"><User className="size-4 text-brand" /> Teachers</h3>
            <Link href={ROUTES.teacherAttendance} className="text-[0.7rem] font-medium text-brand hover:underline">Attendance</Link>
          </div>
          <div className="rounded-xl bg-violet-50 p-3 text-center">
            <span className="block text-xs font-semibold text-navy">Total Teachers {campus ? "- " + campusShort(campus) : ""}</span>
            <span className="block text-3xl font-bold text-navy">{show(activeTeachers.filter(inCampus).length)}</span>
            <span className="block text-[0.65rem] text-slate-700">
              {isToday ? "Present today" : "Present on " + dayShort}: <b>{show(teachersPresent)}</b>
            </span>
          </div>
          {!campus && (
          <div className="mt-2 grid grid-cols-3 gap-2">
            {shownCampuses.map((c) => (
              <div key={c.name} className="rounded-lg border p-2 text-center" style={{ borderColor: campusColor(c.name) + "66", background: campusColor(c.name) + "12" }}>
                <span className="block text-[0.68rem] font-medium text-navy">{campusShort(c.name)}</span>
                <span className="block text-xl font-bold" style={{ color: campusColor(c.name) }}>{show(teachersOf(c.name).length)}</span>
                <span className="block text-[0.58rem] text-slate-600">teachers</span>
              </div>
            ))}
          </div>
          )}
        </div>

        {/* More details: the attendance of the students and the teachers */}
        <div className="col-span-3 col-start-1 row-start-5 grid grid-cols-2 gap-3">
          <AttendanceCard title="Student Attendance" icon={<Calendar className="size-4 text-brand" />} rows={studentAtt} today={todayIso} day={day} loading={loading} href={ROUTES.studentAttendance} />
          <AttendanceCard title="Teacher Attendance" icon={<User className="size-4 text-brand" />} rows={teacherAtt} today={todayIso} day={day} loading={loading} href={ROUTES.teacherAttendance} />
        </div>

        {/* More details: Class-wise Fee Collection */}
        <div className={card + " col-span-3 col-start-1 row-start-6"}>
          <div className="mb-2 flex items-center">
            <h3 className="mr-auto text-base font-semibold text-navy">Class-wise Fee Collection</h3>
            <select className={field} value={period} onChange={(e) => setPeriod(e.target.value)}>
              {PERIODS.map((p) => <option key={p.v} value={p.v}>{p.t}</option>)}
            </select>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="bg-blue-50">
              <tr>{["Class", "Total Fee", "Collected", "Pending", "%"].map((h) => <th key={h} className="p-2 font-semibold text-navy">{h}</th>)}</tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={5} className="p-3 text-center text-slate-700">Loading...</td></tr>}
              {!loading && classFees.length === 0 && <tr><td colSpan={5} className="p-3 text-center text-slate-700">{period === "day" ? "No fees were collected on this date." : "No fee records in this period."}</td></tr>}
              {classFees.map(([cls, v]) => {
                const p = pctOf(v.paid, v.total);
                return (
                  <tr key={cls} className="border-b border-slate-100">
                    <td className="p-2">{cls}</td>
                    <td className="p-2">{money(v.total)}</td>
                    <td className="p-2">{money(v.paid)}</td>
                    <td className="p-2">{money(v.pending)}</td>
                    <td className="p-2">
                      <span className={"rounded-full px-2.5 py-0.5 " + (p >= 80 ? "bg-emerald-100 text-emerald-700" : p >= 50 ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-600")}>{p.toFixed(0)}%</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* The list of students (on the screen only, nothing is printed) */}
      {studentList && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setStudentList(null)}>
          <div className="flex max-h-[88vh] w-full max-w-5xl flex-col rounded-xl bg-white shadow-lg" onClick={(e) => e.stopPropagation()}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
              <div>
                <h3 className="text-lg font-bold text-navy">Active Students - {studentList.title}</h3>
                <p className="text-xs text-slate-700">{listRows.length.toLocaleString()} students</p>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-xs">
                  <Search className="size-4 text-brand" />
                  <input
                    className="w-56 bg-transparent outline-none"
                    placeholder="Search name, father or reg no..."
                    value={listSearch}
                    onChange={(e) => {
                      setListSearch(e.target.value);
                      setListLimit(100);
                    }}
                  />
                </div>
                <button type="button" onClick={() => setStudentList(null)} className="rounded-lg border border-slate-300 p-1.5 text-navy hover:bg-slate-50" aria-label="Close">
                  <X className="size-4" />
                </button>
              </div>
            </div>
            <div className="overflow-auto p-4">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-blue-50">
                  <tr>
                    {["#", "Student", "Father Name", "Phone", "Class", "Fee", "Discount"].map((h) => (
                      <th key={h} className="whitespace-nowrap px-2 py-2 font-semibold text-navy">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {listRows.slice(0, listLimit).map((s, i) => {
                    const fi = feeInfo(s);
                    return (
                      <tr key={String(s.id ?? i)} className="border-b border-slate-100">
                        <td className="px-2 py-1.5 text-slate-600">{i + 1}</td>
                        <td className="whitespace-nowrap px-2 py-1.5 font-medium text-navy">{String(s.name ?? "-")}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">{fatherOf(s) || "-"}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">{phoneOf(s) || "-"}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">{[normGrade(s.grade), s.section].filter(Boolean).join(" - ") || "-"}</td>
                        <td className={"whitespace-nowrap px-2 py-1.5 " + (s.is_free ? "font-medium text-violet-700" : "")}>{fi.fee}</td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-amber-700">{fi.discount}</td>
                      </tr>
                    );
                  })}
                  {listRows.length === 0 && <tr><td colSpan={7} className="p-4 text-center text-slate-700">No students found.</td></tr>}
                </tbody>
              </table>
              {listRows.length > listLimit && (
                <div className="mt-3 text-center">
                  <button type="button" onClick={() => setListLimit(listLimit + 200)} className="rounded-lg border border-brand px-4 py-1.5 text-xs font-medium text-brand hover:bg-blue-50">
                    Show more ({(listRows.length - listLimit).toLocaleString()} left)
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}