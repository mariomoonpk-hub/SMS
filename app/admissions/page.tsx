"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useState, useEffect, useRef, ReactNode } from "react";
import Link from "next/link";
import {
  Bell, Calendar, Building2, FileText, CheckCircle2, Clock, XCircle, Zap, ClipboardEdit,
  GraduationCap, Users, BarChart3, Eye, Pencil, X, Download, Printer, Upload, CreditCard, Lock,
} from "lucide-react";
import { supabase } from "@/components/supabaseClient";
import { GRADES } from "@/components/gradeData";
import { useProfile } from "@/components/profileContext";
import FeeRequestsPanel from "@/components/FeeRequestsPanel";
import { currentPeriods } from "@/components/feeGenerator";

interface Application {
  id: string;
  name: string;
  grade: string;
  application_date: string;
  status: string;
  campus: string;
  [key: string]: any;
}

const pill: Record<string, string> = {
  Pending: "bg-orange-100 text-orange-600",
  Approved: "bg-emerald-100 text-emerald-700",
  Rejected: "bg-red-100 text-red-600",
};

const card = "rounded-xl bg-white p-3 shadow-sm";
const field = "rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs outline-none";
const btn = "flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-brand hover:bg-blue-50";

const EDIT_WINDOW_MS = 60 * 60 * 1000; // edit sirf 1 ghanta
const CAMPUSES = ["Badar Colony Campus", "Mega Road Campus", "Abbas Park Campus"];
const STATUSES = ["Pending", "Approved", "Rejected"];

// Fields shown in the Edit window. "always" fields are always shown,
// the others only appear if that column exists in your applications table.
const EDIT_FIELDS: { key: string; label: string; kind: "text" | "date" | "grade" | "campus" | "status"; always?: boolean }[] = [
  { key: "name", label: "Student Name", kind: "text", always: true },
  { key: "father_name", label: "Father Name", kind: "text" },
  { key: "mother_name", label: "Mother Name", kind: "text" },
  { key: "date_of_birth", label: "Date of Birth", kind: "date" },
  { key: "mobile_number", label: "Mobile Number", kind: "text" },
  { key: "guardian_phone", label: "Guardian Phone", kind: "text" },
  { key: "grade", label: "Class", kind: "grade", always: true },
  { key: "section", label: "Section", kind: "text" },
  { key: "campus", label: "Campus", kind: "campus", always: true },
  { key: "previous_school", label: "Previous School", kind: "text" },
  { key: "application_date", label: "Application Date", kind: "date", always: true },
  { key: "status", label: "Status", kind: "status", always: true },
  { key: "remarks", label: "Remarks", kind: "text" },
];

// ---------- report helpers ----------
const PREFERRED: { key: string; label: string }[] = [
  { key: "registration_number", label: "Registration No" },
  { key: "name", label: "Student Name" },
  { key: "father_name", label: "Father Name" },
  { key: "mother_name", label: "Mother Name" },
  { key: "date_of_birth", label: "Date of Birth" },
  { key: "gender", label: "Gender" },
  { key: "cnic", label: "CNIC / B-Form" },
  { key: "mobile_number", label: "Mobile Number" },
  { key: "guardian_phone", label: "Guardian Phone" },
  { key: "relation", label: "Relation" },
  { key: "email", label: "Email" },
  { key: "campus", label: "Campus" },
  { key: "branch", label: "Branch" },
  { key: "grade", label: "Class" },
  { key: "section", label: "Section" },
  { key: "roll_no", label: "Roll No" },
  { key: "admission_type", label: "Admission Type" },
  { key: "session_year", label: "Session" },
  { key: "previous_school", label: "Previous School" },
  { key: "registration_fee", label: "Registration Fee" },
  { key: "monthly_fee", label: "Monthly Fee" },
  { key: "examination_fee", label: "Examination Fee" },
  { key: "other_charges", label: "Other Charges" },
  { key: "application_date", label: "Application Date" },
  { key: "status", label: "Status" },
  { key: "remarks", label: "Remarks" },
  { key: "notes", label: "Notes" },
  { key: "created_at", label: "Date Added" },
];
const HIDDEN = ["id", "student_id", "decided_at"];
const DATE_KEYS = ["date_of_birth", "application_date", "created_at"];

// columns used for bulk upload when the applications table is still empty
const DEFAULT_UPLOAD_COLS = ["name", "father_name", "grade", "campus", "status", "application_date"];
// columns that are never filled from an uploaded file
const NO_UPLOAD_COLS = ["id", "created_at", "decided_at", "student_id"];

function sameText(a: unknown, b: unknown) {
  return String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
}
function titleCase(k: string) {
  return k.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
function fmtDate(v: unknown) {
  const m = String(v ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : String(v ?? "");
}
function fmtValue(k: string, v: unknown) {
  if (v === null || v === undefined) return "";
  if (DATE_KEYS.includes(k)) return fmtDate(v);
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}
function esc(v: unknown) {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
const appDay = (a: Application) => String(a.application_date || a.created_at || "").slice(0, 10);

// "3" or "Grade 3" both become "Grade 3". P.G, Nursery and Prep stay as they are.
function normGrade(g: unknown): string {
  const v = String(g ?? "").trim().replace(/^class\s+/i, "");
  if (!v) return "";
  const m = v.match(/^(?:grade\s*)?(\d+)$/i);
  return m ? "Grade " + m[1] : v;
}

function normStatus(s: unknown): string {
  const v = String(s ?? "").trim().toLowerCase();
  if (v === "approved" || v === "accepted") return "Approved";
  if (v === "rejected") return "Rejected";
  return "Pending";
}

// Reads a CSV text (handles quoted values that contain commas)
function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cur);
      cur = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur !== "" || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows;
}

// Header + rows with EVERY column of the applications table
function applicationTable(list: Application[]) {
  const present = new Set<string>();
  list.forEach((r) => Object.keys(r).forEach((k) => present.add(k)));
  const cols: { key: string; label: string }[] = [];
  const used = new Set<string>(HIDDEN);
  PREFERRED.forEach((p) => {
    if (present.has(p.key)) {
      cols.push(p);
      used.add(p.key);
    }
  });
  Array.from(present)
    .filter((k) => !used.has(k))
    .sort()
    .forEach((k) => cols.push({ key: k, label: titleCase(k) }));
  return { header: cols.map((c) => c.label), rows: list.map((r) => cols.map((c) => fmtValue(c.key, r[c.key]))) };
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
      <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-4 shadow-xl">
        <div className="mb-3 flex items-center">
          <h3 className="mr-auto text-sm font-semibold text-navy">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close">
            <X className="size-5 text-slate-700" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export default function Admissions() {
  const fileRef = useRef<HTMLInputElement>(null);

  // who is logged in: the admin can change every campus,
  // a campus user can see every campus but can only change their own campus
  const { profile, isAdmin, campus: myCampus } = useProfile();
  // the administrator, and any user whose campus is "All Campuses", is not tied to one campus
  const seeAll = isAdmin || !myCampus;

  const [applications, setApplications] = useState<Application[]>([]);
  // null = the user has not picked anything yet, so the dropdown opens on the default
  // (admin: All Campuses, campus user: their own campus)
  const [campusSel, setCampusSel] = useState<string | null>(null);
  const campusFilter = campusSel ?? (seeAll ? "" : myCampus);

  // a campus user can edit only the applications of their own campus
  const canEdit = (a: Application) => seeAll || sameText(a.campus, myCampus);
  // true while a campus user is looking at other campuses (or All Campuses)
  const viewingOthers = !seeAll && !sameText(campusFilter, myCampus);

  // view / edit windows
  const [modal, setModal] = useState<null | "view" | "edit">(null);
  const [active, setActive] = useState<Application | null>(null);
  const [editForm, setEditForm] = useState<Record<string, string>>({});
   const [busy, setBusy] = useState(false);

  // har 30 second baad time update hota hai, taake button refresh ke baghair lock ho jaye
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  // 1 ghante ka window kab se shuru hua (Pending ho to null = abhi lock nahi)
  function lockStart(a: Application): number | null {
    if (normStatus(a.status) === "Pending" && !a.decided_at) return null;
    const t = new Date(a.decided_at || a.created_at || "").getTime();
    return isNaN(t) ? null : t;
  }
  function isLocked(a: Application) {
    const s = lockStart(a);
    return s !== null && now - s > EDIT_WINDOW_MS;
  }
  function minsLeft(a: Application) {
    const s = lockStart(a);
    return s === null ? null : Math.max(0, Math.ceil((EDIT_WINDOW_MS - (now - s)) / 60000));
  }

  // report window
  const [repOpen, setRepOpen] = useState(false);
  const [rCampus, setRCampus] = useState("");
  const [rGrade, setRGrade] = useState("");
  const [rStatus, setRStatus] = useState("");
  const [rFrom, setRFrom] = useState("");
  const [rTo, setRTo] = useState("");
  // the report is read-only, so every user can choose any campus
  const repCampus = rCampus;

  // every user receives the applications of ALL campuses (campus users get view only on the others)
    async function loadApplications() {
    const all: Application[] = [];
    for (let p = 0; p < 100; p++) {
      const { data, error } = await supabase
        .from("applications")
        .select("*")
        .order("created_at", { ascending: false })
        .order("id")
        .range(p * 1000, p * 1000 + 999);
      if (error) {
        console.log(error);
        break;
      }
      all.push(...((data as Application[]) || []));
      if (!data || data.length < 1000) break;
    }
    setApplications(all);
  }

  useEffect(() => {
    loadApplications();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openReport() {
    setRCampus(campusFilter);
    setRGrade("");
    setRStatus("");
    setRFrom("");
    setRTo("");
    setRepOpen(true);
  }

  // ---------- View / Edit ----------
  function openView(a: Application) {
    setActive(a);
    setModal("view");
  }

  function openEdit(a: Application) {
        if (!canEdit(a)) {
      alert("You can only edit applications of your own campus.");
      return;
    }
    if (isLocked(a)) {
      alert("This application is locked. Edit is allowed only for 1 hour after approval.");
      return;
    }
    const form: Record<string, string> = {};
    EDIT_FIELDS.forEach((f) => {
      if (!f.always && !(f.key in a)) return;
      const raw = a[f.key];
      if (f.kind === "grade") form[f.key] = normGrade(raw);
      else if (f.kind === "date") form[f.key] = String(raw ?? "").slice(0, 10);
      else if (f.kind === "status") form[f.key] = raw ? normStatus(raw) : "Pending";
      else form[f.key] = String(raw ?? "");
    });
    setActive(a);
    setEditForm(form);
    setModal("edit");
  }

  async function saveEdit() {
    if (!active) return;
        // safety check: a campus user can never change another campus's application
    if (!canEdit(active)) {
      alert("You can only edit applications of your own campus.");
      return;
    }
    if (isLocked(active)) {
      alert("This application is locked. Edit is allowed only for 1 hour after approval.");
      setModal(null);
      return;
    }
    if (!(editForm.name || "").trim()) {
      alert("Student name is required.");
      return;
    }
    const payload: Record<string, any> = {};
    EDIT_FIELDS.forEach((f) => {
      if (!(f.key in editForm)) return;
      const v = (editForm[f.key] ?? "").trim();
      if (f.kind === "date") payload[f.key] = v === "" ? null : v;
      else if (f.kind === "grade" || f.kind === "campus" || f.kind === "status") {
        if (v !== "") payload[f.key] = v;
      } else payload[f.key] = v;
    });
    // a campus user can never move an application to another campus
    if (!seeAll) payload.campus = myCampus;
        // decided_at sirf pehli dafa set hoga, wapas Pending karne par bhi reset nahi hoga
    if (payload.status && payload.status !== "Pending" && !active.decided_at && "decided_at" in active) {
      payload.decided_at = new Date().toISOString();
    }
    setBusy(true);
    const { error } = await supabase.from("applications").update(payload).eq("id", active.id);
    setBusy(false);
    if (error) {
      alert("Could not update: " + error.message);
      return;
    }
    setModal(null);
    loadApplications();
  }

  const quick = [
    { name: "Add New Application", icon: ClipboardEdit, bg: "bg-blue-100 text-brand", href: "/admissions/new" },
    { name: "Manage Classes", icon: GraduationCap, bg: "bg-emerald-100 text-emerald-700", href: "/classes" },
    { name: "View Students", icon: Users, bg: "bg-violet-100 text-violet-700", href: "/students" },
    { name: "Generate Report", icon: BarChart3, bg: "bg-orange-100 text-orange-600", onClick: openReport },
  ];

  const visible = applications.filter((a) => !campusFilter || sameText(a.campus, campusFilter));
  const total = visible.length;
  const accepted = visible.filter((a) => a.status === "Approved").length;
  const pending = visible.filter((a) => a.status === "Pending").length;
  const rejected = visible.filter((a) => a.status === "Rejected").length;
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);

  const stats = [
    { title: "Total Applications", value: String(total), icon: FileText, bg: "bg-blue-100", iconColor: "text-brand" },
    { title: "Accepted Admissions", value: String(accepted), icon: CheckCircle2, bg: "bg-emerald-100", iconColor: "text-emerald-600" },
    { title: "Pending Applications", value: String(pending), icon: Clock, bg: "bg-orange-100", iconColor: "text-orange-500" },
    { title: "Rejected Applications", value: String(rejected), icon: XCircle, bg: "bg-red-100", iconColor: "text-red-500" },
  ];

  const gradeBars = GRADES.map((g) => ({
    name: g,
    short: g.replace("Grade ", "G"),
    value: visible.filter((a) => a.grade === g).length,
  }));
  const maxGrade = Math.max(1, ...gradeBars.map((g) => g.value));
  const gradeColors = ["#1a8cff", "#12c47a", "#9b4dff", "#f5a623", "#ff3d9a"];

  const donutStyle = total
    ? `conic-gradient(#12c47a 0 ${pct(accepted)}%, #f5a623 ${pct(accepted)}% ${pct(accepted) + pct(pending)}%, #ef4444 ${pct(accepted) + pct(pending)}% 100%)`
    : "conic-gradient(#e2e8f0 0 100%)";

  const legend = (
    <ul className="space-y-1.5 text-[0.65rem]">
      <li className="flex items-center gap-1.5"><i className="inline-block size-2.5 rounded-full bg-emerald-500"></i>Accepted <b className="ml-auto">{accepted} ({pct(accepted)}%)</b></li>
      <li className="flex items-center gap-1.5"><i className="inline-block size-2.5 rounded-full bg-orange-400"></i>Pending <b className="ml-auto">{pending} ({pct(pending)}%)</b></li>
      <li className="flex items-center gap-1.5"><i className="inline-block size-2.5 rounded-full bg-red-500"></i>Rejected <b className="ml-auto">{rejected} ({pct(rejected)}%)</b></li>
    </ul>
  );

  // ---------- top buttons: Export, Bulk Upload, ID Cards ----------
  function saveCSV(filename: string, list: Application[]) {
    const t = applicationTable(list);
    const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = [t.header.map(q).join(","), ...t.rows.map((r) => r.map(q).join(","))].join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const el = document.createElement("a");
    el.href = url;
    el.download = filename;
    el.click();
    URL.revokeObjectURL(url);
  }

  // Exports EVERY column of the applications shown for the selected campus (read only, allowed for everyone)
  function exportCSV() {
    if (visible.length === 0) return alert("There are no applications to export.");
    saveCSV("admission_applications.csv", visible);
  }

    async function handleBulkUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const text = await file.text();
    const table = parseCSV(text).filter((r) => r.some((c) => c.trim() !== ""));
    if (table.length < 2) {
      alert("The CSV file needs a header row and at least one data row.");
      return;
    }
        // the names in your file are changed to the names the website uses
    const alias: Record<string, string> = {
      class: "grade",
      father_phone: "mobile_number",
      session: "session_year",
      "cnic_/_b-form": "cnic",
    };
    const header = table[0].map((h) => {
      const k = h.trim().toLowerCase().replace(/\s+/g, "_");
      return alias[k] ?? k;
    });
    if (!header.includes("name")) {
      alert("The header row must contain: name (optional: father_name, grade, campus, status, application_date and other columns of the applications table).");
      return;
    }

    // only columns that really exist in the applications table are saved
    const allowed = new Set<string>(applications.length ? Object.keys(applications[0]) : DEFAULT_UPLOAD_COLS);
    const today = new Date().toISOString().slice(0, 10);
    const sidIndex = header.indexOf("student_id");

    const out: Record<string, any>[] = [];
    for (const cols of table.slice(1)) {
      const rec: Record<string, any> = {};
      header.forEach((h, i) => {
        if (!allowed.has(h) || NO_UPLOAD_COLS.includes(h)) return;
        const v = (cols[i] ?? "").trim();
        if (v !== "") rec[h] = v;
      });
      if (!rec.name) continue;
      if (rec.grade) rec.grade = normGrade(rec.grade);
      // the Student ID of the file becomes the registration number
      if (!rec.registration_number && sidIndex >= 0 && (cols[sidIndex] ?? "").trim()) {
        rec.registration_number = cols[sidIndex].trim();
      }
      // M / F become Boy / Girl, like the Add New Application form
      const g = String(rec.gender ?? "").trim().toLowerCase();
      if (["m", "male", "boy"].includes(g)) rec.gender = "Boy";
      else if (["f", "female", "girl"].includes(g)) rec.gender = "Girl";
      rec.status = "Pending";
      // a campus user can only upload applications into their own campus
      if (!seeAll) rec.campus = myCampus;
      else if (!rec.campus && campusFilter) rec.campus = campusFilter;
      if (!rec.application_date) rec.application_date = today;
      out.push(rec);
    }
    if (out.length === 0) {
      alert("No valid rows found. Each row needs a name.");
      return;
    }
    if (out.some((r) => !r.campus)) {
      alert("Some rows have no campus. Please choose a campus in the top dropdown (not All Campuses) and upload again.");
      return;
    }

    setBusy(true);
    try {
      // 1) Application IDs: APP-0013, APP-0014 ...
      const { data: last } = await supabase
        .from("applications")
        .select("application_number")
        .not("application_number", "is", null)
        .order("application_number", { ascending: false })
        .limit(1);
      let n = parseInt(String(last?.[0]?.application_number ?? "").replace(/\D/g, ""), 10) || 0;
      out.forEach((r) => {
        n++;
        r.application_number = "APP-" + String(n).padStart(4, "0");
      });

      // 2) save the applications (500 at a time)
      for (let i = 0; i < out.length; i += 500) {
        const { error } = await supabase.from("applications").insert(out.slice(i, i + 500));
        if (error) return alert("Upload failed: " + error.message);
      }

      // 3) save the students with the status "New Admission"
      const studentRows = out.map((r) => ({
        name: r.name,
        father: r.father_name ?? "",
        father_name: r.father_name ?? "",
        grade: r.grade ?? "",
        section: r.section ?? "",
        campus: r.campus,
        gender: r.gender ?? "",
        status: "New Admission",
        date_of_birth: r.date_of_birth ?? null,
        phone: r.mobile_number ?? r.guardian_phone ?? "",
        cnic: r.cnic ?? "",
        roll_number: r.roll_no ?? "",
        admission_date: today,
        previous_school: r.previous_school ?? "",
        registration_number: r.registration_number ?? "",
        special_category: "None",
        concession: 0,
      }));
      const created: any[] = [];
      for (let i = 0; i < studentRows.length; i += 500) {
        const { data, error } = await supabase
          .from("students")
          .insert(studentRows.slice(i, i + 500))
          .select("id,name,grade,campus,roll_number");
        if (error) return alert("The applications were saved, but the students could not be added: " + error.message);
        created.push(...(data || []));
      }

      // 4) save the 3 fees of every student, from the Fee Structure
      const { data: struct } = await supabase.from("fee_structure").select("*");
      const byGrade: Record<string, any> = {};
      (struct || []).forEach((r: any) => (byGrade[r.grade] = r));
      const per = currentPeriods();
      const feeRows: Record<string, any>[] = [];
      let noFee = 0;
      created.forEach((s: any) => {
        const row = byGrade[s.grade];
        if (!row) {
          noFee++;
          return;
        }
        [
          
          { fee_type: "Monthly Fee", amount: Number(row.monthly_fee) || 0, period: per.month },
          { fee_type: "Annual Charges", amount: Number(row.annual_charges) || 0, period: per.session },
        ]
          .filter((f) => f.amount > 0)
          .forEach((f) =>
            feeRows.push({
              student_id: s.id,
              student_name: s.name,
              grade: s.grade,
              roll_no: s.roll_number ?? "",
              campus: s.campus,
              fee_type: f.fee_type,
              amount: f.amount,
              paid_amount: 0,
              status: "Pending",
              due_date: today,
              period: f.period,
            })
          );
      });
      for (let i = 0; i < feeRows.length; i += 500) {
        const { error } = await supabase.from("student_fees").insert(feeRows.slice(i, i + 500));
        if (error) return alert("Applications and students were saved, but the fees could not be created: " + error.message);
      }

      alert(
        `${out.length} application(s) uploaded. ${created.length} student(s) added.` +
          (noFee > 0 ? ` ${noFee} student(s) have no class or no fee set for their class, so no fee was created for them.` : "")
      );
      loadApplications();
    } finally {
      setBusy(false);
    }
  }
  function printIdCards() {
    if (visible.length === 0) return alert("There are no applications to print.");
    if (!confirm(`Print ID cards for all ${visible.length} application(s) in the current list?`)) return;
    const cards = visible
      .map(
        (a) => `<div class="c"><div class="h">Muslim Model High School Pattoki</div>
        <div class="n">${esc(a.name)}</div>
        <p>Father: ${esc(a.father_name || "-")}</p>
        <p>Class: ${esc(a.grade || "-")} &nbsp; Section: ${esc(a.section || "-")}</p>
        <p>Campus: ${esc(a.campus || "-")}</p>
        <p>Status: ${esc(a.status || "-")}</p>
        <p class="i">Registration No: ${esc(a.registration_number || a.application_number || "-")}</p></div>`
      )
      .join("");
    const w = window.open("", "_blank");
    if (!w) return alert("Please allow pop-ups to print ID cards.");
    w.document.write(`<html><head><title>ID Cards</title><style>
      body{font-family:Arial,sans-serif;display:flex;flex-wrap:wrap;gap:12px;padding:12px}
      .c{width:290px;border:2px solid #0b3fa8;border-radius:10px;overflow:hidden;font-size:12px;page-break-inside:avoid}
      .h{background:#0b3fa8;color:#fff;padding:8px;text-align:center;font-weight:bold}
      .n{font-size:16px;font-weight:bold;padding:10px 10px 2px;color:#0b3fa8}
      p{margin:3px 10px}.i{color:#666;padding-bottom:8px}
    </style></head><body>${cards}</body></html>`);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 300);
  }

  // ---------- report data ----------
  const repList = applications.filter(
    (a) =>
      (!repCampus || sameText(a.campus, repCampus)) &&
      (!rGrade || a.grade === rGrade) &&
      (!rStatus || a.status === rStatus) &&
      (!rFrom || appDay(a) >= rFrom) &&
      (!rTo || appDay(a) <= rTo)
  );
  const repAccepted = repList.filter((a) => a.status === "Approved").length;
  const repPending = repList.filter((a) => a.status === "Pending").length;
  const repRejected = repList.filter((a) => a.status === "Rejected").length;

  function downloadReport() {
    if (repList.length === 0) return alert("No applications match these options.");
    saveCSV("admission_applications_report.csv", repList);
  }

  function printReport() {
    if (repList.length === 0) return alert("No applications match these options.");
    const t = applicationTable(repList);
    const w = window.open("", "_blank");
    if (!w) return alert("Please allow pop-ups to print the report.");
    w.document.write(`<html><head><title>Admission Report</title><style>
      @page{size:A4 landscape;margin:8mm}
      body{font-family:Arial,sans-serif;padding:12px}
      h1{text-align:center;color:#0b3fa8;margin:0}h3{text-align:center;margin:4px 0}
      p{text-align:center;font-size:11px;color:#555;margin:2px 0 10px}
      table{width:100%;border-collapse:collapse;font-size:9px}
      th,td{border:1px solid #999;padding:3px;text-align:left}th{background:#e8f0ff}
    </style></head><body>
      <h1>Muslim Model High School Pattoki</h1><h3>Admission Applications Report</h3>
      <p>${esc(repCampus || "All Campuses")} | ${esc(rGrade || "All Classes")} | ${esc(rStatus || "All Status")} | Total: ${repList.length}</p>
      <table><tr>${t.header.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>
      ${t.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</table>
    </body></html>`);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 300);
  }

  // data for the View window
  const viewTable = active ? applicationTable([active]) : null;
  const shownFields = active ? EDIT_FIELDS.filter((f) => f.always || f.key in active) : [];
  // campuses offered in the edit window
  const editCampuses = seeAll ? CAMPUSES : CAMPUSES.filter((c) => sameText(c, myCampus));

  return (
        <main className="flex flex-col gap-3 px-4 pb-4 pt-2">
      <input ref={fileRef} type="file" accept=".csv" className="hidden" onChange={handleBulkUpload} />

     
      <FeeRequestsPanel />

      <section className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-navy">Admission</h1>
          <p className="text-sm text-slate-700">Manage and view all admission applications across branches and campuses.</p>
        </div>
        <div className="flex flex-col items-end gap-2">
                   <div className="flex items-center gap-3">
            
           
            <div className="relative">
              <Bell className="size-5 text-navy" />
              {pending > 0 && (
                <span className="absolute -right-2 -top-2 grid size-4 place-items-center rounded-full bg-red-500 text-[0.55rem] text-white">
                  {pending}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <div className="grid size-10 place-items-center rounded-full bg-navy text-white">
                {(profile?.fullName || "A").trim()[0]?.toUpperCase()}
              </div>
              <div className="leading-tight">
                <b className="text-sm text-navy">{profile?.fullName || "Admin"}</b>
                <small className="block text-xs text-slate-700">{seeAll ? "Administrator" : "Campus Staff"}</small>
              </div>
            </div>
          </div>
                    <div className="flex items-center gap-2">
            <div className={field + " flex items-center gap-1 bg-white py-2"}>
              <Calendar className="size-3.5 text-slate-700" />
              {new Date(now).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
            </div>
            {/* Bulk Upload always saves into the user's own campus */}
            <button type="button" className={btn} onClick={() => fileRef.current?.click()}><Upload className="size-4" /> Bulk Upload</button>
                        <button type="button" className={btn} onClick={exportCSV}><Download className="size-4" /> Export</button>
            {/* every user gets the dropdown; a campus user starts on their own campus */}
            <label className="flex items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 text-white">
              <Building2 className="size-4" />
              <select className="bg-transparent text-xs font-medium outline-none" value={campusFilter} onChange={(e) => setCampusSel(e.target.value)}>
                <option value="" className="text-black">All Campuses</option>
                {CAMPUSES.map((c) => (
                  <option key={c} value={c} className="text-black">{c}</option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </section>

      {viewingOthers && (
        <section className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <Lock className="size-4 shrink-0" />
          <span>
            You are viewing {campusFilter ? <b>{campusFilter}</b> : <b>all campuses</b>}. You can only view the applications of other campuses.
            Only the applications of <b>{myCampus}</b> can be edited.
          </span>
        </section>
      )}

      <section className="grid grid-cols-4 gap-3">
        {stats.map((s) => (
          <div key={s.title} className={card + " flex items-center gap-3"}>
            <div className={"grid size-12 shrink-0 place-items-center rounded-full " + s.bg}>
              <s.icon className={"size-5 " + s.iconColor} />
            </div>
            <div>
              <h4 className="text-base font-semibold text-navy">{s.title}</h4>
              <div className="text-4xl font-bold text-navy">{s.value}</div>
            </div>
          </div>
        ))}
      </section>

      <section className="grid grid-cols-[1fr_1.3fr_1fr] gap-3">
        <div className={card}>
          <h3 className="mb-2 text-sm font-semibold text-navy">Application Status Overview</h3>
          <div className="flex items-center justify-around">
            <div className="grid size-24 place-items-center rounded-full" style={{ background: donutStyle }}>
              <span className="grid size-16 place-content-center rounded-full bg-white text-center text-[0.5rem]">
                Total Applications
                <b className="block text-base">{total}</b>
              </span>
            </div>
            {legend}
          </div>
        </div>

        <div className={card}>
          <h3 className="mb-2 text-sm font-semibold text-navy">Application by Grade</h3>
          <div className="flex h-28 items-end justify-around gap-1">
            {gradeBars.map((b, i) => (
              <div key={b.name} className="flex h-full flex-1 flex-col items-center justify-end">
                <span className="text-xs font-semibold">{b.value}</span>
                <div className="w-full rounded-t-md" style={{ height: (b.value / maxGrade) * 70 + "%", background: gradeColors[i % gradeColors.length] }} />
                <span className="mt-0.5 text-[0.5rem] text-slate-700">{b.short}</span>
              </div>
            ))}
          </div>
        </div>

        <div className={card}>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-navy">
            <Zap className="size-4" /> Quick Actions
          </h3>
          <div className="grid grid-cols-2 gap-2">
            {quick.map((q) => {
              const cls = "flex flex-col items-center justify-center gap-1 rounded-lg px-2 py-4 text-center text-[0.65rem] font-medium " + q.bg;
              return q.href ? (
                <Link key={q.name} href={q.href} className={cls}>
                  <q.icon className="size-5" />
                  {q.name}
                </Link>
              ) : (
                <button key={q.name} type="button" onClick={q.onClick} className={cls}>
                  <q.icon className="size-5" />
                  {q.name}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section className={card}>
        <div className="mb-2 flex items-center">
          <h3 className="mr-auto text-sm font-semibold text-navy">Recent Applications</h3>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="bg-blue-50">
            <tr>
              {["#", "Application ID", "Student Name", "Grade", "Application Date", "Status", "Action"].map((h) => (
                <th key={h} className="p-2 font-semibold text-navy">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr><td colSpan={7} className="p-3 text-center text-slate-700">No applications found.</td></tr>
            )}
            {visible.map((a, i) => (
              <tr key={a.id} className="border-b border-slate-100">
                <td className="p-2">{i + 1}</td>
                <td className="p-2 font-medium text-navy">{a.application_number || a.registration_number || "-"}</td>
                <td className="p-2">
                  <div className="flex items-center gap-2">
                    <span className="grid size-6 place-items-center rounded-full bg-blue-100 text-[0.6rem] text-navy">{a.name?.[0]}</span>
                    {a.name}
                  </div>
                </td>
                <td className="p-2">{a.grade}</td>
                <td className="p-2">{a.application_date || "-"}</td>
                <td className="p-2"><span className={"rounded-full px-2.5 py-0.5 " + (pill[a.status] || "bg-slate-100 text-slate-600")}>{a.status}</span></td>
                <td className="p-2">
                  <span className="flex items-center gap-3 text-brand">
                    <button type="button" onClick={() => openView(a)} aria-label="View application"><Eye className="size-4" /></button>
                                       {!canEdit(a) ? (
                      <span className="flex items-center gap-1 text-[0.65rem] text-slate-700"><Lock className="size-3" /> View only</span>
                    ) : isLocked(a) ? (
                      <span className="flex items-center gap-1 text-[0.65rem] text-slate-700"><Lock className="size-3" /> Locked</span>
                    ) : (
                      <span className="flex items-center gap-1">
                        <button type="button" onClick={() => openEdit(a)} aria-label="Edit application"><Pencil className="size-4" /></button>
                        {minsLeft(a) !== null && <small className="text-[0.6rem] text-slate-700">{minsLeft(a)}m left</small>}
                      </span>
                    )}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* View window */}
      {modal === "view" && active && viewTable && (
        <Modal title="Application Details" onClose={() => setModal(null)}>
          <div className="flex flex-col text-xs">
            {viewTable.header.map((h, i) => (
              <div key={h} className="flex justify-between gap-4 border-b border-slate-100 py-2 last:border-0">
                <span className="text-slate-700">{h}</span>
                <b className="text-right text-navy">{viewTable.rows[0][i] === "" ? "-" : viewTable.rows[0][i]}</b>
              </div>
            ))}
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setModal(null)} className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs text-navy">Close</button>
                        {canEdit(active) && !isLocked(active) && (
              <button type="button" onClick={() => openEdit(active)} className="rounded-lg bg-brand px-4 py-1.5 text-xs text-white">Edit</button>
            )}
          </div>
        </Modal>
      )}

      {/* Edit window */}
      {modal === "edit" && active && (
        <Modal title="Edit Application" onClose={() => setModal(null)}>
          <div className="grid grid-cols-2 gap-3 text-xs">
            {shownFields.map((f) => (
              <div key={f.key} className={f.key === "remarks" ? "col-span-2" : ""}>
                <label className="mb-1 block font-medium text-navy">{f.label}</label>
                {f.kind === "grade" ? (
                  <select className={field + " w-full"} value={editForm[f.key] ?? ""} onChange={(e) => setEditForm({ ...editForm, [f.key]: e.target.value })}>
                    <option value="">Select class</option>
                    {GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
                  </select>
                ) : f.kind === "campus" ? (
                  <select
                    className={field + " w-full"}
                    value={seeAll ? editForm[f.key] ?? "" : myCampus}
                    disabled={!seeAll}
                    onChange={(e) => setEditForm({ ...editForm, [f.key]: e.target.value })}
                  >
                    {seeAll && <option value="">Select campus</option>}
                    {editCampuses.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                ) : f.kind === "status" ? (
                  <select className={field + " w-full"} value={editForm[f.key] ?? "Pending"} onChange={(e) => setEditForm({ ...editForm, [f.key]: e.target.value })}>
                    {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                ) : (
                  <input
                    type={f.kind === "date" ? "date" : "text"}
                    className={field + " w-full"}
                    value={editForm[f.key] ?? ""}
                    onChange={(e) => setEditForm({ ...editForm, [f.key]: e.target.value })}
                  />
                )}
              </div>
            ))}
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setModal(null)} className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs text-navy">Cancel</button>
            <button type="button" onClick={saveEdit} disabled={busy} className="rounded-lg bg-brand px-4 py-1.5 text-xs text-white disabled:opacity-60">
              {busy ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </Modal>
      )}

      {/* Generate Report window */}
      {repOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4">
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-center gap-3">
              <BarChart3 className="size-6 text-brand" />
              <div className="mr-auto">
                <h3 className="text-xl font-bold text-navy">Admission Report</h3>
                <p className="text-xs text-slate-700">Choose options, then download every column of the applications.</p>
              </div>
              <button type="button" onClick={() => setRepOpen(false)} aria-label="Close"><X className="size-6 text-navy" /></button>
            </div>

            <div className="grid grid-cols-4 gap-3 text-xs">
              <div>
                <label className="mb-1 block font-medium text-navy">Campus</label>
                <select className={field + " w-full"} value={repCampus} onChange={(e) => setRCampus(e.target.value)}>
                  <option value="">All Campuses</option>
                  {CAMPUSES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium text-navy">Class</label>
                <select className={field + " w-full"} value={rGrade} onChange={(e) => setRGrade(e.target.value)}>
                  <option value="">All Classes</option>
                  {GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-medium text-navy">Status</label>
                <select className={field + " w-full"} value={rStatus} onChange={(e) => setRStatus(e.target.value)}>
                  <option value="">All Status</option>
                  <option value="Pending">Pending</option>
                  <option value="Approved">Approved</option>
                  <option value="Rejected">Rejected</option>
                </select>
              </div>
              <div />
              <div>
                <label className="mb-1 block font-medium text-navy">From date</label>
                <input type="date" className={field + " w-full"} value={rFrom} onChange={(e) => setRFrom(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block font-medium text-navy">To date</label>
                <input type="date" className={field + " w-full"} value={rTo} onChange={(e) => setRTo(e.target.value)} />
              </div>
            </div>

            <div className="mt-4 grid grid-cols-4 gap-3 text-center text-xs">
              <div className="rounded-lg bg-blue-50 p-3"><b className="block text-xl text-navy">{repList.length}</b>Total</div>
              <div className="rounded-lg bg-emerald-50 p-3"><b className="block text-xl text-emerald-700">{repAccepted}</b>Accepted</div>
              <div className="rounded-lg bg-orange-50 p-3"><b className="block text-xl text-orange-600">{repPending}</b>Pending</div>
              <div className="rounded-lg bg-red-50 p-3"><b className="block text-xl text-red-600">{repRejected}</b>Rejected</div>
            </div>

            <div className="mt-4 max-h-56 overflow-y-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-blue-50">
                  <tr>{["#", "Application ID", "Student Name", "Class", "Campus", "Date", "Status"].map((h) => <th key={h} className="p-2 font-semibold text-navy">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {repList.length === 0 && <tr><td colSpan={7} className="p-4 text-center text-slate-700">No applications match these options.</td></tr>}
                  {repList.slice(0, 50).map((a, i) => (
                    <tr key={a.id} className="border-b border-slate-100">
                      <td className="p-2">{i + 1}</td>
                      <td className="p-2 font-medium text-navy">{a.application_number || "-"}</td>
                      <td className="p-2">{a.name}</td>
                      <td className="p-2">{a.grade}</td>
                      <td className="p-2">{a.campus || "-"}</td>
                      <td className="p-2">{fmtDate(appDay(a)) || "-"}</td>
                      <td className="p-2"><span className={"rounded-full px-2.5 py-0.5 " + (pill[a.status] || "bg-slate-100 text-slate-600")}>{a.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {repList.length > 50 && <p className="mt-1 text-[0.65rem] text-slate-700">Preview shows the first 50. The downloaded file has all {repList.length}.</p>}

            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setRepOpen(false)} className="rounded-lg border border-slate-300 px-5 py-2 text-xs text-navy">Close</button>
              <button type="button" onClick={printReport} className="flex items-center gap-2 rounded-lg border border-slate-300 px-5 py-2 text-xs text-brand">
                <Printer className="size-4" /> Print / PDF
              </button>
              <button type="button" onClick={downloadReport} className="flex items-center gap-2 rounded-lg bg-brand px-5 py-2 text-xs text-white">
                <Download className="size-4" /> Download CSV
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}