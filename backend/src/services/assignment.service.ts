import prisma from "../config/prisma";
import { getDepartmentScope } from "./access.service";
import { assertInScope, managedDepartment, teacherOf } from "./admin-access";

export async function assignMentor(studentUserId: string, mentorUserId: string, adminUserId: string) {
  const studentProfile = await prisma.studentProfile.findUnique({
    where: { userId: studentUserId },
    include: { user: { select: { departmentId: true, name: true } } },
  });
  if (!studentProfile) throw Object.assign(new Error("Student not found"), { statusCode: 404 });
  assertInScope(await getDepartmentScope(adminUserId), studentProfile.user.departmentId);
  const mentorProfile = await teacherOf(studentProfile.user.departmentId, mentorUserId);

  await prisma.studentProfile.update({
    where: { userId: studentUserId },
    data: { mentorId: mentorProfile.id },
  });

  await prisma.auditLog.create({
    data: {
      action: "MENTOR_ASSIGNED",
      entityType: "StudentProfile",
      entityId: studentProfile.id,
      userId: adminUserId,
      details: JSON.stringify({ student: studentProfile.user.name, mentor: mentorProfile.user.name }),
    },
  });

  return { message: "Mentor assigned successfully" };
}

export async function assignClassCoordinator(facultyUserId: string, departmentId: string, semester: number, division: string, adminUserId: string) {
  const dept = await managedDepartment({ id: departmentId }, adminUserId);
  const facultyProfile = await teacherOf(dept.id, facultyUserId);

  // Upsert coordinator record
  await prisma.divisionCoordinator.upsert({
    where: {
      departmentCode_semester_division: {
        departmentCode: dept.code,
        semester,
        division,
      },
    },
    update: { facultyId: facultyProfile.id },
    create: { facultyId: facultyProfile.id, departmentCode: dept.code, semester, division },
  });

  await prisma.auditLog.create({
    data: {
      action: "CC_ASSIGNED",
      entityType: "DivisionCoordinator",
      entityId: facultyProfile.id,
      userId: adminUserId,
      details: JSON.stringify({ teacher: facultyProfile.user.name, department: dept.code, semester, division }),
    },
  });

  return { message: "Class Coordinator assigned successfully" };
}
