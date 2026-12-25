# Metricool scheduling in the JARVIS chat

The single JARVIS conversation accepts one deliberately explicit scheduling command:

`Agenda publicação Metricool: texto da publicação; data/hora: AAAA-MM-DDTHH:mm; redes: facebook,instagram; marca: ID_DA_MARCA; media: https://...`

Rules:

- The date and time are interpreted in `Europe/Lisbon`; they must be in the future. Nonexistent or ambiguous daylight-saving times are rejected.
- The brand ID is mandatory. The API checks that the brand belongs to the authenticated Metricool account and that every selected network is connected.
- Supported networks are Facebook, Instagram, TikTok, YouTube, LinkedIn, X/Twitter, Threads and Bluesky.
- Media URLs must be public HTTPS URLs with compatible file extensions. Instagram, TikTok and YouTube require media.
- YouTube additionally requires `título youtube:`, `público infantil: sim|não`, and an MP4/MOV URL. `tipo youtube: video|short` is optional.
- Bluesky text is limited to 300 characters.
- The parser rejects unknown fields, duplicate fields, duplicate networks and incomplete commands.

Sending the command only creates a proposal. The user must press **Confirmar agendamento no Metricool**. The server rechecks the brand and networks and consumes a one-use, owner-bound confirmation before scheduling. Pending confirmation tokens and post payloads are not stored in browser history; after a reload the user must prepare the proposal again.
