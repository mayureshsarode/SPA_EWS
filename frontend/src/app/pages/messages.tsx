import { ChatWindow } from "../components/chat-window";
import { Page } from "../components/kit";
import { useAuth } from "../contexts/auth-context";
import { accessOf, isStudent } from "../lib/access";

export function MessagesPage() {
  const student = isStudent(accessOf(useAuth().user));
  return (
    <Page title="Messages" hint={student ? "Write to your mentor or to a teacher of your courses" : "Write to your mentees and students"}>
      <ChatWindow emptyText={student ? "No mentor or teachers have been assigned to you yet" : "No mentees are assigned to you yet"} />
    </Page>
  );
}
