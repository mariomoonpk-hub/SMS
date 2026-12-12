"use client";

import { useState, useEffect, ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Camera, CloudUpload, RotateCcw, Save, User, BookOpen, FileText } from "lucide-react";
import { campuses } from "@/components/campusData";
import { supabase } from "@/components/supabaseClient";
import { useProfile } from "@/components/profileContext";

type Field = { key: string; label: string; type?: "text" | "date" | "select" | "number"; ph: string; req?: boolean; options?: string[]; span?: number };

const personal: Field[] = [
  { key: "name", label: "Full Name", ph: "Enter teacher full name", req: true },
  { key: "father_name", label: "Father / Husband Name", ph: "Enter father or husband name", req: true },
  { key: "date_of_birth", label: "Date of Birth", type: "date", ph: "", req: true },
  { key: "gender", label: "Gender", type: "select", ph: "Select gender", req: true, options: ["Male", "Female"] },
  { key: "religion", label: "Religion", type: "select", ph: "Select religion", options: ["Islam", "Christianity", "Hinduism", "Other"] },
  { key: "cnic", label: "CNIC No.", ph: "00000-0000000-0", req: true },
  { key: "phone", label: "Phone Number", ph: "Enter phone number", req: true },
  { key: "email", label: "Email Address", ph: "Enter email address" },
  { key: "marital_status", label: "Marital Status", type: "select", ph: "Select marital status", options: ["Single", "Married", "Other"] },
];

const professional: Field[] = [
  { key: "employee_id", label: "Employee ID", ph: "Auto-generated or enter ID" },
  { key: "designation", label: "Designation", type: "select", ph: "Select designation", req: true, options: ["Principal", "Vice Principal", "Senior Teacher", "Teacher", "Junior Teacher"] },
  { key: "department", label: "Department", type: "select", ph: "Select department", req: true, options: ["Science", "Arts", "General", "Computer", "Languages"] },
  { key: "subject", label: "Subjects", ph: "e.g. Maths, Physics", req: true },
  { key: "assigned_classes", label: "Assigned Classes", ph: "e.g. 6, 7, 8" },
  { key: "class_teacher_of", label: "Class Teacher Of", ph: "e.g. Grade 3 - A" },
  { key: "qualification", label: "Highest Qualification", ph: "e.g. M.Sc, M.A, B.Ed", req: true },
  { key: "experience_years", label: "Experience (Years)", type: "number", ph: "Enter total experience" },
  { key: "joining_date", label: "Joining Date", type: "date", ph: "", req: true },
  { key: "employment_type", label: "Employment Type", type: "select", ph: "Full-time / Part-time", req: true, options: ["Full-time", "Part-time"] },
  { key: "salary", label: "Monthly Salary (PKR)", type: "number", ph: "Enter monthly salary", req: true },
  { key: "previous_institute", label: "Previous Institute", ph: "Enter previous institute" },
];

const additional: Field[] = [
   { key: "campus", label: "Campus", type: "select", ph: "Select campus", req: true, options: campuses.filter((c) => !/^\s*all\b/i.test(c.name)).map((c) => c.name) },
  { key: "emergency_contact", label: "Emergency Contact", ph: "Enter emergency number" },
  { key: "address", label: "Residential Address", ph: "Enter residential address", span: 2 },
];

const docs = [
  ["CNIC Copy", "Front & back • PDF, JPG", true],
  ["Degree / Certificates", "Highest qualification • PDF, JPG", true],
  ["CV / Resume", "PDF, DOC (Max 5MB)", false],
  ["Experience Letter", "Previous employer • PDF, JPG", false],
  ["Appointment Letter", "Signed joining letter • PDF", false],
  ["Police Verification / Other", "Optional • PDF, JPG", false],
] as const;

const inputCls = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500";
// CNIC: 35103-5432123-4 (5-7-1)
const formatCnic = (v: string) => {
  const d = v.replace(/\D/g, "").slice(0, 13);
  if (d.length <= 5) return d;
  if (d.length <= 12) return d.slice(0, 5) + "-" + d.slice(5);
  return d.slice(0, 5) + "-" + d.slice(5, 12) + "-" + d.slice(12);
};

// Phone: 0306-4430079 (4-7)
const formatPhone = (v: string) => {
  const d = v.replace(/\D/g, "").slice(0, 11);
  return d.length <= 4 ? d : d.slice(0, 4) + "-" + d.slice(4);
};

// Kis field par kaun sa format lagega
const formatters: Record<string, (v: string) => string> = {
  cnic: formatCnic,
  phone: formatPhone,
  emergency_contact: formatPhone,
};
function Section({ title, icon: Icon, children }: { title: string; icon: typeof User; children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-xl bg-white shadow-sm">
      <div className="flex items-center gap-2 bg-sky-50 px-5 py-3 text-lg font-bold text-navy">
        <Icon size={20} className="text-brand" />
        {title}
      </div>
      <div className="grid gap-4 p-5 md:grid-cols-3">{children}</div>
    </div>
  );
}

export default function NewTeacherPage() {
  const router = useRouter();
    const { isAdmin, campus: myCampus } = useProfile();
    const canPickCampus = isAdmin || !myCampus || /^\s*all\b/i.test(myCampus);
  const [form, setForm] = useState<Record<string, string>>({});
  const [photo, setPhoto] = useState<string | null>(null);
  const [files, setFiles] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  // campus user ke liye campus khud set ho jaye
  useEffect(() => {
    if (!canPickCampus && myCampus) setForm((f) => ({ ...f, campus: myCampus }));
  }, [canPickCampus, myCampus]);
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const reset = () => { setForm(!canPickCampus && myCampus ? { campus: myCampus } : {}); setPhoto(null); setFiles({}); };

  function renderField(f: Field) {
    return (
      <div key={f.key} className={f.span === 2 ? "md:col-span-2" : ""}>
        <label className="mb-1 block text-sm font-bold text-navy">
          {f.label}
          {f.req && <span className="text-red-500"> *</span>}
        </label>
        {f.type === "select" ? (
          f.key === "campus" && !canPickCampus ? (
            <select className={inputCls + " cursor-not-allowed bg-slate-100"} value={myCampus} disabled>
              <option value={myCampus}>{myCampus}</option>
            </select>
          ) : (
            <select className={inputCls} value={form[f.key] || ""} onChange={(e) => set(f.key, e.target.value)}>
              <option value="">{f.ph}</option>
              {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          )
        ) : (
          <input
  className={inputCls}
  type={f.type || "text"}
  placeholder={f.ph}
  inputMode={formatters[f.key] ? "numeric" : undefined}
  maxLength={f.key === "cnic" ? 15 : formatters[f.key] ? 12 : undefined}
  value={form[f.key] || ""}
  onChange={(e) => set(f.key, formatters[f.key] ? formatters[f.key](e.target.value) : e.target.value)}
/>
        )}
      </div>
    );
  }

  async function handleSave() {
    const missing = [...personal, ...professional, ...additional].filter((f) => f.req && !form[f.key]);
    if (missing.length) {
      alert("These fields are required: " + missing.map((m) => m.label).join(", "));
      return;
    }
    if (form.cnic.replace(/\D/g, "").length !== 13) {
  alert("CNIC must have 13 digits (e.g. 00000-0000000-0).");
  return;
}
if (form.phone.replace(/\D/g, "").length !== 11) {
  alert("Phone number must have 11 digits (e.g. 0000-0000000).");
  return;
}
if (form.emergency_contact && form.emergency_contact.replace(/\D/g, "").length !== 11) {
  alert("Emergency contact must have 11 digits (e.g. 0000-0000000).");
  return;
}
    setSaving(true);
    const { error } = await supabase.from("teachers").insert({
            
      ...form,
            campus: canPickCampus ? form.campus : myCampus,
      employee_id: form.employee_id || "T-" + String(Date.now()).slice(-6),
      experience_years: Number(form.experience_years) || 0,
      salary: Number(form.salary) || 0,
      date_of_birth: form.date_of_birth || null,
      joining_date: form.joining_date || null,
      status: "Active",
    });
    setSaving(false);
    if (error) { alert("Failed to save: " + error.message); return; }
    router.push("/teachers");
  }

  return (
    <main className="flex flex-col gap-4 p-4">
      <div className="flex items-center justify-between rounded-xl bg-white p-4 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-navy">Add New Teacher</h1>
          <p className="text-sm text-muted">Fill in the teacher details below to register a new teacher in the system.</p>
        </div>
        <Link href="/teachers" className="flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-navy">
          <ArrowLeft size={16} /> Back to Teachers
        </Link>
      </div>

      <div className="grid gap-4 xl:grid-cols-[2fr_1fr]">
        <div className="flex flex-col gap-4">
          <Section title="Personal Information" icon={User}>{personal.map(renderField)}</Section>
          <Section title="Professional Information" icon={BookOpen}>{professional.map(renderField)}</Section>
          <Section title="Additional Information" icon={FileText}>{additional.map(renderField)}</Section>
        </div>

        <div className="flex flex-col gap-4">
          <div className="overflow-hidden rounded-xl bg-white shadow-sm">
            <div className="bg-sky-50 px-5 py-3 text-lg font-bold text-navy">Teacher Photo</div>
            <div className="flex flex-col items-center gap-3 p-5">
              <div className="relative grid h-32 w-32 place-items-center overflow-hidden rounded-full border-2 border-dashed border-blue-300 bg-sky-50">
                {photo ? <img src={photo} alt="Teacher" className="h-full w-full object-cover" /> : <User size={56} className="text-brand" />}
                <Camera size={18} className="absolute bottom-2 right-2 rounded bg-brand p-0.5 text-white" />
              </div>
              <label className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-brand py-2.5 font-semibold text-white">
                <CloudUpload size={18} /> Upload Photo
                <input type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) setPhoto(URL.createObjectURL(f)); }} />
              </label>
              <p className="text-xs text-muted">JPG, PNG (Max 2MB)</p>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl bg-white shadow-sm">
            <div className="bg-sky-50 px-5 py-3 text-lg font-bold text-navy">Upload Documents</div>
            <div className="flex flex-col gap-3 p-5">
              {docs.map(([t, sub, req]) => (
                <div key={t} className="flex items-center gap-3 rounded-lg border border-dashed border-blue-300 p-3">
                  <span className="rounded-full bg-sky-100 p-2 text-brand"><CloudUpload size={18} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-navy">{t}{req && <span className="text-red-500"> *</span>}</p>
                    <p className="truncate text-xs text-muted">{files[t] || sub}</p>
                  </div>
                  <label className="cursor-pointer rounded-md bg-brand px-4 py-1.5 text-sm font-semibold text-white">
                    Upload
                    <input type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) setFiles((p) => ({ ...p, [t]: f.name })); }} />
                  </label>
                </div>
              ))}
              <p className="text-xs text-muted">Max file size 5MB each. * Required</p>
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <button type="button" onClick={reset} className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-navy">
          <RotateCcw size={16} /> Reset
        </button>
        <div className="flex gap-3">
          <Link href="/teachers" className="rounded-lg border border-slate-300 bg-white px-6 py-2 font-semibold text-navy">Cancel</Link>
          <button type="button" onClick={handleSave} disabled={saving} className="flex items-center gap-2 rounded-lg bg-brand px-6 py-2 font-semibold text-white disabled:opacity-60">
            <Save size={16} /> {saving ? "Saving..." : "Save Teacher"}
          </button>
        </div>
      </div>
    </main>
  );
}