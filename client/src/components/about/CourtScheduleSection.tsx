import { useState, useEffect, useMemo, useRef } from "react";
import {
  X,
  Clock,
  CheckCircle2,
  Trash2,
  Edit2,
  Building2,
  AlertCircle,
  History,
  ChevronDown,
  ChevronUp,
  Search,
  Trophy,
} from "lucide-react";
import { hubService } from "@/services/hubService";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import type { CourtReservation, BookingDisplayItem } from "./courtSchedule.types";
import { useCourtScheduleData } from "./useCourtScheduleData";
import { CourtRulesModal } from "./CourtRulesModal";
import { DeleteBookingConfirmModal } from "./DeleteBookingConfirmModal";
import { CourtTimelineModal } from "./CourtTimelineModal";
import { CourtBookingModal } from "./CourtBookingModal";
import { CourtHistoryPanel } from "./CourtHistoryPanel";
import { CourtDetailsModal } from "./CourtDetailsModal";
import { CourtScheduleHeader } from "./CourtScheduleHeader";
import { CourtDateNavigator } from "./CourtDateNavigator";
import { CourtDayTimeline } from "./CourtDayTimeline";
import { CourtScheduleSummary } from "./CourtScheduleSummary";
import {
  buildQuickDays,
  buildTimelineGroups,
  computeCourtBookings,
  buildCourtStatusInfo,
  buildScheduleSummary,
} from "./courtSchedule.compute";
import { addDays, istDayKey, todayIST } from "@/lib/dates";

export type { CourtReservation, BookingDisplayItem };

export function CourtScheduleSection() {
  const { isAdmin, isMasterAdmin } = useAuth();
  const isAuthorizedAdmin = isAdmin || isMasterAdmin;

  // Today's date in IST (Asia/Kolkata)
  const todayStr = useMemo(() => todayIST(), []);

  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [selectedCourtDetails, setSelectedCourtDetails] = useState<number | null>(null);
  const [showAdminBookingModal, setShowAdminBookingModal] = useState(false);
  const [editingBookingId, setEditingBookingId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [historyTab, setHistoryTab] = useState<"upcoming" | "past" | "all">("upcoming");
  const [historySearch, setHistorySearch] = useState("");
  const [deleteConfirmBooking, setDeleteConfirmBooking] = useState<{
    id: string;
    title: string;
    date: string;
    courts: string[];
  } | null>(null);

  // Timeline view modal state
  const [showTimelineModal, setShowTimelineModal] = useState(false);
  const [timelineFilter, setTimelineFilter] = useState<"all" | "tournaments" | "holidays">("all");

  // Refs for horizontal date strip scrolling
  const dateStripRef = useRef<HTMLDivElement>(null);
  const modalDateStripRef = useRef<HTMLDivElement>(null);

  // Admin booking form state
  const [bookingTournament, setBookingTournament] = useState("");
  const [bookingDepartment, setBookingDepartment] = useState("");
  const [bookingDates, setBookingDates] = useState<string[]>([todayStr]);
  const [newDateInput, setNewDateInput] = useState<string>(todayStr);
  const [dateRangeStart, setDateRangeStart] = useState<string>(todayStr);
  const [dateRangeEnd, setDateRangeEnd] = useState<string>(todayStr);
  const [dateSelectionMode, setDateSelectionMode] = useState<"individual" | "range">("individual");
  const [bookingCourts, setBookingCourts] = useState<string[]>(["1"]);
  const [bookingSlot, setBookingSlot] = useState<string>("09:00-13:00");
  const [customStart, setCustomStart] = useState("09:00");
  const [customEnd, setCustomEnd] = useState("13:00");
  const [isSavingBooking, setIsSavingBooking] = useState(false);

  // Helper to compute consecutive dates from start to end
  const applyDateRange = (start: string, end: string) => {
    if (!start || !end) return;
    const dStart = istDayKey(start);
    const dEnd = istDayKey(end);
    if (!dStart || !dEnd || dStart > dEnd) return;
    const days: string[] = [];
    let current = dStart;
    let count = 0;
    while (current <= dEnd && count < 30) {
      days.push(current);
      current = addDays(current, 1);
      count++;
    }
    if (days.length > 0) {
      setBookingDates(days);
    }
  };

  // Court schedule data layer (matches, reservations, holidays + realtime).
  const { matches, reservations, setReservations, holidays } = useCourtScheduleData(selectedDate);

  const currentHoliday = useMemo(() => {
    return holidays.find((h) => h.date === selectedDate) || null;
  }, [holidays, selectedDate]);

  // Scrollable date strip spanning past 30 days to next 120 days (infinite left & right navigation)
  const quickDays = useMemo(() => {
    return buildQuickDays(holidays, reservations, matches);
  }, [holidays, reservations, matches]);

  const scrollToDate = (dateStr: string, smooth = true) => {
    if (!dateStripRef.current) return;
    const container = dateStripRef.current;
    const targetEl = container.querySelector(`[data-date="${dateStr}"]`) as HTMLElement | null;
    if (targetEl) {
      const containerRect = container.getBoundingClientRect();
      const targetRect = targetEl.getBoundingClientRect();
      const targetCenter = targetRect.left + targetRect.width / 2;
      const containerCenter = containerRect.left + containerRect.width / 2;
      const offsetDiff = targetCenter - containerCenter;

      container.scrollTo({
        left: container.scrollLeft + offsetDiff,
        behavior: smooth ? "smooth" : "auto",
      });
    }
  };

  const handleJumpToToday = () => {
    setSelectedDate(todayStr);
    scrollToDate(todayStr, true);
  };

  const scrollDateStrip = (direction: "left" | "right", isModal = false) => {
    const ref = isModal ? modalDateStripRef.current : dateStripRef.current;
    if (ref) {
      const amount = direction === "left" ? -300 : 300;
      ref.scrollBy({ left: amount, behavior: "smooth" });
    }
  };

  // Center selected date into view whenever selectedDate changes
  useEffect(() => {
    const timer = setTimeout(() => {
      scrollToDate(selectedDate, true);
    }, 30);
    return () => clearTimeout(timer);
  }, [selectedDate]);

  // Combined Chronological Timeline Groups (Month-by-Month) for Timeline Modal
  const timelineGroups = useMemo(() => {
    return buildTimelineGroups(reservations, holidays, timelineFilter);
  }, [reservations, holidays, timelineFilter]);

  // Compute all booked segments for a court on the selected date
  const getCourtBookings = (courtNum: number): BookingDisplayItem[] => {
    return computeCourtBookings(courtNum, matches, reservations, selectedDate);
  };

  // Helper to get formatted status text for a specific court
  const getCourtStatusInfo = (courtNum: number) => {
    return buildCourtStatusInfo(courtNum, currentHoliday, getCourtBookings);
  };

  // Dynamic status text for the bottom status bar
  const scheduleSummary = useMemo(() => {
    return buildScheduleSummary(currentHoliday, getCourtBookings);
  }, [matches, reservations, selectedDate, currentHoliday]);

  // All bookings history sorted by date descending (newest first)
  const allBookingsHistory = useMemo(() => {
    return [...reservations].sort((a, b) => {
      if (a.date !== b.date) {
        return b.date.localeCompare(a.date);
      }
      return a.start_time.localeCompare(b.start_time);
    });
  }, [reservations]);

  const upcomingCount = useMemo(() => {
    return allBookingsHistory.filter((item) => item.date >= todayStr).length;
  }, [allBookingsHistory, todayStr]);

  const pastCount = useMemo(() => {
    return allBookingsHistory.filter((item) => item.date < todayStr).length;
  }, [allBookingsHistory, todayStr]);

  const filteredHistory = useMemo(() => {
    return allBookingsHistory.filter((item) => {
      // Tab filter
      if (historyTab === "upcoming" && item.date < todayStr) return false;
      if (historyTab === "past" && item.date >= todayStr) return false;

      // Search filter
      if (historySearch.trim()) {
        const query = historySearch.toLowerCase().trim();
        const matchesName = item.tournament_name.toLowerCase().includes(query);
        const matchesDept = (item.department || "").toLowerCase().includes(query);
        const matchesDate = item.date.includes(query);
        const matchesCourts = item.courts.some(
          (c) => `c${c}`.includes(query) || `court ${c}`.includes(query)
        );
        return matchesName || matchesDept || matchesDate || matchesCourts;
      }
      return true;
    });
  }, [allBookingsHistory, historyTab, historySearch, todayStr]);

  // Open booking modal for adding or updating
  const handleOpenAddBooking = (courtPreset?: number) => {
    setEditingBookingId(null);
    setBookingTournament("");
    setBookingDepartment("");
    setBookingDates([selectedDate]);
    setNewDateInput(selectedDate);
    setDateRangeStart(selectedDate);
    setDateRangeEnd(selectedDate);
    setDateSelectionMode("individual");
    if (courtPreset) {
      setBookingCourts([String(courtPreset)]);
    } else {
      setBookingCourts(["1"]);
    }
    setBookingSlot("09:00-13:00");
    setCustomStart("09:00");
    setCustomEnd("13:00");
    setSelectedCourtDetails(null);
    setShowAdminBookingModal(true);
  };

  // Open booking modal to edit an existing reservation
  const handleEditBooking = (b: BookingDisplayItem) => {
    setEditingBookingId(b.id);
    setBookingTournament(b.title);
    setBookingDepartment(b.department || "");
    const initialDate = b.date || selectedDate;
    setBookingDates([initialDate]);
    setNewDateInput(initialDate);
    setDateRangeStart(initialDate);
    setDateRangeEnd(initialDate);
    setDateSelectionMode("individual");
    setBookingCourts(
      b.courts && b.courts.length > 0 ? b.courts : [String(selectedCourtDetails || "1")]
    );

    const slotMatch = `${b.startTimeStr}-${b.endTimeStr}`;
    if (["09:00-13:00", "13:00-17:00", "09:00-17:00"].includes(slotMatch)) {
      setBookingSlot(slotMatch);
    } else {
      setBookingSlot("custom");
      setCustomStart(b.startTimeStr);
      setCustomEnd(b.endTimeStr);
    }

    setSelectedCourtDetails(null);
    setShowAdminBookingModal(true);
  };

  // Admin: Save or Update Booking
  const handleSaveBooking = async () => {
    if (!bookingTournament.trim()) {
      toast.error("Please enter a Tournament or Event Name");
      return;
    }
    if (bookingDates.length === 0) {
      toast.error("Please select at least one date");
      return;
    }
    if (bookingCourts.length === 0) {
      toast.error("Please select at least one court");
      return;
    }

    let startTime = customStart;
    let endTime = customEnd;

    if (bookingSlot === "09:00-13:00") {
      startTime = "09:00";
      endTime = "13:00";
    } else if (bookingSlot === "13:00-17:00") {
      startTime = "13:00";
      endTime = "17:00";
    } else if (bookingSlot === "09:00-17:00") {
      startTime = "09:00";
      endTime = "17:00";
    }

    setIsSavingBooking(true);
    try {
      let nextReservations: CourtReservation[];

      if (editingBookingId) {
        // Edit existing: update first date on primary reservation, add extra dates as new reservations
        const primaryDate = bookingDates[0];
        const extraDates = bookingDates.slice(1);

        const updatedPrimary: CourtReservation = {
          id: editingBookingId,
          tournament_name: bookingTournament.trim(),
          department: bookingDepartment.trim() || undefined,
          date: primaryDate,
          courts: [...bookingCourts].sort(),
          start_time: startTime,
          end_time: endTime,
        };

        const extraReservations: CourtReservation[] = extraDates.map((dateItem, idx) => ({
          id: `res_${Date.now()}_${idx}`,
          tournament_name: bookingTournament.trim(),
          department: bookingDepartment.trim() || undefined,
          date: dateItem,
          courts: [...bookingCourts].sort(),
          start_time: startTime,
          end_time: endTime,
          created_at: new Date().toISOString(),
        }));

        nextReservations = reservations
          .map((r) => (r.id === editingBookingId ? updatedPrimary : r))
          .concat(extraReservations);
      } else {
        // Create new reservations for ALL selected dates
        const newReservations: CourtReservation[] = bookingDates.map((dateItem, idx) => ({
          id: `res_${Date.now()}_${idx}`,
          tournament_name: bookingTournament.trim(),
          department: bookingDepartment.trim() || undefined,
          date: dateItem,
          courts: [...bookingCourts].sort(),
          start_time: startTime,
          end_time: endTime,
          created_at: new Date().toISOString(),
        }));
        nextReservations = [...reservations, ...newReservations];
      }

      await hubService.saveCourtReservations(nextReservations as any);

      setReservations(nextReservations);
      toast.success(
        editingBookingId
          ? "Court booking updated successfully!"
          : `Court booking created for ${bookingDates.length} date${bookingDates.length > 1 ? "s" : ""}!`
      );
      setShowAdminBookingModal(false);
      setEditingBookingId(null);
      setBookingTournament("");
      setBookingDepartment("");
    } catch (err: any) {
      toast.error(err.message || "Failed to save booking");
    } finally {
      setIsSavingBooking(false);
    }
  };

  // Admin: Delete Reservation
  const handleDeleteReservation = async (reservationId: string) => {
    try {
      const nextReservations = reservations.filter((r) => r.id !== reservationId);
      await hubService.saveCourtReservations(nextReservations as any);

      setReservations(nextReservations);
      toast.success("Booking removed");
    } catch (err: any) {
      toast.error(err.message || "Failed to remove booking");
    }
  };

  return (
    <section className="py-5 sm:py-8 bg-card/60 border-t border-border">
      <style>{`
        .custom-picker-input::-webkit-calendar-picker-indicator {
          opacity: 0 !important;
          position: absolute !important;
          right: 0 !important;
          top: 0 !important;
          bottom: 0 !important;
          left: 0 !important;
          width: 100% !important;
          height: 100% !important;
          cursor: pointer !important;
        }
      `}</style>
      <div className="container mx-auto px-2.5 sm:px-4 max-w-6xl">
        <div className="rounded-3xl border border-border bg-card shadow-xl overflow-hidden">
          {/* Accent Header Bar */}
          <div className="h-1.5 bg-gradient-to-r from-success via-team to-info" />

          <div className="p-3.5 sm:p-7">
            {/* Top row: Title, Admin Add Booking & Booking Rules */}
            <CourtScheduleHeader
              isAuthorizedAdmin={isAuthorizedAdmin}
              handleOpenAddBooking={handleOpenAddBooking}
              setShowTimelineModal={setShowTimelineModal}
              setShowRulesModal={setShowRulesModal}
            />

            {/* Date Navigator Bar */}
            <CourtDateNavigator
              selectedDate={selectedDate}
              setSelectedDate={setSelectedDate}
              todayStr={todayStr}
              quickDays={quickDays}
              dateStripRef={dateStripRef}
              handleJumpToToday={handleJumpToToday}
              scrollDateStrip={scrollDateStrip}
              scrollToDate={scrollToDate}
            />

            {/* Holiday State Alert */}
            <CourtDayTimeline
              currentHoliday={currentHoliday}
              getCourtBookings={getCourtBookings}
              setSelectedCourtDetails={setSelectedCourtDetails}
            />

            {/* Dynamic Status Summary in Footer */}
            <CourtScheduleSummary scheduleSummary={scheduleSummary} />

            {/* ── BOOKING HISTORY SECTION (Collapsed by Default) ── */}
            <CourtHistoryPanel
              showHistory={showHistory}
              setShowHistory={setShowHistory}
              historyTab={historyTab}
              setHistoryTab={setHistoryTab}
              historySearch={historySearch}
              setHistorySearch={setHistorySearch}
              allBookingsHistory={allBookingsHistory}
              filteredHistoryBookings={filteredHistory}
              todayStr={todayStr}
              isAuthorizedAdmin={isAuthorizedAdmin}
              onOpenAddBooking={() => handleOpenAddBooking()}
              onEditBooking={handleEditBooking}
              onRequestDeleteBooking={setDeleteConfirmBooking}
            />
          </div>
        </div>
      </div>

      {/* ── COURT DETAILS POPUP MODAL (When clicking any court bar) ── */}
      <CourtDetailsModal
        selectedCourtDetails={selectedCourtDetails}
        onClose={() => setSelectedCourtDetails(null)}
        selectedDate={selectedDate}
        courtInfo={selectedCourtDetails !== null ? getCourtStatusInfo(selectedCourtDetails) : { isHoliday: false, isBooked: false, summary: '', detail: '' }}
        bookings={selectedCourtDetails !== null ? getCourtBookings(selectedCourtDetails) : []}
        isAuthorizedAdmin={isAuthorizedAdmin}
        onOpenAddBooking={handleOpenAddBooking}
        onEditBooking={handleEditBooking}
        onRequestDeleteBooking={setDeleteConfirmBooking}
      />

      {/* ── ADMIN BOOKING MODAL (Add / Update Booking) ── */}
      <CourtBookingModal
        isOpen={showAdminBookingModal}
        onClose={() => {
          setShowAdminBookingModal(false);
          setEditingBookingId(null);
        }}
        editingBookingId={editingBookingId}
        bookingTournament={bookingTournament}
        setBookingTournament={setBookingTournament}
        bookingDepartment={bookingDepartment}
        setBookingDepartment={setBookingDepartment}
        bookingDates={bookingDates}
        setBookingDates={setBookingDates}
        dateSelectionMode={dateSelectionMode}
        setDateSelectionMode={setDateSelectionMode}
        newDateInput={newDateInput}
        setNewDateInput={setNewDateInput}
        dateRangeStart={dateRangeStart}
        setDateRangeStart={setDateRangeStart}
        dateRangeEnd={dateRangeEnd}
        setDateRangeEnd={setDateRangeEnd}
        applyDateRange={applyDateRange}
        bookingCourts={bookingCourts}
        setBookingCourts={setBookingCourts}
        bookingSlot={bookingSlot}
        setBookingSlot={setBookingSlot}
        customStart={customStart}
        setCustomStart={setCustomStart}
        customEnd={customEnd}
        setCustomEnd={setCustomEnd}
        isSavingBooking={isSavingBooking}
        onSaveBooking={handleSaveBooking}
      />

      {/* ── BOOKING RULES POPUP / MODAL (Scrollable) ── */}
      <CourtRulesModal
        isOpen={showRulesModal}
        onClose={() => setShowRulesModal(false)}
      />

      {/* ── DELETE CONFIRMATION MODAL ── */}
      <DeleteBookingConfirmModal
        booking={deleteConfirmBooking}
        onCancel={() => setDeleteConfirmBooking(null)}
        onConfirm={(id) => {
          handleDeleteReservation(id);
          setDeleteConfirmBooking(null);
        }}
      />

      {/* ── VERTICAL TIMELINE MODAL (Bookings & Holidays by Month) ── */}
      <CourtTimelineModal
        isOpen={showTimelineModal}
        onClose={() => setShowTimelineModal(false)}
        timelineFilter={timelineFilter}
        setTimelineFilter={setTimelineFilter}
        reservationsCount={reservations.length}
        holidaysCount={holidays.length}
        timelineGroups={timelineGroups}
        onSelectDate={(date, formattedDate) => {
          setSelectedDate(date);
          setShowTimelineModal(false);
          toast.success(`Showing court schedule for ${formattedDate}`);
        }}
      />
    </section>
  );
}
