"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useState, useEffect } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import { Search, FileText, ListChecks, Download, Printer, Info, ArrowLeft } from "lucide-react";
import { campuses } from "@/components/campusData";
import { supabase } from "@/components/supabaseClient";
import html2canvas from "html2canvas-pro";
import { jsPDF } from "jspdf";

const TABLE = "exam_results";
const LOGO = "/images/logo.png"; // public/images/logo.png (extension apni file ke mutabiq)

// Card ke text: yahan se badal sakte hain
const SCHOOL_NAME = "MUSLIM MODEL HIGH SCHOOL PATTOKI";
const PASS_PERCENT = 40; // is se kam percentage par Fail

const card = "rounded-xl bg-white shadow-sm";
const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500";
const campusList = campuses.filter((c) => c.name !== "All Campuses");


// Supabase se tamam records 1000-1000 ke batches mein load karein
async function fetchAllRows(tableName: string) {
  const allRows: any[] = [];
  const batchSize = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from(tableName)
      .select("*")
      .range(from, from + batchSize - 1);

    if (error) {
      throw new Error(`Could not load ${tableName}: ${error.message}`);
    }

    const batch = data || [];
    allRows.push(...batch);

    if (batch.length < batchSize) break;

    from += batchSize;
  }

  return allRows;
}

const K = {
  sid: ["student_id"],
  name: ["student_name", "name", "full_name"],
  cls: ["class", "class_name", "grade"],
  section: ["section", "section_name"],
  subject: ["subject", "subject_name"],
  exam: ["exam_type", "exam_name", "exam", "term"],
  total: ["total_marks", "max_marks", "total"],
  obtained: ["obtained_marks", "marks_obtained", "marks", "obtained"],
  father: ["father_name", "father"],
  admission: ["admission_no", "registration_no", "reg_no", "admission_number"],
  dob: ["date_of_birth", "dob"],
  roll: ["roll_no", "roll_number"],
};

const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();
const num = (v: unknown) => Number(v) || 0;
function get(row: any, keys: string[]) {
  if (!row) return "";
  for (const k of keys) {
    if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== "") return row[k];
  }
  return "";
}
const className = (v: unknown) => {
  const s = String(v ?? "").trim();
  if (!s) return "-";
  return /^\d+$/.test(s) ? "Class " + s : s;
};
// "Grade 8" / "Class 8" -> "8", "P.G" -> "P.G"
const classShort = (v: unknown) => String(v ?? "").trim().replace(/^(grade|class)\s*/i, "") || "-";

// Grade scale: sirf yahan badlein
const gradeOf = (p: number) => (p >= 85 ? "A+" : p >= 70 ? "A" : p >= 60 ? "B" : p >= 50 ? "C" : p >= 40 ? "D" : "F");

export default function GenerateResultCard() {
  const [results, setResults] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [classRows, setClassRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [dCampus, setDCampus] = useState("");
  const [dClass, setDClass] = useState("");
  const [dSection, setDSection] = useState("");
  const [dSubject, setDSubject] = useState("");
  const [dExam, setDExam] = useState("");
  const [applied, setApplied] = useState<null | { campus: string; cls: string; section: string; subject: string; exam: string }>(null);
  const [selectedKey, setSelectedKey] = useState("");
  const [showFull, setShowFull] = useState(false);
  const [fit, setFit] = useState(1);

  
useEffect(() => {
  let active = true;

  (async () => {
    try {
      const [allResults, allStudents, allClasses] = await Promise.all([
        fetchAllRows(TABLE),
        fetchAllRows("students"),
        fetchAllRows("classes"),
      ]);

      if (!active) return;

      setResults(allResults);
      setStudents(allStudents);
      setClassRows(allClasses);
    } catch (error: any) {
      if (active) {
        alert(error.message || "Data load nahi ho saka.");
      }
    } finally {
      if (active) setLoading(false);
    }
  })();

  return () => {
    active = false;
  };
}, []);


  // har dropdown ki list exam_results ki asal rows se banti hai, aur upar wale filters ke mutabiq badalti hai
  const gKey = (v: unknown) => String(v ?? "").trim().replace(/^(grade|class)\s*/i, "").toLowerCase();
  const uniqSorted = (list: string[]) =>
    Array.from(new Set(list.map((v) => v.trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const campusFromData = uniqSorted(results.map((r) => String(r.campus ?? "")));
  const campusOptions = campusFromData.length ? campusFromData : campusList.map((c) => c.name);

  const poolCampus = results.filter((r) => !dCampus || norm(r.campus) === norm(dCampus));
  const classMap = new Map<string, string>();
  poolCampus.forEach((r) => {
    const raw = String(get(r, K.cls)).trim();
    const k = gKey(raw);
    if (k && !classMap.has(k)) classMap.set(k, /^\d+$/.test(k) ? "Class " + k : raw.replace(/^(grade|class)\s*/i, ""));
  });
  const classOptions = Array.from(classMap.entries()).sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));

  const poolClass = poolCampus.filter((r) => !dClass || gKey(get(r, K.cls)) === dClass);
  const sectionOptions = uniqSorted(poolClass.map((r) => String(get(r, K.section))));

  const poolSection = poolClass.filter((r) => !dSection || norm(get(r, K.section)) === norm(dSection));
  const subjectOptions = uniqSorted(poolSection.map((r) => String(get(r, K.subject))));
  const examOptions = uniqSorted(poolSection.map((r) => String(get(r, K.exam))));

  function fetchResult() {
    setApplied({ campus: dCampus, cls: dClass, section: dSection, subject: dSubject, exam: dExam });
    setSelectedKey("");
    setShowFull(true);
  }

  // ---------- filtered rows grouped by student ----------
  const rows = applied
    ? results.filter(
        (r) =>
                    (!applied.campus || !r.campus || norm(r.campus) === norm(applied.campus)) &&
          (!applied.cls || gKey(get(r, K.cls)) === applied.cls) &&
                    (!applied.section || !get(r, K.section) || norm(get(r, K.section)) === norm(applied.section)) &&
          (!applied.subject || norm(get(r, K.subject)) === norm(applied.subject)) &&
          (!applied.exam || norm(get(r, K.exam)) === norm(applied.exam))
      )
    : [];
  const groups = new Map<string, any[]>();
  rows.forEach((r) => {
    const key = String(get(r, K.sid) || get(r, K.name));
    groups.set(key, [...(groups.get(key) || []), r]);
  });
  const groupList = Array.from(groups.entries()).map(([key, list]) => ({ key, name: String(get(list[0], K.name) || "Unnamed"), list }));
  const selected = groupList.find((g) => g.key === selectedKey) || groupList[0];

  const first = selected?.list[0];
  const rec = first
    ? students.find((s) => String(s.id) === String(get(first, K.sid))) || students.find((s) => norm(get(s, K.name)) === norm(get(first, K.name)))
    : null;
  const either = (keys: string[]) => String(get(first, keys) || get(rec, keys) || "-");

  const lines = selected
    ? [...selected.list]
        .sort((a, b) => String(get(a, K.subject)).localeCompare(String(get(b, K.subject))))
        .map((r) => {
          const total = num(get(r, K.total)) || 100;
          const got = num(get(r, K.obtained));
          const p = (got / total) * 100;
          return { subject: String(get(r, K.subject) || "-"), total, got, p, grade: gradeOf(p) };
        })
    : [];
  const sumTotal = lines.reduce((a, l) => a + l.total, 0);
  const sumGot = lines.reduce((a, l) => a + l.got, 0);
  const overall = sumTotal ? (sumGot / sumTotal) * 100 : 0;
  const pass = overall >= PASS_PERCENT;
  const overallGrade = gradeOf(overall);

  const now = new Date();
  const startYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const sessionText = String(get(first, ["session"]) || `${startYear} - ${startYear + 1}`);
  const examText = String(get(first, K.exam) || "").trim();
  const examTitle = `${examText ? examText.toUpperCase() : "EXAMINATION"} ${sessionText}`;

 useEffect(() => {
  if (!showFull) return;
  function calc() {
    const area = document.getElementById("fit-area");
    const card = document.getElementById("result-card");
    if (!area || !card) return;
    const h = area.clientHeight - 48; // padding ke baad bachi jagah
    const w = area.clientWidth - 48;
    setFit(Math.min(1, h / card.offsetHeight, w / card.offsetWidth));
  }
  const t = setTimeout(calc, 60);
  window.addEventListener("resize", calc);
  return () => {
    clearTimeout(t);
    window.removeEventListener("resize", calc);
  };
}, [showFull, selectedKey, applied, results, students]);
 async function downloadPdf() {
  const el = document.getElementById("result-card");
  if (!el) return alert("Please click Fetch Result first, then download the result card.");
  const prev = fit;
  setFit(1); // PDF ke liye poora size
  await new Promise((r) => setTimeout(r, 150));
  try {
    const canvas = await html2canvas(el, { scale: 2, backgroundColor: "#ffffff", useCORS: true });
    const pdf = new jsPDF("p", "mm", "a4");
    const pageW = pdf.internal.pageSize.getWidth() - 20;
    const pageH = pdf.internal.pageSize.getHeight() - 20;
    let w = pageW;
    let h = (canvas.height * w) / canvas.width;
    if (h > pageH) {
      h = pageH;
      w = (canvas.width * h) / canvas.height;
    }
    pdf.addImage(canvas.toDataURL("image/png"), "PNG", (pdf.internal.pageSize.getWidth() - w) / 2, 10, w, h);
    pdf.save("result-card-" + String(get(first, K.name) || "student").replace(/\s+/g, "-") + ".pdf");
  } finally {
    setFit(prev);
  }
}


async function downloadAllPdf() {
  if (!applied || groupList.length === 0) {
    alert("Please click Fetch Result first.");
    return;
  }

  const studentsWithMarks = [...groupList]
    .filter((g) =>
      g.list.some((r) => String(get(r, K.obtained)).trim() !== "")
    )
    .sort((a, b) => {
      const aRow = a.list[0];
      const bRow = b.list[0];

      const cls = classShort(get(aRow, K.cls)).localeCompare(
        classShort(get(bRow, K.cls)),
        undefined,
        { numeric: true }
      );
      if (cls !== 0) return cls;

      const section = String(get(aRow, K.section)).localeCompare(
        String(get(bRow, K.section)),
        undefined,
        { numeric: true }
      );
      if (section !== 0) return section;

      return String(get(aRow, K.roll)).localeCompare(
        String(get(bRow, K.roll)),
        undefined,
        { numeric: true }
      );
    });

  const skipped = groupList.length - studentsWithMarks.length;

  if (studentsWithMarks.length === 0) {
    alert("No students have entered marks.");
    return;
  }

  if (
    studentsWithMarks.length > 150 &&
    !window.confirm(
      `${studentsWithMarks.length} cards will be added to PDF. Continue?`
    )
  ) return;

  const previousKey = selectedKey;
  const previousFit = fit;
  const pdf = new jsPDF("p", "mm", "a4");

  try {
    // Full Screen mode change nahi karna
    setFit(1);

    await new Promise((resolve) => setTimeout(resolve, 200));

    for (let i = 0; i < studentsWithMarks.length; i++) {
   flushSync(() => {
  setSelectedKey(studentsWithMarks[i].key);
});

await new Promise((resolve) =>
  requestAnimationFrame(() => requestAnimationFrame(resolve))
);

      const el = document.getElementById("result-card");

      if (!el) {
        throw new Error("Student result card not found.");
      }

      const canvas = await html2canvas(el, {
        scale: 2,
        backgroundColor: "#ffffff",
        useCORS: true,
      });

      if (i > 0) pdf.addPage();

      const pageW = pdf.internal.pageSize.getWidth() - 20;
      const pageH = pdf.internal.pageSize.getHeight() - 20;

      let imgW = pageW;
      let imgH = (canvas.height * imgW) / canvas.width;

      if (imgH > pageH) {
        imgH = pageH;
        imgW = (canvas.width * imgH) / canvas.height;
      }

      pdf.addImage(
        canvas.toDataURL("image/png"),
        "PNG",
        (pdf.internal.pageSize.getWidth() - imgW) / 2,
        (pdf.internal.pageSize.getHeight() - imgH) / 2,
        imgW,
        imgH
      );
    }

    pdf.save("all-students-result-cards.pdf");

    alert(
      `${studentsWithMarks.length} result cards PDF mein add ho gaye. ${skipped} students skip hue.`
    );
  } catch (error: any) {
    alert(error.message || "PDF create nahi ho saki.");
  } finally {
    setSelectedKey(previousKey);
    setFit(previousFit);
  }
}



async function printAll() {
  if (!applied || groupList.length === 0) {
    alert("Please click Fetch Result first.");
    return;
  }

  const studentsWithMarks = groupList
    .filter((g) =>
      g.list.some((r) => String(get(r, K.obtained)).trim() !== "")
    )
    .sort((a, b) => {
      const aRow = a.list[0];
      const bRow = b.list[0];

      const classSort = classShort(get(aRow, K.cls)).localeCompare(
        classShort(get(bRow, K.cls)),
        undefined,
        { numeric: true }
      );

      if (classSort !== 0) return classSort;

      const sectionSort = String(get(aRow, K.section)).localeCompare(
        String(get(bRow, K.section)),
        undefined,
        { numeric: true }
      );

      if (sectionSort !== 0) return sectionSort;

      return String(get(aRow, K.roll)).localeCompare(
        String(get(bRow, K.roll)),
        undefined,
        { numeric: true }
      );
    });

  const skipped = groupList.length - studentsWithMarks.length;

  if (studentsWithMarks.length === 0) {
    alert("No students have entered marks.");
    return;
  }

  if (
    studentsWithMarks.length > 150 &&
    !window.confirm(
      `${studentsWithMarks.length} cards will be printed. Continue?`
    )
  ) {
    return;
  }

  const previousKey = selectedKey;
  const container = document.createElement("div");
  container.id = "bulk-print-container";

  document.body.appendChild(container);
  document.body.classList.add("bulk-printing");

  try {
    for (const student of studentsWithMarks) {
flushSync(() => {
  setSelectedKey(student.key);
});

await new Promise((resolve) =>
  requestAnimationFrame(() => requestAnimationFrame(resolve))
);

      const currentCard = document.getElementById("result-card");

      if (!currentCard) {
        throw new Error(`Result card not found for ${student.name}`);
      }

      const page = document.createElement("div");
      page.className = "bulk-print-page";

      const clone = currentCard.cloneNode(true) as HTMLElement;

      clone.removeAttribute("id");
      clone.classList.add("bulk-result-card");

      clone.style.width = "210mm";
      clone.style.height = "297mm";
      clone.style.maxWidth = "none";
      clone.style.aspectRatio = "auto";
      clone.style.position = "relative";
      clone.style.margin = "0 auto";

      page.appendChild(clone);
      container.appendChild(page);
    }

    await new Promise((resolve) => setTimeout(resolve, 300));

    const cleanup = () => {
  container.remove();
  document.body.classList.remove("bulk-printing");
  setSelectedKey(previousKey);
};

    window.addEventListener("afterprint", cleanup, { once: true });

    window.print();

    alert(
      `${studentsWithMarks.length} cards print ke liye ready hain. ${skipped} students skip hue kyun ke unke marks enter nahi the.`
    );
  } catch (error: any) {
    container.remove();
    document.body.classList.remove("bulk-printing");
    setSelectedKey(previousKey);
    alert(error.message || "Print preparation failed.");
  }
}



  // Result card ke rang
  const NAVY = "#0b3a7a";
  const HEAD = "#0a3f82";
  const LINE = "#cfe3f7";

  return (
    <main className="flex flex-col gap-4 p-4">
      <style>{`
@page { size: A4 portrait; margin: 0; }
@media print {
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body * { visibility: hidden; }
    #fit-wrap { transform: none !important; }
  #result-card, #result-card * { visibility: visible; }
  #result-overlay { position: absolute !important; inset: 0 !important; overflow: visible !important; background: white !important; }
  #result-overlay > div, #result-overlay > div > div { overflow: visible !important; padding: 0 !important; }
  #result-card { position: absolute; left: 0; top: 0; width: 210mm !important; max-width: none !important; height: 297mm !important; aspect-ratio: auto !important; }

  #bulk-print-container,
  #bulk-print-container * {
    visibility: visible !important;
  }
    body.bulk-printing #result-card,
body.bulk-printing #result-card * {
  visibility: hidden !important;
}

  #bulk-print-container {
    position: absolute !important;
    left: 0 !important;
    top: 0 !important;
    width: 100% !important;
    background: white !important;
  }

  .bulk-print-page {
    width: 210mm;
    height: 297mm;
    overflow: hidden;
    page-break-after: always;
    break-after: page;
  }

  .bulk-print-page:last-child {
    page-break-after: auto;
    break-after: auto;
  }

  .bulk-result-card {
    width: 210mm !important;
    height: 297mm !important;
    max-width: none !important;
    aspect-ratio: auto !important;
    position: relative !important;
    margin: 0 auto !important;
  }

  }`

}</style>

      <section className="flex items-start justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-3xl font-bold text-navy">Generate Result Card</h1>
          <p className="text-sm text-brand">Create and download student result cards for selected class and section.</p>
        </div>
        <Link href="/examinations" className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-medium text-navy hover:bg-slate-50">
          <ArrowLeft className="size-4" /> Back to Examination
        </Link>
      </section>

      <section className="grid grid-cols-[1fr_2.2fr] gap-4">
        {/* Criteria */}
        <div className={card + " h-fit p-5 print:hidden"}>
          <h3 className="mb-4 flex items-center gap-2 text-lg font-bold text-navy"><ListChecks className="size-5 text-brand" /> Select Criteria</h3>
          <div className="flex flex-col gap-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-navy">Campus</label>
                           <select className={field} value={dCampus} onChange={(e) => { setDCampus(e.target.value); setDClass(""); setDSection(""); setDSubject(""); setDExam(""); }}>
                <option value="">All Campuses</option>
                {campusOptions.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-navy">Class</label>
                            <select className={field} value={dClass} onChange={(e) => { setDClass(e.target.value); setDSection(""); setDSubject(""); setDExam(""); }}>
                <option value="">All Classes</option>
                {classOptions.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-navy">Section</label>
                           <select className={field} value={dSection} onChange={(e) => { setDSection(e.target.value); setDSubject(""); setDExam(""); }}>
                <option value="">All Sections</option>
                {sectionOptions.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-navy">Subject</label>
              <select className={field} value={dSubject} onChange={(e) => setDSubject(e.target.value)}>
                <option value="">All Subjects</option>
                {subjectOptions.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-navy">Exam Type</label>
              <select className={field} value={dExam} onChange={(e) => setDExam(e.target.value)}>
                <option value="">All Exams</option>
                {examOptions.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <button type="button" onClick={fetchResult} className="mt-1 flex items-center justify-center gap-2 rounded-lg bg-brand py-3 text-sm font-semibold text-white hover:opacity-90">
              <Search className="size-4" /> Fetch Result
            </button>

            {applied && groupList.length > 0 && (
              <div>
                <label className="mb-1 block text-sm font-medium text-navy">Student ({groupList.length})</label>
                <select className={field} value={selected?.key || ""} onChange={(e) => setSelectedKey(e.target.value)}>
                  {groupList.map((g) => <option key={g.key} value={g.key}>{g.name}</option>)}
                </select>
              </div>
            )}

            <div className="mt-1 flex gap-2 rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-slate-600">
              <Info className="mt-0.5 size-4 shrink-0 text-brand" />
              <p><b className="block text-navy">Note:</b>Make sure the exam has been completed and results are published before generating the result card.</p>
            </div>
          </div>
        </div>

        {/* Preview */}
        <div className={card + " p-5"}>
          <div className="mb-4 flex items-center gap-3 print:hidden">
            <h3 className="mr-auto flex items-center gap-2 text-lg font-bold text-navy"><FileText className="size-5 text-brand" /> Result Card Preview</h3>


<button
  type="button"
  onClick={downloadAllPdf}
  disabled={!selected}
  className="flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
>
  <Download className="size-4" /> Download All PDF
</button>


<button
  type="button"
  onClick={printAll}
  disabled={!selected}
  className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-navy disabled:opacity-50"
>
  <Printer className="size-4" /> Print All
</button>


            {selected && (
              <button type="button" onClick={() => setShowFull(true)} className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-navy">
                Full Screen
              </button>
            )}
            <button type="button" onClick={downloadPdf} className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-brand"><Download className="size-4" /> Download PDF</button>
            <button type="button" onClick={() => window.print()} className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-navy"><Printer className="size-4" /> Print</button>
          </div>

          {loading && <p className="p-10 text-center text-sm text-muted">Loading...</p>}
          {!loading && !applied && <p className="p-10 text-center text-sm text-muted">Select the criteria and click Fetch Result.</p>}
          {!loading && applied && !selected && <p className="p-10 text-center text-sm text-muted">No result found for the selected criteria.</p>}

          {selected && (
            <div id="result-overlay" className={showFull ? "fixed inset-0 z-[100] flex flex-col bg-slate-100" : ""}>
              {showFull && (
                <div className="flex items-center gap-3 border-b border-slate-200 bg-white px-6 py-3 print:hidden">
                  <button type="button" onClick={() => setShowFull(false)} className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-navy hover:bg-slate-50">
                    <ArrowLeft className="size-4" /> Back
                  </button>
                  <h3 className="mr-auto text-lg font-bold text-navy">Result Card</h3>
                  {groupList.length > 1 && (
                    <select className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none" value={selected.key} onChange={(e) => setSelectedKey(e.target.value)}>
                      {groupList.map((g) => <option key={g.key} value={g.key}>{g.name}</option>)}
                    </select>
                  )}
                  <button type="button" onClick={downloadPdf} className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-brand">
                    <Download className="size-4" /> Download PDF
                  </button>
                  <button type="button" onClick={() => window.print()} className="flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-xs font-medium text-white">
                    <Printer className="size-4" /> Print
                  </button>
                </div>
              )}

                          <div id="fit-area" className={showFull ? "flex-1 overflow-hidden p-6" : ""}>
                <div
                  id="fit-wrap"
                  className={showFull ? "mx-auto max-w-4xl" : ""}
                  style={showFull ? { transform: `scale(${fit})`, transformOrigin: "top center" } : undefined}
                >
                  {/* ================= RESULT CARD ================= */}
                  <div
                    id="result-card"
                    className="relative mx-auto flex w-full max-w-[794px] flex-col overflow-hidden border-[6px] bg-[#f7fbff]"
                    style={{ aspectRatio: "1 / 1.414", borderColor: HEAD, color: NAVY }}
                  >
                    {/* Header */}
                    <div className="bg-white px-8 pb-1 pt-5">
                      <div className="flex items-center gap-5">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={LOGO} alt="School logo" className="h-[84px] w-[84px] shrink-0 object-contain" />
                        <div className="mr-auto">
                          <h2 className="text-[32px] font-extrabold leading-tight tracking-wide" style={{ color: NAVY }}>{SCHOOL_NAME}</h2>
                          <p className="font-serif text-[18px] tracking-wider" style={{ color: NAVY }}>Knowledge &nbsp;&bull;&nbsp; Character &nbsp;&bull;&nbsp; Success</p>
                        </div>
                        <p className="w-36 text-right font-serif text-[14px] italic leading-snug" style={{ color: NAVY }}>Better Education<br />Brighter Future</p>
                      </div>
                    </div>

                    {/* Header wave */}
                    <div className="bg-white">
                      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" className="block h-[56px] w-full">
                        <path d="M0 30 C260 70 700 0 1000 18 L1000 32 C700 14 260 84 0 44 Z" fill="#6ab4f5" />
                        <path d="M0 44 C260 84 700 14 1000 32 L1000 46 C700 28 260 98 0 62 Z" fill={HEAD} />
                        <path d="M0 62 C260 98 700 28 1000 46 L1000 100 L0 100 Z" fill="#f7fbff" />
                      </svg>
                    </div>

                    <div className="flex flex-1 flex-col gap-3 px-8 pb-3">
                      {/* RESULT CARD pill */}
                      <div className="flex justify-center">
                        <span className="rounded-full px-16 py-2 text-[32px] font-extrabold tracking-wide text-white" style={{ background: HEAD }}>RESULT CARD</span>
                      </div>

                      {/* Exam title */}
                      <div className="flex items-center justify-center gap-4">
                        <span className="h-px w-24" style={{ background: NAVY }} />
                        <span className="text-[16px] font-bold tracking-[0.18em]" style={{ color: NAVY }}>{examTitle}</span>
                        <span className="h-px w-24" style={{ background: NAVY }} />
                      </div>

                      {/* Student info */}
                      <div className="grid grid-cols-2 gap-x-10 gap-y-1 rounded-xl border bg-[#eaf4fd] px-5 py-3 text-[14px]" style={{ borderColor: LINE }}>
                        {[
                          ["Student Name", String(get(first, K.name) || "-")], ["Roll No", either(K.roll)],
                          ["Father Name", either(K.father)], ["Registration No", either(K.admission)],
                          ["Class", classShort(get(first, K.cls))], ["Academic Year", sessionText],
                          ["Section", either(K.section)], ["Campus", String(get(first, ["campus"]) || "-")],
                        ].map(([k, v]) => (
                          <div key={k} className="flex gap-2">
                            <span className="w-32 shrink-0">{k}</span>
                            <span>:</span>
                            <b className="font-medium">{v}</b>
                          </div>
                        ))}
                      </div>

                      {/* Marks table */}
                      <div className="overflow-hidden rounded-xl border" style={{ borderColor: "#9cc8f0" }}>
                        <table className="w-full border-collapse text-center text-[13px]" style={{ color: NAVY }}>
                          <thead>
                            <tr className="text-white" style={{ background: HEAD }}>
                              {["Sr. No", "Subject", "Total Marks", "Obtained Marks", "Percentage", "Grade"].map((h, i) => (
                                <th key={h} className={"px-2 py-2 font-semibold leading-tight " + (i === 1 ? "text-left" : "")}>{h}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {lines.map((l, i) => (
                              <tr key={i} className="border-t bg-[#eef6fd]" style={{ borderColor: LINE }}>
                                <td className="border-r px-2 py-2" style={{ borderColor: LINE }}>{i + 1}</td>
                                <td className="border-r px-3 py-2 text-left" style={{ borderColor: LINE }}>{l.subject}</td>
                                <td className="border-r px-2 py-2" style={{ borderColor: LINE }}>{l.total}</td>
                                <td className="border-r px-2 py-2" style={{ borderColor: LINE }}>{l.got}</td>
                                <td className="border-r px-2 py-2" style={{ borderColor: LINE }}>{l.p.toFixed(0)}%</td>
                                <td className="px-2 py-2 font-bold">{l.grade}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Overall result + totals */}
                      <div className="grid grid-cols-2 gap-4">
                        <div className="flex flex-col items-center justify-center rounded-xl border bg-[#eaf4fd] py-3" style={{ borderColor: LINE }}>
                          <p className="text-[20px] font-bold">Overall Result</p>
                          <div className="flex items-center gap-3">
                            <span className="h-px w-12" style={{ background: NAVY }} />
                            <span className="text-[52px] font-extrabold leading-none">{overallGrade}</span>
                            <span className="h-px w-12" style={{ background: NAVY }} />
                          </div>
                          <span className={"mt-1 rounded-full px-4 py-0.5 text-[11px] font-bold tracking-widest " + (pass ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-600")}>
                            {pass ? "PASS" : "FAIL"}
                          </span>
                        </div>
                        <table className="w-full border-collapse overflow-hidden rounded-xl border bg-white text-[14px]" style={{ borderColor: "#9cc8f0" }}>
                          <tbody>
                            {[
                              ["Total Marks", String(sumTotal)],
                              ["Obtained Marks", String(sumGot)],
                              ["Percentage", overall.toFixed(2) + "%"],
                            ].map(([k, v]) => (
                              <tr key={k} className="border-t first:border-t-0" style={{ borderColor: LINE }}>
                                <td className="border-r px-4 py-3 font-bold" style={{ borderColor: LINE }}>{k}</td>
                                <td className="px-4 py-3 text-center font-bold">{v}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Signatures */}
                      <div className="mt-auto flex items-end justify-between px-2 pt-5 text-[13px] font-bold">
                        {["Class Teacher", "Head of Section", "Principal"].map((s) => (
                          <div key={s} className="w-44 border-t pt-1 text-center" style={{ borderColor: NAVY }}>{s}</div>
                        ))}
                      </div>
                    </div>

                    {/* Footer wave */}
                    <div className="relative h-[84px] shrink-0">
                      <svg viewBox="0 0 1000 120" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
                        <path d="M0 40 C250 0 700 70 1000 20 L1000 120 L0 120 Z" fill="#6ab4f5" />
                        <path d="M0 62 C250 22 700 92 1000 42 L1000 120 L0 120 Z" fill={HEAD} />
                      </svg>
                      <div className="absolute inset-x-0 bottom-3 flex items-center justify-center gap-4 text-white">
                        <span className="h-px w-20 bg-white/60" />
                        <span className="font-serif text-[14px] italic">Learn Today &nbsp;&bull;&nbsp; Lead Tomorrow</span>
                        <span className="h-px w-20 bg-white/60" />
                      </div>
                    </div>
                  </div>
                  {/* ================= /RESULT CARD ================= */}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}