import { Route, Routes } from "react-router-dom";
import { UpdateNotice } from "@/src/UpdateNotice";

import DashboardPage from "@/app/dashboard/page";
import { AppShell } from "@/app/layout";
import LoginPage from "@/app/login/page";
import HomePage from "@/app/page";
import RecordingDetailPage from "@/app/recordings/[id]/page";
import NewRecordingPage from "@/app/recordings/new/page";
import SettingsPage from "@/app/settings/page";

export default function App() {
  return (
    <AppShell>
      <UpdateNotice />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/recordings/new" element={<NewRecordingPage />} />
        <Route path="/recordings/:id" element={<RecordingDetailPage />} />
      </Routes>
    </AppShell>
  );
}
