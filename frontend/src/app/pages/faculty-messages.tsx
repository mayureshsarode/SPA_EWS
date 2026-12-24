import { ChatWindow } from "../components/chat-window";
import { FacultyLayout } from "../components/faculty-layout";

export function FacultyMessages() {
  return (
    <FacultyLayout activeItem="Messages">
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">Messages</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Write to your mentees. To reach another student, use the message icon on the Students page.</p>
        </div>
        <ChatWindow emptyText="No mentees are assigned to you yet" />
      </div>
    </FacultyLayout>
  );
}
