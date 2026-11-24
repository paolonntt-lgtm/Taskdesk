---
name: Client email matching
description: Product rules for resolving inbound email to client profiles, including forwarded messages and conflicts.
---

Use this matching order for inbound email:

1. Automatically associate only through email or PEC addresses saved on a client profile in the same organization. An explicit `*@domain` entry in the profile's email field is allowed; never infer a match from names, aliases, sender history, or a separate domain rule.
2. If multiple client profiles claim the same address, do not guess or silently choose one. An address may be shared by different companies.
3. For messages identified as forwarded, match the original sender when available. If the original sender is missing, unmatched, or ambiguous, leave the ticket without a client for manual assignment rather than falling back to the forwarding account's client.
4. Keep the external/forwarding sender in the ticket for replies and traceability; manual ticket assignment does not silently change future matching.
5. Ensure the client name appears exactly once as the ticket-title prefix.
6. For an already-associated inbound ticket, show the client read-only and hide the association selector. Manage automatic sender matching through the email/PEC addresses on the client profile, not from the ticket.

**Why:** The user reported that a forwarded request was assigned to the forwarding account's client instead of the original customer's client. Even when the original sender cannot be extracted, the forwarding account can belong to a different company, so leave forwarded tickets unassociated for manual assignment. Shared addresses are not proof of a unique client, and saved legacy suggestions must not be treated as confirmed or changed automatically. An administrator's manual ticket assignment must not silently become a future matching rule; adding a sender to the profile is an explicit opt-in. The user also wants already-associated tickets to remain read-only in the ticket view, with sender matching managed from the client profile.

**How to apply:** Use these rules across inbound email processing, client-profile editing, and sender-association UI. Any detected forwarded message without a usable original sender must remain unassociated. Show a client selector only for unassociated inbound tickets; once linked, show the client read-only and point profile-address changes to the client record. Admins and non-admins may add an unknown sender to the selected client's email field only after explicitly choosing the add-and-link action; linking without adding must not learn it. Keep legacy learned sender and domain rules inactive, and preserve old suggestions unless the user explicitly asks to migrate or remove them.
