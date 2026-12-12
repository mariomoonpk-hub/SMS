"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useState, useEffect } from "react";
import { Search, CheckCircle2, XCircle, Wallet } from "lucide-react";
import { supabase } from "@/components/supabaseClient";
import { useProfile } from "@/components/profileContext";

const card = "rounded-xl border border-slate-100 bg-white p-4 shadow-sm";
const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none";
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// The school session: March 2026 to February 2027
const SESSION: string[] = Array.from({ length: 12 }, (_, i) => {
  const m = 3 + i;
  return `${m > 12 ? 2027 : 2026}-${String(m > 12 ? m - 12 : m).padStart(2, "0")}`;
});
const monthLabel = (p: string) => {
  const [y, m] = p.split("-");
  return `${MONTH_NAMES[Number(m) - 1]} ${y}`;
};
const num = (v: unknown) => Number(v) || 0;
const money = (n: number) => "Rs. " + Math.round(n).toLocaleString("en-US");
// like "Seven - B"
const classText = (s: any) => [s?.grade, s?.section].filter(Boolean).join(" - ") || "-";

type MonthState = "paid" | "partial" | "pending" | "upcoming" | "none";
const badge: Record<MonthState, string> = {
  paid: "bg-emerald-100 text-emerald-700",
  partial: "bg-amber-100 text-amber-700",
  pending: "bg-red-100 text-red-600",
  upcoming: "bg-slate-100 text-slate-500",
  none: "bg-slate-100 text-slate-400",
};
const badgeText: Record<MonthState, string> = { paid: "Paid", partial: "Partial", pending: "Unpaid", upcoming: "Upcoming", none: "No record" };

export default function StudentFeeMonths() {
  const { profile, isAdmin, campus: myCampus } = useProfile();
  // a user of "All Campuses" (or the admin) works with every campus
  const seeAll = isAdmin || (!!profile && (!myCampus || /^all\b/i.test(myCampus)));

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [student, setStudent] = useState<any | null>(null);
  const [fees, setFees] = useState<any[]>([]);
  const [loadingFees, setLoadingFees] = useState(false);
  const [error, setError] = useState("");

  const nowD = new Date();
  const nowPeriod = `${nowD.getFullYear()}-${String(nowD.getMonth() + 1).padStart(2, "0")}`;

  // search students (a campus user only finds the students of their own campus)
  useEffect(() => {
    const q = query.trim().replace(/[,()%*]/g, " ").trim();
    if (q.length < 2 || !profile) {
      setResults([]);
      return;
    }
    const t = setTimeout(async () => {
      setSearching(true);
      let req = supabase
        .from("students")
        .select("id,name,father_name,grade,section,campus,status,registration_number,monthly_fee,is_free")
        .or(`name.ilike.%${q}%,father_name.ilike.%${q}%,registration_number.ilike.%${q}%`)
        .order("name")
        .limit(15);
      if (!seeAll) req = req.ilike("campus", myCampus);
      const { data, error: err } = await req;
      setSearching(false);
      if (err) {
        setError(err.message);
        return;
      }
      setError("");
      setResults(data || []);
    }, 300);
    return () => clearTimeout(t);
  }, [query, seeAll, profile?.id]);

  // load the monthly fee rows of the selected student
  async function pick(s: any) {
    setStudent(s);
    setResults([]);
    setQuery("");
       // a Free student has no fees: nothing is loaded
    if (s.is_free) {
      setFees([]);
      setError("");
      return;
    }
    setLoadingFees(true);
    setError("");
    const { data, error: err } = await supabase
      .from("student_fees")
      .select("id,period,amount,paid_amount,status,paid_date,receipt_no,method")
      .eq("student_id", s.id)
      .eq("fee_type", "Monthly Fee");
    setLoadingFees(false);
    if (err) {
      setError(err.message);
      setFees([]);
      return;
    }
    setFees(data || []);
  }

  const byPeriod = new Map<string, any>();
  fees.forEach((f) => byPeriod.set(String(f.period), f));

  const months = SESSION.map((p) => {
    const row = byPeriod.get(p);
    let state: MonthState;
    if (!row) state = p > nowPeriod ? "upcoming" : "none";
    else {
      const amt = num(row.amount);
      const paid = num(row.paid_amount);
      state = String(row.status).toLowerCase() === "paid" || (amt > 0 && paid >= amt) ? "paid" : paid > 0 ? "partial" : "pending";
    }
    return { p, row, state };
  });
  const paidMonths = months.filter((m) => m.state === "paid");
  const unpaidMonths = months.filter((m) => m.state === "pending" || m.state === "partial");
  const totalPaid = months.reduce((s, m) => s + (m.row ? num(m.row.paid_amount) : 0), 0);
  const totalPending = unpaidMonths.reduce((s, m) => s + Math.max(0, num(m.row.amount) - num(m.row.paid_amount)), 0);

  return (
    <main className="flex flex-col gap-4 p-4">
      <div>
        <h1 className="flex items-center gap-3 text-2xl font-bold text-navy">
          <Wallet className="size-7" /> Student Fee Months
        </h1>
        <p className="mt-1 text-sm text-muted">Search a student to see which months are paid and which are unpaid (March 2026 to February 2027).</p>
      </div>

      <div className="relative max-w-xl">
        <div className={field + " flex items-center gap-2"}>
          <Search className="size-4 text-brand" />
          <input
            className="w-full bg-transparent outline-none"
            placeholder="Search by name, father name or student ID..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {(results.length > 0 || searching) && (
          <div className="absolute z-10 mt-1 max-h-80 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
            {searching && <div className="p-3 text-xs text-muted">Searching...</div>}
            {results.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => pick(s)}
                className="flex w-full items-center justify-between gap-3 border-b border-slate-100 px-3 py-2 text-left text-xs hover:bg-blue-50"
              >
                <span>
                  <b className="text-navy">{s.name}</b>
                  <span className="block font-normal text-muted">
                    {s.father_name || "-"} | <b className="font-bold text-navy">{classText(s)}</b>
                  </span>
                </span>
                <span className="text-right font-normal text-muted">
                  {s.registration_number}
                  <span className="block">{s.campus}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</div>}

      {student?.is_free && (
        <div className={card}>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold text-navy">{student.name}</h2>
            <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-xs text-violet-700">Free</span>
          </div>
          <p className="text-xs font-normal text-muted">
            Father: {student.father_name || "-"} | Student ID: {student.registration_number || "-"}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <span className="rounded-md bg-blue-50 px-2 py-0.5 text-sm font-bold text-navy">Class: {classText(student)}</span>
            <span className="font-normal">{student.campus}</span>
          </p>
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-center text-base font-semibold text-emerald-700">
            Free student, has no fees.
          </div>
        </div>
      )}

      {student && !student.is_free && (
        <>
          <div className={card + " flex flex-wrap items-center justify-between gap-3"}>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-semibold text-navy">{student.name}</h2>
                <span className={"rounded-full px-2.5 py-0.5 text-xs " + (String(student.status).toLowerCase() === "left" ? "bg-slate-200 text-slate-600" : "bg-emerald-100 text-emerald-700")}>
                  {student.status}
                </span>
              </div>
              {/* father name first, then the student ID. The class is bold and stands out. */}
              <p className="text-xs font-normal text-muted">
                Father: {student.father_name || "-"} | Student ID: {student.registration_number || "-"}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                <span className="rounded-md bg-blue-50 px-2 py-0.5 text-sm font-bold text-navy">Class: {classText(student)}</span>
                <span className="font-normal">{student.campus}</span>
              </p>
            </div>
            <div className="text-right">
              <div className="text-xs text-muted">Monthly fee</div>
              <div className="text-xl font-bold text-navy">{money(num(student.monthly_fee))}</div>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-3">
            <div className={card}><div className="text-xs text-muted">Paid months</div><div className="text-2xl font-bold text-emerald-600">{paidMonths.length}</div></div>
            <div className={card}><div className="text-xs text-muted">Unpaid months</div><div className="text-2xl font-bold text-red-500">{unpaidMonths.length}</div></div>
            <div className={card}><div className="text-xs text-muted">Total paid</div><div className="text-xl font-bold text-navy">{money(totalPaid)}</div></div>
            <div className={card}><div className="text-xs text-muted">Total pending</div><div className="text-xl font-bold text-navy">{money(totalPending)}</div></div>
          </div>

          {loadingFees && <p className="text-xs text-muted">Loading fee records...</p>}
          {!loadingFees && fees.length === 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              There are no fee records for this student in the school&apos;s fee reports.
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className={card}>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-navy">
                <CheckCircle2 className="size-4 text-emerald-600" /> Paid months ({paidMonths.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {paidMonths.length === 0 && <span className="text-xs text-muted">None</span>}
                {paidMonths.map((m) => (
                  <span key={m.p} className="rounded-full bg-emerald-100 px-3 py-1 text-xs text-emerald-700">{monthLabel(m.p)}</span>
                ))}
              </div>
            </div>
            <div className={card}>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-navy">
                <XCircle className="size-4 text-red-500" /> Unpaid months ({unpaidMonths.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {unpaidMonths.length === 0 && <span className="text-xs text-muted">None</span>}
                {unpaidMonths.map((m) => (
                  <span key={m.p} className="rounded-full bg-red-100 px-3 py-1 text-xs text-red-600">{monthLabel(m.p)}</span>
                ))}
              </div>
            </div>
          </div>

          <div className={card}>
            <h3 className="mb-2 text-sm font-semibold text-navy">Month by month</h3>
            <table className="w-full text-left text-xs">
              <thead className="bg-blue-50">
                <tr>
                  {["Month", "Status", "Fee", "Paid", "Paid on", "Receipt"].map((h) => (
                    <th key={h} className="p-2 font-semibold text-navy">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {months.map((m) => (
                  <tr key={m.p} className="border-b border-slate-100 text-muted">
                    <td className="p-2 text-navy">{monthLabel(m.p)}</td>
                    <td className="p-2"><span className={"rounded-full px-2.5 py-0.5 " + badge[m.state]}>{badgeText[m.state]}</span></td>
                    <td className="p-2">{m.row ? money(num(m.row.amount)) : "-"}</td>
                    <td className="p-2">{m.row ? money(num(m.row.paid_amount)) : "-"}</td>
                    <td className="p-2">{m.row?.paid_date || "-"}</td>
                    <td className="p-2">{m.row?.receipt_no || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  );
}