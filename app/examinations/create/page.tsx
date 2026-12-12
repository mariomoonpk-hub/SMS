"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useState, useEffect } from "react";
import Link from "next/link";
import { ArrowLeft, Building2, CalendarDays, ChevronDown, Download, FileText, Lock, Printer, Users, Plus, X, MoreVertical } from "lucide-react";
import html2canvas from "html2canvas-pro";
import { jsPDF } from "jspdf";
import { supabase } from "@/components/supabaseClient";
import { campuses } from "@/components/campusData";
import { useProfile } from "@/components/profileContext";

const card = "rounded-xl bg-white shadow-sm";
const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500";
const campusList = campuses.filter((c) => c.name !== "All Campuses");
const sameText = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();

// Date sheet ke text aur rang: yahan se badal sakte hain
const SCHOOL_NAME = "MUSLIM MODEL SCHOOL";
const LOGO = "/images/logo.png"; // public/images/logo.png
const HEAD = "#0a3f82";
const NAVY = "#0b3a7a";
const LINE = "#cfe3f7";

const typeOf = (t: string) => {
  const v = t.toLowerCase();
  return v.includes("final") ? "Final" : v.includes("mid") ? "Mid Term" : v.includes("month") ? "Monthly" : v.includes("week") ? "Weekly" : "Test";
};
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fmtDate = (s: string) => {
  const d = new Date(s);
  return isNaN(d.getTime()) ? "-" : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};
const dayName = (s: string) => {
  const d = new Date(s + "T00:00:00");
  return isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB", { weekday: "long" });
};
// "09:00" or "09:00:00" -> "9:00 AM"
const fmtTime = (t: unknown) => {
  const [h, m] = String(t ?? "").split(":");
  const hh = Number(h);
  if (isNaN(hh) || m === undefined) return "";
  return `${hh % 12 || 12}:${m.slice(0, 2)} ${hh >= 12 ? "PM" : "AM"}`;
};
// P.G, Nursery, Prep first, then the numbered classes
const classRank = (v: string) => {
  const t = v.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  if (/^\d/.test(t)) return 9;
  if (t.startsWith("pg") || t.startsWith("playgroup")) return 0;
  if (t.startsWith("nursery") || t.startsWith("nur")) return 1;
  if (t.startsWith("prep") || t.startsWith("kg") || t.startsWith("kindergarten")) return 2;
  return 3;
};
// One, Two, Three... ko alphabet ke bajaye sahi tarteeb mein rakhne ke liye
const WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const classNum = (v: string) => {
  const t = v.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  const w = WORDS.findIndex((x) => t.startsWith(x));
  return w >= 0 ? w + 1 : 0;
};
const classSort = (a: string, b: string) => classRank(a) - classRank(b) || classNum(a) - classNum(b) || a.localeCompare(b, undefined, { numeric: true });
function cval(row: any, keys: string[]) {
  for (const k of keys) if (row?.[k] !== undefined && row[k] !== null && String(row[k]).trim() !== "") return String(row[k]).trim();
  return "";
}
// Sirf class ka naam (section ke baghair): "One", "Two", "Prep" ...
const classLabel = (row: any) => cval(row, ["grade", "class_name", "class", "name", "title"]).replace(/^(grade|class)\s*/i, "").trim();
// students rows mein "name" student ka naam hota hai, is liye yahan sirf grade/class ke columns dekhte hain
const studentClassLabel = (s: any) => cval(s, ["grade", "class_name", "class"]).replace(/^(grade|class)\s*/i, "").trim();
// Purane exams mein class + section likha hai ("OneMANGO"): is se usay class ("One") banate hain
const fullLabel = (grade: string, row: any) => (grade ? grade + cval(row, ["section", "section_name"]) : "");

export default function CreateExam() {
  const startYear = new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1;
  const currentSession = `${startYear} - ${startYear + 1}`;
  const { isAdmin, campus: myCampus, ownsCampus } = useProfile();
  const [campusSel, setCampusSel] = useState<string | null>(null);
  const campus = campusSel ?? myCampus; // shuru mein apna campus
  const canCreate = !!campus && ownsCampus(campus);

  const [records, setRecords] = useState<any[]>([]);
  const [classRows, setClassRows] = useState<any[]>([]);
  const [studentRows, setStudentRows] = useState<any[]>([]);
  const [titleOptions, setTitleOptions] = useState<string[]>([]);
  const [subjectOptions, setSubjectOptions] = useState<string[]>([]);
  const [sessionList, setSessionList] = useState<string[]>([currentSession]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [menuKey, setMenuKey] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [date, setDate] = useState("");
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("12:00");
  const [session, setSession] = useState(currentSession);
  const [picked, setPicked] = useState<string[]>([]);
  const [fClass, setFClass] = useState("");
  const [fSubject, setFSubject] = useState("");
  const [fExam, setFExam] = useState("");

  // date sheet
  const [showSheet, setShowSheet] = useState(false);
  const [dsTitle, setDsTitle] = useState("");
  const [dsSession, setDsSession] = useState("");
  const [resultRows, setResultRows] = useState<any[]>([]);
  const [justCreated, setJustCreated] = useState(false);

    const [dsNotes, setDsNotes] = useState("");
  useEffect(() => {
    setDsNotes(localStorage.getItem("datesheet-notes") || "");
  }, []);

  async function loadData() {
    setLoading(true);
    // students ki grade/section/campus (1000 rows ki hadd se bachne ke liye pages mein)
    const stu: any[] = [];
    for (let i = 0; i < 30; i++) {
      const { data, error } = await supabase
        .from("students")
        .select("campus,grade,section")
        .order("id", { ascending: true })
        .range(i * 1000, i * 1000 + 999);
      if (error) {
        console.log(error);
        break;
      }
      stu.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    setStudentRows(stu);
    const [e, c, r, t] = await Promise.all([
      supabase.from("exams").select("*").order("exam_date", { ascending: true }),
      supabase.from("classes").select("*"),
      supabase.from("exam_results").select("*"),
      supabase.from("teachers").select("*"),
    ]);
    if (e.error) alert("Could not load exams: " + e.error.message);
    else setRecords(e.data || []);
    if (c.error) alert("Could not load classes: " + c.error.message);

    const val = (row: any, keys: string[]) => {
      for (const k of keys) if (row?.[k] !== undefined && row[k] !== null && String(row[k]).trim() !== "") return String(row[k]).trim();
      return "";
    };

    const uniq = (arr: string[]) => Array.from(new Set(arr.filter(Boolean)));

    setClassRows(c.data || []);
        setResultRows(r.data || []);
    setTitleOptions(uniq([...(e.data || []).map((x: any) => x.exam_title), ...(r.data || []).map((x: any) => x.exam_name)]).sort());
    setSubjectOptions(
      uniq([
        ...(e.data || []).map((x: any) => x.subject),
        ...(r.data || []).map((x: any) => x.subject),
        ...(t.data || []).flatMap((x: any) => val(x, ["subjects", "subject"]).split(",").map((v) => v.trim())),
      ]).sort()
    );
    setSessionList(uniq([currentSession, ...(e.data || []).map((x: any) => x.session), ...(r.data || []).map((x: any) => x.session)]).sort().reverse());
    setLoading(false);
  }
  // reload the classes and the students' classes, so a newly added class appears without a manual refresh
  async function refreshClasses() {
    const c = await supabase.from("classes").select("*");
    if (!c.error) setClassRows(c.data || []);
    const stu: any[] = [];
    for (let i = 0; i < 30; i++) {
      const { data, error } = await supabase
        .from("students")
        .select("campus,grade,section")
        .order("id", { ascending: true })
        .range(i * 1000, i * 1000 + 999);
      if (error) break;
      stu.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    setStudentRows(stu);
  }
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") refreshClasses();
    };
    window.addEventListener("focus", refreshClasses);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", refreshClasses);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  useEffect(() => {
    loadData();
  }, []);

    // "OneMANGO" -> "One" (purane exams jin mein section bhi likha hai)
  const sectionMap = new Map<string, string>();
  classRows.forEach((r) => {
    const g = classLabel(r);
    const f = fullLabel(g, r);
    if (g && f) sectionMap.set(f, g);
  });
  studentRows.forEach((s) => {
    const g = studentClassLabel(s);
    const f = fullLabel(g, s);
    if (g && f) sectionMap.set(f, g);
  });
  const baseClass = (name: unknown) => sectionMap.get(String(name ?? "")) ?? String(name ?? "");
  
  const classOptions = Array.from(
    new Set(
      [
        ...classRows.filter((x) => !campus || sameText(x.campus, campus)).map(classLabel),
        ...studentRows.filter((s) => !campus || sameText(s.campus, campus)).map(studentClassLabel),
      ].filter(Boolean)
    )
  ).sort(classSort);

  function addClass(v: string) {
    if (!v) return;
    if (v === "ALL") return setPicked([...classOptions]);
    setPicked((p) => (p.includes(v) ? p : [...p, v].sort(classSort)));
  }

  async function createExam() {
    if (!campus) return alert("Please select a campus first. An exam cannot be created for All Campuses.");
    if (!ownsCampus(campus)) return alert("You can only create exams for your own campus.");
    if (!title.trim()) return alert("Please select an exam title.");
    if (!subject.trim()) return alert("Please select a subject.");
    if (!date) return alert("Please select an exam date.");
    if (date < iso(new Date())) {
  return alert("Past date is not allowed. Please select today or a future date.");
}
    if (!start || !end) return alert("Please enter a start and an end time.");
    if (end <= start) return alert("The end time must be later than the start time.");
    if (picked.length === 0) return alert("Please select at least one class.");

    const examTitle = title.trim();
    const examSubject = subject.trim();
    const fresh = picked.filter(
     (c) => !records.some((r) => baseClass(r.class_name) === c && r.exam_title === examTitle && r.subject === examSubject && r.session === session && sameText(r.campus, campus))
    );
    if (fresh.length === 0) return alert("This exam already exists for the selected classes.");

    setBusy(true);
    const rows = fresh.map((c) => ({
      exam_title: examTitle,
      subject: examSubject,
      exam_date: date,
      start_time: start,
      end_time: end,
      session,
      class_name: c,
      exam_type: typeOf(examTitle),
      campus: isAdmin ? null : myCampus || null,
    }));
    const { error } = await supabase.from("exams").insert(rows);
    setBusy(false);
    if (error) return alert("Could not save: " + error.message);
    if (fresh.length < picked.length) alert(`${picked.length - fresh.length} class(es) already had this exam. The exam was created for the rest.`);
    setSubject("");
    setPicked([]);
    // is exam ki date sheet tayyar
    setDsTitle(examTitle);
    setDsSession(session);
    setJustCreated(true);
    loadData();
  }

  // group rows into class + exam records
  const campusRecords = records.filter((r) => !campus || !r.campus || sameText(r.campus, campus));
  const filterClassOptions = Array.from(new Set(campusRecords.map((r) => baseClass(r.class_name)).filter(Boolean))).sort(classSort);
  const filterSubjectOptions = Array.from(new Set(campusRecords.map((r) => String(r.subject)).filter(Boolean))).sort();
  const filterExamOptions = Array.from(new Set(campusRecords.map((r) => String(r.exam_title)).filter(Boolean))).sort();

  // ---------- Date sheet: rows = classes, columns = exam dates ----------
  const sheetSession = dsSession || session;
  const sheetTitles = Array.from(new Set(campusRecords.filter((r) => r.session === sheetSession).map((r) => String(r.exam_title)).filter(Boolean))).sort();
  const sheetTitle = sheetTitles.includes(dsTitle) ? dsTitle : sheetTitles[0] || "";
  const sheetRecords = campusRecords.filter((r) => r.session === sheetSession && r.exam_title === sheetTitle);
  const sheetDates = Array.from(new Set(sheetRecords.map((r) => String(r.exam_date)))).sort();
    // ---- Date sheet: rows = dates, columns = classes (sections ek hi column mein) ----
   // ---- Class ka naam sahi karna aur tarteeb: P.G, Nursery, Prep, One, Two, Three ... ----
  const NUM_WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
  const WORD_LABEL = ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
  const editDist = (a: string, b: string) => {
    const dp: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) dp[0][j] = j;
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++)
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return dp[a.length][b.length];
  };
  // class ka naam (galat spelling ya section ke saath bhi) -> sahi naam aur tarteeb ka number
  const canon = (raw: string): { key: string; label: string; rank: number } => {
    const t = gradeKey(raw).replace(/^(grade|class)/, "");
    if (!t) return { key: "x", label: raw.trim(), rank: 500 };
    const digits = t.match(/^\d+/);
    if (digits) {
      const n = parseInt(digits[0], 10);
      if (n >= 1 && n <= 12) return { key: "n" + n, label: WORD_LABEL[n - 1], rank: 10 + n };
    }
    if (t.startsWith("pg") || t.startsWith("playgroup")) return { key: "pg", label: "P.G", rank: 0 };
    if (t.startsWith("nur")) return { key: "nur", label: "Nursery", rank: 1 };
    if (t.startsWith("prep")) return { key: "prep", label: "Prep", rank: 2 };
    if (t.startsWith("kg") || t.startsWith("kindergarten")) return { key: "kg", label: "KG", rank: 3 };
    for (let i = 0; i < NUM_WORDS.length; i++) {
      const w = NUM_WORDS[i];
      const fuzzy = w.length >= 4; // chhote lafz (one, two, six, ten) mein ghalti nahi maani jati
      const lens = fuzzy ? [w.length - 1, w.length, w.length + 1] : [w.length];
      for (const L of lens) {
        if (t.length >= L && editDist(t.slice(0, L), w) <= (fuzzy ? 1 : 0)) {
          return { key: "n" + (i + 1), label: WORD_LABEL[i], rank: 11 + i };
        }
      }
    }
    return { key: "o" + t, label: raw.trim(), rank: 500 }; // pehchan na ho to sab se aakhir mein
  };
  const gradeKey = (g: string) => g.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
 
  const shortDate = (s: string) => {
    const d = new Date(s + "T00:00:00");
    return isNaN(d.getTime()) ? s : `${d.getDate()}-${d.getMonth() + 1}-${d.getFullYear()}`;
  };

   // exam ki class_name ("OneMANGO") se class ("One") aur section ("MANGO") alag karna.
  // Map classes aur students dono se banta hai, kyunke exam ke class naam students ke grade+section se bhi aate hain.
  const gradeMap = new Map<string, { grade: string; section: string }>();
  const addMap = (grade: string, section: string) => {
    const lbl = grade + section;
    if (lbl && !gradeMap.has(lbl)) gradeMap.set(lbl, { grade, section });
  };
  classRows.forEach((row) =>
    addMap(
      cval(row, ["grade", "class_name", "class", "name", "title"]).replace(/^(grade|class)\s*/i, "").trim(),
      cval(row, ["section", "section_name"])
    )
  );
  studentRows.forEach((s) =>
    addMap(cval(s, ["grade", "class_name", "class"]).replace(/^(grade|class)\s*/i, "").trim(), cval(s, ["section", "section_name"]))
  );
  // lambe section pehle, taake "Orange" aur "Range" jaise naam na takrayen
  const knownSections = Array.from(
    new Set([...classRows.map((x) => cval(x, ["section", "section_name"])), ...studentRows.map((x) => cval(x, ["section", "section_name"]))].filter(Boolean))
  ).sort((a, b) => b.length - a.length);
  const splitClass = (name: string) => {
    const hit = gradeMap.get(name);
    if (hit) return hit;
    const low = name.toLowerCase();
    for (const sec of knownSections) {
      if (low.length > sec.length && low.endsWith(sec.toLowerCase())) {
        return { grade: name.slice(0, name.length - sec.length).replace(/[\s\-_]+$/, "").trim(), section: name.slice(name.length - sec.length) };
      }
    }
    return { grade: name, section: "" };
  };
  const gradeOfRecord = (r: any) => splitClass(String(r.class_name)).grade;
  const sectionOfRecord = (r: any) => splitClass(String(r.class_name)).section;
  // "1" aur "One" ek hi class ginay jayein

  const colKeyOf = (r: any) => `${campus ? "" : r.campus || ""}|${canon(gradeOfRecord(r)).key}`;

  const sheetCols = (() => {
    const m = new Map<string, { key: string; grade: string; rank: number; campus: string }>();
    sheetRecords.forEach((r) => {
      const k = colKeyOf(r);
      if (!m.has(k)) {
        const c = canon(gradeOfRecord(r));
        m.set(k, { key: k, grade: c.label, rank: c.rank, campus: r.campus || "" });
      }
    });
    return Array.from(m.values()).sort((a, b) => a.rank - b.rank || a.grade.localeCompare(b.grade) || a.campus.localeCompare(b.campus));
  })();
  const colSections = new Map<string, Set<string>>();
  sheetRecords.forEach((r) => {
    const k = colKeyOf(r);
    if (!colSections.has(k)) colSections.set(k, new Set());
    const s = sectionOfRecord(r);
    if (s) colSections.get(k)!.add(s);
  });

  // Timing: sab exams ka sab se pehla start aur sab se aakhri end
  const hhmm = (t: unknown) => String(t ?? "").slice(0, 5);
  const sheetStart = sheetRecords.map((r) => hhmm(r.start_time)).filter(Boolean).sort()[0] || "";
  const sheetEnd = sheetRecords.map((r) => hhmm(r.end_time)).filter(Boolean).sort().slice(-1)[0] || "";
  const uniformTime = new Set(sheetRecords.map((r) => hhmm(r.start_time) + "-" + hhmm(r.end_time))).size <= 1;
  const sheetYear = sheetDates[0] ? sheetDates[0].slice(0, 4) : "";

  // Ek din + ek class ke subjects. Agar sirf kuch sections ka hai to section ka naam bhi likhta hai.
  const cellItems = (d: string, colKey: string) => {
    const by = new Map<string, { sections: Set<string>; time: string }>();
    sheetRecords
      .filter((r) => String(r.exam_date) === d && colKeyOf(r) === colKey)
      .forEach((r) => {
        const cur = by.get(String(r.subject)) || { sections: new Set<string>(), time: `${fmtTime(r.start_time)} - ${fmtTime(r.end_time)}` };
        const s = sectionOfRecord(r);
        if (s) cur.sections.add(s);
        by.set(String(r.subject), cur);
      });
    const all = colSections.get(colKey)?.size || 0;
    return Array.from(by.entries()).map(([subject, v]) => ({
      subject,
      time: v.time,
      label: v.sections.size > 0 && v.sections.size < all ? `${subject} (${Array.from(v.sections).sort().join(", ")})` : subject,
    }));
  };

  async function downloadSheetPdf() {
    const el = document.getElementById("datesheet");
    if (!el) return alert("There is no date sheet to download yet.");
    const canvas = await html2canvas(el, { scale: 2, backgroundColor: "#ffffff", useCORS: true });
    const pdf = new jsPDF("l", "mm", "a4");
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const margin = 8;
    const imgW = pageW - margin * 2;
    const imgH = (canvas.height * imgW) / canvas.width;
    const usableH = pageH - margin * 2;
    const img = canvas.toDataURL("image/png");
    let left = imgH;
    pdf.addImage(img, "PNG", margin, margin, imgW, imgH);
    left -= usableH;
    while (left > 0) {
      pdf.addPage();
      pdf.addImage(img, "PNG", margin, margin - (imgH - left), imgW, imgH);
      left -= usableH;
    }
    pdf.save(("date-sheet-" + sheetTitle + "-" + sheetSession).replace(/[^a-zA-Z0-9-]+/g, "-") + ".pdf");
  }

  const groups = new Map<string, any[]>();
  campusRecords
    .filter((r) => (!fClass || baseClass(r.class_name) === fClass) && (!fSubject || r.subject === fSubject) && (!fExam || r.exam_title === fExam))
    .forEach((r) => {
      const k = `${r.campus || ""}|${baseClass(r.class_name)}|${r.exam_title}|${r.session}`;
      groups.set(k, [...(groups.get(k) || []), r]);
    });
  const today = iso(new Date());
    // Result tab "bana" ginte hain jab is class ke is exam ke har subject ke marks save hon
  const clsKey = (v: unknown) => {
    const t = String(v ?? "").trim().toLowerCase().replace(/^(grade|class)\s*/, "").replace(/[^a-z0-9]/g, "");
    return /^\d+(st|nd|rd|th)?$/.test(t) ? t.replace(/\D/g, "") : t;
  };
    // Result ka haal: "none" / "partial" / "done"
  const resultState = (rows: any[]): "none" | "partial" | "done" => {
    const first = rows[0];
    const subs = Array.from(new Set(rows.map((r) => String(r.subject))));
    const grade = clsKey(baseClass(first.class_name));

    // Is class ke sections (students se). Agar pata na chale to marks wale sections se.
    const sections = new Set<string>();
    studentRows.forEach((s) => {
      if (first.campus && !sameText(s.campus, first.campus)) return;
      if (clsKey(studentClassLabel(s)) === grade) sections.add(String(s.section ?? "").trim().toLowerCase());
    });
    if (sections.size === 0) sections.add("");

    const marked = (sec: string, sub: string) =>
      resultRows.some(
        (x) =>
          sameText(x.exam_name, first.exam_title) &&
          x.session === first.session &&
          sameText(x.subject, sub) &&
          (!first.campus || sameText(x.campus, first.campus)) &&
          clsKey(baseClass(String(x.grade))) === grade &&
          (sec === "" || String(x.section ?? "").trim().toLowerCase() === sec)
      );

    let done = 0;
    let total = 0;
    sections.forEach((sec) =>
      subs.forEach((sub) => {
        total++;
        if (marked(sec, sub)) done++;
      })
    );
    return done === 0 ? "none" : done === total ? "done" : "partial";
  };
  const list = Array.from(groups.entries())
    .map(([key, rows]) => {
      const dates = rows
  .map((r) => String(r.exam_date).slice(0, 10))
  .filter(Boolean)
  .sort();
      return {
        key,
        ids: rows.map((r) => r.id),
        cls: baseClass(rows[0].class_name),
        campus: rows[0].campus || "",
        title: rows[0].exam_title,
        first: dates[0],
        session: rows[0].session,
        type: rows[0].exam_type || typeOf(rows[0].exam_title),
        subjects: Array.from(new Set(rows.map((r) => String(r.subject)))).sort(),
                 status:
          dates[dates.length - 1] < today
            ? resultState(rows) === "done"
              ? "Completed"
              : resultState(rows) === "partial"
                ? "Partial Complete"
                : "Pending"
            : dates.includes(today)
              ? "Today"
              : dates[0] < today
                ? "In Progress"
                : "Upcoming",
last: dates[dates.length - 1],
      };
    })
    .sort((a, b) => (a.first < b.first ? 1 : a.first > b.first ? -1 : classSort(a.cls, b.cls)));

  async function deleteGroup(g: (typeof list)[number]) {
    setMenuKey(null);
    if (!ownsCampus(g.campus)) return alert("You can only delete exams of your own campus.");
    if (!confirm(`Delete the "${g.title}" exam of ${g.cls}? All its subjects will be removed.`)) return;
    const { error } = await supabase.from("exams").delete().in("id", g.ids);
    if (error) return alert("Could not delete: " + error.message);
    loadData();
  }

  const label = "mb-1 block text-xs font-semibold text-navy";

  return (
    <main className="flex flex-col gap-3 p-4">
      <style>{`
@page { size: A4 landscape; margin: 8mm; }
@media print {
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body * { visibility: hidden; }
  #datesheet, #datesheet * { visibility: visible; }
  #datesheet-overlay { position: absolute !important; inset: 0 !important; overflow: visible !important; background: white !important; }
  #datesheet-scroll { overflow: visible !important; padding: 0 !important; }
  #datesheet { position: absolute; left: 0; top: 0; width: 100% !important; min-width: 0 !important; }
}`}</style>

      <section>
        <Link href="/examinations" className="mb-2 flex w-fit items-center gap-2 text-sm text-brand hover:underline">
          <ArrowLeft className="size-4" /> Back to Examinations
        </Link>
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <span className="grid size-14 place-items-center rounded-xl bg-brand text-white"><FileText className="size-7" /></span>
            <div>
              <h1 className="text-3xl font-bold text-navy">Create New Exam</h1>
              <p className="text-sm text-brand">Create a new exam and assign it to classes.</p>
            </div>
          </div>

          {/* Campus (right side) */}
          <label className="relative flex w-fit items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-white shadow-sm">
            <Building2 className="size-4" />
            <select
              className="min-w-40 cursor-pointer appearance-none bg-transparent pr-6 text-sm font-semibold text-white outline-none"
              value={campus}
              onChange={(e) => { setCampusSel(e.target.value); setPicked([]); }}
            >
              <option value="" className="text-navy">All Campuses</option>
              {campusList.map((c) => <option key={c.name} value={c.name} className="text-navy">{c.name}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 size-4" />
          </label>
        </div>
      </section>

      {!canCreate && (
        <p className="flex items-center gap-2 rounded-lg bg-amber-50 px-4 py-2 text-xs text-amber-700">
          <Lock className="size-4 shrink-0" />
          {campus ? `${campus} data is view-only.` : "Showing data of all campuses."}{" "}
          To create a new exam, {isAdmin ? "select a campus." : `select your own campus (${myCampus || "-"}).`}
        </p>
      )}

      {/* Exam banane ke baad date sheet ka banner */}
      {justCreated && (
        <div className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <CalendarDays className="size-4 shrink-0" />
          Exam created. The date sheet for this exam is ready.
          <button type="button" onClick={() => { setShowSheet(true); setJustCreated(false); }} className="ml-auto rounded-lg bg-brand px-4 py-1.5 text-xs font-semibold text-white hover:opacity-90">
            View Date Sheet
          </button>
          <button type="button" onClick={() => setJustCreated(false)} aria-label="Close"><X className="size-4" /></button>
        </div>
      )}

      {/* Exam details */}
      <section className={card + " p-5"}>
        <h3 className="mb-4 flex items-center gap-2 text-lg font-bold text-navy"><FileText className="size-5 text-brand" /> Exam Details</h3>
        <div className="grid grid-cols-6 gap-4">
          <div>
            <label className={label}>Exam Title <span className="text-red-500">*</span></label>
            <input className={field} list="exam-titles" placeholder="Select or type exam title" value={title} onChange={(e) => setTitle(e.target.value)} />
            <datalist id="exam-titles">{titleOptions.map((t) => <option key={t} value={t} />)}</datalist>
          </div>
          <div>
            <label className={label}>Select Subject <span className="text-red-500">*</span></label>
            <input className={field} list="exam-subjects" placeholder="Select or type subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
            <datalist id="exam-subjects">{subjectOptions.map((s) => <option key={s} value={s} />)}</datalist>
          </div>
          <div>
            <label className={label}>Exam Date <span className="text-red-500">*</span></label>
          <input
  type="date"
  className={field}
  value={date}
  min={iso(new Date())}
  onChange={(e) => {
    const selectedDate = e.target.value;

    if (selectedDate && selectedDate < iso(new Date())) {
      alert("Past date is not allowed. Please select today or a future date.");
      setDate("");
      return;
    }

    setDate(selectedDate);
  }}
/>
          </div>
          <div>
            <label className={label}>Start Time <span className="text-red-500">*</span></label>
            <input type="time" className={field} value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div>
            <label className={label}>End Time <span className="text-red-500">*</span></label>
            <input type="time" className={field} value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
          <div>
            <label className={label}>Academic Session <span className="text-red-500">*</span></label>
            <select className={field} value={session} onChange={(e) => setSession(e.target.value)}>
              {sessionList.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
        </div>
      </section>

      {/* Select classes */}
      <section className={card + " p-5"}>
        <h3 className="mb-4 flex items-center gap-2 text-lg font-bold text-navy"><Users className="size-5 text-brand" /> Select Classes</h3>
        <div className="grid grid-cols-[1fr_1.3fr_auto] items-end gap-4">
          <div>
            <label className={label}>All Classes</label>
            <select className={field} value="" onChange={(e) => addClass(e.target.value)}>
              <option value="">Select class to add</option>
              <option value="ALL">Select All Classes</option>
              {classOptions.filter((c) => !picked.includes(c)).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            {!loading && classOptions.length === 0 && <p className="mt-1 text-[0.65rem] text-red-500">No classes found in the database.</p>}
          </div>
          <div>
            <label className={label}>Selected Classes ({picked.length})</label>
            <div className="flex min-h-11 flex-wrap items-center gap-2 rounded-lg border border-slate-300 bg-sky-50 px-3 py-2">
              {picked.length === 0 && <span className="text-xs text-muted">No classes selected</span>}
              {picked.map((c) => (
                <span key={c} className="flex items-center gap-1 rounded-full bg-sky-100 px-3 py-1 text-xs font-medium text-brand">
                  {c}
                  <button type="button" onClick={() => setPicked(picked.filter((x) => x !== c))} aria-label={"Remove " + c}><X className="size-3" /></button>
                </span>
              ))}
              {picked.length > 0 && <button type="button" onClick={() => setPicked([])} className="ml-auto text-xs text-brand">Clear All</button>}
            </div>
          </div>
          <button type="button" onClick={createExam} disabled={busy || !canCreate} className="flex items-center gap-2 rounded-lg bg-brand px-6 py-3 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60">
            <Plus className="size-4" /> {busy ? "Saving..." : "Create Exam"}
          </button>
        </div>
      </section>

      {/* Exam records */}
      <section className={card + " p-5"}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-lg font-bold text-navy"><FileText className="size-5 text-brand" /> Exam Records</h3>
          <button type="button" onClick={() => setShowSheet(true)} className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-brand hover:bg-slate-50">
            <CalendarDays className="size-4" /> Date Sheet
          </button>
        </div>
        <div className="mb-4 grid grid-cols-3 gap-4">
          <div>
            <label className={label}>Class</label>
            <select className={field} value={fClass} onChange={(e) => setFClass(e.target.value)}>
              <option value="">All Classes</option>
              {filterClassOptions.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className={label}>Subject</label>
            <select className={field} value={fSubject} onChange={(e) => setFSubject(e.target.value)}>
              <option value="">All Subjects</option>
              {filterSubjectOptions.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label className={label}>Exam</label>
            <select className={field} value={fExam} onChange={(e) => setFExam(e.target.value)}>
              <option value="">All Exams</option>
              {filterExamOptions.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-blue-50">
            <tr>{["Class", "Exam", "Exam Date", "Academic Year", "Exam Type", "Subjects", "Result Status", ""].map((h) => <th key={h} className="p-3 font-semibold text-navy">{h}</th>)}</tr>
          </thead>
          <tbody>
            {loading && <tr><td colSpan={8} className="p-4 text-center text-muted">Loading...</td></tr>}
            {!loading && list.length === 0 && <tr><td colSpan={8} className="p-4 text-center text-muted">No exams have been created yet.</td></tr>}
            {list.map((g) => (
              <tr key={g.key} className="border-b border-slate-100">
                <td className="p-3 font-semibold text-navy">
                  {g.cls}
                  {!campus && g.campus && <small className="block text-[0.65rem] font-normal text-muted">{g.campus}</small>}
                </td>
                <td className="p-3 text-brand">{g.title}</td>
                <td className="p-3 text-brand">{g.first === g.last
  ? fmtDate(g.first)
  : `${fmtDate(g.first)} - ${fmtDate(g.last)}`}</td>
                <td className="p-3 text-brand">{g.session}</td>
                <td className="p-3 text-brand">{g.type}</td>
                <td className="p-3 text-navy">{g.subjects.join(", ")}</td>
                <td className="p-3">
 <span
  className={
    "rounded-full px-3 py-1 text-xs " +
    (g.status === "Completed"
      ? "bg-emerald-100 text-emerald-700"
      : g.status === "Pending"
        ? "bg-red-100 text-red-600"
        : g.status === "Partial Complete"
          ? "bg-orange-100 text-orange-700"
        : g.status === "Today"
          ? "bg-blue-100 text-blue-700"
          : g.status === "In Progress"
            ? "bg-violet-100 text-violet-700"
            : "bg-amber-100 text-amber-700")
  }
>
  {g.status}
</span>
                </td>
                <td className="relative p-3">
                  {ownsCampus(g.campus) ? (
                    <button type="button" onClick={() => setMenuKey(menuKey === g.key ? null : g.key)} aria-label="More"><MoreVertical className="size-4 text-navy" /></button>
                  ) : (
                    <span title="View only (exam of another campus)"><Lock className="size-3.5 text-slate-300" /></span>
                  )}
                  {menuKey === g.key && (
                    <>
                      <div className="fixed inset-0 z-10" onClick={() => setMenuKey(null)} />
                      <div className="absolute right-3 top-9 z-20 w-36 rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                        <button type="button" onClick={() => deleteGroup(g)} className="block w-full px-3 py-1.5 text-left text-xs text-red-500 hover:bg-red-50">Delete exam</button>
                      </div>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

          {/* ================= DATE SHEET ================= */}
      {showSheet && (
        <div id="datesheet-overlay" className="fixed inset-0 z-[100] flex flex-col bg-slate-100">
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-6 py-3 print:hidden">
            <button type="button" onClick={() => setShowSheet(false)} className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-navy hover:bg-slate-50">
              <ArrowLeft className="size-4" /> Back
            </button>
            <h3 className="mr-auto flex items-center gap-2 text-lg font-bold text-navy"><CalendarDays className="size-5 text-brand" /> Date Sheet</h3>
            <select className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none" value={sheetTitle} onChange={(e) => setDsTitle(e.target.value)}>
              {sheetTitles.length === 0 && <option value="">No exams</option>}
              {sheetTitles.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <select className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none" value={sheetSession} onChange={(e) => { setDsSession(e.target.value); setDsTitle(""); }}>
              {sessionList.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <button type="button" onClick={downloadSheetPdf} disabled={sheetCols.length === 0} className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-brand disabled:opacity-50">
              <Download className="size-4" /> Download PDF
            </button>
            <button type="button" onClick={() => window.print()} disabled={sheetCols.length === 0} className="flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-xs font-medium text-white disabled:opacity-50">
              <Printer className="size-4" /> Print
            </button>
          </div>

          <div className="border-b border-slate-200 bg-white px-6 pb-3 print:hidden">
            <label className="mb-1 block text-xs font-semibold text-navy">Notes (sheet ke neeche chhapenge, har line alag likhein)</label>
            <textarea
              rows={2}
              dir="auto"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500"
              placeholder="Maslan: PTM will be held on Saturday, 9th January 2027 (8:30am to 2:00pm)"
              value={dsNotes}
              onChange={(e) => {
                setDsNotes(e.target.value);
                localStorage.setItem("datesheet-notes", e.target.value);
              }}
            />
          </div>

          <div id="datesheet-scroll" className="flex-1 overflow-auto p-6">
            {sheetCols.length === 0 ? (
              <p className="p-10 text-center text-sm text-muted">No exam has been created for this session yet. Create an exam and its date sheet will appear here.</p>
            ) : (
              <div
                id="datesheet"
                className="mx-auto overflow-hidden border-[5px] bg-white"
                style={{ borderColor: HEAD, color: NAVY, minWidth: Math.max(760, 150 + sheetCols.length * 100) }}
              >
                <div className="flex items-center gap-4 px-6 py-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={LOGO} alt="" className="h-16 w-16 shrink-0 object-contain" onError={(e) => ((e.currentTarget as HTMLImageElement).style.display = "none")} />
                  <div className="mr-auto">
                    <h2 className="text-2xl font-extrabold tracking-wide">{SCHOOL_NAME}</h2>
                    <p className="font-serif text-sm tracking-wider">Knowledge &nbsp;&bull;&nbsp; Character &nbsp;&bull;&nbsp; Success</p>
                  </div>
                  <div className="text-right text-sm font-semibold">{campus || "All Campuses"}</div>
                </div>

                <div className="px-6 pb-6">
                  <div className="flex justify-center">
                    <span className="rounded-full px-10 py-1.5 text-2xl font-extrabold tracking-wide text-white" style={{ background: HEAD }}>DATE SHEET</span>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-4">
                    <p className="text-base font-bold">{sheetTitle}, {sheetYear}</p>
                    {sheetStart && sheetEnd && <p className="text-sm font-bold">Timing {fmtTime(sheetStart)} to {fmtTime(sheetEnd)}</p>}
                  </div>

                  <table className="mt-2 w-full border-collapse text-center text-[12px]" style={{ color: NAVY }}>
                    <thead>
                      <tr className="text-white" style={{ background: HEAD }}>
                        <th className="w-32 border px-2 py-2 text-left" style={{ borderColor: LINE }}>Date / Day</th>
                        {sheetCols.map((c) => (
                          <th key={c.key} className="border px-2 py-2 font-semibold leading-tight" style={{ borderColor: LINE }}>
                            {c.grade}
                            {!campus && c.campus && <small className="block text-[10px] font-normal">{c.campus}</small>}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sheetDates.map((d, i) => (
                        <tr key={d} style={{ background: i % 2 ? "#ffffff" : "#eef6fd" }}>
                          <td className="whitespace-nowrap border px-2 py-2 text-left" style={{ borderColor: LINE }}>
                            <b>{dayName(d)}</b>
                            <div className="text-[11px]">{shortDate(d)}</div>
                          </td>
                          {sheetCols.map((c) => (
                            <td key={c.key} className="border px-2 py-2 align-middle font-semibold" style={{ borderColor: LINE }}>
                              {cellItems(d, c.key).map((it) => (
                                                              <div key={it.subject}>
                                  {it.label}
                                </div>
                              ))}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  {dsNotes.trim() && (
                    <ul className="mt-4 space-y-1 text-[12px] font-semibold">
                      {dsNotes
                        .split("\n")
                        .filter((l) => l.trim())
                        .map((l, i) => (
                          <li key={i} dir="auto">&bull; {l}</li>
                        ))}
                    </ul>
                  )}

                  <div className="mt-10 flex items-end justify-between px-4 text-xs font-bold">
                    {["Exam Controller", "Principal"].map((s) => (
                      <div key={s} className="w-44 border-t pt-1 text-center" style={{ borderColor: NAVY }}>{s}</div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}