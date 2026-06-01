# AI Agent Guidelines

## Quality-of-Life Input Behaviors
- **Deferred Updates for Numeric/Value Fields**: When rendering input controls for item quantities, pricing parameters (prep cost, overheads, wastage, etc.), or structural names, the user must be permitted to fully type and edit their value inside a standard text or number input box. Do not update state immediately on every single keystroke. Instead, synchronize locally, and only execute the state update / Firestore query when:
  1. The user fires `onBlur` (blurs out of the element).
  2. The user presses the `Enter` key (submits/settles the input action).
- **Graceful Input Normalization**: For numeric inputs, normalize empty or malformed inputs back to default minimums/safe boundaries cleanly upon blur, rather than updating empty strings inside persistent database fields.
