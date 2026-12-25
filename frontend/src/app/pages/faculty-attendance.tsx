import { useEffect, useState } from "react";
import { motion } from "motion/react";
import {
  Check,
  CheckCircle,
  XCircle,
  Briefcase,
} from "lucide-react";
import { api } from "../lib/api";
import { FacultyLayout } from "../components/faculty-layout";
import { LectureEditor } from "../components/lecture-editor";

export function FacultyAttendance() {
  const [courses, setCourses] = useState<any[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>("");
  const [divisionStudents, setDivisionStudents] = useState<any[]>([]);
  const [selectedDate, setSelectedDate] = useState(new Date().toLocaleDateString("en-CA"));
  const [attendanceMap, setAttendanceMap] = useState<Record<string, "PRESENT" | "ABSENT" | "DL">>({});
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [history, setHistory] = useState<any[]>([]);
  const [loadingCourses, setLoadingCourses] = useState(true);
  const [departmentClasses, setDepartmentClasses] = useState<any[]>([]); // only for an HOD
  const [openLecture, setOpenLecture] = useState<string | null>(null);
  const [loadingStudents, setLoadingStudents] = useState(false);

  // 1. Fetch faculty courses
  useEffect(() => {
    Promise.all([api('/faculty/me/dashboard'), api('/attendance/department')])
      .then(([res, others]) => {
        const facCourses = res.data.courses || [];
        setCourses(facCourses);
        setDepartmentClasses(others.data);
        setSelectedCourseId((facCourses[0] ?? others.data[0])?.id ?? "");
      })
      .catch(console.error)
      .finally(() => setLoadingCourses(false));
  }, []);

  // Another teacher's class: an HOD can correct saved lectures there, but not add new ones
  const ownCourse = courses.some((c) => c.id === selectedCourseId);

  // 2. Fetch students and saved lectures when the course or date changes
  const loadStudents = async () => {
    if (!selectedCourseId || !selectedDate) return;
    setLoadingStudents(true);
    try {
      const [students, lectures] = await Promise.all([
        ownCourse ? api(`/attendance/${selectedCourseId}/students?date=${selectedDate}`) : { data: { students: [] } },
        api(`/attendance/${selectedCourseId}/history`),
      ]);
      const list = students.data.students || [];
      setDivisionStudents(list);
      setHistory(lectures.data);
      // Students on approved leave start as DL; the teacher can still mark them present
      setAttendanceMap(Object.fromEntries(list.filter((s: any) => s.leave).map((s: any) => [s.enrollmentId, "DL"])));
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingStudents(false);
    }
  };

  useEffect(() => {
    loadStudents();
  }, [selectedCourseId, selectedDate]);

  const currentCourse = [...courses, ...departmentClasses].find((c) => c.id === selectedCourseId);

  const setAttendance = (enrollmentId: string, status: "PRESENT" | "ABSENT" | "DL") => {
    setAttendanceMap((prev) => ({ ...prev, [enrollmentId]: status }));
  };

  const markAll = (status: "PRESENT" | "ABSENT" | "DL") => {
    const map: Record<string, "PRESENT" | "ABSENT" | "DL"> = {};
    divisionStudents.forEach((s) => (map[s.enrollmentId] = s.leave ? "DL" : status));
    setAttendanceMap(map);
  };

  const presentCount = divisionStudents.filter((s) => attendanceMap[s.enrollmentId] === "PRESENT").length;
  const dlCount = divisionStudents.filter((s) => attendanceMap[s.enrollmentId] === "DL").length;
  const absentCount = divisionStudents.length - presentCount - dlCount;

  const handleSubmit = async (anotherLecture = false) => {
    if (!selectedCourseId || divisionStudents.length === 0) return;
    setSubmitting(true);
    
    // Build payload
    // A student on leave is sent as absent: the server records the right kind of leave
    const entries = divisionStudents.map(s => {
      const status = attendanceMap[s.enrollmentId] || "ABSENT"; // default missing to ABSENT
      return { enrollmentId: s.enrollmentId, status: s.leave && status === "DL" ? "ABSENT" : status };
    });

    try {
      await api(`/attendance/${selectedCourseId}/mark`, {
        method: "POST",
        body: JSON.stringify({ entries, date: selectedDate, anotherLecture })
      });
      setSubmitted(true);
      setTimeout(() => setSubmitted(false), 3000);
      
      await loadStudents();
    } catch (err: any) {
      if (err.status === 409 && !anotherLecture) {
        if (confirm(`${err.message}. Was there a second lecture on this day? Press OK to save another one.`)) await handleSubmit(true);
      } else {
        alert(err.message || "Failed to submit attendance");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <FacultyLayout activeItem="Attendance">
      <div className="space-y-6">
        {/* Header */}
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">Attendance</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Mark student attendance for your courses</p>
        </div>

        {/* Filters */}
        <motion.div
          className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">Course Offering</label>
              <select
                value={selectedCourseId}
                onChange={(e) => setSelectedCourseId(e.target.value)}
                disabled={loadingCourses}
                className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {courses.map((c: any) => (
                  <option key={c.id} value={c.id}>{c.courseCode} — {c.courseName} (Div {c.division})</option>
                ))}
                {departmentClasses.length > 0 && (
                  <optgroup label="Department classes (corrections only)">
                    {departmentClasses.map((c: any) => (
                      <option key={c.id} value={c.id}>{c.courseCode} — {c.courseName} (Div {c.division}), {c.faculty}</option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">Semester</label>
              <div className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                {currentCourse ? `Semester ${currentCourse.semester}` : "N/A"}
              </div>
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">Date</label>
              <input
                type="date"
                value={selectedDate}
                max={new Date().toLocaleDateString("en-CA")}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>
        </motion.div>

        {ownCourse && <>
        {/* Summary + Bulk Actions */}
        <motion.div
          className="flex flex-wrap items-center gap-3 justify-between"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.1 }}
        >
          <div className="flex items-center gap-4 flex-wrap">
            <div className="flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 font-bold text-sm">
              <CheckCircle className="w-4 h-4" />
              Present: {presentCount}
            </div>
            <div className="flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-400 font-bold text-sm" title="Duty Leave">
              <Briefcase className="w-4 h-4" />
              DL: {dlCount}
            </div>
            <div className="flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 font-bold text-sm">
              <XCircle className="w-4 h-4" />
              Absent: {absentCount}
            </div>
            <div className="text-sm text-slate-500 dark:text-slate-400 ml-2">
              Total: {divisionStudents.length}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => markAll("PRESENT")}
              className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 transition-colors"
            >
              Mark All Present
            </button>
            <button
              onClick={() => markAll("ABSENT")}
              className="px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700 transition-colors"
            >
              Mark All Absent
            </button>
          </div>
        </motion.div>

        {/* Student List */}
        <motion.div
          className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.2 }}
        >
          <div className="divide-y divide-slate-200 dark:divide-slate-800 relative">
            {loadingStudents && (
              <div className="absolute inset-0 z-10 bg-white/50 dark:bg-slate-900/50 flex items-center justify-center backdrop-blur-sm">
                 <div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
              </div>
            )}
            {divisionStudents.map((student, i) => {
              const status = attendanceMap[student.enrollmentId] || "ABSENT";
              return (
                <motion.div
                  key={student.enrollmentId}
                  className={`flex flex-wrap items-center justify-between gap-3 p-4 transition-colors ${
                    status === "PRESENT" ? "bg-emerald-50/50 dark:bg-emerald-950/10" :
                    status === "DL" ? "bg-indigo-50/50 dark:bg-indigo-950/10" :
                    "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  }`}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.2, delay: i * 0.03 }}
                >
                  <div className="flex items-center gap-4">
                    <div
                      className={`shrink-0 w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-300 ${
                        status === "PRESENT" ? "bg-gradient-to-br from-emerald-500 to-teal-500 shadow-lg shadow-emerald-500/20" :
                        status === "DL" ? "bg-gradient-to-br from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/20" :
                        "bg-slate-200 dark:bg-slate-700"
                      }`}
                    >
                      {status === "PRESENT" ? <Check className="w-5 h-5 text-white" /> :
                       status === "DL" ? <Briefcase className="w-5 h-5 text-white" /> :
                       <span className="text-sm font-bold text-slate-500 dark:text-slate-400">{student.name.charAt(0)}</span>
                      }
                    </div>
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">{student.name}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Current: {student.attendancePercent}%{student.leave && ` • Approved leave: ${student.leave.reason}`}</div>
                    </div>
                  </div>
                  
                  {/* 3-way toggle */}
                  <div className="w-full sm:w-auto flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                    <button
                      onClick={() => setAttendance(student.enrollmentId, "PRESENT")}
                      className={`flex-1 sm:flex-none px-4 py-2.5 sm:py-1.5 rounded-lg text-xs font-bold transition-all ${
                        status === "PRESENT" ? "bg-emerald-500 text-white shadow-sm" : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300"
                      }`}
                    >
                      Present
                    </button>
                    <button
                      onClick={() => setAttendance(student.enrollmentId, "DL")}
                      className={`flex-1 sm:flex-none px-4 py-2.5 sm:py-1.5 rounded-lg text-xs font-bold transition-all ${
                        status === "DL" ? "bg-indigo-500 text-white shadow-sm" : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300"
                      }`}
                    >
                      DL
                    </button>
                    <button
                      onClick={() => setAttendance(student.enrollmentId, "ABSENT")}
                      className={`flex-1 sm:flex-none px-4 py-2.5 sm:py-1.5 rounded-lg text-xs font-bold transition-all ${
                        status === "ABSENT" ? "bg-rose-500 text-white shadow-sm" : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300"
                      }`}
                    >
                      Absent
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </motion.div>

        {/* Submit */}
        <motion.div
          className="sticky bottom-4 z-10 sm:static flex justify-end"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.3 }}
        >
          <button
            onClick={() => handleSubmit()}
            disabled={submitting || loadingStudents || divisionStudents.length === 0}
            className={`px-8 py-3.5 rounded-xl font-semibold text-white transition-all duration-300 ${
              submitted
                ? "bg-emerald-600 shadow-lg shadow-emerald-500/25"
                : "bg-gradient-to-r from-indigo-600 to-violet-600 hover:shadow-xl shadow-indigo-500/20 hover:-translate-y-0.5"
            }`}
          >
            {submitted ? "✓ Attendance Submitted!" : "Submit Attendance"}
          </button>
        </motion.div>

        </>}

        {/* Saved lectures */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-4">Saved Lectures</h2>
          {history.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">No lectures saved with a date yet. Earlier lectures are included in the totals only.</p>
          ) : (
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr><th className="pb-2">Date</th><th className="pb-2 text-right">Present</th><th className="pb-2 text-right">Absent</th><th className="pb-2 text-right">On leave</th><th className="pb-2" /></tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-900 dark:text-white">
                  {history.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2">{new Date(l.date).toLocaleDateString()}</td>
                      <td className="py-2 text-right">{l.present}</td>
                      <td className="py-2 text-right">{l.absent}</td>
                      <td className="py-2 text-right">{l.excused}</td>
                      <td className="py-2 pl-4 text-right">
                        <button onClick={() => setOpenLecture(l.id)} className="text-indigo-600 dark:text-indigo-400 font-semibold">{l.editable ? "Correct" : "View"}</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      {openLecture && (
        <LectureEditor offeringId={selectedCourseId} lectureId={openLecture} onClose={() => setOpenLecture(null)} onSaved={loadStudents} />
      )}
    </FacultyLayout>
  );
}
