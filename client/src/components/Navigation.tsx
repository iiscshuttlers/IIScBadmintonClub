import { useState, useEffect, useRef, lazy, Suspense, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { AnimatePresence } from "framer-motion";
import { liveHref, useAnyTournamentLive } from "@/hooks/queries/useAnyTournamentLive";
import { fetchSiteData } from "@/lib/siteData";
import { Avatar } from "@/components/ui/Avatar";
// PersonalNavigation removed
import {
  Menu,
  X,
  UserCircle,
  LogIn,
  User,
  Settings,
  LogOut,
  UserPlus,
  Zap,
  ChevronDown,
  Globe,
  Plus,
  Lock,
  Search,
  Home,
  Users,
  Shield,
  Download,
  Trophy,
  LayoutDashboard,
  BookOpen,
  MessageSquare,
  Bell,
  BellRing,
  Calendar,
  AlertTriangle,
  Palette,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Share } from "@capacitor/share";
import { Capacitor } from "@capacitor/core";
import { toast } from "sonner";
import { useTheme } from "@/contexts/ThemeContext";
import { useNavigationAuth } from "@/hooks/useNavigationAuth";
import { useAuth, type ViewAsRole } from "@/contexts/AuthContext";
import { useAppUpdate } from "@/hooks/useAppUpdate";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { NotificationsMenu } from "@/components/NotificationsMenu";
import ErrorBoundary from "@/components/ErrorBoundary";

// Overlays that open on demand load their code the first time they open
// (keeps them out of the entry chunk). See useOpenedOnce and LazyOverlay below.
const GlobalSearch = lazy(() =>
  import("@/components/GlobalSearch").then((m) => ({ default: m.GlobalSearch })),
);
const PreferencesModal = lazy(() =>
  import("@/components/QuickSettings").then((m) => ({ default: m.PreferencesModal })),
);
const NotificationSettingsModal = lazy(() =>
  import("@/components/profile/NotificationSettingsModal").then((m) => ({ default: m.NotificationSettingsModal })),
);
const HolidayCalendarModal = lazy(() =>
  import("@/components/HolidayCalendarModal").then((m) => ({ default: m.HolidayCalendarModal })),
);

/**
 * True from the first time `open` is true onwards. A lazy overlay mounts on
 * its first open and then stays mounted, so later opens and closes (state,
 * exit animations) behave exactly as when it was always mounted.
 */
function useOpenedOnce(open: boolean): boolean {
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  return opened || open;
}

/**
 * Boundary for a lazy overlay. Nothing shows while its code loads; if the
 * chunk cannot be fetched (e.g. a stale tab after a deploy) ErrorBoundary
 * does its reload-once recovery instead of the app-wide crash screen. The
 * fallback is an empty fragment because ErrorBoundary treats a null fallback
 * as "show the full-page error".
 */
function LazyOverlay({ children }: { children: ReactNode }) {
  return (
    <ErrorBoundary fallback={<></>}>
      <Suspense fallback={null}>{children}</Suspense>
    </ErrorBoundary>
  );
}

/**
 * Four destinations (nav regroup, 21 Nov 2026): Home · Tournaments · Players ·
 * Club. Pulse and Legacy were folded in; their old URLs redirect
 * (lib/sectionRedirects). The unread-news dot sits on Club (News tab).
 */
const CLUB_LINKS = [
  { href: "/tournaments", label: "Tournaments" },
  { href: "/players", label: "Players" },
  { href: "/club", label: "Club" },
];

// ModeToggle removed

export default function Navigation() {
  const [isOpen, setIsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [location, setLocation] = useLocation();
  const [scrolled, setScrolled] = useState(false);
  const [hasUnreadAnnouncements, setHasUnreadAnnouncements] = useState(false);
  const [isPreferencesOpen, setIsPreferencesOpen] = useState(false);
  const [isNotificationSettingsOpen, setIsNotificationSettingsOpen] = useState(false);
  const [showHolidays, setShowHolidays] = useState(false);
  const [signOutDialog, setSignOutDialog] = useState<{ open: boolean; message: string; onConfirm: () => void }>({ open: false, message: "", onConfirm: () => {} });
  const {
    authLoading,
    isAdmin,
    isLoggedIn,
    myPlayerId,
    savedAccounts,
    signOut,
    switchAccount,
    userName,
    userEmail,
    userAvatar,
    myTeamId,
    teamActionCount,
  } = useNavigationAuth();
  const { theme } = useTheme();
  const { viewAsRole, setViewAsRole, isMasterAdmin: isTrulyMainAdmin, profile } = useAuth();
  const { updateInfo, openUpdateDialog } = useAppUpdate();
  const searchMounted = useOpenedOnce(searchOpen);
  const preferencesMounted = useOpenedOnce(isPreferencesOpen);
  const notificationSettingsMounted = useOpenedOnce(isNotificationSettingsOpen);

  const currentLinks = CLUB_LINKS;

  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          setScrolled(window.scrollY > 12);
          ticking = false;
        });
        ticking = true;
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Mode logic simplified

  // Global Ctrl+K / Cmd+K keyboard shortcut to open search
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handler);
    // Allow other surfaces (e.g. the personal-page sidebar) to open search.
    const openSearch = () => setSearchOpen(true);
    window.addEventListener("open-global-search", openSearch);
    return () => {
      window.removeEventListener("keydown", handler);
      window.removeEventListener("open-global-search", openSearch);
    };
  }, []);

  useEffect(() => {
    const openHolidays = () => setShowHolidays(true);
    window.addEventListener("openHolidays", openHolidays);
    return () => window.removeEventListener("openHolidays", openHolidays);
  }, []);

  // Tournament matches on court right now (realtime-invalidated; no friendlies).
  const anyLive = useAnyTournamentLive();
  const liveCount = anyLive.count;
  const eventsHref = liveCount > 0 ? liveHref(anyLive) : "/tournaments";
  const eventsLiveLabel = liveCount > 0 ? `, ${liveCount} ${liveCount === 1 ? "match" : "matches"} live` : "";


  // Close the menu sheet on navigation. (Club → News marks announcements read
  // and fires "announcements-read", which re-runs the unread check below.)
  useEffect(() => {
    setIsOpen(false);
  }, [location]);

  // Show unread dot if there are new announcements since last visit
  useEffect(() => {
    const check = async () => {
      const lastSeenStr = localStorage.getItem("iisc_announcements_last_seen");
      const lastSeen = lastSeenStr ? parseInt(lastSeenStr, 10) : 0;
      try {
        const data = await fetchSiteData<{ recent: any[] }>("announcements", "announcements.json");
        if (data && data.recent && data.recent.length > 0) {
          const latestItem = data.recent.reduce((latest, current) => {
            if (!latest.date) return current;
            if (!current.date) return latest;
            return new Date(current.date).getTime() > new Date(latest.date).getTime() ? current : latest;
          });
          
          if (latestItem && latestItem.date) {
            const latestTime = new Date(latestItem.date).getTime();
            setHasUnreadAnnouncements(latestTime > lastSeen);
          }
        }
      } catch (err) {
        // Silently fail if we can't load announcements for the nav dot
      }
    };
    check();
    window.addEventListener("announcements-read", check);
    return () => window.removeEventListener("announcements-read", check);
  }, []);

  // News is members-only, so only members get (and can clear) the unread dot.
  const showNewsDot = hasUnreadAnnouncements && isLoggedIn;

  const isActive = (href: string) =>
    href === "/" ? location === "/" : location.startsWith(href);

  const handleSignOut = (message = "Are you sure you want to sign out of all accounts?") => {
    setSignOutDialog({
      open: true,
      message,
      onConfirm: async () => {
        setIsOpen(false);
        await signOut();
      },
    });
  };

  const handleInvite = async () => {
    const inviteText = "Join me on IISc Badminton Club! The ultimate platform for badminton tracking.";
    const inviteUrl = "https://iiscshuttlers.github.io/IIScBadmintonClub/join";
    
    if (Capacitor.isNativePlatform()) {
      await Share.share({
        title: "Join IISc Badminton Club",
        text: inviteText,
        url: inviteUrl,
        dialogTitle: "Invite Friends",
      });
    } else if (navigator.share) {
      await navigator.share({
        title: "Join IISc Badminton Club",
        text: inviteText,
        url: inviteUrl,
      });
    } else {
      await navigator.clipboard.writeText(`${inviteText} ${inviteUrl}`);
      toast.success("Invite link copied to clipboard!");
    }
    setIsOpen(false);
  };

  // We now want the global top navigation bar to render everywhere, including personal spaces.
  // The bottom navigation bar is still conditionally hidden below for personal spaces.

  return (
    <>
      <nav
        style={{ paddingTop: 'max(env(safe-area-inset-top), 24px)' }}
        className={`sticky top-0 z-50 transition-all duration-300 ${
          scrolled
            ? "bg-gradient-to-r from-primary/15 to-background/95 backdrop-blur-xl shadow-lg shadow-media/40 border-b border-border/60"
            : "bg-gradient-to-r from-primary/10 to-background border-b border-transparent"
        }`}
      >
        <div className={`container mx-auto px-4 transition-all duration-300 ${scrolled ? "py-1.5" : "py-2"}`}>

          {/* ── Row 1: Logo + Nav Links ─────────────────────────────── */}
          <div className="flex items-center gap-2">
            <Link href="/" className="min-w-0 flex-shrink">
              <div className="flex items-center gap-1.5 sm:gap-2 cursor-pointer min-w-0">
                <img
                  src={`${import.meta.env.BASE_URL}iisc-logo.png`}
                  alt="IISc Logo"
                  className="w-8 h-8 sm:w-9 sm:h-9 object-contain flex-shrink-0 transition-all duration-300"
                />
                <div className="min-w-0 flex-shrink flex-1 pr-1">
                  <span className="font-bold text-foreground leading-tight text-xs sm:text-base block truncate tracking-tight">
                    IISc Badminton Club
                  </span>
                  {viewAsRole ? (
                    <span className="text-[10px] text-warning font-black uppercase tracking-widest hidden sm:block animate-pulse truncate">
                      Viewing as: {viewAsRole.replace("_", " ")}
                    </span>
                  ) : (
                    <span className="text-[10px] text-primary font-semibold uppercase tracking-widest hidden sm:block truncate">
                      Shuttlers · Bangalore
                    </span>
                  )}
                </div>
              </div>
            </Link>

            {/* Desktop Nav Links */}
            <div className="hidden lg:flex items-center gap-0.5 flex-1 justify-center">

              <NavLink href="/" label="Home" isActive={isActive("/")} />
              {currentLinks.map((link) => (
                <NavLink
                  key={link.href}
                  href={link.href === "/tournaments" ? eventsHref : link.href}
                  label={link.label}
                  isActive={isActive(link.href)}
                  live={link.href === "/tournaments" && liveCount > 0}
                  ariaLabel={
                    link.href === "/tournaments" && liveCount > 0
                      ? `${link.label}${eventsLiveLabel}`
                      : link.href === "/club" && showNewsDot
                        ? "Club, new announcements"
                        : undefined
                  }
                  badge={link.href === "/club" && showNewsDot ? -1 : undefined}
                />
              ))}
            </div>

            {/* Desktop actions: search, theme (visitors), admin, alerts, account */}
            <div className="hidden lg:flex items-center gap-1.5 flex-shrink-0">
              <button
                onClick={() => setSearchOpen(true)}
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl text-soft hover:bg-muted transition-colors"
                aria-label="Search"
              >
                <Search className="w-4 h-4" />
              </button>
              {!authLoading && !isLoggedIn && (
                <button
                  onClick={() => setIsPreferencesOpen(true)}
                  className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl text-soft hover:bg-muted transition-colors"
                  aria-label="App theme"
                  title="App theme"
                >
                  <Palette className="w-4 h-4" />
                </button>
              )}
              {!authLoading && (
                isLoggedIn ? (
                  <div className="flex items-center gap-3 ml-1 border-l border-border pl-3">
                    {isAdmin && (
                      <button
                        onClick={() => setLocation("/admin")}
                        className="p-1.5 rounded-xl text-individual hover:bg-individual/10 transition-colors"
                        title="Site Admin"
                        aria-label="Site Admin"
                      >
                        <Shield className="w-5 h-5" />
                      </button>
                    )}
                    {profile && <NotificationsMenu currentUser={profile} />}

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button aria-label="Account menu" className="hover:opacity-80 transition-opacity outline-none">
                          <Avatar src={userAvatar} name={userName} size="sm" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-56 mt-2">
                        {myPlayerId ? (
                          <>
                            <DropdownMenuItem onClick={() => setLocation(`/player/${myPlayerId}`)} className="cursor-pointer font-bold text-warning">
                              <UserCircle className="mr-2 h-4 w-4" />
                              <span>Public Profile</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => setLocation(`/player/${myPlayerId}#TRAINING`)} className="cursor-pointer font-bold text-primary">
                              <User className="mr-2 h-4 w-4" />
                              <span>Personal Space</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => setLocation("/settings")} className="cursor-pointer font-bold text-soft">
                              <Settings className="mr-2 h-4 w-4" />
                              <span>Settings</span>
                            </DropdownMenuItem>
                          </>
                        ) : null}
                        <DropdownMenuItem onClick={() => setLocation("/host-tournament")} className="cursor-pointer font-bold text-soft">
                          <Plus className="mr-2 h-4 w-4" />
                          <span>Host a tournament</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setIsPreferencesOpen(true)} className="cursor-pointer font-bold text-soft">
                          <Palette className="mr-2 h-4 w-4" />
                          <span>App theme</span>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => handleSignOut()} className="cursor-pointer text-danger focus:bg-danger/10">
                          <LogOut className="mr-2 h-4 w-4" />
                          <span>Sign Out</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                ) : (
                  <div className="cursor-pointer ml-1" onClick={() => {
                    sessionStorage.setItem("return_url", location + window.location.search + window.location.hash);
                    setLocation("/join");
                  }}>
                    <Button className="flex items-center gap-1.5 bg-primary hover:bg-primary text-primary-foreground font-bold text-xs px-3.5 rounded-full h-10 shadow-sm cursor-pointer pointer-events-none">
                      <LogIn className="w-3.5 h-3.5" /> Sign In
                    </Button>
                  </div>
                )
              )}
            </div>

            {/* Mobile action buttons (search + profile) — always visible on mobile */}
            <div className="flex lg:hidden items-center gap-0.5 ml-auto flex-shrink-0">
              <button
                onClick={() => setSearchOpen(true)}
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl text-soft hover:bg-muted transition-colors"
                aria-label="Search"
              >
                <Search className="w-4 h-4" />
              </button>
              {!authLoading && (
                isLoggedIn ? (
                  <div className="flex items-center gap-1">
                    {isAdmin && (
                      <button
                        onClick={() => setLocation("/admin")}
                        className="p-1.5 rounded-xl text-individual hover:bg-individual/10 transition-colors"
                        title="Site Admin"
                      >
                        <Shield className="w-4.5 h-4.5" />
                      </button>
                    )}
                    {profile && <NotificationsMenu currentUser={profile} />}

                    {Capacitor.isNativePlatform() ? (
                      <button
                        onClick={() => {
                          if (myPlayerId) {
                            setLocation(`/player/${myPlayerId}#TRAINING`);
                          } else {
                            toast.info("Please set up your profile to open your Training space.", {
                              action: {
                                label: "Set Up Profile",
                                onClick: () => setLocation("/profile/setup"),
                              },
                              duration: 6000,
                            });
                            setLocation("/profile/setup");
                          }
                        }}
                        className="hover:opacity-80 transition-opacity outline-none ring-2 ring-primary/50 rounded-full"
                      >
                        <Avatar src={userAvatar} name={userName} size="xs" />
                      </button>
                    ) : (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button aria-label="Account menu" className="hover:opacity-80 transition-opacity outline-none">
                            <Avatar src={userAvatar} name={userName} size="xs" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56 mt-2">
                          {myPlayerId ? (
                            <>
                              <DropdownMenuItem onClick={() => setLocation(`/player/${myPlayerId}`)} className="cursor-pointer font-bold text-warning">
                                <UserCircle className="mr-2 h-4 w-4" />
                                <span>Public Profile</span>
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setLocation("/settings")} className="cursor-pointer font-bold text-soft">
                                <Settings className="mr-2 h-4 w-4" />
                                <span>Settings</span>
                              </DropdownMenuItem>
                            </>
                          ) : null}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={() => handleSignOut()} className="cursor-pointer text-danger focus:bg-danger/10">
                            <LogOut className="mr-2 h-4 w-4" />
                            <span>Sign Out</span>
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                ) : (
                  <div onClick={() => {
                    sessionStorage.setItem("return_url", location + window.location.search + window.location.hash);
                    setLocation("/join");
                  }} className="cursor-pointer">
                    <Button className="flex items-center gap-1.5 bg-primary hover:bg-primary text-primary-foreground font-bold text-xs px-3.5 rounded-full h-10 shadow-sm cursor-pointer pointer-events-none">
                      <LogIn className="w-3.5 h-3.5" /> Sign In
                    </Button>
                  </div>
                )
              )}
            </div>
          </div>

        </div>

        </nav>

      {/* ── Mobile Bottom Sheet Menu (outside nav so backdrop-blur doesn't break fixed positioning) ── */}
      {isOpen && (
        <div className="lg:hidden fixed inset-0 z-[9998] bg-media/60 backdrop-blur-sm" onClick={() => setIsOpen(false)}>
          <div
            className="fixed bottom-[72px] left-2 right-2 bg-background rounded-3xl shadow-2xl overflow-y-auto border border-border max-h-[calc(100vh-88px)]"
            onClick={(e) => e.stopPropagation()}
          >
              <div className="px-4 py-4 space-y-1">
                <div className="w-10 h-1 bg-muted rounded-full mx-auto mb-4" />

              <div className="pt-2 mt-2">



                {updateInfo && (
                  <button
                    onClick={() => { openUpdateDialog(); setIsOpen(false); }}
                    className="w-full flex items-center justify-between px-4 py-3 mb-2 rounded-xl bg-primary/30 hover:bg-primary/40 text-primary font-bold text-sm transition-colors cursor-pointer border border-primary/50"
                  >
                    <span className="flex items-center gap-2">
                      <Download className="h-4 w-4" /> Update Available
                    </span>
                    <span className="text-[11px] font-semibold opacity-80">v{updateInfo.versionName}</span>
                  </button>
                )}

                <button
                  className="w-full flex items-center gap-2 px-4 py-3 mb-1 rounded-xl hover:bg-muted text-soft font-bold text-sm transition-colors cursor-pointer"
                  onClick={() => {
                    setIsOpen(false);
                    setIsPreferencesOpen(true);
                  }}
                >
                  <Palette className="h-4 w-4 text-primary" /> App theme
                </button>

                <button
                  className="w-full flex items-center gap-2 px-4 py-3 mb-1 rounded-xl hover:bg-muted text-soft font-bold text-sm transition-colors cursor-pointer"
                  onClick={() => {
                    setIsOpen(false);
                    setShowHolidays(true);
                  }}
                >
                  <Calendar className="h-4 w-4 text-success" /> Holiday calendar
                </button>

                {authLoading ? (
                  <div className="h-10 bg-muted rounded-xl animate-pulse" />
                ) : isLoggedIn ? (
                  <div className="space-y-0.5">
                    <button
                      className="w-full flex items-center gap-2 px-4 py-3 rounded-xl hover:bg-muted text-foreground font-bold text-sm transition-colors cursor-pointer"
                      onClick={() => {
                        setIsOpen(false);
                        setLocation("/host-tournament");
                      }}
                    >
                      <Plus className="h-4 w-4 text-primary" /> Host Tournament
                    </button>

                    {myPlayerId && (
                      <>
                        <button
                          className="w-full flex items-center gap-2 px-4 py-3 rounded-xl hover:bg-muted text-soft font-medium text-sm transition-colors cursor-pointer"
                          onClick={() => {
                            setIsOpen(false);
                            setLocation(`/player/${myPlayerId}`);
                          }}
                        >
                          <UserCircle className="h-4 w-4 text-warning" /> Public Profile
                        </button>
                        <button
                          className="w-full flex items-center gap-2 px-4 py-3 rounded-xl hover:bg-muted text-primary font-bold text-sm transition-colors cursor-pointer"
                          onClick={() => {
                            setIsOpen(false);
                            setLocation(`/player/${myPlayerId}#TRAINING`);
                          }}
                        >
                          <User className="h-4 w-4" /> Personal Space
                        </button>
                        <button
                          className="w-full flex items-center gap-2 px-4 py-3 rounded-xl hover:bg-muted text-soft font-bold text-sm transition-colors cursor-pointer"
                          onClick={() => {
                            setIsOpen(false);
                            setLocation("/settings");
                          }}
                        >
                          <Settings className="h-4 w-4" /> Settings
                        </button>
                      </>
                    )}
                    <button
                      className="w-full flex items-center gap-2 px-4 py-3 rounded-xl hover:bg-danger/10 text-danger font-medium text-sm transition-colors cursor-pointer"
                      onClick={() => {
                        setIsOpen(false);
                        handleSignOut();
                      }}
                    >
                      <LogOut className="h-4 w-4" /> Sign Out
                    </button>
                  </div>
                ) : (
                  <div onClick={() => {
                    sessionStorage.setItem("return_url", location + window.location.search + window.location.hash);
                    setIsOpen(false);
                    setLocation("/join");
                  }} className="w-full">
                    <Button className="w-full flex items-center gap-2 justify-center bg-primary hover:bg-primary text-primary-foreground font-bold rounded-xl h-11 cursor-pointer mt-1">
                      <LogIn className="w-4 h-4" /> Sign In to your account
                    </Button>
                  </div>
                )}
              </div>
              </div>
            </div>
          </div>
        )}

      {/* ── Mobile Bottom Navigation Bar (outside nav to ensure fixed positioning) ─────────────────────────────── */}
      <div
        style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 16px)' }}
        className="lg:hidden fixed bottom-0 left-0 right-0 z-[9999] bg-background/95 backdrop-blur-lg border-t border-border flex justify-around items-end px-1 pt-1 shadow-[0_-4px_20px_color-mix(in_srgb,var(--scrim)_10%,transparent)] dark:shadow-[0_-4px_20px_color-mix(in_srgb,var(--scrim)_60%,transparent)]"
      >
              <BottomTab href="/" label="Home" icon={LayoutDashboard} active={isActive("/")} />
              <BottomTab
                href={eventsHref}
                label="Tournaments"
                icon={Trophy}
                active={isActive("/tournaments")}
                ariaLabel={liveCount > 0 ? `Tournaments${eventsLiveLabel}` : undefined}
                marker={liveCount > 0 ? (
                  <span className="absolute top-0.5 left-1/2 ml-1 pointer-events-none">
                    <LivePill />
                  </span>
                ) : null}
              />
              <BottomTab href="/players" label="Players" icon={Users} active={isActive("/players")} />
              <BottomTab
                href="/club"
                label="Club"
                icon={Globe}
                active={isActive("/club")}
                ariaLabel={showNewsDot ? "Club, new announcements" : undefined}
                marker={showNewsDot ? (
                  <span title="New announcements" className="absolute top-1 right-1.5 flex items-center justify-center">
                    <span className="w-2 h-2 bg-danger rounded-full border border-border" />
                  </span>
                ) : null}
              />

            <button
              onClick={() => setIsOpen(!isOpen)}
              aria-expanded={isOpen}
              aria-label={isOpen ? "Close menu" : "Open menu"}
              className={`relative flex-1 min-w-0 min-h-[48px] flex flex-col items-center justify-center pt-1.5 pb-1 px-0.5 cursor-pointer ${isOpen ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}
            >
              {isOpen ? <X className="w-5 h-5 mb-0.5" /> : <Menu className="w-5 h-5 mb-0.5" />}
              <span data-tab-label className="text-[11px] tracking-tight min-[390px]:text-xs min-[390px]:tracking-normal font-semibold whitespace-nowrap">Menu</span>
            </button>
          </div>


      {/* Global Search Modal */}
      {searchMounted && (
        <LazyOverlay>
          <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
        </LazyOverlay>
      )}

      {preferencesMounted && (
        <LazyOverlay>
          <PreferencesModal
            isOpen={isPreferencesOpen}
            onClose={() => setIsPreferencesOpen(false)}
          />
        </LazyOverlay>
      )}

      {notificationSettingsMounted && (
        <LazyOverlay>
          <NotificationSettingsModal
            open={isNotificationSettingsOpen}
            onOpenChange={setIsNotificationSettingsOpen}
          />
        </LazyOverlay>
      )}

      <ConfirmDialog
        open={signOutDialog.open}
        title="Sign Out"
        description={signOutDialog.message}
        confirmLabel="Sign Out"
        confirmVariant="danger"
        onConfirm={() => { setSignOutDialog(d => ({ ...d, open: false })); signOutDialog.onConfirm(); }}
        onCancel={() => setSignOutDialog(d => ({ ...d, open: false }))}
      />
      <AnimatePresence>
        {showHolidays && (
          <LazyOverlay>
            <HolidayCalendarModal onClose={() => setShowHolidays(false)} />
          </LazyOverlay>
        )}
      </AnimatePresence>
    </>
  );
}

/* ── Helpers ──────────────────────────────────────────────────────────────── */

/** Text "LIVE" pill for live tournament matches — distinct from the red announcements dot. */
function LivePill() {
  return (
    <span
      aria-hidden
      className="inline-flex items-center gap-0.5 rounded-full bg-live px-1 py-px text-[10px] font-black leading-none tracking-wider text-live-foreground shadow ring-1 ring-background"
    >
      <span className="w-1 h-1 rounded-full bg-foreground motion-safe:animate-pulse" />
      LIVE
    </span>
  );
}

/** One bottom-bar destination (phones). A link, not a button inside a link. */
function BottomTab({
  href,
  label,
  icon: Icon,
  active,
  ariaLabel,
  marker,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  ariaLabel?: string;
  marker?: ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-label={ariaLabel}
      aria-current={active ? "page" : undefined}
      className={`relative flex-1 min-w-0 min-h-[48px] flex flex-col items-center justify-center pt-1.5 pb-1 px-0.5 ${active ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}
    >
      <Icon strokeWidth={1.5} className="w-5 h-5 mb-0.5" aria-hidden />
      <span data-tab-label className="text-[11px] tracking-tight min-[390px]:text-xs min-[390px]:tracking-normal font-semibold whitespace-nowrap">{label}</span>
      {marker}
    </Link>
  );
}

function NavLink({
  href,
  label,
  isActive,
  badge,
  live,
  ariaLabel,
}: {
  href: string;
  label: string;
  isActive: boolean;
  badge?: number;
  live?: boolean;
  ariaLabel?: string;
}) {
  return (
    <Link href={href}>
      <button
        aria-label={ariaLabel}
        className={`relative px-3.5 py-2 rounded-lg text-sm font-semibold transition-all duration-200 cursor-pointer ${
          isActive
            ? "text-primary bg-primary/15 ring-1 ring-primary/25"
            : "text-soft hover:text-foreground hover:bg-muted/60"
        }`}
      >
        {label}
        {live && (
          <span className="absolute -top-1.5 -right-2 pointer-events-none">
            <LivePill />
          </span>
        )}
        {!!badge && (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-live text-[10px] font-black text-on-accent px-0.5 shadow ring-2 ring-background">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-live opacity-50" />
            {badge > 0 && <span className="relative">{badge}</span>}
          </span>
        )}
      </button>
    </Link>
  );
}

function MobileNavLink({
  href, label, isActive, onClick, badge,
}: { href: string; label: string; isActive: boolean; onClick: () => void; badge?: number }) {
  return (
    <Link href={href}>
      <button
        onClick={onClick}
        className={`w-full flex items-center justify-between px-4 py-3 rounded-xl text-sm font-semibold transition-colors duration-150 cursor-pointer ${
          isActive
            ? "text-primary bg-primary/15 ring-1 ring-primary/25"
            : "text-soft hover:bg-muted/60"
        }`}
      >
        <span>{label}</span>
        {!!badge && (
          <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-live/15 text-live text-xs font-black">
            <span className="w-1.5 h-1.5 rounded-full bg-danger animate-pulse" />
            {badge > 0 ? `${badge} LIVE` : "NEW"}
          </span>
        )}
      </button>
    </Link>
  );
}

