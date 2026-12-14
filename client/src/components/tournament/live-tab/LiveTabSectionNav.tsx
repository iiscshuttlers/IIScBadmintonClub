import type { AuthContextType } from "@/contexts/AuthContext";
import type { LiveSubTab } from "@/lib/tournamentRoutes";
import type { LiveTabRoute } from "./types";
import { isRegistrationFlagOn } from "@/services/tournament/registrationEntries";
import {
  Activity,
  Trophy,
  ChevronDown,
  UserCheck,
  LayoutList,
  Users,
  Tv2,
  ListChecks,
  FileText,
  Calendar,
  Swords,
  Gavel,
  ClipboardList,
  Settings2,
} from "lucide-react";
import { isLiveTabOffered } from "@/lib/tournamentRoutes";
import { LayoutDashboard } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface LiveTabSectionNavProps {
  isUmpire: boolean;
  isAdmin: boolean;
  isLiveUmpire: boolean;
  isLiveOrganizer: boolean;
  canReferee: boolean;
  activeTournament: any;
  session: AuthContextType["session"];
  route?: LiveTabRoute;
  isRouteTeam: boolean;
  activeSubTab: LiveSubTab;
  setActiveSubTab: (sub: LiveSubTab) => void;
}

/** Wrapping pill rows: sections first, then personal views, then staff tools in one menu. */
export function LiveTabSectionNav({
  isUmpire,
  isAdmin,
  isLiveUmpire,
  isLiveOrganizer,
  canReferee,
  activeTournament,
  session,
  route,
  isRouteTeam,
  activeSubTab,
  setActiveSubTab,
}: LiveTabSectionNavProps) {
  const isCreator = !!session?.user?.id && activeTournament?.created_by === session.user.id;
  // Scoring: club umpires and admins, and every official of this tournament.
  const canUmpire = isUmpire || isAdmin || isLiveUmpire || isLiveOrganizer || canReferee || isCreator;
  // Organiser tools (registrations, messages, running late, set-up): admins
  // and the tournament's organisers. Umpires used to get this panel too, but
  // the server refuses most of its actions for them.
  const canOrganize = isAdmin || isLiveOrganizer || isCreator;
  type Item = { key: string; label: string; icon: any; isActive: boolean; onSelect: () => void };
  let sections: Item[];
  let staff: Item[];
  if (route) {
    const go = (to: { tab: any; panel: any }) => () => route.navigate(to);
    const isTabActive = (tab: string) => !route.panel && (route.tab === tab || (tab === "results" && route.tab === "stats"));
    sections = [
      ...(isLiveTabOffered(route.lifecycle, route.tab) ? [{ key: "live", label: "Live", icon: Activity, isActive: isTabActive("live"), onSelect: go({ tab: "live", panel: null }) }] : []),
      { key: "overview", label: "Overview", icon: FileText, isActive: isTabActive("overview"), onSelect: go({ tab: "overview", panel: null }) },
      { key: "players", label: isRouteTeam ? "Teams" : "Players", icon: Users, isActive: isTabActive("players"), onSelect: go({ tab: "players", panel: null }) },
      { key: "draw", label: isRouteTeam ? "Ties & standings" : "Draw", icon: isRouteTeam ? Swords : LayoutList, isActive: isTabActive("draw"), onSelect: go({ tab: "draw", panel: null }) },
      { key: "schedule", label: "Schedule", icon: Calendar, isActive: isTabActive("schedule"), onSelect: go({ tab: "schedule", panel: null }) },
      { key: "results", label: "Results", icon: Trophy, isActive: isTabActive("results"), onSelect: go({ tab: "results", panel: null }) },
      ...(session ? [{ key: "my-matches", label: "My matches", icon: UserCheck, isActive: route.panel === "my-matches", onSelect: go({ tab: route.tab, panel: "my-matches" }) }] : []),
      ...(session && isRegistrationFlagOn(activeTournament) && !isRouteTeam ? [{ key: "my-entry", label: "My entry", icon: ClipboardList, isActive: route.panel === "my-entry", onSelect: go({ tab: route.tab, panel: "my-entry" }) }] : []),
      { key: "polls", label: "Predict", icon: ListChecks, isActive: route.panel === "polls", onSelect: go({ tab: route.tab, panel: "polls" }) },
    ];
    staff = [
      ...(canUmpire ? [{ key: "umpire", label: "Umpire", icon: Tv2, isActive: route.panel === "umpire", onSelect: go({ tab: route.tab, panel: "umpire" }) }] : []),
      ...(canReferee ? [{ key: "referee", label: "Referee", icon: Gavel, isActive: route.panel === "referee", onSelect: go({ tab: route.tab, panel: "referee" }) }] : []),
      ...(canOrganize ? [{ key: "organizer", label: "Organiser", icon: LayoutDashboard, isActive: route.panel === "organizer", onSelect: go({ tab: route.tab, panel: "organizer" }) }] : []),
    ];
  } else {
    const all: Item[] = [
      { id: "details", label: "Details", icon: FileText },
      ...(activeTournament?.format_family === "TEAM" ? [{ id: "ties", label: "Ties & Lineups", icon: Swords }] : []),
      { id: "matches", label: "Matches", icon: Activity },
      { id: "polls", label: "Polls", icon: ListChecks },
      { id: "schedule", label: "Schedule", icon: Calendar },
      { id: "my-matches", label: "My Matches", icon: Activity },
      ...(activeTournament?.format_family === "TEAM" ? [{ id: "standings", label: "Points Table", icon: Trophy }] : []),
      { id: "brackets", label: "Brackets", icon: LayoutList },
      ...((isUmpire || isAdmin || isLiveUmpire) ? [{ id: "umpire", label: "Umpire", icon: Tv2 }] : []),
      ...(canReferee ? [{
        id: "referee",
        label: "Referee",
        icon: Gavel
      }] : []),
      ...((isAdmin || isUmpire || isLiveOrganizer || isLiveUmpire || activeTournament?.created_by === session?.user?.id) ? [{
        id: "organizer",
        label: "Organizer",
        icon: LayoutDashboard
      }] : []),
    ].map((t: any) => ({ ...t, key: t.id, isActive: activeSubTab === t.id, onSelect: () => setActiveSubTab(t.id) }));
    sections = all.filter((t) => !["umpire", "referee", "organizer"].includes(t.key));
    staff = all.filter((t) => ["umpire", "referee", "organizer"].includes(t.key));
  }
  const pill = (active: boolean) =>
    `inline-flex items-center gap-1.5 sm:gap-2 px-3 py-1.5 sm:px-4 sm:py-2 rounded-full text-[13px] sm:text-sm font-bold whitespace-nowrap transition-all duration-200 ${active
      ? "bg-primary text-primary-foreground shadow-md ring-2 ring-primary/25"
      : "bg-muted/80 text-soft hover:bg-muted-strong hover:text-foreground"}`;
  const activeStaff = staff.find((t) => t.isActive);
  return (
    <nav
      aria-label="Tournament sections"
      className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 pt-1 pb-2 mb-6"
    >
      {sections.map((tab) => (
        <button key={tab.key} onClick={tab.onSelect} aria-current={tab.isActive ? "page" : undefined} className={pill(tab.isActive)}>
          <tab.icon className="w-4 h-4 mb-[1px]" aria-hidden />
          <span>{tab.label}</span>
        </button>
      ))}
      {staff.length === 1 && (
        <button onClick={staff[0].onSelect} aria-current={staff[0].isActive ? "page" : undefined} className={pill(staff[0].isActive)}>
          {(() => { const Icon = staff[0].icon; return <Icon className="w-4 h-4 mb-[1px]" aria-hidden />; })()}
          <span>{staff[0].label}</span>
        </button>
      )}
      {staff.length > 1 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button aria-current={activeStaff ? "page" : undefined} className={pill(!!activeStaff)}>
              <Settings2 className="w-4 h-4 mb-[1px]" aria-hidden />
              <span>{activeStaff ? activeStaff.label : "Staff"}</span>
              <ChevronDown className="w-3.5 h-3.5" aria-hidden />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {staff.map((t) => (
              <DropdownMenuItem key={t.key} onClick={t.onSelect}>
                <t.icon /> {t.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </nav>
  );
}
