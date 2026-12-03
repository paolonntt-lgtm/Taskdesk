import type { TicketWidgetMode } from "@/components/TaskDeskTicketsWidget";

export function getTicketWidgetModeFromClick({
  widgetAction,
  clickAction,
  clickActionData,
}: {
  widgetAction: string;
  clickAction?: string;
  clickActionData?: Record<string, unknown>;
}): TicketWidgetMode | null {
  if (
    widgetAction !== "WIDGET_CLICK" ||
    clickAction !== "SET_TICKET_WIDGET_MODE"
  ) {
    return null;
  }

  const mode = clickActionData?.mode;
  return mode === "open" || mode === "assigned" ? mode : null;
}
