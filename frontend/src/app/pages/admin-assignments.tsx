import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Users, GraduationCap, BookOpen, Loader2, X, ChevronDown, Check, AlertTriangle } from "lucide-react";
import { AdminLayout } from "../components/admin-layout";
import { api } from "../lib/api";

export function AdminAssignments() {
  const [users, setUsers] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("mentors");
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState("");

  // Mentor assignment form
  const [mentorForm, setMentorForm] = useState({ studentUserId: "", mentorUserId: "" });
  const [showMentorModal, setShowMentorModal] = useState(false);

  // CC assignment form
  const [ccForm, setCCForm] = useState({ facultyUserId: "", departmentId: "", semester: 3, division: "A" });
  const [showCCModal, setShowCCModal] = useState(false);

  // Batch mentor form
  const [batchMentor, setBatchMentor] = useState({ division: "", semester: 3, departmentId: "", mentorUserId: "" });
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [batchPreview, setBatchPreview] = useState<any[]>([]);
  const [loadingPreview, setLoadingPreview] = useState(false);

  // Department filter for modals
  const [mentorDeptFilter, setMentorDeptFilter] = useState("");
  // Batches & divisions from DB
  const [batches, setBatches] = useState<any[]>([]);
  const [divisions, setDivisions] = useState<string[]>([]);
  const [loadingBatches, setLoadingBatches] = useState(false);

  const students = users.filter(u => u.role === "STUDENT");
  const faculties = users.filter(u => u.role === "FACULTY");

  // Department-filtered lists
  const filteredStudents = mentorDeptFilter
    ? students.filter(s => s.departmentId === mentorDeptFilter)
    : students;
  const filteredFaculties = mentorDeptFilter
    ? faculties.filter(f => f.departmentId === mentorDeptFilter)
    : faculties;
  // Non-HOD faculty (exclude DEPARTMENT_ADMIN from mentor selection)
  const mentorableFaculty = filteredFaculties.filter(f =>
    f.facultyProfile?.adminRole === "NONE" || !f.facultyProfile?.adminRole
  );

  const fetchData = () => {
    Promise.all([api("/admin/users"), api("/admin/departments")])
      .then(([uRes, dRes]) => {
        setUsers(uRes.data);
        setDepartments(dRes.data);
        if (!ccForm.departmentId && dRes.data.length > 0)
          setCCForm(prev => ({ ...prev, departmentId: dRes.data[0].id }));
        if (!batchMentor.departmentId && dRes.data.length > 0)
          setBatchMentor(prev => ({ ...prev, departmentId: dRes.data[0].id }));
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchData(); }, []);

  const showSuccess = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(""), 3000);
  };

  const assignMentor = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api("/admin/assignments/mentor", { method: "PUT", body: JSON.stringify(mentorForm) });
      setShowMentorModal(false);
      fetchData();
      showSuccess("Mentor assigned successfully!");
    } catch (err: any) { alert(err.message); }
    finally { setSaving(false); }
  };

  const assignCC = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api("/admin/assignments/cc", { method: "PUT", body: JSON.stringify(ccForm) });
      setShowCCModal(false);
      fetchData();
      showSuccess("Class Coordinator assigned successfully!");
    } catch (err: any) { alert(err.message); }
    finally { setSaving(false); }
  };

  // Preview students that match division/semester/dept for batch assignment
  const previewBatch = () => {
    if (!batchMentor.departmentId || !batchMentor.division) return;
    setLoadingPreview(true);
    const dept = departments.find(d => d.id === batchMentor.departmentId);
    const matches = students.filter(s =>
      s.studentProfile?.currentSemester === batchMentor.semester &&
      s.studentProfile?.division?.toUpperCase() === batchMentor.division.toUpperCase() &&
      s.department === dept?.name
    );
    setBatchPreview(matches);
    setLoadingPreview(false);
  };

  const assignBatchMentor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (batchPreview.length === 0) { alert("No students matched. Use Preview first."); return; }
    if (!batchMentor.mentorUserId) { alert("Please select a mentor."); return; }
    setSaving(true);
    try {
      await Promise.all(batchPreview.map(s =>
        api("/admin/assignments/mentor", {
          method: "PUT",
          body: JSON.stringify({ studentUserId: s.id, mentorUserId: batchMentor.mentorUserId })
        })
      ));
      setShowBatchModal(false);
      fetchData();
      showSuccess(`Batch assigned: ${batchPreview.length} students → mentor`);
    } catch (err: any) { alert(err.message); }
    finally { setSaving(false); }
  };

  // Group students by mentor
  const mentorGroups: Record<string, { mentor: any; students: any[] }> = {};
  for (const s of students) {
    const mentorId = s.studentProfile?.mentorId || "__unassigned__";
    if (!mentorGroups[mentorId]) {
      const mentor = mentorId !== "__unassigned__"
        ? faculties.find(f => f.facultyProfile?.id === mentorId)
        : null;
      mentorGroups[mentorId] = { mentor, students: [] };
    }
    mentorGroups[mentorId].students.push(s);
  }

  const tabs = [
    { id: "mentors", label: "Mentor Allocation", icon: Users },
    { id: "cc", label: "Class Coordinators", icon: GraduationCap },
  ];

  return (
    <AdminLayout activeItem="Assignments">
      <div className="space-y-6 max-w-6xl mx-auto">
        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">Assignments Engine</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Manage mentor, class coordinator and course allocations</p>
          </div>
          {successMsg && (
            <motion.div
              initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
              className="flex items-center gap-2 px-4 py-2 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 rounded-xl text-sm font-semibold"
            >
              <Check className="w-4 h-4" /> {successMsg}
            </motion.div>
          )}
        </div>

        {/* Tabs */}
        <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800/50 rounded-xl w-fit">
          {tabs.map(tab => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-5 py-2.5 rounded-lg font-semibold text-sm transition-all duration-200 ${
                  activeTab === tab.id
                    ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm"
                    : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300"
                }`}
              >
                <Icon className="w-4 h-4" /> {tab.label}
              </button>
            );
          })}
        </div>

        {loading ? (
          <div className="flex justify-center p-12"><Loader2 className="w-8 h-8 animate-spin text-indigo-500" /></div>
        ) : (
          <>
            {/* ── Mentor Allocation Tab ── */}
            {activeTab === "mentors" && (
              <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
                <div className="flex gap-3 justify-end">
                  <button
                    onClick={() => setShowBatchModal(true)}
                    className="px-4 py-2 bg-violet-600 text-white rounded-xl font-semibold text-sm hover:bg-violet-700 transition-colors flex items-center gap-2"
                  >
                    <Users className="w-4 h-4" /> Batch Assign by Division
                  </button>
                  <button
                    onClick={() => { setMentorForm({ studentUserId: students[0]?.id || "", mentorUserId: faculties[0]?.id || "" }); setShowMentorModal(true); }}
                    className="px-4 py-2 bg-indigo-600 text-white rounded-xl font-semibold text-sm hover:bg-indigo-700 transition-colors flex items-center gap-2"
                  >
                    <GraduationCap className="w-4 h-4" /> Assign Individual
                  </button>
                </div>

                {/* Mentor group cards */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {Object.entries(mentorGroups).map(([mentorId, group]) => (
                    <div key={mentorId} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
                      <div className="flex items-center gap-3 mb-4">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-white text-sm font-bold ${mentorId === "__unassigned__" ? "bg-slate-400" : "bg-gradient-to-br from-indigo-600 to-violet-600"}`}>
                          {mentorId === "__unassigned__" ? "?" : (group.mentor?.name?.charAt(0) || "F")}
                        </div>
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white text-sm">
                            {mentorId === "__unassigned__" ? "Unassigned Students" : (group.mentor?.name || "Unknown Faculty")}
                          </div>
                          <div className="text-xs text-slate-500">{group.students.length} mentee{group.students.length !== 1 ? "s" : ""}</div>
                        </div>
                        {mentorId === "__unassigned__" && group.students.length > 0 && (
                          <span className="ml-auto flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400 font-semibold">
                            <AlertTriangle className="w-3.5 h-3.5" /> Needs assignment
                          </span>
                        )}
                      </div>
                      <div className="space-y-1.5 max-h-40 overflow-y-auto">
                        {group.students.slice(0, 8).map(s => (
                          <div key={s.id} className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 text-xs">
                            <span className="font-medium text-slate-800 dark:text-slate-200">{s.name}</span>
                            <span className="text-slate-500">Sem {s.studentProfile?.currentSemester} Div {s.studentProfile?.division}</span>
                          </div>
                        ))}
                        {group.students.length > 8 && (
                          <div className="text-xs text-center text-slate-400 py-1">+{group.students.length - 8} more</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}

            {/* ── Class Coordinator Tab ── */}
            {activeTab === "cc" && (
              <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
                <div className="flex justify-end">
                  <button
                    onClick={() => { setCCForm({ ...ccForm, facultyUserId: faculties[0]?.id || "" }); setShowCCModal(true); }}
                    className="px-4 py-2 bg-indigo-600 text-white rounded-xl font-semibold text-sm hover:bg-indigo-700 transition-colors flex items-center gap-2"
                  >
                    <GraduationCap className="w-4 h-4" /> Assign Class Coordinator
                  </button>
                </div>

                {/* CC info cards per dept */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {departments.map(dept => {
                    const ccFaculties = faculties.filter(f =>
                      f.facultyProfile?.classCoordinatorFor?.some((r: any) => r.departmentCode === dept.code)
                    );
                    return (
                      <div key={dept.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
                        <div className="font-bold text-slate-900 dark:text-white mb-1">{dept.name}</div>
                        <div className="text-xs text-slate-500 mb-3">{dept.code}</div>
                        {ccFaculties.length === 0 ? (
                          <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                            <AlertTriangle className="w-3.5 h-3.5" /> No CC assigned
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            {ccFaculties.map(f => {
                              const roles = f.facultyProfile?.classCoordinatorFor?.filter((r: any) => r.departmentCode === dept.code) || [];
                              return roles.map((r: any, i: number) => (
                                <div key={i} className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/20 text-xs">
                                  <span className="font-semibold text-indigo-700 dark:text-indigo-400">{f.name}</span>
                                  <span className="text-slate-500">Sem {r.semester} Div {r.division}</span>
                                </div>
                              ));
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </>
        )}
      </div>

      <AnimatePresence>
        {/* Individual Mentor Modal */}
        {showMentorModal && (
          <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={() => setShowMentorModal(false)} />
            <motion.form onSubmit={assignMentor} className="relative bg-white dark:bg-slate-900 w-full max-w-sm rounded-2xl p-6 shadow-2xl" initial={{ scale: 0.95 }} animate={{ scale: 1 }} exit={{ scale: 0.95 }}>
              <div className="flex items-center justify-between mb-5">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">Assign Mentor</h2>
                <button type="button" onClick={() => setShowMentorModal(false)}><X className="w-5 h-5 opacity-60" /></button>
              </div>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-bold mb-1 text-slate-700 dark:text-slate-300">Department</label>
                  <select className="w-full border dark:border-slate-700 dark:bg-slate-800 p-2.5 rounded-xl" value={mentorDeptFilter} onChange={e => { setMentorDeptFilter(e.target.value); setMentorForm({ studentUserId: "", mentorUserId: "" }); }}>
                    <option value="">All Departments</option>
                    {departments.filter((d: any) => !d.isFirstYear).map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-bold mb-1 text-slate-700 dark:text-slate-300">Student</label>
                  <select className="w-full border dark:border-slate-700 dark:bg-slate-800 p-2.5 rounded-xl" value={mentorForm.studentUserId} onChange={e => setMentorForm({ ...mentorForm, studentUserId: e.target.value })}>
                    <option value="">Select Student</option>
                    {filteredStudents.map(s => <option key={s.id} value={s.id}>{s.name} ({s.studentProfile?.prnNumber}) — Div {s.studentProfile?.division}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-bold mb-1 text-slate-700 dark:text-slate-300">Faculty Mentor</label>
                  <select className="w-full border dark:border-slate-700 dark:bg-slate-800 p-2.5 rounded-xl" value={mentorForm.mentorUserId} onChange={e => setMentorForm({ ...mentorForm, mentorUserId: e.target.value })}>
                    <option value="">Select Faculty</option>
                    {mentorableFaculty.map(f => <option key={f.id} value={f.id}>{f.name}{f.facultyProfile?.adminRole && f.facultyProfile.adminRole !== "NONE" ? " (HOD)" : ""}</option>)}
                  </select>
                </div>
              </div>
              <button type="submit" disabled={saving} className="w-full mt-6 bg-indigo-600 hover:bg-indigo-700 text-white p-3 rounded-xl font-bold transition-colors">
                {saving ? "Saving..." : "Save Assignment"}
              </button>
            </motion.form>
          </motion.div>
        )}

        {/* Batch Mentor Modal */}
        {showBatchModal && (
          <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={() => setShowBatchModal(false)} />
            <motion.form onSubmit={assignBatchMentor} className="relative bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl p-6 shadow-2xl" initial={{ scale: 0.95 }} animate={{ scale: 1 }} exit={{ scale: 0.95 }}>
              <div className="flex items-center justify-between mb-5">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">Batch Assign by Division</h2>
                <button type="button" onClick={() => setShowBatchModal(false)}><X className="w-5 h-5 opacity-60" /></button>
              </div>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-bold mb-1 text-slate-700 dark:text-slate-300">Department</label>
                    <select className="w-full border dark:border-slate-700 dark:bg-slate-800 p-2.5 rounded-xl" value={batchMentor.departmentId} onChange={e => setBatchMentor({ ...batchMentor, departmentId: e.target.value })}>
                      {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-bold mb-1 text-slate-700 dark:text-slate-300">Semester</label>
                    <input type="number" min={1} max={8} className="w-full border dark:border-slate-700 dark:bg-slate-800 p-2.5 rounded-xl" value={batchMentor.semester} onChange={e => setBatchMentor({ ...batchMentor, semester: parseInt(e.target.value) })} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-bold mb-1 text-slate-700 dark:text-slate-300">Division</label>
                    <select className="w-full border dark:border-slate-700 dark:bg-slate-800 p-2.5 rounded-xl" value={batchMentor.division} onChange={e => setBatchMentor({ ...batchMentor, division: e.target.value })}>
                      <option value="">Select Division</option>
                      {(() => {
                        const dept = departments.find((d: any) => d.id === batchMentor.departmentId);
                        const deptStudents = students.filter((s: any) => s.department === dept?.name);
                        const divs = [...new Set(deptStudents.map((s: any) => s.studentProfile?.division).filter(Boolean))].sort();
                        return divs.map((d: any) => <option key={d} value={d}>{d}</option>);
                      })()}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-bold mb-1 text-slate-700 dark:text-slate-300">Faculty Mentor</label>
                    <select className="w-full border dark:border-slate-700 dark:bg-slate-800 p-2.5 rounded-xl" value={batchMentor.mentorUserId} onChange={e => setBatchMentor({ ...batchMentor, mentorUserId: e.target.value })}>
                      <option value="">Select Mentor</option>
                      {faculties.filter((f: any) => f.departmentId === batchMentor.departmentId).map((f: any) => <option key={f.id} value={f.id}>{f.name}{f.facultyProfile?.adminRole && f.facultyProfile.adminRole !== "NONE" ? " (HOD)" : ""}</option>)}
                    </select>
                  </div>
                </div>
                <button type="button" onClick={previewBatch} className="w-full py-2.5 border-2 border-dashed border-indigo-300 dark:border-indigo-700 text-indigo-600 dark:text-indigo-400 rounded-xl font-semibold text-sm hover:bg-indigo-50 dark:hover:bg-indigo-950/20 transition-colors">
                  {loadingPreview ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : "Preview Matching Students"}
                </button>
                {batchPreview.length > 0 && (
                  <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 max-h-40 overflow-y-auto space-y-1">
                    <div className="text-xs font-bold text-slate-500 mb-2">{batchPreview.length} students matched:</div>
                    {batchPreview.map(s => (
                      <div key={s.id} className="flex items-center gap-2 text-xs">
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                        <span className="font-medium text-slate-800 dark:text-slate-200">{s.name}</span>
                        <span className="text-slate-400">{s.studentProfile?.prnNumber}</span>
                      </div>
                    ))}
                  </div>
                )}
                {batchPreview.length === 0 && !loadingPreview && (
                  <p className="text-xs text-center text-slate-400">Click "Preview" to see matching students before assigning.</p>
                )}
              </div>
              <button type="submit" disabled={saving || batchPreview.length === 0} className="w-full mt-6 bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white p-3 rounded-xl font-bold transition-colors">
                {saving ? "Assigning..." : `Assign ${batchPreview.length > 0 ? batchPreview.length + " Students" : "Batch"}`}
              </button>
            </motion.form>
          </motion.div>
        )}

        {/* CC Modal */}
        {showCCModal && (
          <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={() => setShowCCModal(false)} />
            <motion.form onSubmit={assignCC} className="relative bg-white dark:bg-slate-900 w-full max-w-sm rounded-2xl p-6 shadow-2xl" initial={{ scale: 0.95 }} animate={{ scale: 1 }} exit={{ scale: 0.95 }}>
              <div className="flex items-center justify-between mb-5">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">Assign Class Coordinator</h2>
                <button type="button" onClick={() => setShowCCModal(false)}><X className="w-5 h-5 opacity-60" /></button>
              </div>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-bold mb-1 text-slate-700 dark:text-slate-300">Department</label>
                  <select className="w-full border dark:border-slate-700 dark:bg-slate-800 p-2.5 rounded-xl" value={ccForm.departmentId} onChange={e => setCCForm({ ...ccForm, departmentId: e.target.value, facultyUserId: "" })}>
                    {departments.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-bold mb-1 text-slate-700 dark:text-slate-300">Faculty</label>
                  <select className="w-full border dark:border-slate-700 dark:bg-slate-800 p-2.5 rounded-xl" value={ccForm.facultyUserId} onChange={e => setCCForm({ ...ccForm, facultyUserId: e.target.value })}>
                    <option value="">Select Faculty</option>
                    {faculties.filter((f: any) => f.departmentId === ccForm.departmentId).map((f: any) => <option key={f.id} value={f.id}>{f.name}{f.facultyProfile?.adminRole && f.facultyProfile.adminRole !== "NONE" ? " (HOD)" : ""}</option>)}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-bold mb-1 text-slate-700 dark:text-slate-300">Semester</label>
                    <input type="number" min={1} max={8} className="w-full border dark:border-slate-700 dark:bg-slate-800 p-2.5 rounded-xl" value={ccForm.semester} onChange={e => setCCForm({ ...ccForm, semester: parseInt(e.target.value) })} />
                  </div>
                  <div>
                    <label className="block text-sm font-bold mb-1 text-slate-700 dark:text-slate-300">Division</label>
                    <select className="w-full border dark:border-slate-700 dark:bg-slate-800 p-2.5 rounded-xl" value={ccForm.division} onChange={e => setCCForm({ ...ccForm, division: e.target.value })}>
                      <option value="">Select Division</option>
                      {(() => {
                        const dept = departments.find((d: any) => d.id === ccForm.departmentId);
                        const deptStudents = students.filter((s: any) => s.department === dept?.name);
                        const divs = [...new Set(deptStudents.map((s: any) => s.studentProfile?.division).filter(Boolean))].sort();
                        return divs.map((d: any) => <option key={d} value={d}>{d}</option>);
                      })()}
                    </select>
                  </div>
                </div>
              </div>
              <button type="submit" disabled={saving} className="w-full mt-6 bg-indigo-600 hover:bg-indigo-700 text-white p-3 rounded-xl font-bold transition-colors">
                {saving ? "Saving..." : "Save Assignment"}
              </button>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </AdminLayout>
  );
}
