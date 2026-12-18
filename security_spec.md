# Twinlight Firestore Security Specification

## 1. Data Invariants
1. **Default-Deny Safety Net**: Every path not explicitly matched is denied for all reads and writes.
2. **Strict Owner-Only Isolation**: Every document under `/users/{userId}` and its subcollections carries `uid == userId == request.auth.uid`. No other user—including any admin record—can read, list, create, update, or delete another user's profile, PII, preferences, or memories.
3. **PII Isolation & Email Match**: User email addresses are stored exclusively inside `/users/{userId}/private/info`, never inside `/users/{userId}`, and must match `request.auth.token.email`.
4. **Master Gate Relational Sync**: Creating `/users/{userId}/private/info`, `/users/{userId}/preferences/{prefId}`, or `/users/{userId}/memories/{memoryId}` requires `existsAfter(/databases/$(database)/documents/users/$(userId))` so batched initialization is atomic and orphaned subcollection docs are impossible.
5. **Verified Google Users Only**: All reads and writes under `/users/{userId}` require `request.auth.token.email_verified == true`.
6. **Temporal Integrity**: `createdAt` and `updatedAt` must equal `request.time`. On update, `createdAt`, `uid`, `source`, and `authorName` are immutable.
7. **Strict Keys & Bounds**: Every string field is length-bounded using constants synced verbatim from `firebase-blueprint.json`. Unknown/ghost fields are rejected via `hasAll` + `hasOnly` on create and `affectedKeys().hasOnly(...)` on update.
8. **Terminal State Locking**: Memories must be created unlocked (`locked == false`). Once sealed (`locked == true`), no user may update or delete the record.
9. **Path Variable Hardening**: Every single-document operation (`get`, `create`, `update`, `delete`) validates document IDs via `isValidId()` (`^[a-zA-Z0-9_\\-]+$`, max 128 chars). `list` queries never call `isValidId()`.
10. **Secure List Queries**: `list` on `/users/{userId}/memories` explicitly enforces both `isOwner(userId)` and `resource.data.uid == request.auth.uid`. `list` on `/users`, `/private`, `/preferences`, and `/admins` is denied.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Spoofed UID on profile create**: `{ uid: "victim_uid", displayName: "Attacker", ... }` -> DENIED (`uid != request.auth.uid`).
2. **Shadow/ghost field on profile create**: `{ uid: "u1", displayName: "Maya", isAdmin: true, ... }` -> DENIED (`hasOnly` rejects `isAdmin`).
3. **PII injection into public profile**: `{ uid: "u1", email: "evil@example.com", ... }` -> DENIED (`hasOnly` rejects `email`).
4. **Cross-user admin peek at private PII**: admin reading `/users/victim/private/info` -> DENIED (strict `isOwner(userId)` only; no admin override).
5. **Spoofed email in `private/info`**: `{ uid: "u1", email: "someoneelse@example.com", updatedAt: serverTimestamp() }` -> DENIED (`data.email == request.auth.token.email`).
6. **Oversized prompt / Denial of Wallet**: `{ prompt: "A".repeat(241), ... }` -> DENIED (`prompt.size() <= 240`).
7. **Poisoned document ID**: path `/users/u1/memories/bad$id;drop` or 200-char ID -> DENIED (`isValidId`).
8. **Forged client timestamp**: `{ createdAt: "2020-01-01T00:00:00Z", ... }` -> DENIED (`createdAt == request.time`).
9. **Cross-tenant memory read/list**: querying `/users/victim/memories` as `attacker` -> DENIED (`isOwner(userId)` + `resource.data.uid == request.auth.uid`).
10. **Creating an already-locked memory**: create `{ locked: true, ... }` -> DENIED (`data.locked == false` on create).
11. **Editing or deleting a sealed memory**: update `{ entryText: "Tampered" }` or delete where `existing().locked == true` -> DENIED (terminal state lock).
12. **Client-side privilege write to `/admins/{uid}`**: `{ uid: "u1", role: "admin" }` -> DENIED (`allow write: if false`).
