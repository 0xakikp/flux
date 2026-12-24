# FLUX Capture: choosing a permanent extension ID

Status, 2026-12-24: **review only. Nothing has changed, and no `key` has been added to `extension/manifest.json`.** Fixing the ID cannot be undone in practice, so it is the owner's decision. This document sets out what is at stake and recommends an order (SECURITY_REVIEW F-16).

## Today

- FLUX Capture is loaded unpacked from the repository's `extension/` folder. With no `key` in the manifest, Chromium derives the ID from the folder's absolute path. **The ID changes whenever the folder moves or is renamed**, and differs between machines.
- The engine admits any `chrome-extension://…` or `moz-extension://…` origin (`backend/src/utils/access.ts`, `trustedOrigin`), because it cannot know the ID in advance.
- Admission is not authorization. An extension can only *ask* to pair. The user must approve it in FLUX, which shows the requesting name, origin and a code. The token it then receives:
  - has the `capture` scope only;
  - is stored hashed in `~/.flux/clients.json`;
  - **is bound to the origin it paired from** (`auth.ts`, `identify`).

  Before every request the extension also checks that the engine proves it holds the token.
- The extension keeps its pairing token and settings in `chrome.storage.local`, which is per extension ID. Optional `cookies` permission is also granted per ID.

## What fixing the ID means

A fixed ID comes from a key pair:
- The manifest's `key` field holds the **public** key, and the ID is derived from it.
- Anyone who has the public key can load an unpacked extension with the same ID. The repository is public, so the ID proves nothing on its own.
- The **private** key is what signs packed builds (`.crx`) and, for the store, what the store holds.

| Consequence | Detail |
| --- | --- |
| Stable across folders and machines | Moving or renaming the checkout (for example `kelex-download-engine` → `flux`) no longer resets pairing, settings or the cookies permission. |
| The engine can pin it | `trustedOrigin` could accept only listed IDs, so no other extension could even raise a pairing prompt. This is defence in depth, since pairing already needs the user. |
| Native Messaging becomes possible | A native messaging host manifest lists `allowed_origins` as exact `chrome-extension://<id>/` values, with no wildcards. The P1 recommendation to move extension traffic off loopback HTTP depends on a fixed ID. |
| It is permanent | A store listing cannot change its ID. Changing it means a new listing, and users of the old one do not move over. |
| Key custody | With a self-generated key, losing the private key means no more packed or self-hosted builds under that ID. Leaking it lets someone build packed extensions that Chromium treats as FLUX Capture. It must never be committed (the repository is public). |

### What breaks if the ID changes after it was fixed and pinned

- The engine rejects the new origin until FLUX ships with the new ID in its list. Capture stops working for those users.
- Existing pairings no longer match, because tokens are bound to the old origin, so every browser must pair again.
- `chrome.storage.local` is empty under the new ID. The pairing, the "Capture file links" setting and any remembered choices are gone.
- The optional `cookies` permission must be granted again.
- For a store build, the new ID is a separate listing, with separate reviews, ratings and installs.

## Browsers

- **Chrome:** the Chrome Web Store assigns the ID when an item is first created and keeps the signing key. The documented way to give unpacked development builds the same ID is to copy the item's public key from the developer dashboard into `key`. The store does not accept a `key` field in uploads; strip it from the uploaded package. Registering as a Chrome Web Store developer has a one-time fee, which is the owner's decision ("no spending").
- **Brave:** installs from the Chrome Web Store, so it gets the same ID. An unpacked build gets the same ID from the same `key`.
- **Edge:** an Edge Add-ons listing gets its own ID, separate from the Chrome Web Store one. An unpacked build with the same `key` matches the Chrome ID. Plan for the engine to allow **a list** of IDs, not one.
- **Firefox:** `moz-extension://` origins use a random per-install UUID, not the add-on ID. Pinning by origin is impossible there; pairing remains the control.

## Options

| Option | Good | Costs and risks |
| --- | --- | --- |
| A. Keep path-derived IDs (today) | Nothing to look after; fully reversible | The ID resets when the folder moves; no pinning; no Native Messaging |
| B. Self-generated key now | A stable ID everywhere at no cost; allows pinning and Native Messaging | The private key must be kept offline for good. A later store listing would get a different ID unless the store accepts the self-generated key; confirm current store policy before relying on that. |
| C. Reserve the store ID first, then copy its public key into `key` | One ID for store and unpacked builds; Google holds the private key | Costs the registration fee; ties the identity to the owner's Google account; Edge still needs a second ID |

## Recommendation

1. **Decide distribution first.** If a Chrome Web Store listing is likely, take option C. The ID then comes from the store, and the repository only ever carries the public key. If FLUX Capture will stay unpacked or self-distributed, take option B. Generate the key on a trusted machine, store the private key in a password manager, and never put it in the repository or CI.
2. **Until then, keep option A** and make only the changes that do not depend on the ID:
   - drop the `tabs` permission;
   - register content scripts only when capture or the player button is on;
   - consider `optional_host_permissions`.
3. **When the ID is fixed, the engine change is small and reversible:**
   - an allowlist of IDs (several, for Edge), defaulting to today's "any extension, pairing required";
   - a release note telling users to reload the extension and pair once more;
   - this is also the point to adopt Native Messaging.
4. Moving the local checkout from `kelex-download-engine` to `flux` resets the unpacked ID today. Do it before or together with fixing the ID, not after.
