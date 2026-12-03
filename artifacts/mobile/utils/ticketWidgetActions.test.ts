import { describe, expect, it } from "vitest";
import { getTicketWidgetModeFromClick } from "./ticketWidgetActions";

describe("ticket widget mode click actions", () => {
  it.each(["open", "assigned"] as const)("accepts the %s mode button", (mode) => {
    expect(getTicketWidgetModeFromClick({
      widgetAction: "WIDGET_CLICK",
      clickAction: "SET_TICKET_WIDGET_MODE",
      clickActionData: { mode },
    })).toBe(mode);
  });

  it("ignores ticket-opening actions", () => {
    expect(getTicketWidgetModeFromClick({
      widgetAction: "WIDGET_CLICK",
      clickAction: "OPEN_URI",
      clickActionData: { uri: "mobile:///tickets?status=open" },
    })).toBeNull();
  });

  it("rejects unsupported modes", () => {
    expect(getTicketWidgetModeFromClick({
      widgetAction: "WIDGET_CLICK",
      clickAction: "SET_TICKET_WIDGET_MODE",
      clickActionData: { mode: "closed" },
    })).toBeNull();
  });
});
