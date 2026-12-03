import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import type { MobileWidgetSummary } from "@workspace/api-client-react";
import type { WidgetTaskHandlerProps } from "react-native-android-widget";
import type { TicketWidgetLanguage } from "@/components/TaskDeskTicketsWidget";
import type { TicketWidgetMode } from "@/components/TaskDeskTicketsWidget";
import { getTicketWidgetModeFromClick } from "@/utils/ticketWidgetActions";

const WIDGET_STORAGE_KEY = "taskdesk.ticket-widget.v1";
const WIDGET_MODE_STORAGE_KEY = "taskdesk.ticket-widget-mode.v1";
const WIDGET_NAME = "TaskDeskTickets";
const DEFAULT_WIDGET_MODE: TicketWidgetMode = "open";
const EMPTY_TICKET_WIDGET: MobileWidgetSummary = {
  openCount: 0,
  assignedCount: 0,
  openTickets: [],
  assignedTickets: [],
};

if (Constants.appOwnership !== "expo") {
  const { registerWidgetTaskHandler } = require("react-native-android-widget");
  registerWidgetTaskHandler(async ({
    clickAction,
    clickActionData,
    renderWidget,
    widgetAction,
  }: WidgetTaskHandlerProps) => {
    let summary = EMPTY_TICKET_WIDGET;
    let language: TicketWidgetLanguage = "it";
    let mode: TicketWidgetMode = DEFAULT_WIDGET_MODE;
    const clickedMode = getTicketWidgetModeFromClick({
      widgetAction,
      clickAction,
      clickActionData,
    });
    try {
      if (clickedMode) {
        mode = clickedMode;
        await AsyncStorage.setItem(WIDGET_MODE_STORAGE_KEY, mode);
      }
      const stored = await AsyncStorage.getItem(WIDGET_STORAGE_KEY);
      if (stored) {
        const payload = JSON.parse(stored) as {
          summary?: MobileWidgetSummary;
          language?: TicketWidgetLanguage;
        };
        if (payload.summary) summary = payload.summary;
        if (payload.language === "it" || payload.language === "en") language = payload.language;
      }
      const storedMode = await AsyncStorage.getItem(WIDGET_MODE_STORAGE_KEY);
      if (storedMode === "open" || storedMode === "assigned") mode = storedMode;
    } catch {
      // Render an empty, safe state if stored data is missing or invalid.
    }
    const { TaskDeskTicketsWidget } = require("./components/TaskDeskTicketsWidget");
    const widget = <TaskDeskTicketsWidget summary={summary} language={language} mode={mode} />;
    if (clickedMode) {
      const { requestWidgetUpdate } = require("react-native-android-widget");
      await requestWidgetUpdate({
        widgetName: WIDGET_NAME,
        renderWidget: () => widget,
      });
      return;
    }
    renderWidget(widget);
  });
}
