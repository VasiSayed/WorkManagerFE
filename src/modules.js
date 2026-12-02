import { useEffect, useState } from "react";
import { api, getStoredUser, saveAuth } from "./api/client";

// App modules and their pages. The left rail lists modules; the sub-bar shows the pages of the selected one.
export const MODULES = [
  {
    key: "work",
    label: "Work",
    icon: "tasks",
    color: "#2980B9",
    description: "Dashboard, tasks, timesheet, meetings, notes, documents and emails.",
    items: [
      { path: "/dashboard", icon: "home", label: "Dashboard" },
      { path: "/tasks", icon: "tasks", label: "Tasks" },
      { path: "/timesheet", icon: "clock", label: "Timesheet", end: true },
      { path: "/timesheet/add", icon: "plus", label: "Add time" },
      { path: "/timesheet/paste", icon: "clipboard", label: "Paste & PDF" },
      { path: "/meetings", icon: "calendar", label: "Meetings / MOM" },
      { path: "/notes", icon: "note", label: "Notes" },
      { path: "/documents", icon: "files", label: "DMS / Documents" },
      { path: "/emails", icon: "mail", label: "Emails" },
      { path: "/reports", icon: "chart", label: "Reports" },
    ],
  },
  {
    key: "hr",
    label: "HR",
    icon: "idCard",
    color: "#7C3AED",
    description: "Employees, leave, salary, designations, jobs and projects.",
    items: [
      { path: "/management/employees", icon: "users", label: "Employees / Members" },
      { path: "/leave", icon: "leave", label: "Leave / Holiday" },
      { path: "/salary", icon: "wallet", label: "Salary / Payments" },
      { path: "/management/salary-changes", icon: "trend", label: "Salary Changes" },
      { path: "/management/designations", icon: "idCard", label: "Designations" },
      { path: "/management/jobs", icon: "building", label: "Jobs" },
      { path: "/management/projects", icon: "folder", label: "Projects" },
      { path: "/management/sources", icon: "briefcase", label: "Freelancing Sources" },
    ],
  },
  {
    key: "expense",
    label: "Expense",
    icon: "wallet",
    color: "#2D7D5A",
    description: "Money given and received, with categories and receipts.",
    items: [
      { path: "/expenses", icon: "wallet", label: "Ledger", end: true },
      { path: "/expenses/categories", icon: "folder", label: "Categories" },
      { path: "/expenses/contacts", icon: "users", label: "Contacts" },
      { path: "/expenses/tags", icon: "tag", label: "Tags" },
    ],
  },
  {
    key: "rental",
    label: "Rental",
    icon: "building",
    color: "#C9A84C",
    description: "Properties, tenants, rent collection, electricity and property expenses.",
    items: [
      { path: "/rental", icon: "home", label: "Overview", end: true },
      { path: "/rental/collection", icon: "wallet", label: "Collect Rent" },
      { path: "/rental/properties", icon: "building", label: "Properties & Units" },
      { path: "/rental/tenants", icon: "users", label: "Tenants" },
      { path: "/rental/agreements", icon: "clipboard", label: "Agreements" },
      { path: "/rental/electricity", icon: "bolt", label: "Electricity" },
      { path: "/rental/expenses", icon: "archive", label: "Property Expenses" },
      { path: "/rental/charges", icon: "settings", label: "Fixed Charges" },
      { path: "/rental/reports", icon: "chart", label: "Reports" },
    ],
  },
  {
    key: "findit",
    label: "FindIt",
    icon: "box",
    color: "#EA580C",
    description: "QR labels on boxes and bags — scan to see what's inside, search to find anything.",
    items: [
      { path: "/findit", icon: "home", label: "Home", end: true },
      { path: "/findit/boxes", icon: "search", label: "Search" },
      { path: "/findit/scan", icon: "scan", label: "Scan" },
      { path: "/findit/print", icon: "printer", label: "Print labels" },
      { path: "/findit/create", icon: "plus", label: "New labels" },
      { path: "/findit/purposes", icon: "tag", label: "Purposes" },
      { path: "/findit/family", icon: "users", label: "Family" },
      { path: "/findit/box", icon: "box", label: "Box", hidden: true },
    ],
  },
  {
    key: "people",
    label: "People",
    icon: "users",
    color: "#DB2777",
    description: "Invitations, connections and chat.",
    items: [
      { path: "/social", icon: "users", label: "People / Invites" },
      { path: "/chat", icon: "message", label: "Chat" },
    ],
  },
  {
    key: "settings",
    label: "Settings",
    icon: "settings",
    color: "#4A5568",
    description: "Email types, templates, variables, document categories and app settings.",
    items: [
      { path: "/management/settings", icon: "settings", label: "Settings" },
      { path: "/management/email-types", icon: "tag", label: "Email Types" },
      { path: "/management/email-templates", icon: "mail", label: "Email Templates" },
      { path: "/management/email-variables", icon: "variables", label: "Email Variables" },
      { path: "/management/document-categories", icon: "archive", label: "Document Categories" },
      { path: "/settings/access", icon: "lock", label: "Users & Access", adminOnly: true },
    ],
  },
];

const matches = (pathname, path) => pathname === path || pathname.startsWith(`${path}/`);

/** The module and page that own a URL (longest matching page path wins). */
export function locate(pathname) {
  let best = null;
  for (const module of MODULES) {
    for (const item of module.items) {
      if (matches(pathname, item.path) && (!best || item.path.length > best.item.path.length)) best = { module, item };
    }
  }
  return best;
}

/* ── Which modules the signed-in user may use (from /auth/me) ── */

const USER_EVENT = "wm-user-updated";

/** Modules and pages this user can open. Before /auth/me has answered once, show everything. */
export function visibleModules(user) {
  const allowed = Array.isArray(user?.modules) ? new Set(user.modules) : null;
  return MODULES.filter((m) => !allowed || allowed.has(m.key))
    .map((m) => ({ ...m, items: m.items.filter((i) => !i.adminOnly || user?.is_admin) }))
    .filter((m) => m.items.length);
}

/** Pages shown in menus (hidden ones like a single box are reachable only by link). */
export const menuItems = (module) => module.items.filter((i) => !i.hidden);

export function useAppUser() {
  const [user, setUser] = useState(getStoredUser);
  useEffect(() => {
    const update = () => setUser(getStoredUser());
    window.addEventListener(USER_EVENT, update);
    return () => window.removeEventListener(USER_EVENT, update);
  }, []);
  return user;
}

/** Re-read the user (modules may have been changed by an admin) and tell every listener. */
export async function refreshAppUser() {
  try {
    const user = await api.auth.me();
    saveAuth(null, user);
    window.dispatchEvent(new Event(USER_EVENT));
    return user;
  } catch {
    return null;
  }
}

const LAST_KEY = "wm_last_module";
export function rememberModule(key) {
  try { localStorage.setItem(LAST_KEY, key); } catch { /* storage unavailable */ }
}
export function lastModule() {
  try { return MODULES.find((m) => m.key === localStorage.getItem(LAST_KEY)) || null; } catch { return null; }
}
