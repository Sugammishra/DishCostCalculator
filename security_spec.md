# Security Specification & Threat Model
## Restaurant cost calculator

This document defines the strict data validation policies and identity constraints governing the Firebase Firestore backend, preventing "Update-Gaps", identity spoofing, and privilege escalation.

### 1. Data Invariants
1. **Authenticated Access Only**: A user can read or write ONLY their own data. All documents are tied to a valid `ownerId` which must match `request.auth.uid`.
2. **Sub-item Integrity**: Items in the subcollection `/dishes/{dishId}/ingredients/{itemId}` must be verified relative to their parent dish. If the parent dish ownership changes or is deleted, write/edit access on the sub-items must be revoked instantly.
3. **Immutable Creator Fields**: The `ownerId` and `createdAt` are set at creation time and can never be modified during updates.
4. **Data Type and Size Enforcement**: All string inputs are guarded by strict sizes (e.g. `<= 128` characters for names) to prevent "Denial of Wallet" resource exhaustion attacks. All numbers (price, quantities, wastage) must be positive values.
5. **No Orphaned Subcollections**: Write access to a subcollection document requires the existence of the parent `/dishes/{dishId}` document, verified via `exists()`.

---

### 2. The "Dirty Dozen" Malicious Payloads (TDD Scenarios)

1. **Identity Spoofing on Create (Raw Ingredient)**: 
   - *Payload*: Attempting to create an ingredient under a different ownerId: `{"name":"Truffle", "ownerId":"victim_uid", "pricePerUnit":500, "unit":"kg"}`.
   - *Result*: `PERMISSION_DENIED`.

2. **Privilege Escalation on Update (Raw Ingredient)**:
   - *Payload*: Authenticated attacker trying to change the `ownerId` of an existing ingredient to their own UID to hijack it: `{"ownerId":"attacker_uid"}`.
   - *Result*: `PERMISSION_DENIED` (due to ownerId immutability check).

3. **Value Poisoning (Negative Money)**:
   - *Payload*: Setting an ingredient price per unit to a negative value or string: `{"pricePerUnit": -10}` or `{"pricePerUnit": "one million dollars"}`.
   - *Result*: `PERMISSION_DENIED`.

4. **Resource Exhaustion (Denial of Wallet)**:
   - *Payload*: Injecting a 2MB base64 string or extremely long title as an ingredient name.
   - *Result*: `PERMISSION_DENIED` (string size checked to be `<= 128`).

5. **Cross-Tenant List Scraping (Blanket Reads)**:
   - *Query*: Running a collection query without a `where("ownerId", "==", uid)` constraint, hoping to scrap other users' materials.
   - *Result*: `PERMISSION_DENIED`.

6. **Subcollection Hijacking / Orphan Write**:
   - *Payload*: Attempting to create a `/dishes/{dishId}/ingredients/{subId}` with an arbitrary `dishId` pointing to an invalid/non-existent dish.
   - *Result*: `PERMISSION_DENIED` (governed by existence checks on parent `get(/databases/$(database)/documents/dishes/$(dishId))`).

7. **The Terminal State Override**:
   - *Payload*: Appending un-whitelisted ghost fields like `isAdmin` or `isVerifed` inside updates.
   - *Result*: `PERMISSION_DENIED` (governed by `.affectedKeys().hasOnly(...)`).

8. **Tampered Timestamps**:
   - *Payload*: Creating an ingredient containing a client-sourced future timestamp for `updatedAt`: `{"updatedAt": "2030-05-12T12:00:00Z"}`.
   - *Result*: `PERMISSION_DENIED` (must equal `request.time`).

9. **Foreign Tenant Reference Spoofing**:
   - *Payload*: Creating a `DishIngredient` referencing a victim's `itemId` in a different collection.
   - *Result*: `PERMISSION_DENIED`.

10. **Shadow Field Injection**:
    - *Payload*: Updating a Dish to inject a new field `isBackupActive` that is outside the allowed list fields.
    - *Result*: `PERMISSION_DENIED`.

11. **Subcollection Bulk Tampering**:
    - *Payload*: Attempting to update multiple ingredients of a dish without passing ownership validation fields.
    - *Result*: `PERMISSION_DENIED`.

12. **Bypassing Verification Filters**:
    - *Payload*: Unverified user trying to write data when `request.auth.token.email_verified` is not validated (if email validation required, else general Auth check).
    - *Result*: `PERMISSION_DENIED`.
