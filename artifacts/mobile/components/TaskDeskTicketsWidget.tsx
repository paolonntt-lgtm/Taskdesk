"use no memo";

import React from "react";
import { FlexWidget, TextWidget } from "react-native-android-widget";
import type { MobileWidgetSummary } from "@workspace/api-client-react";
import { translations } from "@/i18n/translations";

export const EMPTY_TICKET_WIDGET: MobileWidgetSummary = {
  openCount: 0,
  assignedCount: 0,
  openTickets: [],
  assignedTickets: [],
};

export type TicketWidgetLanguage = "it" | "en";
export type TicketWidgetMode = "open" | "assigned";
const OPEN_TICKETS_URI = "mobile:///tickets?status=open";
const ASSIGNED_TICKETS_URI = "mobile:///tickets?assignedTo=me";

function TicketSection({
  title,
  count,
  tickets,
  uri,
  language,
}: {
  title: string;
  count: number;
  tickets: MobileWidgetSummary["openTickets"];
  uri: string;
  language: TicketWidgetLanguage;
}) {
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri }}
      accessibilityLabel={`${title}: ${count}`}
      style={{
        backgroundColor: "#FFFFFF",
        borderColor: "#D8E2F0",
        borderRadius: 14,
        borderWidth: 1,
        padding: 12,
        flex: 1,
        flexDirection: "column",
      }}
    >
      <FlexWidget style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <TextWidget text={title} style={{ color: "#172B4D", fontSize: 13, fontWeight: "700" }} />
        <TextWidget text={String(count)} style={{ color: "#0F62FE", fontSize: 18, fontWeight: "700" }} />
      </FlexWidget>
      {tickets.length === 0 ? (
        <TextWidget text={translations[language].profile.widgetNoTickets} style={{ color: "#64748B", fontSize: 11, marginTop: 6 }} />
      ) : tickets.slice(0, 2).map((ticket) => (
        <TextWidget
          key={ticket.id}
          text={`${ticket.ticketNumber ? `#${ticket.ticketNumber} ` : ""}${ticket.title}`}
          maxLines={1}
          truncate="END"
          style={{ color: "#334155", fontSize: 11, marginTop: 6 }}
        />
      ))}
    </FlexWidget>
  );
}

export function TaskDeskTicketsWidget({
  summary,
  language,
  mode,
}: {
  summary: MobileWidgetSummary;
  language: TicketWidgetLanguage;
  mode: TicketWidgetMode;
}) {
  const copy = translations[language].profile;
  const isOpenMode = mode === "open";
  return (
    <FlexWidget
      style={{
        backgroundColor: "#EEF4FF",
        borderRadius: 20,
        padding: 12,
        flex: 1,
        flexDirection: "column",
        width: "match_parent",
        height: "match_parent",
      }}
    >
      <FlexWidget style={{ flexDirection: "row", alignItems: "center", marginBottom: 8 }}>
        <TextWidget text="TaskDesk" style={{ color: "#0F62FE", fontSize: 15, fontWeight: "700" }} />
        <TextWidget text={`  ·  ${copy.widgetHeader}`} style={{ color: "#64748B", fontSize: 11 }} />
      </FlexWidget>
      <FlexWidget style={{ flexDirection: "row", flexGap: 6, marginBottom: 8 }}>
        <FlexWidget
          clickAction="SET_TICKET_WIDGET_MODE"
          clickActionData={{ mode: "open" }}
          accessibilityLabel={copy.widgetOpenTickets}
          style={{
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
            height: 30,
            paddingHorizontal: 6,
            borderRadius: 9,
            borderWidth: 1,
            borderColor: isOpenMode ? "#0F62FE" : "#D8E2F0",
            backgroundColor: isOpenMode ? "#0F62FE" : "#FFFFFF",
          }}
        >
          <TextWidget
            text={copy.widgetOpenShort}
            style={{ color: isOpenMode ? "#FFFFFF" : "#334155", fontSize: 11, fontWeight: "700" }}
          />
        </FlexWidget>
        <FlexWidget
          clickAction="SET_TICKET_WIDGET_MODE"
          clickActionData={{ mode: "assigned" }}
          accessibilityLabel={copy.widgetAssignedTickets}
          style={{
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
            height: 30,
            paddingHorizontal: 6,
            borderRadius: 9,
            borderWidth: 1,
            borderColor: !isOpenMode ? "#0F62FE" : "#D8E2F0",
            backgroundColor: !isOpenMode ? "#0F62FE" : "#FFFFFF",
          }}
        >
          <TextWidget
            text={copy.widgetAssignedShort}
            style={{ color: !isOpenMode ? "#FFFFFF" : "#334155", fontSize: 11, fontWeight: "700" }}
          />
        </FlexWidget>
      </FlexWidget>
      <FlexWidget style={{ flex: 1, flexDirection: "column" }}>
        {isOpenMode ? (
          <TicketSection
            title={copy.widgetOpenTickets}
            count={summary.openCount}
            tickets={summary.openTickets}
            uri={OPEN_TICKETS_URI}
            language={language}
          />
        ) : (
          <TicketSection
            title={copy.widgetAssignedTickets}
            count={summary.assignedCount}
            tickets={summary.assignedTickets}
            uri={ASSIGNED_TICKETS_URI}
            language={language}
          />
        )}
      </FlexWidget>
    </FlexWidget>
  );
}
