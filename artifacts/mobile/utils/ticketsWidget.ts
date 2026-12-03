import type { MobileWidgetSummary } from "@workspace/api-client-react";
import type { TicketWidgetLanguage } from "@/components/TaskDeskTicketsWidget";
import type { TicketWidgetMode } from "@/components/TaskDeskTicketsWidget";

export const DEFAULT_TICKET_WIDGET_MODE: TicketWidgetMode = "open";

export function isTicketsWidgetAvailable(): boolean {
  return false;
}

export async function syncTicketsWidget(
  _summary: MobileWidgetSummary,
  _language: TicketWidgetLanguage,
): Promise<void> {}

export async function getTicketsWidgetMode(): Promise<TicketWidgetMode> {
  return DEFAULT_TICKET_WIDGET_MODE;
}

export async function setTicketsWidgetMode(_mode: TicketWidgetMode): Promise<void> {}

export async function refreshTicketsWidget(): Promise<void> {}

export async function clearTicketsWidget(): Promise<void> {}
