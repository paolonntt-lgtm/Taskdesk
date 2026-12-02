import React, { useEffect, useState } from "react";
import {
  View, Text, ScrollView, StyleSheet,
  TouchableOpacity, TextInput, ActivityIndicator,
  Alert, Platform, Modal, KeyboardAvoidingView, Pressable, BackHandler,
} from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Feather } from "@expo/vector-icons";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useColors } from "@/hooks/useColors";
import { radii } from "@/constants/colors";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiGet, apiPatch, apiPost, apiDelete, PRIORITY_COLORS } from "@/utils/api";
import * as DocumentPicker from "expo-document-picker";
import {
  getPendingTicketAttachments,
  getTicketAttachmentMimeType,
  isAllowedTicketAttachmentMimeType,
  getMaxTicketAttachmentSize,
  isTicketVideoCompressionError,
  processPendingTicketAttachments,
  replacePendingTicketAttachment,
  savePendingTicketAttachments,
  type PendingTicketAttachment,
} from "@/utils/pendingTicketAttachments";
import { useTicketStatuses } from "@/hooks/useTicketStatuses";
import * as Haptics from "expo-haptics";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { TicketEditModal } from "@/components/TicketEditModal";
import {
  getListTicketActivityQueryKey,
  useListUsers,
  useListTicketActivity,
} from "@workspace/api-client-react";
import {
  canEditTicketDetails,
  canViewTicketTrackedTime,
} from "@/utils/ticketDetailRules";
import { getTicketDetailBackHref } from "@/utils/ticketCreationNavigation";
import { formatTicketDeadlineParts } from "@/utils/ticketDeadline";

type RecurrenceFreq = "daily" | "weekly" | "monthly" | "yearly";
type ExpandedTool = "attachments" | "checklists" | "history" | "time";

interface Ticket {
  id: number; title: string; description: string;
  category: string; location: string; resource?: string;
  priority: string; status: string;
  dueAt?: string | null;
  assignedTo?: number | null;
  createdBy?: number;
  clientId?: number | null;
  createdAt: string; closedAt?: string;
  resolutionNote?: string | null;
  resolutionNoteAuthorName?: string | null;
  resolutionNoteAt?: string | null;
  workedMinutes?: number | null;
  timeTrackingEnabled?: boolean;
  timeTrackingBillable?: boolean;
  timeTrackingCompensationOverride?: boolean | null;
  canViewTimeTrackingSummary?: boolean;
  timeSessions?: Array<{ id: number; userName: string; durationMinutes: number; endedAt: string | null; clientBillable: boolean; collaboratorRecognizable: boolean }>;
  timeTrackingSummary?: { totalMinutes: number; clientBillableMinutes: number; collaboratorRecognizableMinutes: number; activeForCurrentUser: boolean };
  canChangeStatus?: boolean;
  creator: { name: string }; assignee?: { name: string } | null;
  client?: { id: number; name: string; alias?: string | null } | null;
  assignedToGroup?: string | null;
  commentCount: number;
  recurrenceRule?: { frequency: RecurrenceFreq; interval: number; dayOfWeek?: number | null; endDate?: string } | null;
  recurrenceNextAt?: string | null;
  scheduledAt?: string | null;
}
interface Comment {
  id: number; commentText: string; isInternal: boolean;
  author: { name: string }; createdAt: string;
}
interface MentionUser { id: number; name: string; isActive?: boolean; }
type MentionOption = { kind: "user"; id: number; name: string } | { kind: "group"; name: string };
interface TicketAttachment {
  fileName: string;
  fileSize: number;
  mimeType: string;
}

interface TimeSessionEdit {
  id: number;
  sessionId: number;
  collaboratorName: string;
  editedByName: string;
  editedAt: string;
  previousDurationMinutes: number;
  updatedDurationMinutes: number;
  previousClientBillable: boolean;
  updatedClientBillable: boolean;
  previousCollaboratorRecognizable: boolean;
  updatedCollaboratorRecognizable: boolean;
}

type UploadUrlResponse = { uploadURL: string; objectPath: string };

function formatWorkedDuration(total: number, lang: string): string {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (lang === "it") {
    if (hours === 0) return `${minutes} minuti`;
    if (minutes === 0) return `${hours} ${hours === 1 ? "ora" : "ore"}`;
    return `${hours} ${hours === 1 ? "ora" : "ore"} e ${minutes} minuti`;
  }
  if (hours === 0) return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  if (minutes === 0) return `${hours} ${hours === 1 ? "hour" : "hours"}`;
  return `${hours} ${hours === 1 ? "hour" : "hours"} and ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}

export default function TicketDetailScreen() {
  const colors = useColors();
  const { user } = useAuth();
  const { t, lang } = useLanguage();
  const { statuses: orgStatuses, isClosedKey, getLabelForKey } = useTicketStatuses();
  const { id, returnTo } = useLocalSearchParams<{ id: string; returnTo?: string | string[] }>();
  const qc = useQueryClient();
  const s = styles(colors);
  const ticketListBackHref = getTicketDetailBackHref(returnTo);
  const handleBack = () => {
    if (ticketListBackHref) {
      router.dismissTo(ticketListBackHref);
      return;
    }
    router.back();
  };
  const stackScreen = (
    <Stack.Screen
      options={{
        headerBackVisible: !ticketListBackHref,
        headerBackTitle: "",
        gestureEnabled: !ticketListBackHref,
        headerStyle: { backgroundColor: colors.primary },
        headerTintColor: colors.primaryForeground,
        headerShadowVisible: false,
        headerTitle: t.ticketDetail.screenTitle,
        headerTitleStyle: {
          color: colors.primaryForeground,
          fontFamily: "Inter_600SemiBold",
          fontSize: 14,
        },
        headerRight: () => (
          <Text style={s.headerBrand}>{t.ticketDetail.screenBrand}</Text>
        ),
        headerLeft: ticketListBackHref
          ? () => (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t.ticketDetail.goBack}
                testID="ticket-detail-back-to-list"
                onPress={handleBack}
                style={s.headerBackButton}
              >
                <Feather name="chevron-left" size={22} color={colors.primaryForeground} />
              </TouchableOpacity>
            )
          : undefined,
      }}
    />
  );
  useEffect(() => {
    if (!ticketListBackHref || Platform.OS !== "android") return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      router.dismissTo(ticketListBackHref);
      return true;
    });
    return () => subscription.remove();
  }, [ticketListBackHref]);
  const organizationSettingsQuery = useQuery({
    queryKey: ["mobile-organization-settings", user?.organizationId],
    queryFn: () => apiGet<{ workedTimeEnabled?: boolean; timeTrackingModuleEnabled?: boolean }>("/settings/organization"),
    enabled: user?.organizationId != null,
  });
  const workedTimeEnabled = organizationSettingsQuery.isSuccess &&
    organizationSettingsQuery.data?.workedTimeEnabled !== false;
  const timeTrackingModuleEnabled = organizationSettingsQuery.data?.timeTrackingModuleEnabled === true;

  const [comment, setComment] = useState("");
  const [commentCursor, setCommentCursor] = useState(0);
  const [mentionStart, setMentionStart] = useState<number | null>(null);
  const [mentionQuery, setMentionQuery] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showAdditionalDetails, setShowAdditionalDetails] = useState(false);
  const [expandedTool, setExpandedTool] = useState<ExpandedTool | null>(null);
  const [fieldPicker, setFieldPicker] = useState<"status" | "priority" | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<PendingTicketAttachment[]>([]);
  const [retryingAttachments, setRetryingAttachments] = useState(false);
  const [replacingAttachmentIndex, setReplacingAttachmentIndex] = useState<number | null>(null);

  const [resolutionModal, setResolutionModal] = useState(false);
  const [editingResolutionNote, setEditingResolutionNote] = useState(false);
  const [editModal, setEditModal] = useState(false);
  const [resolutionNote, setResolutionNote] = useState("");
  const [pendingResolutionStatus, setPendingResolutionStatus] = useState<string | null>(null);
  const [workedHours, setWorkedHours] = useState("");
  const [workedMinutes, setWorkedMinutes] = useState("");
  const [workedTimeError, setWorkedTimeError] = useState(false);
  const [resolving, setResolving] = useState(false);

  // Recurrence modal state
  const [recurrenceModal, setRecurrenceModal] = useState(false);
  const [recurrenceFreq, setRecurrenceFreq] = useState<RecurrenceFreq>("weekly");
  const [recurrenceInterval, setRecurrenceInterval] = useState(1);
  const [recurrenceDayOfWeek, setRecurrenceDayOfWeek] = useState(new Date().getDay());
  const [recurrenceEndDate, setRecurrenceEndDate] = useState("");
  const [recurrenceSaving, setRecurrenceSaving] = useState(false);

  // Clone modal state
  const [cloneModal, setCloneModal] = useState(false);
  const [cloneScheduledAt, setCloneScheduledAt] = useState("");
  const [cloneSaving, setCloneSaving] = useState(false);

  const [newChecklistTitle, setNewChecklistTitle] = useState("");
  const [addingChecklist, setAddingChecklist] = useState(false);
  const [savingChecklist, setSavingChecklist] = useState(false);
  const [newItemTexts, setNewItemTexts] = useState<Record<number, string>>({});
  const [addingItemFor, setAddingItemFor] = useState<number | null>(null);
  const [savingItem, setSavingItem] = useState(false);
  const [togglingItem, setTogglingItem] = useState<number | null>(null);
  const [checklistsExpanded, setChecklistsExpanded] = useState<Record<number, boolean>>({});
  const [editingItem, setEditingItem] = useState<{ clId: number; itemId: number; text: string } | null>(null);
  const [savingEditItem, setSavingEditItem] = useState(false);
  const [reorderingItem, setReorderingItem] = useState<number | null>(null);

  const { data: ticket, isLoading, refetch: refetchTicket } = useQuery({
    queryKey: ["ticket", id],
    queryFn: () => apiGet<Ticket>(`/tickets/${id}`),
    enabled: !!id,
  });
  const ticketActivityQuery = useListTicketActivity(Number(id), {
    query: {
      enabled: !!id,
      queryKey: getListTicketActivityQueryKey(Number(id)),
    },
  });

  const timeSessionEditsQuery = useQuery({
    queryKey: ["ticket-time-session-edits", id],
    queryFn: () => apiGet<TimeSessionEdit[]>(`/tickets/${id}/time-session-edits`),
    enabled: user?.role === "admin" &&
      !!id &&
      timeTrackingModuleEnabled &&
      ticket?.timeTrackingEnabled === true,
  });

  useEffect(() => {
    let isCurrent = true;
    setPendingAttachments([]);
    getPendingTicketAttachments(id)
      .then((attachments) => {
        if (isCurrent) setPendingAttachments(attachments);
      })
      .catch(() => {
        if (isCurrent) {
          Alert.alert(t.ticketDetail.error, t.ticketDetail.pendingAttachmentsLoadError);
        }
      });
    return () => {
      isCurrent = false;
    };
  }, [id, t.ticketDetail.error, t.ticketDetail.pendingAttachmentsLoadError]);

  const { data: comments = [], refetch: refetchComments } = useQuery({
    queryKey: ["ticket-comments", id],
    queryFn: () => apiGet<Comment[]>(`/tickets/${id}/comments`),
    enabled: !!id,
  });
  const mentionUsersQuery = useListUsers<MentionUser[]>(undefined, {
    query: {
      queryKey: ["ticket-mention-users", user?.organizationId],
      enabled: mentionStart !== null && user?.organizationId != null,
    },
  });
  const mentionGroupsQuery = useQuery({
    queryKey: ["ticket-mention-groups", user?.organizationId],
    queryFn: () => apiGet<{ value: string[] }>("/settings/groups"),
    enabled: mentionStart !== null && user?.organizationId != null,
  });
  const mentionOptions = React.useMemo<MentionOption[]>(() => {
    const query = mentionQuery.trim().toLocaleLowerCase();
    const users: MentionOption[] = (mentionUsersQuery.data ?? [])
      .filter((mentionUser) => mentionUser.isActive !== false)
      .filter((mentionUser) => mentionUser.name.toLocaleLowerCase().includes(query))
      .map((mentionUser) => ({ kind: "user", id: mentionUser.id, name: mentionUser.name }));
    const groups: MentionOption[] = (mentionGroupsQuery.data?.value ?? [])
      .filter((name) => name.toLocaleLowerCase().includes(query))
      .map((name) => ({ kind: "group", name }));
    return [...users, ...groups].slice(0, 6);
  }, [mentionUsersQuery.data, mentionGroupsQuery.data, mentionQuery]);
  const mentionLoading = mentionUsersQuery.isLoading || mentionGroupsQuery.isLoading;
  const updateMentionQuery = (value: string, cursor: number) => {
    const match = value.slice(0, cursor).match(/@([^\s@#]*)$/);
    if (!match) {
      setMentionStart(null);
      setMentionQuery("");
      return;
    }
    setMentionStart(cursor - match[0].length);
    setMentionQuery(match[1]);
  };
  const changeComment = (value: string) => {
    const cursor = commentCursor >= comment.length ? value.length : Math.min(commentCursor, value.length);
    setComment(value);
    setCommentCursor(cursor);
    updateMentionQuery(value, cursor);
  };
  const selectMention = (option: MentionOption) => {
    if (mentionStart === null) return;
    const tag = `@[${option.name}] `;
    const nextComment = `${comment.slice(0, mentionStart)}${tag}${comment.slice(commentCursor)}`;
    const nextCursor = mentionStart + tag.length;
    setComment(nextComment);
    setCommentCursor(nextCursor);
    setMentionStart(null);
    setMentionQuery("");
  };

  interface ChecklistItemType { id: number; text: string; checked: boolean; position: number; }
  interface ChecklistType { id: number; title: string; items: ChecklistItemType[]; position: number; }

  const { data: checklists = [], refetch: refetchChecklists } = useQuery({
    queryKey: ["ticket-checklists", id],
    queryFn: () => apiGet<ChecklistType[]>(`/tickets/${id}/checklists`),
    enabled: !!id,
  });

  const handleCreateChecklist = async () => {
    if (!newChecklistTitle.trim()) return;
    setSavingChecklist(true);
    try {
      await apiPost(`/tickets/${id}/checklists`, { title: newChecklistTitle.trim() });
      setNewChecklistTitle("");
      setAddingChecklist(false);
      refetchChecklists();
    } catch (e: any) {
      Alert.alert(t.checklist.deleteChecklist, e.message ?? t.checklist.itemError);
    } finally {
      setSavingChecklist(false);
    }
  };

  const handleDeleteChecklist = async (clId: number) => {
    Alert.alert(
      t.checklist.deleteChecklist,
      t.checklist.deleteChecklistConfirm,
      [
        { text: t.checklist.cancel, style: "cancel" },
        {
          text: t.checklist.deleteChecklistAction,
          style: "destructive",
          onPress: async () => {
            try {
              await apiDelete(`/tickets/${id}/checklists/${clId}`);
              refetchChecklists();
            } catch {
              Alert.alert(t.checklist.deleteChecklist, t.checklist.itemError);
            }
          },
        },
      ]
    );
  };

  const handleToggleItem = async (clId: number, itemId: number, checked: boolean) => {
    setTogglingItem(itemId);
    try {
      await apiPatch(`/tickets/${id}/checklists/${clId}/items/${itemId}`, { checked: !checked });
      refetchChecklists();
    } catch {
      Alert.alert(t.checklist.deleteChecklist, t.checklist.itemError);
    } finally {
      setTogglingItem(null);
    }
  };

  const handleAddItem = async (clId: number) => {
    const text = newItemTexts[clId]?.trim();
    if (!text) return;
    setSavingItem(true);
    try {
      await apiPost(`/tickets/${id}/checklists/${clId}/items`, { text });
      setNewItemTexts((prev) => ({ ...prev, [clId]: "" }));
      setAddingItemFor(null);
      refetchChecklists();
    } catch {
      Alert.alert(t.checklist.deleteChecklist, t.checklist.itemError);
    } finally {
      setSavingItem(false);
    }
  };

  const handleDeleteItem = async (clId: number, itemId: number) => {
    try {
      await apiDelete(`/tickets/${id}/checklists/${clId}/items/${itemId}`);
      refetchChecklists();
    } catch {
      Alert.alert(t.checklist.deleteChecklist, t.checklist.itemError);
    }
  };

  const handleSaveEditItem = async () => {
    if (!editingItem || !editingItem.text.trim()) return;
    setSavingEditItem(true);
    try {
      await apiPatch(`/tickets/${id}/checklists/${editingItem.clId}/items/${editingItem.itemId}`, { text: editingItem.text.trim() });
      setEditingItem(null);
      refetchChecklists();
    } catch {
      Alert.alert(t.checklist.deleteChecklist, t.checklist.itemError);
    } finally {
      setSavingEditItem(false);
    }
  };

  const handleReorderItem = async (clId: number, itemId: number, direction: 'up' | 'down', items: Array<{ id: number; position: number }>) => {
    const sorted = [...items].sort((a, b) => a.position - b.position);
    const idx = sorted.findIndex((i) => i.id === itemId);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= sorted.length) return;
    const current = sorted[idx];
    const neighbor = sorted[swapIdx];
    setReorderingItem(itemId);
    try {
      await Promise.all([
        apiPatch(`/tickets/${id}/checklists/${clId}/items/${current.id}`, { position: neighbor.position }),
        apiPatch(`/tickets/${id}/checklists/${clId}/items/${neighbor.id}`, { position: current.position }),
      ]);
      refetchChecklists();
    } catch {
      Alert.alert(t.checklist.deleteChecklist, t.checklist.itemError);
    } finally {
      setReorderingItem(null);
    }
  };

  const handleStatusChange = async (status: string) => {
    if (!ticket || ticket.status === status) return;
    if (isClosedKey(status) && !isClosedKey(ticket.status)) {
      setEditingResolutionNote(false);
      setPendingResolutionStatus(status);
      setResolutionNote("");
      setWorkedHours(ticket.workedMinutes == null ? "" : String(Math.floor(ticket.workedMinutes / 60)));
      setWorkedMinutes(ticket.workedMinutes == null ? "" : String(ticket.workedMinutes % 60));
      setWorkedTimeError(false);
      setResolutionModal(true);
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      await apiPatch(`/tickets/${id}`, { status });
      qc.invalidateQueries({ queryKey: ["ticket", id] });
      qc.invalidateQueries({ queryKey: ["tickets"] });
      qc.invalidateQueries({ queryKey: ["dashboard-stats"] });
    } catch (e: any) {
      const activeTicket = e?.data?.activeTicket;
      const message = e?.data?.error === "TIMER_ALREADY_ACTIVE"
        ? `${t.ticketDetail.timerAlreadyActive}${activeTicket ? ` #${activeTicket.ticketNumber ?? activeTicket.id}: ${activeTicket.title}` : ""}`
        : e.message;
      Alert.alert(t.ticketDetail.error, message);
    }
  };

  const handlePriorityChange = async (priority: string) => {
    if (!ticket || ticket.priority === priority) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      await apiPatch(`/tickets/${id}`, { priority });
      qc.invalidateQueries({ queryKey: ["ticket", id] });
      qc.invalidateQueries({ queryKey: getListTicketActivityQueryKey(Number(id)) });
      qc.invalidateQueries({ queryKey: ["tickets"] });
      qc.invalidateQueries({ queryKey: ["dashboard-stats"] });
    } catch (e: any) {
      Alert.alert(t.ticketDetail.error, e.message);
    }
  };

  const confirmResolved = async (note: string) => {
    const hours = workedHours.trim() ? Number(workedHours) : 0;
    const minutes = workedMinutes.trim() ? Number(workedMinutes) : 0;
    if (workedTimeEnabled && canEditWorkedMinutes && (
      (workedHours.trim() || workedMinutes.trim()) &&
      (!Number.isInteger(hours) || hours < 0 || !Number.isInteger(minutes) || minutes < 0 || minutes > 59)
    )) {
      setWorkedTimeError(true);
      return;
    }
    const totalWorkedMinutes = workedHours.trim() || workedMinutes.trim() ? hours * 60 + minutes : null;
    setResolving(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const closedStatusKey = pendingResolutionStatus ?? orgStatuses.find((s) => s.isClosed)?.key ?? "resolved";
    try {
      await apiPatch(`/tickets/${id}`, {
        status: closedStatusKey,
        resolutionNote: note || null,
        ...(workedTimeEnabled && canEditWorkedMinutes ? { workedMinutes: totalWorkedMinutes } : {}),
      });
      qc.invalidateQueries({ queryKey: ["ticket", id] });
      qc.invalidateQueries({ queryKey: ["tickets"] });
      qc.invalidateQueries({ queryKey: ["dashboard-stats"] });
      setResolutionModal(false);
      setPendingResolutionStatus(null);
    } catch (e: any) {
      Alert.alert(t.ticketDetail.error, e.message);
    } finally {
      setResolving(false);
    }
  };

  const saveResolutionNote = async () => {
    if (!ticket) return;
    setResolving(true);
    try {
      await apiPatch(`/tickets/${id}`, { resolutionNote: resolutionNote.trim() || null });
      await qc.invalidateQueries({ queryKey: ["ticket", id] });
      setResolutionModal(false);
      setEditingResolutionNote(false);
    } catch (e: any) {
      Alert.alert(t.ticketDetail.error, e.message);
    } finally {
      setResolving(false);
    }
  };

  const openResolutionNoteEditor = () => {
    setResolutionNote(ticket?.resolutionNote ?? "");
    setEditingResolutionNote(true);
    setResolutionModal(true);
  };

  const openRecurrenceModal = () => {
    if (ticket?.recurrenceRule) {
      setRecurrenceFreq(ticket.recurrenceRule.frequency ?? "weekly");
      setRecurrenceInterval(ticket.recurrenceRule.interval ?? 1);
      setRecurrenceDayOfWeek(ticket.recurrenceRule.dayOfWeek ?? new Date(ticket.createdAt).getDay());
      setRecurrenceEndDate(ticket.recurrenceRule.endDate ? ticket.recurrenceRule.endDate.slice(0, 10) : "");
    } else {
      setRecurrenceFreq("weekly");
      setRecurrenceInterval(1);
      setRecurrenceDayOfWeek(new Date(ticket?.createdAt ?? new Date()).getDay());
      setRecurrenceEndDate("");
    }
    setRecurrenceModal(true);
  };

  const handleRecurrenceSave = async () => {
    if (!ticket) return;
    setRecurrenceSaving(true);
    try {
      await apiPatch(`/tickets/${id}/recurrence`, {
        frequency: recurrenceFreq,
        interval: recurrenceInterval,
        ...(recurrenceFreq === "weekly" ? { dayOfWeek: recurrenceDayOfWeek } : {}),
        ...(recurrenceEndDate ? { endDate: recurrenceEndDate } : {}),
      });
      qc.invalidateQueries({ queryKey: ["ticket", id] });
      setRecurrenceModal(false);
    } catch (e: any) {
      Alert.alert(t.ticketDetail.error, e.message || t.ticketDetail.recurrenceSetError);
    } finally {
      setRecurrenceSaving(false);
    }
  };

  const handleRecurrenceRemove = async () => {
    setRecurrenceSaving(true);
    try {
      await apiDelete(`/tickets/${id}/recurrence`);
      qc.invalidateQueries({ queryKey: ["ticket", id] });
      setRecurrenceModal(false);
    } catch (e: any) {
      Alert.alert(t.ticketDetail.error, e.message || t.ticketDetail.recurrenceRemoveError);
    } finally {
      setRecurrenceSaving(false);
    }
  };

  const handleClone = async () => {
    if (!ticket) return;
    setCloneSaving(true);
    try {
      const cloned = await apiPost<{ id: number }>(`/tickets/${id}/clone`, {
        ...(cloneScheduledAt ? { scheduledAt: new Date(cloneScheduledAt).toISOString() } : {}),
      });
      qc.invalidateQueries({ queryKey: ["tickets"] });
      setCloneModal(false);
      Alert.alert(
        t.ticketDetail.duplicateDialogTitle,
        lang === "en" ? `Ticket #${cloned.id} created.` : `Pratica #${cloned.id} creata.`,
        [
          { text: t.ticketDetail.cancel, style: "cancel" },
          { text: lang === "en" ? "Open" : "Apri", onPress: () => router.replace(`/ticket/${cloned.id}` as any) },
        ]
      );
    } catch (e: any) {
      Alert.alert(t.ticketDetail.error, e.message || t.ticketDetail.duplicateError);
    } finally {
      setCloneSaving(false);
    }
  };

  const handleComment = async () => {
    if (!comment.trim()) return;
    setSubmitting(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      await apiPost(`/tickets/${id}/comments`, { commentText: comment.trim() });
      setComment("");
      setCommentCursor(0);
      setMentionStart(null);
      setMentionQuery("");
      refetchComments();
      qc.invalidateQueries({ queryKey: ["ticket", id] });
    } catch (e: any) {
      const msg = e?.error || e?.message || "Errore durante l'invio del commento";
      Alert.alert(t.ticketDetail.error, msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryAttachments = async () => {
    if (!id || pendingAttachments.length === 0 || retryingAttachments || replacingAttachmentIndex !== null) return;
    setRetryingAttachments(true);
    try {
      const savedAttachments = await apiGet<TicketAttachment[]>(`/tickets/${id}/attachments`);
      await processPendingTicketAttachments({
        attachments: pendingAttachments,
        registeredAttachments: savedAttachments,
        persistRemaining: (remaining) => savePendingTicketAttachments(id, remaining),
        onRemainingChange: setPendingAttachments,
        upload: async (pending) => {
          const mimeType = pending.mimeType || "application/octet-stream";
          const upload = await apiPost<UploadUrlResponse>("/storage/uploads/request-url", {
            name: pending.name,
            size: pending.size ?? 0,
            contentType: mimeType,
          });
          const localFileResponse = await fetch(pending.uri);
          if (!localFileResponse.ok) throw new Error(t.ticketDetail.pendingAttachmentFileUnavailable);
          const uploadResponse = await fetch(upload.uploadURL, {
            method: "PUT",
            headers: { "Content-Type": mimeType },
            body: await localFileResponse.blob(),
          });
          if (!uploadResponse.ok) throw new Error(t.newTicket.uploadFileError);
          await apiPost(`/tickets/${id}/attachments`, {
            objectPath: upload.objectPath,
            fileName: pending.name,
            fileSize: pending.size ?? 0,
            mimeType,
            commentId: null,
          });
        },
      });
      qc.invalidateQueries({ queryKey: ["ticket-attachments", id] });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error: any) {
      Alert.alert(
        t.ticketDetail.error,
        isTicketVideoCompressionError(error)
          ? t.newTicket.videoCompressionError
          : error?.message || t.ticketDetail.pendingAttachmentsRetryError,
      );
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setRetryingAttachments(false);
    }
  };

  const handleReplacePendingAttachment = async (index: number) => {
    if (!id || retryingAttachments || replacingAttachmentIndex !== null) return;
    setReplacingAttachmentIndex(index);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: "*/*",
        multiple: false,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;

      const asset = result.assets[0];
      if (!asset) return;
      const mimeType = getTicketAttachmentMimeType(asset.name, asset.mimeType);
      if (asset.size != null && asset.size > getMaxTicketAttachmentSize(mimeType)) {
        Alert.alert(
          mimeType.startsWith("video/") ? t.newTicket.attachmentVideoTooLarge : t.newTicket.attachmentTooLarge,
          asset.name,
        );
        return;
      }

      if (!isAllowedTicketAttachmentMimeType(mimeType)) {
        Alert.alert(t.newTicket.attachmentTypeNotAllowed, asset.name);
        return;
      }

      const updated = await replacePendingTicketAttachment(id, index, {
        name: asset.name,
        uri: asset.uri,
        size: asset.size ?? null,
        mimeType,
      });
      setPendingAttachments(updated);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {
      Alert.alert(t.ticketDetail.error, t.newTicket.attachmentPickError);
    } finally {
      setReplacingAttachmentIndex(null);
    }
  };

  const formatDateTime = (d: string) =>
    new Date(d).toLocaleString(lang === "en" ? "en-GB" : "it-IT", {
      day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
  const resolutionRecordedAt = ticket?.resolutionNoteAt &&
    Number.isFinite(Date.parse(ticket.resolutionNoteAt))
    ? formatDateTime(ticket.resolutionNoteAt)
    : null;
  const resolutionMetadata = [
    ticket?.resolutionNoteAuthorName?.trim()
      ? `${t.ticketDetail.resolutionRecordedBy} ${ticket.resolutionNoteAuthorName.trim()}`
      : null,
    resolutionRecordedAt,
  ].filter(Boolean).join(" · ");

  if (isLoading) {
    return (
      <>
        {stackScreen}
        <View style={s.center}>
          <ActivityIndicator color={colors.primary} size="large" />
        </View>
      </>
    );
  }
  if (!ticket) {
    return (
      <>
        {stackScreen}
        <View style={s.center}>
          <Feather name="alert-circle" size={32} color={colors.destructive} />
          <Text style={s.errorText}>{t.ticketDetail.notFound}</Text>
          <TouchableOpacity onPress={handleBack} style={s.backBtn}>
            <Text style={s.backBtnText}>{t.ticketDetail.goBack}</Text>
          </TouchableOpacity>
        </View>
      </>
    );
  }

  const isAdmin = user?.role === "admin";
  const canEditResolutionNote = ticket.timeTrackingEnabled
    ? isAdmin || ticket.assignedTo === user?.id
    : Boolean(user);
  const canEditTicket = canEditTicketDetails({
    isAdmin,
    createdBy: ticket.createdBy,
    currentUserId: user?.id,
    canChangeStatus: user?.groupPermissions?.includes("change_status") === true,
  });
  const canEditWorkedMinutes =
    isAdmin ||
    ticket.assignedTo === user?.id ||
    user?.groupPermissions?.includes("change_status") === true;
  const firstWaitingStatusKey = orgStatuses.find((status) =>
    /waiting|attesa/i.test(`${status.key} ${status.label}`),
  )?.key;
  const visibleStatuses = timeTrackingModuleEnabled && ticket.timeTrackingEnabled
    ? orgStatuses.filter((status) =>
        status.key === "in_progress" ||
        status.key === firstWaitingStatusKey ||
        isClosedKey(status.key),
      )
    : orgStatuses;
  const priorityColor = PRIORITY_COLORS[ticket.priority] ?? colors.muted;
  const currentStatus = orgStatuses.find((status) => status.key === ticket.status);
  const currentStatusLabel = currentStatus?.label ?? t.status[ticket.status] ?? ticket.status;
  const currentStatusColor = currentStatus?.color || (isClosedKey(ticket.status) ? colors.success : colors.primary);
  const deadline = formatTicketDeadlineParts(ticket.dueAt, lang);
  const deadlineText = deadline
    ? deadline.expired
      ? t.ticketDetail.dueAtExpired(deadline.date, deadline.time)
      : t.ticketDetail.dueAtUpcoming(deadline.date, deadline.time)
    : null;

  const primaryMetaRows = [
    { label: t.ticketDetail.category, value: ticket.category },
    ...(ticket.location ? [{ label: t.ticketDetail.location, value: ticket.location }] : []),
    ...(deadlineText ? [{ label: t.ticketDetail.dueAtLabel, value: deadlineText }] : []),
  ];
  const additionalMetaRows = [
    { label: t.ticketDetail.createdBy, value: ticket.creator?.name ?? "–" },
    {
      label: t.ticketDetail.assignedTo,
      value: ticket.assignedToGroup
        ? `${t.ticketDetail.group}: ${ticket.assignedToGroup}`
        : ticket.assignee?.name ?? t.ticketDetail.unassigned,
    },
    ...(ticket.client?.name ? [{ label: t.newTicket.client, value: ticket.client.name }] : []),
    ...(ticket.resource ? [{ label: t.ticketDetail.resource, value: ticket.resource }] : []),
    ...(workedTimeEnabled && ticket.workedMinutes != null ? [{ label: t.ticketDetail.workedTime, value: formatWorkedDuration(ticket.workedMinutes, lang) }] : []),
  ];
  const canViewTrackedTime = canViewTicketTrackedTime({
    organizationTrackingEnabled: timeTrackingModuleEnabled,
    ticketTrackingEnabled: ticket.timeTrackingEnabled === true,
    canViewSummary: ticket.canViewTimeTrackingSummary === true,
    isAdmin,
  });

  return (
    <>
      {stackScreen}
      <KeyboardAwareScrollView
        style={s.root}
        contentContainerStyle={[s.content, { paddingBottom: Platform.OS === "web" ? 100 : 24 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        bottomOffset={16}
      >
        <View pointerEvents="none" style={s.screenGlowTop} />
        <View pointerEvents="none" style={s.screenGlowSide} />
        <View style={s.ticketHeroCard}>
          <View style={s.heroHeader} testID="ticket-hero-header">
            <View style={s.heroAccent}>
              <View style={s.heroAccentPrimary} />
              <View style={s.heroAccentSecondary} />
            </View>
            <View style={s.heroEyebrowRow} testID="ticket-header-details">
              <Text style={s.ticketId} testID="ticket-id">Ticket #{ticket.id}</Text>
              <View style={s.ticketOpenedAt} testID="ticket-opened-at">
                <Feather name="clock" size={12} color={colors.primary} />
                <Text style={s.ticketOpenedAtText} numberOfLines={2} testID="ticket-opened-at-text">
                  {t.ticketDetail.openedAt} {formatDateTime(ticket.createdAt)}
                </Text>
              </View>
              {canEditTicket && (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={t.ticketDetail.editTicket}
                  testID="edit-ticket-button"
                  onPress={() => setEditModal(true)}
                  style={s.heroEditButton}
                >
                  <Feather name="edit-2" size={15} color={colors.primary} />
                  <Text style={s.heroEditText} testID="edit-ticket-label">{t.ticketDetail.editActionShort}</Text>
                </TouchableOpacity>
              )}
            </View>
            <Text style={s.title} testID="ticket-title">{ticket.title}</Text>
          </View>

          <View style={s.primaryMetaCard} testID="ticket-primary-details">
            <View style={s.heroControls}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`${t.ticketDetail.status}: ${currentStatusLabel}`}
                accessibilityState={{ expanded: fieldPicker === "status" }}
                testID="ticket-status-picker"
                onPress={() => setFieldPicker("status")}
                style={s.heroFieldButton}
              >
              <Text style={s.heroFieldLabel}>{t.ticketDetail.statusFieldCaption}</Text>
                <View style={s.heroFieldValueRow}>
                <Feather
                  name={isClosedKey(ticket.status) ? "check-circle" : "circle"}
                  size={14}
                  color={currentStatusColor}
                />
                  <Text style={s.heroFieldValue} numberOfLines={2} testID="ticket-status-value">
                    {currentStatusLabel}
                  </Text>
                  <Feather name="chevron-down" size={15} color={colors.primary} />
                </View>
              <Text style={s.heroFieldHint} numberOfLines={2}>{t.ticketDetail.statusPermissionHint}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`${t.ticketDetail.priority}: ${t.priority[ticket.priority] ?? ticket.priority}`}
                accessibilityState={{ expanded: fieldPicker === "priority" }}
                testID="ticket-priority-picker"
                onPress={() => setFieldPicker("priority")}
                style={[s.heroFieldButton, s.heroPriorityButton, { borderLeftColor: priorityColor }]}
              >
                <Text style={s.heroFieldLabel}>{t.ticketDetail.priorityFieldCaption}</Text>
                <View style={s.heroFieldValueRow}>
                  <Text style={s.heroFieldValue} numberOfLines={2} testID="ticket-priority-value">
                    {t.priority[ticket.priority] ?? ticket.priority}
                  </Text>
                  <Feather name="chevron-down" size={15} color={colors.primary} />
                </View>
                <Text style={s.heroFieldHint} numberOfLines={2}>{t.ticketDetail.priorityCurrentHint}</Text>
              </TouchableOpacity>
            </View>
            {primaryMetaRows.length > 0 && (
              <View style={s.heroMetadata} testID="ticket-primary-metadata">
                {primaryMetaRows.map((item, index) => (
                  <View
                    key={item.label}
                    style={[
                      s.heroMetaItem,
                      primaryMetaRows.length === 1 && s.heroMetaItemSingle,
                      primaryMetaRows.length === 3 && index === 2 && s.heroMetaItemWide,
                      index > 0 && s.heroMetaItemBorder,
                    ]}
                    testID={`ticket-primary-meta-${index}`}
                  >
                    <Text style={s.metaTileLabel}>{item.label}</Text>
                    <Text style={s.metaTileValue}>{item.value}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        </View>

        <View style={[s.section, s.descriptionSection]} testID="ticket-description-section">
          <View style={s.descriptionHeading}>
            <Text style={s.sectionIndex}>01</Text>
            <Text style={s.descriptionTitle}>{t.ticketDetail.description}</Text>
            <View style={s.headingAccent} />
            <Feather name="file-text" size={14} color={colors.primary} />
          </View>
          <View style={s.descBox} testID="ticket-description-card">
            <Text style={s.desc}>{ticket.description}</Text>
          </View>
        </View>

        <View style={[s.section, s.commentsSection]} testID="ticket-comments-section">
          <View style={s.commentsHeading}>
            <Text style={s.sectionIndex}>02</Text>
            <Text style={s.sectionTitle}>{t.ticketDetail.comments}</Text>
            <View style={s.commentCountBadge}>
              <Text style={s.commentCountText}>{comments.length}</Text>
            </View>
            <Feather name="message-circle" size={15} color={colors.accent} />
          </View>
          {comments.length === 0 && (
            <Text style={s.emptyCommentsText}>{t.ticketDetail.noComments}</Text>
          )}
          {comments.map((c) => (
            <View key={c.id} style={s.commentCard} testID={`ticket-comment-${c.id}`}>
              <View style={s.commentHeader}>
                <View style={s.commentAvatar}>
                  <Text style={s.commentInitial}>{c.author?.name?.charAt(0).toUpperCase()}</Text>
                </View>
                <View>
                  <Text style={s.commentAuthor}>{c.author?.name}</Text>
                  <Text style={s.commentDate} testID={`ticket-comment-date-${c.id}`}>
                    {formatDateTime(c.createdAt)}
                  </Text>
                </View>
              </View>
              <Text style={s.commentText}>{c.commentText}</Text>
            </View>
          ))}
          {ticket.resolutionNote?.trim() || (isClosedKey(ticket.status) && canEditResolutionNote) ? (
            <View
              style={[s.commentCard, s.resolutionCommentCard]}
              testID="ticket-resolution-comment"
            >
              <View style={[s.resolutionCommentHeader, { justifyContent: "space-between" }]}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                  <Feather name="check-circle" size={16} color={colors.success} />
                  <Text style={s.resolutionCommentLabel}>{t.ticketDetail.resolvedHow}</Text>
                </View>
                {isClosedKey(ticket.status) && canEditResolutionNote && (
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={ticket.resolutionNote?.trim()
                      ? t.ticketDetail.editResolutionNote
                      : t.ticketDetail.addResolutionNote}
                    testID="edit-resolution-note"
                    onPress={openResolutionNoteEditor}
                    style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 4, paddingLeft: 8 }}
                  >
                    <Feather name="edit-2" size={13} color={colors.primary} />
                    <Text style={{ color: colors.primary, fontFamily: "Inter_600SemiBold", fontSize: 12 }}>
                      {ticket.resolutionNote?.trim()
                        ? t.ticketDetail.editResolutionNote
                        : t.ticketDetail.addResolutionNote}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
              {ticket.resolutionNote?.trim() ? (
                <Text style={s.commentText}>{ticket.resolutionNote.trim()}</Text>
              ) : null}
              {resolutionMetadata ? (
                <Text style={s.resolutionMetadata} testID="ticket-resolution-metadata">
                  {resolutionMetadata}
                </Text>
              ) : null}
            </View>
          ) : null}

          <View style={s.commentInputWrap}>
            <TextInput
              testID="ticket-comment-input"
              style={s.commentInput}
              value={comment}
              selection={{ start: commentCursor, end: commentCursor }}
              onChangeText={changeComment}
              onSelectionChange={(event) => {
                const cursor = event.nativeEvent.selection.start;
                setCommentCursor(cursor);
                updateMentionQuery(comment, cursor);
              }}
              placeholder={t.ticketDetail.addComment}
              placeholderTextColor={colors.mutedForeground}
              multiline
              textAlignVertical="top"
            />
            <TouchableOpacity
              style={[s.sendBtn, (!comment.trim() || submitting) && s.sendBtnDisabled]}
              onPress={handleComment}
              disabled={!comment.trim() || submitting}
              accessibilityRole="button"
              accessibilityLabel={t.ticketDetail.addComment}
            >
              {submitting ? (
                <ActivityIndicator color={colors.primaryForeground} size="small" />
              ) : (
                <Feather name="send" size={18} color={colors.primaryForeground} />
              )}
            </TouchableOpacity>
          </View>
          <Text style={s.mentionHint}>{t.ticketDetail.mentionHint}</Text>
          {mentionStart !== null && (
            <View style={s.mentionList} testID="ticket-mention-options">
              {mentionLoading ? (
                <Text style={s.mentionEmpty}>{t.ticketDetail.mentionLoading}</Text>
              ) : mentionOptions.length === 0 ? (
                <Text style={s.mentionEmpty}>{t.ticketDetail.mentionNoResults}</Text>
              ) : mentionOptions.map((option) => (
                <TouchableOpacity
                  key={option.kind === "user" ? `user-${option.id}` : `group-${option.name}`}
                  testID={`ticket-mention-${option.kind}-${option.name}`}
                  accessibilityRole="button"
                  accessibilityLabel={option.kind === "group" ? `${option.name}, ${t.ticketDetail.groupLabel}` : option.name}
                  onPress={() => selectMention(option)}
                  style={s.mentionOption}
                >
                  <View style={[s.mentionAvatar, option.kind === "group" && s.mentionGroupAvatar]}>
                    <Feather name={option.kind === "group" ? "users" : "user"} size={14} color={colors.primaryForeground} />
                  </View>
                  <Text style={s.mentionName}>{option.name}</Text>
                  {option.kind === "group" && <Text style={s.mentionGroupLabel}>{t.ticketDetail.groupLabel}</Text>}
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>

        <View style={s.additionalDetailsSection}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityState={{ expanded: showAdditionalDetails }}
            accessibilityLabel={showAdditionalDetails ? t.ticketDetail.hideDetails : t.ticketDetail.moreDetails}
            testID="ticket-additional-details-toggle"
            onPress={() => setShowAdditionalDetails((expanded) => !expanded)}
            style={s.additionalDetailsToggle}
          >
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.additionalMetaScroll}>
              <View style={s.additionalMetaSummary}>
                {additionalMetaRows.map((item, index) => (
                  <View key={item.label} style={s.additionalMetaItem}>
                    <Text style={s.additionalMetaLabel}>{item.label}</Text>
                    <Text style={s.additionalMetaValue} numberOfLines={1}>{item.value}</Text>
                    {index < additionalMetaRows.length - 1 && <Text style={s.additionalMetaSeparator}>·</Text>}
                  </View>
                ))}
              </View>
            </ScrollView>
            <Feather
              name={showAdditionalDetails ? "chevron-up" : "chevron-down"}
              size={14}
              color={colors.primary}
            />
          </TouchableOpacity>
          {showAdditionalDetails && (
            <View style={s.metaCard} testID="ticket-additional-details">
              {additionalMetaRows.map((item, i, arr) => (
                <View key={item.label} style={[s.metaRow, i < arr.length - 1 && s.metaRowBorder]}>
                  <Text style={s.metaLabel}>{item.label}</Text>
                  <Text style={s.metaValue}>{item.value}</Text>
                </View>
              ))}
            </View>
          )}
        </View>

        <View style={s.toolsPanel} testID="ticket-tools-panel">
          <View style={s.toolsHeading}>
            <View style={s.toolsHeadingText}>
              <Text style={s.toolsTitle}>{t.ticketDetail.toolsTitle}</Text>
              <Text style={s.toolsHint}>{t.ticketDetail.toolsHint}</Text>
            </View>
            <Text style={s.otherActions}>{t.ticketDetail.otherActions}</Text>
          </View>
          <View style={s.toolsList}>
            {isAdmin && (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t.ticketDetail.recurrenceRow}
                testID="ticket-recurrence-tool"
                onPress={openRecurrenceModal}
                style={s.toolRow}
              >
                <View style={s.toolIconWrap}>
                  <Feather name="repeat" size={15} color={colors.primary} />
                </View>
                <Text style={s.toolRowTitle}>{t.ticketDetail.recurrenceRow}</Text>
                <Text style={s.toolRowHint}>{t.ticketDetail.recurrenceToolHint}</Text>
                <Text style={s.toolAdminTag}>{t.ticketDetail.adminTag}</Text>
                <Feather name="refresh-cw" size={13} color={colors.mutedForeground} />
              </TouchableOpacity>
            )}
            {isAdmin && (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t.ticketDetail.duplicateAction}
                testID="ticket-duplicate-tool"
                onPress={() => { setCloneScheduledAt(""); setCloneModal(true); }}
                style={s.toolRow}
              >
                <View style={s.toolIconWrap}>
                  <Feather name="copy" size={15} color={colors.primary} />
                </View>
                <Text style={s.toolRowTitle}>{t.ticketDetail.duplicateAction}</Text>
                <Text style={s.toolRowHint}>{t.ticketDetail.duplicateToolHint}</Text>
                <Text style={s.toolAdminTag}>{t.ticketDetail.adminTag}</Text>
                <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
              </TouchableOpacity>
            )}
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={canEditTicket ? t.ticketDetail.editTicket : t.ticketDetail.assignedTo}
              accessibilityState={{ disabled: !canEditTicket }}
              testID="ticket-assignment-tool"
              disabled={!canEditTicket}
              onPress={() => setEditModal(true)}
              style={[s.toolRow, !canEditTicket && s.toolRowReadOnly]}
            >
              <View style={s.toolIconWrap}>
                <Feather name="users" size={15} color={colors.primary} />
              </View>
              <Text style={s.toolRowTitle}>{t.ticketDetail.assignmentRow}</Text>
              <Text style={s.toolRowHint} numberOfLines={1}>
                {t.ticketDetail.assignmentToolHint} · {ticket.assignedToGroup
                  ? `${t.ticketDetail.group}: ${ticket.assignedToGroup}`
                  : ticket.assignee?.name ?? t.ticketDetail.unassigned}
              </Text>
              {isAdmin && <Text style={s.toolAdminTag}>{t.ticketDetail.adminTag}</Text>}
              <Feather name={canEditTicket ? "chevron-right" : "lock"} size={15} color={colors.mutedForeground} />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{ expanded: expandedTool === "attachments" }}
              testID="ticket-attachments-tool"
              onPress={() => setExpandedTool((current) => current === "attachments" ? null : "attachments")}
              style={s.toolRow}
            >
              <View style={s.toolIconWrap}>
                <Feather name="paperclip" size={15} color={colors.primary} />
              </View>
              <Text style={s.toolRowTitle}>{t.ticketDetail.attachmentsRow}</Text>
              <Text style={s.toolRowHint}>
                {pendingAttachments.length > 0
                  ? t.ticketDetail.pendingAttachmentsCount(pendingAttachments.length)
                  : t.ticketDetail.noPendingUploads}
              </Text>
              <Feather name={expandedTool === "attachments" ? "chevron-down" : "chevron-right"} size={16} color={colors.mutedForeground} />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{ expanded: expandedTool === "checklists" }}
              testID="ticket-checklists-tool"
              onPress={() => setExpandedTool((current) => current === "checklists" ? null : "checklists")}
              style={s.toolRow}
            >
              <View style={s.toolIconWrap}>
                <Feather name="check-square" size={15} color={colors.primary} />
              </View>
              <Text style={s.toolRowTitle}>{t.checklist.sectionTitle}</Text>
              <Text style={s.toolRowHint}>
                {checklists.length > 0 ? `${checklists.length} · ${t.checklist.sectionTitle}` : t.ticketDetail.checklistToolHint}
              </Text>
              <Feather name={expandedTool === "checklists" ? "chevron-down" : "chevron-right"} size={16} color={colors.mutedForeground} />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{ expanded: expandedTool === "history" }}
              testID="ticket-history-tool"
              onPress={() => setExpandedTool((current) => current === "history" ? null : "history")}
              style={s.toolRow}
            >
              <View style={s.toolIconWrap}>
                <Feather name="clock" size={15} color={colors.primary} />
              </View>
              <Text style={s.toolRowTitle}>{t.ticketDetail.historyRow}</Text>
              <Text style={s.toolRowHint}>{t.ticketDetail.historyToolHint}</Text>
              <Feather name={expandedTool === "history" ? "chevron-down" : "chevron-right"} size={16} color={colors.mutedForeground} />
            </TouchableOpacity>
            {canViewTrackedTime && (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityState={{ expanded: expandedTool === "time" }}
                testID="ticket-tracked-time-tool"
                onPress={() => setExpandedTool((current) => current === "time" ? null : "time")}
                style={s.toolRow}
              >
                <View style={s.toolIconWrap}>
                  <Feather name="activity" size={15} color={colors.primary} />
                </View>
                <Text style={s.toolRowTitle}>{t.ticketDetail.workedTime}</Text>
                <Text style={s.toolRowHint}>{t.ticketDetail.trackedTimeToolHint}</Text>
                <Feather name={expandedTool === "time" ? "chevron-down" : "chevron-right"} size={16} color={colors.mutedForeground} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {expandedTool === "history" && <View style={[s.metaCard, s.toolDetail]} testID="ticket-field-change-history">
          <Text style={s.sectionTitle}>{t.ticketDetail.fieldChangeHistory}</Text>
          {ticketActivityQuery.isLoading ? (
            <View style={s.timeEditsStatus}>
              <ActivityIndicator color={colors.primary} size="small" />
              <Text style={s.timeEditsMuted}>{t.ticketDetail.fieldChangeHistoryLoading}</Text>
            </View>
          ) : ticketActivityQuery.isError ? (
            <View style={s.timeEditsStatus}>
              <Text style={s.timeEditsError}>{t.ticketDetail.fieldChangeHistoryLoadError}</Text>
              <TouchableOpacity
                onPress={() => ticketActivityQuery.refetch()}
                accessibilityRole="button"
                testID="retry-ticket-field-change-history"
              >
                <Text style={s.timeEditsRetry}>{t.ticketDetail.fieldChangeHistoryRetry}</Text>
              </TouchableOpacity>
            </View>
          ) : (() => {
            const changes = (ticketActivityQuery.data ?? [])
              .filter((entry) =>
                entry.actionType.startsWith("ticket_field_") ||
                ["priority_changed", "assigned", "reassigned", "unassigned"].includes(entry.actionType),
              )
              .slice()
              .reverse();
            if (changes.length === 0) {
              return <Text style={s.timeEditsMuted}>{t.ticketDetail.fieldChangeHistoryEmpty}</Text>;
            }
            return changes.map((entry) => {
              return (
                <View key={entry.id} style={s.timeEditCard} testID={`ticket-field-change-${entry.id}`}>
                  <Text style={s.timeEditMeta}>
                    {new Date(entry.createdAt).toLocaleString(lang === "en" ? "en-GB" : "it-IT")} · {entry.user?.name ?? "–"}
                  </Text>
                  <Text style={s.timeEditValue}>{entry.actionDescription}</Text>
                </View>
              );
            });
          })()}
        </View>}

        {canViewTrackedTime && expandedTool === "time" && (
          <View style={[s.metaCard, s.toolDetail]}>
            <Text style={[s.sectionTitle, { marginBottom: 8 }]}>{t.ticketDetail.trackedTimeTitle}</Text>
            {ticket.timeTrackingSummary && (
              <View style={s.metaRow}>
                <Text style={s.metaLabel}>{t.ticketDetail.trackedTimeTotal}</Text>
                <Text style={s.metaValue}>{formatWorkedDuration(ticket.timeTrackingSummary.totalMinutes, lang)}</Text>
              </View>
            )}
            {isAdmin && ticket.timeTrackingSummary && (
              <>
                <View style={s.metaRow}>
                  <Text style={s.metaLabel}>{t.ticketDetail.trackedTimeBillable}</Text>
                  <Text style={s.metaValue}>{formatWorkedDuration(ticket.timeTrackingSummary.clientBillableMinutes ?? 0, lang)}</Text>
                </View>
                <View style={s.metaRow}>
                  <Text style={s.metaLabel}>{t.ticketDetail.trackedTimeRecognizable}</Text>
                  <Text style={s.metaValue}>{formatWorkedDuration(ticket.timeTrackingSummary.collaboratorRecognizableMinutes ?? 0, lang)}</Text>
                </View>
              </>
            )}
            {ticket.timeSessions?.map((session) => (
              <View key={session.id} style={[s.metaRow, { borderTopWidth: 1, borderTopColor: colors.border }]}>
                <Text style={s.metaLabel}>{session.userName}</Text>
                <Text style={s.metaValue}>
                  {formatWorkedDuration(session.durationMinutes, lang)}{session.endedAt ? "" : ` · ${t.ticketDetail.trackedTimeActive}`}
                </Text>
              </View>
            ))}
            {isAdmin && (
              <View style={s.timeEditsSection} testID="time-session-edit-history">
                <Text style={s.sectionTitle}>{t.ticketDetail.trackedTimeEditHistory}</Text>
                {timeSessionEditsQuery.isLoading ? (
                  <View style={s.timeEditsStatus}>
                    <ActivityIndicator color={colors.primary} size="small" />
                    <Text style={s.timeEditsMuted}>{t.ticketDetail.trackedTimeEditHistoryLoading}</Text>
                  </View>
                ) : timeSessionEditsQuery.isError ? (
                  <View style={s.timeEditsStatus}>
                    <Text style={s.timeEditsError}>{t.ticketDetail.trackedTimeEditHistoryLoadError}</Text>
                    <TouchableOpacity
                      onPress={() => timeSessionEditsQuery.refetch()}
                      accessibilityRole="button"
                      testID="retry-time-session-edit-history"
                    >
                      <Text style={s.timeEditsRetry}>{t.ticketDetail.trackedTimeEditHistoryRetry}</Text>
                    </TouchableOpacity>
                  </View>
                ) : (timeSessionEditsQuery.data?.length ?? 0) === 0 ? (
                  <Text style={s.timeEditsMuted}>{t.ticketDetail.trackedTimeEditHistoryEmpty}</Text>
                ) : (
                  timeSessionEditsQuery.data?.map((edit) => (
                    <View key={edit.id} style={s.timeEditCard} testID={`time-session-edit-${edit.id}`}>
                      <Text style={s.timeEditMeta}>
                        {new Date(edit.editedAt).toLocaleString(lang === "en" ? "en-GB" : "it-IT")} · {edit.editedByName} · {t.ticketDetail.trackedTimeEditAttribution} {edit.collaboratorName}
                      </Text>
                      <Text style={s.timeEditValue}>
                        {t.ticketDetail.trackedTimeEditDuration}: {formatWorkedDuration(edit.previousDurationMinutes, lang)} → {formatWorkedDuration(edit.updatedDurationMinutes, lang)}
                      </Text>
                      <Text style={s.timeEditValue}>
                        {t.ticketDetail.trackedTimeEditBillable}: {edit.previousClientBillable ? t.ticketDetail.trackedTimeCustomerBillableOn : t.ticketDetail.trackedTimeCustomerBillableOff} → {edit.updatedClientBillable ? t.ticketDetail.trackedTimeCustomerBillableOn : t.ticketDetail.trackedTimeCustomerBillableOff}
                      </Text>
                      <Text style={s.timeEditValue}>
                        {t.ticketDetail.trackedTimeEditRecognizable}: {edit.previousCollaboratorRecognizable ? t.ticketDetail.trackedTimeOn : t.ticketDetail.trackedTimeOff} → {edit.updatedCollaboratorRecognizable ? t.ticketDetail.trackedTimeOn : t.ticketDetail.trackedTimeOff}
                      </Text>
                    </View>
                  ))
                )}
              </View>
            )}
            {isAdmin && (
              <>
                <TouchableOpacity
                  style={[s.metaRow, { borderTopWidth: 1, borderTopColor: colors.border }]}
                  onPress={async () => {
                    try {
                      await apiPatch(`/tickets/${id}`, { timeTrackingBillable: !ticket.timeTrackingBillable });
                      qc.invalidateQueries({ queryKey: ["ticket", id] });
                    } catch (error: any) {
                      Alert.alert(t.ticketDetail.error, error.message || t.ticketDetail.error);
                    }
                  }}
                  accessibilityRole="button"
                  testID="toggle-ticket-client-billable"
                >
                  <Text style={s.metaLabel}>{t.ticketDetail.trackedTimeBillable}</Text>
                  <Text style={[s.metaValue, { color: colors.primary }]}>{ticket.timeTrackingBillable ? t.ticketDetail.trackedTimeOn : t.ticketDetail.trackedTimeOff}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[s.metaRow, { borderTopWidth: 1, borderTopColor: colors.border }]}
                  onPress={async () => {
                    const current = ticket.timeTrackingCompensationOverride;
                    const next = ticket.timeTrackingEnabled
                      ? current == null ? true : current ? false : null
                      : current === true ? false : true;
                    try {
                      await apiPatch(`/tickets/${id}`, { timeTrackingCompensationOverride: next });
                      qc.invalidateQueries({ queryKey: ["ticket", id] });
                    } catch (error: any) {
                      Alert.alert(t.ticketDetail.error, error.message || t.ticketDetail.error);
                    }
                  }}
                  accessibilityRole="button"
                  testID="cycle-ticket-compensation-override"
                >
                  <Text style={s.metaLabel}>{t.ticketDetail.trackedTimeOverride}</Text>
                  <Text style={[s.metaValue, { color: colors.primary }]}>
                    {ticket.timeTrackingCompensationOverride == null && ticket.timeTrackingEnabled
                      ? t.ticketDetail.trackedTimeInherit
                      : ticket.timeTrackingCompensationOverride ? t.ticketDetail.trackedTimeOn : t.ticketDetail.trackedTimeOff}
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        )}

        {expandedTool === "attachments" && pendingAttachments.length === 0 && (
          <Text style={[s.toolEmpty, s.toolDetail]}>{t.ticketDetail.noPendingUploads}</Text>
        )}
        {expandedTool === "attachments" && pendingAttachments.length > 0 && (
          <View style={s.pendingAttachmentsCard}>
            <View style={s.pendingAttachmentsHeader}>
              <Feather name="alert-circle" size={17} color={colors.destructive} />
              <Text style={s.pendingAttachmentsTitle}>{t.ticketDetail.pendingAttachmentsTitle}</Text>
            </View>
            <Text style={s.pendingAttachmentsHint}>{t.ticketDetail.pendingAttachmentsHint}</Text>
            {pendingAttachments.map((attachment, index) => (
              <View key={`${attachment.name}-${attachment.size ?? index}`} style={s.pendingAttachmentRow}>
                <Feather name="file" size={15} color={colors.mutedForeground} />
                <Text style={s.pendingAttachmentName} numberOfLines={1}>{attachment.name}</Text>
                <TouchableOpacity
                  style={s.pendingAttachmentReplaceButton}
                  onPress={() => handleReplacePendingAttachment(index)}
                  disabled={retryingAttachments || replacingAttachmentIndex !== null}
                  accessibilityRole="button"
                  testID={`replace-pending-attachment-${index}`}
                >
                  {replacingAttachmentIndex === index ? (
                    <ActivityIndicator color={colors.primary} size="small" />
                  ) : (
                    <Feather name="refresh-cw" size={13} color={colors.primary} />
                  )}
                  <Text style={s.pendingAttachmentReplaceText}>{t.ticketDetail.replacePendingAttachment}</Text>
                </TouchableOpacity>
              </View>
            ))}
            <TouchableOpacity
              style={[s.retryAttachmentsButton, retryingAttachments && s.sendBtnDisabled]}
              onPress={handleRetryAttachments}
              disabled={retryingAttachments}
              testID="retry-ticket-attachments"
            >
              {retryingAttachments ? (
                <ActivityIndicator color={colors.primaryForeground} size="small" />
              ) : (
                <Feather name="refresh-cw" size={16} color={colors.primaryForeground} />
              )}
              <Text style={s.retryAttachmentsButtonText}>
                {retryingAttachments
                  ? t.ticketDetail.retryingAttachments
                  : t.ticketDetail.retryAttachments}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* ── Checklists ── */}
        {expandedTool === "checklists" && <View style={[s.section, s.toolDetail]}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
            <Text style={s.sectionTitle}>{t.checklist.sectionTitle}</Text>
            {isAdmin && !addingChecklist && (
              <TouchableOpacity onPress={() => setAddingChecklist(true)}>
                <Feather name="plus-circle" size={20} color={colors.primary} />
              </TouchableOpacity>
            )}
          </View>

          {addingChecklist && (
            <View style={{ flexDirection: "row", gap: 8, marginBottom: 10 }}>
              <TextInput
                style={[s.commentInput, { flex: 1, minHeight: 40 }]}
                value={newChecklistTitle}
                onChangeText={setNewChecklistTitle}
                placeholder={t.checklist.checklistTitlePlaceholder}
                placeholderTextColor={colors.mutedForeground}
                autoFocus
              />
              <TouchableOpacity
                style={[s.sendBtn, (!newChecklistTitle.trim() || savingChecklist) && s.sendBtnDisabled]}
                onPress={handleCreateChecklist}
                disabled={!newChecklistTitle.trim() || savingChecklist}
              >
                {savingChecklist ? (
                  <ActivityIndicator color={colors.primaryForeground} size="small" />
                ) : (
                  <Feather name="check" size={18} color={colors.primaryForeground} />
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.sendBtn, { backgroundColor: colors.muted }]}
                onPress={() => { setAddingChecklist(false); setNewChecklistTitle(""); }}
              >
                <Feather name="x" size={18} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
          )}

          {(checklists as ChecklistType[]).length === 0 && !addingChecklist && (
            <Text style={{ color: colors.mutedForeground, fontSize: 13, fontFamily: "Inter_400Regular" }}>
              {t.checklist.noChecklists}
            </Text>
          )}

          {(checklists as ChecklistType[]).map((cl) => {
            const items = cl.items ?? [];
            const total = items.length;
            const done = items.filter((i) => i.checked).length;
            const expanded = checklistsExpanded[cl.id] !== false;
            const progressPct = total === 0 ? 0 : done / total;

            return (
              <View key={cl.id} style={{ backgroundColor: colors.card, borderRadius: radii.card, borderWidth: 1, borderColor: colors.border, marginBottom: 10, overflow: "hidden" }}>
                {/* Checklist header */}
                <Pressable
                  style={{ flexDirection: "row", alignItems: "center", padding: 12, gap: 8 }}
                  onPress={() => setChecklistsExpanded((prev) => ({ ...prev, [cl.id]: !expanded }))}
                >
                  <Feather name={expanded ? "chevron-up" : "chevron-down"} size={16} color={colors.mutedForeground} />
                  <Text style={{ flex: 1, fontSize: 14, fontWeight: "700" as const, color: colors.foreground, fontFamily: "Inter_700Bold" }}>
                    {cl.title}
                  </Text>
                  {isAdmin && (
                    <TouchableOpacity onPress={() => handleDeleteChecklist(cl.id)} hitSlop={8}>
                      <Feather name="trash-2" size={16} color={colors.destructive} />
                    </TouchableOpacity>
                  )}
                </Pressable>

                {/* Progress bar */}
                {total > 0 && (
                  <View style={{ paddingHorizontal: 12, paddingBottom: 8, flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <View style={{ flex: 1, height: 5, backgroundColor: colors.border, borderRadius: 3, overflow: "hidden" }}>
                      <View style={{ width: `${progressPct * 100}%`, height: "100%", backgroundColor: done === total ? colors.success : colors.primary, borderRadius: 3 }} />
                    </View>
                    <Text style={{ fontSize: 11, color: colors.mutedForeground, fontFamily: "Inter_400Regular" }}>
                      {t.checklist.progress(done, total)}
                    </Text>
                  </View>
                )}

                {/* Items */}
                {expanded && (
                  <View style={{ paddingHorizontal: 8, paddingBottom: 8 }}>
                    {[...items].sort((a, b) => a.position - b.position).map((item, itemIdx, sortedItems) => {
                      const isEditingThis = editingItem?.itemId === item.id && editingItem?.clId === cl.id;
                      return (
                        <View key={item.id} style={{ paddingVertical: 4 }}>
                          {isEditingThis ? (
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                              <TextInput
                                style={[s.commentInput, { flex: 1, minHeight: 36, maxHeight: 80 }]}
                                value={editingItem!.text}
                                onChangeText={(v) => setEditingItem((prev) => prev ? { ...prev, text: v } : null)}
                                autoFocus
                                returnKeyType="done"
                                onSubmitEditing={handleSaveEditItem}
                              />
                              <TouchableOpacity
                                style={[s.sendBtn, { width: 36, height: 36 }, (!editingItem?.text.trim() || savingEditItem) && s.sendBtnDisabled]}
                                onPress={handleSaveEditItem}
                                disabled={!editingItem?.text.trim() || savingEditItem}
                              >
                                {savingEditItem ? (
                                  <ActivityIndicator color={colors.primaryForeground} size="small" />
                                ) : (
                                  <Feather name="check" size={14} color={colors.primaryForeground} />
                                )}
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={[s.sendBtn, { width: 36, height: 36, backgroundColor: colors.muted }]}
                                onPress={() => setEditingItem(null)}
                              >
                                <Feather name="x" size={14} color={colors.mutedForeground} />
                              </TouchableOpacity>
                            </View>
                          ) : (
                            <View style={{ flexDirection: "row", alignItems: "center" }}>
                              <TouchableOpacity
                                onPress={() => handleToggleItem(cl.id, item.id, item.checked)}
                                disabled={togglingItem === item.id}
                                hitSlop={8}
                                style={{ marginRight: 8 }}
                              >
                                {togglingItem === item.id ? (
                                  <ActivityIndicator size="small" color={colors.primary} />
                                ) : (
                                  <Feather
                                    name={item.checked ? "check-square" : "square"}
                                    size={18}
                                    color={item.checked ? colors.success : colors.mutedForeground}
                                  />
                                )}
                              </TouchableOpacity>
                              <Text style={{
                                flex: 1, fontSize: 13, fontFamily: "Inter_400Regular",
                                color: item.checked ? colors.mutedForeground : colors.foreground,
                                textDecorationLine: item.checked ? "line-through" : "none",
                              }}>
                                {item.text}
                              </Text>
                              <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
                                {isAdmin && (
                                  <>
                                    <TouchableOpacity
                                      onPress={() => handleReorderItem(cl.id, item.id, 'up', items)}
                                      hitSlop={8}
                                      disabled={itemIdx === 0 || reorderingItem === item.id}
                                    >
                                      <Feather name="chevron-up" size={14} color={itemIdx === 0 ? colors.muted : colors.mutedForeground} />
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                      onPress={() => handleReorderItem(cl.id, item.id, 'down', items)}
                                      hitSlop={8}
                                      disabled={itemIdx === sortedItems.length - 1 || reorderingItem === item.id}
                                    >
                                      <Feather name="chevron-down" size={14} color={itemIdx === sortedItems.length - 1 ? colors.muted : colors.mutedForeground} />
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                      onPress={() => setEditingItem({ clId: cl.id, itemId: item.id, text: item.text })}
                                      hitSlop={8}
                                    >
                                      <Feather name="edit-2" size={14} color={colors.mutedForeground} />
                                    </TouchableOpacity>
                                  </>
                                )}
                                <TouchableOpacity onPress={() => handleDeleteItem(cl.id, item.id)} hitSlop={8}>
                                  <Feather name="x" size={14} color={colors.destructive} />
                                </TouchableOpacity>
                              </View>
                            </View>
                          )}
                        </View>
                      );
                    })}

                    {/* Add item */}
                    {addingItemFor === cl.id ? (
                      <View style={{ flexDirection: "row", gap: 6, marginTop: 6 }}>
                        <TextInput
                          style={[s.commentInput, { flex: 1, minHeight: 38, maxHeight: 80 }]}
                          value={newItemTexts[cl.id] ?? ""}
                          onChangeText={(v) => setNewItemTexts((prev) => ({ ...prev, [cl.id]: v }))}
                          placeholder={t.checklist.addItemPlaceholder}
                          placeholderTextColor={colors.mutedForeground}
                          autoFocus
                        />
                        <TouchableOpacity
                          style={[s.sendBtn, { width: 38, height: 38 }, (!newItemTexts[cl.id]?.trim() || savingItem) && s.sendBtnDisabled]}
                          onPress={() => handleAddItem(cl.id)}
                          disabled={!newItemTexts[cl.id]?.trim() || savingItem}
                        >
                          {savingItem ? (
                            <ActivityIndicator color={colors.primaryForeground} size="small" />
                          ) : (
                            <Feather name="check" size={16} color={colors.primaryForeground} />
                          )}
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[s.sendBtn, { width: 38, height: 38, backgroundColor: colors.muted }]}
                          onPress={() => setAddingItemFor(null)}
                        >
                          <Feather name="x" size={16} color={colors.mutedForeground} />
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <TouchableOpacity
                        style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6, paddingVertical: 4 }}
                        onPress={() => setAddingItemFor(cl.id)}
                      >
                        <Feather name="plus" size={14} color={colors.primary} />
                        <Text style={{ fontSize: 13, color: colors.primary, fontFamily: "Inter_500Medium" }}>
                          {t.checklist.addItem}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </View>
            );
          })}
        </View>}

      </KeyboardAwareScrollView>

      <Modal
        visible={fieldPicker !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setFieldPicker(null)}
      >
        <View style={s.fieldPickerOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel={t.ticketDetail.recurrenceCancel}
            onPress={() => setFieldPicker(null)}
          />
          <View style={s.fieldPickerSheet} testID="ticket-field-picker">
            <View style={s.fieldPickerHeader}>
              <View>
                <Text style={s.fieldPickerEyebrow}>Ticket #{ticket.id}</Text>
                <Text style={s.fieldPickerTitle}>
                  {fieldPicker === "priority" ? t.ticketDetail.priority : t.ticketDetail.status}
                </Text>
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t.ticketDetail.recurrenceCancel}
                testID="close-ticket-field-picker"
                onPress={() => setFieldPicker(null)}
                style={s.fieldPickerClose}
              >
                <Feather name="x" size={18} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
            <ScrollView style={s.fieldPickerOptions} keyboardShouldPersistTaps="handled">
              {fieldPicker === "status"
                ? visibleStatuses.map((status) => {
                    const selected = ticket.status === status.key;
                    return (
                      <TouchableOpacity
                        key={status.key}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        testID={`ticket-status-option-${status.key}`}
                        onPress={() => {
                          setFieldPicker(null);
                          void handleStatusChange(status.key);
                        }}
                        style={[s.fieldPickerOption, selected && s.fieldPickerOptionSelected]}
                      >
                        <Text style={[s.fieldPickerOptionText, selected && s.fieldPickerOptionTextSelected]}>
                          {status.label}
                        </Text>
                        {selected && <Feather name="check" size={17} color={colors.primary} />}
                      </TouchableOpacity>
                    );
                  })
                : (["low", "medium", "high", "urgent"] as const).map((priority) => {
                    const selected = ticket.priority === priority;
                    return (
                      <TouchableOpacity
                        key={priority}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        testID={`ticket-priority-option-${priority}`}
                        onPress={() => {
                          setFieldPicker(null);
                          void handlePriorityChange(priority);
                        }}
                        style={[s.fieldPickerOption, selected && s.fieldPickerOptionSelected]}
                      >
                        <Text style={[s.fieldPickerOptionText, selected && s.fieldPickerOptionTextSelected]}>
                          {t.priority[priority] ?? priority}
                        </Text>
                        {selected && <Feather name="check" size={17} color={colors.primary} />}
                      </TouchableOpacity>
                    );
                  })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <TicketEditModal
        visible={editModal}
        ticket={ticket}
        trackingModuleEnabled={timeTrackingModuleEnabled}
        onClose={() => setEditModal(false)}
      />

      {/* ── Recurrence Modal ── */}
      <Modal
        visible={recurrenceModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setRecurrenceModal(false)}
      >
        <View style={s.modalRoot}>
          <View style={s.modalHeader}>
            <TouchableOpacity onPress={() => setRecurrenceModal(false)} style={s.modalCancel}>
              <Text style={s.modalCancelText}>{t.ticketDetail.recurrenceCancel}</Text>
            </TouchableOpacity>
            <Text style={s.modalTitle}>{t.ticketDetail.recurrenceDialogTitle}</Text>
            <View style={{ width: 60 }} />
          </View>
          <View style={s.modalContent}>
            <Text style={[s.metaLabel, { marginBottom: 6 }]}>{t.ticketDetail.recurrenceFrequency}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
              {(["daily", "weekly", "monthly", "yearly"] as RecurrenceFreq[]).map((f) => (
                <TouchableOpacity
                  key={f}
                  onPress={() => setRecurrenceFreq(f)}
                  style={[s.statusBtn, recurrenceFreq === f && s.statusBtnActive]}
                >
                  <Text style={[s.statusBtnText, recurrenceFreq === f && s.statusBtnTextActive]}>
                    {t.ticketDetail[`recurrenceFreq${f.charAt(0).toUpperCase() + f.slice(1)}` as keyof typeof t.ticketDetail] as string}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={[s.metaLabel, { marginBottom: 6 }]}>{lang === "en" ? "Every" : "Ogni"}</Text>
            <View style={{ flexDirection: "row", gap: 10, marginBottom: 16 }}>
              {[1, 2, 3, 4].map((n) => (
                <TouchableOpacity
                  key={n}
                  onPress={() => setRecurrenceInterval(n)}
                  style={[s.statusBtn, recurrenceInterval === n && s.statusBtnActive]}
                >
                  <Text style={[s.statusBtnText, recurrenceInterval === n && s.statusBtnTextActive]}>{n}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {recurrenceFreq === "weekly" && (
              <>
                <Text style={[s.metaLabel, { marginBottom: 6 }]}>{t.ticketDetail.recurrenceDayOfWeek}</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
                  {[
                    { value: 1, label: t.ticketDetail.recurrenceDayMonday },
                    { value: 2, label: t.ticketDetail.recurrenceDayTuesday },
                    { value: 3, label: t.ticketDetail.recurrenceDayWednesday },
                    { value: 4, label: t.ticketDetail.recurrenceDayThursday },
                    { value: 5, label: t.ticketDetail.recurrenceDayFriday },
                    { value: 6, label: t.ticketDetail.recurrenceDaySaturday },
                    { value: 0, label: t.ticketDetail.recurrenceDaySunday },
                  ].map((day) => (
                    <TouchableOpacity
                      key={day.value}
                      onPress={() => setRecurrenceDayOfWeek(day.value)}
                      style={[s.statusBtn, recurrenceDayOfWeek === day.value && s.statusBtnActive]}
                    >
                      <Text style={[s.statusBtnText, recurrenceDayOfWeek === day.value && s.statusBtnTextActive]}>{day.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}
            <Text style={[s.metaLabel, { marginBottom: 6 }]}>{t.ticketDetail.recurrenceEndDate}</Text>
            <TextInput
              style={[s.commentInput, { marginBottom: 8, minHeight: 40 }]}
              value={recurrenceEndDate}
              onChangeText={setRecurrenceEndDate}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={colors.mutedForeground}
            />
          </View>
          <View style={s.modalFooter}>
            {ticket?.recurrenceRule && (
              <TouchableOpacity
                style={[s.skipBtn, { backgroundColor: colors.destructive + "22" }]}
                onPress={handleRecurrenceRemove}
                disabled={recurrenceSaving}
              >
                <Text style={[s.skipBtnText, { color: colors.destructive }]}>{t.ticketDetail.recurrenceRemove}</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={[s.confirmBtn, recurrenceSaving && { opacity: 0.6 }]}
              onPress={handleRecurrenceSave}
              disabled={recurrenceSaving}
            >
              {recurrenceSaving
                ? <ActivityIndicator color="#fff" size="small" />
                : <Text style={s.confirmBtnText}>{t.ticketDetail.recurrenceSave}</Text>
              }
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ── Clone Modal ── */}
      <Modal
        visible={cloneModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setCloneModal(false)}
      >
        <View style={s.modalRoot}>
          <View style={s.modalHeader}>
            <TouchableOpacity onPress={() => setCloneModal(false)} style={s.modalCancel}>
              <Text style={s.modalCancelText}>{t.ticketDetail.duplicateCancel}</Text>
            </TouchableOpacity>
            <Text style={s.modalTitle}>{t.ticketDetail.duplicateDialogTitle}</Text>
            <View style={{ width: 60 }} />
          </View>
          <View style={s.modalContent}>
            <Feather name="copy" size={40} color={colors.primary} style={{ alignSelf: "center", marginBottom: 12 }} />
            <Text style={[s.metaLabel, { marginBottom: 6 }]}>{t.ticketDetail.duplicateScheduledDate}</Text>
            <TextInput
              style={[s.commentInput, { minHeight: 40 }]}
              value={cloneScheduledAt}
              onChangeText={setCloneScheduledAt}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={colors.mutedForeground}
            />
            <Text style={{ color: colors.mutedForeground, fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 6 }}>
              {lang === "en" ? "Leave empty to clone immediately" : "Lascia vuoto per duplicare subito"}
            </Text>
          </View>
          <View style={s.modalFooter}>
            <TouchableOpacity style={s.skipBtn} onPress={() => setCloneModal(false)}>
              <Text style={s.skipBtnText}>{t.ticketDetail.duplicateCancel}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[s.confirmBtn, cloneSaving && { opacity: 0.6 }]}
              onPress={handleClone}
              disabled={cloneSaving}
            >
              {cloneSaving
                ? <ActivityIndicator color="#fff" size="small" />
                : <Text style={s.confirmBtnText}>{t.ticketDetail.duplicateConfirm}</Text>
              }
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={resolutionModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => {
          setResolutionModal(false);
          setEditingResolutionNote(false);
          setPendingResolutionStatus(null);
        }}
      >
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <View style={s.modalRoot}>
            <View style={s.modalHeader}>
              <TouchableOpacity
                testID="cancel-ticket-resolution"
                onPress={() => {
                  setResolutionModal(false);
                  setEditingResolutionNote(false);
                  setPendingResolutionStatus(null);
                }}
                style={s.modalCancel}
              >
                <Text style={s.modalCancelText}>{t.ticketDetail.cancel}</Text>
              </TouchableOpacity>
              <Text style={s.modalTitle}>
                {editingResolutionNote ? t.ticketDetail.editResolutionNote : t.ticketDetail.resolutionModalTitle}
              </Text>
              <View style={{ width: 60 }} />
            </View>

            <View style={s.modalContent}>
              <View style={s.modalIconRow}>
                <Feather name="check-circle" size={40} color={colors.success} />
              </View>
              <Text style={s.modalSubtitle}>{t.ticketDetail.resolutionSubtitle}</Text>
              <TextInput
                testID="resolution-note-input"
                style={s.modalInput}
                value={resolutionNote}
                onChangeText={setResolutionNote}
                placeholder={t.ticketDetail.resolutionPlaceholder}
                placeholderTextColor={colors.mutedForeground}
                multiline
                textAlignVertical="top"
                autoFocus
              />
              {!editingResolutionNote && workedTimeEnabled && canEditWorkedMinutes && <><Text style={s.workedTimeHint}>{t.ticketDetail.workedTimeOptional}</Text>
              <View style={s.durationRow}>
                <TextInput
                  testID="resolution-worked-hours-input"
                  style={[s.durationInput, workedTimeError && s.durationInputError]}
                  value={workedHours}
                  onChangeText={(value) => { setWorkedHours(value); setWorkedTimeError(false); }}
                  placeholder={t.ticketDetail.workedHours}
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="number-pad"
                />
                <TextInput
                  testID="resolution-worked-minutes-input"
                  style={[s.durationInput, workedTimeError && s.durationInputError]}
                  value={workedMinutes}
                  onChangeText={(value) => { setWorkedMinutes(value); setWorkedTimeError(false); }}
                  placeholder={t.ticketDetail.workedMinutes}
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="number-pad"
                />
              </View>
              {workedTimeError && <Text style={s.durationError}>{t.ticketDetail.workedTimeError}</Text>}</>}
            </View>

            <View style={s.modalFooter}>
              {!editingResolutionNote && (
                <TouchableOpacity
                  style={s.skipBtn}
                  onPress={() => confirmResolved("")}
                  disabled={resolving}
                >
                  <Text style={s.skipBtnText}>{t.ticketDetail.skip}</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={[s.confirmBtn, resolving && { opacity: 0.6 }]}
                testID={editingResolutionNote ? "save-resolution-note" : "confirm-ticket-resolution"}
                onPress={() => editingResolutionNote ? saveResolutionNote() : confirmResolved(resolutionNote)}
                disabled={resolving}
              >
                {resolving
                  ? <ActivityIndicator color="#fff" size="small" />
                  : (
                    <>
                      <Feather name="check" size={16} color="#fff" />
                      <Text style={s.confirmBtnText}>
                        {editingResolutionNote ? t.ticketDetail.saveResolutionNote : t.ticketDetail.markResolved}
                      </Text>
                    </>
                  )
                }
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const styles = (colors: ReturnType<typeof useColors>) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background },
    content: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 24, gap: 10 },
    headerBrand: { color: colors.primaryForeground + "D9", fontSize: 8, fontFamily: "Inter_600SemiBold", letterSpacing: 1 },
    headerBackButton: { width: 36, minHeight: 44, alignItems: "flex-start", justifyContent: "center", paddingRight: 8 },
    screenGlowTop: { position: "absolute", top: -125, right: -86, width: 240, height: 240, borderRadius: 120, backgroundColor: colors.secondary + "66" },
    screenGlowSide: { position: "absolute", top: 45, left: -145, width: 190, height: 190, borderRadius: 95, backgroundColor: colors.accent + "18" },
    center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
    errorText: { fontSize: 16, color: colors.mutedForeground, fontFamily: "Inter_400Regular" },
    backBtn: { minHeight: 44, backgroundColor: colors.primary, paddingHorizontal: 20, paddingVertical: 10, borderRadius: radii.control },
    backBtnText: { color: colors.primaryForeground, fontFamily: "Inter_600SemiBold" },
    titleRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
    priorityBar: { width: 5, borderRadius: 3, alignSelf: "stretch", minHeight: 42 },
    ticketId: { flexShrink: 0, alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 4, borderRadius: radii.compact, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, fontSize: 10, color: colors.foreground, fontFamily: "Inter_600SemiBold", textTransform: "uppercase" },
    title: { fontSize: 21, fontWeight: "700" as const, color: colors.primaryForeground, fontFamily: "Inter_700Bold", lineHeight: 23, letterSpacing: -0.5, textTransform: "uppercase" },
    ticketOpenedAt: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 7, paddingVertical: 5, borderRadius: radii.compact, backgroundColor: colors.card },
    ticketOpenedAtText: { flex: 1, minWidth: 0, flexShrink: 1, fontSize: 10, color: colors.foreground, fontFamily: "Inter_500Medium" },
    ticketHeroCard: { borderRadius: radii.card, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
    heroHeader: { backgroundColor: colors.primary, paddingHorizontal: 14, paddingBottom: 12 },
    heroAccent: { height: 4, flexDirection: "row", marginHorizontal: -14, marginBottom: 10, overflow: "hidden" },
    heroAccentPrimary: { width: "62%", backgroundColor: colors.primaryForeground + "CC" },
    heroAccentSecondary: { flex: 1, backgroundColor: colors.accent },
    heroEyebrowRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginBottom: 8 },
    heroEditButton: { flexShrink: 0, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 6, borderRadius: radii.compact, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
    heroEditText: { color: colors.foreground, fontSize: 11, fontFamily: "Inter_600SemiBold" },
    metaCard: { backgroundColor: colors.card, borderRadius: radii.card, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
    descriptionSection: { gap: 7, paddingHorizontal: 1, paddingTop: 2, paddingBottom: 1 },
    descriptionHeading: { flexDirection: "row", alignItems: "center", gap: 8 },
    sectionIndex: { width: 20, height: 19, textAlign: "center", textAlignVertical: "center", overflow: "hidden", borderRadius: 6, backgroundColor: colors.primary, color: colors.primaryForeground, fontSize: 8, fontFamily: "Inter_700Bold", lineHeight: 19 },
    headingAccent: { flex: 1, height: 1, marginLeft: 2, backgroundColor: colors.border },
    descriptionTitle: { fontSize: 14, color: colors.foreground, fontFamily: "Inter_700Bold" },
    primaryMetaCard: { overflow: "hidden" },
    heroControls: { flexDirection: "row", gap: 8, padding: 10, backgroundColor: colors.secondary },
    heroFieldButton: { flex: 1, minWidth: 0, minHeight: 68, justifyContent: "center", paddingHorizontal: 10, paddingVertical: 7, borderRadius: radii.control, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
    heroPriorityButton: { borderLeftWidth: 3, borderLeftColor: colors.warning },
    heroFieldLabel: { fontSize: 9, color: colors.mutedForeground, fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 0.5 },
    heroFieldValueRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 4, marginTop: 4 },
    heroFieldValue: { flex: 1, minWidth: 0, flexShrink: 1, fontSize: 13, color: colors.foreground, fontFamily: "Inter_700Bold" },
    heroFieldHint: { marginTop: 2, fontSize: 9, lineHeight: 12, color: colors.mutedForeground, fontFamily: "Inter_400Regular" },
    heroMetadata: { flexDirection: "row", flexWrap: "wrap", alignItems: "stretch", paddingHorizontal: 6, paddingVertical: 7, backgroundColor: colors.secondary, borderTopWidth: 1, borderTopColor: colors.border },
    heroMetaItem: { flexGrow: 0, flexBasis: "50%", minWidth: 0, paddingHorizontal: 7, paddingVertical: 3 },
    heroMetaItemSingle: { flexBasis: "100%" },
    heroMetaItemWide: { flexBasis: "100%" },
    heroMetaItemBorder: { borderLeftWidth: 1, borderLeftColor: colors.border },
    metaTileLabel: { flexShrink: 1, fontSize: 9, color: colors.mutedForeground, fontFamily: "Inter_500Medium" },
    metaTileValue: { flexShrink: 1, marginTop: 2, fontSize: 10, color: colors.foreground, fontFamily: "Inter_600SemiBold" },
    additionalDetailsSection: { gap: 4, paddingVertical: 3, borderTopWidth: 1, borderTopColor: colors.border, borderBottomWidth: 1, borderBottomColor: colors.border },
    additionalDetailsToggle: { minHeight: 28, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 1 },
    additionalMetaScroll: { flex: 1 },
    additionalMetaSummary: { flexDirection: "row", alignItems: "center", minHeight: 26 },
    additionalMetaItem: { flexDirection: "row", alignItems: "center", gap: 3, paddingRight: 7 },
    additionalMetaLabel: { fontSize: 8, color: colors.mutedForeground, fontFamily: "Inter_400Regular" },
    additionalMetaValue: { fontSize: 8, color: colors.foreground, fontFamily: "Inter_600SemiBold" },
    additionalMetaSeparator: { marginLeft: 4, color: colors.mutedForeground, fontSize: 10 },
    toolsPanel: { gap: 7, paddingTop: 2 },
    toolsHeading: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
    toolsHeadingText: { flex: 1, gap: 2 },
    toolsTitle: { fontSize: 13, lineHeight: 16, color: colors.foreground, fontFamily: "Inter_700Bold" },
    toolsHint: { fontSize: 8, lineHeight: 11, color: colors.mutedForeground, fontFamily: "Inter_400Regular" },
    otherActions: { paddingTop: 2, fontSize: 7, color: colors.mutedForeground, fontFamily: "Inter_600SemiBold", letterSpacing: 0.8, textTransform: "uppercase" },
    toolsList: { gap: 4, borderTopWidth: 2, borderTopColor: colors.primary, paddingTop: 5 },
    toolRow: { minHeight: 37, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 6, paddingVertical: 4, borderRadius: radii.compact, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.primary + "18" },
    toolRowReadOnly: { opacity: 0.88 },
    toolIconWrap: { width: 22, height: 22, borderRadius: 7, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary + "18" },
    toolRowTitle: { flexShrink: 0, fontSize: 9, color: colors.foreground, fontFamily: "Inter_700Bold" },
    toolRowHint: { flex: 1, minWidth: 0, fontSize: 8, color: colors.mutedForeground, fontFamily: "Inter_400Regular" },
    toolAdminTag: { overflow: "hidden", paddingHorizontal: 5, paddingVertical: 3, borderRadius: 4, backgroundColor: colors.warning + "30", color: colors.warning, fontSize: 7, fontFamily: "Inter_700Bold", textTransform: "uppercase" },
    toolDetail: { marginTop: 3, padding: 11 },
    toolEmpty: { fontSize: 11, color: colors.mutedForeground, fontFamily: "Inter_400Regular" },
    metaRow: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 14, paddingVertical: 9 },
    metaRowBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
    metaLabel: { fontSize: 12, color: colors.mutedForeground, fontFamily: "Inter_500Medium" },
    metaValue: { fontSize: 12, color: colors.foreground, fontWeight: "500" as const, fontFamily: "Inter_500Medium", maxWidth: "55%", textAlign: "right" },
    timeEditsSection: { gap: 8, borderTopWidth: 1, borderTopColor: colors.border, padding: 14 },
    timeEditsStatus: { gap: 8, alignItems: "flex-start" },
    timeEditsMuted: { fontSize: 12, lineHeight: 17, color: colors.mutedForeground, fontFamily: "Inter_400Regular" },
    timeEditsError: { fontSize: 12, lineHeight: 17, color: colors.destructive, fontFamily: "Inter_400Regular" },
    timeEditsRetry: { fontSize: 13, color: colors.primary, fontFamily: "Inter_600SemiBold", paddingVertical: 3 },
    timeEditCard: { gap: 5, padding: 10, borderRadius: radii.compact, backgroundColor: colors.muted },
    timeEditMeta: { fontSize: 11, lineHeight: 16, color: colors.mutedForeground, fontFamily: "Inter_400Regular" },
    timeEditValue: { fontSize: 12, lineHeight: 17, color: colors.foreground, fontFamily: "Inter_400Regular" },
    section: {},
    commentsSection: { gap: 8, paddingLeft: 12, paddingVertical: 1, marginLeft: 4, borderLeftWidth: 1, borderLeftColor: colors.accent },
    commentsHeading: { flexDirection: "row", alignItems: "center", gap: 8 },
    commentsIconWrap: { width: 28, height: 28, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: colors.accent + "20" },
    commentCountBadge: { minWidth: 19, height: 19, paddingHorizontal: 5, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: colors.accent + "20" },
    commentCountText: { fontSize: 12, color: colors.accent, fontFamily: "Inter_600SemiBold" },
    emptyCommentsText: { fontSize: 9, color: colors.mutedForeground, fontFamily: "Inter_400Regular" },
    sectionTitle: { fontSize: 14, fontWeight: "600" as const, color: colors.foreground, marginBottom: 6, fontFamily: "Inter_600SemiBold" },
    descBox: { backgroundColor: colors.secondary + "66", borderRadius: radii.compact, paddingHorizontal: 12, paddingVertical: 8, borderLeftWidth: 3, borderLeftColor: colors.primary },
    desc: { fontSize: 15, color: colors.foreground, lineHeight: 22, fontFamily: "Inter_400Regular" },
    pendingAttachmentsCard: {
      gap: 8, padding: 12, borderRadius: radii.control, borderWidth: 1,
      borderColor: colors.destructive + "55", backgroundColor: colors.card,
    },
    pendingAttachmentsHeader: { flexDirection: "row", alignItems: "center", gap: 7 },
    pendingAttachmentsTitle: { flex: 1, fontSize: 14, color: colors.foreground, fontFamily: "Inter_600SemiBold" },
    pendingAttachmentsHint: { fontSize: 12, lineHeight: 17, color: colors.mutedForeground, fontFamily: "Inter_400Regular" },
    pendingAttachmentRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    pendingAttachmentName: { flex: 1, fontSize: 13, color: colors.foreground, fontFamily: "Inter_400Regular" },
    pendingAttachmentReplaceButton: {
      flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 6,
      paddingHorizontal: 8, borderRadius: radii.compact, borderWidth: 1, borderColor: colors.border,
    },
    pendingAttachmentReplaceText: { fontSize: 12, color: colors.primary, fontFamily: "Inter_500Medium" },
    retryAttachmentsButton: {
      minHeight: 42, flexDirection: "row", alignItems: "center", justifyContent: "center",
      gap: 8, paddingHorizontal: 12, borderRadius: radii.control, backgroundColor: colors.primary,
    },
    retryAttachmentsButtonText: { fontSize: 14, color: colors.primaryForeground, fontFamily: "Inter_600SemiBold" },
    statusRow: { flexDirection: "row", gap: 8 },
    statusBtn: { minHeight: 40, justifyContent: "center", paddingHorizontal: 14, paddingVertical: 8, borderRadius: radii.pill, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
    statusBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    statusBtnText: { fontSize: 13, color: colors.mutedForeground, fontFamily: "Inter_500Medium" },
    statusBtnTextActive: { color: colors.primaryForeground },
    fieldPickerOverlay: { flex: 1, justifyContent: "flex-end", backgroundColor: colors.primary + "44" },
    fieldPickerSheet: {
      maxHeight: "72%", paddingTop: 8, paddingBottom: 20, paddingHorizontal: 18,
      borderTopLeftRadius: radii.prominent, borderTopRightRadius: radii.prominent,
      backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border,
    },
    fieldPickerHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
    fieldPickerEyebrow: { fontSize: 9, color: colors.primary, fontFamily: "Inter_700Bold", textTransform: "uppercase", letterSpacing: 0.7 },
    fieldPickerTitle: { marginTop: 3, fontSize: 19, color: colors.foreground, fontFamily: "Inter_700Bold" },
    fieldPickerClose: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
    fieldPickerOptions: { marginTop: 8 },
    fieldPickerOption: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
    fieldPickerOptionSelected: { backgroundColor: colors.secondary, borderRadius: radii.compact },
    fieldPickerOptionText: { fontSize: 15, color: colors.foreground, fontFamily: "Inter_500Medium" },
    fieldPickerOptionTextSelected: { color: colors.primary, fontFamily: "Inter_700Bold" },
    commentCard: { backgroundColor: colors.card, borderRadius: radii.card, padding: 12, borderWidth: 1, borderColor: colors.border },
    resolutionCommentCard: { backgroundColor: colors.success + "12", borderColor: colors.success + "55" },
    resolutionCommentHeader: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 5 },
    resolutionCommentLabel: { fontSize: 12, color: colors.success, fontFamily: "Inter_600SemiBold" },
    resolutionMetadata: { marginTop: 6, color: colors.mutedForeground, fontSize: 11, lineHeight: 15, fontFamily: "Inter_500Medium" },
    commentHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 5 },
    commentAvatar: { width: 28, height: 28, borderRadius: radii.control, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
    commentInitial: { color: colors.primaryForeground, fontWeight: "700" as const, fontSize: 12, fontFamily: "Inter_700Bold" },
    commentAuthor: { fontSize: 12, fontWeight: "600" as const, color: colors.foreground, fontFamily: "Inter_600SemiBold" },
    commentDate: { fontSize: 11, color: colors.mutedForeground, fontFamily: "Inter_400Regular" },
    commentText: { fontSize: 13, color: colors.foreground, lineHeight: 18, fontFamily: "Inter_400Regular" },
    commentInputWrap: { flexDirection: "row", gap: 10, alignItems: "flex-end" },
    commentInput: {
      flex: 1, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.primary + "55",
      borderRadius: radii.card, paddingHorizontal: 14, paddingVertical: 10,
      fontSize: 14, color: colors.foreground, minHeight: 48, maxHeight: 120, fontFamily: "Inter_400Regular",
    },
    mentionHint: { fontSize: 11, color: colors.mutedForeground, marginTop: 2 },
    mentionList: { maxHeight: 300, borderWidth: 1, borderColor: colors.border, borderRadius: radii.card, overflow: "hidden", backgroundColor: colors.card },
    mentionOption: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
    mentionAvatar: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
    mentionGroupAvatar: { backgroundColor: colors.accent },
    mentionName: { flex: 1, fontSize: 14, color: colors.foreground, fontFamily: "Inter_500Medium" },
    mentionGroupLabel: { fontSize: 11, color: colors.mutedForeground },
    mentionEmpty: { padding: 12, fontSize: 12, color: colors.mutedForeground },
    sendBtn: { backgroundColor: colors.primary, width: 36, height: 36, borderRadius: radii.compact + 2, alignItems: "center", justifyContent: "center" },
    sendBtnDisabled: { opacity: 0.5 },
    modalRoot: { flex: 1, backgroundColor: colors.background },
    modalHeader: {
      flexDirection: "row", alignItems: "center", justifyContent: "space-between",
      paddingHorizontal: 16, paddingVertical: 14,
      borderBottomWidth: 1, borderBottomColor: colors.border,
    },
    modalTitle: { fontSize: 16, fontWeight: "600" as const, color: colors.foreground, fontFamily: "Inter_600SemiBold" },
    modalCancel: { paddingVertical: 4 },
    modalCancelText: { fontSize: 15, color: colors.mutedForeground, fontFamily: "Inter_400Regular" },
    modalContent: { flex: 1, padding: 24, gap: 16 },
    modalIconRow: { alignItems: "center", paddingVertical: 8 },
    modalSubtitle: { fontSize: 14, color: colors.mutedForeground, fontFamily: "Inter_400Regular", lineHeight: 20, textAlign: "center" },
    workedTimeHint: { fontSize: 13, color: colors.mutedForeground, fontFamily: "Inter_400Regular" },
    durationRow: { flexDirection: "row", gap: 12 },
    durationInput: {
      flex: 1, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border,
      borderRadius: radii.control, paddingHorizontal: 14, paddingVertical: 12,
      fontSize: 15, color: colors.foreground, fontFamily: "Inter_400Regular",
    },
    durationInputError: { borderColor: colors.destructive },
    durationError: { fontSize: 12, color: colors.destructive, fontFamily: "Inter_400Regular" },
    modalInput: {
      backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border,
      borderRadius: radii.control, paddingHorizontal: 14, paddingVertical: 12,
      fontSize: 15, color: colors.foreground, minHeight: 120, fontFamily: "Inter_400Regular",
    },
    modalFooter: {
      flexDirection: "row", gap: 12, padding: 20,
      borderTopWidth: 1, borderTopColor: colors.border,
    },
    skipBtn: {
      flex: 1, minHeight: 48, paddingVertical: 14, borderRadius: radii.control,
      backgroundColor: colors.muted, alignItems: "center",
    },
    skipBtnText: { fontSize: 15, color: colors.mutedForeground, fontFamily: "Inter_600SemiBold" },
    confirmBtn: {
      flex: 2, flexDirection: "row", alignItems: "center", justifyContent: "center",
      gap: 8, minHeight: 48, paddingVertical: 14, borderRadius: radii.control, backgroundColor: colors.success,
    },
    confirmBtnText: { fontSize: 15, color: "#fff", fontFamily: "Inter_600SemiBold" },
    actionBtn: {
      flex: 1, flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "center" as const,
      gap: 6, paddingVertical: 10, paddingHorizontal: 12, borderRadius: radii.control,
      backgroundColor: colors.card, borderWidth: 1, borderColor: colors.primary,
    },
    actionBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    actionBtnText: { fontSize: 13, color: colors.primary, fontFamily: "Inter_600SemiBold" },
    actionBtnTextActive: { color: colors.primaryForeground },
  });
