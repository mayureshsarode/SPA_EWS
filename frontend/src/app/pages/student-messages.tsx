import { ChatWindow } from "../components/chat-window";
import { StudentLayout } from "../components/student-layout";

export function StudentMessages() {
  return (
    <StudentLayout activeItem="Mentor Chat">
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">Mentor Chat</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Write to your mentor or to a teacher of your courses</p>
        </div>
        <ChatWindow emptyText="No mentor or teachers have been assigned to you yet" />
      </div>
    </StudentLayout>
  );
}
