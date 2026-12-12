"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useState, useEffect, ReactNode } from "react";
import Link from "next/link";
import * as XLSX from "xlsx";
import {
  Bell, Search, Building2, Calendar, Download, CheckCircle2, XCircle, Clock, Save,
 Users, BarChart3, CalendarCheck, Eye, Pencil, MoreHorizontal, ChevronRight, ChevronLeft, Info, UserRound, ChevronDown, GraduationCap, User, Printer, X,
  } from "lucide-react";
import { campuses } from "@/components/campusData";
import { supabase } from "@/components/supabaseClient";
import { useProfile } from "@/components/profileContext";

const card = "rounded-xl bg-white p-3 shadow-sm";
const field = "rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs outline-none";
const campusList = campuses.filter((c) => c.name !== "All Campuses");
const STATUSES = ["Present", "Absent", "Late", "Leave"];
const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();
const pad2 = (n: number) => String(n).padStart(2, "0");
const isoDate = (d: Date) => d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
const isRowLocked = (r: any, nowMs: number) => !r.saved_at || nowMs - new Date(r.saved_at).getTime() > 60 * 60 * 1000;
function fmtDate(iso: string) {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "-" : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}
function statusClass(s: string) {
  const v = norm(s);
  if (v === "present") return "bg-emerald-100 text-emerald-700";
  if (v === "absent") return "bg-red-100 text-red-600";
  if (v === "late") return "bg-amber-100 text-amber-700";
  return "bg-sky-100 text-sky-700";
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
      <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-4 shadow-xl">
        <div className="mb-3 flex items-center">
          <h3 className="mr-auto text-sm font-semibold text-navy">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close">
            <X className="size-5 text-muted" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
function initials(name: unknown) {
  const p = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  return p.length ? (p[0][0] + (p[1]?.[0] || "")).toUpperCase() : "?";
}
function normGender(g: unknown) {
  const v = norm(g);
  if (["male", "m"].includes(v)) return "Male";
  if (["female", "f"].includes(v)) return "Female";
  return "";
}

async function loadTeacherAttendance(fromDate: string, toDate: string, onlyCampus: string) {
  // trend chart ke liye From wali date ke hafte ka shuru (6 din pehle tak) bhi chahiye
  let lower = "";
  if (fromDate) {
    const d = new Date(fromDate + "T00:00:00");
    d.setDate(d.getDate() - 6);
    lower = isoDate(d);
  } else if (!toDate) {
    // koi date na chuni ho to default pichle 60 din
    const d = new Date();
    d.setDate(d.getDate() - 60);
    lower = isoDate(d);
  }
  const all: any[] = [];
  for (let i = 0; i < 30; i++) {
    let query = supabase.from("attendance").select("*").in("person_type", ["teacher", "staff"]);
        if (onlyCampus) query = query.ilike("campus", onlyCampus);
    if (lower) query = query.gte("date", lower);
    if (toDate) query = query.lte("date", toDate);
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
  return all;
}

export default function TeacherAttendance() {
  const [rows, setRows] = useState<any[]>([]);
  const [teachers, setTeachers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
    // who is logged in: the admin sees every campus, a campus user sees only their own campus
  const { profile, isAdmin, campus: myCampus, ownsCampus } = useProfile();
  // the administrator, and any user whose campus is "All Campuses", is not tied to one campus
  const seeAll = isAdmin || !myCampus;
  const [campusSel, setCampusSel] = useState<string | null>(null);
  const campus = campusSel ?? myCampus; // shuru mein apna campus, baad mein koi bhi dekh sakte hain
  const [gender, setGender] = useState("");
    const [typeSel, setTypeSel] = useState("");
   const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [showRange, setShowRange] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [perPageInput, setPerPageInput] = useState("10");
  const perPage = Math.max(1, Math.min(1000, parseInt(perPageInput, 10) || 10));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [viewing, setViewing] = useState<any | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
    const [now, setNow] = useState<Date | null>(null);

useEffect(() => {
  setNow(new Date());
  const t = setInterval(() => setNow(new Date()), 30000);
  return () => clearInterval(t);
}, []);

  useEffect(() => {
    // wait until we know who is logged in
    if (!profile) return;
   Promise.all([supabase.from("teachers").select("*"), supabase.from("staff").select("*")]).then(([t, s]) => {
    if (t.error) console.log(t.error);
    if (s.error) console.log(s.error);
    setTeachers([
      ...((t.data || []) as any[]).map((x) => ({ ...x, _type: "teacher" })),
      ...((s.data || []) as any[]).map((x) => ({ ...x, _type: "staff" })),
    ]);
  });
  }, [profile, myCampus]);
  useEffect(() => {
        if (!profile) return;
    let cancelled = false;
    async function loadRows() {
      setLoading(true);
      const a = await loadTeacherAttendance(fromDate, toDate, "");
      if (!cancelled) {
        setRows(a);
        setLoading(false);
      }
    }
    loadRows();
    return () => {
      cancelled = true;
    };
    }, [fromDate, toDate, profile, myCampus]);

  // teacher details (CNIC, phone, gender) attendance rows ke saath naam se jorte hain
  const nameOf = (t: any) => t.name ?? t.full_name ?? t.teacher_name ?? "";
  const byName = new Map(teachers.map((t) => [t._type + "|" + norm(nameOf(t)) + "|" + norm(t.campus), t]));
  const enriched = rows.map((r) => {
    const type = r.person_type === "staff" ? "staff" : "teacher";
    const t = byName.get(type + "|" + norm(r.person_name) + "|" + norm(r.campus));
    return { ...r, type, designation: t?.designation || "", cnic: t?.cnic || "-", phone: t?.phone || "-", gender: normGender(t?.gender) };
  });

  const base = enriched.filter((r) => (!campus || norm(r.campus) === norm(campus)) && (!gender || r.gender === gender) && (!typeSel || r.type === typeSel));
  const statusOf = (r: any) => edits[r.id] ?? r.status;
  const todayIso = now ? isoDate(now) : "";
  // date na chuni ho to aaj ki, warna chuni hui range
  const inRange = (d: string) => (!fromDate || d >= fromDate) && (!toDate || d <= toDate);
  const dayRows = base
    .filter((r) => inRange(String(r.date || "")))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  // cards: sirf ek din chuna ho to wahi din, warna aaj
  const cardDate = fromDate && (!toDate || fromDate === toDate) ? fromDate : todayIso;
  const cardRows = base.filter((r) => r.date === cardDate);

  const total = teachers.filter((t) => (!campus || norm(t.campus) === norm(campus)) && (!gender || normGender(t.gender) === gender) && (!typeSel || t._type === typeSel)).length || new Set(dayRows.map((r) => r.person_name)).size;
const countOf = (s: string) => cardRows.filter((r) => norm(statusOf(r)) === s).length;
  const present = countOf("present");
  const absent = countOf("absent");
  const late = countOf("late");
  const pctOf = (n: number) => (total ? (n / total) * 100 : 0).toFixed(1) + "% of total";
  const show = (n: number) => (loading ? "-" : n.toLocaleString());

  // hafte ka trend (Mon - Sat), chuni hui date wale hafte ka
const sel = fromDate ? new Date(fromDate + "T00:00:00") : new Date();
  const dow = (sel.getDay() + 6) % 7;
  const trend = DAY_LABELS.map((label, i) => {
    const iso = isoDate(new Date(sel.getFullYear(), sel.getMonth(), sel.getDate() - dow + i));
    const rs = base.filter((r) => r.date === iso);
    return {
      label,
      present: rs.filter((r) => norm(r.status) === "present").length,
      absent: rs.filter((r) => norm(r.status) === "absent").length,
    };
  });
  const axisMax = Math.max(10, Math.ceil(Math.max(...trend.flatMap((t) => [t.present, t.absent])) / 10) * 10);
  const axis = [0, 1, 2, 3, 4].map((i) => Math.round((axisMax / 4) * i));

  // table
  const q = norm(search);
  const filtered = dayRows.filter((r) => !q || [r.person_name, r.cnic, r.phone].some((v) => norm(v).includes(q)));
  const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * perPage;
  const pageRows = filtered.slice(startIdx, startIdx + perPage);
  const firstPage = Math.max(1, Math.min(safePage - 1, totalPages - 2));
  const pageNumbers: number[] = [];
  for (let p = firstPage; p <= Math.min(totalPages, firstPage + 2); p++) pageNumbers.push(p);

 function exportCsv() {
  const header = ["Sr", "Name", "Type", "CNIC", "Phone", "Date", "Status"];
  const data = filtered.map((r, i) => [
    i + 1,
    r.person_name || "-",
    r.type === "staff" ? "Staff" : "Teacher",
    String(r.cnic ?? "-"),
    String(r.phone ?? "-"),
    fmtDate(String(r.date || "")),
    statusOf(r),
  ]);
  const sheetRows = [header, ...data];
  const ws = XLSX.utils.aoa_to_sheet(sheetRows);
  // Har column ki chaudai sab se lambe text ke hisaab se
  ws["!cols"] = header.map((_, c) => ({ wch: Math.max(...sheetRows.map((row) => String(row[c] ?? "").length)) + 3 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Teacher Attendance");
  XLSX.writeFile(wb, "teacher-attendance-" + (fromDate || todayIso) + (toDate && toDate !== fromDate ? "-to-" + toDate : "") + ".xlsx");
}

    async function changeStatus(id: string, status: string) {
    setEditingId(null);
    const row = rows.find((r) => r.id === id);
    if (row && !ownsCampus(row.campus)) return alert("You can only edit attendance of your own campus.");
    const { error } = await supabase.from("attendance").update({ status }).eq("id", id);
    if (error) return alert("Save failed: " + error.message);
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
  }
  const topStats = [
    { title: typeSel === "teacher" ? "Total Teachers" : typeSel === "staff" ? "Total Staff" : "Teachers & Staff", value: total, note: "Across all campuses", icon: Users, box: "bg-sky-50 border-sky-100", circle: "bg-sky-100 text-blue-600", text: "text-navy" },
    { title: "Present Today", value: present, note: pctOf(present), icon: CheckCircle2, box: "bg-emerald-50 border-emerald-100", circle: "bg-emerald-500 text-white", text: "text-emerald-700" },
    { title: "Absent Today", value: absent, note: pctOf(absent), icon: XCircle, box: "bg-red-50 border-red-100", circle: "bg-red-500 text-white", text: "text-red-600" },
    { title: "Late Today", value: late, note: pctOf(late), icon: Clock, box: "bg-amber-50 border-amber-100", circle: "bg-amber-500 text-white", text: "text-amber-700" },
  ];

  return (
    <main className="flex flex-col gap-3 p-3">
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #print-records, #print-records * { visibility: visible !important; }
          #print-records { position: absolute; left: 0; top: 0; width: 100%; box-shadow: none; }
        }
      `}</style>
      {/* Top bar */}
      <header className="flex h-10 items-center gap-4">
        <div className={field + " flex max-w-xl flex-1 items-center gap-2 rounded-full bg-sky-50 py-2"}>
          <Search className="size-4 text-muted" />
          <input className="w-full bg-transparent outline-none" placeholder="Search here..." />
        </div>
        <div className="ml-auto flex items-center gap-4">
          <Bell className="size-5 text-navy" />
          <div className="flex items-center gap-2">
                        <div className="grid size-9 place-items-center rounded-full bg-navy text-white">{(profile?.fullName || "A").trim()[0]?.toUpperCase()}</div>
            <div className="leading-tight">
              <b className="text-sm text-navy">{profile?.fullName || "Admin"}</b>
              <small className="block text-xs text-muted">{seeAll ? "Administrator" : "Campus Staff"}</small>
            </div>
          </div>
        </div>
      </header>

{/* Title row */}
      <section className="flex items-start justify-between gap-3">
        <div className="leading-tight">
          <p className="text-xs font-medium text-brand">
            <Link href="/attendance">Academics</Link> / Attendance
          </p>
          <h1 className="text-3xl font-bold text-navy">Teacher Attendance</h1>
          <p className="text-sm text-brand">Manage daily attendance for your teachers.</p>
        </div>
        <div className="flex flex-col items-end gap-2.5">
          <div className="flex items-center gap-4 text-[0.7rem] text-brand">
            <span className="flex items-center gap-1.5"><Calendar className="size-4" />{now ? now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : ""}</span>
            <span className="flex items-center gap-1.5"><Clock className="size-4" />{now ? now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }) : ""}</span>
            <label className="relative flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-white shadow-sm">
              <Building2 className="size-4" />
                            <select className="min-w-36 cursor-pointer appearance-none bg-transparent pr-6 text-xs font-semibold text-white outline-none" value={campus || ""} onChange={(e) => { setCampusSel(e.target.value); setPage(1); }}>
                <option value="" className="text-navy">All Campuses</option>
                {campusList.map((c) => <option key={c.name} value={c.name} className="text-navy">{c.name}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 size-4" />
            </label>
          </div>
          <div className="flex items-center gap-2">
                      <label className={field + " flex items-center gap-2 py-2 text-navy"}>
              <Users className="size-4 text-brand" />
              <select className="bg-transparent text-xs outline-none" value={typeSel} onChange={(e) => { setTypeSel(e.target.value); setPage(1); }}>
                <option value="">Teachers &amp; Staff</option>
                <option value="teacher">Teachers</option>
                <option value="staff">Supporting Staff</option>
              </select>
            </label>
           <label className={field + " flex items-center gap-2 py-2 text-navy"}>
  <UserRound className="size-4 text-brand" />
  
  <select className="bg-transparent text-xs outline-none" value={gender} onChange={(e) => { setGender(e.target.value); setPage(1); }}>
    
    
    <option value="">All Genders</option>
    <option value="Male">Male</option>
    <option value="Female">Female</option>
  </select>
</label>
            <div className="relative">
             <button type="button" onClick={() => setShowRange(!showRange)} className={field + " flex items-center gap-2 py-2 text-navy"}>
  <Calendar className="size-4 text-brand" />
  <span className="text-xs">
    {fromDate || toDate ? `${fromDate ? fmtDate(fromDate) : "Start"} - ${toDate ? fmtDate(toDate) : "Any"}` : "Today"}
  </span>
</button>
              {showRange && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setShowRange(false)} />
                  <div className="absolute right-0 top-full z-20 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
                    <label className="mb-1 block text-[0.7rem] font-semibold text-navy">From</label>
                    <input
                      type="date"
                      aria-label="From date"
                      className={field + " mb-3 w-full"}
                      value={fromDate}
                      max={toDate || undefined}
                      onChange={(e) => { setFromDate(e.target.value); setPage(1); }}
                    />
                    <label className="mb-1 block text-[0.7rem] font-semibold text-navy">To</label>
                    <input
                      type="date"
                      aria-label="To date"
                      className={field + " w-full"}
                      value={toDate}
                      min={fromDate || undefined}
                      onChange={(e) => { setToDate(e.target.value); setPage(1); }}
                    />
                    <div className="mt-3 flex items-center justify-between">
                      <button type="button" onClick={() => { setFromDate(""); setToDate(""); setPage(1); }} className="text-xs font-semibold text-brand">Clear</button>
                      <button type="button" onClick={() => setShowRange(false)} className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700">Done</button>
                    </div>
                  </div>
                </>
              )}
            </div>
            <Link href="/attendance/teachers/mark" className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700">
              <CalendarCheck className="size-4" /> Mark Attendance
            </Link>
           
          </div>
        </div>
      </section>

    {/* Tabs */}
      <div className="flex w-fit overflow-hidden rounded-lg bg-sky-100 text-sm font-semibold">
        <Link href="/attendance" className="flex items-center gap-2 px-8 py-2 text-navy">
          <GraduationCap className="size-4" /> Students
        </Link>
        <span className="flex items-center gap-2 bg-blue-600 px-8 py-2 text-white">
          <User className="size-4" /> Teachers
        </span>
      </div>

      {/* Top cards */}
      <section className="grid grid-cols-4 gap-3">
        {topStats.map((s) => (
          <div key={s.title} className={"flex items-center gap-3 rounded-xl border p-3 " + s.box}>
            <div className={"grid size-14 shrink-0 place-items-center rounded-full " + s.circle}>
              <s.icon className="size-7" />
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <h4 className={"text-sm font-semibold " + s.text}>{s.title}</h4>
              <div className="text-3xl font-bold text-navy">{show(s.value)}</div>
              <small className={"text-xs " + s.text}>{s.note}</small>
            </div>
            
          </div>
        ))}
      </section>

      {/* Trend + summary */}
      <section className="grid grid-cols-[2.2fr_1fr] gap-3">
        <div className={card}>
          <div className="mb-2 flex items-center gap-3">
            <h3 className="mr-auto flex items-center gap-2 text-base font-semibold text-navy"><BarChart3 className="size-5 text-brand" /> Attendance Trend</h3>
            <span className="flex items-center gap-1 text-xs text-emerald-600"><i className="size-2.5 rounded-full bg-emerald-600" /> Present</span>
            <span className="flex items-center gap-1 text-xs text-red-500"><i className="size-2.5 rounded-full bg-red-500" /> Absent</span>
          </div>
          <div className="flex gap-2">
            <div className="flex h-44 flex-col-reverse justify-between text-[0.65rem] text-muted">
              {axis.map((a) => <span key={a}>{a}</span>)}
            </div>
            <div className="flex flex-1 flex-col">
              <div className="flex h-44 items-end justify-around gap-2 border-b border-l border-slate-200 px-2">
                {trend.map((t) => (
                  <div key={t.label} className="flex h-full flex-1 items-end justify-center gap-1">
                    <div className="w-full max-w-12 rounded-t bg-emerald-600" style={{ height: (t.present / axisMax) * 100 + "%" }} title={"Present: " + t.present} />
                    <div className="w-full max-w-12 rounded-t bg-red-500" style={{ height: (t.absent / axisMax) * 100 + "%" }} title={"Absent: " + t.absent} />
                  </div>
                ))}
              </div>
              <div className="mt-1 flex justify-around gap-2 px-2">
                {trend.map((t) => <span key={t.label} className="flex-1 text-center text-xs text-navy">{t.label}</span>)}
              </div>
            </div>
          </div>
        </div>

        <div className={card}>
          <h3 className="mb-2 flex items-center gap-2 text-base font-semibold text-brand"><CalendarCheck className="size-5" /> Today&apos;s Attendance Summary</h3>
          <div className="flex flex-col gap-2">
            {[
              { t: "Present", sub: "Mark present teachers today", n: present, href: "/attendance/mark", box: "border-emerald-100 bg-emerald-50 hover:bg-emerald-100", circle: "bg-emerald-500", text: "text-emerald-700", icon: CheckCircle2 },
              { t: "Absent", sub: "View absent teachers today", n: absent, href: "/attendance/reports", box: "border-red-100 bg-red-50 hover:bg-red-100", circle: "bg-red-500", text: "text-red-600", icon: XCircle },
              { t: "Late", sub: "View late teachers today", n: late, href: "/attendance/reports", box: "border-amber-100 bg-amber-50 hover:bg-amber-100", circle: "bg-amber-500", text: "text-amber-700", icon: Clock },
            ].map((s) => (
              <Link key={s.t} href={s.href} className={"flex items-center gap-3 rounded-xl border p-2.5 " + s.box}>
                <span className={"grid size-9 shrink-0 place-items-center rounded-full text-white " + s.circle}><s.icon className="size-5" /></span>
                <div className="flex-1 leading-tight">
                  <b className={"block text-sm " + s.text}>{s.t}</b>
                  <small className={"text-xs " + s.text}>{s.sub}</small>
                </div>
                <b className={"text-xl " + s.text}>{show(s.n)}</b>
                <ChevronRight className={"size-4 " + s.text} />
              </Link>
            ))}
            <button type="button" onClick={exportCsv} className="flex items-center gap-3 rounded-xl border border-sky-100 bg-sky-50 p-2.5 text-left hover:bg-sky-100">
              <span className="grid size-9 shrink-0 place-items-center rounded-full text-brand"><Download className="size-5" /></span>
              <div className="flex-1 leading-tight">
                <b className="block text-sm text-brand">Download Report</b>
                <small className="text-xs text-brand">Export attendance report</small>
              </div>
              <ChevronRight className="size-4 text-brand" />
            </button>
          </div>
        </div>
      </section>

      {/* Records */}
      <section id="print-records" className={card}>
        <div className="mb-2 flex items-center gap-3">
          <h3 className="mr-auto flex items-center gap-2 text-base font-semibold text-navy"><Users className="size-5 text-brand" /> Teacher Attendance Records</h3>
          <div className={field + " flex w-80 items-center gap-2 print:hidden"}>
            <Search className="size-3.5 text-brand" />
            <input className="w-full bg-transparent outline-none" placeholder="Search by Name, CNIC No., or Phone No." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          </div>
          <button type="button" onClick={exportCsv} className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 print:hidden">
            <Download className="size-4" /> Export
          </button>
          <button type="button" onClick={() => window.print()} className="flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-white hover:opacity-90 print:hidden">
            <Printer className="size-4" /> Print
          </button>
        </div>

        <table className="w-full text-left text-xs">
          <thead className="bg-blue-50">
            <tr>{["Sr. #", "Name","Type", "CNIC No.", "Phone No.", "Date", "Status", "Action"].map((h) => <th key={h} className={"px-2 py-1.5 font-semibold text-navy " + (h === "Action" ? "print:hidden" : "")}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {loading && <tr><td colSpan={8} className="p-3 text-center text-muted">Loading...</td></tr>}
            {!loading && pageRows.length === 0 && <tr><td colSpan={8} className="p-3 text-center text-muted">No attendance records found for this date.</td></tr>}
            {pageRows.map((r, i) => (
              <tr key={r.id} className="border-b border-slate-100">
                <td className="px-2 py-1.5 font-semibold text-navy">{startIdx + i + 1}</td>
                <td className="px-2 py-1.5">
                  <div className="flex items-center gap-2">
                    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-blue-100 text-[0.65rem] font-semibold text-brand">{initials(r.person_name)}</span>
                    <span className="text-brand">{r.person_name || "-"}</span>
                      {r.type === "staff" && r.designation && <small className="ml-1 text-[0.65rem] text-muted">({r.designation})</small>}
                  </div>

                </td>
                  <td className="px-2 py-1.5">
    <span className={"rounded-full px-3 py-0.5 text-[0.7rem] font-medium " + (r.type === "staff" ? "bg-violet-100 text-violet-700" : "bg-sky-100 text-sky-700")}>{r.type === "staff" ? "Staff" : "Teacher"}</span>
  </td>
                <td className="px-2 py-1.5 text-navy">{r.cnic}</td>
                <td className="px-2 py-1.5 text-navy">{r.phone}</td>
                <td className="px-2 py-1.5 text-navy">{fmtDate(String(r.date || ""))}</td>
                <td className="px-2 py-1.5">
                  {editingId === r.id ? (
                    <select className={field} autoFocus value={r.status} onChange={(e) => changeStatus(r.id, e.target.value)} onBlur={() => setEditingId(null)}>
                      {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  ) : (
                    <span className={"rounded-full px-4 py-0.5 font-medium " + statusClass(r.status)}>{r.status || "-"}</span>
                  )}
                </td>
               <td className="px-2 py-1.5 print:hidden">
                  <div className="flex items-center gap-1.5">
                     <button type="button" title="View" onClick={() => setViewing(r)} className="grid size-7 place-items-center rounded-full bg-blue-50 text-brand hover:bg-blue-100"><Eye className="size-3.5" /></button>
                    <button
                      type="button"
                      title={!ownsCampus(r.campus) ? "View only (record of another campus)" : isRowLocked(r, now ? now.getTime() : Date.now()) ? "Locked" : "Edit status"}
                      disabled={!ownsCampus(r.campus) || isRowLocked(r, now ? now.getTime() : Date.now())}
                      onClick={() => setEditingId(r.id)}
                      className="grid size-7 place-items-center rounded-full bg-blue-50 text-brand hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Pencil className="size-3.5" />
                    </button>
                    <button type="button" title="More" className="grid size-7 place-items-center rounded-full bg-blue-50 text-brand hover:bg-blue-100"><MoreHorizontal className="size-3.5" /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

          <div className="mt-2 flex items-center justify-between text-xs text-muted print:hidden">
          <span className="flex items-center gap-2">
            <Info className="size-4 text-brand" />
            Showing {filtered.length === 0 ? 0 : startIdx + 1} - {Math.min(startIdx + perPage, filtered.length)} of {filtered.length} teachers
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
      </section>
            

      {/* View attendance */}
      {viewing && (
        <Modal title="Attendance Details" onClose={() => setViewing(null)}>
          <div className="flex flex-col text-xs">
            {[
                [viewing.type === "staff" ? "Staff" : "Teacher", viewing.person_name],
  ["Type", viewing.type === "staff" ? "Supporting Staff" : "Teacher"],
  ["Designation", viewing.designation],
              ["CNIC No.", viewing.cnic],
              ["Phone No.", viewing.phone],
              ["Gender", viewing.gender],
              ["Campus", viewing.campus],
              ["Date", fmtDate(String(viewing.date || ""))],
              ["Status", statusOf(viewing)],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 border-b border-slate-100 py-2 last:border-0">
                <span className="text-muted">{k}</span>
                <b className="text-right text-navy">{v || "-"}</b>
              </div>
            ))}
          </div>
          <div className="mt-4 flex justify-end">
            <button type="button" onClick={() => setViewing(null)} className="rounded-lg bg-brand px-4 py-1.5 text-xs text-white">Close</button>
          </div>
        </Modal>
      )}
    
    </main>
  );
}