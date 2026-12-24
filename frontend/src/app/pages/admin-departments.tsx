import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Building2, Search, Plus, Edit2, Trash2, Users, BookOpen, AlertTriangle, Loader2, X, Save } from "lucide-react";
import { AdminLayout } from "../components/admin-layout";
import { api } from "../lib/api";

interface Department {
  id: string;
  code: string;
  name: string;
  isFirstYear: boolean;
  studentCount: number;
  facultyCount: number;
  courseCount: number;
}

export function AdminDepartments() {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");

  const [showModal, setShowModal] = useState(false);
  const [editingDept, setEditingDept] = useState<Department | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: "", code: "", isFirstYear: false });

  const [deleteTarget, setDeleteTarget] = useState<Department | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);

  const handleDeleteConfirm = async () => {
    if (!deleteTarget || deleteConfirmText !== deleteTarget.code) return;
    setDeleting(true);
    try {
      await api(`/admin/departments/${deleteTarget.id}`, { method: "DELETE" });
      await fetchDepartments();
      setDeleteTarget(null);
      setDeleteConfirmText("");
    } catch (err: any) {
      alert(err.message || "Failed to delete department");
    } finally {
      setDeleting(false);
    }
  };

  const fetchDepartments = () => {
    api("/admin/departments")
      .then((res) => setDepartments(res.data))
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchDepartments();
  }, []);

  const filteredDepts = departments.filter(
    (d) =>
      d.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      d.code.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleOpenAdd = () => {
    setEditingDept(null);
    setForm({ name: "", code: "", isFirstYear: false });
    setShowModal(true);
  };

  const handleOpenEdit = (dept: Department) => {
    setEditingDept(dept);
    setForm({ name: dept.name, code: dept.code, isFirstYear: dept.isFirstYear });
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingDept) {
        await api(`/admin/departments/${editingDept.id}`, {
          method: "PUT",
          body: JSON.stringify(form),
        });
      } else {
        await api("/admin/departments", {
          method: "POST",
          body: JSON.stringify(form),
        });
      }
      await fetchDepartments();
      setShowModal(false);
    } catch (err: any) {
      alert(err.message || "Failed to save department");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminLayout activeItem="Departments">
      <div className="space-y-6 max-w-6xl mx-auto">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">Departments</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">Manage structure & cohorts</p>
          </div>
          <button
            onClick={handleOpenAdd}
            className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-indigo-600 to-violet-600 hover:shadow-lg text-white rounded-xl font-medium transition-all shadow-indigo-500/20 w-full sm:w-auto justify-center"
          >
            <Plus className="w-5 h-5" />
            Add Department
          </button>
        </div>

        {loading ? (
          <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-indigo-500" /></div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {filteredDepts.map((dept, i) => (
              <motion.div
                key={dept.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm hover:shadow-lg transition-all p-6"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.05 }}
              >
                <div className="flex justify-between items-start mb-6">
                  <div className="flex items-center gap-4">
                    <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white shadow-lg shadow-indigo-500/20">
                      <Building2 className="w-7 h-7" />
                    </div>
                    <div>
                      <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/30 px-2.5 py-1 rounded-md mb-1.5 inline-block">
                        {dept.code}
                      </span>
                      <h3 className="font-bold text-lg text-slate-900 dark:text-white leading-tight">{dept.name}</h3>
                      {dept.isFirstYear && (
                        <span className="text-xs font-medium text-amber-600 dark:text-amber-400 flex items-center gap-1 mt-1">
                          ↳ First Year Cohort
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <button onClick={() => handleOpenEdit(dept)} className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl transition-colors">
                      <Edit2 className="w-5 h-5" />
                    </button>
                    <button onClick={() => { setDeleteTarget(dept); setDeleteConfirmText(""); }} className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/20 rounded-xl transition-colors">
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-4 border-t border-slate-100 dark:border-slate-800 pt-5">
                  <div>
                    <p className="text-sm font-medium text-slate-500 dark:text-slate-400 mb-1 flex items-center gap-1"><Users className="w-4 h-4"/>Students</p>
                    <p className="text-xl font-bold text-slate-900 dark:text-white">{dept.studentCount}</p>
                  </div>
                  <div>
                    <p className="text-sm font-medium text-slate-500 dark:text-slate-400 mb-1 flex items-center gap-1"><Users className="w-4 h-4"/>Faculty</p>
                    <p className="text-xl font-bold text-slate-900 dark:text-white">{dept.facultyCount}</p>
                  </div>
                  <div>
                    <p className="text-sm font-medium text-slate-500 dark:text-slate-400 mb-1 flex items-center gap-1"><BookOpen className="w-4 h-4"/>Courses</p>
                    <p className="text-xl font-bold text-slate-900 dark:text-white">{dept.courseCount}</p>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>

      <AnimatePresence>
        {/* Delete confirmation modal */}
        {deleteTarget && (
          <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={() => setDeleteTarget(null)} />
            <motion.div className="relative z-10 w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl p-6" initial={{ scale: 0.95 }} animate={{ scale: 1 }} exit={{ scale: 0.95 }}>
              <div className="flex items-center gap-3 mb-4">
                <div className="w-12 h-12 rounded-xl bg-rose-50 dark:bg-rose-950/30 flex items-center justify-center">
                  <AlertTriangle className="w-6 h-6 text-rose-600" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">Delete Department</h2>
                  <p className="text-sm text-slate-500">This action is permanent and cannot be undone.</p>
                </div>
              </div>
              <div className="bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900 rounded-xl p-4 mb-5 text-sm text-rose-800 dark:text-rose-300">
                Deleting <strong>{deleteTarget.name}</strong> is only possible if all users and courses have been reassigned or removed first. The system will block deletion otherwise.
              </div>
              <label className="block text-sm font-semibold mb-1 text-slate-700 dark:text-slate-300">
                Type the department code <span className="font-mono text-rose-600">{deleteTarget.code}</span> to confirm:
              </label>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={e => setDeleteConfirmText(e.target.value)}
                placeholder={deleteTarget.code}
                className="w-full px-4 py-2.5 border dark:border-slate-700 dark:bg-slate-800 rounded-xl mb-4 focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
              <div className="flex gap-3">
                <button type="button" onClick={() => setDeleteTarget(null)} className="flex-1 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 font-semibold text-sm">Cancel</button>
                <button
                  type="button"
                  onClick={handleDeleteConfirm}
                  disabled={deleteConfirmText !== deleteTarget.code || deleting}
                  className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-sm disabled:opacity-50 transition-colors"
                >
                  {deleting ? "Deleting..." : "Delete Department"}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}

        {showModal && (
          <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={() => setShowModal(false)} />
            <motion.form onSubmit={handleSave} className="relative z-10 w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-xl overflow-hidden">
              <div className="p-6 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="text-lg font-bold">{editingDept ? "Edit Department" : "New Department"}</h2>
                <button type="button" onClick={() => setShowModal(false)}><X className="w-5 h-5 opacity-60" /></button>
              </div>
              <div className="p-6 space-y-4">
                <div>
                  <label className="block text-sm font-bold mb-2">Code</label>
                  <input type="text" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required className="w-full px-4 py-2 border rounded-xl dark:bg-slate-800 dark:border-slate-700" />
                </div>
                <div>
                  <label className="block text-sm font-bold mb-2">Name</label>
                  <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required className="w-full px-4 py-2 border rounded-xl dark:bg-slate-800 dark:border-slate-700" />
                </div>
                <label className="flex items-center gap-2 cursor-pointer pt-2">
                  <input type="checkbox" checked={form.isFirstYear} onChange={(e) => setForm({ ...form, isFirstYear: e.target.checked })} />
                  <span className="text-sm font-medium">Is First Year Core Department</span>
                </label>
              </div>
              <div className="p-6 pt-0 flex justify-end gap-3">
                <button type="submit" disabled={saving} className="px-5 py-2.5 bg-indigo-600 text-white rounded-xl font-bold w-full hover:bg-indigo-700">
                  {saving ? "Saving..." : "Save"}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </AdminLayout>
  );
}
