import { usePageMeta } from "@/hooks/usePageMeta";
import { MyMatchesTab } from "@/components/feed/MyMatchesTab";
import { PageHeader } from "@/components/ui/PageHeader";
import { Swords } from "lucide-react";
import { AlertsNudge } from "@/components/notifications/AlertsNudge";
import { useAuth } from "@/contexts/AuthContext";
import { CalendarFeedCard } from "@/components/calendar/CalendarFeedCard";

export default function MyMatchesPage() {
  const { session, profile } = useAuth();
  usePageMeta({
    title: "My Matches",
    description: "Your recent and upcoming matches.",
  });

  return (
    <>
      <PageHeader
        compact
        badge="Tournaments"
        badgeIcon={<Swords className="w-3.5 h-3.5 text-primary" />}
        title="My Matches"
        subtitle="Your live, upcoming and completed tournament matches."
      />
      <div className="container mx-auto px-4 py-6 max-w-4xl space-y-4">
        {/* Hidden once alerts are on, blocked, or dismissed (AlertsNudge). */}
        <AlertsNudge context="my_matches" signedIn={!!session} text="Get reminders before your matches and when you're called to court." />
        <MyMatchesTab />
        {/* Live calendar link (hidden until the calendar feed is set up on the server). */}
        <CalendarFeedCard playerId={profile?.id ?? null} />
      </div>
    </>
  );
}
