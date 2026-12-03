import React from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import type { MobileWidgetSummary } from "@workspace/api-client-react";
import {
  type TicketWidgetLanguage,
  type TicketWidgetMode,
} from "@/components/TaskDeskTicketsWidget";

const WIDGET_STORAGE_KEY = "taskdesk.ticket-widget.v1";
const WIDGET_MODE_STORAGE_KEY = "taskdesk.ticket-widget-mode.v1";
const WIDGET_NAME = "TaskDeskTickets";
const DEFAULT_WIDGET_MODE: TicketWidgetMode = "open";

export function isTicketsWidgetAvailable(): boolean {
  return Constants.appOwnership !== "expo";
}

export async function syncTicketsWidget(
  summary: MobileWidgetSummary,
  language: TicketWidgetLanguage,
): Promise<void> {
  if (Constants.appOwnership === "expo") return;
  await AsyncStorage.setItem(WIDGET_STORAGE_KEY, JSON.stringify({ summary, language }));
  await renderStoredWidget(summary, language);
}

export async function getTicketsWidgetMode(): Promise<TicketWidgetMode> {
  if (Constants.appOwnership === "expo") return DEFAULT_WIDGET_MODE;
  const saved = await AsyncStorage.getItem(WIDGET_MODE_STORAGE_KEY);
  return saved === "assigned" || saved === "open" ? saved : DEFAULT_WIDGET_MODE;
}

export async function setTicketsWidgetMode(mode: TicketWidgetMode): Promise<void> {
  if (Constants.appOwnership === "expo") return;
  await AsyncStorage.setItem(WIDGET_MODE_STORAGE_KEY, mode);
}

export async function refreshTicketsWidget(): Promise<void> {
  if (Constants.appOwnership === "expo") return;
  try {
    const stored = await AsyncStorage.getItem(WIDGET_STORAGE_KEY);
    if (!stored) return;
    const payload = JSON.parse(stored) as {
      summary?: MobileWidgetSummary;
      language?: TicketWidgetLanguage;
    };
    if (!payload.summary || (payload.language !== "it" && payload.language !== "en")) return;
    await renderStoredWidget(payload.summary, payload.language);
  } catch {
    // The next successful summary sync will refresh the widget.
  }
}

async function renderStoredWidget(
  summary: MobileWidgetSummary,
  language: TicketWidgetLanguage,
): Promise<void> {
  const { requestWidgetUpdate } = require("react-native-android-widget");
  const { TaskDeskTicketsWidget } = require("../components/TaskDeskTicketsWidget");
  const mode = await getTicketsWidgetMode();
  await requestWidgetUpdate({
    widgetName: WIDGET_NAME,
    renderWidget: () => <TaskDeskTicketsWidget summary={summary} language={language} mode={mode} />,
  });
}

export async function clearTicketsWidget(): Promise<void> {
  if (Constants.appOwnership === "expo") return;
  await AsyncStorage.removeItem(WIDGET_STORAGE_KEY);
  const { requestWidgetUpdate } = require("react-native-android-widget");
  const { TaskDeskTicketsWidget, EMPTY_TICKET_WIDGET } = require("../components/TaskDeskTicketsWidget");
  const mode = await getTicketsWidgetMode();
  await requestWidgetUpdate({
    widgetName: WIDGET_NAME,
    renderWidget: () => <TaskDeskTicketsWidget summary={EMPTY_TICKET_WIDGET} language="it" mode={mode} />,
  });
}
