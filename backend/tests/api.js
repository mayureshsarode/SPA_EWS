// End-to-end checks of the API: login lock, access rules, lectures, leave, notifications, search, chat,
// follow-ups, reports and deletion. It changes data, so it only runs on a local database whose name
// ends in _test or _ci. Needs the backend running on that same database with the sample data loaded:
//   npx prisma migrate deploy, then prisma/seed-01 to seed-04 (seed-04 with "se1" and "fe1") and seed-06
// Usage: npm run test:api
const { Pool } = require("pg");
const target = new URL(process.env.DATABASE_URL || "postgresql://missing/none");
if (!["localhost", "127.0.0.1"].includes(target.hostname) || !/_(test|ci)$/.test(target.pathname)) {
  console.error("Stopped: DATABASE_URL must be a local database whose name ends in _test or _ci.");
  process.exit(9);
}
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const q = async (s, p) => (await pool.query(s, p)).rows;
const B = process.env.API_URL || "http://localhost:5000/api";
// The sample data has past semesters only, so give current students classes, marks and a mentor
async function prepare() {
  if (
    (await q(`select 1 from "CourseEnrollment" e join "CourseOffering" o on o.id=e."offeringId" where o.semester=4 limit 1`))
      .length
  )
    return;
  await q(`update "CourseOffering" set "lecturesConducted"=20 where semester=4`);
  await q(
    `insert into "CourseEnrollment"(id,"studentId","offeringId","lecturesAttended") select gen_random_uuid(),s.id,o.id,10+(abs(hashtext(s.id))%11) from "StudentProfile" s join "CourseOffering" o on o.semester=4 and o."divisionTarget" in ('ALL',s.division) join "Course" c on c.id=o."courseId" join "Department" d on d.id=c."departmentId" and d.code=s."coreBranchCode" where s."currentSemester"=4`,
  );
  await q(
    `update "StudentProfile" set "mentorId"=(select f.id from "FacultyProfile" f join "User" u on u.id=f."userId" join "Department" d on d.id=u."departmentId" where d.code='CE' and f."adminRole"='NONE' order by u.email limit 1) where "coreBranchCode"='CE' and "mentorId" is null`,
  );
  await q(`select refresh_semester_records(array(select id from "StudentProfile"))`);
}

const call = async (m, p, t, b) => {
  const r = await fetch(B + p, {
    method: m,
    headers: { ...(t && { Authorization: "Bearer " + t }), "Content-Type": "application/json" },
    body: b && JSON.stringify(b),
  });
  const txt = await r.text();
  let j = {};
  try {
    j = JSON.parse(txt);
  } catch {}
  return { s: r.status, j, txt, d: j.data };
};
let fails = 0,
  n = 0;
const ok = (name, c, d = "") => {
  n++;
  if (!c) {
    fails++;
    console.log("FAIL", name, "|", typeof d === "string" ? d : JSON.stringify(d).slice(0, 300));
  }
};
const PW = "spaews123",
  login = async (email, role, password = PW) => await call("POST", "/auth/login", null, { email, password, role });
// The backend may be connected to another database than DATABASE_URL, for example the shared one.
// A temporary user that exists only in the test database must be able to log in before anything is changed.
async function requireSameDatabase() {
  const email = `same-db-check-${Date.now()}@spa-ews.edu.in`;
  await q(
    `insert into "User"(id,email,name,"passwordHash",role,"departmentId","updatedAt") select gen_random_uuid(),$1,'Database check',"passwordHash",'STUDENT',"departmentId",now() from "User" where email='system.admin@spa-ews.edu.in'`,
    [email],
  );
  const r = await login(email, "student").catch(() => ({ s: 0 }));
  await q(`delete from "User" where email=$1`, [email]);
  if (r.s === 200) return;
  console.error(`Stopped: the backend at ${B} is not running on the test database. Nothing was changed.`);
  process.exit(9);
}
(async () => {
  await requireSameDatabase();
  await prepare();
  const ST = await q(
    `select s.id,s."userId",s."mentorId",s."prnNumber" prn,u.email,u.name,s.division from "StudentProfile" s join "User" u on u.id=s."userId" where s."coreBranchCode"='CE' and s."currentSemester"=4 and s."mentorId" is not null order by u.email limit 3`,
  );
  const s1 = ST[0];
  const off = (
    await q(
      `select o.id,u.email,u.id uid,f.id fid from "CourseOffering" o join "CourseEnrollment" e on e."offeringId"=o.id join "FacultyProfile" f on f.id=o."facultyId" join "User" u on u.id=f."userId" where e."studentId"=$1 and o.semester=4 and f.id<>$2 order by o.id limit 1`,
      [s1.id, s1.mentorId],
    )
  )[0];
  const ment = (
    await q(`select u.email,u.id from "FacultyProfile" f join "User" u on u.id=f."userId" where f.id=$1`, [s1.mentorId])
  )[0];
  const cc = (
    await q(
      `select u.email,u.id from "DivisionCoordinator" d join "FacultyProfile" f on f.id=d."facultyId" join "User" u on u.id=f."userId" where d.division=$1 and d."departmentCode"='CE' and d.semester=4`,
      [s1.division],
    )
  )[0];
  const noRel = (dep) =>
    q(
      `select u.email,u.id,f.id fid from "FacultyProfile" f join "User" u on u.id=f."userId" join "Department" d on d.id=u."departmentId" where d.code=$1 and f."adminRole"='NONE' and not exists(select 1 from "StudentProfile" x where x.id=$2 and x."mentorId"=f.id) and not exists(select 1 from "CourseOffering" o join "CourseEnrollment" e on e."offeringId"=o.id where o."facultyId"=f.id and e."studentId"=$2) and not exists(select 1 from "DivisionCoordinator" c where c."facultyId"=f.id) order by u.email limit 2`,
      [dep, s1.id],
    );
  const [X, HOD] = await noRel("CE"),
    [EH] = await noRel("ENTC");
  await q(`update "FacultyProfile" set "adminRole"='DEPARTMENT_ADMIN' where id=any($1)`, [[HOD.fid, EH.fid]]);
  const T = {};
  for (const [k, e, r] of [
    ["s", s1.email, "student"],
    ["s2", ST[1].email, "student"],
    ["t", off.email, "faculty"],
    ["m", ment.email, "faculty"],
    ["c", cc.email, "faculty"],
    ["x", X.email, "faculty"],
    ["h", HOD.email, "faculty"],
    ["eh", EH.email, "faculty"],
    ["a", "system.admin@spa-ews.edu.in", "admin"],
  ]) {
    const r2 = await login(e, r);
    T[k] = r2.j.token;
    if (!T[k]) throw k + JSON.stringify(r2);
  }
  // 1 login
  const pl = JSON.parse(Buffer.from(T.s.split(".")[1], "base64"));
  ok("session lasts one day", pl.exp - pl.iat === 86400, pl);
  for (let i = 0; i < 5; i++) ok("wrong password 401", (await login(ST[2].email, "student", "bad")).s === 401);
  let r = await login(ST[2].email, "student");
  ok("locked even with right password", r.s === 429, r);
  ok("other accounts unaffected", (await login(s1.email, "student")).s === 200);
  for (let i = 0; i < 5; i++) await login("nobody@x.y", "student", "bad");
  ok("unknown email locks the same way", (await login("nobody@x.y", "student", "bad")).s === 429);
  const par = await Promise.all([...Array(12)].map(() => login("parallel@x.y", "student", "bad")));
  ok(
    "parallel guesses limited",
    par.filter((x) => x.s === 401).length === 5,
    par.map((x) => x.s),
  );
  ok(
    "short new password",
    (await call("PUT", "/auth/change-password", T.s, { currentPassword: PW, newPassword: "1234567" })).s === 400,
  );
  r = await call("POST", "/admin/users", T.a, {
    name: "A",
    email: "short@x.y",
    password: "abc",
    role: "FACULTY",
    departmentId: (await q(`select id from "Department" limit 1`))[0].id,
  });
  ok("short password on create", r.s === 400, r);
  // 2 access
  const P = `/faculty/students/${s1.userId}`;
  // The mentor and HOD see everything; the teacher and coordinator only attendance and marks
  for (const [k, page, rest] of [
    ["t", 200, 403],
    ["m", 200, 200],
    ["c", 200, 403],
    ["h", 200, 200],
    ["a", 200, 200],
    ["x", 403, 403],
    ["eh", 403, 403],
    ["s", 403, 403],
  ])
    for (const [p, e] of [
      [P, page],
      [P + "/follow-ups", rest],
      [P + "/report", rest],
    ]) {
      r = await call("GET", p, T[k]);
      ok(`access ${k} ${p.slice(-12)} = ${e}`, r.s === e, r.j.message || r.s);
      if (p === P && e === 200) {
        const personal = ["mlRiskLevel", "financialStressFlag", "externalAssessments"].some((f) => f in r.d);
        ok(`personal details for ${k}`, personal === (rest === 200) && r.d.fullAccess === personal && r.d.subjects.length > 0, r.d);
      }
    }
  ok("super admin adds no follow-up", (await call("POST", P + "/follow-ups", T.a, { action: "OTHER", notes: "x" })).s === 403);
  ok("teacher starts no prediction", (await call("POST", P + "/ml", T.t)).s === 403);
  ok("ML run blocked", (await call("POST", P + "/ml", T.x)).s === 403);
  ok("follow-up add blocked", (await call("POST", P + "/follow-ups", T.x, { action: "OTHER", notes: "x" })).s === 403);
  ok("unknown student 404", (await call("GET", "/faculty/students/nope", T.t)).s === 404);
  // 3 lectures + leave
  const day = (k) => new Date(Date.now() - k * 864e5).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const A = `/attendance/${off.id}`;
  const en = (await call("GET", A + "/students", T.t)).d.students;
  const e1 = en.find((x) => x.studentId === s1.userId);
  const tot = async () =>
    (
      await q(
        `select e.*,o."lecturesConducted" c from "CourseEnrollment" e join "CourseOffering" o on o.id=e."offeringId" where e.id=$1`,
        [e1.enrollmentId],
      )
    )[0];
  const mark = (date, st, extra = {}) =>
    call("POST", A + "/mark", T.t, {
      date,
      entries: en.map((x) => ({ enrollmentId: x.enrollmentId, status: x === e1 ? st : "PRESENT" })),
      ...extra,
    });
  // Start at full attendance, so the absences below cannot reach the warning limit before that is tested
  await q(
    `update "CourseEnrollment" e set "lecturesAttended"=o."lecturesConducted","dutyLeavesGranted"=0,"exemptedLectures"=0 from "CourseOffering" o where o.id=e."offeringId" and e.id=$1`,
    [e1.enrollmentId],
  );
  const t0 = await tot();
  r = await mark(day(3), "ABSENT");
  ok("lecture saved", r.s === 200, r);
  ok("same day refused", (await mark(day(3), "ABSENT")).s === 409);
  let t1 = await tot();
  ok("refused lecture not counted", t1.c === t0.c + 1, [t0.c, t1.c]);
  ok("second lecture confirmed", (await mark(day(3), "ABSENT", { anotherLecture: true })).s === 200);
  ok("future refused", (await mark(day(-2), "PRESENT")).s === 400);
  ok("bad date refused", (await mark("2026-02-31", "PRESENT")).s === 400);
  r = await call("GET", A + "/history", T.t);
  ok("history", r.d.length === 2 && r.d[0].absent === 1 && r.d[0].present === en.length - 1, r.d);
  ok("history other teacher", (await call("GET", A + "/history", T.x)).s === 403);
  const dl = (t, b) =>
    call("POST", "/leaves/request", t, {
      leaveType: "DL",
      reason: "NSS camp",
      studentIds: [s1.userId],
      dateFrom: day(4),
      dateTo: day(1),
      ...b,
    });
  ok("leave without date", (await dl(T.m, { dateFrom: undefined })).s === 400);
  ok("leave reversed dates", (await dl(T.m, { dateTo: day(9) })).s === 400);
  ok("leave unrelated student", (await dl(T.x)).s === 403);
  ok("script link refused", (await dl(T.m, { proofDocumentUrl: "javascript:alert(1)" })).s === 400);
  r = await dl(T.m);
  ok("leave requested", r.s === 200, r);
  const L = r.j.requestIds[0];
  ok("teacher sees only own requests", !(await call("GET", "/leaves", T.x)).d.some((x) => x.id === L));
  ok(
    "HOD sees it",
    (await call("GET", "/leaves", T.h)).d.some((x) => x.id === L && x.canResolve),
  );
  ok("requester cannot approve", (await call("PUT", `/leaves/${L}/status`, T.m, { status: "approved" })).s === 403);
  ok("other HOD cannot approve", (await call("PUT", `/leaves/${L}/status`, T.eh, { status: "approved" })).s === 403);
  const tb = await tot();
  const ap = await Promise.all([
    call("PUT", `/leaves/${L}/status`, T.h, { status: "approved" }),
    call("PUT", `/leaves/${L}/status`, T.a, { status: "approved" }),
    mark(day(2), "ABSENT"),
  ]);
  ok(
    "approved once",
    ap.slice(0, 2).filter((x) => x.s === 200).length === 1 && ap[2].s === 200,
    ap.map((x) => [x.s, x.j.message]),
  );
  let ta = await tot();
  ok(
    "past, simultaneous and later lectures excused",
    ta.dutyLeavesGranted === tb.dutyLeavesGranted + 3 && ta.lecturesAttended === tb.lecturesAttended,
    [tb, ta],
  );
  await mark(day(1), "ABSENT");
  ok("later lecture on leave is DL", (await tot()).dutyLeavesGranted === ta.dutyLeavesGranted + 1);
  await mark(day(0), "ABSENT");
  ok("after the leave: absent", (await tot()).dutyLeavesGranted === ta.dutyLeavesGranted + 1);
  r = await call("GET", A + `/students?date=${day(1)}`, T.t);
  ok(
    "leave shown to teacher",
    r.d.students.find((x) => x.enrollmentId === e1.enrollmentId).leave?.leaveType === "DL" &&
      r.d.students.filter((x) => x.leave).length === 1,
  );
  const chk = await q(
    `select e.id from "CourseEnrollment" e join (select "enrollmentId" i,count(*) filter(where status='PRESENT') p,count(*) filter(where status='DL') d from "LectureAttendance" group by 1) x on x.i=e.id where e.id=$1 and x.d=e."dutyLeavesGranted"-$2 and x.p=e."lecturesAttended"-$3`,
    [e1.enrollmentId, t0.dutyLeavesGranted, t0.lecturesAttended],
  );
  ok("records equal totals", chk.length === 1);
  r = await call("POST", "/leaves/request", T.m, {
    leaveType: "EXEMPTION",
    reason: "Ill",
    studentIds: [s1.userId],
    dateFrom: day(0),
  });
  await call("PUT", `/leaves/${r.j.requestIds[0]}/status`, T.h, { status: "approved" });
  ok("exemption applied", (await tot()).exemptedLectures === t0.exemptedLectures + 1);
  // 4 notifications
  const N = async (k) => (await call("GET", "/notifications", T[k])).d;
  ok(
    "student told of leave",
    (await N("s")).items.some((i) => i.title === "Leave approved"),
  );
  ok(
    "HOD told of request",
    (await N("h")).items.some((i) => i.title === "Leave request waiting"),
  );
  ok(
    "requester told of result",
    (await N("m")).items.some((i) => i.title === "Leave request approved"),
  );
  await q(`delete from "CIEAssessment" where "enrollmentId"=$1`, [e1.enrollmentId]);
  await q(`update "CourseEnrollment" set "cieMarks"=null where id=$1`, [e1.enrollmentId]);
  const mk = (m, c = 1) =>
    call("POST", "/marks/save", T.t, { cieNumber: c, entries: [{ enrollmentId: e1.enrollmentId, marks: m }] });
  const cnt = async (k, t) => (await N(k)).items.filter((i) => i.title.includes(t)).length;
  await mk(39);
  await mk(39);
  ok("one marks notice, repeat save silent", (await cnt("s", "CIE 1 marks")) === 1);
  let sub = (await call("GET", "/students/me/dashboard", T.s)).d.subjects;
  const code = (
    await q(`select "courseCode" c from "Course" k join "CourseOffering" o on o."courseId"=k.id where o.id=$1`, [off.id])
  )[0].c;
  ok("39/50 shows 78", sub.find((x) => x.code === code).cieMarks === 78, sub);
  await mk(10);
  ok("mentor warned on drop", (await cnt("m", "CIE marks below")) === 1);
  await mk(null);
  sub = (await call("GET", "/students/me/dashboard", T.s)).d.subjects;
  ok("cleared mark = not entered", sub.find((x) => x.code === code).cieMarks === null);
  await call("PUT", "/faculty/me/profile", T.m, { notificationPrefs: { attendance: true, marks: false } });
  await mk(45);
  await mk(5);
  ok("switched-off topic is silent", (await cnt("m", "CIE marks below")) === 1);
  await q(`update "CourseOffering" set "lecturesConducted"=19 where id=$1`, [off.id]);
  await q(`update "CourseEnrollment" set "lecturesAttended"=15,"dutyLeavesGranted"=0,"exemptedLectures"=0 where id=$1`, [
    e1.enrollmentId,
  ]);
  await mark(day(6), "ABSENT");
  ok("75% exactly: no warning", (await cnt("s", "Attendance below")) === 0);
  await mark(day(7), "ABSENT");
  await mark(day(8), "ABSENT");
  ok("warned once on crossing", (await cnt("s", "Attendance below")) === 1 && (await cnt("m", "Mentee attendance")) === 1);
  let ns = await N("s");
  ok("read other's notice 404", (await call("PUT", `/notifications/${ns.items[0].id}/read`, T.s2)).s === 404);
  await call("PUT", `/notifications/${ns.items[0].id}/read`, T.s);
  ok("one read", (await N("s")).unread === ns.unread - 1);
  await call("PUT", "/notifications/read", T.s);
  ok("all read", (await N("s")).unread === 0);
  // 5 search
  const S = async (k, t) => (await call("GET", "/search?q=" + encodeURIComponent(t), T[k])).d;
  ok("student cannot find students", !(await S("s", ST[1].name.split(" ")[0])).some((x) => x.category === "student"));
  ok("mentor finds mentee by PRN", (await S("m", s1.prn))[0]?.id === s1.userId);
  ok("unrelated teacher finds nothing", (await S("x", s1.prn)).length === 0);
  ok("admin finds", (await S("a", s1.prn)).length === 1 && (await S("a", "Computer")).length > 0);
  ok("other HOD scoped", (await S("eh", s1.prn)).length === 0);
  ok("wildcards are text", (await S("a", "%%")).length === 0);
  ok("student finds course", (await S("s", code))[0]?.category === "course");
  // 6 chat
  const send = (k, to, c = "hello") => call("POST", "/chat/send", T[k], { receiverId: to, content: c });
  ok("student to mentor", (await send("s", ment.id)).s === 201);
  ok("second message", (await send("s", ment.id, "again")).s === 201);
  ok("one notice per conversation", (await cnt("m", "New message")) === 1);
  ok("student to student refused", (await send("s", ST[1].userId)).s === 403);
  ok("student to unrelated teacher refused", (await send("s", X.id)).s === 403);
  ok("unrelated teacher refused", (await send("x", s1.userId)).s === 403);
  ok("object id refused", (await call("POST", "/chat/send", T.s, { receiverId: { $ne: 1 }, content: "x" })).s >= 400);
  ok("long refused", (await send("s", ment.id, "x".repeat(2001))).s === 400);
  r = await call("GET", "/chat/conversations", T.m);
  ok("mentor sees unread", r.d.find((x) => x.partnerId === s1.userId)?.unreadCount === 2, r);
  await call("PUT", "/chat/read/" + s1.userId, T.m);
  ok("notice closed when read", (await N("m")).items.find((i) => i.title === "New message").readAt);
  r = await call("GET", "/chat/contacts", T.s);
  ok("contacts", r.d[0].about === "Your mentor" && r.d.length > 1, r.d);
  // 7 follow-up
  r = await call("POST", P + "/follow-ups", T.m, { action: "PHONE_CALL", notes: "Spoke to parents", reviewDate: day(0) });
  ok("follow-up added", r.s === 201, r);
  const fid = r.d.id;
  ok("bad action", (await call("POST", P + "/follow-ups", T.m, { action: "X", notes: "x" })).s === 400);
  await N("m");
  ok("due reminder once", (await cnt("m", "Follow-up review due")) === 1);
  ok("mine open", (await call("GET", "/faculty/me/follow-ups", T.m)).d.open.length === 1);
  r = await call("GET", P + "/follow-ups", T.m);
  ok("before figures kept", r.d.items[0].before && r.d.items[0].suggestedOutcome === "NO_CHANGE", r.d);
  ok("unrelated cannot review", (await call("PUT", `/faculty/follow-ups/${fid}/review`, T.x, { outcome: "IMPROVED" })).s === 403);
  ok("bad outcome", (await call("PUT", `/faculty/follow-ups/${fid}/review`, T.m, { outcome: "PENDING" })).s === 400);
  ok(
    "reviewed",
    (await call("PUT", `/faculty/follow-ups/${fid}/review`, T.m, { outcome: "IMPROVED", notes: "Attends now" })).s === 200,
  );
  ok("not twice", (await call("PUT", `/faculty/follow-ups/${fid}/review`, T.m, { outcome: "WORSE" })).s === 409);
  // 8 reports + leadership
  const ld = (await call("GET", "/admin/leadership", T.a)).d;
  const cells = ld.departments.flatMap((d) => Object.values(d.semesters));
  ok(
    "heatmap adds up",
    cells.reduce((a, c) => a + c.total, 0) === ld.totals.totalStudents &&
      cells.reduce((a, c) => a + c.critical, 0) === ld.totals.totalCritical &&
      cells.reduce((a, c) => a + c.atRisk, 0) === ld.totals.totalCritical + ld.totals.totalWarning,
    ld.totals,
  );
  ok(
    "weekly attendance",
    ld.attendanceByWeek.length > 0 && ld.attendanceByWeek.every((w) => w.CE > 90 && w.CE <= 100),
    ld.attendanceByWeek,
  );
  ok("follow-up totals", ld.followUps.IMPROVED === 1);
  for (const [t, exp] of [
    ["SUMMARY", null],
    ["DEFAULTERS", ld.totals.totalCritical + ld.totals.totalWarning],
    ["FOLLOW_UPS", 1],
  ]) {
    r = await call("POST", "/admin/reports/generate", T.a, { type: t });
    ok("report " + t, r.s === 201 && (exp === null || r.d.rows === exp), r.d || r.j);
    const f = await call("GET", `/admin/reports/${r.d.id}/download`, T.a);
    ok(
      "download " + t,
      f.s === 200 && f.txt.split("\n").length === r.d.rows + 1 && !f.txt.includes("Spoke"),
      f.txt.slice(0, 200),
    );
  }
  ok("unknown type", (await call("POST", "/admin/reports/generate", T.a, { type: "constructor" })).s === 400);
  ok("list", (await call("GET", "/admin/reports", T.a)).d.length === 3);
  ok("faculty cannot", (await call("GET", "/admin/reports", T.m)).s === 403);
  // 9 correcting a saved lecture
  const last = (await call("GET", A + "/history", T.t)).d[0];
  ok("history says it can be corrected", last.editable === true, last);
  const LP = `${A}/lectures/${last.id}`;
  r = await call("GET", LP, T.t);
  const e2 = r.d.students.find((x) => x.enrollmentId !== e1.enrollmentId && x.status === "PRESENT");
  ok("lecture opens with every student", r.d.students.length === en.length && r.d.editable, r.d.students.length);
  const row = async (id) => (await q(`select "lecturesAttended" a,"dutyLeavesGranted" d from "CourseEnrollment" where id=$1`, [id]))[0];
  const fix = (t, status, id = e2.enrollmentId) => call("PUT", LP, t, { entries: [{ enrollmentId: id, status }] });
  const c0 = await row(e2.enrollmentId);
  ok("present to absent", (r = await fix(T.t, "ABSENT")).s === 200 && r.j.count === 1, r);
  ok("total goes down", (await row(e2.enrollmentId)).a === c0.a - 1);
  ok("same status changes nothing", (await fix(T.t, "ABSENT")).j.count === 0 && (await row(e2.enrollmentId)).a === c0.a - 1);
  const both = await Promise.all([fix(T.t, "DL"), fix(T.t, "DL")]);
  ok("double click counts once", both.reduce((a, x) => a + x.j.count, 0) === 1 && (await row(e2.enrollmentId)).d === c0.d + 1);
  ok("other teacher cannot correct", (await fix(T.x, "PRESENT")).s === 403);
  ok("other department's HOD cannot", (await fix(T.eh, "PRESENT")).s === 403);
  ok("student of another class refused", (await fix(T.t, "PRESENT", "nope")).s === 400);
  await q(`update "Lecture" set "createdAt"=now()-interval '8 days' where id=$1`, [last.id]);
  ok("teacher cannot correct after a week", (await fix(T.t, "PRESENT")).s === 403);
  ok("HOD sees the class", (await call("GET", "/attendance/department", T.h)).d.some((x) => x.id === off.id));
  ok("HOD can correct after a week", (r = await fix(T.h, "PRESENT")).s === 200 && r.j.count === 1, r);
  const c1 = await row(e2.enrollmentId);
  ok("totals are back", c1.a === c0.a && c1.d === c0.d, [c0, c1]);
  r = (await call("GET", "/admin/audit-log?action=LECTURE_CORRECTED", T.a)).d;
  ok(
    "history shows from and to",
    r.total === 3 && r.logs[0].details.changes[0].from === "DL" && r.logs[0].details.changes[0].to === "PRESENT",
    r.logs[0],
  );
  // 9b marks from a file
  const sheet = await call("GET", `/marks/${off.id}/sheet`, T.t);
  const sheetRows = sheet.txt.replace(/^\ufeff/, "").split("\n");
  ok("class list to fill in", sheetRows[0] === "PRN,Name,CIE 1,CIE 2,CIE 3" && sheetRows.length === en.length + 1, sheetRows[0]);
  const prns = sheetRows.slice(1).map((x) => x.split(",")[0].replace(/"/g, "").toLowerCase()).filter((p) => p !== s1.prn.toLowerCase());
  const imp = (csv, checkOnly, t = T.t) => call("POST", `/marks/${off.id}/import`, t, { csv, checkOnly });
  const cie = async () => (await q(`select a."cieNumber" n,a."marksObtained" m,s."prnNumber" p from "CIEAssessment" a join "CourseEnrollment" e on e.id=a."enrollmentId" join "StudentProfile" s on s.id=e."studentId" where e."offeringId"=$1`, [off.id])).map((x) => `${x.p.toLowerCase()}/${x.n}=${x.m}`).sort().join();
  const m0 = await cie();
  ok("unchanged file has nothing new", (r = await imp(sheet.txt, true)).d?.marks === 0 && r.d.errors.length === 0 && r.d.missing === 0, r.d || r.j);
  r = await imp(`PRN;CIE 2;CIE 3\n${prns[0]};51;10\nXX1;10;10\n${prns[1]};abc;\n${prns[1]};20;\n;5;`, true);
  ok("errors listed by row", r.d?.errors.map((x) => x.row).join() === "2,3,4,5,6", r.d || r.j);
  ok("file with errors saves nothing", (await imp(`PRN,CIE 2\n${prns[0]},20\nXX1,10`, false)).s === 400 && (await cie()) === m0);
  ok("file without PRN refused", (await imp("Name,CIE 1\nA,10", true)).s === 400);
  ok("other teacher cannot import", (await imp(sheet.txt, true, T.x)).s === 403 && (await call("GET", `/marks/${off.id}/sheet`, T.x)).s === 403);
  const file = `PRN,Name,CIE 2,CIE 3\r\n${prns[0]},"A, B",41.5,AB\r\n${prns[1]},,30,\r\n\r\n`;
  r = await imp(file, true);
  ok("check saves nothing", r.d?.marks === 3 && r.d.students === 2 && (await cie()) === m0, r.d || r.j);
  ok("import saved", (r = await imp(file, false)).s === 200, r);
  const m1 = await cie();
  ok("marks, absent and empty cells", m1.includes(`${prns[0]}/2=41.5`) && m1.includes(`${prns[0]}/3=0`) && m1.includes(`${prns[1]}/2=30`) && !m1.includes(`${prns[1]}/3=`), m1);
  ok("totals follow the import", (await q(`select 1 from "CourseEnrollment" e where e."offeringId"=$1 and exists(select 1 from "CIEAssessment" a where a."enrollmentId"=e.id) and e."cieMarks" is distinct from (select sum("marksObtained") from "CIEAssessment" a where a."enrollmentId"=e.id)`, [off.id])).length === 0);
  // 9c charts for the mentor, and PDF reports
  r = await call("GET", P + "/trends", T.m);
  ok("mentor sees the charts' figures", r.s === 200 && r.d.attendance.length > 0 && r.d.marks.length === 3 && r.d.courses.length > 0, r.d || r.j);
  const wk = (await q(`select count(*)::int c from "LectureAttendance" a join "CourseEnrollment" e on e.id=a."enrollmentId" join "StudentProfile" s on s.id=e."studentId" where s."userId"=$1 and a.status in ('PRESENT','ABSENT')`, [s1.userId]))[0].c;
  ok("weeks add up to the lectures", r.d.attendance.reduce((a, w) => a + w.lectures, 0) === wk, [r.d.attendance, wk]);
  ok("charts are for the mentor only", (await call("GET", P + "/trends", T.h)).s === 403 && (await call("GET", P + "/trends", T.a)).s === 403);
  const pdf = async (p, t) => ((r = await call("GET", p, t)), r.s === 200 && r.txt.startsWith("%PDF") && r.txt.trimEnd().endsWith("%%EOF"));
  ok("progress report", await pdf(P + "/report", T.m), r.j);
  ok("progress report needs access", (await call("GET", P + "/report", T.x)).s === 403 && (await call("GET", P + "/report", T.s)).s === 403);
  ok("lists of mentees and courses", (await pdf("/faculty/export/students?list=mentees", T.m)) && (await pdf("/faculty/export/students?list=courses", T.t)), r.j);
  ok("department list for the HOD only", (await pdf("/faculty/export/students?list=department", T.h)) && (await call("GET", "/faculty/export/students?list=department", T.x)).s === 403);
  for (const type of ["SUMMARY", "DEFAULTERS", "FOLLOW_UPS"]) {
    const id = (await call("POST", "/admin/reports/generate", T.a, { type })).d.id;
    ok("saved report as PDF " + type, await pdf(`/admin/reports/${id}/download?format=pdf`, T.a), r.j);
  }
  // 10 saved semester records, pages of users and the rules inside the database
  const outdated = async () => {
    const all = () => q(`select "studentId","academicYear",semester,"isCurrent",attendance,marks from "SemesterRecord" order by 1,2,3`);
    const saved = JSON.stringify(await all());
    await q(`select refresh_semester_records(array(select id from "StudentProfile"))`);
    return saved !== JSON.stringify(await all());
  };
  ok("records were kept up to date by every save", !(await outdated()));
  const taught = (await call("GET", "/faculty/me/dashboard", T.t)).d.students;
  const sample = [...taught.filter((s) => s.status !== "safe").slice(0, 15), ...taught.slice(0, 15)];
  const profiles = await Promise.all(sample.map((s) => call("GET", "/faculty/students/" + s.id, T.t)));
  ok(
    "saved figures equal the risk rule",
    sample.length > 15 &&
      sample.every((s, i) => ["attendance", "internalMarks", "status"].every((k) => s[k] === profiles[i].d[k])),
    sample.length,
  );
  const pages = await Promise.all([1, 2].map((p) => call("GET", "/admin/users?page=" + p, T.a)));
  ok("users come in pages", pages.every((p) => p.d.length === 50 && p.j.total > 100), pages[0].j.total);
  ok("pages do not overlap", new Set(pages.flatMap((p) => p.d.map((u) => u.id))).size === 100);
  ok("bad page", (await call("GET", "/admin/users?page=0", T.a)).s === 400);
  const refused = (sql) => q(sql).then(() => false, (e) => e.code === "23514");
  ok("database refuses 60 of 50 marks", await refused(`update "CIEAssessment" set "marksObtained"=60`));
  ok("database refuses negative marks", await refused(`update "CourseEnrollment" set "cieMarks"=-1`));
  // 11 department limits, batches, deactivated accounts and history
  const dep = Object.fromEntries((await q(`select code,id from "Department"`)).map((d) => [d.code, d.id]));
  const addUser = async (email, role, code) =>
    (await call("POST", "/admin/users", T.a, { name: "Test " + email, email, password: PW, role, departmentId: dep[code] })).d.id;
  const daId = await addUser("ce.admin@x.y", "ADMIN", "CE");
  const D = (await login("ce.admin@x.y", "admin")).j.token;
  const HB = (b) => call("PUT", "/admin/batches/assign-mentor", T.h, b);
  const itStudent = (await q(`select "userId" u from "StudentProfile" where "coreBranchCode"='IT' and "currentSemester"=4 limit 1`))[0];
  for (const [name, m, p, b] of [
    ["batches", "GET", "/admin/batches/IT"],
    ["divisions", "GET", "/admin/divisions/IT"],
    ["edit divisions", "PUT", `/admin/departments/${dep.IT}/divisions`, { divisions: ["SE-9"] }],
    ["auto-create", "POST", "/admin/batches/auto-create", { departmentCode: "IT", semester: 4, division: "SE-9" }],
    ["coordinator", "PUT", "/admin/assignments/cc", { facultyUserId: X.id, departmentId: dep.IT, semester: 4, division: "SE-9" }],
    ["rename department", "PUT", `/admin/departments/${dep.IT}`, { name: "x" }],
    ["create department", "POST", "/admin/departments", { name: "x", code: "XX" }],
    ["limits", "PUT", "/admin/thresholds", { marks_threshold: 50 }],
    ["limits by the other route", "PUT", "/config", { marks_threshold: "50" }],
    ["delete user", "DELETE", "/admin/users/" + ST[1].userId],
    ["clean history", "POST", "/admin/audit-log/cleanup", { before: "2020-01-01", count: 0 }],
    ["history", "GET", "/admin/audit-log"],
    ["reports", "GET", "/admin/reports"],
    ["leave", "GET", "/leaves"],
    ["own coordinator", "PUT", "/admin/assignments/cc", { facultyUserId: X.id, departmentId: dep.CE, semester: 4, division: "SE-1" }],
    ["new admin", "POST", "/admin/users", { name: "x", email: "x1@x.y", password: PW, role: "ADMIN", departmentId: dep.CE }],
    ["change an admin", "PUT", "/admin/users/" + (await q(`select id from "User" where email='ce.admin@spa-ews.edu.in'`))[0].id, { name: "x" }],
    ["follow-ups", "GET", P + "/follow-ups"],
    ["hide department", "PUT", `/admin/departments/${dep.CE}/status`, { active: false }],
    ["change HOD", "PUT", `/admin/departments/${dep.CE}/hod`, { facultyUserId: X.id }],
    ...(itStudent ? [["mentor", "PUT", "/admin/assignments/mentor", { studentUserId: itStudent.u, mentorUserId: X.id }]] : []),
  ])
    ok("department admin refused: " + name, (r = await call(m, p, D, b)).s === 403, r);
  const BC = { departmentCode: "CE", semester: 4, division: s1.division };
  r = await call("POST", "/admin/batches/auto-create", D, { ...BC, batchSize: 15 });
  ok("batches created", r.s === 201 && r.d.batchCount >= 2, r.d || r.j);
  const list = async () => (await call("GET", `/admin/batches/CE?semester=4&division=${s1.division}`, D)).d;
  let bt = await list();
  ok("everyone in one batch", bt.withoutBatch.length === 0 && bt.batches.every((b) => b.studentCount > 0), bt.withoutBatch.length);
  ok("the HOD chooses mentors", (await call("PUT", "/admin/batches/assign-mentor", D, { batchId: bt.batches[0].id, mentorUserId: X.id })).s === 403);
  ok("not from another department", (await HB({ batchId: bt.batches[0].id, mentorUserId: EH.id })).s === 400);
  r = await HB({ batchId: bt.batches[0].id, mentorUserId: X.id });
  ok("batch mentor reaches the students", r.s === 200 && r.d.studentsUpdated === bt.batches[0].studentCount, r.d || r.j);
  const moved = bt.batches[1].students[0];
  r = await call("PUT", "/admin/batches/assign-student", D, { batchId: bt.batches[0].id, studentUserId: moved.id });
  ok("student moved", r.s === 200 && (await list()).batches[0].students.some((x) => x.id === moved.id), r.d || r.j);
  await call("POST", "/admin/batches/auto-create", D, { ...BC, batchSize: 100 });
  bt = await list();
  ok("larger batches leave no empty ones", bt.batches.length === 1 && bt.withoutBatch.length === 0, bt.batches.length);
  ok("bad batch size", (await call("POST", "/admin/batches/auto-create", D, { ...BC, batchSize: 0 })).s === 400);
  // 11b what an HOD may do
  for (const [name, m, p, b] of [
    ["add user", "POST", "/admin/users", { name: "x", email: "x2@x.y", password: PW, role: "FACULTY", departmentId: dep.CE }],
    ["batches", "POST", "/admin/batches/auto-create", { ...BC, batchSize: 20 }],
    ["limits", "PUT", "/admin/thresholds", { marks_threshold: 50 }],
    ["history", "GET", "/admin/audit-log"],
    ["IT mentors", "POST", "/admin/batches/share-mentors", { departmentCode: "IT", semester: 4 }],
  ])
    ok("HOD refused: " + name, (r = await call(m, p, T.h, b)).s === 403, r);
  const hd = (await call("GET", "/admin/dashboard", T.h)).d;
  const all = (await call("GET", "/admin/dashboard", T.a)).d;
  ok("HOD sees the own department's numbers", hd.totalDepartments === 1 && hd.totalStudents > 0 && hd.totalStudents < all.totalStudents, hd);
  const hl = (await call("GET", "/admin/leadership", T.h)).d;
  ok("HOD overview", hl.departments.length === 1 && hl.departments[0].code === "CE", hl);
  ok("HOD lists only the department", (await call("GET", "/admin/users", T.h)).d.every((u) => u.departmentId === dep.CE));
  ok("teacher has no admin pages", (await call("GET", "/admin/dashboard", T.m)).s === 403);
  // First-year students get first-year teachers as mentors
  await q(`update "StudentProfile" s set "mentorId"=$1 from "User" u where u.id=s."userId" and u."departmentId"=$2`, [X.fid, dep.FY]);
  r = await call("POST", "/admin/batches/share-mentors", T.a, { departmentCode: "FY", semester: 2 });
  ok("mentors shared out", r.s === 200 && r.j.assigned === r.j.batches && r.j.batches > 0, r);
  const fy = await q(`select mu."departmentId" d, f."adminRole" r, count(*)::int c from "StudentProfile" s join "User" u on u.id=s."userId" left join "FacultyProfile" f on f.id=s."mentorId" left join "User" mu on mu.id=f."userId" where u."departmentId"=$1 group by f.id,1,2`, [dep.FY]);
  ok("every first-year mentor is a first-year teacher", fy.every((x) => x.d === dep.FY && x.r === "NONE" && x.c <= 20), fy);
  ok("again changes nothing", (await call("POST", "/admin/batches/share-mentors", T.a, { departmentCode: "FY", semester: 2 })).j.assigned === 0);
  // Hiding a department
  const itAdmin = (await login("it.admin@spa-ews.edu.in", "admin")).j.token;
  const itTeacher = (await q(`select u.email,u.name from "User" u where u.role='FACULTY' and u."departmentId"=$1 limit 1`, [dep.IT]))[0];
  const hide = (code, active) => call("PUT", `/admin/departments/${dep[code]}/status`, T.a, { active });
  ok("IT is in use", !!itAdmin && (await S("a", itTeacher.name)).length === 1);
  ok("hidden", (r = await hide("IT", false)).s === 200, r);
  const h1 = (await call("GET", "/admin/dashboard", T.a)).d;
  ok("left out of the numbers", h1.totalDepartments === all.totalDepartments - 1 && h1.totalFaculty < all.totalFaculty, h1);
  ok("its people are signed out", (await call("GET", "/auth/me", itAdmin)).s === 401 && (await login(itTeacher.email, "faculty")).s === 403);
  ok("gone from search and lists", (await S("a", itTeacher.name)).length === 0 && !(await call("GET", "/admin/departments", T.a)).d.some((d) => d.code === "IT") && !(await call("GET", "/admin/leadership", T.a)).d.departments.some((d) => d.code === "IT"));
  ok("still listed for the super admin", (await call("GET", "/admin/departments?hidden=true", T.a)).d.some((d) => d.code === "IT" && !d.active && d.facultyCount > 0));
  ok("super admin is never locked out", (await hide("CE", false)).s === 200 && (await call("GET", "/auth/me", T.a)).s === 200 && (await login("system.admin@spa-ews.edu.in", "admin")).s === 200);
  await hide("CE", true);
  ok("shown again", (await hide("IT", true)).s === 200 && (await login(itTeacher.email, "faculty")).s === 200);
  // A department has one HOD
  const [fyT, oldHod] = [
    (await q(`select u.id,u.email from "User" u join "FacultyProfile" f on f."userId"=u.id where u."departmentId"=$1 and f."adminRole"='NONE' order by u.email limit 1`, [dep.FY]))[0],
    (await q(`select u.id,u.email from "User" u join "FacultyProfile" f on f."userId"=u.id where u."departmentId"=$1 and f."adminRole"<>'NONE'`, [dep.FY]))[0],
  ];
  const old = (await login(oldHod.email, "faculty")).j.token;
  ok("HOD opens the department", (await call("GET", "/admin/dashboard", old)).s === 200);
  ok("HOD from another department refused", (await call("PUT", `/admin/departments/${dep.FY}/hod`, T.a, { facultyUserId: X.id })).s === 400);
  ok("HOD changed", (await call("PUT", `/admin/departments/${dep.FY}/hod`, T.a, { facultyUserId: fyT.id })).s === 200);
  ok("counts at once", (await call("GET", "/admin/dashboard", old)).s === 403 && (await login(fyT.email, "faculty")).j.user.access.staffRole === "HOD");
  await call("PUT", `/admin/departments/${dep.FY}/hod`, T.a, { facultyUserId: oldHod.id });
  r = (await call("GET", "/auth/me", T.m)).j.user.access;
  ok("own duties", r.staffRole === "TEACHER" && r.isMentor === true, r);

  const count = async () => (await call("GET", "/admin/dashboard", T.a)).d;
  const d0 = await count();
  const off2 = (active) => call("PUT", `/admin/users/${ST[1].userId}/status`, D, { active });
  ok("signed in before", (await call("GET", "/auth/me", T.s2)).s === 200);
  ok("deactivated", (r = await off2(false)).s === 200, r);
  ok("signed out at once", (await call("GET", "/auth/me", T.s2)).s === 401);
  r = await login(ST[1].email, "student");
  ok("cannot sign in", r.s === 403 && /deactivated/.test(r.j.message), r);
  const d1 = await count();
  const sum = (d) => Object.values(d.riskDistribution).reduce((a, b) => a + b, 0);
  ok("left out of the numbers", d1.totalStudents === d0.totalStudents - 1 && sum(d1) === sum(d0) - 1, d1);
  ok("not in the attendance list", !(await call("GET", A + "/students", T.t)).d.students.some((x) => x.studentId === ST[1].userId));
  ok("records kept", (await q(`select count(*)::int c from "CourseEnrollment" where "studentId"=$1`, [ST[1].id]))[0].c > 0);
  ok("reactivated", (await off2(true)).s === 200 && (await login(ST[1].email, "student")).s === 200);
  ok("not yourself", (await call("PUT", `/admin/users/${daId}/status`, D, { active: false })).s === 400);
  ok("wrong passwords are stored as a hash", (await q(`select key from "LoginFailure"`)).every((x) => /^[0-9a-f]{64}$/.test(x.key)));

  await q(`delete from "AuditLog" where action='BATCHES_AUTO_CREATED' and details like '%"FY"%'`); // not made by the deleted admin
  ok("history of a deleted admin stays", (await call("DELETE", "/admin/users/" + daId, T.a)).s === 200);
  r = (await call("GET", "/admin/audit-log?action=BATCHES_AUTO_CREATED", T.a)).d;
  ok("shown without the account", r.total === 2 && r.logs.every((l) => l.user === null), r);
  ok("deleted account is signed out", (await call("GET", "/auth/me", D)).s === 401);
  const age = (d) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
  await q(`update "AuditLog" set "createdAt"=now()-interval '3 years' where action='BATCHES_AUTO_CREATED'`);
  ok("recent history is protected", (await call("GET", "/admin/audit-log/export?before=" + age(30), T.a)).s === 400);
  r = await call("GET", "/admin/audit-log/export?before=" + age(730), T.a);
  ok("copy of old history", r.d.count === 2 && r.d.csv.split("\n").length === 3 && r.d.csv.includes("Deleted user"), r.d);
  const clean = (n) => call("POST", "/admin/audit-log/cleanup", T.a, { before: age(730), count: n });
  ok("wrong count deletes nothing", (await clean(1)).s === 409 && (await clean(2)).s === 200);
  ok("cleanup is recorded", (await call("GET", "/admin/audit-log?action=HISTORY_CLEANED", T.a)).d.total === 1);
  // 12 deletes with the new records
  ok("delete student with all records", (r = await call("DELETE", "/admin/users/" + s1.userId, T.a)).s === 200, r);
  ok(
    "nothing left",
    (
      await q(
        `select (select count(*) from "Notification" where "userId"=$1)::int+(select count(*) from "FollowUp" where "studentId"=$2)::int+(select count(*) from "LectureAttendance" where "enrollmentId"=$3)::int c`,
        [s1.userId, s1.id, e1.enrollmentId],
      )
    )[0].c === 0,
  );
  const cid = (await q(`select "courseId" c from "CourseOffering" where id=$1`, [off.id]))[0].c;
  ok("delete course with lectures", (r = await call("DELETE", "/admin/courses/" + cid, T.a)).s === 200, r);
  console.log(`${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
