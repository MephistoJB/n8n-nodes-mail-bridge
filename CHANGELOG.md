# Changelog

## 1.1.4

- Supply the complete application IMAP identity, including its publisher and
  support URL. Mixing Mail Bridge's version with ImapFlow's default publisher and
  support URL can still cause GMX to reject otherwise valid authentication.
- Extend source/destination regression checks to require the complete application
  identity. The exact 1.1.4 identity was verified against GMX with a read-only login.

## 1.1.3

- Return explicit failed results containing the provider error when n8n is
  configured to continue after an operation error. Its outer exception handler
  otherwise forwards unchanged input and discards the error from downstream data.
- Preserve completed input results, input pairing and connection cleanup when a
  later input fails. Stop-on-error behavior still throws the provider explanation.

## 1.1.2

- Identify source and destination IMAP connections as `n8n-mail-bridge` with the
  application version, rather than the underlying ImapFlow library. This fixes
  the reproduced GMX login rejection triggered by the `imapflow` client name.
- Keep authentication, connection retries and mail transfer behavior unchanged.

## 1.1.1

- Search for existing reduced copies by their deterministic standard Message-ID.
  iCloud does not reliably return matches for custom X-* header searches.
- Add regression coverage requiring standard-header lookup during retry and backfill.

## 1.1.0

- Transfer oversized messages without attachments and prefix the subject with `[Anhang ausgelagert]`.
- Preserve the complete original permanently in a configurable source exception mailbox.
- Use MIME parsing/composition to preserve plain text, HTML, addresses, thread references and the original date; remove binary attachments including inline images.
- Add a stable import key and deterministic Message-ID to prevent duplicate reduced copies when retrying an interrupted archive move.
- Make the preflight size limit configurable (default: 20 decimal MB), with a fallback for server `TOOBIG` errors.
- Isolate per-message failures, preserve partial progress counters, and never apply retention cleanup to oversized originals.
- Support backfilling originals already stored in the exception mailbox without moving or deleting them.
- Avoid destination connections for empty source mailboxes and consume fetch iterators before subsequent source commands.
- Retain the transient connection retries introduced in 1.0.6.
- Add automated MIME, retry, failure-isolation and retention tests and run them before npm publishing.

### Migration

The default oversized mailbox is now `iCloud_zu_gross`. Existing users of 1.0.6 may configure `tobigforicloud` to retain the previous location. Existing original messages in either location are not deleted or moved automatically. The old subject suffix is replaced by the new prefix for newly generated copies.
