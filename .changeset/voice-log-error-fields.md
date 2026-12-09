---
"agents": patch
---

Voice: errors logged by `logVoiceError` keep their `name`, `message`, `stack` and provider status fields in Workers Logs and `wrangler tail`, where they were logged as `{}`. The error's `cause` is still left out of the log.
