import { useState, useEffect } from "react";
import { api, downloadFile } from "../lib/api";
import { motion } from "motion/react";
import {
  Users,
  AlertTriangle,
  FileText,
  Settings,
  Save,
  Download,
  UserPlus,
  Sliders,
  Shield,
  Activity, Building,
  BarChart3
} from "lucide-react";
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import { AnimatedCounter } from "../components/animated-counter";
import { AdminLayout } from "../components/admin-layout";

export function AdminDashboard() {
  const [attendanceThreshold, setAttendanceThreshold] = useState(75);
  const [marksThreshold, setMarksThreshold] = useState(60);
  const [stats, setStats] = useState<any>(null);
  const [activities, setActivities] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [mlRunning, setMlRunning] = useState(false);
  const [mlResult, setMlResult] = useState<string>("");

  useEffect(() => {
    Promise.allSettled([
      api('/admin/dashboard'),
      api('/admin/audit-log?limit=5'),
      api('/admin/users?page=1'),
      api('/admin/thresholds'),
    ]).then(([dashRes, logRes, userRes, threshRes]) => {
      if (dashRes.status === 'fulfilled') setStats(dashRes.value.data);
      if (logRes.status === 'fulfilled' && logRes.value.data?.logs) setActivities(logRes.value.data.logs);
      if (userRes.status === 'fulfilled' && userRes.value.data) setUsersList(userRes.value.data.slice(0, 5));
      if (threshRes.status === 'fulfilled' && threshRes.value.data) {
        setAttendanceThreshold(threshRes.value.data.attendance_threshold || 75);
        setMarksThreshold(threshRes.value.data.marks_threshold || 60);
      }
    }).finally(() => setLoading(false));
  }, []);

  const [usersList, setUsersList] = useState<any[]>([]);

  const totalStudents = stats?.totalStudents || 0;
  const totalFaculty = stats?.totalFaculty || 0;
  const activeAlerts = stats?.activeAlerts || 0;
  const departments = stats?.totalDepartments || 0;

  const pieData = stats?.riskDistribution ? [
    { name: "Safe", value: stats.riskDistribution.safe, color: "#10b981" },
    { name: "Warning", value: stats.riskDistribution.warning, color: "#f59e0b" },
    { name: "Critical", value: stats.riskDistribution.critical, color: "#ef4444" },
  ] : [
    { name: "Safe", value: 1, color: "#10b981" },
  ];

  const handleSaveThresholds = async () => {
    try {
      await api('/admin/thresholds', {
        method: "PUT",
        body: JSON.stringify({
          attendance_threshold: attendanceThreshold,
          marks_threshold: marksThreshold
        })
      });
      alert("Thresholds saved successfully!");
    } catch (err) {
      console.error(err);
      alert("Failed to save thresholds");
    }
  };

  const handleRunBatchML = async () => {
    setMlRunning(true);
    setMlResult("");
    try {
      const res = await api('/admin/ml/run-batch', { method: "POST" });
      setMlResult(`✓ Processed ${res.data?.processed || 0} students (${res.data?.upToDate || 0} already up to date, ${res.data?.errors || 0} errors)`);
    } catch {
      setMlResult("✗ ML batch run failed. Check that the ML service is running.");
    } finally {
      setMlRunning(false);
    }
  };

  const downloadCSV = (endpoint: string, filename: string) => {
    downloadFile(endpoint, filename).catch(() => alert("Export failed"));
  };

  // ML health check — safe, non-blocking
  const [mlHealthy, setMlHealthy] = useState<boolean | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    fetch("http://localhost:5001/health", { signal: controller.signal })
      .then(r => setMlHealthy(r.ok))
      .catch(() => setMlHealthy(false))
      .finally(() => clearTimeout(timer));
  }, []);

  const getActivityIcon = (action: string) => {
    if (action.includes("ATTENDANCE")) return { icon: BarChart3, gradient: "from-blue-500 to-cyan-500" };
    if (action.includes("MARKS")) return { icon: FileText, gradient: "from-violet-500 to-purple-500" };
    if (action.includes("THRESHOLDS")) return { icon: Settings, gradient: "from-amber-500 to-orange-500" };
    if (action.includes("USER")) return { icon: UserPlus, gradient: "from-emerald-500 to-teal-500" };
    return { icon: AlertTriangle, gradient: "from-rose-500 to-red-500" };
  };

  if (loading) {
     return (
      <AdminLayout activeItem="Dashboard">
        <div className="flex justify-center items-center min-h-[50vh]">
          <div className="w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
        </div>
      </AdminLayout>
     );
  }

  return (
    <AdminLayout activeItem="Dashboard">
      <div className="max-w-7xl mx-auto space-y-6">
          {/* Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              { label: "Total Students", value: totalStudents, gradient: "from-indigo-600 to-violet-600", shadow: "shadow-indigo-500/20", icon: Users },
              { label: "Total Faculty", value: totalFaculty, gradient: "from-emerald-500 to-teal-500", shadow: "shadow-emerald-500/20", icon: Users },
              { label: "Active Alerts", value: activeAlerts, gradient: "from-rose-500 to-red-500", shadow: "shadow-rose-500/20", icon: AlertTriangle },
              { label: "Departments", value: departments, gradient: "from-amber-500 to-orange-500", shadow: "shadow-amber-500/20", icon: Building },
            ].map((card, i) => {
              const CardIcon = card.icon;
              return (
                <motion.div
                  key={i}
                  className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm hover:shadow-lg dark:hover:shadow-2xl transition-all duration-300"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: i * 0.1 }}
                >
                  <div className="flex items-center justify-between mb-4">
                    <div className={`shrink-0 w-12 h-12 rounded-xl bg-gradient-to-br ${card.gradient} flex items-center justify-center shadow-lg ${card.shadow}`}>
                      <CardIcon className="w-6 h-6 text-white" />
                    </div>
                    <div className="text-3xl font-extrabold text-slate-900 dark:text-white">
                      <AnimatedCounter target={card.value} />
                    </div>
                  </div>
                  <div className="text-sm font-medium text-slate-600 dark:text-slate-400">{card.label}</div>
                </motion.div>
              );
            })}
          </div>

          {/* Distribution + Activity Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Risk Distribution Chart */}
            <motion.div
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.4 }}
            >
              <div className="flex items-center gap-3 mb-6">
                <div className="shrink-0 w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/30 flex items-center justify-center">
                  <Shield className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">Risk Distribution</h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400">Student performance overview</p>
                </div>
              </div>
              <div className="flex items-center justify-center">
                <ResponsiveContainer width={220} height={220}>
                  <PieChart>
                    <Pie
                      data={pieData}
                      cx="50%"
                      cy="50%"
                      innerRadius={65}
                      outerRadius={100}
                      dataKey="value"
                      strokeWidth={0}
                    >
                      {pieData.map((entry, index) => (
                        <Cell key={index} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "rgba(15,23,42,0.9)",
                        border: "none",
                        borderRadius: "12px",
                        padding: "12px",
                        color: "#fff",
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex items-center justify-center gap-6 mt-4">
                {pieData.map((item, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full" style={{ backgroundColor: item.color }} />
                    <span className="text-sm text-slate-600 dark:text-slate-400">{item.name} ({item.value})</span>
                  </div>
                ))}
              </div>
            </motion.div>

            {/* Recent Activity */}
            <motion.div
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.5 }}
            >
              <div className="flex items-center gap-3 mb-6">
                <div className="shrink-0 w-10 h-10 rounded-xl bg-violet-50 dark:bg-violet-950/30 flex items-center justify-center">
                  <Activity className="w-5 h-5 text-violet-600 dark:text-violet-400" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">Recent Activity</h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400">Latest system actions</p>
                </div>
              </div>
              <div className="space-y-4">
                {activities.length === 0 ? (
                  <div className="text-sm text-slate-500 p-4 text-center">No recent activity</div>
                ) : (
                  activities.map((item: any, i: number) => {
                    const activityConfig = getActivityIcon(item.action);
                    const ActivityIcon = activityConfig.icon;
                    return (
                      <motion.div
                        key={item.id}
                        className="flex items-start gap-3"
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ duration: 0.3, delay: 0.5 + i * 0.1 }}
                      >
                        <div className={`w-9 h-9 rounded-lg bg-gradient-to-br ${activityConfig.gradient} flex items-center justify-center flex-shrink-0 shadow-sm`}>
                          <ActivityIcon className="w-4 h-4 text-white" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-medium text-slate-900 dark:text-white truncate">{item.action.replace(/_/g, " ")}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {item.user?.name || "System"} • {new Date(item.createdAt).toLocaleDateString()}
                          </div>
                        </div>
                      </motion.div>
                    );
                  })
                )}
              </div>
            </motion.div>
          </div>

          {/* Manage Thresholds */}
          <motion.div
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.6 }}
          >
            <div className="flex items-center gap-3 mb-6">
              <div className="shrink-0 w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/30 flex items-center justify-center">
                <Sliders className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">Manage Thresholds</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">Configure performance classification rules</p>
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-8">
              <div className="space-y-3">
                <label className="block">
                  <span className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2 block">
                    Attendance Threshold (%)
                  </span>
                  <div className="flex items-center gap-4">
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={attendanceThreshold}
                      onChange={(e) => setAttendanceThreshold(Number(e.target.value))}
                      className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <div className="w-16 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-center font-bold text-slate-900 dark:text-white">
                      {attendanceThreshold}%
                    </div>
                  </div>
                </label>
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-sm text-slate-600 dark:text-slate-400">
                  Students with attendance below {attendanceThreshold}% will be flagged
                </div>
              </div>

              <div className="space-y-3">
                <label className="block">
                  <span className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2 block">
                    Marks Threshold (out of 100)
                  </span>
                  <div className="flex items-center gap-4">
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={marksThreshold}
                      onChange={(e) => setMarksThreshold(Number(e.target.value))}
                      className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                    />
                    <div className="w-16 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-center font-bold text-slate-900 dark:text-white">
                      {marksThreshold}
                    </div>
                  </div>
                </label>
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-sm text-slate-600 dark:text-slate-400">
                  Students with marks below {marksThreshold}/100 will be flagged
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                onClick={handleSaveThresholds}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 text-white hover:shadow-xl shadow-indigo-500/20 hover:-translate-y-0.5 transition-all duration-300 font-semibold"
              >
                <Save className="w-5 h-5" />
                Save Thresholds
              </button>
            </div>
          </motion.div>

          {/* Manage Users */}
          <motion.div
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.7 }}
          >
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <div className="shrink-0 w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 flex items-center justify-center">
                  <Users className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">Manage Users</h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400">Add and manage system users</p>
                </div>
              </div>
              <button className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white hover:shadow-lg shadow-emerald-500/20 hover:-translate-y-0.5 transition-all duration-300 font-semibold text-sm">
                <UserPlus className="w-4 h-4" />
                Add User
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="stack-table w-full">
                <thead className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Name</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Role</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Department</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {usersList.map((u, i) => (
                    <motion.tr
                      key={u.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                      initial={{ opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.3, delay: 0.7 + i * 0.1 }}
                    >
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-3">
                          <div className={`shrink-0 w-9 h-9 rounded-full bg-gradient-to-br ${u.role === 'STUDENT' ? 'from-emerald-500 to-teal-500' : 'from-blue-500 to-cyan-500'} flex items-center justify-center text-white text-sm font-bold shadow-sm`}>
                            {u.name.charAt(0)}
                          </div>
                          <div className="flex flex-col">
                            <span className="text-sm font-medium text-slate-900 dark:text-white">{u.name}</span>
                            <span className="text-[10px] text-slate-500 font-mono">{u.email}</span>
                          </div>
                        </div>
                      </td>
                      <td data-label="Role" className="px-4 py-4">
                        <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold ${
                          u.role === 'STUDENT' ? 'bg-blue-100 text-blue-700' : 
                          u.role === 'ADMIN' ? 'bg-purple-100 text-purple-700' : 
                          'bg-indigo-100 text-indigo-700'
                        }`}>
                          {u.role}
                        </span>
                      </td>
                      <td data-label="Department" className="px-4 py-4 text-sm text-slate-600 dark:text-slate-400">{u.departmentCode || u.department}</td>
                      <td data-label="Status" className="px-4 py-4">
                        <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${u.active ? "bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400" : "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300"}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${u.active ? "bg-emerald-500" : "bg-slate-500"}`} />
                          {u.active ? "Active" : "Deactivated"}
                        </span>
                      </td>
                    </motion.tr>
                  ))}
                </tbody>
              </table>
            </div>
          </motion.div>

          {/* Export Reports */}
          <motion.div
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.8 }}
          >
            <div className="flex items-center gap-3 mb-6">
              <div className="shrink-0 w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/30 flex items-center justify-center">
                <FileText className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">Export Reports</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">Download system reports and analytics</p>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 md:grid-cols-4 gap-4">
              {[
                { title: "Users Export", desc: "All users CSV", gradient: "from-indigo-500 to-violet-500", endpoint: "/admin/export/users", file: "users.csv" },
                { title: "Courses Export", desc: "All courses CSV", gradient: "from-rose-500 to-red-500", endpoint: "/admin/export/courses", file: "courses.csv" },
                { title: "Attendance Export", desc: "Student attendance", gradient: "from-emerald-500 to-teal-500", endpoint: "/faculty/export/attendance", file: "attendance.csv" },
                { title: "Defaulters Export", desc: "Below threshold", gradient: "from-amber-500 to-orange-500", endpoint: "/faculty/export/defaulters", file: "defaulters.csv" },
              ].map((report, i) => (
                <motion.button
                  key={i}
                  onClick={() => downloadCSV(report.endpoint, report.file)}
                  className="group p-5 rounded-xl border-2 border-slate-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-600 hover:shadow-lg dark:hover:shadow-indigo-500/5 transition-all duration-300 text-left"
                  whileHover={{ y: -4 }}
                >
                  <div className={`shrink-0 w-10 h-10 rounded-lg bg-gradient-to-br ${report.gradient} flex items-center justify-center shadow-sm mb-3`}>
                    <Download className="w-5 h-5 text-white" />
                  </div>
                  <div className="font-semibold text-slate-900 dark:text-white mb-1">{report.title}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{report.desc}</div>
                </motion.button>
              ))}

              {/* Run Batch ML */}
              <motion.button
                onClick={handleRunBatchML}
                disabled={mlRunning}
                className="group p-5 rounded-xl border-2 border-violet-200 dark:border-violet-800 hover:border-violet-400 dark:hover:border-violet-600 hover:shadow-lg hover:shadow-violet-500/10 transition-all duration-300 text-left disabled:opacity-60"
                whileHover={{ y: mlRunning ? 0 : -4 }}
              >
                <div className="shrink-0 w-10 h-10 rounded-lg bg-gradient-to-br from-violet-500 to-purple-600 flex items-center justify-center shadow-sm mb-3">
                  <Activity className={`w-5 h-5 text-white ${mlRunning ? "animate-pulse" : ""}`} />
                </div>
                <div className="font-semibold text-slate-900 dark:text-white mb-1">{mlRunning ? "Running..." : "Run ML Batch"}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">{mlResult || "Update EWS risk predictions"}</div>
                {mlHealthy !== null && (
                  <div className={`mt-2 flex items-center gap-1.5 text-xs font-medium ${mlHealthy ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                    <span className={`w-2 h-2 rounded-full ${mlHealthy ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                    {mlHealthy ? 'ML Service Online' : 'ML Service Offline'}
                  </div>
                )}
              </motion.button>
            </div>
          </motion.div>
      </div>
    </AdminLayout>
  );
}
