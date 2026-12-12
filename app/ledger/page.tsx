"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useState, useEffect, useRef, ReactNode } from "react";
import Link from "next/link";
import {
  Bell,
  Building2,
  Calendar,
  Wallet,
  Receipt,
  Scale,
  Plus,
  Tag,
  BarChart3,
  Zap,
  Search,
  Pencil,
  Trash2,
  X,
  Download,
  Upload,
  Lock,
} from "lucide-react";
import { campuses } from "@/components/campusData";
import { supabase } from "@/components/supabaseClient";
import { useProfile } from "@/components/profileContext";

interface Entry {
  id: string;
  entry_date: string;
  campus: string | null;
  description: string;
  type: "Income" | "Expense";
  category: string | null;
  amount: number;
 created_by: string | null;
  created_at: string;
  source_ref?: string | null;
}

interface Category {
  id: string;
  name: string;
  type: "Income" | "Expense";
}

const card = "rounded-xl bg-white p-3 shadow-sm";
const field = "rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs outline-none";
const btn = "flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-brand hover:bg-blue-50";
const typePill: Record<string, string> = {
  Income: "bg-emerald-100 text-emerald-700",
  Expense: "bg-red-100 text-red-600",
};
const breakdownColors = ["#12c47a", "#1a8cff", "#f5a623", "#9b4dff", "#ec4899", "#64748b", "#14b8a6", "#ef4444"];
const PAGE_SIZE = 10;
const EDIT_WINDOW_MS = 60 * 60 * 1000; // an entry can be edited / deleted only for 1 hour after it was added

// the real campuses (without an "All Campuses" entry that may exist in campusData)
const campusList = campuses.filter((c) => !/^\s*all\b/i.test(c.name));

const quick = [
  { name: "Add", note: "Record a new expense", icon: Plus, bg: "bg-brand", href: "/ledger/new" },
  { name: "Expense Categories", note: "Manage categories", icon: Tag, bg: "bg-pinky", href: "/ledger/categories" },
  { name: "Reports", note: "Expense reports", icon: BarChart3, bg: "bg-violet-600", href: "/ledger/reports" },
];

// ---------- helpers ----------
function toISO(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function parse(s: string) {
  return new Date(s + "T12:00:00");
}
function addDays(s: string, n: number) {
  const d = parse(s);
  d.setDate(d.getDate() + n);
  return toISO(d);
}
function daysBetween(a: string, b: string) {
  return Math.round((parse(b).getTime() - parse(a).getTime()) / 86400000);
}
function fmtDate(s: string) {
  return parse(s).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}
function money(n: number) {
  return "Rs. " + Math.round(n).toLocaleString("en-US");
}
function sameText(a: unknown, b: unknown) {
  return String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
}
// The database saves the time in UTC. If the time comes without a time zone (no "Z" or "+00"),
// add "Z", otherwise the browser reads it as local time and the entry looks 5 hours old.
function addedAt(v: unknown): number {
  const s = String(v ?? "").trim();
  if (!s) return NaN;
  const iso = s.replace(" ", "T");
  const hasZone = /T.*(Z|[+-]\d{2}(:?\d{2})?)$/.test(iso);
  return new Date(hasZone ? iso : iso + "Z").getTime();
}
function pageList(total: number, current: number): (number | string)[] {
  const set = new Set<number>([1, total, current - 1, current, current + 1]);
  const nums = Array.from(set).filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
  const out: (number | string)[] = [];
  nums.forEach((n, i) => {
    if (i > 0 && n - nums[i - 1] > 1) out.push("...");
    out.push(n);
  });
  return out;
}
function change(cur: number, prev: number): number | null {
  if (prev === 0) return null;
  return ((cur - prev) / Math.abs(prev)) * 100;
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

// Accepts 2025-09-30 or 30-09-2025 / 30/09/2025 and returns 2025-09-30
function normDate(v: string): string {
  const s = v.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return "";
}
// the first date of the period that is chosen in the Period dropdown (it always ends today)
function periodStart(p: string): string {
  const t = new Date();
  if (p === "week") return toISO(new Date(t.getFullYear(), t.getMonth(), t.getDate() - 6));
  const months = p === "3months" ? 3 : p === "year" ? 12 : 1;
  return toISO(new Date(t.getFullYear(), t.getMonth() - months, t.getDate() + 1));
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

export default function Ledger() {
  const recordsRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [entries, setEntries] = useState<Entry[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
    
  // money taken by the owner (only approved entries)
  const [withdrawals, setWithdrawals] = useState<{ withdraw_date: string; campus: string; amount: number }[]>([]);
    useEffect(() => {
    supabase
      .from("owner_withdrawals")
      .select("withdraw_date,campus,amount")
      .eq("status", "Approved")
      .then(({ data, error }) => {
        if (!error && data) setWithdrawals((data as any[]).map((r) => ({ ...r, amount: Number(r.amount) })));
      });
  }, []);

  const today = new Date();

  // a clock that ticks every 30 seconds, so the Edit button locks by itself after 1 hour
  // the time of the database server (not of this computer), so a wrong time zone on a PC cannot lock or unlock entries
  const [clockOffset, setClockOffset] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    let alive = true;
    supabase.rpc("server_now").then(({ data, error }) => {
      if (!alive || error || !data) return;
      const t = new Date(String(data)).getTime();
      if (!isNaN(t)) setClockOffset(t - Date.now());
    });
    const t = setInterval(() => setNowMs(Date.now()), 30000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  // who is logged in: the admin can change every campus,
  // a campus user can see every campus but can only change their own campus
  const { profile, isAdmin, campus: myCampus } = useProfile();
  // the administrator, and any user whose campus is "All Campuses", is not tied to one campus
  const seeAll = isAdmin || !myCampus;
  // null = nothing picked yet, so the default is used (admin: All Campuses, campus user: own campus)
  const [campusSel, setCampusSel] = useState<string | null>(null);
  const campus = campusSel ?? (seeAll ? "" : myCampus);

  // a campus user can change only the entries of their own campus (the admin: every campus)
  const ownsEntry = (e: Entry) => seeAll || sameText(e.campus, myCampus);
  // minutes left to change an entry (0 = locked). The hour is counted from the time the entry was added.
  const minutesLeft = (e: Entry) => {
    const t = addedAt(e.created_at);
    if (isNaN(t)) return 0;
    return Math.min(60, Math.max(0, Math.ceil((t + EDIT_WINDOW_MS - (nowMs + clockOffset)) / 60000)));
  };
  // an entry can be edited / deleted only by its owner and only within 1 hour
  const canEdit = (e: Entry) => ownsEntry(e) && !e.source_ref && minutesLeft(e) > 0;
  const lockMessage = (e: Entry, verb: "edit" | "delete" = "edit") =>
    e.source_ref
      ? "This entry was created automatically from a paid salary. To change it, mark the salary as Pending on the Teacher Salary page."
      : !ownsEntry(e)
      ? `You can only ${verb} entries of your own campus.`
      : `This entry can no longer be ${verb === "edit" ? "edited" : "deleted"}. It can be changed only within 1 hour of being added.`;
  // true while a campus user is looking at other campuses (or All Campuses)
  const viewingOthers = !seeAll && !sameText(campus, myCampus);

    const [period, setPeriod] = useState("month");
  const [from, setFrom] = useState(periodStart("month"));
  const [to, setTo] = useState(toISO(new Date()));

  // when a period is chosen, the dates change by themselves
  function changePeriod(p: string) {
    setPeriod(p);
    if (p !== "custom") {
      setFrom(periodStart(p));
      setTo(toISO(new Date()));
    }
  }
  const [fCategory, setFCategory] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const [editOpen, setEditOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    id: "",
    entry_date: toISO(today),
    campus: "",
    description: "",
    type: "Income" as "Income" | "Expense",
    category: "",
    amount: "",
  });

  // every user receives the entries of ALL campuses (campus users get view only on the others)
  async function loadData() {
    // wait until we know who is logged in
    if (!profile) return;
    setLoading(true);
    const [e, c] = await Promise.all([
      supabase.from("ledger_entries").select("*").order("entry_date", { ascending: true }).order("created_at", { ascending: true }),
      supabase.from("ledger_categories").select("*").order("name", { ascending: true }),
    ]);
    if (e.error) console.log(e.error);
    else setEntries(((e.data || []) as any[]).map((r) => ({ ...r, amount: Number(r.amount) })) as Entry[]);
    if (c.error) console.log(c.error);
    else setCategories((c.data || []) as Category[]);
    setLoading(false);
  }

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, myCampus]);

  useEffect(() => {
    setPage(1);
  }, [campus, from, to, fCategory, search]);

  // ---------- Data for the selected campus ----------
  const campusEntries = entries.filter((e) => !campus || sameText(e.campus, campus));
    const campusWithdrawals = withdrawals.filter((w) => !campus || sameText(w.campus, campus));
  const ownerTaken = campusWithdrawals
    .filter((w) => String(w.withdraw_date).slice(0, 10) >= from && String(w.withdraw_date).slice(0, 10) <= to)
    .reduce((s, w) => s + w.amount, 0);
  const ownerTakenAll = campusWithdrawals.reduce((s, w) => s + w.amount, 0);
  const allTimeBalance = campusEntries.reduce((s, e) => s + (e.type === "Income" ? e.amount : -e.amount), 0);
  const cashInHand = allTimeBalance - ownerTakenAll;
   

  // Running balance (all time, oldest first) for the selected campus
  const balanceById = new Map<string, number>();
  {
    let bal = 0;
    for (const e of campusEntries) {
      bal += e.type === "Income" ? e.amount : -e.amount;
      balanceById.set(e.id, bal);
    }
  }

  const inRange = campusEntries.filter((e) => e.entry_date >= from && e.entry_date <= to);

  const sum = (list: Entry[], type: "Income" | "Expense") =>
    list.filter((e) => e.type === type).reduce((s, e) => s + e.amount, 0);

  const income = sum(inRange, "Income");
  const expense = sum(inRange, "Expense");
    const net = income - expense - ownerTaken;
    // money received today (all Income entries of today for the selected campus)
  const todayCollection = campusEntries
    .filter((e) => e.type === "Income" && e.entry_date === toISO(today))
    .reduce((s, e) => s + e.amount, 0);

  // Previous period of the same length
  const len = Math.max(1, daysBetween(from, to) + 1);
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(prevTo, -(len - 1));
  const prevList = campusEntries.filter((e) => e.entry_date >= prevFrom && e.entry_date <= prevTo);
  const prevIncome = sum(prevList, "Income");
  const prevExpense = sum(prevList, "Expense");
  const prevNet = prevIncome - prevExpense;

  const show = (s: string) => (loading ? "-" : s);

  const stats = [
    { title: "Total Income", value: money(income), ch: change(income, prevIncome), goodWhenUp: true, icon: Wallet, bg: "bg-emerald-100", iconColor: "text-emerald-600" },
    { title: "Total Expenses", value: money(expense), ch: change(expense, prevExpense), goodWhenUp: false, icon: Receipt, bg: "bg-red-100", iconColor: "text-red-500" },
    { title: "Net Balance", value: money(net), ch: change(net, prevNet), goodWhenUp: true, icon: Scale, bg: "bg-blue-100", iconColor: "text-brand" },
  ];

  // ---------- Trend (cumulative income vs expense over the range) ----------
  const dayCount = Math.min(len, 92);
  const days: string[] = Array.from({ length: dayCount }, (_, i) => addDays(from, i));
  const incByDay = new Map<string, number>();
  const expByDay = new Map<string, number>();
  for (const e of inRange) {
    const m = e.type === "Income" ? incByDay : expByDay;
    m.set(e.entry_date, (m.get(e.entry_date) || 0) + e.amount);
  }
  let ci = 0;
  let ce = 0;
  const trend = days.map((d) => {
    ci += incByDay.get(d) || 0;
    ce += expByDay.get(d) || 0;
    return { day: d, income: ci, expense: ce };
  });
  const trendMax = Math.max(1, ...trend.map((t) => Math.max(t.income, t.expense)));
  const pt = (i: number, v: number) => `${trend.length > 1 ? (i / (trend.length - 1)) * 300 : 150},${120 - (v / trendMax) * 110}`;
  const trendLabels = trend.length <= 7
    ? trend
    : Array.from({ length: 7 }, (_, i) => trend[Math.round((i / 6) * (trend.length - 1))]);

  // ---------- Expense breakdown ----------
  const byCategory = new Map<string, number>();
  for (const e of inRange.filter((x) => x.type === "Expense")) {
    const k = e.category || "Uncategorized";
    byCategory.set(k, (byCategory.get(k) || 0) + e.amount);
  }
  const breakdown = Array.from(byCategory.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([name, amount], i) => ({
      name,
      amount,
      percent: expense ? (amount / expense) * 100 : 0,
      color: breakdownColors[i % breakdownColors.length],
    }));
  let acc = 0;
  const donutGradient = breakdown.length
    ? "conic-gradient(" +
      breakdown
        .map((b) => {
          const start = acc;
          acc += b.percent;
          return `${b.color} ${start}% ${acc}%`;
        })
        .join(", ") +
      ")"
    : "#e2e8f0";

  // ---------- Ledger records (newest first) ----------
  const records = inRange
    .filter((e) => {
      const q = search.trim().toLowerCase();
      return (
        (!fCategory || sameText(e.category, fCategory)) &&
        (!q || [e.description, e.category, e.campus, e.created_by].some((v) => String(v ?? "").toLowerCase().includes(q)))
      );
    })
    .slice()
    .reverse();

  const totalPages = Math.max(1, Math.ceil(records.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageRows = records.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  // ---------- Actions ----------
  function openEdit(e: Entry) {
    if (!canEdit(e)) {
      alert(lockMessage(e));
      return;
    }
    setForm({
      id: e.id,
      entry_date: e.entry_date,
      campus: e.campus || "",
      description: e.description,
      type: e.type,
      category: e.category || "",
      amount: String(e.amount),
    });
    setEditOpen(true);
  }

  async function saveEntry() {
    // safety check: a campus user can never change another campus's entry
    const original = entries.find((x) => x.id === form.id);
    if (original && !canEdit(original)) return alert(lockMessage(original));
    if (!form.description.trim()) return alert("Description is required.");
    if (!form.entry_date) return alert("Please choose a date.");
    if (!form.campus) return alert("Please select a campus.");
    const amount = Number(form.amount);
    if (!amount || amount <= 0) return alert("Please enter an amount greater than 0.");

    setBusy(true);
    const { error } = await supabase
      .from("ledger_entries")
      .update({
        entry_date: form.entry_date,
        // a campus user can never move an entry to another campus
        campus: seeAll ? form.campus : myCampus,
        description: form.description.trim(),
        type: form.type,
        category: form.category || null,
        amount,
      })
      .eq("id", form.id);
    setBusy(false);
    if (error) return alert("Could not save: " + error.message);
    setEditOpen(false);
    loadData();
  }

  async function deleteEntry(e: Entry) {
    if (!canEdit(e)) return alert(lockMessage(e, "delete"));
    if (!confirm(`Delete "${e.description}" (${money(e.amount)})? This cannot be undone.`)) return;
    const { error } = await supabase.from("ledger_entries").delete().eq("id", e.id);
    if (error) return alert("Could not delete: " + error.message);
    loadData();
  }

  // Export only reads data, so it works for every campus
  function exportCSV(list: Entry[]) {
    if (list.length === 0) return alert("There are no records to export.");
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const header = ["Date", "Campus", "Description", "Type", "Category", "Amount", "Balance", "Added By"];
    const lines = list.map((e) =>
      [e.entry_date, e.campus, e.description, e.type, e.category, e.amount, balanceById.get(e.id) ?? "", e.created_by].map(esc).join(",")
    );
    const blob = new Blob(["\uFEFF" + [header.map(esc).join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ledger_${from}_to_${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Bulk Upload adds ledger entries from a CSV file.
  // Header must contain: description, type, amount
  // Optional: date (or entry_date), campus, category
  // A campus user can only upload entries into their own campus.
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
    const header = table[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
    const idx = (...names: string[]) => {
      for (const n of names) {
        const i = header.indexOf(n);
        if (i >= 0) return i;
      }
      return -1;
    };
    const iDesc = idx("description");
    const iType = idx("type");
    const iAmount = idx("amount");
    const iDate = idx("date", "entry_date");
    const iCampus = idx("campus");
    const iCategory = idx("category");
    if (iDesc < 0 || iType < 0 || iAmount < 0) {
      alert("The header row must contain: description, type, amount (optional: date, campus, category).");
      return;
    }

    const todayISO = toISO(new Date());
    const out: Record<string, any>[] = [];
    const skipped: string[] = [];
    table.slice(1).forEach((cols, n) => {
      const get = (i: number) => (i >= 0 ? (cols[i] ?? "").trim() : "");
      const description = get(iDesc);
      const typeRaw = get(iType).toLowerCase();
      const type = typeRaw === "income" ? "Income" : typeRaw === "expense" ? "Expense" : "";
      const amount = Number(get(iAmount).replace(/,/g, ""));
      const entry_date = get(iDate) ? normDate(get(iDate)) : todayISO;
      // a campus user's rows always go to their own campus
      const rowCampus = seeAll ? get(iCampus) || campus : myCampus;
      if (!description) return skipped.push(`Row ${n + 2}: description is missing`);
      if (!type) return skipped.push(`Row ${n + 2}: type must be Income or Expense`);
      if (!amount || amount <= 0) return skipped.push(`Row ${n + 2}: amount must be greater than 0`);
      if (!entry_date) return skipped.push(`Row ${n + 2}: date is not valid`);
      if (!rowCampus) return skipped.push(`Row ${n + 2}: campus is missing (add a campus column or select a campus at the top)`);
      out.push({
        entry_date,
        campus: rowCampus,
        description,
        type,
        category: get(iCategory) || null,
        amount,
      });
    });

    if (out.length === 0) {
      alert("No valid rows found.\n" + skipped.slice(0, 8).join("\n"));
      return;
    }
    const { error } = await supabase.from("ledger_entries").insert(out);
    if (error) {
      alert("Upload failed: " + error.message);
      return;
    }
    alert(`${out.length} entr${out.length === 1 ? "y" : "ies"} uploaded` + (!seeAll ? " into " + myCampus : "") + "." + (skipped.length ? `\n${skipped.length} row(s) skipped:\n` + skipped.slice(0, 8).join("\n") : ""));
    loadData();
  }

  const formCategories = categories.filter((c) => c.type === form.type);
  if (form.category && !formCategories.some((c) => c.name === form.category)) {
    formCategories.push({ id: "current", name: form.category, type: form.type });
  }

  return (
        <main className="flex flex-col gap-3 px-4 pb-4 pt-2">
      <input ref={fileRef} type="file" accept=".csv" className="hidden" onChange={handleBulkUpload} />

      

      {/* Title */}
      <section className="flex items-start justify-between gap-3">
        <h1 className="text-3xl font-bold text-navy">Ledger and Expenses</h1>
        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-2">
            
            <div className={field + " flex items-center gap-1"}>
              <Calendar className="size-4" />
              <input
                type="date"
                className="bg-transparent outline-none"
                value={from}
                max={to}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setFrom(e.target.value);
                  setPeriod("custom");
                }}
              />
              <span>-</span>
              <input
                type="date"
                className="bg-transparent outline-none"
                value={to}
                min={from}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setTo(e.target.value);
                  setPeriod("custom");
                }}
              />
            </div>
            {/* every user gets the dropdown; a campus user starts on their own campus */}
                        <label className="flex items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 text-white">
              <Building2 className="size-4" />
              <select className="bg-transparent text-xs font-medium outline-none" value={campus} onChange={(e) => setCampusSel(e.target.value)}>
                <option value="" className="text-black">All Campuses</option>
                {campusList.map((c) => (
                  <option key={c.name} value={c.name} className="text-black">{c.name}</option>
                ))}
              </select>
            </label>
            <Bell className="size-5 text-navy" />
            <div className="flex items-center gap-2">
              <div className="grid size-10 place-items-center rounded-full bg-navy text-white">{(profile?.fullName || "A").trim()[0]?.toUpperCase()}</div>
              <div className="leading-tight">
                <b className="text-sm text-navy">{profile?.fullName || "Admin"}</b>
                <small className="block text-xs text-slate-700">{seeAll ? "Administrator" : "Campus Staff"}</small>
              </div>
            </div>
          </div>
          <div className="flex gap-2">
            {/* Bulk Upload always saves into the user's own campus */}
            <button type="button" className={btn} onClick={() => fileRef.current?.click()}><Upload className="size-4" /> Bulk Upload</button>
            <button type="button" className={btn} onClick={() => exportCSV(records)}><Download className="size-4" /> Export</button>
          </div>
        </div>
      </section>

      {viewingOthers && (
        <section className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <Lock className="size-4 shrink-0" />
          <span>
            You are viewing {campus ? <b>{campus}</b> : <b>all campuses</b>}. You can only view the entries of other campuses.
            Only the entries of <b>{myCampus}</b> can be edited or deleted.
          </span>
        </section>
      )}

      <section className="grid grid-cols-[2fr_1fr] gap-3">
        {/* Left column */}
        <div className="flex flex-col gap-3">
          {/* Stats */}
          <div className="grid grid-cols-3 gap-3">
            {stats.map((s) => {
              const up = (s.ch ?? 0) >= 0;
              const good = s.goodWhenUp ? up : !up;
              return (
                <div key={s.title} className={card + " flex items-center gap-3"}>
                  <div className={"grid size-12 shrink-0 place-items-center rounded-full " + s.bg}>
                    <s.icon className={"size-5 " + s.iconColor} />
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold text-navy">{s.title}</h4>
                    <div className="text-xl font-bold text-navy">{show(s.value)}</div>
                    <div className="text-[0.65rem]">
                      {s.ch === null || loading ? (
                        <span className="text-slate-700">No previous period data</span>
                      ) : (
                        <>
                          <span className={"font-semibold " + (good ? "text-emerald-500" : "text-pinky")}>
                            {up ? "↑" : "↓"} {Math.abs(s.ch).toFixed(0)}%
                          </span>{" "}
                          <span className="text-slate-700">vs previous period</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
                    <div className="grid grid-cols-2 gap-3">
            <div className={card + " flex items-center gap-3"}>
              <div className="grid size-12 shrink-0 place-items-center rounded-full bg-orange-100">
                <Wallet className="size-5 text-orange-600" />
              </div>
              <div>
                <h4 className="text-xs font-semibold text-navy">Owner Took</h4>
                <div className="text-xl font-bold text-navy">{show(money(ownerTaken))}</div>
                <div className="text-[0.65rem] text-slate-700">In the selected period</div>
              </div>
            </div>
            <div className={card + " flex items-center gap-3"}>
              <div className="grid size-12 shrink-0 place-items-center rounded-full bg-emerald-100">
                <Scale className="size-5 text-emerald-600" />
              </div>
              <div>
                <h4 className="text-xs font-semibold text-navy">Cash in Hand</h4>
                <div className="text-xl font-bold text-navy">{show(money(cashInHand))}</div>
                <div className="text-[0.65rem] text-slate-700">Balance after owner withdrawals</div>
              </div>
            </div>
          </div>

          {/* Trend + donut */}
          <div className="grid grid-cols-[1.6fr_1fr] gap-3">
            <div className={card}>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-navy">Income vs Expenses Trend</h3>
                <div className="flex gap-3 text-[0.65rem]">
                  <span className="flex items-center gap-1"><i className="inline-block size-2 rounded-full bg-emerald-500"></i>Income</span>
                  <span className="flex items-center gap-1"><i className="inline-block size-2 rounded-full bg-orange-400"></i>Expenses</span>
                </div>
              </div>
              {inRange.length === 0 ? (
                <div className="grid h-32 place-items-center text-xs text-slate-700">No entries in this period.</div>
              ) : (
                <svg viewBox="0 0 300 130" className="w-full">
                  <polyline fill="none" stroke="#12c47a" strokeWidth="2" points={trend.map((t, i) => pt(i, t.income)).join(" ")} />
                  <polyline fill="none" stroke="#f5a623" strokeWidth="2" points={trend.map((t, i) => pt(i, t.expense)).join(" ")} />
                </svg>
              )}
              <div className="flex justify-between text-[0.55rem] text-slate-700">
                {trendLabels.map((t) => (
                  <span key={t.day}>{parse(t.day).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}</span>
                ))}
              </div>
            </div>

            <div className={card}>
              <h3 className="mb-2 text-sm font-semibold text-navy">Expense Breakdown</h3>
              <div className="flex flex-col items-center gap-2">
                <div className="grid size-24 place-items-center rounded-full" style={{ background: donutGradient }}>
                  <span className="grid size-16 place-content-center rounded-full bg-white text-center text-[0.5rem]">
                    Total Expenses
                    <b className="block text-xs">{Math.round(expense).toLocaleString("en-US")}</b>
                  </span>
                </div>
                <ul className="w-full space-y-1 text-[0.6rem]">
                  {breakdown.length === 0 && <li className="text-center text-slate-700">No expenses in this period.</li>}
                  {breakdown.map((e) => (
                    <li key={e.name} className="flex items-center gap-1.5">
                      <i className="inline-block size-2 rounded-full" style={{ background: e.color }}></i>
                      <span className="flex-1">{e.name}</span>
                      <b>{e.percent.toFixed(0)}%</b>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>

        {/* Right column */}
        <div className="flex flex-col gap-3">
          <div className={card}>
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-navy">
              <Zap className="size-4" /> Quick Actions
            </h3>
            <div className="flex flex-col gap-2">
              {quick.map((q) => (
                <Link key={q.name} href={q.href} className={"flex items-center gap-3 rounded-lg p-3 text-left text-white " + q.bg}>
                  <q.icon className="size-5 shrink-0" />
                  <div>
                    <b className="block text-xs">{q.name}</b>
                    <small className="text-[0.6rem] opacity-90">{q.note}</small>
                  </div>
                </Link>
              ))}
                                        <Link href="/ledger/owner" className="flex items-center gap-3 rounded-lg bg-emerald-600 p-3 text-left text-white hover:opacity-90">
                <Wallet className="size-5 shrink-0" />
                <div>
                  <b className="block text-xs">Today&apos;s Collection</b>
                  <small className="text-sm font-bold">{show(money(todayCollection))}</small>
                  <small className="block text-[0.6rem] opacity-90">Tap for owner withdrawals</small>
                </div>
              </Link>
            </div>
          </div>
                   
        </div>
      </section>

    {/* Ledger records */}
    <div className={card} ref={recordsRef}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-sm font-semibold text-navy">Ledger Records ({records.length})</h3>
        <select className={field} value={campus} onChange={(e) => setCampusSel(e.target.value)}>
          <option value="">All Campuses</option>
          {campusList.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
        </select>
                <select className={field} value={period} onChange={(e) => changePeriod(e.target.value)}>
          <option value="week">Last 7 Days</option>
          <option value="month">Last 1 Month</option>
          <option value="3months">Last 3 Months</option>
          <option value="year">Last 1 Year</option>
          <option value="custom">Custom Dates</option>
        </select>
        <select className={field} value={fCategory} onChange={(e) => setFCategory(e.target.value)}>
          <option value="">All Categories</option>
          {categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
        </select>
        <div className={field + " flex items-center gap-1"}>
          <Search className="size-3.5 text-slate-700" />
          <input className="w-28 text-xs outline-none" placeholder="Search description..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <button type="button" onClick={() => exportCSV(records)} className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-brand">
          <Download className="size-3.5" /> Export
        </button>
        {/* Add Entry always saves into the user's own campus (see the Add Expense page) */}
        <Link href="/ledger/new" className="flex items-center gap-1 rounded-lg bg-brand px-3 py-1.5 text-xs text-white">
          <Plus className="size-3.5" /> Add Entry
        </Link>
      </div>

      <table className="w-full text-left text-xs">
        <thead className="bg-blue-50">
          <tr>
            {["Date", "Campus", "Description", "Type", "Category", "Amount", "Balance", "Action"].map((h) => (
              <th key={h} className="p-2 font-semibold text-navy">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading && <tr><td colSpan={8} className="p-4 text-center text-slate-700">Loading...</td></tr>}
          {!loading && pageRows.length === 0 && (
            <tr><td colSpan={8} className="p-4 text-center text-slate-700">No entries found for this period.</td></tr>
          )}
          {pageRows.map((e) => (
            <tr key={e.id} className="border-b border-slate-100">
              <td className="p-2">{fmtDate(e.entry_date)}</td>
              <td className="p-2">{e.campus || "-"}</td>
              <td className="p-2">{e.description}</td>
              <td className="p-2"><span className={"rounded-full px-2.5 py-0.5 " + typePill[e.type]}>{e.type}</span></td>
              <td className="p-2">{e.category || "-"}</td>
              <td className="p-2">{money(e.amount)}</td>
              <td className="p-2">{money(balanceById.get(e.id) ?? 0)}</td>
              <td className="p-2">
                {canEdit(e) ? (
                  <span className="flex items-center gap-2 text-slate-700">
                    <button type="button" onClick={() => openEdit(e)} aria-label="Edit entry"><Pencil className="size-4" /></button>
                    <button type="button" onClick={() => deleteEntry(e)} aria-label="Delete entry"><Trash2 className="size-4 text-red-500" /></button>
                    <span className="text-[0.6rem] text-amber-600">{minutesLeft(e)} min left</span>
                  </span>
                ) : e.source_ref ? (
                  <span className="flex items-center gap-1 text-[0.65rem] text-slate-700"><Lock className="size-3" /> Auto (salary)</span>
                ) : ownsEntry(e) ? (
                  <span className="flex items-center gap-1 text-[0.65rem] text-slate-700"><Lock className="size-3" /> Locked (1 hour over)</span>
                ) : (
                  <span className="flex items-center gap-1 text-[0.65rem] text-slate-700"><Lock className="size-3" /> View only</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="mt-2 text-[0.65rem] text-slate-700">An entry can be edited or deleted only within 1 hour of being added.</p>

      <div className="mt-3 flex items-center justify-end gap-1 text-xs text-slate-700">
        <button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} className="rounded-md border border-slate-300 bg-white px-2.5 py-1 disabled:opacity-40">‹</button>
        {pageList(totalPages, currentPage).map((p, i) =>
          p === "..." ? (
            <span key={"d" + i} className="px-1">...</span>
          ) : (
            <button
              key={p}
              type="button"
              onClick={() => setPage(p as number)}
              className={"rounded-md border px-2.5 py-1 " + (p === currentPage ? "border-brand bg-brand text-white" : "border-slate-300 bg-white")}
            >
              {p}
            </button>
          )
        )}
        <button type="button" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)} className="rounded-md border border-slate-300 bg-white px-2.5 py-1 disabled:opacity-40">›</button>
      </div>
    </div>


      {/* Edit entry (opened by the pencil icon) */}
      {editOpen && (
        <Modal title="Edit Entry" onClose={() => setEditOpen(false)}>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="mb-1 block font-medium text-navy">Date *</label>
              <input type="date" className={field + " w-full"} value={form.entry_date} onChange={(e) => setForm({ ...form, entry_date: e.target.value })} />
            </div>
            <div>
              <label className="mb-1 block font-medium text-navy">Campus *</label>
              <select className={field + " w-full"} value={seeAll ? form.campus : myCampus} onChange={(e) => setForm({ ...form, campus: e.target.value })} disabled={!seeAll}>
                {seeAll && <option value="">Select campus</option>}
                {(seeAll ? campusList : campusList.filter((c) => sameText(c.name, myCampus))).map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
              </select>
            </div>
            <div className="col-span-2">
              <label className="mb-1 block font-medium text-navy">Description *</label>
              <input className={field + " w-full"} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </div>
            <div>
              <label className="mb-1 block font-medium text-navy">Type *</label>
              <select className={field + " w-full"} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as "Income" | "Expense", category: "" })}>
                <option value="Income">Income</option>
                <option value="Expense">Expense</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-navy">Category</label>
              <select className={field + " w-full"} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="">No category</option>
                {formCategories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
              </select>
            </div>
            <div className="col-span-2">
              <label className="mb-1 block font-medium text-navy">Amount (Rs) *</label>
              <input type="number" min="0" className={field + " w-full"} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setEditOpen(false)} className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs text-navy">Cancel</button>
            <button type="button" onClick={saveEntry} disabled={busy} className="rounded-lg bg-brand px-4 py-1.5 text-xs text-white disabled:opacity-60">
              {busy ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}