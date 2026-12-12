"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useState, useEffect } from "react";
import Link from "next/link";
import { Search, Building2, GraduationCap, ArrowLeft, Printer, CheckCircle2, Pencil } from "lucide-react";
import { campuses } from "@/components/campusData";
import { supabase } from "@/components/supabaseClient";
import { GRADES, normGrade } from "@/components/gradeData";
import { ensureFees } from "@/components/feeGenerator";
import { isSpecial, SPECIAL_DISCOUNT } from "@/components/feeRules";
import { useProfile } from "@/components/profileContext";
import { buildCollectionRecord, needsTransactionId, transactionIdError } from "@/components/feeCollection";
import { splitPayment, statusAfter } from "@/components/feePayment";
import ChallanSheet, { ChallanData } from "@/components/ChallanSheet";
import { reserveChallanNumbers } from "@/components/challanNumbers";

const campusList = campuses.filter((c) => !/^\s*all\b/i.test(c.name));
const card = "rounded-xl bg-white p-4 shadow-sm";
const box = "flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy";
const input = "rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs outline-none";
const METHODS = ["Cash", "Bank Transfer", "EasyPaisa", "JazzCash", "Other"];
// NOTE: the "remarks" column must exist in the student_fees table, and "is_free" in the students table
const FEE_COLS = "id,student_id,student_name,grade,roll_no,campus,fee_type,period,amount,paid_amount,status,method,due_date,paid_date,receipt_no,remarks,created_at";
const STUDENT_COLS = "id,name,father_name,father,grade,section,roll_no,roll_number,campus,class_name,status,registration_number,is_free";
const SHOW_LIMIT = 100;

function sameText(a: unknown, b: unknown) {
  return String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
}
function money(n: number) {
  return "Rs. " + Math.round(n).toLocaleString("en-US");
}
function toISO(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function fmtDate(s: unknown) {
  const v = String(s ?? "").slice(0, 10);
  const d = new Date(v + "T12:00:00");
  return !v || isNaN(d.getTime()) ? "-" : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}
// the campus name with the correct spelling ("Badar Colony")
const campusText = (c: unknown) => String(c ?? "").replace(/bader/gi, "Badar");

const nameOf = (s: any) => String(s?.name ?? "Unnamed student");
const fatherOf = (s: any) => String(s?.father_name ?? s?.father ?? "");
const rollOf = (s: any) => String(s?.roll_number ?? s?.roll_no ?? "");
const amountOf = (r: any) => Number(r.amount || 0);
const paidOf = (r: any) => Number(r.paid_amount || 0);
const isPaid = (r: any) => String(r.status || "").toLowerCase() === "paid" || (amountOf(r) > 0 && paidOf(r) >= amountOf(r));
const pendingOf = (r: any) => (isPaid(r) ? 0 : Math.max(0, amountOf(r) - paidOf(r)));
const dateOf = (r: any) => String(r.due_date || r.created_at || "").slice(0, 10);

const isMonthly = (r: any) => /monthly|tuition/i.test(String(r.fee_type ?? ""));

// the month of a fee record, like "2026-12"
const monthKey = (r: any) => String(r.period || r.due_date || "").slice(0, 7);
// "Dec 2026" from "2026-12"
function ymText(ym: string) {
  const d = new Date(ym + "-01T12:00:00");
  return isNaN(d.getTime()) ? ym : d.toLocaleDateString("en-GB", { month: "short", year: "numeric" });
}

// the monthly fee saved on the student record (column "Monthly Fee" / monthly_fee / MonthlyFee ...)
const STUDENT_FEE_NAMES = ["monthlyfee", "monthlyfees", "tuitionfee", "feeamount", "fee", "fees"];
function studentFeeOf(s: any): number {
  if (!s) return 0;
  for (const name of STUDENT_FEE_NAMES) {
    for (const k of Object.keys(s)) {
      if (k.toLowerCase().replace(/[^a-z0-9]/g, "") === name) {
        const v = Number(s[k]);
        if (Number.isFinite(v) && v > 0) return v;
      }
    }
  }
  return 0;
}

// Admission is approved only when every Registration Fee and Annual Charges record is fully paid.
// "Examination Fee" is the old name of Annual Charges, so it is counted too.
const isApprovalFee = (r: any) => ["Registration Fee", "Annual Charges", "Examination Fee"].includes(r.fee_type);

// the 3 fees of a new admission: Registration Fee, Monthly Fee and Annual Charges
const isAdmissionFee = (r: any) => isMonthly(r) || isApprovalFee(r);
const isNewAdmissionStudent = (s: any) => String(s?.status || "").toLowerCase() === "new admission";

function monthLabel(r: any) {
  const ym = String(r.period || r.due_date || "").slice(0, 7);
  const d = new Date(ym + "-01T12:00:00");
  return isNaN(d.getTime()) ? "Monthly Fee" : d.toLocaleDateString("en-GB", { month: "short", year: "numeric" });
}
// name shown for a fee row on the challan: "Monthly Fee - Dec 2026"
function feeLabel(r: any) {
  return isMonthly(r) ? `Monthly Fee - ${monthLabel(r)}` : String(r.fee_type || "Fee");
}
// name shown in the fee table: only the month for a monthly fee (like "Dec 2026"), otherwise the fee type
function rowName(r: any) {
  return isMonthly(r) ? monthLabel(r) : String(r.fee_type || "Fee");
}

// ---------- the heads printed on the challan ----------
// When MORE than this many months are paid together, they are printed as ONE row (like "Jun - Dec 2026")
const COMPACT_AFTER = 6;
const MON_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function nextYm(ym: string) {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}
// ["2026-06","2026-07","2026-08"] -> "Jun - Aug 2026". Months that are not next to each other are written as separate parts.
function monthRangeText(yms: string[]) {
  const runs: string[][] = [];
  yms.forEach((ym) => {
    const last = runs[runs.length - 1];
    if (last && nextYm(last[last.length - 1]) === ym) last.push(ym);
    else runs.push([ym]);
  });
  return runs
    .map((run) => {
      const aY = Number(run[0].slice(0, 4));
      const aM = Number(run[0].slice(5, 7));
      const bY = Number(run[run.length - 1].slice(0, 4));
      const bM = Number(run[run.length - 1].slice(5, 7));
      if (run.length === 1) return `${MON_SHORT[aM - 1]} ${aY}`;
      if (aY === bY) return `${MON_SHORT[aM - 1]} - ${MON_SHORT[bM - 1]} ${bY}`;
      return `${MON_SHORT[aM - 1]} ${aY} - ${MON_SHORT[bM - 1]} ${bY}`;
    })
    .join(", ");
}
function challanHeads(rows: { row: any; amount: number }[]) {
  const monthly = rows.filter((x) => isMonthly(x.row));
  const validMonths = monthly.every((x) => /^\d{4}-\d{2}$/.test(monthKey(x.row)));
  // few months (or an unreadable month): one row per fee, as before
  if (monthly.length <= COMPACT_AFTER || !validMonths) {
    return rows.map((x) => ({ name: feeLabel(x.row), amount: x.amount }));
  }
  const yms = Array.from(new Set(monthly.map((x) => monthKey(x.row)))).sort();
  const monthlyTotal = monthly.reduce((t, x) => t + x.amount, 0);
  const out: { name: string; amount: number }[] = [];
  let added = false;
  rows.forEach((x) => {
    if (isMonthly(x.row)) {
      if (!added) {
        out.push({ name: `Monthly Fee (${monthRangeText(yms)})`, amount: monthlyTotal });
        added = true;
      }
    } else {
      out.push({ name: feeLabel(x.row), amount: x.amount });
    }
  });
  return out;
}

// Registration Fee first, then Monthly Fee, then Annual Charges
function typeRank(r: any) {
  if (/registration/i.test(String(r.fee_type ?? ""))) return 0;
  if (isMonthly(r)) return 1;
  return 2;
}

function statusLabel(r: any) {
  return isPaid(r) ? "Paid" : "Unpaid";
}
function statusPill(s: string) {
  if (s === "Paid") return "bg-emerald-100 text-emerald-700";
  if (s === "Unpaid") return "bg-red-100 text-red-600";
  if (s === "Partial") return "bg-sky-100 text-sky-700";
  return "bg-amber-100 text-amber-700";
}

// overall status of a student: Paid = nothing pending, Unpaid = something is still pending
function overall(paid: number, pending: number, n: number): "Paid" | "Unpaid" | null {
  if (!n) return null;
  // all fees paid = Paid. Anything still pending (even if part of it is paid) = Unpaid.
  return pending <= 0 ? "Paid" : "Unpaid";
}
function Pill({ status, months = 0 }: { status: string | null; months?: number }) {
  if (!status) return <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[0.65rem] text-slate-500">No Fee</span>;
  // an unpaid student shows how many months are pending, like "Unpaid (3 months)"
  const text = status === "Unpaid" && months > 0 ? `Unpaid (${months} ${months === 1 ? "month" : "months"})` : status;
  return <span className={"shrink-0 rounded-md px-2 py-0.5 text-[0.65rem] font-medium " + statusPill(status)}>{text}</span>;
}

// per-student totals: the monthly fee alone, and all 3 admission fees together
interface Sum {
  pm: number; // how many monthly fees are still pending
  paid: number;
  pending: number;
  n: number;
  aPaid: number;
  aPending: number;
  aN: number;
  remark: string; // the remark written on the pending fees of the student (like "will pay in February")
}
const emptySum = (): Sum => ({ pm: 0, paid: 0, pending: 0, n: 0, aPaid: 0, aPending: 0, aN: 0, remark: "" });
function addRow(c: Sum, r: any) {
  if (isMonthly(r)) {
    c.paid += paidOf(r);
    c.pending += pendingOf(r);
    c.n += 1;
    if (pendingOf(r) > 0) c.pm += 1;
  }
  if (isAdmissionFee(r)) {
    c.aPaid += paidOf(r);
    c.aPending += pendingOf(r);
    c.aN += 1;
    // the remark of a pending fee is shown with the student
    if (!c.remark && pendingOf(r) > 0 && String(r.remarks ?? "").trim()) c.remark = String(r.remarks).trim();
  }
}

// The payment that is waiting for the challan to be printed. NOTHING of it is saved in the database yet.
interface Draft {
  rows: { row: any; amount: number }[];
  total: number;
  remaining: number;
  partial: boolean;
  today: string;
  method: string;
  txnId: string;
  voucherNo: string; // "" until the user presses Print Challan for the first time
}

export default function CollectFee() {
  // who is logged in: every user can collect the fee of a student of ANY campus.
  // New fee records are created automatically only for the user's own campus (the admin: every campus).
  const { profile, isAdmin, campus: myCampus, can, canEditCampus } = useProfile();
  // a user of "All Campuses" (or the admin) works with every campus
  const seeAll = isAdmin || (!!profile && (!myCampus || /^all\b/i.test(myCampus)));

  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState("");

  const [term, setTerm] = useState("");
  // null = nothing picked yet, so the default is used (admin: All Campuses, campus user: own campus)
  const [fCampus, setFCampus] = useState<string | null>(null);
  const campusFilter = fCampus ?? (seeAll ? "" : myCampus);
  const [fClass, setFClass] = useState("");

  const [student, setStudent] = useState<any | null>(null);
  const [fees, setFees] = useState<any[]>([]);
  const [feesLoading, setFeesLoading] = useState(false);
  const [method, setMethod] = useState("Cash");
  const [txnId, setTxnId] = useState("");
  const [busy, setBusy] = useState(false);
  // the date the fee is received (default: today). It is saved in the database and printed on the challan.
  const [payDate, setPayDate] = useState(toISO(new Date()));
  // pending fees that the user UNTICKED (all pending fees are ticked by default)
  const [skipIds, setSkipIds] = useState<string[]>([]);
  const toggleSkip = (id: string) => setSkipIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const [error, setError] = useState("");
  const [structFee, setStructFee] = useState<number | null>(null);
  // the monthly fee saved on the picked student, and the advance months chosen in this screen
  const [studentFee, setStudentFee] = useState(0);
  const [extraMonths, setExtraMonths] = useState<string[]>([]);
  // "Add another month": month and year are chosen from two dropdowns
  const [addYear, setAddYear] = useState(String(new Date().getFullYear()));
  const [addMon, setAddMon] = useState("");
  const addYm = addMon ? `${addYear}-${addMon}` : "";
  const thisYear = new Date().getFullYear();
  // the month that is running now (like "2026-12"): its row is highlighted in the table
  const currentYm = toISO(new Date()).slice(0, 7);
  const yearOptions = Array.from({ length: 7 }, (_, i) => String(thisYear - 1 + i));
  const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  // ---- remarks ----
  // ONE remark for the pending fees of the student (for example "will pay in February").
  // It can be saved on its own with the "Save Remarks" button, without collecting any fee.
  // the remark of each pending month, typed in the Remarks column of the table (key = fee record id)
  const [rowRemarks, setRowRemarks] = useState<Record<string, string>>({});
  const [remarkBusy, setRemarkBusy] = useState(false);
  const [remarkMsg, setRemarkMsg] = useState("");
  // the small "Partial Payment" window: the user types how much of the selected fee is collected now
  // the admin chooses the campus where the fee is being received (a campus user always uses their own campus)
  const [recvCampus, setRecvCampus] = useState("");
  useEffect(() => {
    try {
      const v = window.localStorage.getItem("fee_received_at_campus");
      if (v) setRecvCampus(v);
    } catch {
      /* the choice is simply not remembered */
    }
  }, []);
  function chooseRecvCampus(v: string) {
    setRecvCampus(v);
    try {
      window.localStorage.setItem("fee_received_at_campus", v);
    } catch {
      /* ignore */
    }
  }
  const [partialOpen, setPartialOpen] = useState(false);
  const [partialAmt, setPartialAmt] = useState("");
  const [partialErr, setPartialErr] = useState("");
  // edit the name and father name of the student
  const [studentEditOpen, setStudentEditOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editFather, setEditFather] = useState("");
  const [editBusy, setEditBusy] = useState(false);

  // ---- the payment is saved only after the challan is printed ----
  const [draft, setDraft] = useState<Draft | null>(null);
  const [printStarted, setPrintStarted] = useState(false);
  const [askSave, setAskSave] = useState(false);
  const [done, setDone] = useState<{ total: number; approved: boolean; remaining: number } | null>(null);
  // "sheet" is the challan that is shown (preview) and printed
  const [sheet, setSheet] = useState<ChallanData | null>(null);
  // true while the challan is shown but the payment is not saved yet
  const previewing = !!draft && !done;
  // true for a New Admission student: all 3 fees are shown. It is set when the student is picked,
  // so the list does not change by itself after the admission gets approved.
  const [showAllFees, setShowAllFees] = useState(false);

  const [summary, setSummary] = useState<Record<string, Sum>>({});
  // at which campus each paid fee was collected, by receipt number
  const [collectedAt, setCollectedAt] = useState<Record<string, string>>({});

  // fee records are created automatically only for the user's own campus (the admin: every campus)
  const ownsStudent = (s: any) => seeAll || sameText(s?.campus, myCampus);
  // the picked student belongs to another campus
  const otherCampus = !!student && !ownsStudent(student);
  // the owner decides in Settings > Roles & Permissions: may this user collect fees, and in which campuses
  const canCollect = !!student && canEditCampus("fees.collect", student.campus);
  const viewOnly = !can("fees.collect", "edit");

  // load ALL students of ALL campuses (the database returns at most 1000 rows per request, so read in pages)
  useEffect(() => {
    async function load() {
      const all: any[] = [];
      for (let p = 0; p < 30; p++) {
        const { data, error: err } = await supabase
          .from("students")
          .select(STUDENT_COLS)
          .order("name")
          .range(p * 1000, p * 1000 + 999);
        if (err) {
          setLoadErr(err.message);
          break;
        }
        all.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      setStudents(all);
      setLoading(false);
    }
    load();
  }, []);

  // light summary of every student's fees, used for the Paid / Unpaid tag and the remark in the list
  useEffect(() => {
    async function loadSummary() {
      const m: Record<string, Sum> = {};
      for (let p = 0; p < 50; p++) {
        const { data, error: err } = await supabase
          .from("student_fees")
          .select("student_id,student_name,fee_type,amount,paid_amount,status,remarks")
          .range(p * 1000, p * 1000 + 999);
        if (err) break;
        (data || []).filter(isAdmissionFee).forEach((r: any) => {
          const k = r.student_id ? String(r.student_id) : "n:" + String(r.student_name ?? "").trim().toLowerCase();
          addRow(m[k] || (m[k] = emptySum()), r);
        });
        if (!data || data.length < 1000) break;
      }
      setSummary(m);
    }
    loadSummary();
  }, []);
  const statusOfStudent = (s: any) => {
    const c = summary[String(s.id)] ?? summary["n:" + nameOf(s).trim().toLowerCase()];
    if (!c) return null;
    // a New Admission student is judged by all 3 fees, everyone else by the monthly fee
    return isNewAdmissionStudent(s) ? overall(c.aPaid, c.aPending, c.aN) : overall(c.paid, c.pending, c.n);
  };
  // how many monthly fees of a student are still pending (for the Unpaid tag in the list)
  const pendingMonthsOfStudent = (s: any) => {
    const c = summary[String(s.id)] ?? summary["n:" + nameOf(s).trim().toLowerCase()];
    return c ? c.pm : 0;
  };
  // the remark written on the pending fees of a student (shown under the student in the list)
  const remarkOfStudent = (s: any) => {
    const c = summary[String(s.id)] ?? summary["n:" + nameOf(s).trim().toLowerCase()];
    return c ? c.remark : "";
  };

  // After the print window closes, ask if the challan was really printed. Only then the payment is saved.
  useEffect(() => {
    if (!printStarted || done) return;
    const onAfterPrint = () => setAskSave(true);
    window.addEventListener("afterprint", onAfterPrint);
    return () => window.removeEventListener("afterprint", onAfterPrint);
  }, [printStarted, done]);

  const q = term.trim().toLowerCase();
  const filtered = students.filter(
    (s) =>
      (!q || [nameOf(s), fatherOf(s), rollOf(s), String(s.registration_number ?? "")].some((v) => v.toLowerCase().includes(q))) &&
      (!campusFilter || sameText(s.campus, campusFilter)) &&
      (!fClass || s.grade === fClass)
  );

  async function loadFees(s: any) {
    setFeesLoading(true);
    const [a, b] = await Promise.all([
      supabase.from("student_fees").select(FEE_COLS).eq("student_id", s.id),
      // fee rows that were typed in by hand and have no student_id are matched by name
      supabase.from("student_fees").select(FEE_COLS).is("student_id", null).eq("student_name", nameOf(s)),
    ]);
    if (a.error) setError(a.error.message);
    const rows = [...(a.data || []), ...(b.data || [])].sort((x: any, y: any) => (dateOf(x) < dateOf(y) ? -1 : 1));
    setFees(rows);
    const rm: Record<string, string> = {};
    rows.forEach((r: any) => {
      if (String(r.remarks ?? "").trim()) rm[String(r.id)] = String(r.remarks).trim();
    });
    setRowRemarks(rm);
    const sum = emptySum();
    rows.forEach((r: any) => addRow(sum, r));
    setSummary((prev) => ({ ...prev, [String(s.id)]: sum }));
    await loadCollectedAt(rows);
    setFeesLoading(false);
    return rows;
  }

  // at which campus each paid fee was collected (from the collection records, by receipt number)
  async function loadCollectedAt(rows: any[]) {
    const receipts = Array.from(new Set(rows.filter((r) => paidOf(r) > 0 && r.receipt_no).map((r) => String(r.receipt_no))));
    if (receipts.length === 0) {
      setCollectedAt({});
      return;
    }
    const { data } = await supabase.from("fee_collections").select("receipt_no,collected_campus").in("receipt_no", receipts);
    const m: Record<string, string> = {};
    (data || []).forEach((c: any) => {
      if (c.receipt_no && c.collected_campus) m[String(c.receipt_no)] = String(c.collected_campus);
    });
    setCollectedAt(m);
  }

  async function loadStructure(s: any) {
    const { data } = await supabase.from("fee_structure").select("monthly_fee").eq("grade", normGrade(s.grade)).maybeSingle();
    setStructFee(data ? Number(data.monthly_fee) || 0 : null);
  }

  // the monthly fee that was saved on the student record
  async function loadStudentFee(s: any) {
    const { data } = await supabase.from("students").select("*").eq("id", s.id).maybeSingle();
    const fee = studentFeeOf(data);
    setStudentFee(fee);
    return { fee, special: isSpecial(String(data?.special_category ?? "")) };
  }

  // unpaid monthly fee records (nothing paid yet) are corrected to the fee saved on the student record
  async function syncMonthlyAmounts(s: any, rows: any[], fee: number) {
    const wrong = rows.filter((r) => isMonthly(r) && !isPaid(r) && paidOf(r) === 0 && amountOf(r) !== fee);
    if (wrong.length === 0) return;
    const { error: upErr } = await supabase
      .from("student_fees")
      .update({ amount: fee })
      .in("id", wrong.map((r) => r.id));
    if (upErr) {
      setError("Could not correct the monthly fee amount: " + upErr.message);
      return;
    }
    await loadFees(s);
  }

  async function pick(s: any) {
    setStudent(s);
    setError("");
    setDone(null);
    setDraft(null);
    setPrintStarted(false);
    setAskSave(false);
    setSheet(null);
    setStructFee(null);
    setStudentFee(0);
    setExtraMonths([]);
    setSkipIds([]);
    setRowRemarks({});
    setRemarkMsg("");
    setStudentEditOpen(false);
    setPayDate(toISO(new Date()));
    setAddMon("");
    setTxnId("");
    setShowAllFees(isNewAdmissionStudent(s));
    // a Free student has no fees at all: no fee record is created or loaded
    if (s.is_free) {
      setFees([]);
      setFeesLoading(false);
      return;
    }
    // new fee records are created only for the user's own campus (another campus can only be collected)
    if (ownsStudent(s)) await ensureFees(s);
    const [rows, , sf] = await Promise.all([loadFees(s), loadStructure(s), loadStudentFee(s)]);
    // special category students are skipped: their concession is already adjusted in their fee records
    if (sf.fee > 0 && !sf.special && canEditCampus("fees.collect", s.campus)) {
      await syncMonthlyAmounts(s, rows, sf.fee);
    }
  }

  // ---------- Edit the student (name and father name) ----------
  function openStudentEdit() {
    if (!student) return;
    setEditName(nameOf(student));
    setEditFather(fatherOf(student));
    setStudentEditOpen(true);
  }

  async function saveStudent() {
    if (!student) return;
    const n = editName.trim();
    const f = editFather.trim();
    if (!n) return setError("The student name cannot be empty.");
    setError("");
    setEditBusy(true);
    const oldName = nameOf(student);
    const { error: e1 } = await supabase.from("students").update({ name: n, father_name: f }).eq("id", student.id);
    if (e1) {
      setEditBusy(false);
      return setError("Could not update the student: " + e1.message);
    }
    // the fee records keep the student name too, so keep them in step
    await supabase.from("student_fees").update({ student_name: n }).eq("student_id", student.id);
    await supabase.from("student_fees").update({ student_name: n }).is("student_id", null).eq("student_name", oldName);
    const updated = { ...student, name: n, father_name: f };
    setStudent(updated);
    setStudents((prev) => prev.map((x) => (String(x.id) === String(student.id) ? updated : x)));
    await loadFees(updated);
    setStudentEditOpen(false);
    setEditBusy(false);
  }

  // the fee of one month: the student's own monthly fee, or the Fee Structure if the student has none
  const monthFee = studentFee > 0 ? studentFee : structFee || 0;

  // advance months (not saved yet): they get a real record only when the fee is collected
  const existingMonths = new Set(fees.filter(isMonthly).map(monthKey));
  const virtualRows = extraMonths
    .filter((ym) => !existingMonths.has(ym))
    .map((ym) => ({
      id: "new-" + ym,
      virtual: true,
      fee_type: "Monthly Fee",
      period: ym,
      due_date: ym + "-10",
      amount: monthFee,
      paid_amount: 0,
      status: "Pending",
    }));

  function addMonth() {
    setError("");
    if (!/^\d{4}-\d{2}$/.test(addYm)) return setError("Please choose a month first.");
    if (monthFee <= 0) return setError("The monthly fee of this student is not set, so a month cannot be added.");
    const exists = fees.find((r) => isMonthly(r) && monthKey(r) === addYm);
    if (exists) return setError(`The fee of ${ymText(addYm)} already exists (${statusLabel(exists)}).`);
    if (extraMonths.includes(addYm)) return setError(`${ymText(addYm)} is already added.`);
    setExtraMonths((p) => [...p, addYm].sort());
    setAddMon("");
  }

  // New Admission student: all 3 fees. Any other student: only the Monthly Fee.
  const shown = [...fees, ...virtualRows]
    .filter((r) => (showAllFees ? isAdmissionFee(r) : isMonthly(r)))
    .sort((x, y) => typeRank(x) - typeRank(y) || (dateOf(x) < dateOf(y) ? -1 : 1));
  const allUnpaid = shown.filter((r) => pendingOf(r) > 0);
  // only the ticked fees are collected
  const unpaid = allUnpaid.filter((r) => !skipIds.includes(String(r.id)));
  const payTotal = unpaid.reduce((t, r) => t + pendingOf(r), 0);
  const totalPending = allUnpaid.reduce((t, r) => t + pendingOf(r), 0);
  const totalPaid = shown.reduce((t, r) => t + paidOf(r), 0);
  const corePaid = totalPaid;
  const corePending = totalPending;
  const coreFees = shown;
  // the remark that is already saved on the pending fees of the picked student
  const savedRemark = allUnpaid.map((r) => String(r.remarks ?? "").trim()).find(Boolean) || "";

  // ---------- Save the remarks of the pending months on their own (no fee is collected) ----------
  async function saveRemarks() {
    if (!student) return;
    if (!canCollect) return setError("You do not have permission to change this student.");
    // the pending months that are saved in the database (an advance month that is not saved yet has no record)
    const rowsToSave = allUnpaid.filter((r) => !r.virtual);
    if (rowsToSave.length === 0) return setError("This student has no pending fee to write a remark on.");
    setError("");
    setRemarkMsg("");
    setRemarkBusy(true);
    let changed = 0;
    for (const r of rowsToSave) {
      const text = (rowRemarks[String(r.id)] ?? "").trim();
      if (text === String(r.remarks ?? "").trim()) continue;
      const { error: rmErr } = await supabase
        .from("student_fees")
        .update({ remarks: text || null })
        .eq("id", r.id);
      if (rmErr) {
        setRemarkBusy(false);
        return setError("Could not save the remarks: " + rmErr.message);
      }
      changed++;
    }
    // read the fees again, so the remarks also show in the student list
    await loadFees(student);
    setRemarkMsg(changed > 0 ? "Remarks saved." : "No change to save.");
    setRemarkBusy(false);
  }

  // the checks that are the same for the full and the partial payment, then the challan preview
  function startCollect(customTotal?: number) {
    if (seeAll && !recvCampus) return setError("Please choose the campus where you are receiving this fee (Received At).");
    const txnErr = transactionIdError(method, txnId);
    if (txnErr) return setError(txnErr);
    if (!payDate || payDate > toISO(new Date())) return setError("Please choose a valid payment date (it cannot be in the future).");
    setError("");
    preparePreview(customTotal);
  }

  function openPartial() {
    setError("");
    setPartialErr("");
    setPartialAmt(String(payTotal));
    setPartialOpen(true);
  }

  // OK in the Partial Payment window
  function confirmPartial() {
    const amt = Number(partialAmt);
    if (!Number.isFinite(amt) || amt <= 0) return setPartialErr("Please type the amount to collect.");
    if (!Number.isInteger(amt)) return setPartialErr("Please type a whole amount (no decimals).");
    if (amt > payTotal) return setPartialErr(`The amount cannot be more than the selected total (${money(payTotal)}).`);
    setPartialErr("");
    setPartialOpen(false);
    startCollect(amt);
  }

  // ---------- Step 1: show the challan. NOTHING is saved yet. ----------
  async function preparePreview(customTotal?: number) {
    setError("");
    if (!student) return;
    if (!canCollect) return setError("You do not have permission to collect the fee of this student.");
    const txnErr = transactionIdError(method, txnId);
    if (txnErr) return setError(txnErr);
    if (unpaid.length === 0) return setError(showAllFees ? "This student has no pending fees." : "This student has no pending monthly fee.");
    // the full amount of the ticked fees is collected
    // a partial payment collects only the amount typed in the Partial Payment window
    const split = splitPayment(unpaid.map(pendingOf), customTotal ?? payTotal);
    if (!split.ok) return setError(split.error);
    setBusy(true);
    const today = /^\d{4}-\d{2}-\d{2}$/.test(payDate) ? payDate : toISO(new Date());
    const rows = unpaid.map((r, i) => ({ row: r, amount: split.pays[i] })).filter((x) => x.amount > 0);
    const total = rows.reduce((t, x) => t + x.amount, 0);

    // read the student only (nothing is written)
    const { data: full } = await supabase.from("students").select("*").eq("id", student.id).maybeSingle();
    const st = full || student;
    const category = String(st.special_category ?? "");

    setDraft({ rows, total, remaining: split.remaining, partial: split.partial, today, method, txnId, voucherNo: "" });
    setPrintStarted(false);
    setSheet({
      no: "On print",
      studentName: nameOf(st),
      registrationNo: String(st.registration_number ?? student.registration_number ?? ""),
      rollNo: "",
      className: normGrade(st.grade),
      section: String(st.section ?? student.section ?? ""),
      fatherName: fatherOf(st),
      campusLabel: String(st.campus ?? ""),
      dueDate: String(rows[0].row.due_date || today).slice(0, 10),
      // more than 6 months are printed as one row, like "Monthly Fee (Jun - Dec 2026)"
      heads: challanHeads(rows),
      total,
      special: isSpecial(category) ? { category, concession: Number(st.concession) || SPECIAL_DISCOUNT } : null,
      balance: split.remaining > 0 ? split.remaining : undefined,
      paidDate: today,
    });
    setBusy(false);
  }

  function cancelPreview() {
    setDraft(null);
    setSheet(null);
    setPrintStarted(false);
    setAskSave(false);
    setError("");
  }

  // ---------- Step 2: print the challan (the voucher number is taken once, and kept for every re-print) ----------
  async function printNow() {
    if (!draft) return;
    setError("");
    let vno = draft.voucherNo;
    if (!vno) {
      try {
        vno = (await reserveChallanNumbers(1))[0];
      } catch (e) {
        return setError("Could not create the voucher number: " + (e instanceof Error ? e.message : String(e)));
      }
      setDraft((d) => (d ? { ...d, voucherNo: vno } : d));
      setSheet((s) => (s ? { ...s, no: vno } : s));
    }
    setPrintStarted(true);
    setTimeout(() => window.print(), 400); // lets the voucher number appear on the challan first
  }

  // ---------- Step 3: the challan is printed, so now the payment is saved ----------
  async function savePayment() {
    if (!student || !draft) return;
    setError("");
    setAskSave(false);
    setBusy(true);
    const { today, method: payMethod, txnId: payTxn, partial, remaining, total } = draft;
    let { voucherNo } = draft;
    let rowsToPay = draft.rows;
    const no = "FT-" + Date.now().toString().slice(-7);

    // the remark written in the remarks box is saved on the fees that are paid now
    const remarkTexts = rowsToPay.map((x) => (rowRemarks[String(x.row.id)] ?? "").trim());
    const oldRemarks = rowsToPay.map((x) => String(x.row.remarks ?? "").trim());

    // 2) the advance months that really get money now are saved as real fee records
    const createdByMonth = new Map<string, any>();
    const newOnes = rowsToPay.filter((x) => x.row.virtual);
    if (newOnes.length > 0) {
      const { data: created, error: insErr } = await supabase
        .from("student_fees")
        .insert(
          newOnes.map((x) => ({
            student_id: student.id,
            student_name: nameOf(student),
            grade: student.grade ?? null,
            roll_no: rollOf(student) || null,
            campus: student.campus ?? null,
            fee_type: "Monthly Fee",
            period: x.row.period,
            amount: amountOf(x.row),
            paid_amount: 0,
            status: "Pending",
            due_date: x.row.due_date,
          }))
        )
        .select(FEE_COLS);
      if (insErr || !created) {
        setBusy(false);
        return setError("Could not create the fee of the new month: " + (insErr?.message || "unknown error"));
      }
      created.forEach((c: any) => createdByMonth.set(monthKey(c), c));
      rowsToPay = rowsToPay.map((x) => (x.row.virtual ? { row: createdByMonth.get(monthKey(x.row)) ?? x.row, amount: x.amount } : x));
      setExtraMonths((prev) => prev.filter((ym) => !createdByMonth.has(ym)));
    }

    // 3) The database function saves the payment and writes the income into the ledger of the student's campus.
    const { data: res, error: rpcErr } = await supabase.rpc("collect_student_fees_split", {
      p_fee_ids: rowsToPay.map((x) => String(x.row.id)),
      p_pays: rowsToPay.map((x) => x.amount),
      p_statuses: rowsToPay.map((x) => String(statusAfter(amountOf(x.row), paidOf(x.row) + x.amount))),
      p_method: payMethod,
      p_receipt_no: no,
      p_paid_date: today,
      p_description: `${showAllFees ? "Admission Fees" : "Monthly Fee"} Received - ${nameOf(student)} (${student.grade || "-"})${partial ? " - part payment" : ""}`,
    });
    if (rpcErr) {
      setBusy(false);
      await loadFees(student);
      return setError("Could not save: " + rpcErr.message);
    }
    const saved = Number((res as any)?.saved ?? 0);
    if (saved < rowsToPay.length) {
      setBusy(false);
      setError(`Only ${saved} of ${rowsToPay.length} fees were saved. Please open the student again and check the fees.`);
      await loadFees(student);
      return;
    }

    // 3b) the remarks are saved on the fee records
    for (let i = 0; i < rowsToPay.length; i++) {
      if (remarkTexts[i] === oldRemarks[i]) continue;
      const { error: rmErr } = await supabase
        .from("student_fees")
        .update({ remarks: remarkTexts[i] || null })
        .eq("id", rowsToPay[i].row.id);
      if (rmErr) {
        setError("Fee was collected, but the remarks could not be saved: " + rmErr.message);
        break;
      }
    }

    // read the fees again
    const fresh = await loadFees(student);

    // record who took the fee and at which campus (shown, read-only, in Fee Management)
    if (profile) {
      const { error: collectErr } = await supabase.from("fee_collections").insert(
        buildCollectionRecord({
          receiptNo: no,
          student,
          profile,
          heads: rowsToPay.map((x) => ({ name: feeLabel(x.row), amount: x.amount })),
          total,
          method: payMethod,
          paidDate: today,
          transactionId: payTxn,
          collectedCampus: seeAll ? recvCampus : undefined,
        })
      );
      if (collectErr) setError("Fee was collected, but the collection record could not be saved: " + collectErr.message);
    }

    // the campus where the fee was just collected is shown in the table
    await loadCollectedAt(fresh);

    // The admission is approved only when ALL Registration Fee and Annual Charges records are fully paid.
    let approved = false;
    if (isNewAdmissionStudent(student)) {
      const { data: ok, error: apErr } = await supabase.rpc("approve_admission_if_paid", { p_student_id: String(student.id) });
      if (apErr) setError("Payment saved, but the admission could not be approved: " + apErr.message);
      else if (ok === true) {
        approved = true;
        const updated = { ...student, status: "Active" };
        setStudent(updated);
        setStudents((prev) => prev.map((x) => (x.id === student.id ? updated : x)));
      }
    }

    // safety: the voucher number should already exist because the challan was printed
    if (!voucherNo) {
      try {
        voucherNo = (await reserveChallanNumbers(1))[0];
        setSheet((s) => (s ? { ...s, no: voucherNo } : s));
      } catch {
        /* the payment is saved; the number can be seen in Fee Management */
      }
    }

    setDone({ total, approved, remaining });
    setDraft(null);
    setPrintStarted(false);
    setSkipIds([]);
    setTxnId("");
    setBusy(false);
  }

  return (
    <div className="flex flex-col gap-3 p-5">
      {/* print only the challan (School Copy + Student Copy), not the rest of the page.
          If the 2 copies look cramped, change "landscape" to "portrait". */}
      <style>{`
        @page { size: A4 landscape; margin: 6mm; }
        @media print {
          body * { visibility: hidden !important; }
          #collect-sheet, #collect-sheet * { visibility: visible !important; }
          #collect-sheet { position: absolute; left: 0; top: 0; width: 100%; }
          * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>

      <section className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-navy">Collect Fee</h1>
          <p className="text-sm text-brand">Select a student, then record the fee payment.</p>
        </div>
        <Link href="/fee-management" className={box + " shadow-sm hover:bg-blue-50"}>
          <ArrowLeft className="size-4 text-brand" /> Back to Fee Management
        </Link>
      </section>

      <section className="grid grid-cols-[380px_1fr] items-start gap-3">
        {/* Students list */}
        <div className={card}>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-semibold text-navy">Students</h3>
            <span className="text-xs text-muted">{loading ? "Loading..." : `${filtered.length} of ${students.length}`}</span>
          </div>
          <div className={box + " mb-2"}>
            <Search className="size-4 text-brand" />
            <input
              className="w-full bg-transparent text-xs outline-none"
              placeholder="Search by name, father or registration no..."
              value={term}
              onChange={(e) => setTerm(e.target.value)}
            />
          </div>
          <div className="mb-3 grid grid-cols-2 gap-2">
            <div className={box}>
              <Building2 className="size-4 shrink-0 text-brand" />
              {/* every user gets the dropdown; a campus user starts on their own campus */}
              <select className="w-full bg-transparent text-xs outline-none" value={campusFilter} onChange={(e) => setFCampus(e.target.value)}>
                <option value="">All Campuses</option>
                {campusList.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
              </select>
            </div>
            <div className={box}>
              <GraduationCap className="size-4 shrink-0 text-brand" />
              <select className="w-full bg-transparent text-xs outline-none" value={fClass} onChange={(e) => setFClass(e.target.value)}>
                <option value="">All Classes</option>
                {GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </div>
          </div>
          {loadErr && <div className="mb-2 text-xs text-red-600">Could not load students: {loadErr}</div>}
          <div className="max-h-[62vh] overflow-y-auto rounded-lg border border-slate-200">
            {!loading && filtered.length === 0 && <div className="p-4 text-center text-xs text-muted">No students found.</div>}
            {filtered.slice(0, SHOW_LIMIT).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => pick(s)}
                className={"block w-full border-b border-slate-100 px-3 py-2 text-left text-xs hover:bg-blue-50 " + (student && String(student.id) === String(s.id) ? "bg-blue-50" : "")}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-medium text-navy">
                    {nameOf(s)}
                    {fatherOf(s) ? <span className="font-normal text-muted"> | Father: {fatherOf(s)}</span> : null}
                  </span>
                  {s.is_free ? (
                    <span className="shrink-0 rounded-md bg-violet-100 px-2 py-0.5 text-[0.65rem] font-medium text-violet-700">Free</span>
                  ) : (
                    <Pill status={statusOfStudent(s)} months={pendingMonthsOfStudent(s)} />
                  )}
                </span>
                <span className="text-muted">
                  {s.grade || "Class -"}
                  {s.section ? " - " + s.section : ""}
                  {s.registration_number ? " | Reg " + s.registration_number : ""}
                  {s.campus ? " | " + s.campus : ""}
                </span>
                {/* the remark written for the pending fees of this student */}
                {!s.is_free && remarkOfStudent(s) && (
                  <span className="mt-0.5 block text-[0.68rem] font-medium text-amber-700">Remarks: {remarkOfStudent(s)}</span>
                )}
              </button>
            ))}
            {filtered.length > SHOW_LIMIT && <div className="p-2 text-center text-[0.7rem] text-muted">Showing the first {SHOW_LIMIT}. Type a name or choose a class to narrow the list.</div>}
          </div>
        </div>

        {/* Fee panel */}
        <div className="flex flex-col gap-3">
          {!student || student.is_free ? (
            <div className="rounded-xl bg-white p-12 text-center text-sm text-muted shadow-sm">
              {student?.is_free ? (
                <div>
                  <b className="block text-xl text-navy">{nameOf(student)}</b>
                  <span className="mt-1 block text-xs text-muted">
                    Reg No: {student.registration_number || "-"} | {student.grade || "-"}
                    {student.section ? " - " + student.section : ""} | {student.campus || "-"}
                  </span>
                  <span className="mt-4 inline-block rounded-lg bg-emerald-50 px-5 py-3 text-base font-semibold text-emerald-700">
                    Free student, has no fees.
                  </span>
                </div>
              ) : loading ? (
                "Loading students..."
              ) : (
                "Choose a student from the list to collect a fee."
              )}
            </div>
          ) : (
            <>
              <div className={card + " flex flex-wrap items-center justify-between gap-3"}>
                <div>
                  <h2 className="flex items-center gap-2 text-xl font-bold text-navy">
                    {nameOf(student)}
                    {!feesLoading && (
                      <Pill status={overall(corePaid, corePending, coreFees.length)} months={allUnpaid.filter(isMonthly).length} />
                    )}
                  </h2>
                  <p className="text-xs text-muted">
                    Father: {fatherOf(student) || "-"}
                    {student.registration_number ? " | Reg No: " + student.registration_number : ""}
                    {" | "}
                    {student.grade || "Class -"}
                    {student.section ? " - Section " + student.section : ""} | {student.campus || "No campus"}
                  </p>
                  {/* the saved remark of the pending fees */}
                  {savedRemark && <p className="mt-0.5 text-xs font-medium text-amber-700">Remarks: {savedRemark}</p>}
                  {canCollect && !previewing && !studentEditOpen && (
                    <button type="button" onClick={openStudentEdit} className="mt-1 flex items-center gap-1 text-xs font-medium text-brand hover:underline">
                      <Pencil className="size-3" /> Edit Student Name / Father Name
                    </button>
                  )}
                </div>
                <div className="flex gap-4 text-xs">
                  <div><span className="block text-muted">Paid</span><b className="text-base text-emerald-600">{money(totalPaid)}</b></div>
                  <div>
                    <span className="block text-muted">Pending</span>
                    <b className="text-base text-red-500">{money(totalPending)}</b>
                    {allUnpaid.filter(isMonthly).length > 0 && (
                      <span className="block text-[0.7rem] text-red-500">
                        {allUnpaid.filter(isMonthly).length} {allUnpaid.filter(isMonthly).length === 1 ? "month" : "months"} pending
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* edit the name and father name of the student */}
              {studentEditOpen && (
                <div className={card + " flex flex-wrap items-end gap-3"}>
                  <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs text-navy">Student Name
                    <input className={input + " py-2 text-sm"} value={editName} onChange={(e) => setEditName(e.target.value)} />
                  </label>
                  <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs text-navy">Father Name
                    <input className={input + " py-2 text-sm"} value={editFather} onChange={(e) => setEditFather(e.target.value)} />
                  </label>
                  <button type="button" disabled={editBusy} onClick={saveStudent} className="rounded-lg bg-brand px-5 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">
                    {editBusy ? "Saving..." : "Save"}
                  </button>
                  <button type="button" disabled={editBusy} onClick={() => setStudentEditOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-navy hover:bg-slate-50 disabled:opacity-50">
                    Cancel
                  </button>
                </div>
              )}

              {/* a student of another campus: the fee can be collected, the income goes to that campus */}
              {otherCampus && canCollect && (
                <div className="flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-800">
                  <Building2 className="size-4 shrink-0" />
                  <span>
                    This student belongs to <b>{student.campus || "another campus"}</b>. You can collect the fee, and the income is recorded in the ledger of that campus.
                  </span>
                </div>
              )}
              {!canCollect && (
                <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  <Building2 className="size-4 shrink-0" />
                  <span>
                    {viewOnly ? (
                      "You can only view the fees. You do not have permission to collect them."
                    ) : (
                      <>This student belongs to <b>{student.campus || "another campus"}</b>. You can collect the fees of your own campus only.</>
                    )}
                  </span>
                </div>
              )}

              <div className={card}>
                <h3 className="mb-3 flex items-center gap-2 text-base font-semibold text-navy">
                  {showAllFees ? "Admission Fees" : "Monthly Fee"}
                  {showAllFees && <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[0.65rem] font-medium text-violet-700">New Admission</span>}
                </h3>

                {feesLoading ? (
                  <div className="p-6 text-center text-xs text-muted">Loading fee...</div>
                ) : (
                  <>
                    <div className="mb-3 grid grid-cols-2 gap-3 rounded-lg bg-sky-50 p-3 text-xs">
                      <div>
                        <span className="block text-muted">Class</span>
                        <b className="text-sm text-navy">{normGrade(student.grade) || "-"}</b>
                      </div>
                      <div>
                        <span className="block text-muted">Monthly Fee{studentFee > 0 ? "" : " (Fee Structure)"}</span>
                        <b className="text-sm text-navy">{monthFee > 0 ? money(monthFee) : "Not set"}</b>
                      </div>
                    </div>

                    {shown.length === 0 ? (
                      <div className="p-6 text-center text-xs text-muted">
                        {otherCampus
                          ? "No fee record for this student yet. The fee records of another campus are created by that campus."
                          : showAllFees
                          ? "No fee records found for this new admission student."
                          : structFee === null || structFee === 0
                          ? `Monthly Fee of ${normGrade(student.grade) || "this class"} is not set. Set it in Fee Management > Fee Structure.`
                          : "No monthly fee record for this student."}
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="bg-blue-50 text-brand">
                              {["", "Fee Month", "Amount", "Payment Date", "Campus", "Status", "Remarks"].map((h) => <th key={h || "tick"} className="whitespace-nowrap px-2 py-1.5 font-normal">{h}</th>)}
                            </tr>
                          </thead>
                          <tbody>
                            {shown.map((r) => (
                              <tr key={r.id} className={"border-b " + (isMonthly(r) && monthKey(r) === currentYm ? "border-amber-300 bg-amber-100/70 font-semibold" : "border-slate-100")}>
                                <td className="px-2 py-2">
                                  {canCollect && pendingOf(r) > 0 ? (
                                    <input
                                      type="checkbox"
                                      disabled={previewing}
                                      className="size-4 cursor-pointer accent-blue-600"
                                      checked={!skipIds.includes(String(r.id))}
                                      onChange={() => toggleSkip(String(r.id))}
                                    />
                                  ) : null}
                                </td>
                                <td className="px-2 py-2">
                                  {rowName(r)}
                                  {isMonthly(r) && monthKey(r) === currentYm && (
                                    <span className="ml-1 rounded-full bg-amber-500 px-1.5 py-0.5 text-[0.6rem] font-medium text-white">Current</span>
                                  )}
                                  {r.virtual && <span className="ml-1 rounded-full bg-violet-100 px-1.5 py-0.5 text-[0.6rem] text-violet-700">Advance</span>}
                                  {r.virtual && !previewing && (
                                    <button
                                      type="button"
                                      title="Remove this month"
                                      onClick={() => setExtraMonths((p) => p.filter((x) => x !== monthKey(r)))}
                                      className="ml-2 text-red-500 hover:text-red-700"
                                    >
                                      ✕
                                    </button>
                                  )}
                                </td>
                                <td className="px-2 py-2">
                                  {money(amountOf(r))}
                                  {paidOf(r) > 0 && pendingOf(r) > 0 && (
                                    <span className="block text-[0.65rem] text-red-500">Pending {money(pendingOf(r))}</span>
                                  )}
                                </td>
                                <td className="whitespace-nowrap px-2 py-2">{paidOf(r) > 0 && r.paid_date ? fmtDate(r.paid_date) : "-"}</td>
                                <td className="px-2 py-2">
                                  {paidOf(r) > 0 ? campusText(collectedAt[String(r.receipt_no)] || (r.receipt_no ? r.campus : "")) || "-" : "-"}
                                </td>
                                <td className="px-2 py-2"><span className={"rounded-md px-2 py-0.5 " + statusPill(statusLabel(r))}>{statusLabel(r)}</span></td>
                                <td className="px-2 py-2 text-slate-700">
                                  {canCollect && pendingOf(r) > 0 ? (
                                    <input
                                      type="text"
                                      maxLength={200}
                                      disabled={previewing || !!r.virtual}
                                      className={input + " w-44 py-1.5"}
                                      placeholder={r.virtual ? "-" : "Remarks"}
                                      value={rowRemarks[String(r.id)] ?? ""}
                                      onChange={(e) => {
                                        const v = e.target.value;
                                        setRowRemarks((p) => ({ ...p, [String(r.id)]: v }));
                                        setRemarkMsg("");
                                      }}
                                    />
                                  ) : (
                                    String(r.remarks ?? "").trim() || "-"
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* receive the fee of another month (for example December or January) in advance */}
                    {canCollect && !previewing && (
                      <div className="mt-3 flex flex-wrap items-end gap-3 rounded-lg border border-dashed border-slate-300 p-3">
                        <label className="flex flex-col gap-1 text-xs text-navy">
                          Add another month
                          <span className="flex gap-2">
                            <select className={input + " py-2"} value={addMon} onChange={(e) => setAddMon(e.target.value)}>
                              <option value="">Month</option>
                              {monthNames.map((m, i) => <option key={m} value={String(i + 1).padStart(2, "0")}>{m}</option>)}
                            </select>
                            <select className={input + " py-2"} value={addYear} onChange={(e) => setAddYear(e.target.value)}>
                              {yearOptions.map((y) => <option key={y} value={y}>{y}</option>)}
                            </select>
                          </span>
                        </label>
                        <button type="button" onClick={addMonth} className="rounded-lg border border-brand px-4 py-2 text-xs font-medium text-brand hover:bg-blue-50">
                          Add Month
                        </button>
                        <span className="max-w-sm text-[0.7rem] text-muted">
                          To receive the fee of a coming month (like December or January), choose the month and year and press Add Month. It is saved only when you collect the fee.
                        </span>
                      </div>
                    )}
                  </>
                )}
              </div>

              {!feesLoading && allUnpaid.length > 0 && canCollect && (
                <div className={card + " flex flex-wrap items-end justify-between gap-4"}>
                  <div className="flex flex-wrap items-end gap-4">
                    <div className="flex flex-col gap-2">
                      <label className="flex flex-col gap-1 text-xs text-navy">Payment Method
                        <select className={input + " min-w-40 py-2"} disabled={previewing} value={method} onChange={(e) => setMethod(e.target.value)}>
                          {METHODS.map((m) => <option key={m}>{m}</option>)}
                        </select>
                      </label>
                      <label className="flex flex-col gap-1 text-xs text-navy">Payment Date
                        <input type="date" disabled={previewing} className={input + " min-w-40 py-2"} value={payDate} max={toISO(new Date())} onChange={(e) => setPayDate(e.target.value)} />
                      </label>
                      {/* only the admin chooses where the fee is received; a campus user uses their own campus */}
                      {seeAll && (
                        <label className="flex flex-col gap-1 text-xs text-navy">Received At (Campus)
                          <select className={input + " min-w-40 py-2"} disabled={previewing} value={recvCampus} onChange={(e) => chooseRecvCampus(e.target.value)}>
                            <option value="">Choose campus...</option>
                            {campusList.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                          </select>
                        </label>
                      )}
                      {needsTransactionId(method) && (
                        <label className="flex flex-col gap-1 text-xs text-navy">Transaction ID
                          <input className={input + " min-w-40 py-2"} disabled={previewing} value={txnId} onChange={(e) => setTxnId(e.target.value)} placeholder={method + " transaction ID"} />
                        </label>
                      )}
                    </div>

                    {/* the remarks are typed in the Remarks column of the table; this button saves them without collecting any fee */}
                    <div className="flex min-w-64 flex-col justify-end gap-1 text-xs text-navy">
                      <span className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={remarkBusy || previewing}
                          onClick={saveRemarks}
                          className="rounded-lg border border-brand px-3 py-1.5 text-xs font-medium text-brand hover:bg-blue-50 disabled:opacity-50"
                        >
                          {remarkBusy ? "Saving..." : "Save Remarks"}
                        </button>
                        {remarkMsg && <span className="font-medium text-emerald-700">{remarkMsg}</span>}
                      </span>
                    </div>

                    <div className="text-xs"><span className="block text-muted">Selected total</span><b className="text-xl text-navy">{money(payTotal)}</b></div>
                  </div>
                  <div className="flex items-center gap-3">
                    {/* small, quiet button: opens a window to collect only a part of the selected fee */}
                    <button
                      type="button"
                      disabled={busy || unpaid.length === 0 || previewing}
                      onClick={openPartial}
                      className="rounded-lg px-3 py-2 text-xs text-slate-400 hover:bg-slate-100 hover:text-navy disabled:opacity-40"
                    >
                      Partial
                    </button>
                    <button
                      type="button"
                      disabled={busy || unpaid.length === 0 || previewing}
                      onClick={() => startCollect()}
                      className="rounded-lg bg-brand px-8 py-3 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
                    >
                      {busy ? "Please wait..." : "Collect Fee"}
                    </button>
                  </div>
                </div>
              )}

              {/* the challan is shown first; the fee is saved only after it is printed */}
              {previewing && draft && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
                  <span>
                    <b>Challan preview.</b> The fee of <b>{money(draft.total)}</b> is <b>not saved yet</b>. Print the challan first, then confirm to save the payment.
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    <button type="button" disabled={busy} onClick={printNow} className="flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50">
                      <Printer className="size-4" /> {printStarted ? "Print Again" : "Print Challan"}
                    </button>
                    {printStarted && (
                      <button type="button" disabled={busy} onClick={savePayment} className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50">
                        {busy ? "Saving..." : "Printed - Save Payment"}
                      </button>
                    )}
                    <button type="button" disabled={busy} onClick={cancelPreview} className="rounded-lg border border-slate-400 px-4 py-2 text-xs text-navy hover:bg-white disabled:opacity-50">
                      Cancel
                    </button>
                  </span>
                </div>
              )}

              {done && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                  <span className="flex flex-wrap items-center gap-2">
                    <CheckCircle2 className="size-5" /> Fee of <b>{money(done.total)}</b> collected and saved.{done.remaining > 0 && <> <b>{money(done.remaining)}</b> is still pending (part payment).</>}
                    {done.approved && <span>Admission approved and student is now Active.</span>}
                  </span>
                  <button type="button" onClick={() => window.print()} className="flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:opacity-90">
                    <Printer className="size-4" /> Print Again
                  </button>
                </div>
              )}

              {sheet && (draft || done) && (
                <div id="collect-sheet">
                  <ChallanSheet data={sheet} copies={2} hideRoll />
                </div>
              )}

              {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</div>}

              {/* Partial Payment window */}
              {partialOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
                  <div className="w-full max-w-sm rounded-xl bg-white p-5 shadow-lg">
                    <h3 className="text-base font-semibold text-navy">Partial Payment</h3>
                    <p className="mt-1 text-xs text-muted">
                      Selected total: <b className="text-navy">{money(payTotal)}</b>. Type the amount that is being paid now. The rest stays pending.
                    </p>
                    <label className="mt-3 flex flex-col gap-1 text-xs text-navy">Amount to collect (Rs.)
                      <input
                        type="number"
                        min={1}
                        max={payTotal}
                        autoFocus
                        className={input + " py-2 text-sm"}
                        value={partialAmt}
                        onChange={(e) => {
                          setPartialAmt(e.target.value);
                          setPartialErr("");
                        }}
                        onKeyDown={(e) => e.key === "Enter" && confirmPartial()}
                      />
                    </label>
                    {Number(partialAmt) > 0 && Number(partialAmt) <= payTotal && (
                      <p className="mt-2 text-xs text-red-500">Remaining pending: {money(payTotal - Number(partialAmt))}</p>
                    )}
                    {partialErr && <div className="mt-2 rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700">{partialErr}</div>}
                    <div className="mt-4 flex justify-end gap-2">
                      <button type="button" onClick={() => setPartialOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-navy hover:bg-slate-50">Cancel</button>
                      <button type="button" onClick={confirmPartial} className="rounded-lg bg-brand px-5 py-2 text-sm font-medium text-white hover:opacity-90">Collect This Amount</button>
                    </div>
                  </div>
                </div>
              )}

              {/* step 3 popup: shown when the print window closes */}
              {askSave && draft && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
                  <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-lg">
                    <h3 className="text-base font-semibold text-navy">Was the challan printed?</h3>
                    <p className="mt-2 text-sm text-navy">
                      The fee of <b>{money(draft.total)}</b> will be saved as paid only if the challan was printed.
                    </p>
                    {error && <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</div>}
                    <div className="mt-4 flex justify-end gap-2">
                      <button type="button" disabled={busy} onClick={() => setAskSave(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-navy hover:bg-slate-50 disabled:opacity-50">No, not printed</button>
                      <button type="button" disabled={busy} onClick={savePayment} className="rounded-lg bg-emerald-600 px-5 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">{busy ? "Saving..." : "Yes, printed - Save Payment"}</button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}