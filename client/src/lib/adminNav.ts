import {
  Activity,
  BarChart2,
  ClipboardList,
  Database,
  FileCode2,
  Gavel,
  Ghost,
  History,
  LayoutDashboard,
  MessageSquare,
  Paintbrush,
  Radio,
  Settings,
  ShieldAlert,
  Smartphone,
  Swords,
  Terminal,
  ToggleRight,
  Trash2,
  TrendingUp,
  Trophy,
  Users,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";

/**
 * Admin console navigation (/admin). Panel ids are the URL hash (#elo_audit),
 * so bookmarks keep working across regroups; the sidebar lists SECTIONS, each
 * holding one or more panels shown as pills under the header.
 *
 * 23 Nov 2026 revamp: 8 sections in 2 groups (was 11 in 5). Home is the
 * landing page (what needs attention, quick actions, recent activity).
 *
 * Dec 2026 follow-up: Activity Log + Undo History became one Timeline;
 * Settings' public-page switches and the Features catalog became one Feature
 * flags panel; Umpire Mode opens the standalone /umpire page; pins are gone.
 *
 * 22 Dec 2026: Court reports (members' court problem reports) joined
 * Content & inbox; App installs (versions installs run) joined System.
 */
export type TabId =
  | "overview"
  | "stats"
  | "content"
  | "tournament"
  | "players"
  | "guests"
  | "umpire"
  | "matches"
  | "changelog"
  | "inbox"
  | "elo_audit"
  | "settings"
  | "timeline"
  | "features"
  | "feature_flags"
  | "recycle_bin"
  | "database_schema"
  | "analytics"
  | "delivery"
  | "role_manager"
  | "court_reports"
  | "app_installs";

export interface TabMeta {
  id: TabId;
  label: string;
  icon: LucideIcon;
  description?: string;
  /** Only master admins may see/open this panel. */
  master?: boolean;
  /** Not a panel: selecting it opens this standalone page instead. */
  page?: string;
}

/** The standalone scoring page for umpires (and admins who umpire). */
export const UMPIRE_PAGE = "/umpire";

export const TABS: TabMeta[] = [
  { id: "overview", label: "Home", icon: LayoutDashboard, description: "What needs attention, quick actions and recent activity" },
  { id: "tournament", label: "Tournaments", icon: Trophy, description: "Create and run tournaments, entries, draws, schedules and results" },
  { id: "matches", label: "Matches", icon: Swords, description: "Review, edit and correct match records" },
  { id: "umpire", label: "Umpire Mode", icon: Gavel, description: "Live scoring on the umpire page", page: UMPIRE_PAGE },
  { id: "players", label: "Players", icon: Users, description: "Approve, manage and profile all players" },
  { id: "guests", label: "Guests & claims", icon: Ghost, description: "Guest players, profile claims and merges" },
  { id: "role_manager", label: "Roles", icon: ShieldAlert, master: true, description: "Grant and revoke admin or umpire roles" },
  { id: "content", label: "Content", icon: Paintbrush, description: "Banners, posts, polls, calendar and the club page" },
  { id: "inbox", label: "Inbox", icon: MessageSquare, description: "Feedback and reports from members" },
  { id: "court_reports", label: "Court reports", icon: Wrench, description: "Court problems members reported; mark them fixed" },
  { id: "stats", label: "Statistics", icon: Activity, description: "Key club metrics and ELO distribution" },
  { id: "analytics", label: "Analytics", icon: TrendingUp, description: "Engagement, retention, usage trends and top pages" },
  { id: "elo_audit", label: "ELO Audit", icon: BarChart2, description: "Audit ELO changes across match history" },
  { id: "settings", label: "Settings", icon: Settings, description: "Maintenance, automation, update prompt and data export" },
  { id: "app_installs", label: "App installs", icon: Smartphone, description: "Which app versions members run, and push tokens" },
  { id: "feature_flags", label: "Feature flags", icon: ToggleRight, description: "Turn club features on or off, and browse the feature catalog" },
  { id: "delivery", label: "Delivery & jobs", icon: Radio, description: "Scheduled jobs and notification delivery" },
  { id: "features", label: "Live Ops", icon: Zap, description: "Notification queue, public API and database health" },
  { id: "timeline", label: "Timeline", icon: History, description: "Every admin action, newest first, with undo where possible" },
  { id: "recycle_bin", label: "Recycle Bin", icon: Trash2, description: "Restore recently soft-deleted records" },
  { id: "changelog", label: "System Logs", icon: FileCode2, description: "System change logs and deploy history" },
  { id: "database_schema", label: "Database Schema", icon: Database, master: true, description: "Inspect the live database schema" },
];
export const PANEL_META = new Map<TabId, TabMeta>(TABS.map((t) => [t.id, t]));

/** One sidebar entry: a single panel, or several behind pills. */
export type SectionId = "home" | "tournament" | "people" | "content" | "insights" | "system" | "history" | "developer";
export interface SectionMeta {
  id: SectionId;
  label: string;
  icon: LucideIcon;
  description: string;
  panels: TabId[];
}
export interface TabGroup {
  title: string;
  color: string;
  tabs: SectionMeta[];
}

export const TAB_GROUPS: TabGroup[] = [
  {
    title: "Club",
    color: "text-info",
    tabs: [
      { id: "home", label: "Home", icon: LayoutDashboard, description: "What needs attention, quick actions and recent activity", panels: ["overview"] },
      { id: "tournament", label: "Tournaments", icon: Trophy, description: "Tournaments, match corrections and umpire mode", panels: ["tournament", "matches", "umpire"] },
      { id: "people", label: "People", icon: Users, description: "Players, guests and claims, and roles", panels: ["players", "guests", "role_manager"] },
      { id: "content", label: "Content & inbox", icon: Paintbrush, description: "What members see, and what they send you", panels: ["content", "inbox", "court_reports"] },
      { id: "insights", label: "Insights", icon: TrendingUp, description: "Statistics, analytics and the ELO audit", panels: ["stats", "analytics", "elo_audit"] },
    ],
  },
  {
    title: "System",
    color: "text-success",
    tabs: [
      { id: "system", label: "System", icon: Settings, description: "Settings, app installs, feature flags, delivery and jobs, and live ops", panels: ["settings", "app_installs", "feature_flags", "delivery", "features"] },
      { id: "history", label: "History", icon: ClipboardList, description: "The admin timeline and the recycle bin", panels: ["timeline", "recycle_bin"] },
      { id: "developer", label: "Developer", icon: Terminal, description: "System logs and the database schema", panels: ["changelog", "database_schema"] },
    ],
  },
];

export const SECTIONS: SectionMeta[] = TAB_GROUPS.flatMap((group) => group.tabs);
export const SECTION_OF = new Map<TabId, SectionId>(SECTIONS.flatMap((s) => s.panels.map((p) => [p, s.id] as const)));

/**
 * Hashes that no longer map 1:1 after the tab merges. Keeps bookmarks and
 * deep links working by redirecting to the panel's new home.
 */
export const HASH_ALIASES: Record<string, TabId> = {
  // Section names typed or linked as hashes
  home: "overview",
  insights: "stats",
  statistics: "stats",
  people: "players",
  roles: "role_manager",
  system: "settings",
  health: "delivery",
  history: "timeline",
  developer: "changelog",
  // Tournaments: the manager is embedded here now (its sub-tab follows the slash)
  tournaments: "tournament",
  // History: Activity Log + Undo History merged into the Timeline
  activity_log: "timeline",
  undo_history: "timeline",
  // Content hub
  config: "content",
  noticeboard: "content",
  home_banners: "content",
  polls: "content",
  holidays: "content",
  videos: "content",
  convener_photos: "content",
  // Inbox
  feedback: "inbox",
  moderation: "inbox",
  disputes: "inbox",
  // Court problem reports (Club → Courts)
  courts: "court_reports",
  court_problems: "court_reports",
  // App versions installs run
  installs: "app_installs",
  app_versions: "app_installs",
  // Feature switches (Settings' "Public pages") + the Features catalog
  features_catalog: "feature_flags",
  flags: "feature_flags",
  all_features: "feature_flags",
  feature_registry: "feature_flags",
  // Deleted Developer Hub panels → nearest surviving home
  architecture: "feature_flags",
  neural_graph: "feature_flags",
  features_guide: "feature_flags",
  tooltips: "settings",
};

export function resolveTab(rawHash: string): TabId | null {
  const base = rawHash.replace("#", "").split("/")[0];
  if (!base) return null;
  if (TABS.some((t) => t.id === base)) return base as TabId;
  if (HASH_ALIASES[base]) return HASH_ALIASES[base];
  return null;
}

export interface AdminRoles {
  isAdmin: boolean;
  isMasterAdmin: boolean;
}

/** Master-only panels need a master admin; everything else needs an admin. */
export function canSeePanel(t: TabMeta | undefined, roles: AdminRoles): boolean {
  if (!t) return false;
  if (t.master) return roles.isMasterAdmin;
  return roles.isAdmin;
}

/**
 * Where /admin sends someone instead of showing the console: umpires who
 * aren't admins (no admin shell for them), and anyone opening the Umpire Mode
 * panel (#umpire), go to the standalone umpire page. null = stay.
 */
export function adminRedirect(rawHash: string, roles: AdminRoles & { isUmpire: boolean }): string | null {
  if (!roles.isAdmin) return roles.isUmpire ? UMPIRE_PAGE : null;
  const tab = resolveTab(rawHash);
  return tab ? PANEL_META.get(tab)?.page ?? null : null;
}

export function visiblePanels(section: SectionMeta | undefined, roles: AdminRoles): TabMeta[] {
  return (section?.panels ?? []).map((p) => PANEL_META.get(p)).filter((t): t is TabMeta => canSeePanel(t, roles));
}

export function sectionOfPanel(id: TabId): SectionMeta | undefined {
  return SECTIONS.find((s) => s.panels.includes(id));
}

/** A section whose every panel is master-only (shown with a shield). */
export function isMasterOnlySection(s: SectionMeta): boolean {
  return s.panels.every((p) => PANEL_META.get(p)?.master);
}
