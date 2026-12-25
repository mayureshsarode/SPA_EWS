import { RouterProvider } from "react-router";
import { Toaster } from "sonner";
import { router } from "./routes";
import { ThemeProvider, useTheme } from "./components/theme-provider";
import { AuthProvider } from "./contexts/auth-context";

const Messages = () => <Toaster richColors position="top-center" theme={useTheme().theme} />;

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <RouterProvider router={router} />
        <Messages />
      </AuthProvider>
    </ThemeProvider>
  );
}
