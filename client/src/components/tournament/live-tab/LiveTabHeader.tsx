import type { AuthContextType } from "@/contexts/AuthContext";
import type { LiveTabRoute } from "./types";
import { motion } from "framer-motion";
import { Link } from "wouter";
import { isRegistrationFlagOn } from "@/services/tournament/registrationEntries";
import { myEntryPath } from "@/lib/tournamentRoutes";
import { rememberReturnUrl } from "@/lib/returnUrl";
import {
  ChevronDown,
  UserCheck,
  ClipboardList,
} from "lucide-react";
import { tournamentFacts } from "./liveTabHelpers";
import { EntriesOpenAlert } from "@/components/registration/EntriesOpenAlert";

interface LiveTabHeaderProps {
  activeTournament: any;
  embedded: boolean;
  tournaments: any[];
  handleSelectTournament: (tId: string) => void;
  session: AuthContextType["session"];
  myRegistration?: "pending" | "approved" | "rejected" | "withdrawn";
  route?: LiveTabRoute;
  setShowRegister: (open: boolean) => void;
}

/** Tournament title, switcher, facts line and the Register / registered button. */
export function LiveTabHeader({
  activeTournament,
  embedded,
  tournaments,
  handleSelectTournament,
  session,
  myRegistration,
  route,
  setShowRegister,
}: LiveTabHeaderProps) {
  return (
    <div className={`text-center mb-4 ${embedded ? "mt-2" : "mt-0"}`}>
      {!embedded ? (
        <>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <motion.h1
              layoutId={activeTournament?.id ? `tourn-title-${activeTournament.id}` : undefined}
              className="text-xl sm:text-2xl font-black text-foreground font-display"
            >
              {activeTournament.name}
            </motion.h1>
            {tournaments.length > 1 && (
              <div className="relative inline-block ml-1">
                <select
                  value={activeTournament.id}
                  onChange={(e) => handleSelectTournament(e.target.value)}
                  className="appearance-none bg-muted text-soft text-xs font-bold rounded-full pl-3 pr-7 py-1 outline-none border border-border-strong focus:ring-2 focus:ring-primary cursor-pointer shadow-xs"
                  title="Switch Tournament"
                >
                  {tournaments.map((t: any) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.format_family === "TEAM" ? "Team" : "Open"}{t.status ? `, ${t.status}` : ""})
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            )}
          </div>
          {activeTournament.subtitle && (
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5 font-medium">{activeTournament.subtitle}</p>
          )}
          <p className="text-xs text-muted-foreground mt-1.5">{tournamentFacts(activeTournament)}</p>
        </>
      ) : (
        tournaments.length > 1 && (
          <div className="flex justify-center mb-2">
            <div className="relative inline-block">
              <select
                value={activeTournament.id}
                onChange={(e) => handleSelectTournament(e.target.value)}
                className="appearance-none bg-muted text-soft text-xs font-bold rounded-full pl-3 pr-7 py-1 outline-none border border-border-strong focus:ring-2 focus:ring-primary cursor-pointer shadow-xs"
                title="Switch Tournament"
              >
                {tournaments.map((t: any) => (
                  <option key={t.id} value={t.id}>
                    Switch to: {t.name} ({t.format_family === "TEAM" ? "Team" : "Open"}{t.status ? `, ${t.status}` : ""})
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-muted-foreground absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>
        )
      )}
      {activeTournament.require_app_registration && (activeTournament.status === "upcoming" || activeTournament.status === "active") && (
        session ? (
          myRegistration === "pending" || myRegistration === "approved" ? (
            <button
              onClick={() => (route && isRegistrationFlagOn(activeTournament)
                ? route.navigate({ tab: route.tab, panel: "my-entry" })
                : setShowRegister(true))}
              className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-primary/40 bg-primary/10 text-primary text-sm font-black hover:bg-primary/15 transition"
            >
              <UserCheck className="w-4 h-4" />
              {myRegistration === "approved" ? "You're registered" : "Registration pending"} · View
            </button>
          ) : (
            <button
              onClick={() => (route && isRegistrationFlagOn(activeTournament)
                ? route.navigate({ tab: route.tab, panel: "my-entry" })
                : setShowRegister(true))}
              className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-black transition shadow-sm"
            >
              <ClipboardList className="w-4 h-4" /> Register for this event
            </button>
          )
        ) : (
          <Link
            href="/join"
            // Come back to this tournament's My entry after signing in.
            onClick={() => rememberReturnUrl(isRegistrationFlagOn(activeTournament) ? myEntryPath(activeTournament.id) : undefined)}
            className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-primary/40 text-primary text-sm font-black hover:bg-primary/10 transition"
          >
            <ClipboardList className="w-4 h-4" /> Sign in to register
          </Link>
        )
      )}
      {/* In-app entries not open yet: "Tell me when entries open". */}
      <EntriesOpenAlert tournament={activeTournament} />
    </div>
  );
}
