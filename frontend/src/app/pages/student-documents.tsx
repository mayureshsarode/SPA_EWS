import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Upload,
  FileText,
  CheckCircle, X,
  BarChart3,
  Zap,
  BookOpen,
  Loader2,
  Target,
  Activity
} from "lucide-react";
import { StudentLayout } from "../components/student-layout";
import { api } from "../lib/api";

type UploadStatus = "idle" | "uploading" | "analyzing" | "success" | "error";

interface AssessmentInsight {
  strengths?: string[];
  weaknesses?: string[];
  recommendation?: string;
  tips?: string[];
  careerPaths?: string[];
  placementReadiness?: string;
  subsections?: Record<string, number>;
}

interface Assessment {
  id: string;
  vendorName: string;
  dateTaken: string;
  logicalScore: number;
  quantitativeScore: number;
  verbalScore: number;
  domainScore: number;
  overallPercentile: number;
  parsedAnalysisPayload?: AssessmentInsight;
}

const scoreBar = (label: string, value: number, color: string) => (
  <div>
    <div className="text-xs font-medium text-slate-500 mb-1">{label}</div>
    <div className="flex items-center gap-3">
      <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800">
        <div
          className={`h-full rounded-full ${color} transition-all duration-1000`}
          style={{ width: `${Math.min(value, 100)}%` }}
        />
      </div>
      <span className="text-sm font-bold text-slate-700 dark:text-slate-300 w-16 text-right">{value} / 100</span>
    </div>
  </div>
);

export function StudentDocuments() {
  const [uploadStatus, setUploadStatus] = useState<UploadStatus>("idle");
  const [dragOver, setDragOver] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Real data from backend
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Fetch assessments from backend
  useEffect(() => {
    api("/students/me/assessments")
      .then(res => setAssessments(res.data || []))
      .catch(err => console.error("Failed to load assessments:", err))
      .finally(() => setLoading(false));
  }, []);

  const handleFile = (file: File) => {
    if (file.type !== "application/pdf") {
      setUploadStatus("error");
      return;
    }
    setSelectedFile(file);
  };

  const handleUpload = async () => {
    if (!selectedFile) return;
    setUploadStatus("uploading");

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      setUploadStatus("analyzing");

      const result = await api("/students/me/assessments/upload", { method: "POST", body: formData });

      // Add the new assessment to the top of the list
      setAssessments(prev => [result.data, ...prev]);
      setUploadStatus("success");
      setExpandedId(result.data.id); // Auto-expand the new result

      // Reset after 3 seconds
      setTimeout(() => {
        setUploadStatus("idle");
        setSelectedFile(null);
      }, 3000);
    } catch (err: any) {
      console.error("Upload failed:", err);
      setUploadStatus("error");
      setTimeout(() => {
        setUploadStatus("idle");
        setSelectedFile(null);
      }, 3000);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  };

  const resetUpload = (e: React.MouseEvent) => {
    e.stopPropagation();
    setUploadStatus("idle");
    setSelectedFile(null);
  };

  return (
    <StudentLayout activeItem="Assessments">
      <div className="max-w-4xl mx-auto space-y-8">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">External Assessments</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Upload your AMCAT, CoCubes, or TCS NQT PDF report. Our AI will extract scores and provide detailed insights.
          </p>
        </div>

        {/* Upload Zone */}
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            onClick={() => uploadStatus === "idle" && !selectedFile && fileInputRef.current?.click()}
            className={`relative rounded-2xl border-2 border-dashed p-12 text-center transition-all cursor-pointer ${
              dragOver
                ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-950/20"
                : uploadStatus === "success"
                ? "border-emerald-400 bg-emerald-50 dark:bg-emerald-950/10"
                : uploadStatus === "error"
                ? "border-rose-400 bg-rose-50 dark:bg-rose-950/10"
                : "border-slate-300 dark:border-slate-700 hover:border-indigo-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 bg-white dark:bg-slate-900"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])}
            />

            <AnimatePresence mode="wait">
              {uploadStatus === "idle" && !selectedFile && (
                <motion.div key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <div className="shrink-0 w-16 h-16 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-500 flex items-center justify-center mx-auto mb-4 shadow-lg shadow-indigo-500/20">
                    <Upload className="w-7 h-7 text-white" />
                  </div>
                  <h3 className="font-bold text-slate-900 dark:text-white text-lg mb-2">Drop your PDF here</h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400">or <span className="text-indigo-600 dark:text-indigo-400 font-medium">browse to upload</span></p>
                  <p className="text-xs text-slate-400 dark:text-slate-600 mt-2">Supports: AMCAT, CoCubes, TCS NQT, CampusReady PDFs</p>
                </motion.div>
              )}

              {uploadStatus === "idle" && selectedFile && (
                <motion.div key="selected" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <div className="shrink-0 w-16 h-16 rounded-2xl bg-gradient-to-br from-slate-500 to-slate-600 flex items-center justify-center mx-auto mb-4 shadow-lg">
                    <FileText className="w-7 h-7 text-white" />
                  </div>
                  <h3 className="font-bold text-slate-900 dark:text-white text-lg mb-1">{selectedFile.name}</h3>
                  <p className="text-xs text-slate-500 mb-4">{(selectedFile.size / 1024 / 1024).toFixed(2)} MB</p>
                  <div className="flex items-center justify-center gap-3">
                    <button
                      onClick={(e) => { e.stopPropagation(); handleUpload(); }}
                      className="px-6 py-2.5 bg-gradient-to-r from-indigo-600 to-violet-600 text-white rounded-xl font-bold text-sm hover:shadow-lg hover:shadow-indigo-500/20 transition-all"
                    >
                      Process with AI
                    </button>
                    <button onClick={resetUpload} className="px-4 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-xl font-medium text-sm hover:bg-slate-200 transition-colors">
                      Cancel
                    </button>
                  </div>
                </motion.div>
              )}

              {(uploadStatus === "uploading" || uploadStatus === "analyzing") && (
                <motion.div key="processing" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <motion.div
                    className="shrink-0 w-16 h-16 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 flex items-center justify-center mx-auto mb-4"
                    animate={{ rotate: 360 }}
                    transition={{ duration: 2, repeat: Infinity, ease: "linear" }}
                  >
                    <Zap className="w-7 h-7 text-white" />
                  </motion.div>
                  <h3 className="font-bold text-slate-900 dark:text-white text-lg mb-2">
                    {uploadStatus === "uploading" ? "Uploading PDF…" : "AI is analyzing your report…"}
                  </h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400">Extracting scores and generating career insights. This may take 10-15 seconds.</p>
                </motion.div>
              )}

              {uploadStatus === "success" && (
                <motion.div key="success" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
                  <div className="shrink-0 w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-500 flex items-center justify-center mx-auto mb-4 shadow-lg shadow-emerald-500/20">
                    <CheckCircle className="w-7 h-7 text-white" />
                  </div>
                  <h3 className="font-bold text-slate-900 dark:text-white text-lg mb-2">Report Processed!</h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400">Scores extracted and insights generated. See your detailed results below.</p>
                  <button onClick={resetUpload} className="mt-4 text-xs px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 transition-colors">
                    Upload another
                  </button>
                </motion.div>
              )}

              {uploadStatus === "error" && (
                <motion.div key="error" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                  <div className="shrink-0 w-16 h-16 rounded-2xl bg-gradient-to-br from-rose-500 to-red-500 flex items-center justify-center mx-auto mb-4">
                    <X className="w-7 h-7 text-white" />
                  </div>
                  <h3 className="font-bold text-rose-600 dark:text-rose-400 text-lg mb-2">Upload Failed</h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400">Only PDF files are accepted, or there was a server error. Please try again.</p>
                  <button onClick={resetUpload} className="mt-4 text-xs px-3 py-1.5 rounded-lg bg-rose-100 dark:bg-rose-950/30 text-rose-600 font-medium hover:bg-rose-200 transition-colors">
                    Try again
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>

        {/* Past Assessments — from real database */}
        <div>
          <h2 className="font-bold text-slate-900 dark:text-white mb-4">Past Assessments</h2>

          {loading ? (
            <div className="flex justify-center p-12">
              <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
            </div>
          ) : assessments.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center text-slate-500">
              <Target className="w-12 h-12 mx-auto mb-4 opacity-50" />
              <h3 className="text-lg font-bold text-slate-700 dark:text-slate-300">No Assessments Yet</h3>
              <p className="mt-1">Upload your first AMCAT/aptitude PDF above to see AI-powered insights.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {assessments.map((a, idx) => (
                <motion.div
                  key={a.id}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.05 }}
                >
                  {/* Assessment Header — always visible */}
                  <div
                    className="p-6 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                    onClick={() => setExpandedId(expandedId === a.id ? null : a.id)}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
                      <div className="flex items-center gap-3">
                        <div className="shrink-0 w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-500 flex items-center justify-center shadow-lg shadow-indigo-500/20">
                          <BarChart3 className="w-5 h-5 text-white" />
                        </div>
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white">{a.vendorName} Assessment Report</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">Taken: {new Date(a.dateTaken).toLocaleDateString()}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-2xl font-black text-indigo-600 dark:text-indigo-400">{a.overallPercentile}<span className="text-base font-semibold">%</span></span>
                        <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                          <CheckCircle className="w-3 h-3" /> Processed
                        </span>
                      </div>
                    </div>

                    {/* Score bars */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-3">
                      {scoreBar("Logical Ability", a.logicalScore, "bg-gradient-to-r from-indigo-500 to-violet-500")}
                      {scoreBar("Quantitative Ability", a.quantitativeScore, "bg-gradient-to-r from-blue-500 to-cyan-500")}
                      {scoreBar("English Comprehension", a.verbalScore, "bg-gradient-to-r from-emerald-500 to-teal-500")}
                      {scoreBar("Domain / Technical", a.domainScore, "bg-gradient-to-r from-amber-500 to-orange-500")}
                    </div>
                  </div>

                  {/* Expanded Insights — only when clicked */}
                  <AnimatePresence>
                    {expandedId === a.id && a.parsedAnalysisPayload && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.3 }}
                        className="overflow-hidden"
                      >
                        <div className="px-6 pb-6 space-y-4 border-t border-slate-100 dark:border-slate-800 pt-5">
                          {/* Placement Readiness */}
                          {a.parsedAnalysisPayload.placementReadiness && (
                            <div className="bg-slate-50 dark:bg-slate-800 rounded-xl p-4 flex items-center justify-between">
                              <span className="text-sm font-bold text-slate-600 dark:text-slate-300">Placement Readiness</span>
                              <span className={`px-3 py-1 rounded-full text-xs font-black tracking-wider ${
                                String(a.parsedAnalysisPayload.placementReadiness).startsWith("HIGH") ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400" :
                                String(a.parsedAnalysisPayload.placementReadiness).startsWith("MEDIUM") ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400" :
                                "bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400"
                              }`}>
                                {a.parsedAnalysisPayload.placementReadiness}
                              </span>
                            </div>
                          )}

                          {/* Strengths & Weaknesses */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            {a.parsedAnalysisPayload.strengths && a.parsedAnalysisPayload.strengths.length > 0 && (
                              <div className="bg-emerald-50 dark:bg-emerald-900/10 border border-emerald-200 dark:border-emerald-900/30 rounded-xl p-4">
                                <h4 className="font-bold text-emerald-800 dark:text-emerald-400 text-xs uppercase tracking-wider mb-2 flex items-center gap-1.5"><Activity className="w-3.5 h-3.5"/> Strengths</h4>
                                <ul className="space-y-1.5">
                                  {a.parsedAnalysisPayload.strengths.map((s, i) => (
                                    <li key={i} className="text-xs font-medium text-emerald-900 dark:text-emerald-300 flex items-start gap-2 before:w-1.5 before:h-1.5 before:rounded-full before:bg-emerald-500 before:mt-1.5 before:flex-shrink-0">{s}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {a.parsedAnalysisPayload.weaknesses && a.parsedAnalysisPayload.weaknesses.length > 0 && (
                              <div className="bg-rose-50 dark:bg-rose-900/10 border border-rose-200 dark:border-rose-900/30 rounded-xl p-4">
                                <h4 className="font-bold text-rose-800 dark:text-rose-400 text-xs uppercase tracking-wider mb-2 flex items-center gap-1.5"><Target className="w-3.5 h-3.5"/> Areas to Improve</h4>
                                <ul className="space-y-1.5">
                                  {a.parsedAnalysisPayload.weaknesses.map((w, i) => (
                                    <li key={i} className="text-xs font-medium text-rose-900 dark:text-rose-300 flex items-start gap-2 before:w-1.5 before:h-1.5 before:rounded-full before:bg-rose-500 before:mt-1.5 before:flex-shrink-0">{w}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>

                          {/* AI Recommendation */}
                          {a.parsedAnalysisPayload.recommendation && (
                            <div className="bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800 rounded-xl p-4 flex gap-3">
                              <BookOpen className="w-4 h-4 text-blue-600 dark:text-blue-400 flex-shrink-0 mt-0.5" />
                              <div>
                                <div className="text-xs font-bold text-blue-800 dark:text-blue-300 mb-1">AI Career Recommendation</div>
                                <p className="text-xs text-blue-700 dark:text-blue-400 leading-relaxed">{a.parsedAnalysisPayload.recommendation}</p>
                              </div>
                            </div>
                          )}

                          {/* Tips */}
                          {a.parsedAnalysisPayload.tips && a.parsedAnalysisPayload.tips.length > 0 && (
                            <div className="bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-900/30 rounded-xl p-4">
                              <h4 className="text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 mb-2">💡 Preparation Tips</h4>
                              <ul className="space-y-1.5">
                                {a.parsedAnalysisPayload.tips.map((tip, i) => (
                                  <li key={i} className="text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                                    <span className="text-amber-500 font-bold mt-0.5">{i + 1}.</span> {tip}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {/* Career Paths */}
                          {a.parsedAnalysisPayload.careerPaths && a.parsedAnalysisPayload.careerPaths.length > 0 && (
                            <div className="bg-violet-50 dark:bg-violet-900/10 border border-violet-200 dark:border-violet-900/30 rounded-xl p-4">
                              <h4 className="text-xs font-bold uppercase tracking-wider text-violet-600 dark:text-violet-400 mb-2">🎯 Suggested Career Paths</h4>
                              <div className="flex flex-wrap gap-2">
                                {a.parsedAnalysisPayload.careerPaths.map((path) => (
                                  <span key={path} className="px-3 py-1 bg-violet-100 dark:bg-violet-900/30 text-violet-700 dark:text-violet-300 rounded-lg text-xs font-semibold">{path}</span>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Subsection Breakdown */}
                          {a.parsedAnalysisPayload.subsections && Object.keys(a.parsedAnalysisPayload.subsections).length > 0 && (
                            <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
                              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">📊 Subsection Breakdown</h4>
                              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                                {Object.entries(a.parsedAnalysisPayload.subsections).map(([name, score]) => (
                                  <div key={name} className="flex items-center justify-between gap-2 text-xs">
                                    <span className="text-slate-600 dark:text-slate-400 truncate">{name}</span>
                                    <span className={`font-bold flex-shrink-0 ${
                                      Number(score) >= 70 ? "text-emerald-600" : Number(score) >= 40 ? "text-amber-600" : "text-rose-600"
                                    }`}>{score}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              ))}
            </div>
          )}
        </div>
      </div>
    </StudentLayout>
  );
}
