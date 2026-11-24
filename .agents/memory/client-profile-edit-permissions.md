---
name: Client profile edit permissions
description: Authorization rules for editing client details, fixed notes, and client deletion.
---

Every authenticated member of an organization may edit client profile fields, including contact emails. Fixed notes remain governed by the `edit_fixed_notes` group permission, and deleting client records remains admin-only.

**Why:** The user asked that non-admin collaborators be able to update client records without weakening existing controls for fixed notes or destructive deletion.

**How to apply:** Keep the client-edit action available to collaborators and enforce the same access in the API. Omit protected note fields from collaborator profile-edit requests unless they have the fixed-notes permission. Preserve admin-only bulk import and client deletion.
