"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useState, useEffect } from "react";
import * as XLSX from "xlsx";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, Search,
  Building2, Calendar, Download, Printer,CheckCircle2, GraduationCap,User, Users,BarChart3, 
  Eye,Pencil, MoreHorizontal,ChevronRight, ChevronLeft,  ChevronDown, ArrowLeft,
  Info, XCircle, Clock, UserRound, X
  } from "lucide-react";
import { campuses } from "@/components/campusData";
import { supabase } from "@/components/supabaseClient";
import { useProfile } from "@/components/profileContext";

const card = "rounded-xl bg-white p-3 shadow-sm";
const field = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none";
const campusList = campuses.filter((c) => c.name !== "All Campuses");
const STATUSES = ["Present", "Absent", "Late", "Leave"];
const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function sameText(a: unknown, b: unknown) {
  return String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
}
function pad2(n: number) {
  return String(n).padStart(2, "0");
}
function isoDate(d: Date) {
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}
function className(g: unknown) {
  const v = String(g ?? "").trim();
  if (!v) return "-";
  return /^\d+$/.test(v) ? "Class " + v : v;
}
function fmtDate(iso: string) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}
function statusClass(s: string) {
  const v = String(s || "").toLowerCase();
  if (v === "present") return "bg-emerald-100 text-emerald-700";
  if (v === "absent") return "bg-red-100 text-red-600";
  if (v === "late") return "bg-amber-100 text-amber-700";
  return "bg-sky-100 text-sky-700";
}
function cval(row: any, keys: string[]) {
  for (const k of keys) if (row?.[k] !== undefined && row[k] !== null && String(row[k]).trim() !== "") return String(row[k]).trim();
  return "";
}
const gKey = (v: unknown) => String(v ?? "").trim().replace(/^(grade|class)\s*/i, "").toLowerCase();
const gLabel = (k: string, raw?: string) =>
  /^\d+$/.test(k) ? "Grade " + k : (raw ?? "").replace(/^(grade|class)\s*/i, "").trim() || (k ? k.charAt(0).toUpperCase() + k.slice(1) : "-");

const isRowLocked = (r: any, nowMs: number) => !r.saved_at || nowMs - new Date(r.saved_at).getTime() > 60 * 60 * 1000;
function normGender(g: unknown) {
  const v = String(g ?? "").trim().toLowerCase();
  if (["male", "m"].includes(v)) return "Male";
  if (["female", "f"].includes(v)) return "Female";
  return "";
}
const isActiveStudent = (s: any) =>
  String(s?.status ?? "").trim().toLowerCase() === "active";
function initials(name: unknown) {
  const parts = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts[0][0] + (parts[1]?.[0] || "")).toUpperCase();
}

// scopeCampus: a campus user only receives the attendance of their own campus ("" = every campus, admin only)
async function loadAttendance(fromDate: string, toDate: string, scopeCampus: string) {
  // if no date is chosen, the last 60 days are loaded
  let fromIso = fromDate;
  if (!fromIso && !toDate) {
    const from = new Date();
    from.setDate(from.getDate() - 60);
    fromIso = isoDate(from);
  }
  const all: any[] = [];
  for (let i = 0; i < 30; i++) {
    let query = supabase.from("attendance").select("*");
    if (fromIso) query = query.gte("date", fromIso);
    if (toDate) query = query.lte("date", toDate);
    if (scopeCampus) query = query.ilike("campus", scopeCampus);
    const { data, error } = await query
  .order("date", { ascending: false })
  .order("id", { ascending: true })
  .range(i * 1000, i * 1000 + 999);
    if (error) {
      console.log(error);
      break;
    }
    all.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  const unique = Array.from(new Map(all.map((r) => [String(r.id), r])).values());
return scopeCampus ? unique.filter((r) => sameText(r.campus, scopeCampus)) : unique;
}
// the database sends at most 1000 rows at a time, so the students are read page by page
async function readAllStudents() {
  const all: any[] = [];
  for (let p = 0; p < 40; p++) {
    const { data, error } = await supabase.from("students").select("*").order("id").range(p * 1000, p * 1000 + 999);
    if (error) return { data: all, error };
    all.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return { data: all, error: null };
}

export default function Attendance() {
  const router = useRouter();

  // who is logged in: the admin sees every campus, a campus user sees only their own campus
   const { profile, isAdmin, campus: myCampus, ownsCampus } = useProfile();
  // the administrator, and any user whose campus is "All Campuses", is not tied to one campus
  const seeAll = isAdmin || !myCampus;

  const [rows, setRows] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [teachers, setTeachers] = useState<any[]>([]);
  const [classRows, setClassRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState<Date | null>(null);
  const [tab, setTab] = useState<"student" | "teacher">("student");

  const [campusSel, setCampusSel] = useState<string | null>(null);
  const campus = campusSel ?? myCampus; // starts with the user's own campus, any campus can be viewed later
  function setCampus(v: string) {
    setCampusSel(v);
  }

  const [cls, setCls] = useState("");
  const [section, setSection] = useState("");
  const [gender, setGender] = useState("");

  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [showRange, setShowRange] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [perPageInput, setPerPageInput] = useState("10");
  const perPage = Math.max(1, Math.min(1000, parseInt(perPageInput, 10) || 10));
  const [editingId, setEditingId] = useState<string | null>(null);
    const [viewRow, setViewRow] = useState<any | null>(null);
    const [printing, setPrinting] = useState(false);

  useEffect(() => {
    setNow(new Date());
    if (new URLSearchParams(window.location.search).get("tab") === "teacher") {
      router.replace("/attendance/teachers");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // wait until we know who is logged in
    if (!profile) return;
       async function load() {
            const [s, t2, c] = await Promise.all([
        readAllStudents(),
        supabase.from("teachers").select("*"),
        supabase.from("classes").select("*"),
      ]);
      if (c.error) console.log(c.error);
      if (s.error) console.log(s.error);
      if (t2.error) console.log(t2.error);
      setClassRows((c.data || []) as any[]);
      setStudents((s.data || []) as any[]);
      setTeachers((t2.data || []) as any[]);
    }
    load();
  }, [profile, myCampus]);

  useEffect(() => {
    if (!profile) return;
    async function loadRows() {
      setLoading(true);
      setRows(await loadAttendance(fromDate, toDate, ""));
      setLoading(false);
    }
    loadRows();
  }, [fromDate, toDate, profile, myCampus]);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  async function changeStatus(id: string, status: string) {
        const row = rows.find((r) => r.id === id);
    if (row && !ownsCampus(row.campus)) {
      setEditingId(null);
      return alert("You can only edit attendance of your own campus.");
    }
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
    setEditingId(null);
    const { error } = await supabase.from("attendance").update({ status }).eq("id", id);
    if (error) console.log(error);
  }

  function exportCsv(list: any[]) {
    const header = ["Sr", "Registration No", "Name", "Class", "Section", "Campus", "Date", "Status"];
  const data = list.map((r, i) => [
    i + 1,
    regOfRow(r),
    r.person_name || "-",
      className(r.grade),
      r.section || "-",
      r.campus || "-",
      fmtDate(String(r.date || "")),
      r.status || "-",
    ]);
    const sheetRows = [header, ...data];
    const ws = XLSX.utils.aoa_to_sheet(sheetRows);
    // every column is as wide as its longest text
    ws["!cols"] = header.map((_, c) => ({ wch: Math.max(...sheetRows.map((row) => String(row[c] ?? "").length)) + 3 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, isStudents ? "Student Attendance" : "Teacher Attendance");
    XLSX.writeFile(wb, "attendance-" + tab + "s-" + (fromDate || today) + (toDate && toDate !== fromDate ? "-to-" + toDate : "") + ".xlsx");
  }

  const isStudents = tab === "student";
  const today = now ? isoDate(now) : "";
  const inCampus = (r: any) => !campus || sameText(r.campus, campus);
  // Sirf active students (Students page ke Active card jaisa)
const activeStudents = students.filter(isActiveStudent);
const activeIds = new Set(activeStudents.map((s) => String(s.id)));
const studentsReady = students.length > 0;
    // Registration number from the real students table
  const REG_KEYS = ["registration_no", "reg_no", "registration_number", "admission_no", "admission_number", "reg_number"];
  const detailKey = (name: unknown, c: unknown, grade: unknown, sec: unknown) =>
    [name, c, gKey(grade), sec].map((v) => String(v ?? "").trim().toLowerCase()).join("|");
  const regById = new Map<string, string>();
  const regByDetails = new Map<string, Set<string>>();
  students.forEach((s) => {
    const reg = cval(s, REG_KEYS);
    if (!reg) return;
    regById.set(String(s.id), reg);
    const k = detailKey(cval(s, ["name", "full_name", "student_name"]), s.campus, s.grade, s.section);
    regByDetails.set(k, (regByDetails.get(k) || new Set<string>()).add(reg));
  });
  const regOfRow = (r: any) => {
    if (r.student_id && regById.has(String(r.student_id))) return regById.get(String(r.student_id)) as string;
    const set = regByDetails.get(detailKey(r.person_name, r.campus, r.grade, r.section));
    return set && set.size === 1 ? Array.from(set)[0] : "-";
  };

  // ---------- Scope: records for current tab + filters ----------
  // The gender of a student comes from the students table (name + roll number + campus)
  const genderMap = new Map<string, string>();
  students.forEach((s) => {
    const k =
      String(s.name ?? "").trim().toLowerCase() + "|" +
      String(s.roll_number ?? s.roll_no ?? "").trim().toLowerCase() + "|" +
      String(s.campus ?? "").trim().toLowerCase();
    genderMap.set(k, normGender(s.gender));
  });
  const genderOfRow = (r: any) =>
    genderMap.get(
      String(r.person_name ?? "").trim().toLowerCase() + "|" +
      String(r.roll_no ?? "").trim().toLowerCase() + "|" +
      String(r.campus ?? "").trim().toLowerCase()
    ) || "";

const typeRows = rows.filter(
  (r) =>
    String(r.person_type || "student") === tab &&
    inCampus(r) &&
    (!isStudents || activeIds.has(String(r.student_id))) &&
    (!isStudents || !gender || genderOfRow(r) === gender)
);
  const classOptions = Array.from(new Set(typeRows.map((r) => String(r.grade ?? "").trim()).filter(Boolean))).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  );
  const sectionOptions = Array.from(new Set(typeRows.map((r) => String(r.section ?? "").trim()).filter(Boolean))).sort();
  const scoped = typeRows.filter((r) => !isStudents || ((!cls || sameText(r.grade, cls)) && (!section || sameText(r.section, section))));

  // ---------- Top cards ----------
  const peopleList = isStudents ? activeStudents : teachers;
  const uniqueKeys = new Set(scoped.map((r) => String(r.roll_no || r.person_name))).size;
  const hasFilter = isStudents && (cls || section || gender);
  const total = hasFilter ? uniqueKeys : peopleList.filter(inCampus).length || uniqueKeys;

  // If only one day is chosen the cards show that day, otherwise today
  const cardDate = fromDate && (!toDate || fromDate === toDate) ? fromDate : today;
  const todayRows = scoped.filter((r) => r.date === cardDate);
  const countOf = (s: string) =>
  new Set(
    todayRows
      .filter((r) => sameText(r.status, s))
      .map((r) => (isStudents ? String(r.student_id) : String(r.roll_no || r.person_name)))
  ).size;
  const presentToday = countOf("Present");
  const absentToday = countOf("Absent");
  const lateToday = countOf("Late");
  const pctOf = (n: number) => (total ? (n / total) * 100 : 0);
  const show = (text: string) => (loading ? "-" : text);
  const noun = isStudents ? "Students" : "Teachers";

  const topStats = [
    { title: "Total " + noun, value: total, note: isStudents ? "Across all classes" : "Across all campuses", icon: Users, box: "bg-sky-50 border-sky-100", circle: "bg-sky-100 text-blue-600", text: "text-navy" },
    { title: "Present Today", value: presentToday, note: pctOf(presentToday).toFixed(1) + "% of total", icon: CheckCircle2, box: "bg-emerald-50 border-emerald-100", circle: "bg-emerald-500 text-white", text: "text-emerald-700" },
    { title: "Absent Today", value: absentToday, note: pctOf(absentToday).toFixed(1) + "% of total", icon: XCircle, box: "bg-red-50 border-red-100", circle: "bg-red-500 text-white", text: "text-red-600" },
    { title: "Late Today", value: lateToday, note: pctOf(lateToday).toFixed(1) + "% of total", icon: Clock, box: "bg-amber-50 border-amber-100", circle: "bg-amber-500 text-white", text: "text-amber-700" },
  ];

  // ---------- Weekly trend (Mon - Sat, % of marked records) ----------
  const trend = DAY_LABELS.map((label, i) => {
    if (!now) return { label, present: 0, absent: 0 };
    const dow = (now.getDay() + 6) % 7;
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow + i);
    const iso = isoDate(d);
    const rs = scoped.filter((r) => r.date === iso);
    const n = rs.length;
    const att = rs.filter((r) => sameText(r.status, "Present") || sameText(r.status, "Late")).length;
    const abs = rs.filter((r) => sameText(r.status, "Absent")).length;
    return { label, present: n ? (att / n) * 100 : 0, absent: n ? (abs / n) * 100 : 0 };
  });
  const axis = [0, 25, 50, 75, 100];

  // ---------- Attendance by class (students) / by campus (teachers), last 30 days ----------
  const cutoff = now ? isoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29)) : "";
  const stat = new Map<string, { n: number; att: number }>();
  scoped
    .filter((r) => String(r.date || "") >= cutoff)
    .forEach((r) => {
      const k = isStudents ? gKey(r.grade) : String(r.campus || "-");
      const cur = stat.get(k) || { n: 0, att: 0 };
      cur.n += 1;
      if (sameText(r.status, "Present") || sameText(r.status, "Late")) cur.att += 1;
      stat.set(k, cur);
    });

  let groupRows: { name: string; percent: number; n: number }[];
  if (isStudents && classRows.length > 0) {
    // show every class of the classes table, whether attendance was marked or not
    const names = new Map<string, string>();
    classRows
      .filter((c) => !campus || !c.campus || sameText(c.campus, campus))
      .forEach((c) => {
        const raw = cval(c, ["grade", "class_name", "class", "name", "title"]);
        const k = gKey(raw);
        if (k && !names.has(k)) names.set(k, gLabel(k, raw));
      });
    groupRows = Array.from(names.entries()).map(([k, name]) => {
      const v = stat.get(k);
      return { name, n: v?.n || 0, percent: v && v.n ? (v.att / v.n) * 100 : 0 };
    });
  } else {
    groupRows = Array.from(stat.entries()).map(([k, v]) => ({
      name: isStudents ? gLabel(k) : k,
      n: v.n,
      percent: v.n ? (v.att / v.n) * 100 : 0,
    }));
  }
  groupRows.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  // ---------- Records table ----------
  const q = search.trim().toLowerCase();
  const filtered = scoped
    .filter((r) => {
      const d = String(r.date || "");
      return (!fromDate || d >= fromDate) && (!toDate || d <= toDate);
    })
    .filter((r) => !q || [r.person_name, isStudents ? regOfRow(r) : r.roll_no, className(r.grade), r.section].some((v) => String(v ?? "").toLowerCase().includes(q)))
    .sort((a, b) => {
      const da = String(a.date || "");
      const db = String(b.date || "");
      if (da !== db) return da < db ? 1 : -1;
      return String(a.roll_no || "").localeCompare(String(b.roll_no || ""), undefined, { numeric: true });
    });
  const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * perPage;
  const pageRows = filtered.slice(startIdx, startIdx + perPage);
  // Print par sab filtered records chhapte hain, warna sirf us page ke
const rowsShown = printing ? filtered : pageRows;
const rowStart = printing ? 0 : startIdx;
function printRecords() {
  setPrinting(true);
  setTimeout(() => {
    window.print();
    setPrinting(false);
  }, 150);
}
  const pageNumbers: number[] = [];
  const firstPage = Math.max(1, Math.min(safePage - 2, totalPages - 4));
  for (let p = firstPage; p <= Math.min(totalPages, firstPage + 4); p++) pageNumbers.push(p);

  const headers = isStudents
    ? ["Sr.#", "Registration No.", "Student Name", "Class", "Section", "Date", "Status", "Action"]
    : ["Sr.#", "Teacher Name", "Employee ID", "Campus", "Date", "Status", "Action"];

      const detailRows: [string, string][] = viewRow
    ? isStudents
      ? [
          ["Student Name", viewRow.person_name || "-"],
          ["Registration No", regOfRow(viewRow)],
          ["Gender", genderOfRow(viewRow) || "-"],
          ["Class", className(viewRow.grade)],
          ["Section", viewRow.section || "-"],
          ["Campus", viewRow.campus || "-"],
          ["Date", fmtDate(String(viewRow.date || ""))],
          ["Status", viewRow.status || "-"],
          ["Marked At", viewRow.saved_at ? new Date(viewRow.saved_at).toLocaleString("en-GB") : "-"],
        ]
      : [
          ["Teacher Name", viewRow.person_name || "-"],
          ["Employee ID", String(viewRow.roll_no || "-")],
          ["Campus", viewRow.campus || "-"],
          ["Date", fmtDate(String(viewRow.date || ""))],
          ["Status", viewRow.status || "-"],
          ["Marked At", viewRow.saved_at ? new Date(viewRow.saved_at).toLocaleString("en-GB") : "-"],
        ]
    : [];
  return (
    <main className="flex flex-col gap-3 p-3">


           {/* Title row */}
      <section className="flex items-start justify-between gap-3">
        <div className="leading-tight">
          
          <h1 className="text-3xl font-bold text-navy">{isStudents ? "Students" : "Teachers"} Attendance</h1>
          <p className="text-base text-brand">Manage daily attendance for your {isStudents ? "students" : "teachers"}.</p>
        </div>
        <div className="flex flex-col items-end gap-2.5 print:hidden">
          <div className="flex items-center gap-4 text-sm text-brand">
           <span className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-navy shadow-sm"><Calendar className="size-4 text-brand" />{now ? now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : ""}</span>
            
            <label className="relative flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-white shadow-sm">
              <Building2 className="size-4" />
              <select className="min-w-36 cursor-pointer appearance-none bg-transparent pr-6 text-sm font-semibold text-white outline-none" value={campus || ""} onChange={(e) => { setCampus(e.target.value); setPage(1); }}>
                <option value="" className="text-navy">All Campuses</option>
                {campusList.map((c) => <option key={c.name} value={c.name} className="text-navy">{c.name}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 size-4" />
            </label>
            <Bell className="size-6 text-navy" />
            <div className="flex items-center gap-2">
              <div className="grid size-10 place-items-center rounded-full bg-navy text-white">
                {(profile?.fullName || "A").trim()[0]?.toUpperCase()}
              </div>
              <div className="leading-tight">
                <b className="text-base text-navy">{profile?.fullName || "Admin"}</b>
                <small className="block text-sm text-muted">{seeAll ? "Administrator" : "Campus Staff"}</small>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <label className={field + " flex items-center gap-2 py-2 text-navy"}>
              <UserRound className="size-4 text-brand" />
              <select className="bg-transparent text-sm outline-none" value={gender} onChange={(e) => { setGender(e.target.value); setPage(1); }}>
                <option value="">All Genders</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
              </select>
            </label>
            <div className="relative">
              <button type="button" onClick={() => setShowRange(!showRange)} className={field + " flex items-center gap-2 py-2 text-navy"}>
                <Calendar className="size-4 text-brand" />
                <span className="text-sm">
                  {fromDate || toDate ? `${fromDate ? fmtDate(fromDate) : "Start"} - ${toDate ? fmtDate(toDate) : "Any"}` : "Select dates"}
                </span>
              </button>
              {showRange && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setShowRange(false)} />
                  <div className="absolute right-0 top-full z-20 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
                    <label className="mb-1 block text-sm font-semibold text-navy">From</label>
                    <input
                      type="date"
                      aria-label="From date"
                      className={field + " mb-3 w-full"}
                      value={fromDate}
                      max={toDate || undefined}
                      onChange={(e) => { setFromDate(e.target.value); setPage(1); }}
                    />
                    <label className="mb-1 block text-sm font-semibold text-navy">To</label>
                    <input
                      type="date"
                      aria-label="To date"
                      className={field + " w-full"}
                      value={toDate}
                      min={fromDate || undefined}
                      onChange={(e) => { setToDate(e.target.value); setPage(1); }}
                    />
                    <div className="mt-3 flex items-center justify-between">
                      <button type="button" onClick={() => { setFromDate(""); setToDate(""); setPage(1); }} className="text-sm font-semibold text-brand">Clear</button>
                      <button type="button" onClick={() => setShowRange(false)} className="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-blue-700">Done</button>
                    </div>
                  </div>
                </>
              )}
            </div>
            <button type="button" onClick={() => exportCsv(filtered)} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-brand shadow-sm">
              <Download className="size-4" /> Export
            </button>
            <Link href="/attendance/mark" className="flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700">
              <CheckCircle2 className="size-4" /> Attendance Mark
            </Link>
            
          </div>
        </div>
      </section>

      {/* Tabs */}
      <div className="flex w-fit overflow-hidden rounded-lg bg-sky-100 text-base font-semibold print:hidden">
        <button type="button" onClick={() => { setTab("student"); setPage(1); }} className={"flex items-center gap-2 px-8 py-2 " + (isStudents ? "bg-blue-600 text-white" : "text-navy")}>
          <GraduationCap className="size-4" /> Students
        </button>
        <Link href="/attendance/teachers" className="flex items-center gap-2 px-8 py-2 text-navy">
          <User className="size-4" /> Teachers
        </Link>
      </div>

      {/* Class / section filters */}
      {isStudents && (
        <div className="grid grid-cols-2 gap-3 print:hidden">
          <select className={field + " py-2 text-navy"} value={cls} onChange={(e) => { setCls(e.target.value); setPage(1); }}>
            <option value="">All Classes</option>
            {classOptions.map((c) => <option key={c} value={c}>{className(c)}</option>)}
          </select>
          <select className={field + " py-2 text-navy"} value={section} onChange={(e) => { setSection(e.target.value); setPage(1); }}>
            <option value="">All Section</option>
            {sectionOptions.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      )}

      {/* Top cards */}
      <section className="grid grid-cols-4 gap-3">
        {topStats.map((s) => (
          <div key={s.title} className="flex items-center gap-4 rounded-xl bg-white p-4 shadow-sm">
            <div className={"grid size-12 shrink-0 place-items-center rounded-full " + s.circle}>
              <s.icon className="size-6" />
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <h4 className={"text-lg font-semibold " + s.text}>{s.title}</h4>
              <div className="text-4xl font-bold text-navy">{show(s.value.toLocaleString())}</div>
              <small className={"text-sm " + s.text}>{s.note}</small>
            </div>
            
          </div>
        ))}
      </section>

      {/* Attendance records (full width) */}
      <section>
          <div id="attendance-records" className={card}>
  <style>{`
@media print {
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body * { visibility: hidden; }
  #attendance-records, #attendance-records * { visibility: visible; }
  #attendance-records { position: absolute; left: 0; top: 0; width: 100%; box-shadow: none; }
}`}</style>
            <div className="mb-2 flex items-center gap-3">
              <h3 className="mr-auto flex items-center gap-2 text-base font-semibold text-navy"><Users className="size-5 text-brand" /> Attendance Records</h3>              <div className={field + " flex w-72 items-center gap-2 print:hidden"}>
                <Search className="size-3.5 text-brand" />
                <input className="w-full bg-transparent outline-none" placeholder="Search by Name, Registration No, or Class..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
              </div>
             <button type="button" onClick={() => exportCsv(filtered)} className="flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 print:hidden">
  <Download className="size-4" /> Export
</button>
<button type="button" onClick={printRecords} className="flex items-center gap-2 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 print:hidden">
  <Printer className="size-4" /> Print
</button>
            </div>

<p className="mb-2 hidden text-xs text-muted print:block">
  {campus || "All Campuses"} &bull; {fromDate || toDate ? `${fromDate ? fmtDate(fromDate) : "Start"} - ${toDate ? fmtDate(toDate) : "Any"}` : "Recent records"}
</p>
            <table className="w-full text-left text-xs">
              <thead className="bg-blue-50">
                <tr>{headers.map((h) => <th key={h} className={"px-2 py-1.5 font-semibold text-brand" + (h === "Action" ? " print:hidden" : "")}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {loading && <tr><td colSpan={headers.length} className="p-3 text-center text-muted">Loading...</td></tr>}
                {!loading && rowsShown.length === 0 && <tr><td colSpan={headers.length} className="p-3 text-center text-muted">No attendance records found.</td></tr>}
                {rowsShown.map((r, i) => (
                  <tr key={r.id} className="border-b border-slate-100">
                    <td className="px-2 py-1 text-navy">{rowStart + i + 1}</td>
  {isStudents && <td className="px-2 py-1 text-navy">{regOfRow(r)}</td>}
  <td className="px-2 py-1 print:hidden">
    <div className="flex items-center gap-2">
                        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-blue-100 text-[0.6rem] font-semibold text-brand">{initials(r.person_name)}</span>
                        <span className="text-navy">{r.person_name || "-"}</span>
                      </div>
                    </td>
                     {!isStudents && <td className="px-2 py-1 text-navy">{r.roll_no || "-"}</td>}
                    {isStudents ? (
                      <>
                        <td className="px-2 py-1 text-navy">{className(r.grade)}</td>
                        <td className="px-2 py-1 text-navy">{r.section || "-"}</td>
                      </>
                    ) : (
                      <td className="px-2 py-1 text-navy">{r.campus || "-"}</td>
                    )}
                    <td className="px-2 py-1 text-navy">{fmtDate(String(r.date || ""))}</td>
                    <td className="px-2 py-1">
                      {editingId === r.id ? (
                        <select className={field} autoFocus value={r.status} onChange={(e) => changeStatus(r.id, e.target.value)} onBlur={() => setEditingId(null)}>
                          {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                        </select>
                      ) : (
                        <span className={"rounded-full px-3 py-0.5 font-medium " + statusClass(r.status)}>{r.status || "-"}</span>
                      )}
                    </td>
                    <td className="px-2 py-1">
                      <div className="flex items-center gap-1.5 print:hidden">
                        <button type="button" title="View" onClick={() => setViewRow(r)} className="grid size-6 place-items-center rounded-full bg-blue-50 text-brand hover:bg-blue-100"><Eye className="size-3.5" /></button>
                        <button
                          type="button"
                          title={!ownsCampus(r.campus) ? "View only (record of another campus)" : isRowLocked(r, now ? now.getTime() : Date.now()) ? "Locked" : "Edit status"}
                          disabled={!ownsCampus(r.campus) || isRowLocked(r, now ? now.getTime() : Date.now())}
                          onClick={() => setEditingId(r.id)}
                          className="grid size-6 place-items-center rounded-full bg-blue-50 text-brand hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Pencil className="size-3.5" />
                        </button>
                        <button type="button" title="More" className="grid size-6 place-items-center rounded-full bg-blue-50 text-brand hover:bg-blue-100"><MoreHorizontal className="size-3.5" /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-2 flex items-center justify-between text-xs text-muted print:hidden">
              <span className="flex items-center gap-2">
                <Info className="size-4 text-brand" />
                Showing {filtered.length === 0 ? 0 : startIdx + 1} - {Math.min(startIdx + perPage, filtered.length)} of {filtered.length} records
              </span>
              <div className="flex items-center gap-3">
                <span>Rows per page</span>
<select
      aria-label="Rows per page"
      value={perPageInput}
      onChange={(e) => { setPerPageInput(e.target.value); setPage(1); }}
      className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-navy outline-none focus:border-blue-500"
    >
      <option value="10">10</option>
      <option value="25">25</option>
      <option value="50">50</option>
      <option value="100">100</option>
    </select>
                <div className="flex items-center gap-1.5">
                  <button type="button" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)} className="grid size-7 place-items-center rounded-md border border-slate-300 bg-white text-brand disabled:opacity-40"><ChevronLeft className="size-4" /></button>
                  {pageNumbers.map((p) => (
                    <button key={p} type="button" onClick={() => setPage(p)} className={"grid size-7 place-items-center rounded-md border text-xs font-medium " + (p === safePage ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white text-navy")}>{p}</button>
                  ))}
                  <button type="button" disabled={safePage >= totalPages} onClick={() => setPage(safePage + 1)} className="grid size-7 place-items-center rounded-md border border-slate-300 bg-white text-brand disabled:opacity-40"><ChevronRight className="size-4" /></button>
                </div>
              </div>
            </div>
          </div>
      </section>
      {/* View attendance record */}
      {viewRow && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={() => setViewRow(null)}>
          <div className="w-full max-w-md rounded-xl bg-white p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center">
              <h3 className="mr-auto text-sm font-semibold text-navy">Attendance Details</h3>
              <button type="button" onClick={() => setViewRow(null)} aria-label="Close">
                <X className="size-5 text-muted" />
              </button>
            </div>
            <div className="flex flex-col text-xs">
              {detailRows.map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-4 border-b border-slate-100 py-2 last:border-0">
                  <span className="text-muted">{k}</span>
                  {k === "Status" ? (
                    <span className={"rounded-full px-3 py-0.5 font-medium " + statusClass(v)}>{v}</span>
                  ) : (
                    <b className="text-right text-navy">{v}</b>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

    </main>
  );
}