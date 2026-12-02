// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TicketDetailScreen from "../app/ticket/[id]";
import { translations } from "../i18n/translations";

const mocks = vi.hoisted(() => ({
  responses: {} as Record<string, unknown>,
  activity: [] as Array<Record<string, any>>,
  lang: "it" as "it" | "en",
  theme: "light" as "light" | "dark",
  apiGet: vi.fn(),
  apiPatch: vi.fn(),
  apiPost: vi.fn(),
  user: {
    id: 1,
    role: "admin",
    organizationId: 5,
    groupPermissions: [],
    clientsEnabled: true,
  },
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function styleFor(testId: string): Record<string, string | number> {
  const element = document.querySelector(`[data-testid="${testId}"]`);
  const style = element?.getAttribute("data-rn-style");
  return style ? JSON.parse(style) : {};
}

function contrastRatio(foreground: string, background: string): number {
  const luminance = (hex: string) => {
    const channels = hex.match(/[a-f\d]{2}/gi)?.map((channel) => parseInt(channel, 16) / 255) ?? [];
    const [red, green, blue] = channels.map((channel) =>
      channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

vi.mock("react-native", async () => {
  const ReactModule = await import("react");
  const element = ReactModule.createElement;
  const component = (tag: string, hideWhenInvisible = false) =>
    (props: Record<string, any>) => {
      if (hideWhenInvisible && !props.visible) return null;
      const {
        accessibilityLabel,
        accessibilityRole,
        accessibilityState,
        onPress,
        onChangeText,
        style,
        contentContainerStyle: _contentContainerStyle,
        testID,
        ...rest
      } = props;
      const flattenedStyle = (Array.isArray(style) ? style.flat(Infinity) : [style])
        .filter(Boolean)
        .reduce((result: Record<string, unknown>, item: Record<string, unknown>) => ({
          ...result,
          ...item,
        }), {});
      return element(tag, {
        ...rest,
        ...(testID ? { "data-testid": testID } : {}),
        ...(Object.keys(flattenedStyle).length > 0
          ? { "data-rn-style": JSON.stringify(flattenedStyle) }
          : {}),
        ...(accessibilityLabel ? { "aria-label": accessibilityLabel } : {}),
        ...(accessibilityRole ? { role: accessibilityRole } : {}),
        ...(accessibilityState?.selected != null ? { "aria-selected": accessibilityState.selected } : {}),
        ...(onPress ? { onClick: onPress } : {}),
        ...(onChangeText
          ? { onChange: (event: React.ChangeEvent<HTMLInputElement>) => onChangeText(event.target.value) }
          : {}),
      }, props.children);
    };

  return {
    ActivityIndicator: () => null,
    Alert: { alert: vi.fn() },
    KeyboardAvoidingView: component("div"),
    Modal: component("div", true),
    Platform: { OS: "web" },
    Pressable: component("button"),
    ScrollView: component("div"),
    StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
    Text: component("span"),
    TextInput: component("input"),
    TouchableOpacity: component("button"),
    View: component("div"),
  };
});

vi.mock("@expo/vector-icons", () => ({ Feather: () => null }));
vi.mock("expo-document-picker", () => ({ getDocumentAsync: vi.fn() }));
vi.mock("expo-haptics", () => ({
  impactAsync: vi.fn(),
  notificationAsync: vi.fn(),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium" },
  NotificationFeedbackType: { Success: "success", Error: "error" },
}));
vi.mock("expo-router", () => ({
  Stack: { Screen: () => null },
  router: { back: vi.fn(), replace: vi.fn() },
  useLocalSearchParams: () => ({ id: "9" }),
}));
vi.mock("react-native-keyboard-controller", () => ({
  KeyboardAwareScrollView: ({ children, ...props }: Record<string, any>) =>
    React.createElement("div", props, children),
}));
vi.mock("@/components/TicketEditModal", () => ({ TicketEditModal: () => null }));
vi.mock("@/hooks/useColors", async () => {
  const colorTokens = (await import("../constants/colors")).default;
  return {
    useColors: () => ({
      ...(mocks.theme === "dark" ? colorTokens.dark : colorTokens.light),
      radius: colorTokens.radius,
    }),
  };
});
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: mocks.user }),
}));
vi.mock("@/contexts/LanguageContext", () => ({
  useLanguage: () => ({ lang: mocks.lang, t: translations[mocks.lang] }),
}));
vi.mock("@workspace/api-client-react", () => ({
  getListTicketActivityQueryKey: (id: number) => [`/api/tickets/${id}/activity`],
  useListUsers: (_params: unknown, options: { query?: { enabled?: boolean } }) => ({
    data: options.query?.enabled ? mocks.responses["/users"] : undefined,
    isLoading: false,
  }),
  useListTicketActivity: () => ({
    data: mocks.activity,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/utils/api", () => ({
  apiGet: mocks.apiGet,
  apiPatch: mocks.apiPatch,
  apiPost: mocks.apiPost,
  apiDelete: vi.fn(),
  PRIORITY_COLORS: {},
}));
vi.mock("@/utils/pendingTicketAttachments", () => ({
  getPendingTicketAttachments: vi.fn().mockResolvedValue([]),
  getTicketAttachmentMimeType: vi.fn(),
  isAllowedTicketAttachmentMimeType: vi.fn(),
  getMaxTicketAttachmentSize: vi.fn(() => 20 * 1024 * 1024),
  isTicketVideoCompressionError: vi.fn(() => false),
  MAX_TICKET_ATTACHMENT_SIZE: 20 * 1024 * 1024,
  processPendingTicketAttachments: vi.fn(),
  replacePendingTicketAttachment: vi.fn(),
  savePendingTicketAttachments: vi.fn(),
}));

describe("mobile ticket detail client and assignee", () => {
  let host: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  const ticketResponse = () => ({
    id: 9,
    title: "Review the service contract",
    description: "Review the latest service contract.",
    category: "Support",
    location: "",
    priority: "medium",
    status: "open",
    assignedTo: 72,
    createdBy: 1,
    clientId: 41,
    createdAt: "2026-10-24T10:00:00.000Z",
    creator: { name: "Admin User" },
    assignee: { name: "Mario Rossi" },
    client: { id: 41, name: "Studio Paolo" },
    assignedToGroup: null,
    commentCount: 0,
    timeTrackingEnabled: false,
  });

  const ticketStatusesWithMultipleClosedOptions = () => [
    { id: 1, organizationId: 5, key: "open", label: "Aperto", color: null, sortOrder: 0, isDefault: true, isClosed: false, createdAt: "2026-10-24T10:00:00.000Z" },
    { id: 2, organizationId: 5, key: "done", label: "Completato", color: null, sortOrder: 1, isDefault: false, isClosed: true, createdAt: "2026-10-24T10:00:00.000Z" },
    { id: 3, organizationId: 5, key: "resolved", label: "Risolto", color: null, sortOrder: 2, isDefault: false, isClosed: true, createdAt: "2026-10-24T10:00:00.000Z" },
  ];

  const renderScreen = async () => {
    await act(async () => {
      root.render(
        React.createElement(
          QueryClientProvider,
          { client: queryClient },
          React.createElement(TicketDetailScreen),
        ),
      );
    });
  };

  const expandAdditionalDetails = async () => {
    const toggle = host.querySelector<HTMLButtonElement>(
      '[data-testid="ticket-additional-details-toggle"]',
    );
    await act(async () => toggle?.click());
  };

  const refetchTicketDetail = async () => {
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ["ticket", "9"] });
    });
    await renderScreen();
  };

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    mocks.user = {
      id: 1,
      role: "admin",
      organizationId: 5,
      groupPermissions: [],
      clientsEnabled: true,
    };
    mocks.responses = {
      "/tickets/9": ticketResponse(),
      "/tickets/9/comments": [],
      "/tickets/9/checklists": [],
      "/users": [{ id: 2, name: "Mario Rossi", isActive: true }],
      "/settings/groups": { value: ["Support", "Back office"] },
      "/settings/organization": { workedTimeEnabled: false, timeTrackingModuleEnabled: false },
      "/settings/ticket-statuses": [],
    };
    mocks.activity = [];
    mocks.lang = "it";
    mocks.theme = "light";
    mocks.apiGet.mockReset().mockImplementation(async (path: string) => mocks.responses[path]);
    mocks.apiPatch.mockReset().mockResolvedValue({});
    mocks.apiPost.mockReset().mockResolvedValue({});
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    queryClient.clear();
    host.remove();
  });

  it("shows the client and individual assignee from a freshly loaded ticket response", async () => {
    await renderScreen();
    await expandAdditionalDetails();

    expect(mocks.apiGet).toHaveBeenCalledWith("/tickets/9");
    expect(host.textContent).toContain("Studio Paolo");
    expect(host.textContent).toContain("Mario Rossi");
  });

  it.each([
    { query: "mario", option: "ticket-mention-user-Mario Rossi", expected: "Ciao @[Mario Rossi]" },
    { query: "support", option: "ticket-mention-group-Support", expected: "Ciao @[Support]" },
  ])("lets a mobile comment mention a user or group", async ({ query, option, expected }) => {
    await renderScreen();

    const input = host.querySelector<HTMLInputElement>('[data-testid="ticket-comment-input"]');
    expect(input).not.toBeNull();
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setValue?.call(input, `Ciao @${query}`);
      input!.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const mention = host.querySelector<HTMLButtonElement>(`[data-testid="${option}"]`);
    expect(mention).not.toBeNull();
    await act(async () => mention?.click());
    expect(input?.value).toBe(`${expected} `);

    await act(async () => {
      await host.querySelector<HTMLButtonElement>('[aria-label="Aggiungi un commento..."]')?.click();
    });
    expect(mocks.apiPost).toHaveBeenCalledWith("/tickets/9/comments", {
      commentText: expected,
    });
  });

  it("renders useful ticket details before secondary requests finish without clients", async () => {
    mocks.user.clientsEnabled = false;
    const ticketRequest = deferred<any>();
    const commentsRequest = deferred<unknown[]>();
    const checklistsRequest = deferred<unknown[]>();
    const settingsRequest = deferred<{ workedTimeEnabled: boolean; timeTrackingModuleEnabled: boolean }>();
    const statusesRequest = deferred<unknown[]>();
    let ticketRequestStartedAt = 0;
    mocks.apiGet.mockImplementation((path: string) => {
      if (path === "/tickets/9") {
        ticketRequestStartedAt = performance.now();
        return ticketRequest.promise;
      }
      if (path === "/tickets/9/comments") return commentsRequest.promise;
      if (path === "/tickets/9/checklists") return checklistsRequest.promise;
      if (path === "/settings/organization") return settingsRequest.promise;
      if (path === "/settings/ticket-statuses") return statusesRequest.promise;
      return Promise.resolve([]);
    });

    const mountedAt = performance.now();
    await renderScreen();
    expect(host.textContent).not.toContain("Review the service contract");
    expect(ticketRequestStartedAt).toBeGreaterThanOrEqual(mountedAt);

    const ticketWithoutClient = {
      ...ticketResponse(),
      clientId: null,
      client: null,
    };
    const ticketResolvedAt = performance.now();
    await act(async () => {
      ticketRequest.resolve(ticketWithoutClient);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await renderScreen();
    const firstUsefulRenderAt = performance.now();

    expect(host.textContent).toContain("Review the service contract");
    expect(host.textContent).toContain("Review the latest service contract.");
    expect(mocks.apiGet).toHaveBeenCalledWith("/tickets/9/comments");
    expect(mocks.apiGet).toHaveBeenCalledWith("/tickets/9/checklists");
    expect(mocks.apiGet).toHaveBeenCalledWith("/settings/organization");
    expect(mocks.apiGet).toHaveBeenCalledWith("/settings/ticket-statuses");
    console.info(
      `[ticket detail render] clients=off mount-to-ticket-request=${(ticketRequestStartedAt - mountedAt).toFixed(1)}ms ` +
      `ticket-response-to-useful-render=${(firstUsefulRenderAt - ticketResolvedAt).toFixed(1)}ms`,
    );

    await act(async () => {
      commentsRequest.resolve([]);
      checklistsRequest.resolve([]);
      settingsRequest.resolve({ workedTimeEnabled: false, timeTrackingModuleEnabled: false });
      statusesRequest.resolve([]);
    });
  });

  it("keeps key metadata near the title and comments beside the description", async () => {
    await renderScreen();

    const description = host.querySelector('[data-testid="ticket-description-section"]');
    const primaryDetails = host.querySelector('[data-testid="ticket-primary-details"]');
    const comments = host.querySelector('[data-testid="ticket-comments-section"]');
    const moreDetailsButton = host.querySelector<HTMLButtonElement>(
      '[data-testid="ticket-additional-details-toggle"]',
    );
    expect(description).not.toBeNull();
    expect(primaryDetails).not.toBeNull();
    expect(comments).not.toBeNull();
    expect(description?.textContent).toContain("Review the latest service contract.");
    expect(
      primaryDetails!.compareDocumentPosition(description!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(description!.nextElementSibling).toBe(comments);
    expect(primaryDetails?.textContent).toContain(translations.it.ticketDetail.statusFieldCaption);
    expect(primaryDetails?.textContent).toContain(translations.it.ticketDetail.priorityFieldCaption);
    expect(host.querySelector('[data-testid="ticket-additional-details"]')).toBeNull();
    expect(host.textContent).toContain("Admin User");
    expect(host.textContent).toContain("Mario Rossi");
    expect(host.querySelector('[data-testid="ticket-tools-panel"]')).not.toBeNull();

    await act(async () => moreDetailsButton?.click());
    const additionalDetails = host.querySelector('[data-testid="ticket-additional-details"]');
    expect(additionalDetails?.textContent).toContain("Admin User");
    expect(additionalDetails?.textContent).toContain("Mario Rossi");
    expect(additionalDetails?.textContent).toContain("Studio Paolo");

    await act(async () => moreDetailsButton?.click());
    expect(host.querySelector('[data-testid="ticket-additional-details"]')).toBeNull();
  });

  it("keeps admin actions in the tools panel and expands pending attachments", async () => {
    await renderScreen();

    expect(host.querySelector('[data-testid="ticket-recurrence-tool"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="ticket-duplicate-tool"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="ticket-assignment-tool"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="ticket-additional-details"]')).toBeNull();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="ticket-attachments-tool"]')?.click();
    });
    expect(host.textContent).toContain(translations.it.ticketDetail.noPendingUploads);
  });

  it("updates status and priority from the compact ticket header", async () => {
    mocks.responses["/settings/ticket-statuses"] = [
      { id: 1, organizationId: 5, key: "open", label: "Aperto", color: null, sortOrder: 0, isDefault: true, isClosed: false, createdAt: "2026-10-24T10:00:00.000Z" },
      { id: 2, organizationId: 5, key: "in_progress", label: "In lavorazione", color: null, sortOrder: 1, isDefault: false, isClosed: false, createdAt: "2026-10-24T10:00:00.000Z" },
    ];
    await renderScreen();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="ticket-status-picker"]')?.click();
    });
    expect(host.querySelector('[data-testid="ticket-field-picker"]')).not.toBeNull();
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="ticket-status-option-in_progress"]')?.click();
      await Promise.resolve();
    });
    expect(mocks.apiPatch).toHaveBeenCalledWith("/tickets/9", { status: "in_progress" });

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="ticket-priority-picker"]')?.click();
    });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="ticket-priority-option-high"]')?.click();
      await Promise.resolve();
    });
    expect(mocks.apiPatch).toHaveBeenCalledWith("/tickets/9", { priority: "high" });
  });

  it.each([
    { theme: "light" as const, lang: "it" as const, deadlinePhrase: "In scadenza il" },
    { theme: "light" as const, lang: "en" as const, deadlinePhrase: "Due soon:" },
    { theme: "dark" as const, lang: "it" as const, deadlinePhrase: "In scadenza il" },
    { theme: "dark" as const, lang: "en" as const, deadlinePhrase: "Due soon:" },
  ])(
    "keeps a long ticket readable in the $lang language and $theme theme",
    async ({ theme, lang, deadlinePhrase }) => {
      mocks.theme = theme;
      mocks.lang = lang;
      mocks.responses["/tickets/9"] = {
        ...ticketResponse(),
        title: "Review the full service contract and confirm the updated support arrangements",
        description: "Review the complete service contract. ".repeat(8),
        category: "Technical support and service contract review",
        location: "North building, second floor, customer service desk",
        dueAt: "2099-11-15T15:26:00.000Z",
      };
      await renderScreen();

      expect(host.querySelector('[data-testid="ticket-title"]')?.textContent).toBe(
        "Review the full service contract and confirm the updated support arrangements",
      );
      expect(host.querySelector('[data-testid="ticket-description-card"]')?.textContent)
        .toBe("Review the complete service contract. ".repeat(8));

      const headerBackground = styleFor("ticket-hero-header").backgroundColor as string;
      const titleColor = styleFor("ticket-title").color as string;
      expect(contrastRatio(titleColor, headerBackground)).toBeGreaterThanOrEqual(3);

      const ticketIdStyle = styleFor("ticket-id");
      expect(contrastRatio(
        ticketIdStyle.color as string,
        ticketIdStyle.backgroundColor as string,
      )).toBeGreaterThanOrEqual(4.5);

      const openedAtStyle = styleFor("ticket-opened-at-text");
      const openedAtBackground = styleFor("ticket-opened-at").backgroundColor as string;
      expect(contrastRatio(openedAtStyle.color as string, openedAtBackground)).toBeGreaterThanOrEqual(4.5);
      expect(host.querySelector('[data-testid="ticket-opened-at-text"]')?.getAttribute("numberOfLines"))
        .toBe("2");

      const editStyle = styleFor("edit-ticket-label");
      const editBackground = styleFor("edit-ticket-button").backgroundColor as string;
      expect(contrastRatio(editStyle.color as string, editBackground)).toBeGreaterThanOrEqual(4.5);

      for (const [valueId, buttonId] of [
        ["ticket-status-value", "ticket-status-picker"],
        ["ticket-priority-value", "ticket-priority-picker"],
      ]) {
        const valueStyle = styleFor(valueId);
        const buttonBackground = styleFor(buttonId).backgroundColor as string;
        expect(contrastRatio(valueStyle.color as string, buttonBackground)).toBeGreaterThanOrEqual(4.5);
        expect(valueStyle.minWidth).toBe(0);
        expect(valueStyle.flexShrink).toBe(1);
      }

      expect(styleFor("ticket-header-details").flexWrap).toBe("wrap");
      expect(styleFor("ticket-primary-metadata").flexWrap).toBe("wrap");
      expect(styleFor("ticket-primary-meta-2").flexBasis).toBe("100%");
      expect(host.querySelector('[data-testid="ticket-primary-meta-2"]')?.textContent)
        .toContain(deadlinePhrase);

      await expandAdditionalDetails();
      expect(host.querySelector('[data-testid="ticket-additional-details"]')?.textContent)
        .toContain("Studio Paolo");
    },
  );

  it("opens resolution confirmation for a closed status and saves the selected status, note, and worked time", async () => {
    mocks.responses["/settings/ticket-statuses"] = ticketStatusesWithMultipleClosedOptions();
    mocks.responses["/settings/organization"] = {
      workedTimeEnabled: true,
      timeTrackingModuleEnabled: false,
    };
    await renderScreen();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="ticket-status-picker"]')?.click();
    });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="ticket-status-option-done"]')?.click();
    });

    expect(host.querySelector('[data-testid="resolution-note-input"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="resolution-worked-hours-input"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="resolution-worked-minutes-input"]')).not.toBeNull();
    expect(mocks.apiPatch).not.toHaveBeenCalled();

    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    const noteInput = host.querySelector<HTMLInputElement>('[data-testid="resolution-note-input"]');
    const hoursInput = host.querySelector<HTMLInputElement>('[data-testid="resolution-worked-hours-input"]');
    const minutesInput = host.querySelector<HTMLInputElement>('[data-testid="resolution-worked-minutes-input"]');
    await act(async () => {
      setValue?.call(noteInput, "Replaced the damaged cable.");
      noteInput?.dispatchEvent(new Event("input", { bubbles: true }));
      setValue?.call(hoursInput, "1");
      hoursInput?.dispatchEvent(new Event("input", { bubbles: true }));
      setValue?.call(minutesInput, "35");
      minutesInput?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="confirm-ticket-resolution"]')?.click();
    });

    expect(mocks.apiPatch).toHaveBeenCalledTimes(1);
    expect(mocks.apiPatch).toHaveBeenCalledWith("/tickets/9", {
      status: "done",
      resolutionNote: "Replaced the damaged cable.",
      workedMinutes: 95,
    });
  });

  it("does not update a ticket when resolution confirmation is cancelled", async () => {
    mocks.responses["/settings/ticket-statuses"] = ticketStatusesWithMultipleClosedOptions();
    await renderScreen();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="ticket-status-picker"]')?.click();
    });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="ticket-status-option-resolved"]')?.click();
    });
    expect(host.querySelector('[data-testid="resolution-note-input"]')).not.toBeNull();
    expect(mocks.apiPatch).not.toHaveBeenCalled();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="cancel-ticket-resolution"]')?.click();
    });

    expect(host.querySelector('[data-testid="resolution-note-input"]')).toBeNull();
    expect(mocks.apiPatch).not.toHaveBeenCalled();
    expect(host.querySelector('[data-testid="ticket-status-picker"]')?.textContent).toContain("Aperto");
  });

  it("does not submit worked time when the user lacks worked-minute permission", async () => {
    mocks.user = {
      id: 2,
      role: "user",
      organizationId: 5,
      groupPermissions: [],
      clientsEnabled: true,
    };
    mocks.responses["/settings/ticket-statuses"] = ticketStatusesWithMultipleClosedOptions();
    mocks.responses["/settings/organization"] = {
      workedTimeEnabled: true,
      timeTrackingModuleEnabled: false,
    };
    await renderScreen();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="ticket-status-picker"]')?.click();
    });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="ticket-status-option-done"]')?.click();
    });

    expect(host.querySelector('[data-testid="resolution-worked-hours-input"]')).toBeNull();
    expect(host.querySelector('[data-testid="resolution-worked-minutes-input"]')).toBeNull();
    const noteInput = host.querySelector<HTMLInputElement>('[data-testid="resolution-note-input"]');
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setValue?.call(noteInput, "Verified by the assigned team.");
      noteInput?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="confirm-ticket-resolution"]')?.click();
    });

    expect(mocks.apiPatch).toHaveBeenCalledWith("/tickets/9", {
      status: "done",
      resolutionNote: "Verified by the assigned team.",
    });
  });

  it.each([
    { lang: "it" as const, label: translations.it.ticketDetail.resolvedHow },
    { lang: "en" as const, label: translations.en.ticketDetail.resolvedHow },
  ])("shows the resolution as a labeled comment in $lang", async ({ lang, label }) => {
    mocks.lang = lang;
    mocks.responses["/tickets/9"] = {
      ...ticketResponse(),
      resolutionNote: "Replaced the damaged cable.",
      resolutionNoteAuthorName: "Mario Rossi",
      resolutionNoteAt: "2026-10-24T11:12:00.000Z",
    };
    mocks.responses["/tickets/9/comments"] = [
      {
        id: 4,
        commentText: "I checked the connection.",
        isInternal: false,
        author: { name: "Mario Rossi" },
        createdAt: "2026-10-24T11:00:00.000Z",
      },
    ];
    await renderScreen();

    const commentsSection = host.querySelector('[data-testid="ticket-comments-section"]');
    const regularComment = host.querySelector('[data-testid="ticket-comment-4"]');
    const commentDate = host.querySelector('[data-testid="ticket-comment-date-4"]');
    const resolutionComment = host.querySelector('[data-testid="ticket-resolution-comment"]');

    expect(commentsSection).not.toBeNull();
    expect(commentDate?.textContent).toBe(
      new Date("2026-10-24T11:00:00.000Z").toLocaleString(
        lang === "en" ? "en-GB" : "it-IT",
        { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" },
      ),
    );
    expect(resolutionComment?.parentElement).toBe(commentsSection);
    expect(resolutionComment?.textContent).toContain(label);
    expect(resolutionComment?.textContent).toContain("Replaced the damaged cable.");
    const resolutionMetadata = host.querySelector('[data-testid="ticket-resolution-metadata"]');
    const formattedResolutionTime = new Date("2026-10-24T11:12:00.000Z").toLocaleString(
      lang === "en" ? "en-GB" : "it-IT",
      { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" },
    );
    expect(resolutionMetadata?.textContent).toContain(translations[lang].ticketDetail.resolutionRecordedBy);
    expect(resolutionMetadata?.textContent).toContain("Mario Rossi");
    expect(resolutionMetadata?.textContent).toContain(formattedResolutionTime);
    expect(commentsSection?.textContent).toContain("I checked the connection.");
    expect(
      regularComment!.compareDocumentPosition(resolutionComment!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(host.querySelectorAll('[data-testid="ticket-resolution-comment"]')).toHaveLength(1);
  });

  it("keeps legacy resolution notes visible when recording metadata is absent", async () => {
    mocks.responses["/tickets/9"] = {
      ...ticketResponse(),
      resolutionNote: "Legacy solution without recording details.",
    };
    await renderScreen();

    expect(host.querySelector('[data-testid="ticket-resolution-comment"]')?.textContent)
      .toContain("Legacy solution without recording details.");
    expect(host.querySelector('[data-testid="ticket-resolution-metadata"]')).toBeNull();
  });

  it.each([null, ""])("does not render a solution comment when the note is %s", async (resolutionNote) => {
    mocks.responses["/tickets/9"] = { ...ticketResponse(), resolutionNote };
    await renderScreen();

    expect(host.querySelector('[data-testid="ticket-resolution-comment"]')).toBeNull();
    expect(host.querySelector('[data-testid="ticket-comments-section"]')).not.toBeNull();
  });

  it("lets an authorized user revise a closed ticket's resolution note without changing its status", async () => {
    mocks.user = {
      id: 2,
      role: "user",
      organizationId: 5,
      groupPermissions: [],
      clientsEnabled: true,
    };
    mocks.responses["/tickets/9"] = {
      ...ticketResponse(),
      status: "resolved",
      resolutionNote: "Old solution text",
    };
    mocks.apiPatch.mockImplementation(async (path: string, data: Record<string, unknown>) => {
      mocks.responses[path] = {
        ...(mocks.responses[path] as Record<string, unknown>),
        resolutionNote: data.resolutionNote,
      };
      return mocks.responses[path];
    });
    await renderScreen();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="edit-resolution-note"]')?.click();
    });
    const input = host.querySelector<HTMLInputElement>('[data-testid="resolution-note-input"]');
    expect(input?.value).toBe("Old solution text");
    await act(async () => {
      if (!input) return;
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setValue?.call(input, "Corrected solution text");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="save-resolution-note"]')?.click();
    });

    expect(mocks.apiPatch).toHaveBeenCalledWith("/tickets/9", {
      resolutionNote: "Corrected solution text",
    });
    expect(host.querySelector('[data-testid="ticket-resolution-comment"]')?.textContent)
      .toContain("Corrected solution text");
    expect((mocks.responses["/tickets/9"] as Record<string, unknown>).status).toBe("resolved");
  });

  it("shows the ticket creation date and time before expanding additional details", async () => {
    await renderScreen();

    const openedAt = host.querySelector('[data-testid="ticket-opened-at"]');
    const formattedCreationTime = new Date(ticketResponse().createdAt).toLocaleString("it-IT", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    expect(openedAt?.textContent).toContain(translations.it.ticketDetail.openedAt);
    expect(openedAt?.textContent).toContain(formattedCreationTime);
    expect(host.querySelector('[data-testid="ticket-additional-details"]')).toBeNull();

    await expandAdditionalDetails();
    const additionalDetails = host.querySelector('[data-testid="ticket-additional-details"]');
    expect(additionalDetails?.textContent).not.toContain(translations.it.ticketDetail.date);
    expect(additionalDetails?.textContent).not.toContain(formattedCreationTime);
  });

  it("shows a future deadline in the primary summary without opening more details", async () => {
    const dueAt = "2099-11-15T15:26:00.000Z";
    mocks.responses["/tickets/9"] = { ...ticketResponse(), dueAt };
    await renderScreen();

    const primaryDetails = host.querySelector('[data-testid="ticket-primary-details"]');
    expect(primaryDetails?.textContent).toContain(translations.it.ticketDetail.dueAtLabel);
    expect(primaryDetails?.textContent).toContain("In scadenza il");
    expect(host.querySelector('[data-testid="ticket-additional-details"]')).toBeNull();
  });

  it("shows an expired deadline in English when English is selected", async () => {
    mocks.lang = "en";
    mocks.responses["/tickets/9"] = {
      ...ticketResponse(),
      dueAt: "2020-11-13T15:26:00.000Z",
    };
    await renderScreen();

    const primaryDetails = host.querySelector('[data-testid="ticket-primary-details"]');
    expect(primaryDetails?.textContent).toContain("Expired on November 13 at");
  });

  it("does not add a deadline row when no deadline is set", async () => {
    await renderScreen();
    const primaryDetails = host.querySelector('[data-testid="ticket-primary-details"]');
    expect(primaryDetails?.textContent).not.toContain(translations.it.ticketDetail.dueAtLabel);
  });

  it("shows main-field changes with their author and excludes unrelated activity", async () => {
    mocks.activity = [
      {
        id: 101,
        ticketId: 9,
        userId: 1,
        actionType: "ticket_field_title_changed",
        actionDescription: 'Titolo modificato da "Old title" a "New title"',
        createdAt: "2026-10-24T11:30:00.000Z",
        user: { id: 1, name: "Admin User" },
      },
      {
        id: 102,
        ticketId: 9,
        userId: 1,
        actionType: "priority_changed",
        actionDescription: 'Priorita cambiata da "Media" a "Urgente"',
        createdAt: "2026-10-24T11:35:00.000Z",
        user: { id: 1, name: "Admin User" },
      },
      {
        id: 103,
        ticketId: 9,
        userId: 1,
        actionType: "comment_added",
        actionDescription: "Should stay out of field history",
        createdAt: "2026-10-24T11:40:00.000Z",
        user: { id: 1, name: "Admin User" },
      },
    ];
    await renderScreen();
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="ticket-history-tool"]')?.click();
    });

    const history = host.querySelector('[data-testid="ticket-field-change-history"]');
    expect(history?.textContent).toContain(translations.it.ticketDetail.fieldChangeHistory);
    expect(history?.textContent).toContain('Titolo modificato da "Old title" a "New title"');
    expect(history?.textContent).toContain('Priorita cambiata da "Media" a "Urgente"');
    expect(history?.textContent).toContain("Admin User");
    expect(history?.textContent).not.toContain("Should stay out of field history");
  });

  it("shows the saved group assignment from the ticket response", async () => {
    mocks.responses["/tickets/9"] = {
      ...ticketResponse(),
      assignedTo: null,
      assignee: null,
      assignedToGroup: "Support",
    };
    await renderScreen();
    await expandAdditionalDetails();

    expect(host.textContent).toContain("Gruppo: Support");
    expect(host.textContent).not.toContain("Mario Rossi");
  });

  it("removes the client after the fresh ticket response clears it", async () => {
    await renderScreen();
    await expandAdditionalDetails();
    expect(host.textContent).toContain("Studio Paolo");
    expect(host.textContent).toContain("Mario Rossi");

    mocks.responses["/tickets/9"] = {
      ...ticketResponse(),
      clientId: null,
      client: null,
    };
    await refetchTicketDetail();

    expect(mocks.apiGet.mock.calls.filter(([path]) => path === "/tickets/9")).toHaveLength(2);
    expect(host.textContent).not.toContain("Studio Paolo");
    expect(host.textContent).toContain("Mario Rossi");
  });

  it("removes the assignee after the fresh ticket response clears it", async () => {
    await renderScreen();
    await expandAdditionalDetails();
    expect(host.textContent).toContain("Studio Paolo");
    expect(host.textContent).toContain("Mario Rossi");

    mocks.responses["/tickets/9"] = {
      ...ticketResponse(),
      assignedTo: null,
      assignee: null,
    };
    await refetchTicketDetail();

    expect(mocks.apiGet.mock.calls.filter(([path]) => path === "/tickets/9")).toHaveLength(2);
    expect(host.textContent).toContain("Studio Paolo");
    expect(host.textContent).not.toContain("Mario Rossi");
    expect(host.textContent).toContain(translations.it.ticketDetail.unassigned);
  });
});
