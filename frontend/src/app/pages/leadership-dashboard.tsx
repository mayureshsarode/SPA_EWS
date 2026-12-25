import { useState, useEffect } from "react";
import { api } from "../lib/api";
import { motion } from "motion/react";
import { AdminLayout } from "../components/admin-layout";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, LineChart, Line, Legend
} from "recharts";
import { Building, GraduationCap, AlertTriangle, TrendingUp, Info } from "lucide-react";
import { AnimatedCounter } from "../components/animated-counter";

const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];
const LINE_COLORS = ["#6366f1", "#f59e0b", "#ef4444", "#10b981", "#06b6d4", "#a855f7"];

// The score is the share of students in warning or critical status
function riskColor(score: number): string {
  if (score < 20) return "bg-emerald-200 dark:bg-emerald-900/60";
  if (score < 35) return "bg-teal-200 dark:bg-teal-900/50";
  if (score < 50) return "bg-amber-200 dark:bg-amber-900/60";
  if (score < 65) return "bg-orange-300 dark:bg-orange-900/60";
  return "bg-rose-400 dark:bg-rose-800";
}

export function LeadershipDashboard() {
  const [hoveredCell, setHoveredCell] = useState<{ dept: string; sem: number } | null>(null);
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    api('/admin/leadership')
      .then(res => setData(res.data))
      .catch(console.error);
  }, []);

  const deptData = data?.departments || [];
  const totals = data?.totals || { totalStudents: 0, totalCritical: 0 };

  const departmentBar = deptData.map((d: any) => {
    const total = d.studentCount || 1;
    return {
      name: d.name,
      safe: Math.round((d.riskDistribution.safe / total) * 100) || 0,
      warning: Math.round((d.riskDistribution.warning / total) * 100) || 0,
      critical: Math.round((d.riskDistribution.critical / total) * 100) || 0,
    };
  });

  // Weighted by students, so a small or empty department does not pull the average
  const institutionAvgAtt = totals.totalStudents > 0
    ? Math.round(deptData.reduce((acc: number, d: any) => acc + d.avgAttendance * d.studentCount, 0) / totals.totalStudents)
    : 0;

  const activeDepartments = deptData.filter((d: any) => d.studentCount > 0);
  const cells = activeDepartments.flatMap((d: any) =>
    Object.entries(d.semesters).map(([semester, c]: [string, any]) => ({
      dept: d.name, semester, score: Math.round((c.atRisk / c.total) * 100), ...c,
    }))
  );
  const highest = [...cells].sort((a, b) => b.score - a.score)[0];
  const weeklyAttendance = data?.attendanceByWeek || [];
  const followUps = data?.followUps || {};
  const reviewed = (followUps.IMPROVED || 0) + (followUps.NO_CHANGE || 0) + (followUps.WORSE || 0);

  return (
    <AdminLayout activeItem="Leadership Board">
      <div className="max-w-7xl mx-auto space-y-8">
        <div>
          <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white">Institution Leadership Dashboard</h1>
          <p className="text-slate-500 dark:text-slate-400 mt-1">
            Global analytical rollups, EWS heatmap, and department comparisons for Deans and Principals.
          </p>
        </div>

        {/* Global KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            { label: "Total Departments", value: deptData.length, icon: Building, gradient: "from-blue-500 to-cyan-500" },
            { label: "Total Students", value: totals.totalStudents || 0, icon: GraduationCap, gradient: "from-indigo-500 to-violet-500" },
            { label: "Institution Avg Attendance", value: institutionAvgAtt, icon: TrendingUp, gradient: "from-emerald-500 to-teal-500", suffix: "%" },
            { label: "Critical Cases", value: totals.totalCritical || 0, icon: AlertTriangle, gradient: "from-rose-500 to-red-500" },
          ].map((stat, i) => {
            const Icon = stat.icon;
            return (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: i * 0.08 }}
                className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800"
              >
                <div className={`shrink-0 w-10 h-10 rounded-xl bg-gradient-to-br ${stat.gradient} flex items-center justify-center mb-3 shadow-lg`}>
                  <Icon className="w-5 h-5 text-white" />
                </div>
                <div className="text-3xl font-black text-slate-900 dark:text-white mb-1">
                  <AnimatedCounter target={stat.value} suffix={stat.suffix || ""} />
                </div>
                <div className="text-sm text-slate-500 dark:text-slate-400">{stat.label}</div>
              </motion.div>
            );
          })}
        </div>

        {/* EWS Risk Heatmap */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.3 }}
          className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">EWS Risk Heatmap</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                Share of students in warning or critical status, by department and semester.
              </p>
            </div>
            {/* Legend */}
            <div className="flex items-center gap-2 text-xs text-slate-500 flex-wrap">
              {[
                { label: "Under 20%", cls: "bg-emerald-200 dark:bg-emerald-900/60" },
                { label: "20–34%", cls: "bg-teal-200 dark:bg-teal-900/50" },
                { label: "35–49%", cls: "bg-amber-200 dark:bg-amber-900/60" },
                { label: "50–64%", cls: "bg-orange-300 dark:bg-orange-900/60" },
                { label: "65% and above", cls: "bg-rose-400 dark:bg-rose-800" },
              ].map((l) => (
                <div key={l.label} className="flex items-center gap-1.5">
                  <div className={`w-3 h-3 rounded-sm ${l.cls}`} />
                  <span>{l.label}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className="sm:w-32 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 pb-3 pr-2 sm:pr-4"><span className="hidden sm:inline">Department</span><span className="sm:hidden">Sem</span></th>
                  {SEMESTERS.map((s) => (
                    <th key={s} className="text-xs font-semibold text-slate-500 dark:text-slate-400 pb-3 px-0.5 sm:px-1 text-center"><span className="hidden sm:inline">Sem </span>{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {activeDepartments.map((dept: any) => (
                  <tr key={dept.id}>
                    <td className="pr-2 sm:pr-4 py-1 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap"><span className="hidden sm:inline">{dept.name}</span><span className="sm:hidden">{dept.code}</span></td>
                    {SEMESTERS.map((sem) => {
                      const cell = dept.semesters[sem];
                      if (!cell) {
                        return (
                          <td key={sem} className="px-0.5 sm:px-1 py-1">
                            <div className="h-10 rounded-lg flex items-center justify-center bg-slate-100 dark:bg-slate-800/30 text-slate-400">—</div>
                          </td>
                        );
                      }
                      const score = Math.round((cell.atRisk / cell.total) * 100);
                      const isHovered = hoveredCell?.dept === dept.id && hoveredCell?.sem === sem;
                      return (
                        <td key={sem} className="px-0.5 sm:px-1 py-1">
                          <motion.div
                            onMouseEnter={() => setHoveredCell({ dept: dept.id, sem })}
                            onMouseLeave={() => setHoveredCell(null)}
                            className={`relative h-10 rounded-lg flex items-center justify-center cursor-default transition-all duration-150 ${riskColor(score)} ${isHovered ? "shadow-md z-10" : ""}`}
                            whileHover={{ scale: 1.1 }}
                          >
                            <span className="text-[10px] sm:text-xs font-bold text-slate-700 dark:text-slate-200 select-none">{score}%</span>
                            {isHovered && (
                              <div className="absolute -top-8 left-1/2 -translate-x-1/2 px-2 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-bold whitespace-nowrap z-20 shadow-xl">
                                {cell.atRisk} of {cell.total} students, {cell.critical} critical
                              </div>
                            )}
                          </motion.div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {highest && highest.score > 0 && (
            <div className="mt-4 flex items-center gap-2 p-3 rounded-xl bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800">
              <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 flex-shrink-0" />
              <p className="text-xs text-blue-700 dark:text-blue-400">
                <strong>{highest.dept}, semester {highest.semester}</strong> has the highest share: {highest.atRisk} of {highest.total} students need attention, {highest.critical} of them critical.
              </p>
            </div>
          )}
        </motion.div>

        {/* Weekly Trend + Risk Distribution */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.4 }}
            className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800"
          >
            <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-1">Weekly Attendance</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-5">Present students in the lectures saved during the last 8 weeks</p>
            {weeklyAttendance.length === 0 ? (
              <div className="h-[220px] flex items-center justify-center text-center text-sm text-slate-500 dark:text-slate-400 px-6">
                The chart starts when teachers save attendance with a lecture date.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={weeklyAttendance}>
                  <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-slate-100 dark:text-slate-800" />
                  <XAxis dataKey="week" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} />
                  <Tooltip contentStyle={{ borderRadius: "12px", border: "none", boxShadow: "0 10px 40px rgba(0,0,0,0.15)" }} />
                  <Legend />
                  {activeDepartments.map((d: any, i: number) => (
                    <Line key={d.code} type="monotone" dataKey={d.code} stroke={LINE_COLORS[i % LINE_COLORS.length]} strokeWidth={2} connectNulls />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            )}
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.5 }}
            className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800"
          >
            <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-1">Department Risk Distribution</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-5">Safe / Warning / Critical student split per department</p>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={departmentBar} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-slate-100 dark:text-slate-800" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={{ borderRadius: "12px", border: "none", boxShadow: "0 10px 40px rgba(0,0,0,0.15)" }} />
                <Bar dataKey="safe" name="Safe %" stackId="a" fill="#10b981" radius={[0, 0, 4, 4]} />
                <Bar dataKey="warning" name="Warning %" stackId="a" fill="#f59e0b" />
                <Bar dataKey="critical" name="Critical %" stackId="a" fill="#ef4444" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </motion.div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-1">Mentor Follow-up Results</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {reviewed === 0
              ? "No follow-ups have been reviewed yet."
              : `${followUps.IMPROVED || 0} of ${reviewed} reviewed students improved after a mentor's action.`}
            {followUps.PENDING ? ` ${followUps.PENDING} still open.` : ""}
          </p>
        </div>
      </div>
    </AdminLayout>
  );
}
