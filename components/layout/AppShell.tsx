"use client";

import { ReactNode } from "react";
import Sidebar from "./Sidebar";
import AppHeader from "./AppHeader";

export default function AppShell({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-off-white">
        <main className="min-h-0 flex-1 overflow-y-auto">
          <AppHeader />
          {children}
        </main>
      </div>
    </div>
  );
}
