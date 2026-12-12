"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  Bell,
  Search,
  Building2,
  Calendar,
  Clock,
  Wallet,
  FileText,
  Users,
  CheckCircle2,
  Zap,
  ChevronRight,
  MessageCircle,
  Plus,
  Receipt,
  Settings,
  BookOpen,
  UserRound,
  Mail,
  X,
  Send,
  GraduationCap,
  MessageSquare,
  Lock,
} from "lucide-react";
import { campuses } from "@/components/campusData";
import { supabase } from "@/components/supabaseClient";
import { GRADES, normGrade } from "@/components/gradeData";
import { useProfile } from "@/components/profileContext";

const card = "rounded-xl border border-sky-100 bg-white p-4 shadow-[0_2px_10px_rgba(26,109,255,0.08)]";
const field = "rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs outline-none";
const typeColors = ["#1a8cff", "#f5a623", "#12a150", "#9b4dff", "#ec4899", "#64748b"];
const campusColors = ["#1a6dff", "#f5a623", "#12a150", "#9b4dff", "#ec4899", "#64748b"];
const campusList = campuses.filter((c) => !/^\s*all\b/i.test(c.name));

const TEMPLATES: Record<string, string> = {
  "Payment Reminder - Due Soon":
    "Dear Parent,\n\nThis is a friendly reminder that the fee payment for your child is due shortly. Please make the payment at the earliest to avoid any inconvenience.\n\nThank you.",
  "Payment Reminder - Overdue":
    "Dear Parent,\n\nThe fee payment for your child is overdue. Please clear the pending amount as soon as possible to avoid any inconvenience.\n\nThank you.",
  "Custom Message": "",
};

function sameText(a: unknown, b: unknown) {
  return String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
}

function money(n: number) {
  return "Rs. " + Math.round(n).toLocaleString("en-US");
}
function short(n: number) {
  if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 1000) return Math.round(n / 1000) + "K";
  return String(Math.round(n));
}
function gradeLabel(g: unknown) {
  return normGrade(g) || "-";
}
function monthKeys(n: number) {
  const t = new Date();
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(t.getFullYear(), t.getMonth() - (n - 1 - i), 1);
    return {
      key: d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"),
      label: d.toLocaleDateString("en-US", { month: "short" }),
    };
  });
}
function sumByMonth(rows: any[], dateOf: (r: any) => string, valueOf: (r: any) => number, keys: { key: string }[]) {
  const m = new Map<string, number>();
  rows.forEach((r) => {
    const k = String(dateOf(r) || "").slice(0, 7);
    if (k) m.set(k, (m.get(k) || 0) + valueOf(r));
  });
  return keys.map((k) => m.get(k.key) || 0);
}
function growth(values: number[]) {
  const cur = values[values.length - 1];
  const prev = values[values.length - 2];
  if (!prev) return null;
  return ((cur - prev) / prev) * 100;
}
function fmtDate(iso: string) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}
function statusClass(s: string) {
  const v = String(s || "").toLowerCase();
  if (v === "paid") return "bg-emerald-100 text-emerald-700";
  if (v === "partial") return "bg-sky-100 text-sky-700";
  return "bg-amber-100 text-amber-700";
}
function percentClass(p: number) {
  if (p >= 80) return "bg-emerald-100 text-emerald-700";
  if (p >= 60) return "bg-amber-100 text-amber-700";
  return "bg-red-100 text-red-600";
}
function toISO(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function waNumber(phone: string) {
  let p = String(phone || "").replace(/\D/g, "");
  if (p.startsWith("0")) p = "92" + p.slice(1);
  return p;
}
const recDate = (r: any) => String(r.due_date || r.created_at || "");
const isPaid = (r: any) =>
  String(r.status || "").toLowerCase() === "paid" || (Number(r.amount) > 0 && Number(r.paid_amount) >= Number(r.amount));
const pendingOf = (r: any) => Math.max(0, Number(r.amount || 0) - Number(r.paid_amount || 0));
// Paid / unpaid students are counted from Registration, Monthly and Examination fees only
const isCore = (r: any) => String(r.fee_type || "") !== "Other Charges";

// the database returns at most 1000 rows per request, so read the table page by page
async function readAll(table: string): Promise<any[]> {
  const out: any[] = [];
  for (let p = 0; p < 100; p++) {
    const { data, error } = await supabase.from(table).select("*").order("id").range(p * 1000, p * 1000 + 999);
    if (error) {
      console.log(error);
      break;
    }
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

function RangeSelect({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <select className={field} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      <option value={3}>Last 3 Months</option>
      <option value={6}>Last 6 Months</option>
      <option value={12}>Last 12 Months</option>
    </select>
  );
}

interface Recipient {
  key: string;
  name: string;
  grade: string;
  phone: string;
  pending: number;
}

export default function FeeManagement() {
  const [fees, setFees] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // who is logged in: the admin sees every campus.
  // A campus user starts on their own campus, can look at the other campuses (view only),
  // and can collect the fee of a student of any campus (Collect Fee page).
  const { profile, isAdmin, campus: myCampus } = useProfile();
  // null = nothing picked yet, so the default is used (admin: All Campuses, campus user: own campus)
  const [campusSel, setCampusSel] = useState<string | null>(null);
  // a user of "All Campuses" (or the admin) works with every campus
  const seeAll = isAdmin || (!!profile && (!myCampus || /^all\b/i.test(myCampus)));
  const campus = campusSel ?? (seeAll ? "" : myCampus);
  // true while a campus user is looking at other campuses (or All Campuses)
  const viewingOthers = !seeAll && !sameText(campus, myCampus);

  const [chartRange, setChartRange] = useState(6);
  const [classRange, setClassRange] = useState(6);
  const [now, setNow] = useState<Date | null>(null);

  // reminder window
  const [remOpen, setRemOpen] = useState(false);
  const [remStep, setRemStep] = useState<"form" | "done">("form");
  const [remCampus, setRemCampus] = useState("");
  const [remClass, setRemClass] = useState("");
  const [remType, setRemType] = useState<"due" | "overdue" | "custom">("due");
  const [remTemplate, setRemTemplate] = useState("Payment Reminder - Due Soon");
  const [remMessage, setRemMessage] = useState(TEMPLATES["Payment Reminder - Due Soon"]);
  const [viaSms, setViaSms] = useState(true);
  const [viaEmail, setViaEmail] = useState(true);
  const [viaWa, setViaWa] = useState(false);
  const [remBusy, setRemBusy] = useState(false);
  const [sentList, setSentList] = useState<Recipient[]>([]);
  const [sentText, setSentText] = useState("");

  // every user receives the data of ALL campuses (campus users get view only on the others)
  useEffect(() => {
    // wait until we know who is logged in
    if (!profile) return;
    async function load() {
      const [f, s] = await Promise.all([readAll("student_fees"), readAll("students")]);
      setFees(f);
      setStudents(s);
      setLoading(false);
    }
    load();
  }, [profile?.id, isAdmin, myCampus]);

  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  const inCampus = (r: any) => !campus || sameText(r.campus, campus);
  const cFees = fees.filter(inCampus);
  const cStudents = students.filter(inCampus);
  const show = (text: string) => (loading ? "-" : text);

  // ---------- Top cards ----------
  const collected = cFees.reduce((s, r) => s + Number(r.paid_amount || 0), 0);
  const pendingAmount = cFees.reduce((s, r) => s + pendingOf(r), 0);

  const byStudent = new Map<string, boolean>();
  cFees.filter(isCore).forEach((r) => {
    const key = String(r.student_id || r.roll_no || r.student_name || r.id);
    byStudent.set(key, (byStudent.get(key) ?? true) && isPaid(r));
  });
  const paidStudents = Array.from(byStudent.values()).filter(Boolean).length;
  const unpaidStudents = byStudent.size - paidStudents;

  const k6 = monthKeys(6);
  const collectedSeries = sumByMonth(cFees, (r) => r.paid_date || "", (r) => Number(r.paid_amount || 0), k6);
  const pendingSeries = sumByMonth(cFees, recDate, pendingOf, k6);
  const paidSeries = sumByMonth(cFees.filter((r) => isCore(r) && isPaid(r)), (r) => r.paid_date || "", () => 1, k6);
  const studentSeries = k6.map((k) => cStudents.filter((s) => s.created_at && String(s.created_at).slice(0, 7) <= k.key).length);

  const topStats = [
    { title: "Total Collection", value: show(money(collected)), series: collectedSeries, color: "#12a150", icon: Wallet, bg: "#12a150", tint: "#ecfdf5" },
    { title: "Pending Fees", value: show(money(pendingAmount)), series: pendingSeries, color: "#f5a623", icon: FileText, bg: "#f5a623", tint: "#fffbeb" },
    { title: "Total Students", value: show(cStudents.length.toLocaleString()), series: studentSeries, color: "#ec2d6e", icon: Users, bg: "#ec2d6e", tint: "#fdf2f8" },
    { title: "Paid Fees", value: show(paidStudents.toLocaleString()), series: paidSeries, color: "#1a6dff", icon: CheckCircle2, bg: "#1a6dff", tint: "#eff6ff" },
  ];

  // ---------- Collection overview chart ----------
  const chartKeys = monthKeys(chartRange);
  const seriesCampuses = campus ? campusList.filter((c) => sameText(c.name, campus)) : campusList;
  const chartData = seriesCampuses.map((c, ci) => ({
    name: c.name,
    color: campusColors[ci % campusColors.length],
    values: sumByMonth(
      cFees.filter((r) => sameText(r.campus, c.name)),
      (r) => r.paid_date || "",
      (r) => Number(r.paid_amount || 0),
      chartKeys
    ),
  }));
  const rawMax = Math.max(1000, ...chartData.flatMap((d) => d.values));
  const pow = Math.pow(10, Math.floor(Math.log10(rawMax / 4)));
  const step = Math.ceil(rawMax / 4 / pow) * pow;
  const axisMax = step * 4;
  const axis = [0, 1, 2, 3, 4].map((i) => step * i);

  // ---------- Collection by fee type ----------
  const byType = new Map<string, number>();
  cFees.forEach((r) => {
    const amt = Number(r.paid_amount || 0);
    if (amt <= 0) return;
    const k = String(r.fee_type || "Other");
    byType.set(k, (byType.get(k) || 0) + amt);
  });
  const typeTotal = Array.from(byType.values()).reduce((s, v) => s + v, 0);
  let acc = 0;
  const typeRows = Array.from(byType.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([name, amount], i) => {
      const percent = typeTotal ? (amount / typeTotal) * 100 : 0;
      const start = acc;
      acc += percent;
      return { name, amount, percent, start, mid: start + percent / 2, color: typeColors[i % typeColors.length] };
    });
  const donut = typeRows.length
    ? "conic-gradient(" + typeRows.map((r) => `${r.color} ${r.start}% ${r.start + r.percent}%`).join(", ") + ")"
    : "#e2e8f0";
  const DONUT = 172;

  // ---------- Class-wise ----------
  const classKeySet = new Set(monthKeys(classRange).map((k) => k.key));
  const byClass = new Map<string, { total: number; got: number }>();
  cFees
    .filter((r) => {
      const k = recDate(r).slice(0, 7);
      return !k || classKeySet.has(k);
    })
    .forEach((r) => {
      const g = gradeLabel(r.grade);
      const cur = byClass.get(g) || { total: 0, got: 0 };
      cur.total += Number(r.amount || 0);
      cur.got += Number(r.paid_amount || 0);
      byClass.set(g, cur);
    });
  const classRows = Array.from(byClass.entries())
    .sort((a, b) => {
      const ia = GRADES.indexOf(a[0]);
      const ib = GRADES.indexOf(b[0]);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a[0].localeCompare(b[0]);
    })
    .map(([name, v]) => ({ name, total: v.total, got: v.got, pending: Math.max(0, v.total - v.got), percent: v.total ? (v.got / v.total) * 100 : 0 }));

  // ---------- Recent transactions ----------
  const recent = [...cFees]
    .sort((a, b) => ((a.paid_date || a.created_at || "") < (b.paid_date || b.created_at || "") ? 1 : -1))
    .slice(0, 8);

  // ---------- Reminder: who will receive it ----------
  function findStudent(r: any) {
    return (
      students.find((s) => r.student_id && String(s.id) === String(r.student_id)) ||
      students.find(
        (s) =>
          r.student_name &&
          sameText(s.name ?? s.full_name ?? s.student_name, r.student_name) &&
          (!r.roll_no || sameText(s.roll_number ?? s.roll_no, r.roll_no))
      )
    );
  }

  function buildRecipients(): Recipient[] {
    const today = toISO(new Date());
    const soon = new Date();
    soon.setDate(soon.getDate() + 3);
    const soonISO = toISO(soon);
    const map = new Map<string, Recipient>();
    // a campus user can send reminders only to the students of their own campus
    const reminderCampus = seeAll ? remCampus : myCampus;
    fees.forEach((r) => {
      const pend = pendingOf(r);
      if (pend <= 0) return;
      if (reminderCampus && !sameText(r.campus, reminderCampus)) return;
      if (remClass && normGrade(r.grade) !== remClass) return;
      const due = String(r.due_date || "").slice(0, 10);
      if (remType === "due" && !(due && due >= today && due <= soonISO)) return;
      if (remType === "overdue" && !(due && due < today)) return;
      const st = findStudent(r);
      const key = String(r.student_id || st?.id || r.roll_no || r.student_name || r.id);
      const cur = map.get(key) || {
        key,
        name: String(r.student_name || st?.name || st?.full_name || "Student"),
        grade: gradeLabel(r.grade),
        phone: String(st?.phone ?? ""),
        pending: 0,
      };
      cur.pending += pend;
      map.set(key, cur);
    });
    return Array.from(map.values());
  }

  const recipients = remOpen ? buildRecipients() : [];

  function openReminder() {
    setRemStep("form");
    setRemCampus(seeAll ? campus : myCampus);
    setRemClass("");
    setRemType("due");
    setRemTemplate("Payment Reminder - Due Soon");
    setRemMessage(TEMPLATES["Payment Reminder - Due Soon"]);
    setViaSms(true);
    setViaEmail(true);
    setViaWa(false);
    setRemOpen(true);
  }

  function changeType(t: "due" | "overdue" | "custom") {
    setRemType(t);
    const name = t === "due" ? "Payment Reminder - Due Soon" : t === "overdue" ? "Payment Reminder - Overdue" : "Custom Message";
    setRemTemplate(name);
    setRemMessage(TEMPLATES[name]);
  }

  function changeTemplate(name: string) {
    setRemTemplate(name);
    setRemMessage(TEMPLATES[name]);
  }

  async function sendReminder() {
    if (!remMessage.trim()) return alert("Please write a message.");
    if (!viaSms && !viaEmail && !viaWa) return alert("Please select at least one way to send (SMS, Email or WhatsApp).");
    if (recipients.length === 0) return alert("No students match these options. Only students with a pending fee are included.");
    setRemBusy(true);
    const channels = [viaSms && "SMS", viaEmail && "Email", viaWa && "WhatsApp"].filter(Boolean).join(", ");
    const { error } = await supabase.from("fee_reminders").insert({
      campus: (seeAll ? remCampus : myCampus) || "All Campuses",
      grade: remClass || "All Classes",
      reminder_type: remType === "due" ? "Due Soon" : remType === "overdue" ? "Overdue" : "Custom",
      message: remMessage.trim(),
      channels,
      student_count: recipients.length,
    });
    setRemBusy(false);
    if (error) return alert("Could not save the reminder: " + error.message);
    setSentList(recipients);
    setSentText(remMessage.trim());
    setRemStep("done");
  }

  function personal(r: Recipient) {
    return `${sentText}\n\nStudent: ${r.name} (${r.grade})\nPending fee: ${money(r.pending)}`;
  }

  const quick = [
    { name: "Collect Fee", note: "Record and manage fee payments (any campus).", icon: FileText, href: "/fee-management/collect", box: "#eaf4ff", iconBox: "#1a6dff" },
    { name: "Send Payment Reminders", note: "Send WhatsApp/SMS reminders to unpaid students.", icon: MessageCircle, onClick: openReminder, box: "#e8f8ef", iconBox: "#12a150" },
    { name: "Fee Reports", note: "View detailed fee reports and summaries.", icon: Plus, href: "/fee-management/reports", box: "#f1ecff", iconBox: "#6d3df0" },
    { name: "Get Challan", note: "Generate fee challan for selected student.", icon: Receipt, href: "/fee-management/challan", box: "#fff4e0", iconBox: "#f5a623" },
    { name: "Student Fee Status", note: "Check fee status by student ID.", icon: UserRound, href: "/fee-management/status", box: "#eaf4ff", iconBox: "#1a8cff" },
    { name: "Fee Collections", note: "See who collected each fee and at which campus.", icon: Users, href: "/fee-management/collection", box: "#fdecf4", iconBox: "#ec4899" },
    { name: "Fee Structure", note: isAdmin ? "Set class-wise monthly fee, registration and annual charges." : "View the class-wise fees (only the owner can change them).", icon: Settings, href: "/fee-management/structure", box: "#e6fbff", iconBox: "#06b6d4" },
  ];

  return (
    <main className="flex min-h-screen flex-col bg-[#f5f8ff]">
      

            <div className="flex flex-col gap-3.5 px-6 pb-6 pt-4">
        {/* Title row */}
        <section className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold text-navy">Fee Management</h1>
            <p className="text-sm text-brand">Manage student fees, view payment status and track collections.</p>
          </div>
                    <div className="flex flex-col items-end gap-2.5">
          <div className="flex items-center gap-2">
            <div className="grid size-9 place-items-center rounded-full bg-navy text-sm text-white">
              {(profile?.fullName || "A").trim()[0]?.toUpperCase()}
            </div>
            <div className="leading-tight">
              <b className="text-sm text-navy">{profile?.fullName || "Admin"}</b>
              <small className="block text-[0.7rem] text-slate-700">{isAdmin ? "Administrator" : "Campus Staff"}</small>
            </div>
          </div>
                    <div className="flex items-center gap-2 text-xs text-slate-700">
                        <span className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-navy shadow-sm">
              <Calendar className="size-4 text-brand" />
              {now ? now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : ""}
            </span>
            <span className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-navy shadow-sm">
              <Clock className="size-4 text-brand" />
              {now ? now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }) : ""}
            </span>
            {/* every user gets the dropdown; a campus user starts on their own campus */}
            <label className="flex items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 text-white">
              <Building2 className="size-4" />
              <select className="bg-transparent text-xs font-medium outline-none" value={campus} onChange={(e) => setCampusSel(e.target.value)}>
                <option value="" className="text-black">All Campuses</option>
                               {campusList.map((c) => <option key={c.name} value={c.name} className="text-black">{c.name}</option>)}
              </select>
            </label>
          </div>
          </div>
        </section>

        {viewingOthers && (
          <section className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <Lock className="size-4 shrink-0" />
            <span>
              You are viewing {campus ? <b>{campus}</b> : <b>all campuses</b>}. You can only view the data of other campuses.
              You can still collect the fee of a student of any campus from <b>Collect Fee</b>. Other fee work (reminders, new fee records) is done only for <b>{myCampus}</b>.
            </span>
          </section>
        )}

        <section className="grid grid-cols-[3.25fr_1fr] items-stretch gap-3.5">
          {/* Left: stats + charts */}
          <div className="flex flex-col gap-3.5">
            <div className="grid grid-cols-4 gap-3.5">
              {topStats.map((s) => {
                                const g = growth(s.series);
                const len = s.value.length;
                const valueSize = len <= 12 ? "text-[1.2rem]" : len <= 15 ? "text-[1.05rem]" : len <= 18 ? "text-[0.9rem]" : "text-[0.8rem]";
                return (
                  <div
                    key={s.title}
                    className="rounded-xl border px-3 py-2 shadow-[0_2px_10px_rgba(26,109,255,0.08)]"
                    style={{ background: `linear-gradient(180deg, #ffffff 45%, ${s.tint} 100%)`, borderColor: s.color + "33" }}
                  >
                    <div className="flex items-center gap-3">
                      <div className="grid size-10 shrink-0 place-items-center rounded-full text-white" style={{ background: s.bg }}>
                        <s.icon className="size-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h4 className="whitespace-nowrap text-[0.8rem] font-semibold text-navy">{s.title}</h4>
                        <div className={"whitespace-nowrap font-bold leading-tight text-navy " + valueSize}>{s.value}</div>
                      </div>
                    </div>
                    <div className="mt-1.5 text-[0.72rem]">
                      {g === null ? (
                        <span className="text-slate-700">No previous month data</span>
                      ) : (
                        <>
                          <span className={"font-semibold " + (g >= 0 ? "text-emerald-600" : "text-red-500")}>
                            {g >= 0 ? "↑ +" : "↓ -"}{Math.abs(g).toFixed(0)}%
                          </span>{" "}
                          <span className="text-slate-700">vs. last month</span>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid flex-1 grid-cols-[1.74fr_1fr] gap-3.5">
              {/* Overview chart */}
              <div className={card}>
                <div className="mb-3 flex items-center gap-3">
                  <h3 className="mr-auto flex items-center gap-2 text-base font-semibold text-navy">
                    <Zap className="size-5 fill-brand text-brand" /> Fee Collection Overview
                  </h3>
                  <RangeSelect value={chartRange} onChange={setChartRange} />
                </div>
                <div className="flex gap-2">
                  <div className="flex h-44 flex-col-reverse justify-between text-[0.65rem] text-slate-700">
                    {axis.map((a) => <span key={a}>{a === 0 ? "0" : short(a)}</span>)}
                  </div>
                  <div className="flex flex-1 flex-col">
                    <div className="relative h-44 border-b border-l border-slate-200">
                      {[1, 2, 3, 4].map((i) => (
                        <div key={i} className="absolute inset-x-0 border-t border-slate-100" style={{ bottom: i * 25 + "%" }} />
                      ))}
                      <div className="relative flex h-full items-end justify-around gap-2 px-2">
                        {chartKeys.map((k, i) => (
                          <div key={k.key} className="flex h-full flex-1 items-end justify-center gap-0.5">
                            {chartData.map((d) => (
                              <div
                                key={d.name}
                                className="w-full max-w-4.5 rounded-t"
                                style={{ height: (d.values[i] / axisMax) * 100 + "%", background: d.color }}
                                title={`${d.name}: ${money(d.values[i])}`}
                              />
                            ))}
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="mt-1.5 flex justify-around gap-2 px-2">
                      {chartKeys.map((k) => <span key={k.key} className="flex-1 text-center text-[0.65rem] text-navy">{k.label}</span>)}
                    </div>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-5 text-[0.65rem] text-navy">
                  {chartData.map((d) => (
                    <span key={d.name} className="flex items-center gap-1.5"><i className="size-2.5 rounded-full" style={{ background: d.color }} /> {d.name} Campus</span>
                  ))}
                </div>
                {!loading && fees.length === 0 && <p className="mt-2 text-center text-xs text-slate-700">No fee records yet. The chart will fill in as fees are saved.</p>}
              </div>

              {/* Fee type donut */}
              <div className={card}>
                <h3 className="mb-3 flex items-center gap-2 text-base font-semibold text-navy">
                  <Settings className="size-5 text-brand" /> Collection by Fee Type
                </h3>
                <div className="flex items-center gap-4">
                  <div className="relative shrink-0 rounded-full" style={{ width: DONUT, height: DONUT, background: donut }}>
                    <span
                      className="absolute left-1/2 top-1/2 grid -translate-x-1/2 -translate-y-1/2 place-content-center rounded-full bg-white text-center text-[0.6rem] text-slate-700"
                      style={{ width: DONUT * 0.58, height: DONUT * 0.58 }}
                    >
                      Total<b className="text-xs text-navy">{money(typeTotal)}</b>
                    </span>
                    {typeRows.filter((r) => r.percent >= 5).map((r) => {
                      const a = (r.mid / 100) * 2 * Math.PI;
                      const rad = DONUT * 0.395;
                      return (
                        <span
                          key={r.name}
                          className="absolute text-[0.65rem] font-semibold text-white"
                          style={{ left: DONUT / 2 + rad * Math.sin(a), top: DONUT / 2 - rad * Math.cos(a), transform: "translate(-50%, -50%)" }}
                        >
                          {r.percent.toFixed(0)}%
                        </span>
                      );
                    })}
                  </div>
                  <ul className="flex-1 space-y-2.5 text-xs">
                    {typeRows.length === 0 && <li className="text-slate-700">No payments yet.</li>}
                    {typeRows.map((r) => (
                      <li key={r.name} className="flex items-start gap-2">
                        <i className="mt-1 inline-block size-2.5 shrink-0 rounded-full" style={{ background: r.color }} />
                        <div>
                          <b className="block font-normal text-slate-700">{r.name}</b>
                          <span className="text-brand">{money(r.amount)} ({r.percent.toFixed(0)}%)</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>

          {/* Right: quick actions */}
          <div className="flex h-fit flex-col rounded-xl border border-sky-100 bg-linear-to-b from-white to-sky-50/60 p-4 shadow-[0_2px_10px_rgba(26,109,255,0.08)]">
            <h3 className="mb-3 flex items-center gap-2 text-base font-semibold text-navy">
              <Zap className="size-5 fill-brand text-brand" /> Quick Actions
            </h3>
            <div className="flex flex-col gap-2">
              {quick.map((q) => {
                const inner = (
                  <>
                    <span className="grid size-10 shrink-0 place-items-center rounded-lg text-white" style={{ background: q.iconBox }}>
                      <q.icon className="size-5" />
                    </span>
                    <b className="flex-1 text-left text-sm font-semibold text-navy">{q.name}</b>
                    <ChevronRight className="size-4 text-navy" />
                  </>
                );
                const cls = "flex w-full items-center gap-3 rounded-xl border p-2 hover:opacity-90";
                const sty = { background: q.box, borderColor: q.iconBox + "33" };
                return q.href ? (
                  <Link key={q.name} href={q.href} title={q.note} className={cls} style={sty}>
                    {inner}
                  </Link>
                ) : (
                  <button key={q.name} type="button" title={q.note} onClick={q.onClick} className={cls} style={sty}>
                    {inner}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Bottom: class-wise + recent */}
        <section className="grid grid-cols-[1fr_1.16fr] gap-3.5">
          <div className={card}>
            <div className="mb-3 flex items-center gap-3">
              <h3 className="mr-auto flex items-center gap-2 text-base font-semibold text-navy"><BookOpen className="size-5 text-brand" /> Class-wise Fee Collection</h3>
              <RangeSelect value={classRange} onChange={setClassRange} />
            </div>
            <table className="w-full text-left text-xs">
              <thead className="bg-blue-50">
                <tr>{["Class", "Total Fee", "Collected", "Pending", "%"].map((h) => <th key={h} className="px-2 py-2 font-normal text-brand">{h}</th>)}</tr>
              </thead>
              <tbody>
                {loading && <tr><td colSpan={5} className="p-4 text-center text-slate-700">Loading...</td></tr>}
                {!loading && classRows.length === 0 && <tr><td colSpan={5} className="p-4 text-center text-slate-700">No fee records yet.</td></tr>}
                {classRows.map((r) => (
                  <tr key={r.name}>
                    <td className="px-2 py-1.5 text-navy">{r.name}</td>
                    <td className="px-2 py-1.5 text-navy">{money(r.total)}</td>
                    <td className="px-2 py-1.5 text-navy">{money(r.got)}</td>
                    <td className="px-2 py-1.5 text-navy">{money(r.pending)}</td>
                    <td className="px-2 py-1.5"><span className={"inline-block min-w-13 rounded-md px-3 py-0.5 text-center " + percentClass(r.percent)}>{r.percent.toFixed(0)}%</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className={card}>
            <div className="mb-3 flex items-center">
              <h3 className="mr-auto flex items-center gap-2 text-base font-semibold text-navy"><Wallet className="size-5 text-brand" /> Recent Fee Transactions</h3>
              <Link href="/fee-management/reports" className="text-xs text-brand">View All →</Link>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="bg-blue-50">
                <tr>{["Student Name", "Class", "Roll No", "Date", "Amount", "Method", "Status"].map((h) => <th key={h} className="px-2 py-2 font-normal text-brand">{h}</th>)}</tr>
              </thead>
              <tbody>
                {loading && <tr><td colSpan={7} className="p-4 text-center text-slate-700">Loading...</td></tr>}
                {!loading && recent.length === 0 && <tr><td colSpan={7} className="p-4 text-center text-slate-700">No transactions yet.</td></tr>}
                {recent.map((r) => (
                  <tr key={r.id}>
                    <td className="px-2 py-2 text-brand">{r.student_name || "-"}</td>
                    <td className="px-2 py-2 text-brand">{gradeLabel(r.grade)}</td>
                    <td className="px-2 py-2 text-brand">{r.roll_no || "-"}</td>
                    <td className="px-2 py-2 text-brand">{fmtDate(String(r.paid_date || r.created_at || ""))}</td>
                    <td className="px-2 py-2 text-brand">{money(Number(r.paid_amount) > 0 ? Number(r.paid_amount) : Number(r.amount || 0))}</td>
                    <td className="px-2 py-2 text-brand">{r.method || "-"}</td>
                    <td className="px-2 py-2"><span className={"inline-block min-w-14 rounded-md px-3 py-0.5 text-center " + statusClass(r.status)}>{r.status || "Pending"}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Send Payment Reminder window */}
      {remOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4">
          <div className="max-h-[92vh] w-full max-w-160 overflow-y-auto rounded-2xl bg-white shadow-2xl">
            {/* header */}
            <div className="px-6 pb-3 pt-5">
              <div className="flex items-center gap-3">
                <Mail className="size-7 text-brand" />
                <h3 className="mr-auto text-xl font-bold text-navy">
                  {remStep === "form" ? "Send Payment Reminder" : "Reminder Ready"}
                </h3>
                <button type="button" onClick={() => setRemOpen(false)} aria-label="Close">
                  <X className="size-6 text-navy" />
                </button>
              </div>
              <p className="mt-1 text-xs text-brand">
                {remStep === "form"
                  ? "Send a payment reminder to the selected students or parents."
                  : `${sentList.length} student(s) saved. Use the buttons to send the message.`}
              </p>
            </div>
            <div className="border-t border-slate-100" />

            {remStep === "form" ? (
              <>
                <div className="flex flex-col gap-4 px-6 py-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-navy">Select Campus</label>
                      <div className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-navy">
                        <Building2 className="size-4 text-brand" />
                        <select className="w-full bg-transparent outline-none" value={seeAll ? remCampus : myCampus} onChange={(e) => setRemCampus(e.target.value)} disabled={!seeAll}>
                          {seeAll && <option value="">All Campuses</option>}
                          {(seeAll ? campusList : campusList.filter((c) => sameText(c.name, myCampus))).map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-navy">Select Class</label>
                      <div className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-navy">
                        <GraduationCap className="size-4 text-brand" />
                        <select className="w-full bg-transparent outline-none" value={remClass} onChange={(e) => setRemClass(e.target.value)}>
                          <option value="">All Classes</option>
                          {GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
                        </select>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="mb-2 block text-xs font-medium text-navy">Reminder Type</label>
                    <div className="flex flex-wrap items-center gap-6 text-sm text-navy">
                      {[
                        { v: "due", t: "Due Soon (3 Days)" },
                        { v: "overdue", t: "Overdue" },
                        { v: "custom", t: "Custom" },
                      ].map((o) => (
                        <label key={o.v} className="flex cursor-pointer items-center gap-2">
                          <input type="radio" name="remType" className="size-4 accent-blue-600" checked={remType === o.v} onChange={() => changeType(o.v as any)} />
                          {o.t}
                        </label>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-navy">Message Template</label>
                    <div className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-navy">
                      <select className="w-full bg-transparent outline-none" value={remTemplate} onChange={(e) => changeTemplate(e.target.value)}>
                        {Object.keys(TEMPLATES).map((t) => <option key={t} value={t}>{t}</option>)}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-navy">Custom Message <span className="text-[0.65rem] font-normal text-slate-700">(Optional)</span></label>
                    <div className="relative">
                      <textarea
                        className="h-36 w-full resize-none rounded-lg border border-slate-300 p-3 pb-6 text-sm text-navy outline-none"
                        maxLength={500}
                        value={remMessage}
                        onChange={(e) => setRemMessage(e.target.value)}
                        placeholder="Write your message..."
                      />
                      <span className="absolute bottom-2 right-3 text-[0.65rem] text-slate-700">{remMessage.length}/500</span>
                    </div>
                  </div>

                  <div>
                    <label className="mb-2 block text-xs font-medium text-navy">Send Via</label>
                    <div className="flex flex-wrap items-center gap-8 text-sm text-navy">
                      <label className="flex cursor-pointer items-center gap-2">
                        <input type="checkbox" className="size-4 accent-blue-600" checked={viaSms} onChange={(e) => setViaSms(e.target.checked)} />
                        <MessageSquare className="size-5 text-brand" /> SMS
                      </label>
                      <label className="flex cursor-pointer items-center gap-2">
                        <input type="checkbox" className="size-4 accent-blue-600" checked={viaEmail} onChange={(e) => setViaEmail(e.target.checked)} />
                        <Mail className="size-5 text-brand" /> Email
                      </label>
                      <label className="flex cursor-pointer items-center gap-2">
                        <input type="checkbox" className="size-4 accent-blue-600" checked={viaWa} onChange={(e) => setViaWa(e.target.checked)} />
                        <MessageCircle className="size-5 text-emerald-600" /> WhatsApp
                      </label>
                    </div>
                  </div>

                  <p className="rounded-lg bg-blue-50 px-3 py-2 text-xs text-navy">
                    {loading ? "Loading..." : <><b>{recipients.length}</b> student(s) with a pending fee match these options.</>}
                  </p>
                </div>

                <div className="border-t border-slate-100" />
                <div className="flex items-center justify-between px-6 py-4">
                  <button type="button" onClick={() => setRemOpen(false)} className="rounded-lg border border-slate-300 bg-sky-50 px-8 py-2.5 text-sm text-navy">
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={sendReminder}
                    disabled={remBusy}
                    className="flex items-center gap-2 rounded-lg bg-brand px-8 py-2.5 text-sm font-medium text-white disabled:opacity-60"
                  >
                    <Send className="size-4" /> {remBusy ? "Saving..." : "Send Reminder"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="px-6 py-4">
                  <div className="max-h-80 overflow-y-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-blue-50">
                        <tr>{["Student", "Class", "Pending", "Phone", "Send"].map((h) => <th key={h} className="p-2 font-semibold text-navy">{h}</th>)}</tr>
                      </thead>
                      <tbody>
                        {sentList.map((r) => (
                          <tr key={r.key} className="border-b border-slate-100">
                            <td className="p-2 text-navy">{r.name}</td>
                            <td className="p-2">{r.grade}</td>
                            <td className="p-2">{money(r.pending)}</td>
                            <td className="p-2">{r.phone || <span className="text-red-500">No phone</span>}</td>
                            <td className="p-2">
                              {r.phone ? (
                                <span className="flex gap-2">
                                  {viaWa && (
                                    <a
                                      href={`https://wa.me/${waNumber(r.phone)}?text=${encodeURIComponent(personal(r))}`}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="rounded-md bg-emerald-100 px-2 py-1 text-emerald-700"
                                    >
                                      WhatsApp
                                    </a>
                                  )}
                                  {viaSms && (
                                    <a href={`sms:${r.phone}?body=${encodeURIComponent(personal(r))}`} className="rounded-md bg-blue-100 px-2 py-1 text-blue-700">
                                      SMS
                                    </a>
                                  )}
                                  {!viaWa && !viaSms && <span className="text-slate-700">-</span>}
                                </span>
                              ) : (
                                <span className="text-slate-700">-</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {viaEmail && <p className="mt-2 text-[0.7rem] text-slate-700">Email: students have no email address saved yet, so email reminders are only recorded.</p>}
                </div>
                <div className="border-t border-slate-100" />
                <div className="flex justify-end px-6 py-4">
                  <button type="button" onClick={() => setRemOpen(false)} className="rounded-lg bg-brand px-8 py-2.5 text-sm font-medium text-white">
                    Done
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </main>
  );
}