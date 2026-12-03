---
name: Android home-screen widget builds
description: Compatibility and validation boundaries for native TaskDesk home-screen widgets.
---

Keep `react-native-android-widget` imports dormant in Expo Go and activate them only in an installed native Android app. With React Compiler enabled, mark widget component files with `"use no memo";` because the library invokes components directly while building its widget tree. Give the root widget `width` and `height` of `"match_parent"` so it fills the launcher frame. Provider, layout, and plugin changes need a new Android binary; JavaScript export alone does not verify the widget on a device.

Custom `clickAction` values are delivered to the registered task handler as `WIDGET_CLICK`, with button intent in `clickActionData`. Use `requestWidgetUpdate` to redraw every instance after a mode change.

**Why:** Expo Go does not bundle the widget's native module, and launchers install widgets from native app metadata. React Compiler's hook-cache transform is incompatible with the library's direct component invocation and can leave a blank widget.

**How to apply:** Guard native module loading in the Expo Go path; use the compiler directive and fill bounds for widget layouts. For in-widget controls, validate custom click actions, persisted state, and multi-instance refresh. Also check installation, deep links, logout clearing, and workspace changes on an installed Android build.
